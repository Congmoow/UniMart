package telemetry

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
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

	slog.SetDefault(slog.New(&traceLogHandler{
		service: serviceName,
		next:    next,
	}))

	res, err := resource.New(ctx, resource.WithAttributes(semconv.ServiceName(serviceName)))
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

func ContextFromTraceparent(ctx context.Context, traceparent string) context.Context {
	if strings.TrimSpace(traceparent) == "" {
		return ctx
	}
	carrier := propagation.MapCarrier{"traceparent": strings.TrimSpace(traceparent)}
	return otel.GetTextMapPropagator().Extract(ctx, carrier)
}
