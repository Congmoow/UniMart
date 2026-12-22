FROM golang:1.26-alpine AS builder
WORKDIR /src
COPY realtime/go.mod realtime/go.sum ./
RUN go mod download
COPY realtime/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/realtime ./cmd/realtime

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=builder /out/realtime /app/realtime
EXPOSE 8081
ENTRYPOINT ["/app/realtime"]
