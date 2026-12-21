// Package migrate applies versioned SQL migrations to PostgreSQL and seeds the
// reference data required by a fresh deployment.
package migrate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// DefaultCategoryNames are inserted (idempotently) after migrations run.
var DefaultCategoryNames = []string{
	"数码产品",
	"书籍教材",
	"生活用品",
	"衣物鞋帽",
	"美妆护肤",
	"运动器材",
	"其他",
}

// coreTables must all exist for a database without migration history to be
// adopted as already migrated.
var coreTables = []string{
	"user",
	"user_profile",
	"product",
	"product_image",
	"category",
	"orders",
	"chat_session",
	"chat_message",
	"favorite",
	"refresh_session",
}

// Migration is a single versioned SQL file.
type Migration struct {
	Version  string
	SQL      string
	Checksum string
}

// AppliedMigration is one row of the schema_migrations table.
type AppliedMigration struct {
	Checksum string
	Adopted  bool
}

// Runner applies embedded migrations to a pool.
type Runner struct {
	pool  *pgxpool.Pool
	files fs.FS
	logf  func(format string, args ...any)
}

// New builds a Runner reading .sql files from files.
func New(pool *pgxpool.Pool, files fs.FS, logf func(format string, args ...any)) *Runner {
	return &Runner{pool: pool, files: files, logf: logf}
}

// Load reads and orders every .sql file exposed by files.
func Load(files fs.FS) ([]Migration, error) {
	names, err := fs.Glob(files, "*.sql")
	if err != nil {
		return nil, fmt.Errorf("list migrations: %w", err)
	}
	if len(names) == 0 {
		return nil, fmt.Errorf("no migration files found")
	}
	sort.Strings(names)

	loaded := make([]Migration, 0, len(names))
	for _, name := range names {
		content, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, fmt.Errorf("read migration %s: %w", name, err)
		}
		if strings.TrimSpace(string(content)) == "" {
			return nil, fmt.Errorf("migration %s is empty", name)
		}
		sum := sha256.Sum256(content)
		loaded = append(loaded, Migration{
			Version:  strings.TrimSuffix(name, ".sql"),
			SQL:      string(content),
			Checksum: hex.EncodeToString(sum[:]),
		})
	}
	return loaded, nil
}

// pendingMigrations returns the migrations missing from applied, preserving order.
func pendingMigrations(all []Migration, applied map[string]AppliedMigration) []Migration {
	pending := make([]Migration, 0, len(all))
	for _, migration := range all {
		if _, ok := applied[migration.Version]; !ok {
			pending = append(pending, migration)
		}
	}
	return pending
}

// verifyChecksums rejects edited migration files that were already applied by
// this migrator. Adopted rows are skipped because legacy databases can differ.
func verifyChecksums(all []Migration, applied map[string]AppliedMigration) error {
	for _, migration := range all {
		record, ok := applied[migration.Version]
		if !ok || record.Adopted {
			continue
		}
		if record.Checksum != migration.Checksum {
			return fmt.Errorf(
				"migration %s was modified after being applied (expected checksum %s, found %s)",
				migration.Version, record.Checksum, migration.Checksum,
			)
		}
	}
	return nil
}

// Run applies pending migrations and seeds default categories.
func (r *Runner) Run(ctx context.Context) error {
	migrations, err := Load(r.files)
	if err != nil {
		return err
	}
	if err = r.ensureTable(ctx); err != nil {
		return err
	}
	applied, err := r.applied(ctx)
	if err != nil {
		return err
	}
	if err = verifyChecksums(migrations, applied); err != nil {
		return err
	}

	if len(applied) == 0 {
		adopted, adoptErr := r.adoptLegacySchema(ctx, migrations[0])
		if adoptErr != nil {
			return adoptErr
		}
		if adopted {
			applied[migrations[0].Version] = AppliedMigration{
				Checksum: migrations[0].Checksum,
				Adopted:  true,
			}
		}
	}

	pending := pendingMigrations(migrations, applied)
	for _, migration := range pending {
		if err = r.apply(ctx, migration); err != nil {
			return err
		}
		r.logf("applied migration %s", migration.Version)
	}
	if len(pending) == 0 {
		r.logf("schema is up to date (%d migrations)", len(migrations))
	}

	inserted, err := r.seedCategories(ctx)
	if err != nil {
		return err
	}
	r.logf("seeded %d default categories (%d already present)", inserted, len(DefaultCategoryNames)-inserted)
	return nil
}

func (r *Runner) ensureTable(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    VARCHAR(255) PRIMARY KEY,
			checksum   CHAR(64) NOT NULL,
			adopted    BOOLEAN NOT NULL DEFAULT false,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
		)`)
	if err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}
	return nil
}

func (r *Runner) applied(ctx context.Context) (map[string]AppliedMigration, error) {
	rows, err := r.pool.Query(ctx, `SELECT version, checksum, adopted FROM schema_migrations`)
	if err != nil {
		return nil, fmt.Errorf("read schema_migrations: %w", err)
	}
	defer rows.Close()

	applied := make(map[string]AppliedMigration)
	for rows.Next() {
		var version string
		var record AppliedMigration
		if err = rows.Scan(&version, &record.Checksum, &record.Adopted); err != nil {
			return nil, fmt.Errorf("scan schema_migrations: %w", err)
		}
		applied[version] = record
	}
	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate schema_migrations: %w", err)
	}
	return applied, nil
}

// adoptLegacySchema records the baseline as applied when every core table
// already exists, which is the state of databases created by the previous
// Prisma bootstrap flow.
func (r *Runner) adoptLegacySchema(ctx context.Context, baseline Migration) (bool, error) {
	present, missing, err := r.tableState(ctx)
	if err != nil {
		return false, err
	}
	if present == 0 {
		return false, nil
	}
	if len(missing) > 0 {
		return false, fmt.Errorf(
			"database is partially initialized without migration history; missing tables: %s",
			strings.Join(missing, ", "),
		)
	}

	_, err = r.pool.Exec(ctx,
		`INSERT INTO schema_migrations (version, checksum, adopted) VALUES ($1, $2, true)
		 ON CONFLICT (version) DO NOTHING`,
		baseline.Version, baseline.Checksum,
	)
	if err != nil {
		return false, fmt.Errorf("adopt legacy schema: %w", err)
	}
	r.logf("existing schema detected; baseline %s marked as applied", baseline.Version)
	return true, nil
}

func (r *Runner) tableState(ctx context.Context) (int, []string, error) {
	rows, err := r.pool.Query(ctx,
		`SELECT table_name::text FROM information_schema.tables
		 WHERE table_schema = 'public' AND table_name = ANY($1)`,
		coreTables,
	)
	if err != nil {
		return 0, nil, fmt.Errorf("inspect existing tables: %w", err)
	}
	defer rows.Close()

	existing := make(map[string]struct{}, len(coreTables))
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil {
			return 0, nil, fmt.Errorf("scan existing tables: %w", err)
		}
		existing[name] = struct{}{}
	}
	if err = rows.Err(); err != nil {
		return 0, nil, fmt.Errorf("iterate existing tables: %w", err)
	}

	missing := make([]string, 0, len(coreTables))
	for _, table := range coreTables {
		if _, ok := existing[table]; !ok {
			missing = append(missing, table)
		}
	}
	return len(existing), missing, nil
}

func (r *Runner) apply(ctx context.Context, migration Migration) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin %s: %w", migration.Version, err)
	}
	defer tx.Rollback(ctx)

	// Exec without arguments uses the simple protocol, so multi-statement
	// files run as a single script inside the transaction.
	if _, err = tx.Exec(ctx, migration.SQL); err != nil {
		return fmt.Errorf("apply migration %s: %w", migration.Version, err)
	}
	if _, err = tx.Exec(ctx,
		`INSERT INTO schema_migrations (version, checksum, adopted) VALUES ($1, $2, false)`,
		migration.Version, migration.Checksum,
	); err != nil {
		return fmt.Errorf("record migration %s: %w", migration.Version, err)
	}
	return tx.Commit(ctx)
}

func (r *Runner) seedCategories(ctx context.Context) (int, error) {
	inserted := 0
	for _, name := range DefaultCategoryNames {
		tag, err := r.pool.Exec(ctx,
			`INSERT INTO category (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, name)
		if err != nil {
			return inserted, fmt.Errorf("seed category %q: %w", name, err)
		}
		inserted += int(tag.RowsAffected())
	}
	return inserted, nil
}
