# UniMart Image Worker

Go service that asynchronously optimizes uploaded images. It consumes a Redis Stream written by the backend after each successful upload.

## Flow

```
backend upload → save file under UPLOAD_DIR → XADD unimart:image:optimize {path, kind, filename}
                                                    │
                                                    ▼
Go worker (consumer group) → XREADGROUP → decode JPEG/PNG
    → resize if width > IMAGE_MAX_WIDTH (CatmullRom)
    → re-encode (JPEG quality / PNG best compression) to temp file
    → replace original only if bytes shrink (atomic rename)
    → XACK success; copy failures to unimart:image:optimize:dead + XACK
```

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |
| `UPLOAD_DIR` | `uploads` | Shared uploads directory root (same volume as backend) |
| `IMAGE_OPTIMIZE_STREAM` | `unimart:image:optimize` | Input stream name |
| `IMAGE_WORKER_GROUP` | `image-workers` | Consumer group name |
| `IMAGE_WORKER_CONSUMER` | `<hostname>-<pid>` | Consumer name inside the group |
| `IMAGE_MAX_WIDTH` | `1600` | Downsize images wider than this, preserving aspect ratio |
| `IMAGE_JPEG_QUALITY` | `82` | JPEG re-encode quality (1–100) |

## Behavior & Safety

- **Never corrupts uploads:** all output goes to a hidden temp file in the same directory; the original is replaced with `os.Rename` only when the result is smaller. Temp files are removed on errors or no-op runs.
- **Idempotent / retry-safe:** re-processing the same job is harmless (always reads current file and applies the same rules).
- **Versioned contract:** stream jobs must include `version: 1`, `path`, `kind`, `filename`, and pass the Go struct validator generated from `contracts/events/image-optimize.v1.schema.json`. Unknown versions and malformed payloads go to the dead-letter stream.
- **Path safety:** stream-supplied paths must be relative and stay inside `UPLOAD_DIR`; traversal/absolute paths are rejected and dead-lettered.
- **Scope:** JPEG and PNG are optimized. GIF (animations) and WebP pass through untouched and are acknowledged as `skipped`.
- **Poison messages:** after logging the error, failed jobs are copied to `<stream>:dead` with the original fields plus `error`, `original_id`, and `failed_at`, then acknowledged so one bad file does not block the group.

## Local Development

```bash
cd worker
go vet ./...
go test ./...
REDIS_URL=redis://localhost:6379 UPLOAD_DIR=../uploads go run ./cmd/worker
```

## Docker

Built and orchestrated by the root `docker-compose.yml` (`image-worker` service); it mounts the same `backend-uploads` volume as the backend and depends on the healthy `redis` service.
