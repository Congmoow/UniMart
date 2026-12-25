package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port                string
	DatabaseURL         string
	JWTSecret           string
	RedisURL            string
	AccessExpiry        time.Duration
	RefreshExpiry       time.Duration
	CookieSecure        bool
	CookieSameSite      string
	CookiePath          string
	CookieDomain        string
	AuthRateMax         int
	AuthRateWindow      time.Duration
	UploadDir           string
	MeiliURL            string
	MeiliKey            string
	MeiliIndex          string
	MinioEndpoint       string
	MinioPublicEndpoint string
	MinioPublicPrefix   string
	MinioAccessKey      string
	MinioSecretKey      string
	MinioBucket         string
	MinioUseSSL         bool
	MinioPublicUseSSL   bool
	TrustedProxies      []string
}

func envOrDefault(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func parseDuration(value string, fallback time.Duration) time.Duration {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	if strings.HasSuffix(value, "d") {
		days, err := strconv.Atoi(strings.TrimSuffix(value, "d"))
		if err == nil && days > 0 {
			return time.Duration(days) * 24 * time.Hour
		}
	}
	parsed, err := time.ParseDuration(value)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func parseDurationMs(value string, fallback time.Duration) time.Duration {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	if ms, err := strconv.ParseInt(value, 10, 64); err == nil && ms > 0 {
		return time.Duration(ms) * time.Millisecond
	}
	return parseDuration(value, fallback)
}

func parseCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if trimmed := strings.TrimSpace(part); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func Load() Config {
	secure, _ := strconv.ParseBool(envOrDefault("AUTH_COOKIE_SECURE", "false"))
	rateMax, _ := strconv.Atoi(envOrDefault("AUTH_RATE_LIMIT_MAX_REQUESTS", "20"))
	rateWindow := parseDurationMs(envOrDefault("AUTH_RATE_LIMIT_WINDOW_MS", "900000"), 15*time.Minute)
	minioUseSSL := strings.EqualFold(envOrDefault("MINIO_USE_SSL", "false"), "true")
	publicUseSSL := strings.EqualFold(envOrDefault("MINIO_PUBLIC_USE_SSL", strconv.FormatBool(minioUseSSL)), "true")
	trustedProxies := parseCSV(envOrDefault("TRUSTED_PROXIES", "127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"))

	return Config{
		Port:                envOrDefault("PORT", "8080"),
		DatabaseURL:         os.Getenv("DATABASE_URL"),
		JWTSecret:           os.Getenv("JWT_SECRET"),
		RedisURL:            envOrDefault("REDIS_URL", "redis://redis:6379"),
		AccessExpiry:        parseDuration(envOrDefault("JWT_ACCESS_EXPIRATION", "15m"), 15*time.Minute),
		RefreshExpiry:       parseDuration(envOrDefault("JWT_REFRESH_EXPIRATION", "7d"), 7*24*time.Hour),
		CookieSecure:        secure,
		CookieSameSite:      envOrDefault("AUTH_COOKIE_SAME_SITE", "lax"),
		CookiePath:          envOrDefault("AUTH_COOKIE_PATH", "/api/auth"),
		CookieDomain:        strings.TrimSpace(os.Getenv("AUTH_COOKIE_DOMAIN")),
		AuthRateMax:         rateMax,
		AuthRateWindow:      rateWindow,
		UploadDir:           envOrDefault("UPLOAD_DIR", "uploads"),
		MeiliURL:            strings.TrimSpace(os.Getenv("MEILI_URL")),
		MeiliKey:            os.Getenv("MEILI_MASTER_KEY"),
		MeiliIndex:          envOrDefault("MEILI_INDEX", "products"),
		MinioEndpoint:       strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinioPublicEndpoint: strings.TrimSpace(os.Getenv("MINIO_PUBLIC_ENDPOINT")),
		MinioPublicPrefix:   strings.TrimRight(strings.TrimSpace(os.Getenv("MINIO_PUBLIC_PREFIX")), "/"),
		MinioAccessKey:      envOrDefault("MINIO_ACCESS_KEY", "minioadmin"),
		MinioSecretKey:      envOrDefault("MINIO_SECRET_KEY", "minioadmin"),
		MinioBucket:         envOrDefault("MINIO_BUCKET", "unimart-uploads"),
		MinioUseSSL:         minioUseSSL,
		MinioPublicUseSSL:   publicUseSSL,
		TrustedProxies:      trustedProxies,
	}
}
