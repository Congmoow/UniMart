package auth

import (
	"testing"
	"time"
)

func TestAccessTokenRoundTrip(t *testing.T) {
	manager := NewManager("test-secret", 15*time.Minute, nil)
	token, err := manager.GenerateAccessToken(42, "20240001", "13800138000", "USER")
	if err != nil {
		t.Fatalf("generate token: %v", err)
	}

	claims, err := manager.VerifyAccessToken(token)
	if err != nil {
		t.Fatalf("verify token: %v", err)
	}
	if claims.ID != 42 || claims.StudentID != "20240001" || claims.Role != "USER" {
		t.Fatalf("unexpected claims: %+v", claims)
	}
	if claims.ID == 0 || claims.RegisteredClaims.ID == "" {
		t.Fatal("expected a non-empty jti and user id")
	}
	if claims.ExpiresAt == nil || time.Until(claims.ExpiresAt.Time) <= 0 {
		t.Fatal("expected a future expiry")
	}
}

func TestVerifyAccessTokenRejectsTamperedToken(t *testing.T) {
	manager := NewManager("test-secret", 15*time.Minute, nil)
	token, _ := manager.GenerateAccessToken(1, "20240001", "", "USER")
	parts := []byte(token)
	if len(parts) > 10 {
		parts[len(parts)-2] ^= 0x01
	}
	if _, err := manager.VerifyAccessToken(string(parts)); err == nil {
		t.Fatal("tampered token should be rejected")
	}
}

func TestRefreshTokenHashIsStable(t *testing.T) {
	first, err := GenerateRefreshToken()
	if err != nil {
		t.Fatalf("generate refresh token: %v", err)
	}
	second, err := GenerateRefreshToken()
	if err != nil {
		t.Fatalf("generate refresh token: %v", err)
	}
	if first == second {
		t.Fatal("refresh tokens must be unique")
	}
	if HashRefreshToken(first) == first || HashRefreshToken(first) != HashRefreshToken(first) {
		t.Fatal("refresh token hashing is unstable")
	}
}
