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
