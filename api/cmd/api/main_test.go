package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Congmoow/UniMart/api/internal/config"
)

func TestRouterMetricsExposesPrometheusREDMetrics(t *testing.T) {
	router := newRouter(config.Config{JWTSecret: "test-secret"}, nil, nil)

	healthResp := httptest.NewRecorder()
	router.ServeHTTP(healthResp, httptest.NewRequest(http.MethodGet, "/health", nil))
	if healthResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on /health, got %d", healthResp.Code)
	}

	metricsResp := httptest.NewRecorder()
	router.ServeHTTP(metricsResp, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if metricsResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on /metrics, got %d", metricsResp.Code)
	}
	body := metricsResp.Body.String()
	for _, needle := range []string{
		`unimart_http_requests_total{method="GET",route="/health",status="200"} 1`,
		`unimart_http_request_duration_seconds_bucket{method="GET",route="/health"`,
		`go_goroutines`,
	} {
		if !strings.Contains(body, needle) {
			t.Fatalf("expected %q in /metrics output", needle)
		}
	}
}

func TestClientIPPreventsHeaderSpoofingFromUntrustedPeers(t *testing.T) {
	trusted := parseTrustedProxies([]string{"127.0.0.1/32", "172.16.0.0/12"})

	// Direct public client trying to spoof X-Forwarded-For and X-Real-IP must be ignored.
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	req.RemoteAddr = "203.0.113.45:54321"
	req.Header.Set("X-Forwarded-For", "198.51.100.1")
	req.Header.Set("X-Real-IP", "198.51.100.2")
	if got := clientIP(req, trusted); got != "203.0.113.45" {
		t.Fatalf("expected direct peer IP 203.0.113.45, got %q", got)
	}

	// Request arriving through trusted nginx proxy trusts X-Real-IP.
	proxied := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	proxied.RemoteAddr = "172.18.0.5:40000"
	proxied.Header.Set("X-Forwarded-For", "1.2.3.4, 198.51.100.77")
	proxied.Header.Set("X-Real-IP", "198.51.100.77")
	if got := clientIP(proxied, trusted); got != "198.51.100.77" {
		t.Fatalf("expected X-Real-IP 198.51.100.77, got %q", got)
	}

	// Without X-Real-IP, trusted proxy walks X-Forwarded-For right-to-left so leftmost spoof fails.
	xffOnly := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	xffOnly.RemoteAddr = "172.18.0.5:40000"
	xffOnly.Header.Set("X-Forwarded-For", "8.8.8.8, 198.51.100.99, 172.18.0.2")
	if got := clientIP(xffOnly, trusted); got != "198.51.100.99" {
		t.Fatalf("expected rightmost untrusted IP 198.51.100.99, got %q", got)
	}
}

func TestSecurityHeadersMiddlewareSetsBaselineHeaders(t *testing.T) {
	handler := securityHeadersMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, httptest.NewRequest(http.MethodGet, "/health", nil))

	if resp.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	if resp.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("missing X-Frame-Options DENY")
	}
	if resp.Header().Get("Referrer-Policy") != "strict-origin-when-cross-origin" {
		t.Fatalf("missing Referrer-Policy")
	}
}
