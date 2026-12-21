package main

import (
	"context"
	"errors"
	"fmt"
	"log"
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
	"github.com/redis/go-redis/v9"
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
		log.Printf("invalid %s=%q, using default %d", key, raw, fallback)
		return fallback
	}
	return parsed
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

		log.Printf("waiting for redis (attempt %d): %v", attempt, err)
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
	if err == nil {
		return nil
	}
	if strings.Contains(err.Error(), "BUSYGROUP") {
		return nil
	}
	return err
}

func ackMessage(ctx context.Context, client *redis.Client, cfg config, id string) {
	ackCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := client.XAck(ackCtx, cfg.Stream, cfg.Group, id).Err(); err != nil {
		log.Printf("xack failed for %s: %v", id, err)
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
		log.Printf("dead-letter failed for %s: %v", message.ID, err)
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
		Version:  version,
		Path:     readStringField(values, "path"),
		Kind:     readStringField(values, "kind"),
		Filename: readStringField(values, "filename"),
	}
	if err = event.Validate(); err != nil {
		return contract.ImageOptimizeEventV1{}, err
	}

	return event, nil
}

func runCodecSidecar(ctx context.Context, cfg config, uploadRoot, relativePath string, quality int) {
	absolutePath, err := imageproc.ResolvePath(uploadRoot, relativePath)
	if err != nil {
		log.Printf("codec sidecar skipped path=%s: %v", relativePath, err)
		return
	}
	command := exec.CommandContext(ctx, cfg.CodecBin, absolutePath, filepath.Dir(absolutePath), strconv.Itoa(quality))
	output, err := command.CombinedOutput()
	if err != nil {
		log.Printf("codec sidecar failed path=%s: %v: %s", relativePath, err, strings.TrimSpace(string(output)))
		return
	}
	log.Printf("codec sidecar encoded path=%s: %s", relativePath, strings.TrimSpace(string(output)))
}

func handleMessage(ctx context.Context, client *redis.Client, cfg config, message redis.XMessage) {
	event, err := parseImageEvent(message.Values)
	if err != nil {
		log.Printf("job %s rejected by contract: %v", message.ID, err)
		deadLetter(ctx, client, cfg, message, err)
		ackMessage(ctx, client, cfg, message.ID)
		return
	}

	objects, err := objectstore.New(cfg.MinioEndpoint, cfg.MinioAccessKey, cfg.MinioSecretKey, cfg.MinioBucket, cfg.MinioUseSSL)
	if err != nil {
		log.Printf("object storage unavailable, using local uploads: %v", err)
	}
	uploadRoot := cfg.UploadDir
	var tempDir string
	if objects != nil {
		tempDir, err = os.MkdirTemp("", "unimart-worker-*")
		if err != nil {
			log.Printf("job %s temp dir failed: %v", message.ID, err)
			deadLetter(ctx, client, cfg, message, err)
			ackMessage(ctx, client, cfg, message.ID)
			return
		}
		defer os.RemoveAll(tempDir)
		target := filepath.Join(tempDir, event.Path)
		if err = objects.Download(ctx, event.Path, target); err != nil {
			log.Printf("job %s download failed path=%q: %v", message.ID, event.Path, err)
			deadLetter(ctx, client, cfg, message, err)
			ackMessage(ctx, client, cfg, message.ID)
			return
		}
		uploadRoot = tempDir
	}

	result, err := imageproc.OptimizeFile(uploadRoot, event.Path, imageproc.Options{
		MaxWidth:    cfg.MaxWidth,
		JPEGQuality: cfg.JPEGQuality,
	})
	if err != nil {
		log.Printf("job %s failed path=%q: %v", message.ID, event.Path, err)
		deadLetter(ctx, client, cfg, message, err)
		ackMessage(ctx, client, cfg, message.ID)
		return
	}

	if result.Status == imageproc.StatusOptimized {
		log.Printf(
			"job %s path=%s status=%s bytes=%d->%d size=%dx%d->%dx%d",
			message.ID,
			result.Path,
			result.Status,
			result.OriginalBytes,
			result.OutputBytes,
			result.OriginalWidth,
			result.OriginalHeight,
			result.OutputWidth,
			result.OutputHeight,
		)
	} else {
		log.Printf("job %s path=%s status=%s", message.ID, result.Path, result.Status)
	}

	if cfg.CodecBin != "" && (result.Status == imageproc.StatusOptimized || result.Status == imageproc.StatusKeptOriginal) {
		runCodecSidecar(ctx, cfg, uploadRoot, event.Path, cfg.JPEGQuality)
	}
	if objects != nil {
		absolutePath := filepath.Join(uploadRoot, event.Path)
		if err = objects.Upload(ctx, event.Path, absolutePath, "image/jpeg"); err != nil {
			log.Printf("job %s upload failed path=%q: %v", message.ID, event.Path, err)
		}
		ext := filepath.Ext(event.Path)
		base := strings.TrimSuffix(absolutePath, ext)
		for _, derivative := range []struct{ path, contentType string }{
			{base + ".avif", "image/avif"},
			{base + ".webp", "image/webp"},
		} {
			if _, statErr := os.Stat(derivative.path); statErr == nil {
				key := strings.TrimSuffix(event.Path, ext) + filepath.Ext(derivative.path)
				if err = objects.Upload(ctx, key, derivative.path, derivative.contentType); err != nil {
					log.Printf("job %s derivative upload failed key=%s: %v", message.ID, key, err)
				}
			}
		}
	}
	ackMessage(ctx, client, cfg, message.ID)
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

	log.Printf(
		"image worker ready stream=%s group=%s consumer=%s uploads=%s maxWidth=%d jpegQuality=%d",
		cfg.Stream,
		cfg.Group,
		cfg.Consumer,
		cfg.UploadDir,
		cfg.MaxWidth,
		cfg.JPEGQuality,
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
			log.Printf("xreadgroup error: %v", err)
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(time.Second):
			}
			continue
		}

		for _, stream := range streams {
			for _, message := range stream.Messages {
				handleMessage(ctx, client, cfg, message)
			}
		}
	}
}

func main() {
	log.SetFlags(log.LstdFlags | log.LUTC)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if err := run(ctx, loadConfig()); err != nil {
		log.Printf("image worker stopped with error: %v", err)
		os.Exit(1)
	}
	log.Println("image worker stopped")
}
