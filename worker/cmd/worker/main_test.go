package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestParseImageEventAcceptsOptionalTraceparent(t *testing.T) {
	event, err := parseImageEvent(map[string]interface{}{
		"version":     "1",
		"path":        "products/1700000000-abc.jpg",
		"kind":        "products",
		"filename":    "1700000000-abc.jpg",
		"traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if event.Traceparent == "" {
		t.Fatal("expected traceparent to be preserved")
	}

	if _, err = parseImageEvent(map[string]interface{}{
		"version":  "2",
		"path":     "products/a.jpg",
		"kind":     "products",
		"filename": "a.jpg",
	}); err == nil {
		t.Fatal("expected unsupported version error")
	}
}

func TestContentTypeForPath(t *testing.T) {
	cases := map[string]string{
		"products/a.png":  "image/png",
		"products/a.jpg":  "image/jpeg",
		"products/a.JPEG": "image/jpeg",
		"chat/a.gif":      "image/gif",
		"avatars/a.webp":  "image/webp",
		"products/a.avif": "image/avif",
	}
	for path, want := range cases {
		if got := contentTypeForPath(path); got != want {
			t.Fatalf("contentTypeForPath(%q)=%q want %q", path, got, want)
		}
	}
}

func TestRunCodecSidecarMissingBinaryDoesNotPanic(t *testing.T) {
	runCodecSidecar(context.Background(), config{CodecBin: "/nonexistent/unimart-codec"}, t.TempDir(), "products/a.jpg", 82)
}

func TestShouldDeadLetterSeparatesTransientAndPermanentFailures(t *testing.T) {
	if !shouldDeadLetter(true, 1, 3) {
		t.Fatal("permanent errors must dead-letter immediately")
	}
	if shouldDeadLetter(false, 1, 3) || shouldDeadLetter(false, 2, 3) {
		t.Fatal("transient errors below maxRetries should remain pending for XAUTOCLAIM retry")
	}
	if !shouldDeadLetter(false, 3, 3) {
		t.Fatal("transient error reaching maxRetries must dead-letter")
	}
}

func TestWorkerHealthAndMetricsEndpoints(t *testing.T) {
	m := &workerMetrics{optimizedTotal: 4, dlqTotal: 1, claimedTotal: 2, bytesSavedTotal: 12345}
	h := metricsHandler(m)

	healthResp := httptest.NewRecorder()
	h.ServeHTTP(healthResp, httptest.NewRequest(http.MethodGet, "/health", nil))
	if healthResp.Code != http.StatusOK || !strings.Contains(healthResp.Body.String(), `"ok"`) {
		t.Fatalf("unexpected health response: %d %s", healthResp.Code, healthResp.Body.String())
	}

	metricsResp := httptest.NewRecorder()
	h.ServeHTTP(metricsResp, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	body := metricsResp.Body.String()
	if metricsResp.Code != http.StatusOK || !strings.Contains(body, `unimart_worker_jobs_total{status="optimized"} 4`) || !strings.Contains(body, `unimart_worker_claimed_pending_total 2`) {
		t.Fatalf("unexpected metrics response: %d %s", metricsResp.Code, body)
	}
}
