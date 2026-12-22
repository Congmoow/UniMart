package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/telemetry"
	"github.com/jackc/pgx/v5/pgxpool"
)

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func syncOnce(ctx context.Context, pool *pgxpool.Pool, client *search.Client) error {
	if err := client.EnsureIndex(ctx); err != nil {
		return err
	}
	rows, err := pool.Query(ctx, `
		SELECT id, title, description, COALESCE(category_id, 0), price::float8, status,
		       COALESCE(location, ''), view_count, EXTRACT(EPOCH FROM created_at)::bigint
		FROM product WHERE status <> 'DELETED'`)
	if err != nil {
		return err
	}
	defer rows.Close()

	documents := make([]search.ProductDocument, 0)
	activeIDs := make(map[int64]struct{})
	for rows.Next() {
		var doc search.ProductDocument
		if err = rows.Scan(&doc.ID, &doc.Title, &doc.Description, &doc.CategoryID, &doc.Price, &doc.Status, &doc.Location, &doc.ViewCount, &doc.CreatedAt); err != nil {
			return err
		}
		documents = append(documents, doc)
		activeIDs[doc.ID] = struct{}{}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if err = client.UpsertProducts(ctx, documents); err != nil {
		return err
	}
	pruned := 0
	if indexedIDs, listErr := client.ListDocumentIDs(ctx); listErr == nil {
		stale := make([]int64, 0)
		for _, id := range indexedIDs {
			if _, ok := activeIDs[id]; !ok {
				stale = append(stale, id)
			}
		}
		if len(stale) > 0 {
			if delErr := client.DeleteProducts(ctx, stale); delErr != nil {
				slog.WarnContext(ctx, "search_sync_prune_failed", "count", len(stale), "error", delErr)
			} else {
				pruned = len(stale)
			}
		}
	}
	slog.InfoContext(ctx, "search_sync_indexed", "count", len(documents), "pruned", pruned)
	return nil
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
	intervalSeconds, err := strconv.Atoi(env("SEARCH_SYNC_INTERVAL_SECONDS", "5"))
	if err != nil || intervalSeconds < 1 {
		intervalSeconds = 5
	}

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

	ticker := time.NewTicker(time.Duration(intervalSeconds) * time.Second)
	defer ticker.Stop()
	for {
		if err = syncOnce(ctx, pool, client); err != nil && ctx.Err() == nil {
			slog.WarnContext(ctx, "search_sync_failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
