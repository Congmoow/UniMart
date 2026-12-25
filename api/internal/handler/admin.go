package handler

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
)

type UserSessionRevoker interface {
	DisableUser(ctx context.Context, userID int64)
	EnableUser(ctx context.Context, userID int64)
}

type AdminHandler struct {
	store   store.AdminStore
	search  *search.Client
	revoker UserSessionRevoker
}

func NewAdminHandler(s store.AdminStore, searchClient ...*search.Client) *AdminHandler {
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

func calcTotalPages(total int64, size int) int {
	if size <= 0 {
		return 0
	}
	return int((total + int64(size) - 1) / int64(size))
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
	statusDist := make([]contract.AdminOrderStatusDistributionItem, 0, len(stats.OrderStatusDistribution))
	for _, item := range stats.OrderStatusDistribution {
		statusDist = append(statusDist, contract.AdminOrderStatusDistributionItem{
			Status: item.Status,
			Count:  item.Count,
		})
	}
	salesTrend := make([]contract.AdminSalesTrendPoint, 0, len(stats.SalesTrend))
	for _, item := range stats.SalesTrend {
		salesTrend = append(salesTrend, contract.AdminSalesTrendPoint{
			Date:   item.Date,
			Amount: float32(item.Amount),
		})
	}
	userGrowth := make([]contract.AdminUserGrowthTrendPoint, 0, len(stats.UserGrowthTrend))
	for _, item := range stats.UserGrowthTrend {
		userGrowth = append(userGrowth, contract.AdminUserGrowthTrendPoint{
			Month:    item.Month,
			Users:    item.Users,
			NewUsers: item.NewUsers,
		})
	}
	writeJSON(w, http.StatusOK, "", contract.AdminStatistics{
		TotalUsers:              stats.TotalUsers,
		TotalProducts:           stats.TotalProducts,
		TotalOrders:             stats.TotalOrders,
		ActiveUsers:             stats.ActiveUsers,
		TodayUsers:              stats.TodayUsers,
		TodayProducts:           stats.TodayProducts,
		TodayOrders:             stats.TodayOrders,
		OrderStatusDistribution: statusDist,
		SalesTrend:              salesTrend,
		UserGrowthTrend:         userGrowth,
	})
}

func (h *AdminHandler) Users(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	users, total, err := h.store.AdminListUsers(r.Context(), keyword, page, size)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]contract.AdminUserItem, 0, len(users))
	for _, user := range users {
		createdAt := user.CreatedAt
		if createdAt.IsZero() {
			createdAt = time.Now()
		}
		updatedAt := user.UpdatedAt
		if updatedAt.IsZero() {
			updatedAt = createdAt
		}
		content = append(content, contract.AdminUserItem{
			Id:        user.ID,
			StudentId: user.StudentID,
			Phone:     strPtrIfNonEmpty(user.Phone),
			Role:      user.Role,
			Enabled:   user.Enabled,
			CreatedAt: createdAt,
			UpdatedAt: updatedAt,
		})
	}
	writeJSON(w, http.StatusOK, "", contract.AdminUserList{
		Users:      content,
		Total:      total,
		Page:       page,
		PageSize:   size,
		TotalPages: calcTotalPages(total, size),
	})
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
	writeJSON(w, http.StatusOK, "状态已更新", contract.AdminUserStatusUpdate{
		Id:        user.ID,
		StudentId: user.StudentID,
		Enabled:   user.Enabled,
	})
}

func (h *AdminHandler) Products(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	products, total, err := h.store.AdminListProducts(r.Context(), keyword, page, size)
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]contract.AdminProductItem, 0, len(products))
	for _, product := range products {
		images := product.Images
		if images == nil {
			images = []string{}
		}
		imagesCopy := images
		item := contract.AdminProductItem{
			Id:          product.ID,
			SellerId:    product.SellerID,
			Title:       product.Title,
			Description: product.Description,
			Price:       float32(product.Price),
			Status:      product.Status,
			CategoryId:  product.CategoryID,
			ViewCount:   product.ViewCount,
			CreatedAt:   product.CreatedAt,
			Images:      &imagesCopy,
		}
		if len(images) > 0 {
			item.ImageUrl = strPtr(images[0])
		}
		content = append(content, item)
	}
	writeJSON(w, http.StatusOK, "", contract.AdminProductList{
		Products:   content,
		Total:      total,
		Page:       page,
		PageSize:   size,
		TotalPages: calcTotalPages(total, size),
	})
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
	content := make([]contract.Order, 0, len(orders))
	for _, order := range orders {
		content = append(content, toContractOrder(order))
	}
	writeJSON(w, http.StatusOK, "", contract.AdminOrderList{
		Orders:     content,
		Total:      total,
		Page:       page,
		PageSize:   size,
		TotalPages: calcTotalPages(total, size),
	})
}

func (h *AdminHandler) Categories(w http.ResponseWriter, r *http.Request) {
	categories, err := h.store.AdminListCategories(r.Context())
	if err != nil {
		writeAdminError(w, err)
		return
	}
	content := make([]contract.AdminCategoryItem, 0, len(categories))
	for _, category := range categories {
		content = append(content, contract.AdminCategoryItem{
			Id:           category.ID,
			Name:         category.Name,
			ProductCount: category.ProductCount,
		})
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *AdminHandler) CreateCategory(w http.ResponseWriter, r *http.Request) {
	var body contract.CreateCategoryRequest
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
	writeJSON(w, http.StatusOK, "分类创建成功", contract.Category{
		Id:   category.ID,
		Name: category.Name,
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
