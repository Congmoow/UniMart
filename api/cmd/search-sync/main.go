package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/pkg/telemetry"
	"github.com/jackc/pgx/v5/pgxpool"
)

type syncMetrics struct {
	incrementalRuns int64
	reconcileRuns   int64
	failedRuns      int64
	docsUpserted    int64
	docsDeleted     int64
}

type productSyncRow struct {
	Doc       search.ProductDocument
	UpdatedAt time.Time
}

type productSearchIndexer interface {
	EnsureIndex(ctx context.Context) error
	UpsertProducts(ctx context.Context, documents []search.ProductDocument) error
	DeleteProducts(ctx context.Context, ids []int64) error
	ListDocumentIDs(ctx context.Context) ([]int64, error)
}

type syncState struct {
	initialized   bool
	watermark     time.Time
	lastReconcile time.Time
	metrics       *syncMetrics
	processed     map[int64]time.Time
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func positiveIntEnv(key string, fallback int) int {
	raw := env(key, "")
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func fetchChangedProducts(ctx context.Context, pool *pgxpool.Pool, since time.Time) ([]productSyncRow, error) {
	rows, err := pool.Query(ctx, `
		SELECT id, title, description, COALESCE(category_id, 0), price::float8, status,
		       COALESCE(location, ''), view_count, EXTRACT(EPOCH FROM created_at)::bigint, updated_at
		FROM product
		WHERE updated_at >= $1
		ORDER BY updated_at ASC, id ASC`, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]productSyncRow, 0)
	for rows.Next() {
		var row productSyncRow
		if err = rows.Scan(
			&row.Doc.ID, &row.Doc.Title, &row.Doc.Description, &row.Doc.CategoryID,
			&row.Doc.Price, &row.Doc.Status, &row.Doc.Location, &row.Doc.ViewCount,
			&row.Doc.CreatedAt, &row.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func fetchAllActiveProducts(ctx context.Context, pool *pgxpool.Pool) ([]productSyncRow, error) {
	rows, err := pool.Query(ctx, `
		SELECT id, title, description, COALESCE(category_id, 0), price::float8, status,
		       COALESCE(location, ''), view_count, EXTRACT(EPOCH FROM created_at)::bigint, updated_at
		FROM product
		WHERE status <> 'DELETED'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]productSyncRow, 0)
	for rows.Next() {
		var row productSyncRow
		if err = rows.Scan(
			&row.Doc.ID, &row.Doc.Title, &row.Doc.Description, &row.Doc.CategoryID,
			&row.Doc.Price, &row.Doc.Status, &row.Doc.Location, &row.Doc.ViewCount,
			&row.Doc.CreatedAt, &row.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func applyIncrementalRows(ctx context.Context, client productSearchIndexer, rows []productSyncRow, prevWatermark time.Time) (int, int, time.Time, error) {
	upserted, deleted, nextWatermark, err := applyIncrementalRowsWithState(ctx, client, rows, prevWatermark, nil)
	return upserted, deleted, nextWatermark, err
}

func applyIncrementalRowsWithState(ctx context.Context, client productSearchIndexer, rows []productSyncRow, prevWatermark time.Time, processed map[int64]time.Time) (int, int, time.Time, error) {
	if processed == nil {
		processed = make(map[int64]time.Time)
	}
	nextProcessed := make(map[int64]time.Time, len(processed)+len(rows))
	for id, updatedAt := range processed {
		nextProcessed[id] = updatedAt
	}
	upserts := make([]search.ProductDocument, 0, len(rows))
	deletes := make([]int64, 0)
	nextWatermark := prevWatermark
	for _, row := range rows {
		if seenAt, ok := nextProcessed[row.Doc.ID]; ok && seenAt.Equal(row.UpdatedAt) {
			continue
		}
		nextProcessed[row.Doc.ID] = row.UpdatedAt
		if row.UpdatedAt.After(nextWatermark) {
			nextWatermark = row.UpdatedAt
		}
		if row.Doc.Status == "DELETED" {
			deletes = append(deletes, row.Doc.ID)
		} else {
			upserts = append(upserts, row.Doc)
		}
	}
	if len(upserts) > 0 {
		if err := client.UpsertProducts(ctx, upserts); err != nil {
			return 0, 0, prevWatermark, err
		}
	}
	if len(deletes) > 0 {
		if err := client.DeleteProducts(ctx, deletes); err != nil {
			return len(upserts), 0, prevWatermark, err
		}
	}
	for id, updatedAt := range nextProcessed {
		processed[id] = updatedAt
	}
	return len(upserts), len(deletes), nextWatermark, nil
}

func reconcileFull(ctx context.Context, pool *pgxpool.Pool, client productSearchIndexer, state *syncState) error {
	if err := client.EnsureIndex(ctx); err != nil {
		return err
	}
	rows, err := fetchAllActiveProducts(ctx, pool)
	if err != nil {
		return err
	}
	return reconcileDocuments(ctx, client, state, rows)
}

// reconcileDocuments 在所有索引写入完成后才推进水位和成功状态。
func reconcileDocuments(ctx context.Context, client productSearchIndexer, state *syncState, rows []productSyncRow) error {
	documents := make([]search.ProductDocument, 0, len(rows))
	activeIDs := make(map[int64]struct{}, len(rows))
	maxUpdatedAt := state.watermark
	for _, row := range rows {
		documents = append(documents, row.Doc)
		activeIDs[row.Doc.ID] = struct{}{}
		if row.UpdatedAt.After(maxUpdatedAt) {
			maxUpdatedAt = row.UpdatedAt
		}
	}
	if err := client.UpsertProducts(ctx, documents); err != nil {
		return err
	}
	indexedIDs, err := client.ListDocumentIDs(ctx)
	if err != nil {
		return fmt.Errorf("list indexed document IDs: %w", err)
	}
	stale := make([]int64, 0)
	for _, id := range indexedIDs {
		if _, ok := activeIDs[id]; !ok {
			stale = append(stale, id)
		}
	}
	if err := client.DeleteProducts(ctx, stale); err != nil {
		return fmt.Errorf("prune stale documents: %w", err)
	}
	now := time.Now().UTC()
	if maxUpdatedAt.IsZero() {
		maxUpdatedAt = now
	}
	state.initialized = true
	state.watermark = maxUpdatedAt
	state.lastReconcile = now
	state.processed = make(map[int64]time.Time, len(rows))
	for _, row := range rows {
		state.processed[row.Doc.ID] = row.UpdatedAt
	}
	if state.metrics != nil {
		atomic.AddInt64(&state.metrics.reconcileRuns, 1)
		atomic.AddInt64(&state.metrics.docsUpserted, int64(len(documents)))
		atomic.AddInt64(&state.metrics.docsDeleted, int64(len(stale)))
	}
	slog.InfoContext(ctx, "search_sync_reconciled", "count", len(documents), "pruned", len(stale))
	return nil
}

func syncCycle(ctx context.Context, pool *pgxpool.Pool, client productSearchIndexer, state *syncState, reconcileInterval time.Duration) error {
	if !state.initialized || time.Since(state.lastReconcile) >= reconcileInterval {
		err := reconcileFull(ctx, pool, client, state)
		if err != nil && state.metrics != nil {
			atomic.AddInt64(&state.metrics.failedRuns, 1)
		}
		return err
	}

	// 保留很小的回看窗口，覆盖事务提交时钟落后于上次水位的记录。
	if state.processed == nil {
		state.processed = make(map[int64]time.Time)
	}
	rows, err := fetchChangedProducts(ctx, pool, state.watermark.Add(-2*time.Second))
	if err != nil {
		if state.metrics != nil {
			atomic.AddInt64(&state.metrics.failedRuns, 1)
		}
		return err
	}
	upserted, deleted, nextWatermark, err := applyIncrementalRowsWithState(ctx, client, rows, state.watermark, state.processed)
	if err != nil {
		if state.metrics != nil {
			atomic.AddInt64(&state.metrics.failedRuns, 1)
		}
		return err
	}
	state.watermark = nextWatermark
	cutoff := state.watermark.Add(-2 * time.Second)
	for id, updatedAt := range state.processed {
		if updatedAt.Before(cutoff) {
			delete(state.processed, id)
		}
	}
	if state.metrics != nil {
		atomic.AddInt64(&state.metrics.incrementalRuns, 1)
		atomic.AddInt64(&state.metrics.docsUpserted, int64(upserted))
		atomic.AddInt64(&state.metrics.docsDeleted, int64(deleted))
	}
	if upserted > 0 || deleted > 0 {
		slog.InfoContext(ctx, "search_sync_incremental", "upserted", upserted, "deleted", deleted)
	}
	return nil
}

func startAdminServer(port string, m *syncMetrics) *http.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"unimart-search-sync"}`))
	})
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(w,
			"# HELP unimart_search_sync_runs_total Search sync runs by mode.\n"+
				"# TYPE unimart_search_sync_runs_total counter\n"+
				"unimart_search_sync_runs_total{mode=\"incremental\"} %d\n"+
				"unimart_search_sync_runs_total{mode=\"reconcile\"} %d\n"+
				"unimart_search_sync_runs_total{mode=\"failed\"} %d\n"+
				"# HELP unimart_search_sync_documents_total Documents processed by search-sync.\n"+
				"# TYPE unimart_search_sync_documents_total counter\n"+
				"unimart_search_sync_documents_total{action=\"upsert\"} %d\n"+
				"unimart_search_sync_documents_total{action=\"delete\"} %d\n",
			atomic.LoadInt64(&m.incrementalRuns),
			atomic.LoadInt64(&m.reconcileRuns),
			atomic.LoadInt64(&m.failedRuns),
			atomic.LoadInt64(&m.docsUpserted),
			atomic.LoadInt64(&m.docsDeleted),
		)
	})
	srv := &http.Server{Addr: ":" + port, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Warn("search_sync_metrics_server_stopped", "error", err)
		}
	}()
	return srv
}

func main() {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		slog.Error("DATABASE_URL is required")
		os.Exit(1)
	}
	meiliURL := env("MEILI_URL", "http://meilisearch:7700")
	client := search.NewClient(meiliURL, os.Getenv("MEILI_MASTER_KEY"), env("MEILI_INDEX", "products"))
	if client == nil {
		slog.Error("MEILI_URL is required")
		os.Exit(1)
	}
	intervalSeconds := positiveIntEnv("SEARCH_SYNC_INTERVAL_SECONDS", 5)
	reconcileSeconds := positiveIntEnv("SEARCH_FULL_RECONCILE_INTERVAL_SECONDS", 600)
	metricsPort := env("METRICS_PORT", "8083")

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	shutdownTelemetry, telErr := telemetry.Init(ctx, "unimart-search-sync")
	if telErr == nil {
		defer func() {
			flushCtx, flushCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer flushCancel()
			_ = shutdownTelemetry(flushCtx)
		}()
	}

	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		slog.Error("database pool failed", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	metrics := &syncMetrics{}
	adminSrv := startAdminServer(metricsPort, metrics)
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = adminSrv.Shutdown(shutdownCtx)
	}()

	state := &syncState{metrics: metrics}
	reconcileInterval := time.Duration(reconcileSeconds) * time.Second
	ticker := time.NewTicker(time.Duration(intervalSeconds) * time.Second)
	defer ticker.Stop()

	for {
		if err = syncCycle(ctx, pool, client, state, reconcileInterval); err != nil && ctx.Err() == nil {
			slog.WarnContext(ctx, "search_sync_failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
