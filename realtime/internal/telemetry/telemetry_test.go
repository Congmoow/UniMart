package telemetry

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestInitExportsOTLPLogsAndExtractsTraceparent(t *testing.T) {
	var logRequests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/logs" {
			logRequests.Add(1)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", srv.URL)

	ctx := context.Background()
	shutdown, err := Init(ctx, "unimart-realtime-test")
	if err != nil {
		t.Fatalf("Init failed: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/ws", nil)
	req.Header.Set("traceparent", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
	extracted := ExtractHTTP(req)
	slog.InfoContext(extracted, "realtime_test_log", "session_id", 42)

	if err := shutdown(ctx); err != nil {
		t.Fatalf("shutdown failed: %v", err)
	}
	if logRequests.Load() == 0 {
		t.Fatalf("expected OTLP log export request to /v1/logs")
	}
}
