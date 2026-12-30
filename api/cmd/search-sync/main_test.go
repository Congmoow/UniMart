package main

import (
	"context"
	"testing"
	"time"

	"github.com/Congmoow/UniMart/api/internal/search"
)

type fakeIndexer struct {
	upserted []search.ProductDocument
	deleted  []int64
}

func (f *fakeIndexer) EnsureIndex(context.Context) error { return nil }
func (f *fakeIndexer) UpsertProducts(_ context.Context, docs []search.ProductDocument) error {
	f.upserted = append(f.upserted, docs...)
	return nil
}
func (f *fakeIndexer) DeleteProducts(_ context.Context, ids []int64) error {
	f.deleted = append(f.deleted, ids...)
	return nil
}
func (f *fakeIndexer) ListDocumentIDs(context.Context) ([]int64, error) { return nil, nil }

func TestApplyIncrementalRowsPartitionsUpsertsDeletesAndAdvancesWatermark(t *testing.T) {
	t0 := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	t1 := t0.Add(10 * time.Second)
	t2 := t0.Add(25 * time.Second)

	indexer := &fakeIndexer{}
	rows := []productSyncRow{
		{Doc: search.ProductDocument{ID: 1, Title: "Bike", Status: "ON_SALE"}, UpdatedAt: t1},
		{Doc: search.ProductDocument{ID: 2, Title: "Old Item", Status: "DELETED"}, UpdatedAt: t2},
		{Doc: search.ProductDocument{ID: 3, Title: "Sold Item", Status: "SOLD"}, UpdatedAt: t1},
	}

	upserted, deleted, nextWatermark, err := applyIncrementalRows(context.Background(), indexer, rows, t0)
	if err != nil {
		t.Fatalf("applyIncrementalRows error: %v", err)
	}
	if upserted != 2 || deleted != 1 {
		t.Fatalf("expected 2 upserts and 1 delete, got %d / %d", upserted, deleted)
	}
	if !nextWatermark.Equal(t2) {
		t.Fatalf("expected watermark %v, got %v", t2, nextWatermark)
	}
	if len(indexer.upserted) != 2 || len(indexer.deleted) != 1 || indexer.deleted[0] != 2 {
		t.Fatalf("unexpected indexer calls: upserted=%+v deleted=%+v", indexer.upserted, indexer.deleted)
	}
}

func TestApplyIncrementalRowsDeduplicatesOverlapButKeepsLateAndSameTimestampRows(t *testing.T) {
	t0 := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	indexer := &fakeIndexer{}
	processed := map[int64]time.Time{1: t0}
	rows := []productSyncRow{
		{Doc: search.ProductDocument{ID: 1, Status: "ON_SALE"}, UpdatedAt: t0},
		{Doc: search.ProductDocument{ID: 2, Status: "ON_SALE"}, UpdatedAt: t0},
		{Doc: search.ProductDocument{ID: 3, Status: "ON_SALE"}, UpdatedAt: t0.Add(-time.Second)},
	}

	upserted, deleted, watermark, err := applyIncrementalRowsWithState(context.Background(), indexer, rows, t0, processed)
	if err != nil {
		t.Fatalf("applyIncrementalRowsWithState error: %v", err)
	}
	if upserted != 2 || deleted != 0 || !watermark.Equal(t0) {
		t.Fatalf("unexpected overlap result: upserted=%d deleted=%d watermark=%v", upserted, deleted, watermark)
	}
	if len(indexer.upserted) != 2 || indexer.upserted[0].ID != 2 || indexer.upserted[1].ID != 3 {
		t.Fatalf("expected same-timestamp and late rows exactly once, got %+v", indexer.upserted)
	}
}

type failingReconcileIndexer struct {
	fakeIndexer
	listErr   error
	deleteErr error
}

func (f *failingReconcileIndexer) ListDocumentIDs(context.Context) ([]int64, error) {
	if f.listErr != nil {
		return nil, f.listErr
	}
	return []int64{99}, nil
}

func (f *failingReconcileIndexer) DeleteProducts(ctx context.Context, ids []int64) error {
	if f.deleteErr != nil {
		return f.deleteErr
	}
	return f.fakeIndexer.DeleteProducts(ctx, ids)
}

func TestReconcileDocumentsPropagatesIndexEnumerationFailure(t *testing.T) {
	state := &syncState{metrics: &syncMetrics{}}
	indexer := &failingReconcileIndexer{listErr: context.DeadlineExceeded}
	rows := []productSyncRow{{Doc: search.ProductDocument{ID: 1, Status: "ON_SALE"}, UpdatedAt: time.Now()}}

	err := reconcileDocuments(context.Background(), indexer, state, rows)
	if err == nil {
		t.Fatal("expected index enumeration failure")
	}
	if state.initialized || !state.lastReconcile.IsZero() {
		t.Fatalf("failed reconcile must not advance state: %+v", state)
	}
	if state.metrics.reconcileRuns != 0 {
		t.Fatalf("failed reconcile must not increment success metrics: %+v", state.metrics)
	}
}

func TestReconcileDocumentsPropagatesPruneFailure(t *testing.T) {
	state := &syncState{metrics: &syncMetrics{}}
	indexer := &failingReconcileIndexer{deleteErr: context.DeadlineExceeded}
	rows := []productSyncRow{{Doc: search.ProductDocument{ID: 1, Status: "ON_SALE"}, UpdatedAt: time.Now()}}

	err := reconcileDocuments(context.Background(), indexer, state, rows)
	if err == nil {
		t.Fatal("expected stale document deletion failure")
	}
	if state.initialized || !state.lastReconcile.IsZero() {
		t.Fatalf("failed prune must not advance state: %+v", state)
	}
}

func TestReconcileDocumentsNeverMovesWatermarkBackwards(t *testing.T) {
	t2 := time.Date(2026, 12, 25, 10, 0, 25, 0, time.UTC)
	state := &syncState{watermark: t2, metrics: &syncMetrics{}}
	indexer := &fakeIndexer{}
	rows := []productSyncRow{{Doc: search.ProductDocument{ID: 3, Status: "ON_SALE"}, UpdatedAt: t2.Add(-time.Second)}}

	if err := reconcileDocuments(context.Background(), indexer, state, rows); err != nil {
		t.Fatalf("reconcileDocuments error: %v", err)
	}
	if !state.watermark.Equal(t2) {
		t.Fatalf("reconcile moved watermark backwards: %v", state.watermark)
	}
}
