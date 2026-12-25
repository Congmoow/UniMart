package metrics

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHTTPMiddlewareAndPoolMetricsExposeREDAndPoolSeries(t *testing.T) {
	reg := NewRegistry()
	RegisterPoolMetrics(reg, "primary", func() PoolStats {
		return PoolStats{AcquiredConns: 2, IdleConns: 6, TotalConns: 8, MaxConns: 20, EmptyAcquireCount: 1}
	})

	mw := HTTPMiddleware(reg, func(r *http.Request) string { return "/api/products/{id}" })
	h := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
	}))

	resp := httptest.NewRecorder()
	h.ServeHTTP(resp, httptest.NewRequest(http.MethodPost, "/api/products/42", nil))
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", resp.Code)
	}

	scrape := httptest.NewRecorder()
	Handler(reg).ServeHTTP(scrape, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	body := scrape.Body.String()
	for _, needle := range []string{
		`unimart_http_requests_total{method="POST",route="/api/products/{id}",status="201"} 1`,
		`unimart_http_request_duration_seconds_bucket{method="POST",route="/api/products/{id}"`,
		`unimart_http_requests_in_flight 0`,
		`unimart_db_pool_acquired_conns{pool="primary"} 2`,
		`unimart_db_pool_max_conns{pool="primary"} 20`,
		`go_goroutines`,
	} {
		if !strings.Contains(body, needle) {
			t.Fatalf("expected %q in metrics output, got:\n%s", needle, body)
		}
	}
}
