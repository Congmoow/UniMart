package handler

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/pkg/objectstore"
	"github.com/Congmoow/UniMart/pkg/telemetry"
	"github.com/redis/go-redis/v9"
)

const (
	maxUploadSize       = 10 * 1024 * 1024
	presignExpiry       = 15 * time.Minute
	presignTicketTTL    = 16 * time.Minute
	presignTicketPrefix = "upload:presign:"
	uploadSandboxCSP    = "default-src 'none'; sandbox"
)

type uploadObjectStore interface {
	Put(ctx context.Context, key string, reader io.Reader, size int64, contentType string) error
	Open(ctx context.Context, key string) (io.ReadCloser, string, int64, error)
	Exists(ctx context.Context, key string) (bool, error)
	Delete(ctx context.Context, key string) error
	PresignPut(ctx context.Context, key string, expires time.Duration) (string, error)
}

type presignTicket struct {
	ownerID   int64
	expiresAt time.Time
}

type UploadHandler struct {
	uploadDir    string
	redis        *redis.Client
	objects      uploadObjectStore
	ticketMu     sync.Mutex
	localTickets map[string]presignTicket
}

func NewUploadHandler(uploadDir string, redisClient *redis.Client, objects *objectstore.Store) *UploadHandler {
	var storeInterface uploadObjectStore
	if objects != nil {
		storeInterface = objects
	}
	return &UploadHandler{
		uploadDir:    uploadDir,
		redis:        redisClient,
		objects:      storeInterface,
		localTickets: make(map[string]presignTicket),
	}
}

var allowedUploadExt = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".gif": true, ".webp": true}
var allowedServeExt = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".gif": true, ".webp": true, ".avif": true}
var allowedUploadKinds = map[string]bool{"avatars": true, "products": true, "chat": true}
var allowedUploadMIMEs = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/gif":  true,
	"image/webp": true,
}
var allowedServeMIMEs = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/gif":  true,
	"image/webp": true,
	"image/avif": true,
}

func (h *UploadHandler) storePresignTicket(ctx context.Context, key string, ownerID int64) error {
	if h.redis != nil {
		return h.redis.Set(ctx, presignTicketPrefix+key, strconv.FormatInt(ownerID, 10), presignTicketTTL).Err()
	}
	h.ticketMu.Lock()
	defer h.ticketMu.Unlock()
	if h.localTickets == nil {
		h.localTickets = make(map[string]presignTicket)
	}
	now := time.Now()
	for k, t := range h.localTickets {
		if now.After(t.expiresAt) {
			delete(h.localTickets, k)
		}
	}
	h.localTickets[key] = presignTicket{ownerID: ownerID, expiresAt: now.Add(presignTicketTTL)}
	return nil
}

var consumePresignTicketScript = redis.NewScript(`
if redis.call("GET", KEYS[1]) == ARGV[1] then
	return redis.call("DEL", KEYS[1])
end
return 0
`)

func (h *UploadHandler) consumePresignTicket(ctx context.Context, key string, callerID int64) (bool, error) {
	if h.redis != nil {
		res, err := consumePresignTicketScript.Run(ctx, h.redis, []string{presignTicketPrefix + key}, strconv.FormatInt(callerID, 10)).Int64()
		if err != nil {
			return false, err
		}
		return res == 1, nil
	}

	h.ticketMu.Lock()
	defer h.ticketMu.Unlock()
	ticket, ok := h.localTickets[key]
	if !ok {
		return false, nil
	}
	if time.Now().After(ticket.expiresAt) {
		delete(h.localTickets, key)
		return false, nil
	}
	if ticket.ownerID != callerID {
		return false, nil
	}
	delete(h.localTickets, key)
	return true, nil
}

func detectImageContentType(content []byte) (string, bool) {
	if len(content) == 0 {
		return "", false
	}
	detected := http.DetectContentType(content)
	if allowedUploadMIMEs[detected] {
		return detected, true
	}
	return detected, false
}

func contentTypeFromExt(ext string) string {
	switch strings.ToLower(ext) {
	case ".png":
		return "image/png"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".avif":
		return "image/avif"
	default:
		return "image/jpeg"
	}
}

func acceptsMediaType(acceptHeader, mediaType string) bool {
	for _, part := range strings.Split(acceptHeader, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		segments := strings.Split(part, ";")
		if !strings.EqualFold(strings.TrimSpace(segments[0]), mediaType) {
			continue
		}
		qZero := false
		for _, param := range segments[1:] {
			kv := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(kv) == 2 && strings.EqualFold(strings.TrimSpace(kv[0]), "q") {
				if q, err := strconv.ParseFloat(strings.TrimSpace(kv[1]), 64); err == nil && q <= 0 {
					qZero = true
				}
			}
		}
		if !qZero {
			return true
		}
	}
	return false
}

func randomSuffix() string {
	buffer := make([]byte, 8)
	_, _ = rand.Read(buffer)
	return hex.EncodeToString(buffer)
}

func (h *UploadHandler) enqueueOptimize(ctx context.Context, kind, filename string) {
	if h.redis == nil {
		return
	}
	values := map[string]interface{}{
		"version":  1,
		"path":     kind + "/" + filename,
		"kind":     kind,
		"filename": filename,
	}
	if traceparent := telemetry.TraceparentFromContext(ctx); traceparent != "" {
		values["traceparent"] = traceparent
	}
	_ = h.redis.XAdd(ctx, &redis.XAddArgs{
		Stream: getenvDefault("IMAGE_OPTIMIZE_STREAM", "unimart:image:optimize"),
		MaxLen: 10000,
		Approx: true,
		Values: values,
	}).Err()
}

func (h *UploadHandler) saveFile(r *http.Request, field, kind string) (contract.UploadResult, error) {
	file, header, err := r.FormFile(field)
	if err != nil {
		return contract.UploadResult{}, &uploadError{400, "请选择要上传的文件"}
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if !allowedUploadExt[ext] {
		return contract.UploadResult{}, &uploadError{400, "不支持的文件类型"}
	}
	if header.Size > maxUploadSize {
		return contract.UploadResult{}, &uploadError{400, "文件大小超出限制"}
	}

	content, readErr := io.ReadAll(io.LimitReader(file, maxUploadSize+1))
	if readErr != nil || len(content) == 0 || len(content) > maxUploadSize {
		return contract.UploadResult{}, &uploadError{400, "文件读取失败或超出大小限制"}
	}
	detectedMIME, validMIME := detectImageContentType(content)
	if !validMIME {
		return contract.UploadResult{}, &uploadError{400, "文件内容不是有效的图片格式"}
	}

	filename := fmt.Sprintf("%d-%s%s", time.Now().UnixMilli(), randomSuffix(), ext)
	if h.objects != nil {
		if err = h.objects.Put(r.Context(), kind+"/"+filename, bytes.NewReader(content), int64(len(content)), detectedMIME); err != nil {
			return contract.UploadResult{}, err
		}
	} else {
		dir := filepath.Join(h.uploadDir, kind)
		if err = os.MkdirAll(dir, 0o755); err != nil {
			return contract.UploadResult{}, err
		}
		target := filepath.Join(dir, filename)
		if err = os.WriteFile(target, content, 0o644); err != nil {
			return contract.UploadResult{}, err
		}
	}

	h.enqueueOptimize(r.Context(), kind, filename)
	return contract.UploadResult{Url: "/uploads/" + kind + "/" + filename, Filename: filename}, nil
}

type uploadError struct {
	status  int
	message string
}

func (e *uploadError) Error() string { return e.message }

func getenvDefault(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func writeUploadResult(w http.ResponseWriter, result interface{}, err error, message string) {
	if err != nil {
		if uploadErr, ok := err.(*uploadError); ok {
			writeError(w, uploadErr.status, uploadErr.message)
			return
		}
		writeError(w, http.StatusInternalServerError, "文件上传失败")
		return
	}
	writeJSON(w, http.StatusOK, message, result)
}

func (h *UploadHandler) Avatar(w http.ResponseWriter, r *http.Request) {
	result, err := h.saveFile(r, "avatar", "avatars")
	writeUploadResult(w, result, err, "头像上传成功")
}

func (h *UploadHandler) ProductImage(w http.ResponseWriter, r *http.Request) {
	result, err := h.saveFile(r, "image", "products")
	writeUploadResult(w, result, err, "商品图片上传成功")
}

func (h *UploadHandler) ProductImages(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(50 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "请选择要上传的文件")
		return
	}
	headers := r.MultipartForm.File["images"]
	if len(headers) == 0 {
		writeError(w, http.StatusBadRequest, "请选择要上传的文件")
		return
	}
	results := make([]contract.UploadResult, 0, len(headers))
	for _, header := range headers {
		file, err := header.Open()
		if err != nil {
			writeError(w, http.StatusBadRequest, "文件读取失败")
			return
		}
		ext := strings.ToLower(filepath.Ext(header.Filename))
		if !allowedUploadExt[ext] {
			_ = file.Close()
			writeError(w, http.StatusBadRequest, "不支持的文件类型")
			return
		}
		content, readErr := io.ReadAll(io.LimitReader(file, maxUploadSize+1))
		_ = file.Close()
		if readErr != nil || len(content) == 0 || len(content) > maxUploadSize {
			writeError(w, http.StatusBadRequest, "文件读取失败或超出大小限制")
			return
		}
		detectedMIME, validMIME := detectImageContentType(content)
		if !validMIME {
			writeError(w, http.StatusBadRequest, "文件内容不是有效的图片格式")
			return
		}
		filename := fmt.Sprintf("%d-%s%s", time.Now().UnixNano(), randomSuffix(), ext)
		if h.objects != nil {
			if putErr := h.objects.Put(r.Context(), "products/"+filename, bytes.NewReader(content), int64(len(content)), detectedMIME); putErr != nil {
				writeError(w, http.StatusInternalServerError, "文件保存失败")
				return
			}
		} else {
			dir := filepath.Join(h.uploadDir, "products")
			_ = os.MkdirAll(dir, 0o755)
			target := filepath.Join(dir, filename)
			if writeErr := os.WriteFile(target, content, 0o644); writeErr != nil {
				writeError(w, http.StatusInternalServerError, "文件保存失败")
				return
			}
		}
		h.enqueueOptimize(r.Context(), "products", filename)
		results = append(results, contract.UploadResult{Url: "/uploads/products/" + filename, Filename: filename})
	}
	writeJSON(w, http.StatusOK, "商品图片批量上传成功", results)
}

func (h *UploadHandler) ChatImage(w http.ResponseWriter, r *http.Request) {
	result, err := h.saveFile(r, "image", "chat")
	writeUploadResult(w, result, err, "聊天图片上传成功")
}

func (h *UploadHandler) Presign(w http.ResponseWriter, r *http.Request) {
	if h.objects == nil {
		writeError(w, http.StatusServiceUnavailable, "对象存储未配置")
		return
	}
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	kind := r.URL.Query().Get("kind")
	if !allowedUploadKinds[kind] {
		writeError(w, http.StatusBadRequest, "无效的上传类型")
		return
	}
	ext := strings.ToLower(filepath.Ext(r.URL.Query().Get("filename")))
	if ext == "" {
		ext = ".jpg"
	}
	if !allowedUploadExt[ext] {
		writeError(w, http.StatusBadRequest, "不支持的文件类型")
		return
	}
	filename := fmt.Sprintf("%d-%s%s", time.Now().UnixMilli(), randomSuffix(), ext)
	key := kind + "/" + filename
	uploadURL, err := h.objects.PresignPut(r.Context(), key, presignExpiry)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "生成上传地址失败")
		return
	}
	if err = h.storePresignTicket(r.Context(), key, claims.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "记录上传票据失败")
		return
	}
	writeJSON(w, http.StatusOK, "", contract.PresignUploadResult{
		UploadUrl: uploadURL,
		Url:       "/uploads/" + key,
		Key:       key,
		Filename:  filename,
		Method:    contract.PUT,
		ExpiresIn: int(presignExpiry.Seconds()),
	})
}

func (h *UploadHandler) Complete(w http.ResponseWriter, r *http.Request) {
	if h.objects == nil {
		writeError(w, http.StatusServiceUnavailable, "对象存储未配置")
		return
	}
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var body contract.CompleteUploadRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	kind := strings.TrimSpace(string(body.Kind))
	filename := strings.TrimSpace(body.Filename)
	if !allowedUploadKinds[kind] || filename == "" || strings.Contains(filename, "/") || strings.Contains(filename, "\\") || strings.Contains(filename, "..") {
		writeError(w, http.StatusBadRequest, "无效的文件参数")
		return
	}
	if !allowedUploadExt[strings.ToLower(filepath.Ext(filename))] {
		writeError(w, http.StatusBadRequest, "不支持的文件类型")
		return
	}
	key := kind + "/" + filename
	owned, ticketErr := h.consumePresignTicket(r.Context(), key, claims.ID)
	if ticketErr != nil {
		writeError(w, http.StatusInternalServerError, "校验上传票据失败")
		return
	}
	if !owned {
		writeError(w, http.StatusForbidden, "无权完成此上传或上传票据已过期")
		return
	}

	object, _, size, openErr := h.objects.Open(r.Context(), key)
	if openErr != nil {
		if errors.Is(openErr, objectstore.ErrNotFound) {
			writeError(w, http.StatusBadRequest, "上传对象不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "校验上传对象失败")
		return
	}
	if size <= 0 || size > maxUploadSize {
		_ = object.Close()
		_ = h.objects.Delete(r.Context(), key)
		writeError(w, http.StatusBadRequest, "文件大小超出限制")
		return
	}
	sniff, readErr := io.ReadAll(io.LimitReader(object, 512))
	_ = object.Close()
	if readErr != nil || len(sniff) == 0 {
		_ = h.objects.Delete(r.Context(), key)
		writeError(w, http.StatusBadRequest, "文件读取失败")
		return
	}
	if _, validMIME := detectImageContentType(sniff); !validMIME {
		_ = h.objects.Delete(r.Context(), key)
		writeError(w, http.StatusBadRequest, "文件内容不是有效的图片格式")
		return
	}

	h.enqueueOptimize(r.Context(), kind, filename)
	writeJSON(w, http.StatusOK, "上传完成", contract.UploadResult{
		Url:      "/uploads/" + key,
		Filename: filename,
	})
}

func (h *UploadHandler) ServeObject(w http.ResponseWriter, r *http.Request) {
	if h.objects == nil {
		http.NotFound(w, r)
		return
	}
	key := strings.TrimPrefix(r.URL.Path, "/uploads/")
	if key == "" || strings.Contains(key, "..") || strings.Contains(key, "\\") {
		http.Error(w, "invalid path", http.StatusBadRequest)
		return
	}

	ext := strings.ToLower(filepath.Ext(key))
	if !allowedServeExt[ext] {
		http.NotFound(w, r)
		return
	}
	candidates := make([]struct {
		key         string
		contentType string
	}, 0, 3)

	if ext == ".jpg" || ext == ".jpeg" || ext == ".png" {
		w.Header().Add("Vary", "Accept")
		accept := r.Header.Get("Accept")
		stem := strings.TrimSuffix(key, filepath.Ext(key))
		if acceptsMediaType(accept, "image/avif") {
			candidates = append(candidates, struct{ key, contentType string }{stem + ".avif", "image/avif"})
		}
		if acceptsMediaType(accept, "image/webp") {
			candidates = append(candidates, struct{ key, contentType string }{stem + ".webp", "image/webp"})
		}
	}
	candidates = append(candidates, struct{ key, contentType string }{key, contentTypeFromExt(ext)})

	var (
		object      io.ReadCloser
		contentType string
		size        int64
		openErr     error
	)
	for _, candidate := range candidates {
		object, contentType, size, openErr = h.objects.Open(r.Context(), candidate.key)
		if openErr == nil {
			// Never echo arbitrary stored Content-Type (e.g. text/html or image/svg+xml) on the same origin.
			if !allowedServeMIMEs[strings.ToLower(strings.TrimSpace(contentType))] {
				contentType = candidate.contentType
			}
			break
		}
		if !errors.Is(openErr, objectstore.ErrNotFound) {
			http.Error(w, "object storage error", http.StatusBadGateway)
			return
		}
	}
	if openErr != nil || object == nil {
		http.NotFound(w, r)
		return
	}
	defer object.Close()

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", uploadSandboxCSP)
	if size >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	_, _ = io.Copy(w, object)
}
