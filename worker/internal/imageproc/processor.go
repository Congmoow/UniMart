package imageproc

import (
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/image/draw"
)

// Status describes what OptimizeFile did with a job.
type Status string

const (
	StatusOptimized    Status = "optimized"
	StatusSkipped      Status = "skipped"
	StatusKeptOriginal Status = "kept_original"
)

// Options controls the compression output.
type Options struct {
	// MaxWidth downsizes images wider than this value while preserving aspect ratio. <= 0 disables resizing.
	MaxWidth int
	// JPEGQuality is the encoder quality (1-100); out-of-range values fall back to 82.
	JPEGQuality int
}

// Result captures the metadata logged for each processed image.
type Result struct {
	Status         Status
	Path           string
	OriginalWidth  int
	OriginalHeight int
	OutputWidth    int
	OutputHeight   int
	OriginalBytes  int64
	OutputBytes    int64
}

// SupportsExtension reports whether the worker optimizes this file type.
// GIF (animation) and WebP are intentionally skipped rather than re-encoded.
func SupportsExtension(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".jpg", ".jpeg", ".png":
		return true
	default:
		return false
	}
}

// ResolvePath maps a stream-provided relative path to an absolute file under uploadRoot,
// rejecting absolute paths and any attempt to escape the upload directory.
func ResolvePath(uploadRoot, relativePath string) (string, error) {
	trimmed := strings.TrimSpace(relativePath)
	if trimmed == "" {
		return "", errors.New("empty path")
	}
	if strings.HasPrefix(trimmed, "/") || strings.HasPrefix(trimmed, "\\") || filepath.IsAbs(trimmed) {
		return "", fmt.Errorf("absolute path not allowed: %q", relativePath)
	}

	rootAbs, err := filepath.Abs(uploadRoot)
	if err != nil {
		return "", fmt.Errorf("resolve upload root: %w", err)
	}

	cleaned := filepath.Clean(trimmed)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("path escapes upload root: %q", relativePath)
	}

	target := filepath.Join(rootAbs, cleaned)
	rel, err := filepath.Rel(rootAbs, target)
	if err != nil {
		return "", fmt.Errorf("resolve target path: %w", err)
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("path escapes upload root: %q", relativePath)
	}

	return target, nil
}

// OptimizeFile resizes (when wider than MaxWidth) and re-encodes a JPEG/PNG in place.
// It writes to a temp file first and only replaces the original when the output is smaller,
// so a failed job never corrupts an uploaded image.
func OptimizeFile(uploadRoot, relativePath string, opts Options) (Result, error) {
	result := Result{Path: relativePath}

	target, err := ResolvePath(uploadRoot, relativePath)
	if err != nil {
		return result, err
	}

	if !SupportsExtension(target) {
		result.Status = StatusSkipped
		return result, nil
	}

	info, err := os.Stat(target)
	if err != nil {
		return result, fmt.Errorf("stat image: %w", err)
	}
	result.OriginalBytes = info.Size()

	source, err := os.Open(target)
	if err != nil {
		return result, fmt.Errorf("open image: %w", err)
	}
	decoded, format, decodeErr := image.Decode(source)
	_ = source.Close()
	if decodeErr != nil {
		return result, fmt.Errorf("decode image: %w", decodeErr)
	}

	if format != "jpeg" && format != "png" {
		result.Status = StatusSkipped
		return result, nil
	}

	bounds := decoded.Bounds()
	originalWidth, originalHeight := bounds.Dx(), bounds.Dy()
	result.OriginalWidth = originalWidth
	result.OriginalHeight = originalHeight

	encodeImage := decoded
	outputWidth, outputHeight := originalWidth, originalHeight

	if opts.MaxWidth > 0 && originalWidth > opts.MaxWidth {
		outputWidth = opts.MaxWidth
		outputHeight = int(math.Round(float64(originalHeight) * float64(opts.MaxWidth) / float64(originalWidth)))
		if outputHeight < 1 {
			outputHeight = 1
		}

		resized := image.NewRGBA(image.Rect(0, 0, outputWidth, outputHeight))
		draw.CatmullRom.Scale(resized, resized.Bounds(), decoded, bounds, draw.Src, nil)
		encodeImage = resized
	}

	tempFile, err := os.CreateTemp(filepath.Dir(target), ".optimize-*")
	if err != nil {
		return result, fmt.Errorf("create temp file: %w", err)
	}
	tempPath := tempFile.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tempPath)
		}
	}()

	switch format {
	case "jpeg":
		err = jpeg.Encode(tempFile, encodeImage, &jpeg.Options{Quality: clampQuality(opts.JPEGQuality)})
	case "png":
		encoder := png.Encoder{CompressionLevel: png.BestCompression}
		err = encoder.Encode(tempFile, encodeImage)
	}
	if err != nil {
		_ = tempFile.Close()
		return result, fmt.Errorf("encode image: %w", err)
	}

	if err = tempFile.Sync(); err != nil {
		_ = tempFile.Close()
		return result, fmt.Errorf("sync temp file: %w", err)
	}
	if err = tempFile.Close(); err != nil {
		return result, fmt.Errorf("close temp file: %w", err)
	}

	tempInfo, err := os.Stat(tempPath)
	if err != nil {
		return result, fmt.Errorf("stat temp file: %w", err)
	}

	// 只有真正变小才覆盖原图，避免“越压越大”
	if tempInfo.Size() >= info.Size() {
		result.Status = StatusKeptOriginal
		result.OutputWidth = originalWidth
		result.OutputHeight = originalHeight
		result.OutputBytes = info.Size()
		return result, nil
	}

	if err = os.Chmod(tempPath, 0o644); err != nil {
		return result, fmt.Errorf("chmod temp file: %w", err)
	}
	if err = os.Rename(tempPath, target); err != nil {
		return result, fmt.Errorf("replace image: %w", err)
	}
	cleanupTemp = false

	result.Status = StatusOptimized
	result.OutputWidth = outputWidth
	result.OutputHeight = outputHeight
	result.OutputBytes = tempInfo.Size()
	return result, nil
}

func clampQuality(quality int) int {
	if quality <= 0 {
		return 82
	}
	if quality > 100 {
		return 100
	}
	return quality
}
