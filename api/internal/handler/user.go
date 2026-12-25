package handler

import (
	"net/http"
	"strconv"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
)

type UserHandler struct {
	store store.Store
}

func NewUserHandler(s store.Store) *UserHandler {
	return &UserHandler{store: s}
}

func (h *UserHandler) profileResponse(user store.User, profile store.Profile, selling, sold int64) map[string]interface{} {
	createdAt := user.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	updatedAt := user.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = createdAt
	}
	response := map[string]interface{}{
		"id":           user.ID,
		"studentId":    user.StudentID,
		"phone":        user.Phone,
		"role":         user.Role,
		"avatar":       profile.AvatarURL,
		"createdAt":    createdAt,
		"updatedAt":    updatedAt,
		"joinAt":       createdAt,
		"sellingCount": selling,
		"soldCount":    sold,
		"name":         profile.Name,
		"avatarUrl":    profile.AvatarURL,
		"campus":       profile.Campus,
		"major":        profile.Major,
		"grade":        profile.Grade,
		"bio":          profile.Bio,
		"credit":       profile.Credit,
		"profile": map[string]interface{}{
			"id":        profile.ID,
			"userId":    profile.UserID,
			"name":      profile.Name,
			"studentId": profile.StudentID,
			"avatarUrl": profile.AvatarURL,
			"campus":    profile.Campus,
			"major":     profile.Major,
			"grade":     profile.Grade,
			"bio":       profile.Bio,
			"credit":    profile.Credit,
		},
	}
	return response
}

func (h *UserHandler) GetProfile(w http.ResponseWriter, r *http.Request) {
	userID, err := strconv.ParseInt(chi.URLParam(r, "userId"), 10, 64)
	if err != nil || userID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的 userId")
		return
	}
	user, err := h.store.FindUserByID(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusNotFound, "用户不存在")
		return
	}
	profile, err := h.store.FindProfile(r.Context(), userID)
	if err != nil {
		profile = store.Profile{UserID: userID, Name: user.StudentID, StudentID: user.StudentID, Credit: 700}
	}
	selling, sold, err := h.store.CountUserProducts(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询用户商品统计失败")
		return
	}
	writeJSON(w, http.StatusOK, "", h.profileResponse(user, profile, selling, sold))
}

func (h *UserHandler) GetMyProducts(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	h.listProducts(w, r, claims.ID)
}

func (h *UserHandler) GetUserProducts(w http.ResponseWriter, r *http.Request) {
	userID, err := strconv.ParseInt(chi.URLParam(r, "userId"), 10, 64)
	if err != nil || userID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的 userId")
		return
	}
	if _, err = h.store.FindUserByID(r.Context(), userID); err != nil {
		writeError(w, http.StatusNotFound, "用户不存在")
		return
	}
	h.listProducts(w, r, userID)
}

func (h *UserHandler) listProducts(w http.ResponseWriter, r *http.Request, userID int64) {
	products, err := h.store.ListUserProducts(r.Context(), userID, r.URL.Query().Get("status"), parsePageOptions(r, 100, 200))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询用户商品失败")
		return
	}
	content := make([]productResponse, 0, len(products))
	for _, product := range products {
		content = append(content, toProductResponse(product))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *UserHandler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.UpdateProfileRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Phone != nil && *req.Phone != "" && !phonePattern.MatchString(*req.Phone) {
		writeError(w, http.StatusBadRequest, "手机号格式不正确")
		return
	}
	if err := h.store.UpdateUserProfile(
		r.Context(), claims.ID, req.Name, req.StudentId, req.Phone, req.Campus,
		req.Major, req.Grade, req.Bio, req.AvatarUrl, claims.StudentID,
	); err != nil {
		writeError(w, http.StatusInternalServerError, "资料更新失败")
		return
	}
	user, err := h.store.FindUserByID(r.Context(), claims.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取用户失败")
		return
	}
	profile, err := h.store.FindProfile(r.Context(), claims.ID)
	if err != nil {
		profile = store.Profile{UserID: claims.ID, Name: user.StudentID, StudentID: user.StudentID, Credit: 700}
	}
	selling, sold, _ := h.store.CountUserProducts(r.Context(), claims.ID)
	writeJSON(w, http.StatusOK, "资料更新成功", h.profileResponse(user, profile, selling, sold))
}

type FavoriteHandler struct {
	store store.Store
}

func NewFavoriteHandler(s store.Store) *FavoriteHandler {
	return &FavoriteHandler{store: s}
}

func favoriteResponse(item store.FavoriteItem) map[string]interface{} {
	return map[string]interface{}{
		"id":        item.ID,
		"userId":    item.UserID,
		"productId": item.ProductID,
		"createdAt": item.CreatedAt,
		"product":   toProductResponse(item.Product),
	}
}

func (h *FavoriteHandler) List(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	items, err := h.store.ListFavorites(r.Context(), claims.ID, parsePageOptions(r, 50, 100))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询收藏失败")
		return
	}
	content := make([]map[string]interface{}, 0, len(items))
	for _, item := range items {
		content = append(content, favoriteResponse(item))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func parseProductID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "productId"), 10, 64)
	return id, err == nil && id > 0
}

func (h *FavoriteHandler) Check(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	productID, ok := parseProductID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	favorited, err := h.store.IsFavorited(r.Context(), claims.ID, productID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询收藏状态失败")
		return
	}
	writeJSON(w, http.StatusOK, "", map[string]bool{"isFavorited": favorited})
}

func (h *FavoriteHandler) Add(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	productID, ok := parseProductID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	product, err := h.store.GetProduct(r.Context(), productID)
	if err != nil || product.Status == "DELETED" {
		writeError(w, http.StatusNotFound, "商品不存在")
		return
	}
	item, err := h.store.AddFavorite(r.Context(), claims.ID, productID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "收藏失败")
		return
	}
	writeJSON(w, http.StatusOK, "收藏成功", favoriteResponse(item))
}

func (h *FavoriteHandler) Remove(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	productID, ok := parseProductID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	if err := h.store.RemoveFavorite(r.Context(), claims.ID, productID); err != nil {
		writeError(w, http.StatusInternalServerError, "取消收藏失败")
		return
	}
	writeJSON(w, http.StatusOK, "取消收藏成功", nil)
}
