# UniMart Image Worker

Go service that asynchronously optimizes uploaded images and generates AVIF/WebP derivatives via the `codec-rust` sidecar. It consumes a Redis Stream written by `api/` after each successful upload (multipart or presigned MinIO direct upload).

## Flow

```text
api upload / complete → object saved in MinIO (or UPLOAD_DIR fallback)
                      → XADD unimart:image:optimize {version, path, kind, filename, traceparent}
                                                    │
                                                    ▼
Go worker (consumer group) → XREADGROUP → download object from MinIO (or local UPLOAD_DIR)
    → resize if width > IMAGE_MAX_WIDTH (CatmullRom) & re-encode (JPEG/PNG)
    → replace original object only if bytes shrink
    → invoke codec-rust sidecar (CODEC_SIDECAR_BIN) to encode .avif & .webp derivatives
    → upload derivatives back to MinIO alongside the original key
    → XACK success; copy failures to unimart:image:optimize:dead + XACK
```

## Environment Variables

| Variable                      | Default                                 | Description                                                                       |
| ----------------------------- | --------------------------------------- | --------------------------------------------------------------------------------- |
| `REDIS_URL`                   | `redis://localhost:6379`                | Redis connection string                                                           |
| `MINIO_ENDPOINT`              | _(empty = local `UPLOAD_DIR` fallback)_ | MinIO/S3 endpoint (`minio:9000` in Compose)                                       |
| `MINIO_ACCESS_KEY`            | `minioadmin`                            | MinIO access key                                                                  |
| `MINIO_SECRET_KEY`            | `minioadmin`                            | MinIO secret key                                                                  |
| `MINIO_BUCKET`                | `unimart-uploads`                       | Target object storage bucket                                                      |
| `MINIO_USE_SSL`               | `false`                                 | Enable TLS for MinIO requests                                                     |
| `UPLOAD_DIR`                  | `uploads`                               | Local uploads root used only when `MINIO_ENDPOINT` is empty                       |
| `CODEC_SIDECAR_BIN`           | _(empty = skip AVIF/WebP)_              | Path to the compiled `unimart-codec` Rust binary (`/app/unimart-codec` in Docker) |
| `IMAGE_OPTIMIZE_STREAM`       | `unimart:image:optimize`                | Input stream name                                                                 |
| `IMAGE_WORKER_GROUP`          | `image-workers`                         | Consumer group name                                                               |
| `IMAGE_WORKER_CONSUMER`       | `<hostname>-<pid>`                      | Consumer name inside the group                                                    |
| `IMAGE_MAX_WIDTH`             | `1600`                                  | Downsize images wider than this, preserving aspect ratio                          |
| `IMAGE_JPEG_QUALITY`          | `82`                                    | JPEG re-encode quality (1–100)                                                    |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | _(empty = local trace IDs)_             | OTLP HTTP endpoint for traces and structured logs                                 |

## Behavior & Safety

- **Never corrupts uploads:** all transforms run in isolated temp files; the original object is overwritten only when the re-encoded bytes are strictly smaller.
- **Content negotiation ready:** `.avif` and `.webp` derivatives are stored under `<key>.avif` and `<key>.webp` so `api/internal/handler/upload.go` (`ServeObject`) can serve them automatically when clients send `Accept: image/avif` or `Accept: image/webp`.
- **Idempotent / retry-safe:** re-processing the same job is harmless (always reads current bytes and applies the same rules).
- **Versioned contract:** stream jobs must include `version: 1`, `path`, `kind`, `filename`, and pass the Go struct validator generated from `contracts/events/image-optimize.v1.schema.json`. Unknown versions and malformed payloads go to the dead-letter stream.
- **Path safety:** stream-supplied paths must be relative and free of traversal segments; invalid paths are rejected and dead-lettered.
- **Poison messages:** after logging the error, failed jobs are copied to `<stream>:dead` with the original fields plus `error`, `original_id`, and `failed_at`, then acknowledged so one bad file does not block the group.

## Local Development

```bash
cd worker
go vet ./...
go test -cover ./...
REDIS_URL=redis://localhost:6379 UPLOAD_DIR=../uploads go run ./cmd/worker
```

## Docker

Built and orchestrated by the root `docker-compose.yml` (`image-worker` service). Its multi-stage `worker/Dockerfile` builds `codec-rust` and packages `/app/unimart-codec` alongside the Go worker binary, reading and writing directly against MinIO with no shared local upload volume.
