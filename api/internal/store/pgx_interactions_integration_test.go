package store

import (
	"context"
	"testing"

	"github.com/Congmoow/UniMart/api/internal/contract"
)

func TestPgxOrderInteractionsPersistAndAuthorize(t *testing.T) {
	s, _ := openIntegrationStore(t)
	ctx := context.Background()
	seller, err := s.CreateUser(ctx, "20999001", "13899990001", "hash-seller", "卖家")
	if err != nil {
		t.Fatal(err)
	}
	buyer, err := s.CreateUser(ctx, "20999002", "13899990002", "hash-buyer", "买家")
	if err != nil {
		t.Fatal(err)
	}
	productID, err := s.CreateProduct(ctx, seller.ID, contract.CreateProductRequest{
		Title: "交互测试商品", Description: "订单聊天和反馈", Price: 19.9, Location: "南门",
	})
	if err != nil {
		t.Fatal(err)
	}
	order, err := s.CreateOrder(ctx, buyer.ID, contract.CreateOrderRequest{
		ProductId: int(productID), MeetLocation: "南门", ContactPhone: "13900000000", ContactName: "买家",
	})
	if err != nil {
		t.Fatal(err)
	}

	buyerSession, err := s.StartOrderChatSession(ctx, buyer.ID, order.ID)
	if err != nil {
		t.Fatal(err)
	}
	sellerSession, err := s.StartOrderChatSession(ctx, seller.ID, order.ID)
	if err != nil {
		t.Fatal(err)
	}
	if buyerSession.ID != sellerSession.ID || buyerSession.BuyerID != buyer.ID || buyerSession.SellerID != seller.ID {
		t.Fatalf("订单会话参与者错误: buyer=%+v seller=%+v", buyerSession, sellerSession)
	}
	if _, err = s.GetChatSessionForUser(ctx, seller.ID, buyerSession.ID); err != nil {
		t.Fatalf("卖家应能读取订单会话: %v", err)
	}
	if _, err = s.GetChatSessionForUser(ctx, seller.ID+1000, buyerSession.ID); err == nil {
		t.Fatal("无关用户不应读取订单会话")
	}

	report, err := s.CreateOrderReport(ctx, order.ID, buyer.ID, "  商品与描述不符  ")
	if err != nil {
		t.Fatal(err)
	}
	if report.OrderID != order.ID || report.OrderNo != order.OrderNo || report.Reason != "商品与描述不符" {
		t.Fatalf("反馈内容错误: %+v", report)
	}
	reports, total, err := s.ListOrderReports(ctx, order.OrderNo, 1, 20)
	if err != nil || total != 1 || len(reports) != 1 || reports[0].ID != report.ID {
		t.Fatalf("反馈查询错误: total=%d reports=%+v err=%v", total, reports, err)
	}
	empty, total, err := s.ListOrderReports(ctx, order.OrderNo, 2, 100)
	if err != nil || total != 1 || empty == nil || len(empty) != 0 {
		t.Fatalf("反馈空页应保留总数并返回空数组: total=%d reports=%#v err=%v", total, empty, err)
	}
}
