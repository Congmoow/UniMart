package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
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

func TestGatewayRejectsMissingInvalidRevokedAndForbidden(t *testing.T) {
	revoked := map[string]bool{"revoked-jti": true}
	gateway := &Gateway{
		secret: "ws-secret",
		hub:    newHub(),
		isRevoked: func(_ context.Context, jti string) bool {
			return revoked[jti]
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

	resp, err = http.Get(server.URL + "/ws?token=bad&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for bad token, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	revokedToken := signTestToken(t, "ws-secret", 1, "revoked-jti")
	resp, err = http.Get(server.URL + "/ws?token=" + revokedToken + "&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for revoked token, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	outsiderToken := signTestToken(t, "ws-secret", 99, "ok-jti")
	resp, err = http.Get(server.URL + "/ws?token=" + outsiderToken + "&sessionId=10")
	if err != nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider, got %v err=%v", resp, err)
	}
	_ = resp.Body.Close()
}

func TestGatewayBroadcastsToTwoClientsAndSupportsReconnect(t *testing.T) {
	gateway := &Gateway{
		secret: "ws-secret",
		hub:    newHub(),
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
	buyerToken := signTestToken(t, "ws-secret", 1, "jti-buyer")
	sellerToken := signTestToken(t, "ws-secret", 2, "jti-seller")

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

	buyerConn, _, err := websocket.DefaultDialer.Dial(wsBase+"?token="+buyerToken+"&sessionId=42", nil)
	if err != nil {
		t.Fatalf("buyer dial: %v", err)
	}
	sellerConn, _, err := websocket.DefaultDialer.Dial(wsBase+"?token="+sellerToken+"&sessionId=42", nil)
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

	// Disconnect buyer and reconnect.
	_ = buyerConn.Close()
	waitForConnections(1)

	reconnected, _, err := websocket.DefaultDialer.Dial(wsBase+"?token="+buyerToken+"&sessionId=42", nil)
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

	metricsResp, err := http.Get(server.URL + "/metrics")
	if err != nil || metricsResp.StatusCode != http.StatusOK {
		t.Fatalf("metrics failed: %v err=%v", metricsResp, err)
	}
	_ = metricsResp.Body.Close()
}

func TestGatewayRejectsDisallowedOrigin(t *testing.T) {
	gateway := &Gateway{
		secret:         "ws-secret",
		hub:            newHub(),
		allowedOrigins: []string{"https://unimart.local"},
	}
	server := httptest.NewServer(gateway.handler())
	defer server.Close()

	token := signTestToken(t, "ws-secret", 1, "jti-1")
	headers := http.Header{"Origin": []string{"https://evil.example"}}
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws?token=" + token + "&sessionId=1"
	_, resp, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin, got resp=%v err=%v", resp, err)
	}
	_ = resp.Body.Close()
}
