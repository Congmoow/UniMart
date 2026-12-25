package telemetry

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"go.opentelemetry.io/otel/trace"
)

func TestInitAndTracePropagation(t *testing.T) {
	shutdown, err := Init(context.Background(), "unimart-test")
	if err != nil {
		t.Fatalf("init telemetry: %v", err)
	}
	defer func() { _ = shutdown(context.Background()) }()

	incoming := "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
	var seenTraceID string
	var seenTraceparent string

	handler := HTTPMiddleware("unimart-test")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenTraceID = trace.SpanContextFromContext(r.Context()).TraceID().String()
		seenTraceparent = TraceparentFromContext(r.Context())
		w.WriteHeader(http.StatusCreated)
	}))

	req := httptest.NewRequest(http.MethodPost, "/api/products", nil)
	req.Header.Set("traceparent", incoming)
	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, req)

	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", resp.Code)
	}
	if seenTraceID != "4bf92f3577b34da6a3ce929d0e0e4736" {
		t.Fatalf("expected propagated trace id, got %q", seenTraceID)
	}
	if resp.Header().Get("X-Request-ID") != seenTraceID {
		t.Fatalf("expected X-Request-ID %q, got %q", seenTraceID, resp.Header().Get("X-Request-ID"))
	}
	if !strings.HasPrefix(seenTraceparent, "00-4bf92f3577b34da6a3ce929d0e0e4736-") {
		t.Fatalf("unexpected traceparent %q", seenTraceparent)
	}

	reconstructed := ContextFromTraceparent(context.Background(), seenTraceparent)
	if got := trace.SpanContextFromContext(reconstructed).TraceID().String(); got != seenTraceID {
		t.Fatalf("expected round-tripped trace id %q, got %q", seenTraceID, got)
	}

	extracted := ExtractHTTP(req)
	if got := trace.SpanContextFromContext(extracted).TraceID().String(); got != seenTraceID {
		t.Fatalf("expected ExtractHTTP trace id %q, got %q", seenTraceID, got)
	}
}
