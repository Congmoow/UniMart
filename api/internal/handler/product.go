package handler

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
)

type ProductHandler struct {
	store  store.Store
	search *search.Client
}

func NewProductHandler(s store.Store, searchClient *search.Client) *ProductHandler {
	return &ProductHandler{store: s, search: searchClient}
}

type productImageResponse struct {
	ID        int64  `json:"id"`
	ProductID int64  `json:"productId"`
	URL       string `json:"url"`
}

type productResponse struct {
	ID            int64                  `json:"id"`
	SellerID      int64                  `json:"sellerId"`
	Title         string                 `json:"title"`
	Description   string                 `json:"description"`
	CategoryID    *int64                 `json:"categoryId,omitempty"`
	Category      map[string]interface{} `json:"category,omitempty"`
	Price         float64                `json:"price"`
	OriginalPrice *float64               `json:"originalPrice,omitempty"`
	Status        string                 `json:"status"`
	Location      string                 `json:"location,omitempty"`
	ViewCount     int64                  `json:"viewCount"`
	CreatedAt     time.Time              `json:"createdAt"`
	UpdatedAt     time.Time              `json:"updatedAt"`
	Images        []productImageResponse `json:"images"`
	Seller        map[string]interface{} `json:"seller"`
}

func toProductResponse(product store.Product) productResponse {
	images := make([]productImageResponse, 0, len(product.Images))
	for index, url := range product.Images {
		images = append(images, productImageResponse{
			ID:        int64(index + 1),
			ProductID: product.ID,
			URL:       url,
		})
	}
	var categoryMap map[string]interface{}
	if product.Category != nil {
		categoryMap = map[string]interface{}{
			"id":   product.Category.ID,
			"name": product.Category.Name,
		}
	}
	return productResponse{
		ID:            product.ID,
		SellerID:      product.SellerID,
		Title:         product.Title,
		Description:   product.Description,
		CategoryID:    product.CategoryID,
		Category:      categoryMap,
		Price:         product.Price,
		OriginalPrice: product.OriginalPrice,
		Status:        product.Status,
		Location:      product.Location,
		ViewCount:     product.ViewCount,
		CreatedAt:     product.CreatedAt,
		UpdatedAt:     product.UpdatedAt,
		Images:        images,
		Seller:        userWithProfileMap(product.Seller, product.SellerID),
	}
}

func parseIntQuery(r *http.Request, key string, fallback int) int {
	value := r.URL.Query().Get(key)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func parseFloatQuery(r *http.Request, key string) float64 {
	value := r.URL.Query().Get(key)
	if value == "" {
		return 0
	}
	parsed, err := strconv.ParseFloat(value, 64)
	if err != nil {
		return 0
	}
	return parsed
}

func parseID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

func (h *ProductHandler) syncProductAsync(id int64, deleted bool) {
	if h.search == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if deleted {
			_ = h.search.DeleteProduct(ctx, id)
			return
		}
		product, err := h.store.GetProduct(ctx, id)
		if err != nil {
			return
		}
		if product.Status == "DELETED" {
			_ = h.search.DeleteProduct(ctx, id)
			return
		}
		var categoryID int64
		if product.CategoryID != nil {
			categoryID = *product.CategoryID
		}
		_ = h.search.UpsertProducts(ctx, []search.ProductDocument{{
			ID:          product.ID,
			Title:       product.Title,
			Description: product.Description,
			CategoryID:  categoryID,
			Price:       product.Price,
			Status:      product.Status,
			Location:    product.Location,
			ViewCount:   product.ViewCount,
			CreatedAt:   product.CreatedAt.Unix(),
		}})
	}()
}

func (h *ProductHandler) List(w http.ResponseWriter, r *http.Request) {
	page := parseIntQuery(r, "page", 0)
	size := parseIntQuery(r, "size", 20)
	if page < 0 {
		writeError(w, http.StatusBadRequest, "page 必须大于等于 0")
		return
	}
	if size <= 0 || size > 100 {
		writeError(w, http.StatusBadRequest, "分页参数错误")
		return
	}

	keyword := strings.TrimSpace(r.URL.Query().Get("keyword"))
	location := strings.TrimSpace(r.URL.Query().Get("location"))
	categoryID := parseIntQuery(r, "categoryId", 0)
	minPrice := parseFloatQuery(r, "minPrice")
	maxPrice := parseFloatQuery(r, "maxPrice")
	sort := r.URL.Query().Get("sort")

	var products []store.Product
	var total int64
	var facets map[string]map[string]int64
	var err error
	usedSearch := false
	if keyword != "" && h.search != nil {
		result, searchErr := h.search.SearchWithFacets(
			r.Context(), keyword, int64(categoryID), location, minPrice, maxPrice, sort, page, size,
		)
		if searchErr == nil {
			usedSearch = true
			total = result.Total
			facets = result.Facets
			products, err = h.store.ListProductsByIDs(r.Context(), result.IDs)
			if err == nil {
				byID := make(map[int64]store.Product, len(products))
				for _, product := range products {
					byID[product.ID] = product
				}
				ordered := make([]store.Product, 0, len(result.IDs))
				for _, id := range result.IDs {
					if product, ok := byID[id]; ok {
						ordered = append(ordered, product)
					}
				}
				products = ordered
			}
		}
	}
	if !usedSearch {
		products, total, err = h.store.ListProducts(r.Context(), store.ProductFilter{
			Keyword: keyword, CategoryID: int64(categoryID), Location: location,
			MinPrice: minPrice, MaxPrice: maxPrice, Sort: sort, Page: page, Size: size,
		})
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询商品失败")
		return
	}

	content := make([]productResponse, 0, len(products))
	for _, product := range products {
		content = append(content, toProductResponse(product))
	}
	totalPages := 0
	if size > 0 {
		totalPages = int((total + int64(size) - 1) / int64(size))
	}
	body := map[string]interface{}{
		"content":       content,
		"totalElements": total,
		"totalPages":    totalPages,
		"size":          size,
		"number":        page,
	}
	if facets != nil {
		body["facets"] = facets
	}
	writeJSON(w, http.StatusOK, "", body)
}

func (h *ProductHandler) Latest(w http.ResponseWriter, r *http.Request) {
	size := parseIntQuery(r, "size", parseIntQuery(r, "limit", 8))
	if size <= 0 || size > 50 {
		size = 8
	}
	products, _, err := h.store.ListProducts(r.Context(), store.ProductFilter{
		Page: 0,
		Size: size,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询最新商品失败")
		return
	}
	content := make([]productResponse, 0, len(products))
	for _, product := range products {
		content = append(content, toProductResponse(product))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *ProductHandler) Suggestions(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" {
		writeJSON(w, http.StatusOK, "", []search.Suggestion{})
		return
	}
	limit := parseIntQuery(r, "limit", 8)
	if limit <= 0 || limit > 20 {
		limit = 8
	}
	if h.search != nil {
		if hits, err := h.search.Suggest(r.Context(), query, limit); err == nil {
			writeJSON(w, http.StatusOK, "", hits)
			return
		}
	}
	products, _, err := h.store.ListProducts(r.Context(), store.ProductFilter{
		Keyword: query,
		Page:    0,
		Size:    limit,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询搜索建议失败")
		return
	}
	suggestions := make([]search.Suggestion, 0, len(products))
	for _, product := range products {
		suggestions = append(suggestions, search.Suggestion{
			ID:       product.ID,
			Title:    product.Title,
			Location: product.Location,
			Price:    product.Price,
		})
	}
	writeJSON(w, http.StatusOK, "", suggestions)
}

func (h *ProductHandler) Get(w http.ResponseWriter, r *http.Request) {
	id, ok := parseID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	product, err := h.store.GetProduct(r.Context(), id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "商品不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "查询商品失败")
		return
	}
	if product.Status == "DELETED" {
		writeError(w, http.StatusNotFound, "商品不存在")
		return
	}
	writeJSON(w, http.StatusOK, "", toProductResponse(product))
}

func (h *ProductHandler) Create(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.CreateProductRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Title == "" || req.Description == "" || req.Location == "" || req.Price <= 0 {
		writeError(w, http.StatusBadRequest, "商品信息不完整")
		return
	}
	id, err := h.store.CreateProduct(r.Context(), claims.ID, req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建商品失败")
		return
	}
	h.syncProductAsync(id, false)
	writeJSON(w, http.StatusOK, "发布成功", map[string]int64{"id": id})
}

func writeProductError(w http.ResponseWriter, err error, fallback string) {
	var domainErr *store.DomainError
	if errors.As(err, &domainErr) {
		writeError(w, domainErr.Status, domainErr.Message)
		return
	}
	writeError(w, http.StatusInternalServerError, fallback)
}

func (h *ProductHandler) Update(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	id, ok := parseID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	var req contract.UpdateProductRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Price != nil && *req.Price <= 0 {
		writeError(w, http.StatusBadRequest, "价格必须大于 0")
		return
	}
	if err := h.store.UpdateProduct(r.Context(), id, claims.ID, req); err != nil {
		writeProductError(w, err, "更新商品失败")
		return
	}
	h.syncProductAsync(id, false)
	product, err := h.store.GetProduct(r.Context(), id)
	if err != nil {
		writeJSON(w, http.StatusOK, "更新成功", nil)
		return
	}
	writeJSON(w, http.StatusOK, "更新成功", toProductResponse(product))
}

func (h *ProductHandler) Delete(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	id, ok := parseID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	if err := h.store.DeleteProduct(r.Context(), id, claims.ID); err != nil {
		writeProductError(w, err, "删除商品失败")
		return
	}
	h.syncProductAsync(id, true)
	writeJSON(w, http.StatusOK, "删除成功", nil)
}

func (h *ProductHandler) UpdateStatus(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	id, ok := parseID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	var req contract.UpdateProductStatusRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	status := string(req.Status)
	switch status {
	case "ON_SALE", "RESERVED", "SOLD", "DELETED":
	default:
		writeError(w, http.StatusBadRequest, "无效的商品状态")
		return
	}
	if err := h.store.UpdateProductStatus(r.Context(), id, claims.ID, status); err != nil {
		writeProductError(w, err, "更新状态失败")
		return
	}
	h.syncProductAsync(id, status == "DELETED")
	writeJSON(w, http.StatusOK, "状态更新成功", nil)
}

func (h *ProductHandler) IncreaseView(w http.ResponseWriter, r *http.Request) {
	id, ok := parseID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的商品编号")
		return
	}
	if err := h.store.IncreaseView(r.Context(), id); err != nil {
		writeError(w, http.StatusInternalServerError, "更新浏览量失败")
		return
	}
	writeJSON(w, http.StatusOK, "", nil)
}

type CategoryHandler struct {
	store store.Store
}

func NewCategoryHandler(s store.Store) *CategoryHandler {
	return &CategoryHandler{store: s}
}

func (h *CategoryHandler) List(w http.ResponseWriter, r *http.Request) {
	categories, err := h.store.ListCategories(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询分类失败")
		return
	}
	content := make([]map[string]interface{}, 0, len(categories))
	for _, category := range categories {
		content = append(content, map[string]interface{}{"id": category.ID, "name": category.Name})
	}
	writeJSON(w, http.StatusOK, "", content)
}
