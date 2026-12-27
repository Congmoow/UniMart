package handler

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/service"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

type OrderHandler struct {
	store   store.OrderStore
	service *service.OrderService
	redis   *redis.Client
}

func NewOrderHandler(s store.OrderStore, redisClient ...*redis.Client) *OrderHandler {
	var rc *redis.Client
	if len(redisClient) > 0 {
		rc = redisClient[0]
	}
	return &OrderHandler{
		store:   s,
		redis:   rc,
		service: service.NewOrderService(s, rc, nil),
	}
}

func (h *OrderHandler) WithSearchClient(searchClient *search.Client) *OrderHandler {
	h.service = service.NewOrderService(h.store, h.redis, searchClient)
	return h
}

func (h *OrderHandler) loadUser(ctx context.Context, userID int64) *store.UserWithProfile {
	user, err := h.store.FindUserByID(ctx, userID)
	if err != nil {
		return nil
	}
	profile, profileErr := h.store.FindProfile(ctx, userID)
	if profileErr != nil {
		profile = store.Profile{UserID: user.ID, Name: user.StudentID, StudentID: user.StudentID, Credit: 700}
	}
	profileCopy := profile
	return &store.UserWithProfile{User: user, Profile: &profileCopy}
}

func (h *OrderHandler) detail(r *http.Request, order store.Order) contract.OrderDetail {
	ctx := r.Context()
	response := contract.OrderDetail{
		Id:            order.ID,
		OrderNo:       order.OrderNo,
		ProductId:     order.ProductID,
		BuyerId:       order.BuyerID,
		SellerId:      order.SellerID,
		PriceSnapshot: float32(order.PriceSnapshot),
		Status:        contract.OrderDetailStatus(order.Status),
		MeetLocation:  strPtr(order.MeetLocation),
		ContactName:   strPtrIfNonEmpty(order.ContactName),
		ContactPhone:  strPtrIfNonEmpty(order.ContactPhone),
		Remark:        strPtrIfNonEmpty(order.Remark),
		MeetTime:      order.MeetTime,
		CreatedAt:     order.CreatedAt,
		UpdatedAt:     order.UpdatedAt,
	}

	var product *store.Product
	if order.Product != nil {
		product = order.Product
	} else if loaded, err := h.store.GetProduct(ctx, order.ProductID); err == nil {
		product = &loaded
	}
	if product != nil {
		prodContract := toContractProduct(*product)
		response.Product = &prodContract
		response.ProductTitle = strPtr(product.Title)
		response.ProductPrice = float32Ptr(product.Price)
		if len(product.Images) > 0 {
			response.ProductImage = strPtr(product.Images[0])
		}
	}

	buyerLoaded := order.Buyer
	if buyerLoaded == nil {
		buyerLoaded = h.loadUser(ctx, order.BuyerID)
	}
	response.Buyer = toContractUserFromLoaded(buyerLoaded, order.BuyerID)
	if name, avatar := displayNameFromUser(buyerLoaded); name != "" || avatar != "" {
		response.BuyerName = strPtrIfNonEmpty(name)
		response.BuyerAvatar = strPtrIfNonEmpty(avatar)
	}

	sellerLoaded := order.Seller
	if sellerLoaded == nil {
		sellerLoaded = h.loadUser(ctx, order.SellerID)
	}
	response.Seller = toContractUserFromLoaded(sellerLoaded, order.SellerID)
	if name, avatar := displayNameFromUser(sellerLoaded); name != "" || avatar != "" {
		response.SellerName = strPtrIfNonEmpty(name)
		response.SellerAvatar = strPtrIfNonEmpty(avatar)
	}

	return response
}

func writeOrderError(w http.ResponseWriter, err error) {
	var domainErr *store.DomainError
	if errors.As(err, &domainErr) {
		writeError(w, domainErr.Status, domainErr.Message)
		return
	}
	writeError(w, http.StatusInternalServerError, "订单操作失败")
}

func parseOrderID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	return id, err == nil && id > 0
}

func parsePageOptions(r *http.Request, defaultLimit, maxLimit int) store.PageOptions {
	limit := parseIntQuery(r, "limit", parseIntQuery(r, "size", defaultLimit))
	if limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	offset := parseIntQuery(r, "offset", -1)
	if offset < 0 {
		page := parseIntQuery(r, "page", 0)
		if page > 0 {
			offset = page * limit
		} else {
			offset = 0
		}
	}
	return store.PageOptions{Limit: limit, Offset: offset}
}

func (h *OrderHandler) Create(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.CreateOrderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.ProductId <= 0 || req.MeetLocation == "" || req.ContactName == "" || !phonePattern.MatchString(req.ContactPhone) {
		writeError(w, http.StatusBadRequest, "订单信息不完整或手机号格式不正确")
		return
	}
	order, err := h.service.Create(r.Context(), claims.ID, req)
	if err != nil {
		writeOrderError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "订单创建成功", h.detail(r, order))
}

func (h *OrderHandler) GetDetail(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	orderID, ok := parseOrderID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的订单编号")
		return
	}
	order, err := h.store.GetOrder(r.Context(), orderID)
	if err != nil {
		writeOrderError(w, err)
		return
	}
	if order.BuyerID != claims.ID && order.SellerID != claims.ID {
		writeError(w, http.StatusForbidden, "无权查看此订单")
		return
	}
	writeJSON(w, http.StatusOK, "", h.detail(r, order))
}

func (h *OrderHandler) respondWithOrders(w http.ResponseWriter, r *http.Request, orders []store.Order, err error) {
	if err != nil {
		writeOrderError(w, err)
		return
	}
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	content := make([]contract.OrderDetail, 0, len(orders))
	for _, order := range orders {
		if status != "" && status != "ALL" && order.Status != status {
			continue
		}
		content = append(content, h.detail(r, order))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *OrderHandler) ListMine(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	page := parsePageOptions(r, 50, 100)
	if r.URL.Query().Get("role") == "SELL" {
		orders, err := h.store.ListOrdersBySeller(r.Context(), claims.ID, status, page)
		h.respondWithOrders(w, r, orders, err)
		return
	}
	orders, err := h.store.ListOrdersByBuyer(r.Context(), claims.ID, status, page)
	h.respondWithOrders(w, r, orders, err)
}

func (h *OrderHandler) ListSales(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	page := parsePageOptions(r, 50, 100)
	orders, err := h.store.ListOrdersBySeller(r.Context(), claims.ID, status, page)
	h.respondWithOrders(w, r, orders, err)
}

func (h *OrderHandler) Ship(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单发货成功", func(userID, orderID int64) (store.Order, error) {
		return h.service.Ship(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Complete(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单完成", func(userID, orderID int64) (store.Order, error) {
		return h.service.Complete(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单已取消", func(userID, orderID int64) (store.Order, error) {
		return h.service.Cancel(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) transition(w http.ResponseWriter, r *http.Request, message string, action func(userID, orderID int64) (store.Order, error)) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	orderID, ok := parseOrderID(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的订单编号")
		return
	}
	order, err := action(claims.ID, orderID)
	if err != nil {
		writeOrderError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, message, h.detail(r, order))
}
