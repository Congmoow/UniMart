package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Congmoow/UniMart/api/internal/store"
)

type interactionStoreStub struct {
	session store.ChatSession
	report  store.OrderReport
	reports []store.OrderReport
	reason  string
}

func (s *interactionStoreStub) StartOrderChatSession(context.Context, int64, int64) (store.ChatSession, error) {
	return s.session, nil
}

func (s *interactionStoreStub) GetChatSessionForUser(context.Context, int64, int64) (store.ChatSession, error) {
	return s.session, nil
}

func (s *interactionStoreStub) CreateOrderReport(_ context.Context, _ int64, _ int64, reason string) (store.OrderReport, error) {
	s.reason = reason
	return s.report, nil
}

func (s *interactionStoreStub) ListOrderReports(context.Context, string, int, int) ([]store.OrderReport, int64, error) {
	return s.reports, int64(len(s.reports)), nil
}

func TestStartOrderChatReturnsSingleEnvelopeData(t *testing.T) {
	h := NewOrderInteractionHandler(&interactionStoreStub{session: store.ChatSession{
		ID: 42, ProductID: 9, BuyerID: 7, SellerID: 8,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}})
	response := httptest.NewRecorder()
	h.StartOrderChat(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/orders/12/chat", nil), map[string]string{"id": "12"}), 7))

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	var payload struct {
		Success bool `json:"success"`
		Data    struct {
			ID int64 `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if !payload.Success || payload.Data.ID != 42 {
		t.Fatalf("unexpected chat response: %s", response.Body.String())
	}
}

func TestCreateOrderReportTrimsReasonAndReturnsReport(t *testing.T) {
	stub := &interactionStoreStub{report: store.OrderReport{
		ID: 3, OrderID: 12, OrderNo: "ORD-12", ReporterID: 7,
		Reason: "商品描述不符", CreatedAt: time.Now(),
	}}
	h := NewOrderInteractionHandler(stub)
	response := httptest.NewRecorder()
	h.CreateOrderReport(response, withClaims(withParams(jsonRequest(http.MethodPost, "/api/orders/12/reports", `{"reason":"  商品描述不符  "}`), map[string]string{"id": "12"}), 7))

	if response.Code != http.StatusOK || stub.reason != "商品描述不符" {
		t.Fatalf("expected trimmed report, status=%d reason=%q", response.Code, stub.reason)
	}
	if strings.Contains(response.Body.String(), `"data":{"success"`) {
		t.Fatalf("report response contains nested envelope: %s", response.Body.String())
	}
}

func TestListOrderReportsReturnsPaginationData(t *testing.T) {
	h := NewOrderInteractionHandler(&interactionStoreStub{reports: []store.OrderReport{{
		ID: 3, OrderID: 12, OrderNo: "ORD-12", ReporterID: 7, Reason: "反馈", CreatedAt: time.Now(),
	}}})
	response := httptest.NewRecorder()
	h.ListOrderReports(response, httptest.NewRequest(http.MethodGet, "/api/admin/order-reports?page=2&pageSize=20", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	var payload struct {
		Data struct {
			Page     int `json:"page"`
			PageSize int `json:"pageSize"`
			Reports  []struct {
				ID int64 `json:"id"`
			} `json:"reports"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Data.Page != 2 || payload.Data.PageSize != 20 || len(payload.Data.Reports) != 1 {
		t.Fatalf("unexpected report pagination: %s", response.Body.String())
	}
}
