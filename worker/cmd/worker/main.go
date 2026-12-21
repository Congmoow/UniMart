package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/worker/internal/contract"
	"github.com/Congmoow/UniMart/worker/internal/imageproc"
	"github.com/Congmoow/UniMart/worker/internal/objectstore"
	"github.com/Congmoow/UniMart/worker/internal/telemetry"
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
)

type config struct {
	RedisURL       string
	Stream         string
	Group          string
	Consumer       string
	UploadDir      string
	MaxWidth       int
	JPEGQuality    int
	Block          time.Duration
	CodecBin       string
	MinioEndpoint  string
	MinioAccessKey string
	MinioSecretKey string
	MinioBucket    string
	MinioUseSSL    bool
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
		Block:          5 * time.Second,
		CodecBin:       strings.TrimSpace(os.Getenv("CODEC_SIDECAR_BIN")),
		MinioEndpoint:  strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinioAccessKey: envOrDefault("MINIO_ACCESS_KEY", "minioadmin"),
		MinioSecretKey: envOrDefault("MINIO_SECRET_KEY", "minioadmin"),
		MinioBucket:    envOrDefault("MINIO_BUCKET", "unimart-uploads"),
		MinioUseSSL:    strings.EqualFold(envOrDefault("MINIO_USE_SSL", "false"), "true"),
	}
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

func deadLetter(ctx context.Context, client *redis.Client, cfg config, message redis.XMessage, jobErr error) {
	values := make(map[string]interface{}, len(message.Values)+3)
	for key, value := range message.Values {
		values[key] = value
	}
	values["error"] = jobErr.Error()
	values["original_id"] = message.ID
	values["failed_at"] = time.Now().UTC().Format(time.RFC3339)

	dlqCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	err := client.XAdd(dlqCtx, &redis.XAddArgs{
		Stream: cfg.Stream + ":dead",
		MaxLen: 1000,
		Approx: true,
		Values: values,
	}).Err()
	if err != nil {
		slog.WarnContext(ctx, "dead_letter_failed", "job_id", message.ID, "error", err)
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

func handleMessage(ctx context.Context, client *redis.Client, objects *objectstore.Store, cfg config, message redis.XMessage) {
	event, err := parseImageEvent(message.Values)
	if err != nil {
		slog.WarnContext(ctx, "image_job_rejected", "job_id", message.ID, "error", err)
		deadLetter(ctx, client, cfg, message, err)
		ackMessage(ctx, client, cfg, message.ID)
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
			slog.ErrorContext(jobCtx, "image_job_tempdir_failed", "job_id", message.ID, "error", err)
			deadLetter(jobCtx, client, cfg, message, err)
			ackMessage(jobCtx, client, cfg, message.ID)
			return
		}
		defer os.RemoveAll(tempDir)
		target := filepath.Join(tempDir, event.Path)
		if err = objects.Download(jobCtx, event.Path, target); err != nil {
			slog.ErrorContext(jobCtx, "image_job_download_failed", "job_id", message.ID, "path", event.Path, "error", err)
			deadLetter(jobCtx, client, cfg, message, err)
			ackMessage(jobCtx, client, cfg, message.ID)
			return
		}
		uploadRoot = tempDir
	}

	result, err := imageproc.OptimizeFile(uploadRoot, event.Path, imageproc.Options{
		MaxWidth:    cfg.MaxWidth,
		JPEGQuality: cfg.JPEGQuality,
	})
	if err != nil {
		slog.ErrorContext(jobCtx, "image_job_failed", "job_id", message.ID, "path", event.Path, "error", err)
		deadLetter(jobCtx, client, cfg, message, err)
		ackMessage(jobCtx, client, cfg, message.ID)
		return
	}

	if result.Status == imageproc.StatusOptimized {
		slog.InfoContext(jobCtx, "image_job_completed",
			"job_id", message.ID,
			"path", result.Path,
			"status", result.Status,
			"original_bytes", result.OriginalBytes,
			"output_bytes", result.OutputBytes,
			"original_size", fmt.Sprintf("%dx%d", result.OriginalWidth, result.OriginalHeight),
			"output_size", fmt.Sprintf("%dx%d", result.OutputWidth, result.OutputHeight),
		)
	} else {
		slog.InfoContext(jobCtx, "image_job_completed",
			"job_id", message.ID,
			"path", result.Path,
			"status", result.Status,
		)
	}

	if cfg.CodecBin != "" && (result.Status == imageproc.StatusOptimized || result.Status == imageproc.StatusKeptOriginal) {
		runCodecSidecar(jobCtx, cfg, uploadRoot, event.Path, cfg.JPEGQuality)
	}
	if objects != nil {
		absolutePath := filepath.Join(uploadRoot, event.Path)
		if result.Status == imageproc.StatusOptimized {
			if err = objects.Upload(jobCtx, event.Path, absolutePath, contentTypeForPath(event.Path)); err != nil {
				slog.ErrorContext(jobCtx, "image_job_upload_failed", "job_id", message.ID, "path", event.Path, "error", err)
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
				}
			}
		}
	}
	ackMessage(jobCtx, client, cfg, message.ID)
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

	objects, err := objectstore.New(cfg.MinioEndpoint, cfg.MinioAccessKey, cfg.MinioSecretKey, cfg.MinioBucket, cfg.MinioUseSSL)
	if err != nil {
		slog.WarnContext(ctx, "object_storage_unavailable_fallback_local", "error", err)
	}

	slog.InfoContext(ctx, "image_worker_ready",
		"stream", cfg.Stream,
		"group", cfg.Group,
		"consumer", cfg.Consumer,
		"uploads", cfg.UploadDir,
		"minio_enabled", objects != nil,
		"max_width", cfg.MaxWidth,
		"jpeg_quality", cfg.JPEGQuality,
	)

	for {
		select {
		case <-ctx.Done():
			return nil
		default:
		}

		streams, err := client.XReadGroup(ctx, &redis.XReadGroupArgs{
			Group:    cfg.Group,
			Consumer: cfg.Consumer,
			Streams:  []string{cfg.Stream, ">"},
			Count:    8,
			Block:    cfg.Block,
		}).Result()
		if err != nil {
			if errors.Is(err, redis.Nil) {
				continue
			}
			if ctx.Err() != nil {
				return nil
			}
			slog.WarnContext(ctx, "xreadgroup_error", "error", err)
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(time.Second):
			}
			continue
		}

		for _, stream := range streams {
			for _, message := range stream.Messages {
				handleMessage(ctx, client, objects, cfg, message)
			}
		}
	}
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
