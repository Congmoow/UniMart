package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/pkg/objectstore"
	"github.com/Congmoow/UniMart/pkg/telemetry"
	"github.com/Congmoow/UniMart/worker/internal/contract"
	"github.com/Congmoow/UniMart/worker/internal/imageproc"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

const (
	defaultOptimizeStream = "unimart:image:optimize"
	defaultConsumerGroup  = "image-workers"
	defaultMaxWidth       = 1600
	defaultJPEGQuality    = 82
	defaultConcurrency    = 4
	defaultMaxRetries     = 3
	defaultClaimInterval  = 30 * time.Second
	defaultClaimMinIdle   = 60 * time.Second
	defaultMetricsPort    = "8082"
)

type config struct {
	RedisURL       string
	Stream         string
	Group          string
	Consumer       string
	UploadDir      string
	MaxWidth       int
	JPEGQuality    int
	Concurrency    int
	MaxRetries     int
	ClaimInterval  time.Duration
	ClaimMinIdle   time.Duration
	MetricsPort    string
	Block          time.Duration
	CodecBin       string
	MinioEndpoint  string
	MinioAccessKey string
	MinioSecretKey string
	MinioBucket    string
	MinioUseSSL    bool
}

type workerMetrics struct {
	optimizedTotal  int64
	keptOrigTotal   int64
	skippedTotal    int64
	retriedTotal    int64
	dlqTotal        int64
	dlqFailedTotal  int64
	claimedTotal    int64
	bytesSavedTotal int64
	inFlight        int64
	durationMsTotal int64
	durationCount   int64
}

func envOrDefault(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func positiveIntFromEnv(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed <= 0 {
		slog.Warn("invalid positive int env, using default", "key", key, "value", raw, "fallback", fallback)
		return fallback
	}
	return parsed
}

func contentTypeForPath(relPath string) string {
	switch strings.ToLower(filepath.Ext(relPath)) {
	case ".png":
		return "image/png"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".avif":
		return "image/avif"
	default:
		return "image/jpeg"
	}
}

func loadConfig() config {
	hostname, err := os.Hostname()
	if err != nil || hostname == "" {
		hostname = "worker"
	}

	return config{
		RedisURL:       envOrDefault("REDIS_URL", "redis://localhost:6379"),
		Stream:         envOrDefault("IMAGE_OPTIMIZE_STREAM", defaultOptimizeStream),
		Group:          envOrDefault("IMAGE_WORKER_GROUP", defaultConsumerGroup),
		Consumer:       envOrDefault("IMAGE_WORKER_CONSUMER", hostname+"-"+strconv.Itoa(os.Getpid())),
		UploadDir:      envOrDefault("UPLOAD_DIR", "uploads"),
		MaxWidth:       positiveIntFromEnv("IMAGE_MAX_WIDTH", defaultMaxWidth),
		JPEGQuality:    positiveIntFromEnv("IMAGE_JPEG_QUALITY", defaultJPEGQuality),
		Concurrency:    positiveIntFromEnv("IMAGE_WORKER_CONCURRENCY", defaultConcurrency),
		MaxRetries:     positiveIntFromEnv("IMAGE_WORKER_MAX_RETRIES", defaultMaxRetries),
		ClaimInterval:  time.Duration(positiveIntFromEnv("IMAGE_CLAIM_INTERVAL_SECONDS", int(defaultClaimInterval.Seconds()))) * time.Second,
		ClaimMinIdle:   time.Duration(positiveIntFromEnv("IMAGE_CLAIM_MIN_IDLE_MS", int(defaultClaimMinIdle.Milliseconds()))) * time.Millisecond,
		MetricsPort:    envOrDefault("METRICS_PORT", defaultMetricsPort),
		Block:          5 * time.Second,
		CodecBin:       strings.TrimSpace(os.Getenv("CODEC_SIDECAR_BIN")),
		MinioEndpoint:  strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinioAccessKey: envOrDefault("MINIO_ACCESS_KEY", "minioadmin"),
		MinioSecretKey: envOrDefault("MINIO_SECRET_KEY", "minioadmin"),
		MinioBucket:    envOrDefault("MINIO_BUCKET", "unimart-uploads"),
		MinioUseSSL:    strings.EqualFold(envOrDefault("MINIO_USE_SSL", "false"), "true"),
	}
}

func shouldDeadLetter(permanent bool, deliveryCount int64, maxRetries int) bool {
	if permanent {
		return true
	}
	if maxRetries <= 1 {
		return true
	}
	return deliveryCount >= int64(maxRetries)
}

func connectRedis(ctx context.Context, rawURL string) (*redis.Client, error) {
	options, err := redis.ParseURL(rawURL)
	if err != nil {
		return nil, err
	}
	client := redis.NewClient(options)

	for attempt := 1; ; attempt++ {
		pingCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		err = client.Ping(pingCtx).Err()
		cancel()
		if err == nil {
			return client, nil
		}

		slog.InfoContext(ctx, "waiting_for_redis", "attempt", attempt, "error", err)
		select {
		case <-ctx.Done():
			_ = client.Close()
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

func ensureConsumerGroup(ctx context.Context, client *redis.Client, stream, group string) error {
	err := client.XGroupCreateMkStream(ctx, stream, group, "0").Err()
	if err == nil || strings.Contains(err.Error(), "BUSYGROUP") {
		return nil
	}
	return err
}

func ackMessage(ctx context.Context, client *redis.Client, cfg config, id string) {
	ackCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := client.XAck(ackCtx, cfg.Stream, cfg.Group, id).Err(); err != nil {
		slog.WarnContext(ctx, "xack_failed", "job_id", id, "error", err)
	}
}

func deliveryCountForMessage(ctx context.Context, client *redis.Client, cfg config, id string) (int64, bool, error) {
	if client == nil {
		return 0, false, errors.New("redis client is nil")
	}
	checkCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	pending, err := client.XPendingExt(checkCtx, &redis.XPendingExtArgs{
		Stream: cfg.Stream,
		Group:  cfg.Group,
		Start:  id,
		End:    id,
		Count:  1,
	}).Result()
	if err != nil {
		return 0, false, err
	}
	if len(pending) == 0 {
		return 0, false, nil
	}
	deliveries := pending[0].RetryCount
	if deliveries <= 0 {
		deliveries = 1
	}
	return deliveries, true, nil
}

const deadLetterAndAckScript = `
local pending = redis.call('XPENDING', KEYS[1], ARGV[2], ARGV[1], ARGV[1], 1)
if #pending == 0 then
  return -1
end
local marker = redis.call('GET', KEYS[3])
if marker then
  return redis.call('XACK', KEYS[1], ARGV[2], ARGV[1])
end
local fields = {}
for index = 3, #ARGV do
  fields[index - 2] = ARGV[index]
end
local deadID = redis.call('XADD', KEYS[2], 'MAXLEN', '~', '1000', '*', unpack(fields))
redis.call('SET', KEYS[3], deadID, 'EX', '86400')
return redis.call('XACK', KEYS[1], ARGV[2], ARGV[1])
`

var errMessageNotPending = errors.New("image job is no longer pending")

// deadLetter 先可靠写入死信，再确认源消息，避免故障时丢失 PEL 消息。
// 去重标记覆盖 XACK 失败后的重试，防止同一源消息产生重复死信。
func deadLetter(ctx context.Context, client *redis.Client, cfg config, message redis.XMessage, jobErr error) error {
	values := make(map[string]interface{}, len(message.Values)+3)
	for key, value := range message.Values {
		values[key] = value
	}
	values["error"] = jobErr.Error()
	values["original_id"] = message.ID
	values["failed_at"] = time.Now().UTC().Format(time.RFC3339)

	args := []interface{}{message.ID, cfg.Group}
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		args = append(args, key, fmt.Sprint(values[key]))
	}
	markerKey := cfg.Stream + ":dead:done:" + cfg.Group + ":" + message.ID
	dlqCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	result, err := client.Eval(dlqCtx, deadLetterAndAckScript,
		[]string{cfg.Stream, cfg.Stream + ":dead", markerKey}, args...).Result()
	if err != nil {
		slog.WarnContext(ctx, "dead_letter_failed", "job_id", message.ID, "error", err)
	}
	if err == nil {
		if value, ok := result.(int64); ok && value == -1 {
			return errMessageNotPending
		}
	}
	return err
}

func handleFailure(ctx context.Context, client *redis.Client, cfg config, m *workerMetrics, message redis.XMessage, jobErr error, permanent bool) {
	deliveries, pending, err := deliveryCountForMessage(ctx, client, cfg, message.ID)
	if err != nil {
		slog.WarnContext(ctx, "image_job_pending_lookup_failed", "job_id", message.ID, "error", err)
		return
	}
	if !pending {
		slog.WarnContext(ctx, "image_job_not_pending", "job_id", message.ID)
		return
	}
	if shouldDeadLetter(permanent, deliveries, cfg.MaxRetries) {
		if err := deadLetter(ctx, client, cfg, message, jobErr); err != nil {
			if !errors.Is(err, errMessageNotPending) && m != nil {
				atomic.AddInt64(&m.dlqFailedTotal, 1)
			}
			return
		}
		slog.ErrorContext(ctx, "image_job_dead_lettered", "job_id", message.ID, "deliveries", deliveries, "permanent", permanent, "error", jobErr)
		if m != nil {
			atomic.AddInt64(&m.dlqTotal, 1)
		}
		return
	}
	slog.WarnContext(ctx, "image_job_retry_scheduled", "job_id", message.ID, "deliveries", deliveries, "max_retries", cfg.MaxRetries, "error", jobErr)
	if m != nil {
		atomic.AddInt64(&m.retriedTotal, 1)
	}
}

func readStringField(values map[string]interface{}, key string) string {
	value, _ := values[key].(string)
	return value
}

func parseImageEvent(values map[string]interface{}) (contract.ImageOptimizeEventV1, error) {
	version, err := strconv.Atoi(readStringField(values, "version"))
	if err != nil {
		return contract.ImageOptimizeEventV1{}, fmt.Errorf("invalid version field: %w", err)
	}

	event := contract.ImageOptimizeEventV1{
		Version:     version,
		Path:        readStringField(values, "path"),
		Kind:        readStringField(values, "kind"),
		Filename:    readStringField(values, "filename"),
		Traceparent: readStringField(values, "traceparent"),
	}
	if err = event.Validate(); err != nil {
		return contract.ImageOptimizeEventV1{}, err
	}

	return event, nil
}

func runCodecSidecar(ctx context.Context, cfg config, uploadRoot, relativePath string, quality int) {
	absolutePath, err := imageproc.ResolvePath(uploadRoot, relativePath)
	if err != nil {
		slog.WarnContext(ctx, "codec_sidecar_skipped", "path", relativePath, "error", err)
		return
	}
	command := exec.CommandContext(ctx, cfg.CodecBin, absolutePath, filepath.Dir(absolutePath), strconv.Itoa(quality))
	output, err := command.CombinedOutput()
	if err != nil {
		slog.WarnContext(ctx, "codec_sidecar_failed", "path", relativePath, "error", err, "output", strings.TrimSpace(string(output)))
		return
	}
	slog.InfoContext(ctx, "codec_sidecar_encoded", "path", relativePath, "result", strings.TrimSpace(string(output)))
}

func handleMessage(ctx context.Context, client *redis.Client, objects *objectstore.Store, cfg config, m *workerMetrics, message redis.XMessage) {
	started := time.Now()
	if m != nil {
		atomic.AddInt64(&m.inFlight, 1)
		defer func() {
			atomic.AddInt64(&m.inFlight, -1)
			atomic.AddInt64(&m.durationMsTotal, time.Since(started).Milliseconds())
			atomic.AddInt64(&m.durationCount, 1)
		}()
	}

	event, err := parseImageEvent(message.Values)
	if err != nil {
		handleFailure(ctx, client, cfg, m, message, err, true)
		return
	}

	jobCtx, span := otel.Tracer("unimart-image-worker").Start(
		telemetry.ContextFromTraceparent(ctx, event.Traceparent),
		"image.optimize",
		trace.WithSpanKind(trace.SpanKindConsumer),
	)
	defer span.End()
	span.SetAttributes(
		attribute.String("job.id", message.ID),
		attribute.String("image.path", event.Path),
		attribute.String("image.kind", event.Kind),
	)

	uploadRoot := cfg.UploadDir
	var tempDir string
	if objects != nil {
		tempDir, err = os.MkdirTemp("", "unimart-worker-*")
		if err != nil {
			handleFailure(jobCtx, client, cfg, m, message, err, false)
			return
		}
		defer os.RemoveAll(tempDir)
		target := filepath.Join(tempDir, event.Path)
		if err = objects.Download(jobCtx, event.Path, target); err != nil {
			handleFailure(jobCtx, client, cfg, m, message, err, false)
			return
		}
		uploadRoot = tempDir
	}

	result, err := imageproc.OptimizeFile(uploadRoot, event.Path, imageproc.Options{
		MaxWidth:    cfg.MaxWidth,
		JPEGQuality: cfg.JPEGQuality,
	})
	if err != nil {
		handleFailure(jobCtx, client, cfg, m, message, err, true)
		return
	}

	switch result.Status {
	case imageproc.StatusOptimized:
		if m != nil {
			atomic.AddInt64(&m.optimizedTotal, 1)
			if saved := result.OriginalBytes - result.OutputBytes; saved > 0 {
				atomic.AddInt64(&m.bytesSavedTotal, saved)
			}
		}
		slog.InfoContext(jobCtx, "image_job_completed",
			"job_id", message.ID,
			"path", result.Path,
			"status", result.Status,
			"original_bytes", result.OriginalBytes,
			"output_bytes", result.OutputBytes,
			"original_size", fmt.Sprintf("%dx%d", result.OriginalWidth, result.OriginalHeight),
			"output_size", fmt.Sprintf("%dx%d", result.OutputWidth, result.OutputHeight),
		)
	case imageproc.StatusKeptOriginal:
		if m != nil {
			atomic.AddInt64(&m.keptOrigTotal, 1)
		}
		slog.InfoContext(jobCtx, "image_job_completed", "job_id", message.ID, "path", result.Path, "status", result.Status)
	default:
		if m != nil {
			atomic.AddInt64(&m.skippedTotal, 1)
		}
		slog.InfoContext(jobCtx, "image_job_completed", "job_id", message.ID, "path", result.Path, "status", result.Status)
	}

	if cfg.CodecBin != "" && (result.Status == imageproc.StatusOptimized || result.Status == imageproc.StatusKeptOriginal) {
		runCodecSidecar(jobCtx, cfg, uploadRoot, event.Path, cfg.JPEGQuality)
	}
	if objects != nil {
		absolutePath := filepath.Join(uploadRoot, event.Path)
		if result.Status == imageproc.StatusOptimized {
			if err = objects.Upload(jobCtx, event.Path, absolutePath, contentTypeForPath(event.Path)); err != nil {
				handleFailure(jobCtx, client, cfg, m, message, err, false)
				return
			}
		}
		ext := filepath.Ext(event.Path)
		base := strings.TrimSuffix(absolutePath, ext)
		for _, derivative := range []struct{ path, contentType string }{
			{base + ".avif", "image/avif"},
			{base + ".webp", "image/webp"},
		} {
			if _, statErr := os.Stat(derivative.path); statErr == nil {
				key := strings.TrimSuffix(event.Path, ext) + filepath.Ext(derivative.path)
				if err = objects.Upload(jobCtx, key, derivative.path, derivative.contentType); err != nil {
					slog.WarnContext(jobCtx, "image_derivative_upload_failed", "job_id", message.ID, "key", key, "error", err)
					handleFailure(jobCtx, client, cfg, m, message, err, false)
					return
				}
			}
		}
	}
	ackMessage(jobCtx, client, cfg, message.ID)
}

func reclaimPending(ctx context.Context, client *redis.Client, cfg config, m *workerMetrics, jobs chan<- redis.XMessage) {
	start := "0-0"
	for {
		if ctx.Err() != nil {
			return
		}
		claimed, nextStart, err := client.XAutoClaim(ctx, &redis.XAutoClaimArgs{
			Stream:   cfg.Stream,
			Group:    cfg.Group,
			Consumer: cfg.Consumer,
			MinIdle:  cfg.ClaimMinIdle,
			Start:    start,
			Count:    16,
		}).Result()
		if err != nil {
			if ctx.Err() == nil {
				slog.WarnContext(ctx, "xautoclaim_error", "error", err)
			}
			return
		}
		for _, msg := range claimed {
			if m != nil {
				atomic.AddInt64(&m.claimedTotal, 1)
			}
			select {
			case jobs <- msg:
			case <-ctx.Done():
				return
			}
		}
		if nextStart == "0-0" || len(claimed) == 0 {
			return
		}
		start = nextStart
	}
}

func metricsHandler(m *workerMetrics) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"unimart-image-worker"}`))
	})
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(w,
			"# HELP unimart_worker_up Image worker is serving.\n"+
				"# TYPE unimart_worker_up gauge\n"+
				"unimart_worker_up 1\n"+
				"# HELP unimart_worker_jobs_in_flight Current in-flight image optimization jobs.\n"+
				"# TYPE unimart_worker_jobs_in_flight gauge\n"+
				"unimart_worker_jobs_in_flight %d\n"+
				"# HELP unimart_worker_jobs_total Total image jobs processed by outcome.\n"+
				"# TYPE unimart_worker_jobs_total counter\n"+
				"unimart_worker_jobs_total{status=\"optimized\"} %d\n"+
				"unimart_worker_jobs_total{status=\"kept_original\"} %d\n"+
				"unimart_worker_jobs_total{status=\"skipped\"} %d\n"+
				"unimart_worker_jobs_total{status=\"retried\"} %d\n"+
				"unimart_worker_jobs_total{status=\"dead_letter\"} %d\n"+
				"# HELP unimart_worker_dead_letter_failures_total Dead-letter writes that failed and were left pending.\n"+
				"# TYPE unimart_worker_dead_letter_failures_total counter\n"+
				"unimart_worker_dead_letter_failures_total %d\n"+
				"# HELP unimart_worker_claimed_pending_total Pending jobs reclaimed via XAUTOCLAIM.\n"+
				"# TYPE unimart_worker_claimed_pending_total counter\n"+
				"unimart_worker_claimed_pending_total %d\n"+
				"# HELP unimart_worker_bytes_saved_total Total image bytes saved by optimization.\n"+
				"# TYPE unimart_worker_bytes_saved_total counter\n"+
				"unimart_worker_bytes_saved_total %d\n"+
				"# HELP unimart_worker_job_duration_ms_sum Sum of job processing durations in ms.\n"+
				"# TYPE unimart_worker_job_duration_ms_sum counter\n"+
				"unimart_worker_job_duration_ms_sum %d\n"+
				"# HELP unimart_worker_job_duration_ms_count Count of timed image jobs.\n"+
				"# TYPE unimart_worker_job_duration_ms_count counter\n"+
				"unimart_worker_job_duration_ms_count %d\n",
			atomic.LoadInt64(&m.inFlight),
			atomic.LoadInt64(&m.optimizedTotal),
			atomic.LoadInt64(&m.keptOrigTotal),
			atomic.LoadInt64(&m.skippedTotal),
			atomic.LoadInt64(&m.retriedTotal),
			atomic.LoadInt64(&m.dlqTotal),
			atomic.LoadInt64(&m.dlqFailedTotal),
			atomic.LoadInt64(&m.claimedTotal),
			atomic.LoadInt64(&m.bytesSavedTotal),
			atomic.LoadInt64(&m.durationMsTotal),
			atomic.LoadInt64(&m.durationCount),
		)
	})
	return mux
}

func run(ctx context.Context, cfg config) error {
	client, err := connectRedis(ctx, cfg.RedisURL)
	if err != nil {
		return err
	}
	defer client.Close()

	if err = ensureConsumerGroup(ctx, client, cfg.Stream, cfg.Group); err != nil {
		return err
	}

	objects, err := objectstore.NewWithOptions(objectstore.Options{
		Endpoint:        cfg.MinioEndpoint,
		AccessKey:       cfg.MinioAccessKey,
		SecretKey:       cfg.MinioSecretKey,
		Bucket:          cfg.MinioBucket,
		UseSSL:          cfg.MinioUseSSL,
		SkipBucketCheck: true,
	})
	if err != nil {
		slog.WarnContext(ctx, "object_storage_unavailable_fallback_local", "error", err)
	}

	metrics := &workerMetrics{}
	adminSrv := &http.Server{
		Addr:              ":" + cfg.MetricsPort,
		Handler:           metricsHandler(metrics),
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		if srvErr := adminSrv.ListenAndServe(); srvErr != nil && srvErr != http.ErrServerClosed {
			slog.Warn("worker_metrics_server_stopped", "error", srvErr)
		}
	}()
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = adminSrv.Shutdown(shutdownCtx)
	}()

	concurrency := cfg.Concurrency
	if concurrency < 1 {
		concurrency = 1
	}
	jobs := make(chan redis.XMessage, concurrency*2)
	var wg sync.WaitGroup
	for i := 0; i < concurrency; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for msg := range jobs {
				handleMessage(ctx, client, objects, cfg, metrics, msg)
			}
		}()
	}

	slog.InfoContext(ctx, "image_worker_ready",
		"stream", cfg.Stream,
		"group", cfg.Group,
		"consumer", cfg.Consumer,
		"uploads", cfg.UploadDir,
		"minio_enabled", objects != nil,
		"concurrency", concurrency,
		"max_retries", cfg.MaxRetries,
		"max_width", cfg.MaxWidth,
		"jpeg_quality", cfg.JPEGQuality,
	)

	reclaimPending(ctx, client, cfg, metrics, jobs)
	claimTicker := time.NewTicker(cfg.ClaimInterval)
	defer claimTicker.Stop()

	var claimWG sync.WaitGroup
	claimWG.Add(1)
	go func() {
		defer claimWG.Done()
		for {
			select {
			case <-ctx.Done():
				return
			case <-claimTicker.C:
				reclaimPending(ctx, client, cfg, metrics, jobs)
			}
		}
	}()

	for {
		if ctx.Err() != nil {
			break
		}

		streams, err := client.XReadGroup(ctx, &redis.XReadGroupArgs{
			Group:    cfg.Group,
			Consumer: cfg.Consumer,
			Streams:  []string{cfg.Stream, ">"},
			Count:    int64(concurrency * 2),
			Block:    cfg.Block,
		}).Result()
		if err != nil {
			if errors.Is(err, redis.Nil) {
				continue
			}
			if ctx.Err() != nil {
				break
			}
			slog.WarnContext(ctx, "xreadgroup_error", "error", err)
			select {
			case <-ctx.Done():
			case <-time.After(time.Second):
			}
			continue
		}

		for _, stream := range streams {
			for _, message := range stream.Messages {
				select {
				case jobs <- message:
				case <-ctx.Done():
				}
			}
		}
	}

	// Wait for the reclaimer goroutine to exit before closing jobs so it never sends on a closed channel.
	claimWG.Wait()
	close(jobs)
	wg.Wait()
	return nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	shutdownTelemetry, telErr := telemetry.Init(ctx, "unimart-image-worker")
	if telErr == nil {
		defer func() {
			flushCtx, flushCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer flushCancel()
			_ = shutdownTelemetry(flushCtx)
		}()
	}

	if err := run(ctx, loadConfig()); err != nil {
		slog.Error("image_worker_stopped_with_error", "error", err)
		os.Exit(1)
	}
	slog.Info("image_worker_stopped")
}
