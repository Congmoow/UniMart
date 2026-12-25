package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
)

const (
	DenylistPrefix          = "auth:denylist:"
	UserDisabledPrefix      = "auth:user_disabled:"
	UserRevokedBeforePrefix = "auth:user_revoked_before:"
	AuthRevokeChannel       = "unimart:auth:revoke"
	WSTicketPrefix          = "ws:ticket:"
)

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

	mu                 sync.RWMutex
	localDenylist      map[string]time.Time
	localDisabledUsers map[int64]time.Time
	localRevokedBefore map[int64]int64
}

func NewManager(secret string, accessExpiry time.Duration, redisClient *redis.Client) *Manager {
	return &Manager{
		secret:             secret,
		accessExpiry:       accessExpiry,
		redis:              redisClient,
		localDenylist:      make(map[string]time.Time),
		localDisabledUsers: make(map[int64]time.Time),
		localRevokedBefore: make(map[int64]int64),
	}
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

func (m *Manager) revocationTTL() time.Duration {
	if m.accessExpiry > 0 {
		return m.accessExpiry + time.Minute
	}
	return 16 * time.Minute
}

func (m *Manager) publishUserRevocation(ctx context.Context, userID int64) {
	if m.redis == nil || userID <= 0 {
		return
	}
	if payload, err := json.Marshal(map[string]int64{"userId": userID}); err == nil {
		_ = m.redis.Publish(ctx, AuthRevokeChannel, payload).Err()
	}
}

func (m *Manager) RevokeAccessToken(ctx context.Context, claims *Claims) {
	if claims == nil || claims.RegisteredClaims.ID == "" || claims.ExpiresAt == nil {
		return
	}
	ttl := time.Until(claims.ExpiresAt.Time)
	if ttl <= 0 {
		return
	}
	if m.redis != nil {
		_ = m.redis.Set(ctx, DenylistPrefix+claims.RegisteredClaims.ID, "1", ttl).Err()
		return
	}
	m.mu.Lock()
	m.localDenylist[claims.RegisteredClaims.ID] = claims.ExpiresAt.Time
	m.mu.Unlock()
}

func (m *Manager) DisableUser(ctx context.Context, userID int64) {
	if userID <= 0 {
		return
	}
	ttl := m.revocationTTL()
	if m.redis != nil {
		_ = m.redis.Set(ctx, fmt.Sprintf("%s%d", UserDisabledPrefix, userID), "1", ttl).Err()
		m.publishUserRevocation(ctx, userID)
		return
	}
	m.mu.Lock()
	m.localDisabledUsers[userID] = time.Now().Add(ttl)
	m.mu.Unlock()
}

func (m *Manager) EnableUser(ctx context.Context, userID int64) {
	if userID <= 0 {
		return
	}
	if m.redis != nil {
		_ = m.redis.Del(ctx, fmt.Sprintf("%s%d", UserDisabledPrefix, userID)).Err()
		return
	}
	m.mu.Lock()
	delete(m.localDisabledUsers, userID)
	m.mu.Unlock()
}

func (m *Manager) RevokeUserTokensBefore(ctx context.Context, userID int64, at time.Time) {
	if userID <= 0 {
		return
	}
	cutoff := at.Unix()
	ttl := m.revocationTTL()
	if m.redis != nil {
		_ = m.redis.Set(ctx, fmt.Sprintf("%s%d", UserRevokedBeforePrefix, userID), strconv.FormatInt(cutoff, 10), ttl).Err()
		m.publishUserRevocation(ctx, userID)
		return
	}
	m.mu.Lock()
	m.localRevokedBefore[userID] = cutoff
	m.mu.Unlock()
}

func (m *Manager) IsUserDisabled(ctx context.Context, userID int64) bool {
	if userID <= 0 {
		return false
	}
	if m.redis != nil {
		_, err := m.redis.Get(ctx, fmt.Sprintf("%s%d", UserDisabledPrefix, userID)).Result()
		return err == nil
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	exp, ok := m.localDisabledUsers[userID]
	return ok && time.Now().Before(exp)
}

func (m *Manager) IsRevoked(ctx context.Context, claims *Claims) bool {
	if claims == nil {
		return false
	}
	if m.redis != nil {
		if claims.RegisteredClaims.ID != "" {
			if _, err := m.redis.Get(ctx, DenylistPrefix+claims.RegisteredClaims.ID).Result(); err == nil {
				return true
			}
		}
		if claims.ID > 0 {
			if _, err := m.redis.Get(ctx, fmt.Sprintf("%s%d", UserDisabledPrefix, claims.ID)).Result(); err == nil {
				return true
			}
			if rawCutoff, err := m.redis.Get(ctx, fmt.Sprintf("%s%d", UserRevokedBeforePrefix, claims.ID)).Result(); err == nil {
				if cutoff, parseErr := strconv.ParseInt(rawCutoff, 10, 64); parseErr == nil {
					if claims.IssuedAt == nil || claims.IssuedAt.Unix() <= cutoff {
						return true
					}
				}
			}
		}
		return false
	}

	now := time.Now()
	m.mu.RLock()
	defer m.mu.RUnlock()
	if claims.RegisteredClaims.ID != "" {
		if exp, ok := m.localDenylist[claims.RegisteredClaims.ID]; ok && now.Before(exp) {
			return true
		}
	}
	if claims.ID > 0 {
		if exp, ok := m.localDisabledUsers[claims.ID]; ok && now.Before(exp) {
			return true
		}
		if cutoff, ok := m.localRevokedBefore[claims.ID]; ok {
			if claims.IssuedAt == nil || claims.IssuedAt.Unix() <= cutoff {
				return true
			}
		}
	}
	return false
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
