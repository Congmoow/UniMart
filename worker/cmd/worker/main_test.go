package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/redis/go-redis/v9"
)

type deadLetterFailureHook struct{}

func (deadLetterFailureHook) DialHook(next redis.DialHook) redis.DialHook { return next }
func (deadLetterFailureHook) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return next
}
func (deadLetterFailureHook) ProcessHook(next redis.ProcessHook) redis.ProcessHook {
	return func(ctx context.Context, cmd redis.Cmder) error {
		if cmd.Name() == "xpending" {
			cmd.(*redis.XPendingExtCmd).SetVal([]redis.XPendingExt{{ID: "1-0", RetryCount: 1}})
			return nil
		}
		if cmd.Name() == "eval" {
			return errors.New("simulated dead-letter failure")
		}
		return next(ctx, cmd)
	}
}

func TestHandleFailureDoesNotCountFailedDeadLetter(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:0"})
	defer client.Close()
	client.AddHook(deadLetterFailureHook{})
	metrics := &workerMetrics{}
	handleFailure(context.Background(), client, config{Stream: "images", Group: "workers", MaxRetries: 1}, metrics, redis.XMessage{
		ID:     "1-0",
		Values: map[string]interface{}{"path": "products/a.jpg"},
	}, errors.New("permanent failure"), true)
	if got := atomic.LoadInt64(&metrics.dlqTotal); got != 0 {
		t.Fatalf("failed dead-letter must not increment success metric, got %d", got)
	}
	if got := atomic.LoadInt64(&metrics.dlqFailedTotal); got != 1 {
		t.Fatalf("failed dead-letter must increment failure metric once, got %d", got)
	}
}

type noPendingHook struct{}

func (noPendingHook) DialHook(next redis.DialHook) redis.DialHook { return next }
func (noPendingHook) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return next
}
func (noPendingHook) ProcessHook(next redis.ProcessHook) redis.ProcessHook {
	return func(ctx context.Context, cmd redis.Cmder) error {
		if cmd.Name() == "xpending" {
			cmd.(*redis.XPendingExtCmd).SetVal(nil)
			return nil
		}
		return errors.New("unexpected command after empty PEL: " + cmd.Name())
	}
}

func TestHandleFailureSkipsMessagesMissingFromPEL(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:0"})
	defer client.Close()
	client.AddHook(noPendingHook{})
	metrics := &workerMetrics{}
	handleFailure(context.Background(), client, config{Stream: "images", Group: "workers", MaxRetries: 1}, metrics, redis.XMessage{ID: "gone-0"}, errors.New("permanent failure"), true)
	if got := atomic.LoadInt64(&metrics.dlqTotal); got != 0 {
		t.Fatalf("non-pending message must not increment dead-letter metric, got %d", got)
	}
}

func TestDeadLetterReturnsFailureWithoutAcknowledging(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:0"})
	defer client.Close()
	client.AddHook(deadLetterFailureHook{})

	err := deadLetter(context.Background(), client, config{Stream: "images", Group: "workers"}, redis.XMessage{
		ID:     "1-0",
		Values: map[string]interface{}{"path": "products/a.jpg"},
	}, errors.New("permanent failure"))
	if err == nil {
		t.Fatal("expected dead-letter failure to be returned")
	}
}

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
