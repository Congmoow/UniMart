package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
)

func signTestToken(t *testing.T, secret string, userID int64, jti string) string {
	t.Helper()
	claims := Claims{
		ID:        userID,
		StudentID: "20260001",
		Role:      "USER",
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

type memTicketStore struct {
	mu      sync.Mutex
	tickets map[string]wsTicketPayload
}

func newMemTicketStore(initial map[string]wsTicketPayload) *memTicketStore {
	copyMap := make(map[string]wsTicketPayload, len(initial))
	for k, v := range initial {
		copyMap[k] = v
	}
	return &memTicketStore{tickets: copyMap}
}

func (m *memTicketStore) consume(_ context.Context, ticket string) (wsTicketPayload, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	payload, ok := m.tickets[ticket]
	if !ok {
		return wsTicketPayload{}, false, nil
	}
	delete(m.tickets, ticket)
	return payload, true, nil
}

func TestGatewayTicketAuthRejectsInvalidReplayedMismatchedDisabledAndLegacyJWT(t *testing.T) {
	tickets := newMemTicketStore(map[string]wsTicketPayload{
		"mismatch-ticket": {UserID: 1, SessionID: 99},
		"disabled-ticket": {UserID: 3, SessionID: 10},
		"outsider-ticket": {UserID: 99, SessionID: 10},
	})
	gateway := &Gateway{
		secret:        "ws-secret",
		hub:           newHub(),
		consumeTicket: tickets.consume,
		isUserDisabled: func(_ context.Context, userID int64) bool {
			return userID == 3
		},
		canJoin: func(_ context.Context, sessionID, userID int64) (bool, error) {
			return sessionID == 10 && (userID == 1 || userID == 2), nil
		},
	}
	server := httptest.NewServer(gateway.handler())
	defer server.Close()

	resp, err := http.Get(server.URL + "/ws")
	if err != nil || resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing params, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	resp, err = http.Get(server.URL + "/ws?ticket=nonexistent&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unknown ticket, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	// Legacy JWT query param must be rejected by default.
	legacyToken := signTestToken(t, "ws-secret", 1, "jti-1")
	resp, err = http.Get(server.URL + "/ws?token=" + legacyToken + "&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for legacy query JWT by default, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	resp, err = http.Get(server.URL + "/ws?ticket=mismatch-ticket&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for ticket bound to another session, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	resp, err = http.Get(server.URL + "/ws?ticket=disabled-ticket&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for disabled user ticket, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	resp, err = http.Get(server.URL + "/ws?ticket=outsider-ticket&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()
}

func TestGatewayBroadcastsSupportsSingleUseTicketsReconnectAndUserDisconnect(t *testing.T) {
	tickets := newMemTicketStore(map[string]wsTicketPayload{
		"buyer-ticket-1":  {UserID: 1, SessionID: 42},
		"buyer-ticket-2":  {UserID: 1, SessionID: 42},
		"seller-ticket-1": {UserID: 2, SessionID: 42},
	})
	gateway := &Gateway{
		secret:        "ws-secret",
		hub:           newHub(),
		consumeTicket: tickets.consume,
		canJoin: func(_ context.Context, sessionID, userID int64) (bool, error) {
			return sessionID == 42 && (userID == 1 || userID == 2), nil
		},
		pingPeriod: 20 * time.Millisecond,
		pongWait:   time.Second,
		writeWait:  time.Second,
	}
	server := httptest.NewServer(gateway.handler())
	defer server.Close()

	wsBase := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws"

	waitForConnections := func(want int64) {
		t.Helper()
		deadline := time.Now().Add(time.Second)
		for time.Now().Before(deadline) {
			if atomic.LoadInt64(&gateway.activeConnections) == want {
				return
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatalf("timed out waiting for %d active connections, got %d", want, atomic.LoadInt64(&gateway.activeConnections))
	}

	buyerConn, _, err := websocket.DefaultDialer.Dial(wsBase+"?ticket=buyer-ticket-1&sessionId=42", nil)
	if err != nil {
		t.Fatalf("buyer dial: %v", err)
	}
	// Replaying an already consumed ticket must fail with 401.
	_, replayResp, replayErr := websocket.DefaultDialer.Dial(wsBase+"?ticket=buyer-ticket-1&sessionId=42", nil)
	if replayErr == nil || replayResp == nil || replayResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 when replaying ticket, got resp=%v err=%v", replayResp, replayErr)
	}
	_ = replayResp.Body.Close()

	sellerConn, _, err := websocket.DefaultDialer.Dial(wsBase+"?ticket=seller-ticket-1&sessionId=42", nil)
	if err != nil {
		t.Fatalf("seller dial: %v", err)
	}
	defer buyerConn.Close()
	defer sellerConn.Close()
	waitForConnections(2)

	message := []byte(`{"type":"message","sessionId":42,"message":{"id":1,"content":"hi"}}`)
	gateway.broadcast(42, message)

	for name, conn := range map[string]*websocket.Conn{"buyer": buyerConn, "seller": sellerConn} {
		_ = conn.SetReadDeadline(time.Now().Add(time.Second))
		_, payload, readErr := conn.ReadMessage()
		if readErr != nil || string(payload) != string(message) {
			t.Fatalf("%s failed to receive broadcast: payload=%q err=%v", name, string(payload), readErr)
		}
	}

	// Disconnect buyer and reconnect with a fresh ticket.
	_ = buyerConn.Close()
	waitForConnections(1)

	reconnected, _, err := websocket.DefaultDialer.Dial(wsBase+"?ticket=buyer-ticket-2&sessionId=42", nil)
	if err != nil {
		t.Fatalf("buyer reconnect: %v", err)
	}
	defer reconnected.Close()
	waitForConnections(2)

	second := []byte(`{"type":"message","sessionId":42,"message":{"id":2,"content":"back"}}`)
	gateway.broadcast(42, second)
	_ = reconnected.SetReadDeadline(time.Now().Add(time.Second))
	_, payload, err := reconnected.ReadMessage()
	if err != nil || string(payload) != string(second) {
		t.Fatalf("reconnected buyer missed message: payload=%q err=%v", string(payload), err)
	}

	// Revoking user 1 forcibly closes their live WebSocket while leaving seller connected.
	closed := gateway.disconnectUser(1)
	if closed != 1 {
		t.Fatalf("expected 1 connection closed for user 1, got %d", closed)
	}
	waitForConnections(1)

	metricsResp, err := http.Get(server.URL + "/metrics")
	if err != nil || metricsResp.StatusCode != http.StatusOK {
		t.Fatalf("metrics failed: %v err=%v", metricsResp, err)
	}
	_ = metricsResp.Body.Close()
}

func TestGatewayRejectsDisallowedOrigin(t *testing.T) {
	tickets := newMemTicketStore(map[string]wsTicketPayload{
		"origin-ticket": {UserID: 1, SessionID: 1},
	})
	gateway := &Gateway{
		secret:         "ws-secret",
		hub:            newHub(),
		consumeTicket:  tickets.consume,
		allowedOrigins: []string{"https://unimart.local"},
	}
	server := httptest.NewServer(gateway.handler())
	defer server.Close()

	headers := http.Header{"Origin": []string{"https://evil.example"}}
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws?ticket=origin-ticket&sessionId=1"
	_, resp, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin, got resp=%v err=%v", resp, err)
	}
	_ = resp.Body.Close()
}
