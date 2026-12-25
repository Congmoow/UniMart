package migrate

import (
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Congmoow/UniMart/api/migrations"
)

func TestLoadOrdersMigrationsAndComputesChecksums(t *testing.T) {
	files := fstest.MapFS{
		"0002_indexes.sql":  {Data: []byte("CREATE INDEX idx ON category (name);")},
		"0001_baseline.sql": {Data: []byte("CREATE TABLE category (id BIGSERIAL);")},
		"README.md":         {Data: []byte("not a migration")},
	}

	loaded, err := Load(files)
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}
	if len(loaded) != 2 {
		t.Fatalf("expected 2 migrations, got %d", len(loaded))
	}
	if loaded[0].Version != "0001_baseline" || loaded[1].Version != "0002_indexes" {
		t.Fatalf("unexpected order: %s, %s", loaded[0].Version, loaded[1].Version)
	}
	if len(loaded[0].Checksum) != 64 {
		t.Fatalf("expected sha256 checksum, got %q", loaded[0].Checksum)
	}
	if loaded[0].Checksum == loaded[1].Checksum {
		t.Fatal("distinct contents must produce distinct checksums")
	}
}

func TestLoadRejectsEmptyMigrationSet(t *testing.T) {
	if _, err := Load(fstest.MapFS{}); err == nil {
		t.Fatal("expected an error when no migration file exists")
	}
}

func TestLoadRejectsBlankMigration(t *testing.T) {
	files := fstest.MapFS{"0001_baseline.sql": {Data: []byte("  \n\t\n")}}
	if _, err := Load(files); err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("expected empty-migration error, got %v", err)
	}
}

func TestPendingMigrationsKeepsOrderAndSkipsApplied(t *testing.T) {
	all := []Migration{
		{Version: "0001_baseline"},
		{Version: "0002_indexes"},
		{Version: "0003_enums"},
	}
	applied := map[string]AppliedMigration{"0001_baseline": {Adopted: true}}

	pending := pendingMigrations(all, applied)
	if len(pending) != 2 {
		t.Fatalf("expected 2 pending migrations, got %d", len(pending))
	}
	if pending[0].Version != "0002_indexes" || pending[1].Version != "0003_enums" {
		t.Fatalf("unexpected pending order: %s, %s", pending[0].Version, pending[1].Version)
	}
}

func TestVerifyChecksumsRejectsEditedAppliedMigration(t *testing.T) {
	all := []Migration{{Version: "0001_baseline", Checksum: "new"}}

	err := verifyChecksums(all, map[string]AppliedMigration{
		"0001_baseline": {Checksum: "old"},
	})
	if err == nil {
		t.Fatal("expected checksum mismatch to be rejected")
	}

	if err = verifyChecksums(all, map[string]AppliedMigration{
		"0001_baseline": {Checksum: "old", Adopted: true},
	}); err != nil {
		t.Fatalf("adopted migrations must not be checksum-checked: %v", err)
	}
}

func TestEmbeddedMigrationsIncludeBaselineAndIntegrityConstraints(t *testing.T) {
	loaded, err := Load(migrations.Files)
	if err != nil {
		t.Fatalf("load embedded migrations: %v", err)
	}
	if len(loaded) < 2 {
		t.Fatalf("expected at least 2 embedded migrations, got %d", len(loaded))
	}
	if loaded[0].Version != "0001_baseline" || loaded[1].Version != "0002_integrity_constraints" {
		t.Fatalf("unexpected migration order: %s, %s", loaded[0].Version, loaded[1].Version)
	}
}
