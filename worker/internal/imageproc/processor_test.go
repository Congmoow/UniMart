package imageproc

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeNoiseJPEG(t *testing.T, path string, width, height int) int64 {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	rng := rand.New(rand.NewSource(42))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.SetRGBA(x, y, color.RGBA{
				R: uint8(rng.Intn(256)),
				G: uint8(rng.Intn(256)),
				B: uint8(rng.Intn(256)),
				A: 255,
			})
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	file, err := os.Create(path)
	if err != nil {
		t.Fatalf("create jpeg failed: %v", err)
	}
	defer file.Close()
	if err := jpeg.Encode(file, img, &jpeg.Options{Quality: 100}); err != nil {
		t.Fatalf("encode jpeg failed: %v", err)
	}
	info, err := file.Stat()
	if err != nil {
		t.Fatalf("stat jpeg failed: %v", err)
	}
	return info.Size()
}

func writeNoisePNG(t *testing.T, path string, width, height int, level png.CompressionLevel) int64 {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.SetRGBA(x, y, color.RGBA{
				R: uint8(x * 255 / max(width, 1)),
				G: uint8(y * 255 / max(height, 1)),
				B: uint8((x + y) * 255 / max(width+height, 1)),
				A: 255,
			})
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	file, err := os.Create(path)
	if err != nil {
		t.Fatalf("create png failed: %v", err)
	}
	defer file.Close()
	encoder := png.Encoder{CompressionLevel: level}
	if err := encoder.Encode(file, img); err != nil {
		t.Fatalf("encode png failed: %v", err)
	}
	info, err := file.Stat()
	if err != nil {
		t.Fatalf("stat png failed: %v", err)
	}
	return info.Size()
}

func decodeBounds(t *testing.T, path string) image.Rectangle {
	t.Helper()
	file, err := os.Open(path)
	if err != nil {
		t.Fatalf("open image failed: %v", err)
	}
	defer file.Close()
	img, _, err := image.Decode(file)
	if err != nil {
		t.Fatalf("decode image failed: %v", err)
	}
	return img.Bounds()
}

func TestOptimizeJPEGResizesAndShrinks(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "products", "big.jpg")
	originalBytes := writeNoiseJPEG(t, target, 2000, 1200)

	result, err := OptimizeFile(root, "products/big.jpg", Options{MaxWidth: 800, JPEGQuality: 80})
	if err != nil {
		t.Fatalf("OptimizeFile failed: %v", err)
	}

	if result.Status != StatusOptimized {
		t.Fatalf("expected status optimized, got %s", result.Status)
	}
	if result.OutputWidth != 800 || result.OutputHeight != 480 {
		t.Fatalf("expected 800x480 output, got %dx%d", result.OutputWidth, result.OutputHeight)
	}
	if result.OutputBytes >= originalBytes {
		t.Fatalf("expected optimized size smaller than %d, got %d", originalBytes, result.OutputBytes)
	}

	bounds := decodeBounds(t, target)
	if bounds.Dx() != 800 || bounds.Dy() != 480 {
		t.Fatalf("expected resized file 800x480, got %dx%d", bounds.Dx(), bounds.Dy())
	}

	entries, err := os.ReadDir(filepath.Dir(target))
	if err != nil {
		t.Fatalf("read dir failed: %v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".optimize-") {
			t.Fatalf("temp file was not cleaned up: %s", entry.Name())
		}
	}
}

func TestOptimizePNGCompressesWithoutResizing(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "avatars", "noise.png")
	originalBytes := writeNoisePNG(t, target, 600, 400, png.NoCompression)

	result, err := OptimizeFile(root, filepath.Join("avatars", "noise.png"), Options{MaxWidth: 1600})
	if err != nil {
		t.Fatalf("OptimizeFile failed: %v", err)
	}

	if result.Status != StatusOptimized {
		t.Fatalf("expected status optimized, got %s", result.Status)
	}
	if result.OutputWidth != 600 || result.OutputHeight != 400 {
		t.Fatalf("expected dimensions unchanged, got %dx%d", result.OutputWidth, result.OutputHeight)
	}
	if result.OutputBytes >= originalBytes {
		t.Fatalf("expected smaller png, original=%d output=%d", originalBytes, result.OutputBytes)
	}

	bounds := decodeBounds(t, target)
	if bounds.Dx() != 600 || bounds.Dy() != 400 {
		t.Fatalf("expected 600x400, got %dx%d", bounds.Dx(), bounds.Dy())
	}
}

func TestOptimizeKeepsOriginalWhenOutputIsNotSmaller(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "avatars", "tiny.png")
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}

	file, err := os.Create(target)
	if err != nil {
		t.Fatalf("create failed: %v", err)
	}
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(file, img); err != nil {
		t.Fatalf("encode failed: %v", err)
	}
	_ = file.Close()

	before, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read failed: %v", err)
	}

	result, err := OptimizeFile(root, "avatars/tiny.png", Options{MaxWidth: 1600})
	if err != nil {
		t.Fatalf("OptimizeFile failed: %v", err)
	}
	if result.Status != StatusKeptOriginal {
		t.Fatalf("expected kept_original, got %s", result.Status)
	}
	after, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read failed: %v", err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("original file should remain untouched when optimization does not shrink it")
	}
}

func TestOptimizeSkipsUnsupportedExtensions(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "chat", "animated.webp")
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	content := []byte("not actually webp but should pass through untouched")
	if err := os.WriteFile(target, content, 0o644); err != nil {
		t.Fatalf("write failed: %v", err)
	}

	result, err := OptimizeFile(root, "chat/animated.webp", Options{MaxWidth: 800})
	if err != nil {
		t.Fatalf("OptimizeFile failed: %v", err)
	}
	if result.Status != StatusSkipped {
		t.Fatalf("expected skipped, got %s", result.Status)
	}
	after, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read failed: %v", err)
	}
	if !bytes.Equal(content, after) {
		t.Fatal("skipped file content must not change")
	}
}

func TestResolvePathRejectsTraversalAndAbsolutePaths(t *testing.T) {
	root := t.TempDir()

	cases := []string{
		"../secret.jpg",
		"products/../../secret.jpg",
		"/etc/passwd",
		"",
	}
	for _, candidate := range cases {
		if _, err := ResolvePath(root, candidate); err == nil {
			t.Fatalf("expected error for %q", candidate)
		}
	}

	resolved, err := ResolvePath(root, "products/ok.png")
	if err != nil {
		t.Fatalf("expected valid path, got error: %v", err)
	}
	if !strings.HasPrefix(resolved, root) {
		t.Fatalf("resolved path %q must stay under %q", resolved, root)
	}
}

func TestOptimizeCorruptImageReturnsErrorAndLeavesFile(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "products", "broken.jpg")
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	content := []byte("definitely not a jpeg")
	if err := os.WriteFile(target, content, 0o644); err != nil {
		t.Fatalf("write failed: %v", err)
	}

	_, err := OptimizeFile(root, "products/broken.jpg", Options{MaxWidth: 800})
	if err == nil {
		t.Fatal("expected decode error for corrupt image")
	}
	after, readErr := os.ReadFile(target)
	if readErr != nil {
		t.Fatalf("read failed: %v", readErr)
	}
	if !bytes.Equal(content, after) {
		t.Fatal("corrupt file must remain untouched")
	}
}

func TestOptimizeMissingFileReturnsError(t *testing.T) {
	if _, err := OptimizeFile(t.TempDir(), "products/missing.jpg", Options{MaxWidth: 800}); err == nil {
		t.Fatal("expected error for missing file")
	}
}
