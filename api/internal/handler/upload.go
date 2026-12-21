package handler

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/objectstore"
	"github.com/Congmoow/UniMart/api/internal/telemetry"
	"github.com/redis/go-redis/v9"
)

type UploadHandler struct {
	uploadDir string
	redis     *redis.Client
	objects   *objectstore.Store
}

func NewUploadHandler(uploadDir string, redisClient *redis.Client, objects *objectstore.Store) *UploadHandler {
	return &UploadHandler{uploadDir: uploadDir, redis: redisClient, objects: objects}
}

var allowedUploadExt = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".gif": true, ".webp": true}
var allowedUploadKinds = map[string]bool{"avatars": true, "products": true, "chat": true}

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

func (h *UploadHandler) saveFile(r *http.Request, field, kind string) (map[string]string, error) {
	file, header, err := r.FormFile(field)
	if err != nil {
		return nil, &uploadError{400, "请选择要上传的文件"}
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if !allowedUploadExt[ext] {
		return nil, &uploadError{400, "不支持的文件类型"}
	}
	if header.Size > 10*1024*1024 {
		return nil, &uploadError{400, "文件大小超出限制"}
	}

	filename := fmt.Sprintf("%d-%s%s", time.Now().UnixMilli(), randomSuffix(), ext)
	if h.objects != nil {
		content, readErr := io.ReadAll(io.LimitReader(file, 10*1024*1024+1))
		if readErr != nil || len(content) > 10*1024*1024 {
			return nil, &uploadError{400, "文件读取失败或超出大小限制"}
		}
		if err = h.objects.Put(r.Context(), kind+"/"+filename, bytes.NewReader(content), int64(len(content)), header.Header.Get("Content-Type")); err != nil {
			return nil, err
		}
	} else {
		dir := filepath.Join(h.uploadDir, kind)
		if err = os.MkdirAll(dir, 0o755); err != nil {
			return nil, err
		}
		target := filepath.Join(dir, filename)
		out, err := os.Create(target)
		if err != nil {
			return nil, err
		}
		if _, err = io.Copy(out, file); err != nil {
			_ = out.Close()
			_ = os.Remove(target)
			return nil, err
		}
		_ = out.Close()
	}

	h.enqueueOptimize(r.Context(), kind, filename)
	return map[string]string{"url": "/uploads/" + kind + "/" + filename, "filename": filename}, nil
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
	results := make([]map[string]string, 0, len(headers))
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
		filename := fmt.Sprintf("%d-%s%s", time.Now().UnixNano(), randomSuffix(), ext)
		if h.objects != nil {
			content, readErr := io.ReadAll(io.LimitReader(file, 10*1024*1024+1))
			_ = file.Close()
			if readErr != nil || len(content) > 10*1024*1024 {
				writeError(w, http.StatusBadRequest, "文件读取失败或超出大小限制")
				return
			}
			if putErr := h.objects.Put(r.Context(), "products/"+filename, bytes.NewReader(content), int64(len(content)), header.Header.Get("Content-Type")); putErr != nil {
				writeError(w, http.StatusInternalServerError, "文件保存失败")
				return
			}
		} else {
			dir := filepath.Join(h.uploadDir, "products")
			_ = os.MkdirAll(dir, 0o755)
			target := filepath.Join(dir, filename)
			out, err := os.Create(target)
			if err != nil {
				_ = file.Close()
				writeError(w, http.StatusInternalServerError, "文件保存失败")
				return
			}
			_, err = io.Copy(out, file)
			_ = out.Close()
			_ = file.Close()
			if err != nil {
				writeError(w, http.StatusInternalServerError, "文件保存失败")
				return
			}
		}
		h.enqueueOptimize(r.Context(), "products", filename)
		results = append(results, map[string]string{"url": "/uploads/products/" + filename, "filename": filename})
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
	uploadURL, err := h.objects.PresignPut(r.Context(), key, 15*time.Minute)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "生成上传地址失败")
		return
	}
	writeJSON(w, http.StatusOK, "", map[string]interface{}{
		"uploadUrl": uploadURL, "url": "/uploads/" + key, "key": key, "filename": filename,
		"method": "PUT", "expiresIn": 900,
	})
}

func (h *UploadHandler) Complete(w http.ResponseWriter, r *http.Request) {
	if h.objects == nil {
		writeError(w, http.StatusServiceUnavailable, "对象存储未配置")
		return
	}
	var body struct {
		Kind     string `json:"kind"`
		Filename string `json:"filename"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	kind := strings.TrimSpace(body.Kind)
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
	exists, err := h.objects.Exists(r.Context(), key)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "校验上传对象失败")
		return
	}
	if !exists {
		writeError(w, http.StatusBadRequest, "上传对象不存在")
		return
	}
	h.enqueueOptimize(r.Context(), kind, filename)
	writeJSON(w, http.StatusOK, "上传完成", map[string]string{
		"url": "/uploads/" + key, "filename": filename,
	})
}

func (h *UploadHandler) ServeObject(w http.ResponseWriter, r *http.Request) {
	if h.objects == nil {
		http.NotFound(w, r)
		return
	}
	key := strings.TrimPrefix(r.URL.Path, "/uploads/")
	if strings.Contains(key, "..") {
		http.Error(w, "invalid path", http.StatusBadRequest)
		return
	}
	object, err := h.objects.Get(r.Context(), key)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer object.Close()
	if info, statErr := object.Stat(); statErr == nil && info.ContentType != "" {
		w.Header().Set("Content-Type", info.ContentType)
	}
	_, _ = io.Copy(w, object)
}
