package metrics

import (
	"net/http"
	"strconv"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// NewRegistry builds a dedicated Prometheus registry with Go runtime and process collectors.
func NewRegistry() *prometheus.Registry {
	reg := prometheus.NewRegistry()
	reg.MustRegister(
		collectors.NewGoCollector(),
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}),
	)
	return reg
}

// Handler returns an HTTP handler serving metrics in Prometheus exposition format.
func Handler(reg *prometheus.Registry) http.Handler {
	return promhttp.HandlerFor(reg, promhttp.HandlerOpts{})
}

type statusCapture struct {
	http.ResponseWriter
	status int
}

func (w *statusCapture) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// HTTPMiddleware records RED metrics (rate, errors by status, duration histogram)
// and in-flight concurrency using low-cardinality route labels.
func HTTPMiddleware(reg prometheus.Registerer, routePattern func(*http.Request) string) func(http.Handler) http.Handler {
	requestsTotal := prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "unimart_http_requests_total",
		Help: "Total HTTP requests handled by Go API, partitioned by method, route, and status.",
	}, []string{"method", "route", "status"})

	requestDuration := prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "unimart_http_request_duration_seconds",
		Help:    "HTTP request latency distribution in seconds.",
		Buckets: []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5},
	}, []string{"method", "route"})

	inFlight := prometheus.NewGauge(prometheus.GaugeOpts{
		Name: "unimart_http_requests_in_flight",
		Help: "Current number of in-flight HTTP requests.",
	})

	reg.MustRegister(requestsTotal, requestDuration, inFlight)

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			inFlight.Inc()
			started := time.Now()
			capture := &statusCapture{ResponseWriter: w, status: http.StatusOK}
			defer func() {
				inFlight.Dec()
				route := "unmatched"
				if routePattern != nil {
					if resolved := routePattern(r); resolved != "" {
						route = resolved
					}
				}
				requestsTotal.WithLabelValues(r.Method, route, strconv.Itoa(capture.status)).Inc()
				requestDuration.WithLabelValues(r.Method, route).Observe(time.Since(started).Seconds())
			}()
			next.ServeHTTP(capture, r)
		})
	}
}

// PoolStats decouples database pool metrics from any concrete SQL driver.
type PoolStats struct {
	AcquiredConns     int32
	IdleConns         int32
	TotalConns        int32
	MaxConns          int32
	EmptyAcquireCount int64
}

type poolCollector struct {
	poolName string
	read     func() PoolStats
	acquired *prometheus.Desc
	idle     *prometheus.Desc
	total    *prometheus.Desc
	max      *prometheus.Desc
	empty    *prometheus.Desc
}

func (c *poolCollector) Describe(ch chan<- *prometheus.Desc) {
	ch <- c.acquired
	ch <- c.idle
	ch <- c.total
	ch <- c.max
	ch <- c.empty
}

func (c *poolCollector) Collect(ch chan<- prometheus.Metric) {
	st := c.read()
	ch <- prometheus.MustNewConstMetric(c.acquired, prometheus.GaugeValue, float64(st.AcquiredConns), c.poolName)
	ch <- prometheus.MustNewConstMetric(c.idle, prometheus.GaugeValue, float64(st.IdleConns), c.poolName)
	ch <- prometheus.MustNewConstMetric(c.total, prometheus.GaugeValue, float64(st.TotalConns), c.poolName)
	ch <- prometheus.MustNewConstMetric(c.max, prometheus.GaugeValue, float64(st.MaxConns), c.poolName)
	ch <- prometheus.MustNewConstMetric(c.empty, prometheus.CounterValue, float64(st.EmptyAcquireCount), c.poolName)
}

// RegisterPoolMetrics registers database connection pool collectors on reg.
func RegisterPoolMetrics(reg prometheus.Registerer, poolName string, read func() PoolStats) {
	if read == nil {
		return
	}
	labels := []string{"pool"}
	reg.MustRegister(&poolCollector{
		poolName: poolName,
		read:     read,
		acquired: prometheus.NewDesc("unimart_db_pool_acquired_conns", "Currently acquired DB pool connections.", labels, nil),
		idle:     prometheus.NewDesc("unimart_db_pool_idle_conns", "Currently idle DB pool connections.", labels, nil),
		total:    prometheus.NewDesc("unimart_db_pool_total_conns", "Total DB pool connections.", labels, nil),
		max:      prometheus.NewDesc("unimart_db_pool_max_conns", "Configured max DB pool connections.", labels, nil),
		empty:    prometheus.NewDesc("unimart_db_pool_empty_acquire_total", "Cumulative acquires that waited for a free connection.", labels, nil),
	})
}
