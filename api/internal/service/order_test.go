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

func TestOrderServiceNotifiesChatUsingBuyerSessionOrientation(t *testing.T) {
	st := &stubOrderStore{
		createdOrder: store.Order{ID: 5, OrderNo: "ORD-5", ProductID: 12, BuyerID: 100, SellerID: 200, Status: "PENDING"},
		shippedOrder: store.Order{ID: 5, OrderNo: "ORD-5", ProductID: 12, BuyerID: 100, SellerID: 200, Status: "SHIPPED"},
	}
	svc := NewOrderService(st, nil, nil)

	remark := "放门卫"
	if _, err := svc.Create(context.Background(), 100, contract.CreateOrderRequest{
		ProductId: 12, MeetLocation: "北门", ContactName: "张三", ContactPhone: "13900000000", Remark: &remark,
	}); err != nil {
		t.Fatalf("create order: %v", err)
	}
	if st.startedBuyer != 100 || st.notifiedUser != 100 || !strings.Contains(st.notifiedText, "SYSTEM:已下单") || !strings.Contains(st.notifiedText, "放门卫") {
		t.Fatalf("unexpected create notification: buyer=%d actor=%d text=%q", st.startedBuyer, st.notifiedUser, st.notifiedText)
	}

	// Seller ships order: StartChatSession must still receive buyerID (100), not sellerID (200).
	if _, err := svc.Ship(context.Background(), 200, 5); err != nil {
		t.Fatalf("ship order: %v", err)
	}
	if st.startedBuyer != 100 || st.notifiedUser != 200 || !strings.Contains(st.notifiedText, "卖家已确认发货") {
		t.Fatalf("unexpected ship notification: buyer=%d actor=%d text=%q", st.startedBuyer, st.notifiedUser, st.notifiedText)
	}
}
