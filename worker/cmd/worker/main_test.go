package main

import (
	"context"
	"testing"
)

func TestParseImageEventAcceptsOptionalTraceparent(t *testing.T) {
	event, err := parseImageEvent(map[string]interface{}{
		"version":     "1",
		"path":        "products/1700000000-abc.jpg",
		"kind":        "products",
		"filename":    "1700000000-abc.jpg",
		"traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if event.Traceparent == "" {
		t.Fatal("expected traceparent to be preserved")
	}

	if _, err = parseImageEvent(map[string]interface{}{
		"version":  "2",
		"path":     "products/a.jpg",
		"kind":     "products",
		"filename": "a.jpg",
	}); err == nil {
		t.Fatal("expected unsupported version error")
	}
}

func TestContentTypeForPath(t *testing.T) {
	cases := map[string]string{
		"products/a.png":  "image/png",
		"products/a.jpg":  "image/jpeg",
		"products/a.JPEG": "image/jpeg",
		"chat/a.gif":      "image/gif",
		"avatars/a.webp":  "image/webp",
		"products/a.avif": "image/avif",
	}
	for path, want := range cases {
		if got := contentTypeForPath(path); got != want {
			t.Fatalf("contentTypeForPath(%q)=%q want %q", path, got, want)
		}
	}
}

func TestRunCodecSidecarMissingBinaryDoesNotPanic(t *testing.T) {
	runCodecSidecar(context.Background(), config{CodecBin: "/nonexistent/unimart-codec"}, t.TempDir(), "products/a.jpg", 82)
}
