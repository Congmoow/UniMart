FROM rust:1.100-alpine AS codec-builder
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY codec-rust/Cargo.toml codec-rust/Cargo.lock ./
# cargo refuses to resolve a manifest without a target, so a stub keeps the
# dependency layer cacheable before the real sources are copied in.
RUN mkdir -p src && echo 'fn main() {}' > src/main.rs && cargo fetch --locked
COPY codec-rust/src ./src
RUN cargo build --release --locked

FROM golang:1.26-alpine AS builder
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}

WORKDIR /src

COPY pkg/go.mod pkg/go.sum ./pkg/
COPY worker/go.mod worker/go.sum ./worker/
WORKDIR /src/worker
RUN go mod download

WORKDIR /src
COPY pkg/ ./pkg/
COPY worker/ ./worker/
WORKDIR /src/worker
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/image-worker ./cmd/worker

FROM alpine:3.20

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=builder /out/image-worker /app/image-worker
COPY --from=codec-builder /src/target/release/unimart-codec /app/unimart-codec

# Reads and writes optimized images and AVIF/WebP derivatives through MinIO/S3.
ENTRYPOINT ["/app/image-worker"]
