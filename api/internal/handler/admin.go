package handler

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
)

type UserSessionRevoker interface {
	DisableUser(ctx context.Context, userID int64)
	EnableUser(ctx context.Context, userID int64)
}

type AdminHandler struct {
	store   store.Store
	search  *search.Client
	revoker UserSessionRevoker
}

func NewAdminHandler(s store.Store, searchClient ...*search.Client) *AdminHandler {
	var sc *search.Client
	if len(searchClient) > 0 {
		sc = searchClient[0]
	}
	return &AdminHandler{store: s, search: sc}
}

func (h *AdminHandler) WithSessionRevoker(revoker UserSessionRevoker) *AdminHandler {
	h.revoker = revoker
	return h
}

func pagination(r *http.Request) (int, int, string) {
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	size, _ := strconv.Atoi(r.URL.Query().Get("pageSize"))
	if page < 1 {
		page = 1
	}
	if size <= 0 || size > 100 {
		size = 20
	}
	keyword := r.URL.Query().Get("keyword")
	return page, size, keyword
}

func pageMap(itemsKey string, content interface{}, total int64, page, size int) map[string]interface{} {
	totalPages := 0
	if size > 0 {
		totalPages = int((total + int64(size) - 1) / int64(size))
	}
	return map[string]interface{}{
		itemsKey: content, "total": total, "page": page, "pageSize": size, "totalPages": totalPages,
	}
}

func writeAdminError(w http.ResponseWriter, err error) {
	var domainErr *store.DomainError
	if errors.As(err, &domainErr) {
		writeError(w, domainErr.Status, domainErr.Message)
		return
	}
	writeError(w, http.StatusInternalServerError, "管理操作失败")
}

func (h *AdminHandler) Statistics(w http.ResponseWriter, r *http.Request) {
	stats, err := h.store.AdminStatistics(r.Context())
	if err != nil {
		writeAdminError(w, err)
		return
	}
	statusDist := stats.OrderStatusDistribution
	if statusDist == nil {
		statusDist = []store.OrderStatusCount{}
	}
	salesTrend := stats.SalesTrend
	if salesTrend == nil {
		salesTrend = []store.SalesTrendPoint{}
	}
	userGrowth := stats.UserGrowthTrend
	if userGrowth == nil {
		userGrowth = []store.UserGrowthPoint{}
	}
	writeJSON(w, http.StatusOK, "", map[string]interface{}{
		"totalUsers":              stats.TotalUsers,
		"totalProducts":           stats.TotalProducts,
		"totalOrders":             stats.TotalOrders,
		"activeUsers":             stats.ActiveUsers,
		"todayUsers":              stats.TodayUsers,
		"todayProducts":           stats.TodayProducts,
		"todayOrders":             stats.TodayOrders,
		"orderStatusDistribution": statusDist,
		"salesTrend":              salesTrend,
		"userGrowthTrend":         userGrowth,
	})
}

func (h *AdminHandler) Users(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	users, total, err := h.store.AdminListUsers(r.Context(), keyword, page, size)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(users))
	for _, user := range users {
		createdAt := user.CreatedAt
		if createdAt.IsZero() {
			createdAt = time.Now()
		}
		updatedAt := user.UpdatedAt
		if updatedAt.IsZero() {
			updatedAt = createdAt
		}
		var phone interface{}
		if user.Phone != "" {
			phone = user.Phone
		}
		content = append(content, map[string]interface{}{
			"id": user.ID, "studentId": user.StudentID, "phone": phone,
			"role": user.Role, "enabled": user.Enabled,
			"createdAt": createdAt, "updatedAt": updatedAt,
		})
	}
	writeJSON(w, http.StatusOK, "", pageMap("users", content, total, page, size))
}

func (h *AdminHandler) ToggleUser(w http.ResponseWriter, r *http.Request) {
	userID, ok := pathInt64(r, "userId")
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的 userId")
		return
	}
	user, err := h.store.AdminToggleUser(r.Context(), userID)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	if !user.Enabled {
		_ = h.store.RevokeAllRefreshSessions(r.Context(), user.ID, time.Now())
		if h.revoker != nil {
			h.revoker.DisableUser(r.Context(), user.ID)
		}
	} else if h.revoker != nil {
		h.revoker.EnableUser(r.Context(), user.ID)
	}
	writeJSON(w, http.StatusOK, "状态已更新", map[string]interface{}{
		"id": user.ID, "studentId": user.StudentID, "enabled": user.Enabled,
	})
}

func (h *AdminHandler) Products(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	products, total, err := h.store.AdminListProducts(r.Context(), keyword, page, size)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(products))
	for _, product := range products {
		images := product.Images
		if images == nil {
			images = []string{}
		}
		item := map[string]interface{}{
			"id": product.ID, "sellerId": product.SellerID, "title": product.Title,
			"description": product.Description, "price": product.Price, "status": product.Status,
			"categoryId": product.CategoryID, "viewCount": product.ViewCount,
			"createdAt": product.CreatedAt, "images": images,
		}
		if len(images) > 0 {
			item["imageUrl"] = images[0]
		}
		content = append(content, item)
	}
	writeJSON(w, http.StatusOK, "", pageMap("products", content, total, page, size))
}

func (h *AdminHandler) DeleteProduct(w http.ResponseWriter, r *http.Request) {
	productID, ok := pathInt64(r, "productId")
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	if err := h.store.AdminDeleteProduct(r.Context(), productID); err != nil {
		writeAdminError(w, err)
		return
	}
	if h.search != nil {
		go func(id int64) {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			_ = h.search.DeleteProduct(ctx, id)
		}(productID)
	}
	writeJSON(w, http.StatusOK, "删除成功", map[string]bool{"success": true})
}

func (h *AdminHandler) Orders(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	orders, total, err := h.store.AdminListOrders(r.Context(), keyword, page, size)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(orders))
	for _, order := range orders {
		content = append(content, orderMap(order))
	}
	writeJSON(w, http.StatusOK, "", pageMap("orders", content, total, page, size))
}

func (h *AdminHandler) Categories(w http.ResponseWriter, r *http.Request) {
	categories, err := h.store.AdminListCategories(r.Context())
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(categories))
	for _, category := range categories {
		content = append(content, map[string]interface{}{
			"id":           category.ID,
			"name":         category.Name,
			"productCount": category.ProductCount,
		})
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *AdminHandler) CreateCategory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string `json:"name"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Name == "" {
		writeError(w, http.StatusBadRequest, "分类名称不能为空")
		return
	}
	category, err := h.store.AdminCreateCategory(r.Context(), body.Name)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "分类创建成功", map[string]interface{}{
		"id":   category.ID,
		"name": category.Name,
	})
}

func (h *AdminHandler) DeleteCategory(w http.ResponseWriter, r *http.Request) {
	categoryID, ok := pathInt64(r, "categoryId")
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的分类编号")
		return
	}
	if err := h.store.AdminDeleteCategory(r.Context(), categoryID); err != nil {
		writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "分类删除成功", nil)
}
