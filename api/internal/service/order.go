package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/redis/go-redis/v9"
)

// OrderService coordinates cross-domain order workflows: persistence, system
// chat notifications with realtime broadcast, and search index synchronization.
type OrderService struct {
	store  store.OrderStore
	redis  *redis.Client
	search *search.Client
}

func NewOrderService(s store.OrderStore, redisClient *redis.Client, searchClient *search.Client) *OrderService {
	return &OrderService{store: s, redis: redisClient, search: searchClient}
}

func (s *OrderService) Create(ctx context.Context, buyerID int64, req contract.CreateOrderRequest) (store.Order, error) {
	order, err := s.store.CreateOrder(ctx, buyerID, req)
	if err != nil {
		return store.Order{}, err
	}
	s.syncProductAsync(order.ProductID)
	if order.SystemMessage != nil {
		s.publishStoredOrderEvent(ctx, *order.SystemMessage)
	}
	return order, nil
}

func (s *OrderService) publishStoredOrderEvent(ctx context.Context, message store.ChatMessage) {
	if s.redis == nil || message.SessionID <= 0 || message.ID <= 0 {
		return
	}
	payload := contract.ChatMessage{
		Id:         message.ID,
		SessionId:  message.SessionID,
		SenderId:   message.SenderID,
		Content:    message.Content,
		Type:       contract.ChatMessageType(message.Type),
		IsRecalled: message.IsRecalled,
		IsRead:     message.IsRead,
		CreatedAt:  message.CreatedAt,
	}
	if encoded, marshalErr := json.Marshal(map[string]interface{}{
		"type":      "message",
		"sessionId": message.SessionID,
		"message":   payload,
	}); marshalErr == nil {
		_ = s.redis.Publish(ctx, fmt.Sprintf("unimart:chat:session:%d", message.SessionID), encoded).Err()
	}
}

func (s *OrderService) Ship(ctx context.Context, actorID, orderID int64) (store.Order, error) {
	order, err := s.store.ShipOrder(ctx, actorID, orderID)
	if err != nil {
		return store.Order{}, err
	}
	s.notifyOrderEvent(ctx, order, actorID, "卖家已确认发货，请及时沟通线下交接。")
	return order, nil
}

func (s *OrderService) Complete(ctx context.Context, actorID, orderID int64) (store.Order, error) {
	order, err := s.store.CompleteOrder(ctx, actorID, orderID)
	if err != nil {
		return store.Order{}, err
	}
	s.syncProductAsync(order.ProductID)
	s.notifyOrderEvent(ctx, order, actorID, "买家已确认收货，订单已完成。")
	return order, nil
}

func (s *OrderService) Cancel(ctx context.Context, actorID, orderID int64) (store.Order, error) {
	order, err := s.store.CancelOrder(ctx, actorID, orderID)
	if err != nil {
		return store.Order{}, err
	}
	s.syncProductAsync(order.ProductID)
	s.notifyOrderEvent(ctx, order, actorID, "订单已取消。")
	return order, nil
}

func (s *OrderService) notifyOrderEvent(ctx context.Context, order store.Order, actorID int64, content string) {
	if order.ProductID <= 0 || order.BuyerID <= 0 || order.SellerID <= 0 || strings.TrimSpace(content) == "" {
		return
	}
	// Always pass explicit buyerID so session roles never invert regardless of who triggered the transition.
	session, err := s.store.StartChatSession(ctx, order.BuyerID, order.ProductID)
	if err != nil || session.ID <= 0 {
		return
	}
	msg, err := s.store.SendChatMessage(ctx, actorID, session.ID, content, "SYSTEM")
	if err != nil {
		return
	}
	s.publishStoredOrderEvent(ctx, msg)
}

func (s *OrderService) syncProductAsync(productID int64) {
	if s.search == nil || productID <= 0 {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		product, err := s.store.GetProduct(ctx, productID)
		if err != nil {
			return
		}
		if product.Status == "DELETED" {
			_ = s.search.DeleteProduct(ctx, productID)
			return
		}
		var categoryID int64
		if product.CategoryID != nil {
			categoryID = *product.CategoryID
		}
		_ = s.search.UpsertProducts(ctx, []search.ProductDocument{{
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
