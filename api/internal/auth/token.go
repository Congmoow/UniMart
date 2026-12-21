package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
)

const denylistPrefix = "auth:denylist:"

type Claims struct {
	ID        int64  `json:"id"`
	StudentID string `json:"studentId"`
	Phone     string `json:"phone,omitempty"`
	Role      string `json:"role"`
	jwt.RegisteredClaims
}

type Manager struct {
	secret       string
	accessExpiry time.Duration
	redis        *redis.Client
}

func NewManager(secret string, accessExpiry time.Duration, redisClient *redis.Client) *Manager {
	return &Manager{secret: secret, accessExpiry: accessExpiry, redis: redisClient}
}

func randomHex(bytes int) (string, error) {
	buffer := make([]byte, bytes)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return hex.EncodeToString(buffer), nil
}

func (m *Manager) GenerateAccessToken(id int64, studentID, phone, role string) (string, error) {
	jti, err := randomHex(16)
	if err != nil {
		return "", err
	}

	now := time.Now()
	claims := Claims{
		ID:        id,
		StudentID: studentID,
		Phone:     phone,
		Role:      role,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(m.accessExpiry)),
		},
	}

	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(m.secret))
}

func (m *Manager) VerifyAccessToken(tokenString string) (*Claims, error) {
	claims := &Claims{}
	token, err := jwt.ParseWithClaims(tokenString, claims, func(token *jwt.Token) (interface{}, error) {
		if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, fmt.Errorf("unexpected signing method %s", token.Method.Alg())
		}
		return []byte(m.secret), nil
	})
	if err != nil || !token.Valid {
		return nil, errors.New("invalid or expired token")
	}
	return claims, nil
}

func (m *Manager) RevokeAccessToken(ctx context.Context, claims *Claims) {
	if claims == nil || claims.RegisteredClaims.ID == "" || claims.ExpiresAt == nil {
		return
	}
	ttl := time.Until(claims.ExpiresAt.Time)
	if ttl <= 0 || m.redis == nil {
		return
	}
	_ = m.redis.Set(ctx, denylistPrefix+claims.RegisteredClaims.ID, "1", ttl).Err()
}

func (m *Manager) IsRevoked(ctx context.Context, claims *Claims) bool {
	if claims == nil || claims.RegisteredClaims.ID == "" || m.redis == nil {
		return false
	}
	_, err := m.redis.Get(ctx, denylistPrefix+claims.RegisteredClaims.ID).Result()
	return err == nil
}

func GenerateRefreshToken() (string, error) {
	return randomHex(32)
}

func HashRefreshToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func BearerToken(header string) (string, error) {
	parts := strings.Fields(header)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return "", errors.New("invalid authorization header")
	}
	return parts[1], nil
}
