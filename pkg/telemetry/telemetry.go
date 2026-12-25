package telemetry

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	otellog "go.opentelemetry.io/otel/log"
	"go.opentelemetry.io/otel/propagation"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.26.0"
	"go.opentelemetry.io/otel/trace"
)

type traceLogHandler struct {
	service string
	next    slog.Handler
}

func (h *traceLogHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.next.Enabled(ctx, level)
}

func (h *traceLogHandler) Handle(ctx context.Context, record slog.Record) error {
	record.AddAttrs(slog.String("service", h.service))
	spanCtx := trace.SpanContextFromContext(ctx)
	if spanCtx.IsValid() {
		record.AddAttrs(
			slog.String("trace_id", spanCtx.TraceID().String()),
			slog.String("span_id", spanCtx.SpanID().String()),
		)
	}
	return h.next.Handle(ctx, record)
}

func (h *traceLogHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return &traceLogHandler{service: h.service, next: h.next.WithAttrs(attrs)}
}

func (h *traceLogHandler) WithGroup(name string) slog.Handler {
	return &traceLogHandler{service: h.service, next: h.next.WithGroup(name)}
}

type fanoutHandler struct {
	left  slog.Handler
	right slog.Handler
}

func (h *fanoutHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.left.Enabled(ctx, level) || h.right.Enabled(ctx, level)
}

func (h *fanoutHandler) Handle(ctx context.Context, record slog.Record) error {
	leftErr := h.left.Handle(ctx, record)
	rightErr := h.right.Handle(ctx, record)
	return errors.Join(leftErr, rightErr)
}

func (h *fanoutHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return &fanoutHandler{left: h.left.WithAttrs(attrs), right: h.right.WithAttrs(attrs)}
}

func (h *fanoutHandler) WithGroup(name string) slog.Handler {
	return &fanoutHandler{left: h.left.WithGroup(name), right: h.right.WithGroup(name)}
}

type otlpLogHandler struct {
	service string
	logger  otellog.Logger
	attrs   []slog.Attr
	groups  []string
}

func (h *otlpLogHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return true
}

func (h *otlpLogHandler) Handle(ctx context.Context, record slog.Record) error {
	entry := otellog.Record{}
	entry.SetTimestamp(record.Time)
	entry.SetObservedTimestamp(time.Now())
	entry.SetBody(attribute.StringValue(record.Message))
	entry.SetSeverity(mapSeverity(record.Level))
	entry.SetSeverityText(record.Level.String())

	attrs := []attribute.KeyValue{attribute.String("service", h.service)}
	for _, attr := range h.attrs {
		attrs = append(attrs, attribute.String(h.prefix(attr.Key), attr.Value.String()))
	}
	record.Attrs(func(attr slog.Attr) bool {
		attrs = append(attrs, attribute.String(h.prefix(attr.Key), attr.Value.String()))
		return true
	})
	entry.AddAttributes(attrs...)
	h.logger.Emit(ctx, entry)
	return nil
}

func (h *otlpLogHandler) prefix(key string) string {
	if len(h.groups) == 0 || key == "" {
		return key
	}
	return strings.Join(h.groups, ".") + "." + key
}

func (h *otlpLogHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	clone := *h
	clone.attrs = append(append([]slog.Attr{}, h.attrs...), attrs...)
	return &clone
}

func (h *otlpLogHandler) WithGroup(name string) slog.Handler {
	clone := *h
	clone.groups = append(append([]string{}, h.groups...), name)
	return &clone
}

func mapSeverity(level slog.Level) otellog.Severity {
	switch {
	case level >= slog.LevelError:
		return otellog.SeverityError
	case level >= slog.LevelWarn:
		return otellog.SeverityWarn
	case level >= slog.LevelInfo:
		return otellog.SeverityInfo
	default:
		return otellog.SeverityDebug
	}
}

// Init configures a W3C TraceContext propagator, a structured JSON slog default
// logger carrying service/trace_id/span_id, OTLP log export, and an OpenTelemetry
// TracerProvider shared across UniMart Go services.
func Init(ctx context.Context, serviceName string) (func(context.Context) error, error) {
	jsonHandler := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	var logProvider *sdklog.LoggerProvider
	var next slog.Handler = jsonHandler

	endpoint := strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"))
	if endpoint != "" {
		logExporterOpts := []otlploghttp.Option{}
		if strings.HasPrefix(endpoint, "http://") {
			logExporterOpts = append(logExporterOpts, otlploghttp.WithEndpoint(strings.TrimPrefix(endpoint, "http://")), otlploghttp.WithInsecure())
		} else if strings.HasPrefix(endpoint, "https://") {
			logExporterOpts = append(logExporterOpts, otlploghttp.WithEndpoint(strings.TrimPrefix(endpoint, "https://")))
		} else {
			logExporterOpts = append(logExporterOpts, otlploghttp.WithEndpoint(endpoint), otlploghttp.WithInsecure())
		}
		logExporter, logErr := otlploghttp.New(ctx, logExporterOpts...)
		if logErr == nil {
			logProvider = sdklog.NewLoggerProvider(
				sdklog.WithResource(resource.NewSchemaless(attribute.String("service.name", serviceName))),
				sdklog.WithProcessor(sdklog.NewBatchProcessor(logExporter)),
			)
			next = &fanoutHandler{
				left:  jsonHandler,
				right: &otlpLogHandler{service: serviceName, logger: logProvider.Logger(serviceName)},
			}
		}
	}

	logger := slog.New(&traceLogHandler{service: serviceName, next: next})
	slog.SetDefault(logger)

	res, err := resource.New(
		ctx,
		resource.WithAttributes(semconv.ServiceName(serviceName)),
	)
	if err != nil {
		return nil, err
	}

	opts := []sdktrace.TracerProviderOption{
		sdktrace.WithResource(res),
		sdktrace.WithSampler(sdktrace.AlwaysSample()),
	}

	if endpoint != "" {
		exporterOpts := []otlptracehttp.Option{}
		if strings.HasPrefix(endpoint, "http://") {
			exporterOpts = append(exporterOpts, otlptracehttp.WithEndpoint(strings.TrimPrefix(endpoint, "http://")), otlptracehttp.WithInsecure())
		} else if strings.HasPrefix(endpoint, "https://") {
			exporterOpts = append(exporterOpts, otlptracehttp.WithEndpoint(strings.TrimPrefix(endpoint, "https://")))
		} else {
			exporterOpts = append(exporterOpts, otlptracehttp.WithEndpoint(endpoint), otlptracehttp.WithInsecure())
		}
		exporter, expErr := otlptracehttp.New(ctx, exporterOpts...)
		if expErr != nil {
			slog.WarnContext(ctx, "otel exporter unavailable, falling back to local trace ids", "endpoint", endpoint, "error", expErr)
		} else {
			opts = append(opts, sdktrace.WithBatcher(exporter))
		}
	}

	provider := sdktrace.NewTracerProvider(opts...)
	otel.SetTracerProvider(provider)
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
		propagation.TraceContext{},
		propagation.Baggage{},
	))

	return func(shutdownCtx context.Context) error {
		traceErr := provider.Shutdown(shutdownCtx)
		if logProvider == nil {
			return traceErr
		}
		return errors.Join(traceErr, logProvider.Shutdown(shutdownCtx))
	}, nil
}

// TraceparentFromContext serializes the active span context as a W3C traceparent header.
func TraceparentFromContext(ctx context.Context) string {
	carrier := propagation.MapCarrier{}
	otel.GetTextMapPropagator().Inject(ctx, carrier)
	return carrier.Get("traceparent")
}

// ContextFromTraceparent attaches an incoming W3C traceparent header to ctx.
func ContextFromTraceparent(ctx context.Context, traceparent string) context.Context {
	if strings.TrimSpace(traceparent) == "" {
		return ctx
	}
	carrier := propagation.MapCarrier{"traceparent": strings.TrimSpace(traceparent)}
	return otel.GetTextMapPropagator().Extract(ctx, carrier)
}

// ExtractHTTP extracts incoming W3C trace context headers from an HTTP request.
func ExtractHTTP(r *http.Request) context.Context {
	return otel.GetTextMapPropagator().Extract(r.Context(), propagation.HeaderCarrier(r.Header))
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// HTTPMiddleware extracts incoming traceparent headers, opens a server span,
// echoes traceparent and X-Request-ID on the response, and emits a JSON access log.
func HTTPMiddleware(serviceName string) func(http.Handler) http.Handler {
	tracer := otel.Tracer(serviceName)
	propagator := otel.GetTextMapPropagator()

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx := propagator.Extract(r.Context(), propagation.HeaderCarrier(r.Header))
			ctx, span := tracer.Start(ctx, r.Method+" "+r.URL.Path, trace.WithSpanKind(trace.SpanKindServer))
			defer span.End()

			span.SetAttributes(
				attribute.String("http.method", r.Method),
				attribute.String("url.path", r.URL.Path),
			)

			traceID := span.SpanContext().TraceID().String()
			if traceID != "" && traceID != "00000000000000000000000000000000" {
				w.Header().Set("X-Request-ID", traceID)
			}
			propagator.Inject(ctx, propagation.HeaderCarrier(w.Header()))

			recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			started := time.Now()
			next.ServeHTTP(recorder, r.WithContext(ctx))
			durationMs := float64(time.Since(started).Microseconds()) / 1000.0

			span.SetAttributes(attribute.Int("http.status_code", recorder.status))
			if recorder.status >= http.StatusInternalServerError {
				span.SetStatus(codes.Error, http.StatusText(recorder.status))
			}

			slog.InfoContext(ctx, "http_request",
				"method", r.Method,
				"path", r.URL.Path,
				"status", recorder.status,
				"duration_ms", durationMs,
			)
		})
	}
}
