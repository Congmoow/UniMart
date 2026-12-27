package handler

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
)

type orderInteractionStore interface {
	StartOrderChatSession(ctx context.Context, userID, orderID int64) (store.ChatSession, error)
	GetChatSessionForUser(ctx context.Context, userID, sessionID int64) (store.ChatSession, error)
	CreateOrderReport(ctx context.Context, orderID, reporterID int64, reason string) (store.OrderReport, error)
	ListOrderReports(ctx context.Context, keyword string, page, size int) ([]store.OrderReport, int64, error)
}

type OrderInteractionHandler struct {
	store orderInteractionStore
}

func NewOrderInteractionHandler(s orderInteractionStore) *OrderInteractionHandler {
	return &OrderInteractionHandler{store: s}
}

func orderInteractionError(w http.ResponseWriter, err error) {
	var domainErr *store.DomainError
	if errors.As(err, &domainErr) {
		writeError(w, domainErr.Status, domainErr.Message)
		return
	}
	writeError(w, http.StatusInternalServerError, "订单交互操作失败")
}

func (h *OrderInteractionHandler) StartOrderChat(w http.ResponseWriter, r *http.Request) {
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
	session, err := h.store.StartOrderChatSession(r.Context(), claims.ID, orderID)
	if err != nil {
		orderInteractionError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "", toContractChatSession(session, claims.ID))
}

func (h *OrderInteractionHandler) GetChatSession(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	sessionID, ok := pathInt64(r, "sessionId")
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的会话编号")
		return
	}
	session, err := h.store.GetChatSessionForUser(r.Context(), claims.ID, sessionID)
	if err != nil {
		orderInteractionError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "", toContractChatSession(session, claims.ID))
}

func (h *OrderInteractionHandler) CreateOrderReport(w http.ResponseWriter, r *http.Request) {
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
	var request struct {
		Reason string `json:"reason"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	request.Reason = strings.TrimSpace(request.Reason)
	if request.Reason == "" || len([]rune(request.Reason)) > 1000 {
		writeError(w, http.StatusBadRequest, "反馈内容长度必须为 1 到 1000 个字符")
		return
	}
	report, err := h.store.CreateOrderReport(r.Context(), orderID, claims.ID, request.Reason)
	if err != nil {
		orderInteractionError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "反馈已提交", contract.OrderReport{
		Id: report.ID, OrderId: report.OrderID, OrderNo: report.OrderNo,
		ReporterId: report.ReporterID, Reason: report.Reason, CreatedAt: report.CreatedAt,
	})
}

func (h *OrderInteractionHandler) ListOrderReports(w http.ResponseWriter, r *http.Request) {
	page, size, keyword := pagination(r)
	reports, total, err := h.store.ListOrderReports(r.Context(), keyword, page, size)
	if err != nil {
		orderInteractionError(w, err)
		return
	}
	items := make([]contract.OrderReport, 0, len(reports))
	for _, report := range reports {
		items = append(items, contract.OrderReport{
			Id: report.ID, OrderId: report.OrderID, OrderNo: report.OrderNo,
			ReporterId: report.ReporterID, Reason: report.Reason, CreatedAt: report.CreatedAt,
		})
	}
	writeJSON(w, http.StatusOK, "", contract.OrderReportList{
		Reports: items, Total: total, Page: page, PageSize: size,
		TotalPages: calcTotalPages(total, size),
	})
}
