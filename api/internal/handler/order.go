package handler

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
)

type OrderHandler struct {
	store store.Store
}

func NewOrderHandler(s store.Store) *OrderHandler {
	return &OrderHandler{store: s}
}

func orderMap(order store.Order) map[string]interface{} {
	return map[string]interface{}{
		"id":            order.ID,
		"orderNo":       order.OrderNo,
		"productId":     order.ProductID,
		"buyerId":       order.BuyerID,
		"sellerId":      order.SellerID,
		"priceSnapshot": order.PriceSnapshot,
		"status":        order.Status,
		"meetLocation":  order.MeetLocation,
		"meetTime":      order.MeetTime,
		"createdAt":     order.CreatedAt,
		"updatedAt":     order.UpdatedAt,
	}
}

func userSummary(user store.User) map[string]interface{} {
	createdAt := user.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	updatedAt := user.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = createdAt
	}
	return map[string]interface{}{
		"id":        user.ID,
		"studentId": user.StudentID,
		"phone":     user.Phone,
		"role":      user.Role,
		"createdAt": createdAt,
		"updatedAt": updatedAt,
	}
}

func (h *OrderHandler) detail(r *http.Request, order store.Order) map[string]interface{} {
	response := orderMap(order)
	if product, err := h.store.GetProduct(r.Context(), order.ProductID); err == nil {
		productMap := toProductResponse(product)
		response["product"] = productMap
		response["productTitle"] = product.Title
		response["productPrice"] = product.Price
		if len(product.Images) > 0 {
			response["productImage"] = product.Images[0]
		}
	}
	if buyer, err := h.store.FindUserByID(r.Context(), order.BuyerID); err == nil {
		response["buyer"] = userSummary(buyer)
		response["buyerName"] = buyer.StudentID
	}
	if seller, err := h.store.FindUserByID(r.Context(), order.SellerID); err == nil {
		response["seller"] = userSummary(seller)
		response["sellerName"] = seller.StudentID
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
	order, err := h.store.CreateOrder(r.Context(), claims.ID, req)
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
	status := r.URL.Query().Get("status")
	content := make([]map[string]interface{}, 0, len(orders))
	for _, order := range orders {
		if status != "" && status != "ALL" && order.Status != status {
			continue
		}
		content = append(content, orderMap(order))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func (h *OrderHandler) ListMine(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	if r.URL.Query().Get("role") == "SELL" {
		orders, err := h.store.ListOrdersBySeller(r.Context(), claims.ID)
		h.respondWithOrders(w, r, orders, err)
		return
	}
	orders, err := h.store.ListOrdersByBuyer(r.Context(), claims.ID)
	h.respondWithOrders(w, r, orders, err)
}

func (h *OrderHandler) ListSales(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	orders, err := h.store.ListOrdersBySeller(r.Context(), claims.ID)
	h.respondWithOrders(w, r, orders, err)
}

func (h *OrderHandler) Ship(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单发货成功", func(userID, orderID int64) (store.Order, error) {
		return h.store.ShipOrder(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Complete(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单完成", func(userID, orderID int64) (store.Order, error) {
		return h.store.CompleteOrder(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单已取消", func(userID, orderID int64) (store.Order, error) {
		return h.store.CancelOrder(r.Context(), userID, orderID)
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
