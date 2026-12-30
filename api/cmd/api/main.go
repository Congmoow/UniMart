package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/api/internal/config"
	"github.com/Congmoow/UniMart/api/internal/handler"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/Congmoow/UniMart/pkg/auth"
	"github.com/Congmoow/UniMart/pkg/metrics"
	"github.com/Congmoow/UniMart/pkg/objectstore"
	"github.com/Congmoow/UniMart/pkg/telemetry"
	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func parseTrustedProxies(entries []string) []netip.Prefix {
	prefixes := make([]netip.Prefix, 0, len(entries))
	for _, entry := range entries {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if prefix, err := netip.ParsePrefix(entry); err == nil {
			prefixes = append(prefixes, prefix)
			continue
		}
		if addr, err := netip.ParseAddr(entry); err == nil {
			prefixes = append(prefixes, netip.PrefixFrom(addr.Unmap(), addr.Unmap().BitLen()))
		}
	}
	return prefixes
}

func isTrustedProxy(addr netip.Addr, trusted []netip.Prefix) bool {
	if !addr.IsValid() {
		return false
	}
	addr = addr.Unmap()
	for _, prefix := range trusted {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func parseRemoteAddr(remoteAddr string) (netip.Addr, string) {
	host := strings.TrimSpace(remoteAddr)
	if parsedHost, _, err := net.SplitHostPort(host); err == nil {
		host = parsedHost
	}
	host = strings.Trim(host, "[]")
	if addr, err := netip.ParseAddr(host); err == nil {
		return addr.Unmap(), addr.Unmap().String()
	}
	return netip.Addr{}, remoteAddr
}

func clientIP(r *http.Request, trusted []netip.Prefix) string {
	peerAddr, fallback := parseRemoteAddr(r.RemoteAddr)
	if !isTrustedProxy(peerAddr, trusted) {
		return fallback
	}
	if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
		if addr, err := netip.ParseAddr(realIP); err == nil {
			return addr.Unmap().String()
		}
	}
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		parts := strings.Split(forwarded, ",")
		// Walk right-to-left so client-injected leftmost headers cannot spoof the rate limit key.
		for i := len(parts) - 1; i >= 0; i-- {
			candidate := strings.TrimSpace(parts[i])
			addr, err := netip.ParseAddr(candidate)
			if err != nil {
				continue
			}
			addr = addr.Unmap()
			if !isTrustedProxy(addr, trusted) {
				return addr.String()
			}
		}
	}
	return fallback
}

func securityHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

func uploadSandboxHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		next.ServeHTTP(w, r)
	})
}

func writeError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success":    false,
		"message":    message,
		"statusCode": status,
	})
}

func rateLimitMiddleware(redisClient *redis.Client, max int, window time.Duration, trusted []netip.Prefix) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if redisClient != nil && max > 0 {
				key := "ratelimit:auth:" + r.URL.Path + ":" + clientIP(r, trusted)
				ctx := r.Context()
				count, err := redisClient.Incr(ctx, key).Result()
				if err == nil {
					if count == 1 {
						_ = redisClient.Expire(ctx, key, window).Err()
					}
					remaining := max - int(count)
					if remaining < 0 {
						remaining = 0
					}
					w.Header().Set("RateLimit-Limit", strconv.Itoa(max))
					w.Header().Set("RateLimit-Remaining", strconv.Itoa(remaining))
					if count > int64(max) {
						retryAfter := int(window.Seconds())
						if ttl, ttlErr := redisClient.TTL(ctx, key).Result(); ttlErr == nil && ttl > 0 {
							retryAfter = int(ttl.Seconds())
						}
						if retryAfter < 1 {
							retryAfter = 1
						}
						w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
						writeError(w, http.StatusTooManyRequests, "请求过于频繁，请稍后再试")
						return
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func requireAuthMiddleware(manager *auth.Manager) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			token, err := auth.BearerToken(r.Header.Get("Authorization"))
			if err != nil {
				writeError(w, http.StatusUnauthorized, "认证令牌格式错误")
				return
			}
			claims, err := manager.VerifyAccessToken(token)
			if err != nil || manager.IsRevoked(r.Context(), claims) {
				writeError(w, http.StatusUnauthorized, "认证令牌无效或已过期")
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), handler.ClaimsKey, claims)))
		})
	}
}

func optionalAuthMiddleware(manager *auth.Manager) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if token, err := auth.BearerToken(r.Header.Get("Authorization")); err == nil {
				if claims, err := manager.VerifyAccessToken(token); err == nil && !manager.IsRevoked(r.Context(), claims) {
					r = r.WithContext(context.WithValue(r.Context(), handler.ClaimsKey, claims))
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func requireAdminMiddleware() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims := handler.ClaimsFromContext(r.Context())
			if claims == nil {
				writeError(w, http.StatusUnauthorized, "未提供认证令牌")
				return
			}
			if claims.Role != "ADMIN" {
				writeError(w, http.StatusForbidden, "需要管理员权限")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func newRouter(cfg config.Config, pool *pgxpool.Pool, redisClient *redis.Client) http.Handler {
	manager := auth.NewManager(cfg.JWTSecret, cfg.AccessExpiry, redisClient)
	storeLayer := store.NewPgxStore(pool)
	searchClient := search.NewClient(cfg.MeiliURL, cfg.MeiliKey, cfg.MeiliIndex)
	authHandler := handler.NewAuthHandler(storeLayer, manager, cfg)
	productHandler := handler.NewProductHandler(storeLayer, searchClient)
	categoryHandler := handler.NewCategoryHandler(storeLayer)
	userHandler := handler.NewUserHandler(storeLayer)
	favoriteHandler := handler.NewFavoriteHandler(storeLayer)
	orderHandler := handler.NewOrderHandler(storeLayer, redisClient).WithSearchClient(searchClient)
	orderInteractionHandler := handler.NewOrderInteractionHandler(storeLayer)
	chatHandler := handler.NewChatHandler(storeLayer, redisClient)
	adminHandler := handler.NewAdminHandler(storeLayer, searchClient).WithSessionRevoker(manager)
	objects, err := objectstore.NewWithOptions(objectstore.Options{
		Endpoint:       cfg.MinioEndpoint,
		PublicEndpoint: cfg.MinioPublicEndpoint,
		PublicPrefix:   cfg.MinioPublicPrefix,
		AccessKey:      cfg.MinioAccessKey,
		SecretKey:      cfg.MinioSecretKey,
		Bucket:         cfg.MinioBucket,
		UseSSL:         cfg.MinioUseSSL,
		PublicUseSSL:   cfg.MinioPublicUseSSL,
	})
	if err != nil {
		slog.Warn("object storage unavailable, using local uploads", "error", err)
	}
	uploadHandler := handler.NewUploadHandler(cfg.UploadDir, redisClient, objects)

	reg := metrics.NewRegistry()
	if pool != nil {
		metrics.RegisterPoolMetrics(reg, "postgres", func() metrics.PoolStats {
			st := pool.Stat()
			return metrics.PoolStats{
				AcquiredConns:     st.AcquiredConns(),
				IdleConns:         st.IdleConns(),
				TotalConns:        st.TotalConns(),
				MaxConns:          st.MaxConns(),
				EmptyAcquireCount: st.EmptyAcquireCount(),
			}
		})
	}

	r := chi.NewRouter()
	r.Use(chimiddleware.Recoverer)
	r.Use(securityHeadersMiddleware)
	r.Use(telemetry.HTTPMiddleware("unimart-api"))
	r.Use(metrics.HTTPMiddleware(reg, func(req *http.Request) string {
		if rctx := chi.RouteContext(req.Context()); rctx != nil {
			return rctx.RoutePattern()
		}
		return ""
	}))

	r.Handle("/metrics", metrics.Handler(reg))

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","message":"UniMart Go API is running"}` + "\n"))
	})

	trustedProxies := parseTrustedProxies(cfg.TrustedProxies)
	authLimiter := rateLimitMiddleware(redisClient, cfg.AuthRateMax, cfg.AuthRateWindow, trustedProxies)
	r.Route("/api/auth", func(r chi.Router) {
		r.With(authLimiter).Post("/register", authHandler.Register)
		r.With(authLimiter).Post("/login", authHandler.Login)
		r.With(authLimiter).Post("/refresh", authHandler.Refresh)
		r.With(optionalAuthMiddleware(manager)).Post("/logout", authHandler.Logout)
		r.With(requireAuthMiddleware(manager)).Get("/me", authHandler.Me)
		r.With(authLimiter, requireAuthMiddleware(manager)).Post("/reset-password", authHandler.ResetPassword)
	})

	r.Route("/api/products", func(r chi.Router) {
		r.Get("/", productHandler.List)
		r.Get("/latest", productHandler.Latest)
		r.Get("/suggestions", productHandler.Suggestions)
		r.With(requireAuthMiddleware(manager)).Get("/my", userHandler.GetMyProducts)
		r.Get("/{id}", productHandler.Get)
		r.Post("/{id}/view", productHandler.IncreaseView)
		r.With(requireAuthMiddleware(manager)).Post("/", productHandler.Create)
		r.With(requireAuthMiddleware(manager)).Put("/{id}", productHandler.Update)
		r.With(requireAuthMiddleware(manager)).Delete("/{id}", productHandler.Delete)
		r.With(requireAuthMiddleware(manager)).Patch("/{id}/status", productHandler.UpdateStatus)
	})

	r.Route("/api/categories", func(r chi.Router) {
		r.Get("/", categoryHandler.List)
	})

	r.Route("/api/users", func(r chi.Router) {
		r.With(requireAuthMiddleware(manager)).Get("/me/products", userHandler.GetMyProducts)
		r.With(requireAuthMiddleware(manager)).Put("/me", userHandler.UpdateProfile)
		r.Get("/{userId}", userHandler.GetProfile)
		r.Get("/{userId}/products", userHandler.GetUserProducts)
	})

	r.Route("/api/orders", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Post("/", orderHandler.Create)
		r.Get("/me", orderHandler.ListMine)
		r.Get("/my/purchases", orderHandler.ListMine)
		r.Get("/my/sales", orderHandler.ListSales)
		r.Post("/{id}/chat", orderInteractionHandler.StartOrderChat)
		r.Post("/{id}/reports", orderInteractionHandler.CreateOrderReport)
		r.Get("/{id}", orderHandler.GetDetail)
		r.Post("/{id}/ship", orderHandler.Ship)
		r.Post("/{id}/complete", orderHandler.Complete)
		r.Post("/{id}/cancel", orderHandler.Cancel)
	})

	r.Route("/api/chat", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Post("/start", chatHandler.Start)
		r.Get("/sessions", chatHandler.Sessions)
		r.Get("/sessions/{sessionId}", orderInteractionHandler.GetChatSession)
		r.Get("/sessions/{sessionId}/messages", chatHandler.Messages)
		r.Post("/messages", chatHandler.Send)
		r.Post("/sessions/{sessionId}/read", chatHandler.MarkRead)
		r.Post("/messages/{messageId}/recall", chatHandler.Recall)
		r.Post("/ws-ticket", chatHandler.IssueWSTicket)
	})

	r.Route("/api/admin", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Use(requireAdminMiddleware())
		r.Get("/statistics", adminHandler.Statistics)
		r.Get("/users", adminHandler.Users)
		r.Put("/users/{userId}/toggle-status", adminHandler.ToggleUser)
		r.Get("/products", adminHandler.Products)
		r.Delete("/products/{productId}", adminHandler.DeleteProduct)
		r.Get("/orders", adminHandler.Orders)
		r.Get("/order-reports", orderInteractionHandler.ListOrderReports)
		r.Get("/categories", adminHandler.Categories)
		r.Post("/categories", adminHandler.CreateCategory)
		r.Delete("/categories/{categoryId}", adminHandler.DeleteCategory)
	})

	r.Route("/api/upload", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Post("/avatar", uploadHandler.Avatar)
		r.Post("/product", uploadHandler.ProductImage)
		r.Post("/products", uploadHandler.ProductImages)
		r.Post("/chat", uploadHandler.ChatImage)
		r.Post("/presign", uploadHandler.Presign)
		r.Post("/complete", uploadHandler.Complete)
	})
	if objects != nil {
		r.HandleFunc("/uploads/*", uploadHandler.ServeObject)
	} else {
		r.Handle("/uploads/*", uploadSandboxHeadersMiddleware(http.StripPrefix("/uploads/", http.FileServer(http.Dir(cfg.UploadDir)))))
	}

	r.Route("/api/favorites", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Get("/", favoriteHandler.List)
		r.Get("/check/{productId}", favoriteHandler.Check)
		r.Post("/{productId}", favoriteHandler.Add)
		r.Delete("/{productId}", favoriteHandler.Remove)
	})

	return r
}

func main() {
	cfg := config.Load()
	if cfg.DatabaseURL == "" || cfg.JWTSecret == "" {
		slog.Error("DATABASE_URL and JWT_SECRET must be configured")
		os.Exit(1)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	shutdownTelemetry, err := telemetry.Init(ctx, "unimart-api")
	if err != nil {
		slog.Warn("telemetry init failed", "error", err)
	} else {
		defer func() {
			flushCtx, flushCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer flushCancel()
			_ = shutdownTelemetry(flushCtx)
		}()
	}

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("create database pool failed", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	redisOptions, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		slog.Error("parse REDIS_URL failed", "error", err)
		os.Exit(1)
	}
	redisClient := redis.NewClient(redisOptions)
	defer redisClient.Close()

	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           newRouter(cfg, pool, redisClient),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		slog.Info("UniMart Go API listening", "port", cfg.Port)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("server stopped unexpectedly", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	if err = server.Shutdown(shutdownCtx); err != nil {
		slog.Error("graceful shutdown failed", "error", err)
	}
}
