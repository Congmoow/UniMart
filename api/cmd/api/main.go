package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/api/internal/auth"
	"github.com/Congmoow/UniMart/api/internal/config"
	"github.com/Congmoow/UniMart/api/internal/handler"
	"github.com/Congmoow/UniMart/api/internal/objectstore"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/Congmoow/UniMart/api/internal/telemetry"
	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var requestCount int64
var inFlight int64

func metricsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt64(&inFlight, 1)
		atomic.AddInt64(&requestCount, 1)
		defer atomic.AddInt64(&inFlight, -1)
		next.ServeHTTP(w, r)
	})
}

func clientIP(r *http.Request) string {
	forwarded := r.Header.Get("X-Forwarded-For")
	if forwarded != "" {
		return strings.TrimSpace(strings.Split(forwarded, ",")[0])
	}
	return r.RemoteAddr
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

func rateLimitMiddleware(redisClient *redis.Client, max int, window time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if redisClient != nil && max > 0 {
				key := "ratelimit:auth:" + r.URL.Path + ":" + clientIP(r)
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
	orderHandler := handler.NewOrderHandler(storeLayer, redisClient)
	chatHandler := handler.NewChatHandler(storeLayer, redisClient)
	adminHandler := handler.NewAdminHandler(storeLayer, searchClient)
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

	r := chi.NewRouter()
	r.Use(chimiddleware.Recoverer)
	r.Use(telemetry.HTTPMiddleware("unimart-api"))
	r.Use(metricsMiddleware)

	r.Get("/metrics", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = w.Write([]byte(fmt.Sprintf(
			"# HELP unimart_http_requests_total Total HTTP requests handled by Go API.\n# TYPE unimart_http_requests_total counter\nunimart_http_requests_total %d\n# HELP unimart_http_requests_in_flight Current in-flight requests.\n# TYPE unimart_http_requests_in_flight gauge\nunimart_http_requests_in_flight %d\n",
			atomic.LoadInt64(&requestCount), atomic.LoadInt64(&inFlight),
		)))
	})

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","message":"UniMart Go API is running"}` + "\n"))
	})

	authLimiter := rateLimitMiddleware(redisClient, cfg.AuthRateMax, cfg.AuthRateWindow)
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
		r.Get("/{id}", orderHandler.GetDetail)
		r.Post("/{id}/ship", orderHandler.Ship)
		r.Post("/{id}/complete", orderHandler.Complete)
		r.Post("/{id}/cancel", orderHandler.Cancel)
	})

	r.Route("/api/chat", func(r chi.Router) {
		r.Use(requireAuthMiddleware(manager))
		r.Post("/start", chatHandler.Start)
		r.Get("/sessions", chatHandler.Sessions)
		r.Get("/sessions/{sessionId}/messages", chatHandler.Messages)
		r.Post("/messages", chatHandler.Send)
		r.Post("/sessions/{sessionId}/read", chatHandler.MarkRead)
		r.Post("/messages/{messageId}/recall", chatHandler.Recall)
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
		r.Handle("/uploads/*", http.StripPrefix("/uploads/", http.FileServer(http.Dir(cfg.UploadDir))))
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
