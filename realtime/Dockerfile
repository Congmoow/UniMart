FROM golang:1.26-alpine AS builder
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /src
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY realtime/go.mod realtime/go.sum ./realtime/
WORKDIR /src/realtime
RUN go mod download
WORKDIR /src
COPY pkg/ ./pkg/
COPY realtime/ ./realtime/
WORKDIR /src/realtime
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/realtime ./cmd/realtime

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=builder /out/realtime /app/realtime
EXPOSE 8081
ENTRYPOINT ["/app/realtime"]
