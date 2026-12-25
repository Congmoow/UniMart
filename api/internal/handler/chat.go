package handler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/Congmoow/UniMart/pkg/auth"
	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

const (
	wsTicketTTL = 30 * time.Second
)

type wsTicketSaver func(ctx context.Context, ticket string, payload []byte, ttl time.Duration) error

type ChatHandler struct {
	store      store.ChatStore
	redis      *redis.Client
	saveTicket wsTicketSaver
}

func NewChatHandler(s store.ChatStore, redisClient *redis.Client) *ChatHandler {
	h := &ChatHandler{store: s, redis: redisClient}
	if redisClient != nil {
		h.saveTicket = func(ctx context.Context, ticket string, payload []byte, ttl time.Duration) error {
			return redisClient.Set(ctx, auth.WSTicketPrefix+ticket, payload, ttl).Err()
		}
	}
	return h
}

func writeChatError(w http.ResponseWriter, err error) {
	var domainErr *store.DomainError
	if errors.As(err, &domainErr) {
		writeError(w, domainErr.Status, domainErr.Message)
		return
	}
	writeError(w, http.StatusInternalServerError, "聊天操作失败")
}

func (h *ChatHandler) Start(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.StartChatRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	session, err := h.store.StartChatSession(r.Context(), claims.ID, int64(req.ProductId))
	if err != nil {
		writeChatError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "", toContractChatSession(session, claims.ID))
}

func (h *ChatHandler) Sessions(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	sessions, err := h.store.ListChatSessions(r.Context(), claims.ID, parsePageOptions(r, 50, 100))
	if err != nil {
		writeChatError(w, err)
		return
	}
	content := make([]contract.ChatSession, 0, len(sessions))
	for _, session := range sessions {
		content = append(content, toContractChatSession(session, claims.ID))
	}
	writeJSON(w, http.StatusOK, "", content)
}

func pathInt64(r *http.Request, key string) (int64, bool) {
	value, err := strconv.ParseInt(chi.URLParam(r, key), 10, 64)
	return value, err == nil && value > 0
}

func (h *ChatHandler) Messages(w http.ResponseWriter, r *http.Request) {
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
	beforeID, _ := strconv.ParseInt(r.URL.Query().Get("beforeId"), 10, 64)
	limit := parseIntQuery(r, "limit", 200)
	messages, err := h.store.ListChatMessages(r.Context(), claims.ID, sessionID, store.MessageQueryOptions{
		BeforeID: beforeID,
		Limit:    limit,
	})
	if err != nil {
		writeChatError(w, err)
		return
	}
	content := make([]contract.ChatMessage, 0, len(messages))
	for _, message := range messages {
		content = append(content, toContractChatMessage(message, nil))
	}
	writeJSON(w, http.StatusOK, "", content)
}

type chatBroadcastEvent struct {
	Type      string               `json:"type"`
	SessionID int64                `json:"sessionId"`
	Message   contract.ChatMessage `json:"message"`
}

func (h *ChatHandler) Send(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.SendMessageRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.SessionId <= 0 || strings.TrimSpace(req.Content) == "" {
		writeError(w, http.StatusBadRequest, "消息内容不能为空")
		return
	}
	msgType := "TEXT"
	if req.Type != nil && strings.TrimSpace(string(*req.Type)) != "" {
		msgType = strings.ToUpper(strings.TrimSpace(string(*req.Type)))
		switch msgType {
		case "TEXT", "IMAGE", "SYSTEM":
		default:
			writeError(w, http.StatusBadRequest, "不支持的消息类型")
			return
		}
	}
	message, err := h.store.SendChatMessage(r.Context(), claims.ID, int64(req.SessionId), req.Content, msgType)
	if err != nil {
		writeChatError(w, err)
		return
	}
	payload := toContractChatMessage(message, nil)
	if h.redis != nil {
		if encoded, marshalErr := json.Marshal(chatBroadcastEvent{
			Type:      "message",
			SessionID: int64(req.SessionId),
			Message:   payload,
		}); marshalErr == nil {
			_ = h.redis.Publish(r.Context(), fmt.Sprintf("unimart:chat:session:%d", req.SessionId), encoded).Err()
		}
	}
	writeJSON(w, http.StatusOK, "", payload)
}

func (h *ChatHandler) MarkRead(w http.ResponseWriter, r *http.Request) {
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
	if err := h.store.MarkChatRead(r.Context(), claims.ID, sessionID); err != nil {
		writeChatError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, "已读", nil)
}

func (h *ChatHandler) Recall(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	messageID, ok := pathInt64(r, "messageId")
	if !ok {
		writeError(w, http.StatusBadRequest, "无效的消息编号")
		return
	}
	message, err := h.store.RecallChatMessage(r.Context(), claims.ID, messageID)
	if err != nil {
		writeChatError(w, err)
		return
	}
	recalledAt := time.Now()
	response := toContractChatMessage(message, &recalledAt)
	if h.redis != nil && message.SessionID > 0 {
		if encoded, marshalErr := json.Marshal(chatBroadcastEvent{
			Type:      "recall",
			SessionID: message.SessionID,
			Message:   response,
		}); marshalErr == nil {
			_ = h.redis.Publish(r.Context(), fmt.Sprintf("unimart:chat:session:%d", message.SessionID), encoded).Err()
		}
	}
	writeJSON(w, http.StatusOK, "撤回成功", response)
}

func generateWSTicket() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func (h *ChatHandler) IssueWSTicket(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	if h.saveTicket == nil {
		writeError(w, http.StatusServiceUnavailable, "实时服务暂不可用")
		return
	}
	var req contract.WsTicketRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.SessionId <= 0 {
		writeError(w, http.StatusBadRequest, "无效的会话编号")
		return
	}
	sessionID := int64(req.SessionId)
	if err := h.store.CheckChatSessionAccess(r.Context(), claims.ID, sessionID); err != nil {
		writeChatError(w, err)
		return
	}
	ticket, err := generateWSTicket()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "生成连接票据失败")
		return
	}
	payload, err := json.Marshal(map[string]int64{
		"userId":    claims.ID,
		"sessionId": sessionID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "生成连接票据失败")
		return
	}
	if err = h.saveTicket(r.Context(), ticket, payload, wsTicketTTL); err != nil {
		writeError(w, http.StatusServiceUnavailable, "实时服务暂不可用")
		return
	}
	writeJSON(w, http.StatusOK, "", contract.WsTicketData{
		Ticket:    ticket,
		ExpiresIn: int(wsTicketTTL.Seconds()),
	})
}
