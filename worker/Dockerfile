FROM golang:1.23-alpine AS builder

WORKDIR /src

COPY worker/go.mod worker/go.sum ./
RUN go mod download

COPY worker/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/image-worker ./cmd/worker

FROM alpine:3.20

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=builder /out/image-worker /app/image-worker

# Shares the uploads volume with the backend container; run with the same user model as backend for write access.
ENTRYPOINT ["/app/image-worker"]
