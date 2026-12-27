package service

import (
	"context"
	"strings"
	"testing"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
)

type stubOrderStore struct {
	store.OrderStore
	createdOrder  store.Order
	shippedOrder  store.Order
	notifiedUser  int64
	notifiedText  string
	startedBuyer  int64
	startedProdID int64
}

func (s *stubOrderStore) CreateOrder(context.Context, int64, contract.CreateOrderRequest) (store.Order, error) {
	return s.createdOrder, nil
}

func (s *stubOrderStore) ShipOrder(context.Context, int64, int64) (store.Order, error) {
	return s.shippedOrder, nil
}

func (s *stubOrderStore) StartChatSession(_ context.Context, buyerID, productID int64) (store.ChatSession, error) {
	s.startedBuyer = buyerID
	s.startedProdID = productID
	return store.ChatSession{ID: 88, BuyerID: buyerID, ProductID: productID}, nil
}

func (s *stubOrderStore) SendChatMessage(_ context.Context, actorID, _ int64, content, msgType string) (store.ChatMessage, error) {
	s.notifiedUser = actorID
	s.notifiedText = msgType + ":" + content
	return store.ChatMessage{ID: 1, SessionID: 88, SenderID: actorID, Content: content, Type: msgType}, nil
}

func TestOrderServiceUsesStoredSystemMessageWithoutCreatingDuplicate(t *testing.T) {
	st := &stubOrderStore{
		createdOrder: store.Order{
			ID: 5, OrderNo: "ORD-5", ProductID: 12, BuyerID: 100, SellerID: 200, Status: "PENDING",
			SystemMessage: &store.ChatMessage{
				ID: 99, SessionID: 88, SenderID: 100, Content: "已下单（订单号 ORD-5）", Type: "SYSTEM",
			},
		},
	}
	svc := NewOrderService(st, nil, nil)
	if _, err := svc.Create(context.Background(), 100, contract.CreateOrderRequest{
		ProductId: 12, MeetLocation: "北门", ContactName: "张三", ContactPhone: "13900000000",
	}); err != nil {
		t.Fatalf("create order: %v", err)
	}
	if st.startedBuyer != 0 || st.notifiedUser != 0 {
		t.Fatalf("stored system message should not create a duplicate: buyer=%d actor=%d", st.startedBuyer, st.notifiedUser)
	}
}

func TestOrderServiceNotifiesChatUsingBuyerSessionOrientation(t *testing.T) {
	st := &stubOrderStore{
		shippedOrder: store.Order{ID: 5, OrderNo: "ORD-5", ProductID: 12, BuyerID: 100, SellerID: 200, Status: "SHIPPED"},
	}
	svc := NewOrderService(st, nil, nil)
	if _, err := svc.Ship(context.Background(), 200, 5); err != nil {
		t.Fatalf("ship order: %v", err)
	}
	if st.startedBuyer != 100 || st.notifiedUser != 200 || !strings.Contains(st.notifiedText, "卖家已确认发货") {
		t.Fatalf("unexpected ship notification: buyer=%d actor=%d text=%q", st.startedBuyer, st.notifiedUser, st.notifiedText)
	}
}
