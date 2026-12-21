package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
)

type ChatHandler struct {
	store store.Store
	redis *redis.Client
}

func NewChatHandler(s store.Store, redisClient *redis.Client) *ChatHandler {
	return &ChatHandler{store: s, redis: redisClient}
}

func sessionMap(session store.ChatSession) map[string]interface{} {
	return map[string]interface{}{
		"id": session.ID, "productId": session.ProductID,
		"buyerId": session.BuyerID, "sellerId": session.SellerID,
		"createdAt": session.CreatedAt, "updatedAt": session.UpdatedAt,
	}
}

func messageMap(message store.ChatMessage) map[string]interface{} {
	return map[string]interface{}{
		"id": message.ID, "sessionId": message.SessionID, "senderId": message.SenderID,
		"content": message.Content, "type": message.Type,
		"isRecalled": message.IsRecalled, "isRead": message.IsRead, "createdAt": message.CreatedAt,
	}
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
	writeJSON(w, http.StatusOK, "", sessionMap(session))
}

func (h *ChatHandler) Sessions(w http.ResponseWriter, r *http.Request) {
	claims := ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	sessions, err := h.store.ListChatSessions(r.Context(), claims.ID)
	if err != nil {
		writeChatError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(sessions))
	for _, session := range sessions {
		content = append(content, sessionMap(session))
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
	messages, err := h.store.ListChatMessages(r.Context(), claims.ID, sessionID)
	if err != nil {
		writeChatError(w, err)
		return
	}
	content := make([]map[string]interface{}, 0, len(messages))
	for _, message := range messages {
		content = append(content, messageMap(message))
	}
	writeJSON(w, http.StatusOK, "", content)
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
	if req.SessionId <= 0 || req.Content == "" {
		writeError(w, http.StatusBadRequest, "消息内容不能为空")
		return
	}
	message, err := h.store.SendChatMessage(r.Context(), claims.ID, int64(req.SessionId), req.Content)
	if err != nil {
		writeChatError(w, err)
		return
	}
	payload := messageMap(message)
	if h.redis != nil {
		if encoded, err := json.Marshal(map[string]interface{}{
			"type": "message", "sessionId": req.SessionId, "message": payload,
		}); err == nil {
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
	response := messageMap(message)
	response["recalledAt"] = time.Now()
	writeJSON(w, http.StatusOK, "撤回成功", response)
}
