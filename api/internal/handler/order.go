package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

type OrderHandler struct {
	store  store.Store
	redis  *redis.Client
	search *search.Client
}

func NewOrderHandler(s store.Store, redisClient ...*redis.Client) *OrderHandler {
	var rc *redis.Client
	if len(redisClient) > 0 {
		rc = redisClient[0]
	}
	return &OrderHandler{store: s, redis: rc}
}

func (h *OrderHandler) WithSearchClient(searchClient *search.Client) *OrderHandler {
	h.search = searchClient
	return h
}

func (h *OrderHandler) syncProductStatusAsync(productID int64) {
	if h.search == nil || productID <= 0 {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		product, err := h.store.GetProduct(ctx, productID)
		if err != nil {
			return
		}
		if product.Status == "DELETED" {
			_ = h.search.DeleteProduct(ctx, productID)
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

func (h *OrderHandler) userDetail(ctx context.Context, userID int64) (map[string]interface{}, string, string) {
	user, err := h.store.FindUserByID(ctx, userID)
	if err != nil {
		return nil, "", ""
	}
	profile, profileErr := h.store.FindProfile(ctx, userID)
	if profileErr != nil {
		profile = store.Profile{UserID: user.ID, Name: user.StudentID, StudentID: user.StudentID, Credit: 700}
	}
	profileCopy := profile
	displayName := strings.TrimSpace(profile.Name)
	if displayName == "" {
		displayName = user.StudentID
	}
	return userWithProfileMap(&store.UserWithProfile{User: user, Profile: &profileCopy}, userID), displayName, profile.AvatarURL
}

func userDisplayFromLoaded(u *store.UserWithProfile, fallbackID int64) (map[string]interface{}, string, string) {
	if u == nil {
		return nil, "", ""
	}
	displayName := u.User.StudentID
	avatar := ""
	if u.Profile != nil {
		if trimmed := strings.TrimSpace(u.Profile.Name); trimmed != "" {
			displayName = trimmed
		}
		avatar = u.Profile.AvatarURL
	}
	return userWithProfileMap(u, fallbackID), displayName, avatar
}

func (h *OrderHandler) detail(r *http.Request, order store.Order) map[string]interface{} {
	ctx := r.Context()
	response := orderMap(order)

	var product *store.Product
	if order.Product != nil {
		product = order.Product
	} else if loaded, err := h.store.GetProduct(ctx, order.ProductID); err == nil {
		product = &loaded
	}
	if product != nil {
		productMap := toProductResponse(*product)
		response["product"] = productMap
		response["productTitle"] = product.Title
		response["productPrice"] = product.Price
		if len(product.Images) > 0 {
			response["productImage"] = product.Images[0]
		}
	}

	var buyerMap map[string]interface{}
	var buyerName, buyerAvatar string
	if order.Buyer != nil {
		buyerMap, buyerName, buyerAvatar = userDisplayFromLoaded(order.Buyer, order.BuyerID)
	} else {
		buyerMap, buyerName, buyerAvatar = h.userDetail(ctx, order.BuyerID)
	}
	if buyerMap != nil {
		response["buyer"] = buyerMap
		response["buyerName"] = buyerName
		if buyerAvatar != "" {
			response["buyerAvatar"] = buyerAvatar
		}
	}

	var sellerMap map[string]interface{}
	var sellerName, sellerAvatar string
	if order.Seller != nil {
		sellerMap, sellerName, sellerAvatar = userDisplayFromLoaded(order.Seller, order.SellerID)
	} else {
		sellerMap, sellerName, sellerAvatar = h.userDetail(ctx, order.SellerID)
	}
	if sellerMap != nil {
		response["seller"] = sellerMap
		response["sellerName"] = sellerName
		if sellerAvatar != "" {
			response["sellerAvatar"] = sellerAvatar
		}
	}
	return response
}

func (h *OrderHandler) sendOrderNotification(ctx context.Context, order store.Order, actorID int64, content string) {
	if order.ProductID <= 0 || order.BuyerID <= 0 || order.SellerID <= 0 || strings.TrimSpace(content) == "" {
		return
	}
	// Always pass explicit buyerID so buyer/seller session roles never invert regardless of user IDs.
	session, err := h.store.StartChatSession(ctx, order.BuyerID, order.ProductID)
	if err != nil || session.ID <= 0 {
		return
	}
	msg, err := h.store.SendChatMessage(ctx, actorID, session.ID, content, "SYSTEM")
	if err != nil || h.redis == nil {
		return
	}
	if encoded, marshalErr := json.Marshal(map[string]interface{}{
		"type":      "message",
		"sessionId": session.ID,
		"message":   messageMap(msg),
	}); marshalErr == nil {
		_ = h.redis.Publish(ctx, fmt.Sprintf("unimart:chat:session:%d", session.ID), encoded).Err()
	}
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
	note := fmt.Sprintf("已下单（订单号 %s），联系人：%s（%s），交易地点：%s", order.OrderNo, req.ContactName, req.ContactPhone, req.MeetLocation)
	if req.Remark != nil && strings.TrimSpace(*req.Remark) != "" {
		note += "，备注：" + strings.TrimSpace(*req.Remark)
	}
	h.syncProductStatusAsync(order.ProductID)
	h.sendOrderNotification(r.Context(), order, claims.ID, note)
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

func (h *OrderHandler) respondWithOrders(w http.ResponseWriter, r *http.Request, orders []store.Order, err error) {
	if err != nil {
		writeOrderError(w, err)
		return
	}
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	content := make([]map[string]interface{}, 0, len(orders))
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
	h.transition(w, r, "订单发货成功", "卖家已确认发货，请及时沟通线下交接。", false, func(userID, orderID int64) (store.Order, error) {
		return h.store.ShipOrder(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Complete(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单完成", "买家已确认收货，订单已完成。", true, func(userID, orderID int64) (store.Order, error) {
		return h.store.CompleteOrder(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "订单已取消", "订单已取消。", true, func(userID, orderID int64) (store.Order, error) {
		return h.store.CancelOrder(r.Context(), userID, orderID)
	})
}

func (h *OrderHandler) transition(w http.ResponseWriter, r *http.Request, message, notification string, syncProduct bool, action func(userID, orderID int64) (store.Order, error)) {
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
	if syncProduct {
		h.syncProductStatusAsync(order.ProductID)
	}
	h.sendOrderNotification(r.Context(), order, claims.ID, notification)
	writeJSON(w, http.StatusOK, message, h.detail(r, order))
}
