package config

import (
	"testing"
	"time"
)

func TestParseDurationMsSupportsMillisecondsAndDurationStrings(t *testing.T) {
	if got := parseDurationMs("60000", 15*time.Minute); got != time.Minute {
		t.Fatalf("expected 1m for 60000ms, got %v", got)
	}
	if got := parseDurationMs("900000", time.Second); got != 15*time.Minute {
		t.Fatalf("expected 15m for 900000ms, got %v", got)
	}
	if got := parseDurationMs("30s", 15*time.Minute); got != 30*time.Second {
		t.Fatalf("expected 30s, got %v", got)
	}
	if got := parseDurationMs("invalid", 15*time.Minute); got != 15*time.Minute {
		t.Fatalf("expected fallback 15m, got %v", got)
	}
	if got := parseDurationMs("-10", 15*time.Minute); got != 15*time.Minute {
		t.Fatalf("expected fallback 15m for negative value, got %v", got)
	}
}

func TestLoadParsesRateLimitWindowMsEnv(t *testing.T) {
	t.Setenv("AUTH_RATE_LIMIT_WINDOW_MS", "45000")
	t.Setenv("AUTH_RATE_LIMIT_MAX_REQUESTS", "12")

	cfg := Load()
	if cfg.AuthRateWindow != 45*time.Second {
		t.Fatalf("expected 45s rate limit window, got %v", cfg.AuthRateWindow)
	}
	if cfg.AuthRateMax != 12 {
		t.Fatalf("expected 12 max requests, got %d", cfg.AuthRateMax)
	}
	if len(cfg.TrustedProxies) == 0 {
		t.Fatal("expected default trusted proxies to be populated")
	}
}

func TestLoadParsesCustomTrustedProxies(t *testing.T) {
	t.Setenv("TRUSTED_PROXIES", "10.0.0.0/8, 127.0.0.1/32 ")
	cfg := Load()
	if len(cfg.TrustedProxies) != 2 || cfg.TrustedProxies[0] != "10.0.0.0/8" || cfg.TrustedProxies[1] != "127.0.0.1/32" {
		t.Fatalf("unexpected trusted proxies: %+v", cfg.TrustedProxies)
	}
}
