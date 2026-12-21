package handler

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

type UploadHandler struct {
	uploadDir string
	redis     *redis.Client
}

func NewUploadHandler(uploadDir string, redisClient *redis.Client) *UploadHandler {
	return &UploadHandler{uploadDir: uploadDir, redis: redisClient}
}

var allowedUploadExt = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".gif": true, ".webp": true}

func randomSuffix() string {
	buffer := make([]byte, 8)
	_, _ = rand.Read(buffer)
	return hex.EncodeToString(buffer)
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

	dir := filepath.Join(h.uploadDir, kind)
	if err = os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	filename := fmt.Sprintf("%d-%s%s", time.Now().UnixMilli(), randomSuffix(), ext)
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

	if h.redis != nil {
		_ = h.redis.XAdd(r.Context(), &redis.XAddArgs{
			Stream: getenvDefault("IMAGE_OPTIMIZE_STREAM", "unimart:image:optimize"),
			MaxLen: 10000,
			Approx: true,
			Values: map[string]interface{}{
				"version": 1, "path": kind + "/" + filename, "kind": kind, "filename": filename,
			},
		}).Err()
	}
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
		dir := filepath.Join(h.uploadDir, "products")
		_ = os.MkdirAll(dir, 0o755)
		filename := fmt.Sprintf("%d-%s%s", time.Now().UnixNano(), randomSuffix(), ext)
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
		if h.redis != nil {
			_ = h.redis.XAdd(r.Context(), &redis.XAddArgs{
				Stream: getenvDefault("IMAGE_OPTIMIZE_STREAM", "unimart:image:optimize"),
				MaxLen: 10000, Approx: true,
				Values: map[string]interface{}{"version": 1, "path": "products/" + filename, "kind": "products", "filename": filename},
			}).Err()
		}
		results = append(results, map[string]string{"url": "/uploads/products/" + filename, "filename": filename})
	}
	writeJSON(w, http.StatusOK, "商品图片批量上传成功", results)
}

func (h *UploadHandler) ChatImage(w http.ResponseWriter, r *http.Request) {
	result, err := h.saveFile(r, "image", "chat")
	writeUploadResult(w, result, err, "聊天图片上传成功")
}
