package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/realtime/internal/telemetry"
	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

const (
	defaultWriteWait  = 5 * time.Second
	defaultPongWait   = 60 * time.Second
	defaultPingPeriod = 25 * time.Second
)

type Claims struct {
	ID        int64  `json:"id"`
	StudentID string `json:"studentId"`
	Role      string `json:"role"`
	jwt.RegisteredClaims
}

type client struct {
	conn *websocket.Conn
	send chan []byte
}

type hub struct {
	mu      sync.RWMutex
	clients map[int64]map[*client]struct{}
}

func newHub() *hub {
	return &hub{clients: make(map[int64]map[*client]struct{})}
}

func (h *hub) register(sessionID int64, c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[sessionID] == nil {
		h.clients[sessionID] = make(map[*client]struct{})
	}
	h.clients[sessionID][c] = struct{}{}
}

func (h *hub) unregister(sessionID int64, c *client) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	set, ok := h.clients[sessionID]
	if !ok {
		return false
	}
	if _, exists := set[c]; !exists {
		return false
	}
	delete(set, c)
	if len(set) == 0 {
		delete(h.clients, sessionID)
	}
	return true
}

func (h *hub) broadcast(sessionID int64, payload []byte) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	delivered := 0
	for c := range h.clients[sessionID] {
		select {
		case c.send <- payload:
			delivered++
		default:
		}
	}
	return delivered
}

type Gateway struct {
	secret         string
	hub            *hub
	isRevoked      func(ctx context.Context, jti string) bool
	canJoin        func(ctx context.Context, sessionID, userID int64) (bool, error)
	allowedOrigins []string
	pingPeriod     time.Duration
	pongWait       time.Duration
	writeWait      time.Duration

	activeConnections int64
	broadcastTotal    int64
	authRejectedTotal int64
}

func (g *Gateway) checkOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	parsed, err := url.Parse(origin)
	if err != nil {
		return false
	}
	if len(g.allowedOrigins) > 0 {
		for _, allowed := range g.allowedOrigins {
			if strings.EqualFold(strings.TrimRight(allowed, "/"), strings.TrimRight(origin, "/")) {
				return true
			}
		}
		return false
	}
	return strings.EqualFold(parsed.Host, r.Host)
}

func (g *Gateway) broadcast(sessionID int64, payload []byte) {
	delivered := g.hub.broadcast(sessionID, payload)
	if delivered > 0 {
		atomic.AddInt64(&g.broadcastTotal, int64(delivered))
	}
}

func (g *Gateway) handler() http.Handler {
	pingPeriod := g.pingPeriod
	if pingPeriod <= 0 {
		pingPeriod = defaultPingPeriod
	}
	pongWait := g.pongWait
	if pongWait <= 0 {
		pongWait = defaultPongWait
	}
	writeWait := g.writeWait
	if writeWait <= 0 {
		writeWait = defaultWriteWait
	}

	upgrader := websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin:     g.checkOrigin,
	}
	tracer := otel.Tracer("unimart-realtime")

	mux := http.NewServeMux()
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(
			w,
			"# HELP unimart_realtime_up Realtime gateway is serving.\n"+
				"# TYPE unimart_realtime_up gauge\n"+
				"unimart_realtime_up 1\n"+
				"# HELP unimart_realtime_active_connections Active WebSocket connections.\n"+
				"# TYPE unimart_realtime_active_connections gauge\n"+
				"unimart_realtime_active_connections %d\n"+
				"# HELP unimart_realtime_messages_broadcast_total Total messages delivered to WebSocket clients.\n"+
				"# TYPE unimart_realtime_messages_broadcast_total counter\n"+
				"unimart_realtime_messages_broadcast_total %d\n"+
				"# HELP unimart_realtime_auth_rejected_total WebSocket handshakes rejected due to auth.\n"+
				"# TYPE unimart_realtime_auth_rejected_total counter\n"+
				"unimart_realtime_auth_rejected_total %d\n",
			atomic.LoadInt64(&g.activeConnections),
			atomic.LoadInt64(&g.broadcastTotal),
			atomic.LoadInt64(&g.authRejectedTotal),
		)
	})
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"unimart-realtime"}`))
	})
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		ctx, span := tracer.Start(telemetry.ExtractHTTP(r), "ws.connect", trace.WithSpanKind(trace.SpanKindServer))
		defer span.End()

		token := r.URL.Query().Get("token")
		sessionID, err := strconv.ParseInt(r.URL.Query().Get("sessionId"), 10, 64)
		if token == "" || err != nil || sessionID <= 0 {
			http.Error(w, "token and sessionId are required", http.StatusBadRequest)
			return
		}
		claims, err := verifyToken(token, g.secret)
		if err != nil {
			atomic.AddInt64(&g.authRejectedTotal, 1)
			slog.WarnContext(ctx, "ws_auth_invalid", "session_id", sessionID)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		span.SetAttributes(
			attribute.Int64("user.id", claims.ID),
			attribute.Int64("chat.session_id", sessionID),
		)
		if g.isRevoked != nil && g.isRevoked(ctx, claims.RegisteredClaims.ID) {
			atomic.AddInt64(&g.authRejectedTotal, 1)
			slog.WarnContext(ctx, "ws_auth_revoked", "session_id", sessionID, "user_id", claims.ID)
			http.Error(w, "token revoked", http.StatusUnauthorized)
			return
		}
		if g.canJoin != nil {
			allowed, joinErr := g.canJoin(ctx, sessionID, claims.ID)
			if joinErr != nil || !allowed {
				atomic.AddInt64(&g.authRejectedTotal, 1)
				slog.WarnContext(ctx, "ws_auth_forbidden", "session_id", sessionID, "user_id", claims.ID, "error", joinErr)
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
		}

		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			slog.WarnContext(ctx, "ws_upgrade_failed", "session_id", sessionID, "user_id", claims.ID, "error", err)
			return
		}
		c := &client{conn: conn, send: make(chan []byte, 32)}
		g.hub.register(sessionID, c)
		atomic.AddInt64(&g.activeConnections, 1)
		slog.InfoContext(ctx, "ws_connected", "session_id", sessionID, "user_id", claims.ID)

		done := make(chan struct{})
		defer func() {
			close(done)
			if g.hub.unregister(sessionID, c) {
				close(c.send)
			}
			atomic.AddInt64(&g.activeConnections, -1)
			_ = conn.Close()
			slog.InfoContext(ctx, "ws_disconnected", "session_id", sessionID, "user_id", claims.ID)
		}()

		go func() {
			ticker := time.NewTicker(pingPeriod)
			defer ticker.Stop()
			for {
				select {
				case payload, ok := <-c.send:
					_ = conn.SetWriteDeadline(time.Now().Add(writeWait))
					if !ok {
						_ = conn.WriteMessage(websocket.CloseMessage, []byte{})
						return
					}
					if err := conn.WriteMessage(websocket.TextMessage, payload); err != nil {
						return
					}
				case <-ticker.C:
					_ = conn.SetWriteDeadline(time.Now().Add(writeWait))
					if err := conn.WriteMessage(websocket.PingMessage, nil); err != nil {
						return
					}
				case <-done:
					return
				}
			}
		}()

		conn.SetReadLimit(4096)
		_ = conn.SetReadDeadline(time.Now().Add(pongWait))
		conn.SetPongHandler(func(string) error {
			return conn.SetReadDeadline(time.Now().Add(pongWait))
		})
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				break
			}
		}
	})

	return mux
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func parseOrigins(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	for _, part := range parts {
		if trimmed := strings.TrimSpace(part); trimmed != "" {
			origins = append(origins, trimmed)
		}
	}
	return origins
}

func verifyToken(tokenString, secret string) (*Claims, error) {
	claims := &Claims{}
	token, err := jwt.ParseWithClaims(tokenString, claims, func(token *jwt.Token) (interface{}, error) {
		if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, errors.New("unexpected signing method")
		}
		return []byte(secret), nil
	})
	if err != nil || !token.Valid {
		return nil, errors.New("invalid token")
	}
	return claims, nil
}

func main() {
	port := env("PORT", "8081")
	secret := os.Getenv("JWT_SECRET")
	if secret == "" {
		slog.Error("JWT_SECRET must be configured")
		os.Exit(1)
	}
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		slog.Error("DATABASE_URL must be configured")
		os.Exit(1)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	shutdownTelemetry, telErr := telemetry.Init(ctx, "unimart-realtime")
	if telErr == nil {
		defer func() {
			flushCtx, flushCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer flushCancel()
			_ = shutdownTelemetry(flushCtx)
		}()
	}

	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		slog.Error("database pool failed", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	redisOptions, err := redis.ParseURL(env("REDIS_URL", "redis://redis:6379"))
	if err != nil {
		slog.Error("redis url invalid", "error", err)
		os.Exit(1)
	}
	redisClient := redis.NewClient(redisOptions)
	defer redisClient.Close()

	gateway := &Gateway{
		secret:         secret,
		hub:            newHub(),
		allowedOrigins: parseOrigins(os.Getenv("ALLOWED_ORIGINS")),
		pingPeriod:     defaultPingPeriod,
		pongWait:       defaultPongWait,
		writeWait:      defaultWriteWait,
		isRevoked: func(reqCtx context.Context, jti string) bool {
			if jti == "" {
				return false
			}
			_, getErr := redisClient.Get(reqCtx, "auth:denylist:"+jti).Result()
			if getErr == nil {
				return true
			}
			if !errors.Is(getErr, redis.Nil) {
				slog.WarnContext(reqCtx, "redis_denylist_unavailable_fail_open", "error", getErr)
			}
			return false
		},
		canJoin: func(reqCtx context.Context, sessionID, userID int64) (bool, error) {
			var allowed bool
			queryErr := pool.QueryRow(reqCtx, `
				SELECT EXISTS(SELECT 1 FROM chat_session WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2))`,
				sessionID, userID,
			).Scan(&allowed)
			return allowed, queryErr
		},
	}

	pubsub := redisClient.PSubscribe(ctx, "unimart:chat:session:*")
	defer pubsub.Close()
	go func() {
		for message := range pubsub.Channel() {
			sessionID, parseErr := strconv.ParseInt(strings.TrimPrefix(message.Channel, "unimart:chat:session:"), 10, 64)
			if parseErr == nil {
				gateway.broadcast(sessionID, []byte(message.Payload))
			}
		}
	}()

	server := &http.Server{Addr: ":" + port, Handler: gateway.handler(), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		slog.Info("UniMart realtime gateway listening", "port", port)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("server stopped unexpectedly", "error", err)
			os.Exit(1)
		}
	}()
	<-ctx.Done()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	_ = server.Shutdown(shutdownCtx)
}
