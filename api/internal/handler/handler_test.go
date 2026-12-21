package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Congmoow/UniMart/api/internal/auth"
	"github.com/Congmoow/UniMart/api/internal/config"
	"github.com/Congmoow/UniMart/api/internal/store"
	"golang.org/x/crypto/bcrypt"
)

type mockStore struct {
	store.Store
	user        store.User
	profile     store.Profile
	products    []store.Product
	total       int64
	createdHash string
	revokedAll  bool
}

func (m *mockStore) FindUserByStudentIDOrPhone(ctx context.Context, identifier string) (store.User, error) {
	return m.user, nil
}

func (m *mockStore) FindUserByID(ctx context.Context, id int64) (store.User, error) {
	return m.user, nil
}

func (m *mockStore) FindProfile(ctx context.Context, userID int64) (store.Profile, error) {
	return m.profile, nil
}

func (m *mockStore) CreateRefreshSession(ctx context.Context, userID int64, tokenHash, userAgent, ip string, expiresAt time.Time) error {
	return nil
}

func (m *mockStore) ListProducts(ctx context.Context, filter store.ProductFilter) ([]store.Product, int64, error) {
	return m.products, m.total, nil
}

func (m *mockStore) UpdatePassword(ctx context.Context, userID int64, passwordHash string, at time.Time) error {
	m.createdHash = passwordHash
	return nil
}

func (m *mockStore) RevokeAllRefreshSessions(ctx context.Context, userID int64, at time.Time) error {
	m.revokedAll = true
	return nil
}

type apiEnvelope struct {
	Success bool        `json:"success"`
	Message string      `json:"message"`
	Data    interface{} `json:"data"`
}

func decodeEnvelope(t *testing.T, response *httptest.ResponseRecorder) apiEnvelope {
	t.Helper()
	var envelope apiEnvelope
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	return envelope
}

func testConfig() config.Config {
	return config.Config{
		JWTSecret:      "test-secret",
		AccessExpiry:   15 * time.Minute,
		RefreshExpiry:  7 * 24 * time.Hour,
		CookiePath:     "/api/auth",
		CookieSameSite: "lax",
	}
}

func TestLoginReturnsEnvelopeAndRefreshCookie(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("secret123"), bcrypt.MinCost)
	s := &mockStore{
		user: store.User{
			ID: 7, StudentID: "20240001", Phone: "13800138000",
			PasswordHash: string(hash), Role: "USER", Enabled: true,
		},
		profile: store.Profile{ID: 7, UserID: 7, Name: "Ada", StudentID: "20240001", Credit: 700},
	}
	manager := auth.NewManager("test-secret", 15*time.Minute, nil)
	h := NewAuthHandler(s, manager, testConfig())

	body := bytes.NewBufferString(`{"studentId":"20240001","password":"secret123"}`)
	request := httptest.NewRequest(http.MethodPost, "/api/auth/login", body)
	response := httptest.NewRecorder()

	h.Login(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	envelope := decodeEnvelope(t, response)
	if !envelope.Success || envelope.Message != "登录成功" {
		t.Fatalf("unexpected envelope: %+v", envelope)
	}
	cookies := response.Result().Cookies()
	found := false
	for _, cookie := range cookies {
		if cookie.Name == "refreshToken" && cookie.HttpOnly && cookie.Path == "/api/auth" {
			found = true
		}
	}
	if !found {
		t.Fatal("expected an httpOnly refreshToken cookie scoped to /api/auth")
	}
}

func TestLoginRejectsWrongPassword(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("correct"), bcrypt.MinCost)
	s := &mockStore{user: store.User{ID: 7, StudentID: "20240001", PasswordHash: string(hash), Enabled: true}}
	h := NewAuthHandler(s, auth.NewManager("test-secret", 15*time.Minute, nil), testConfig())

	request := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"studentId":"20240001","password":"wrong"}`))
	response := httptest.NewRecorder()
	h.Login(response, request)

	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", response.Code)
	}
}

func TestProductListResponseShape(t *testing.T) {
	s := &mockStore{
		products: []store.Product{{
			ID: 1, SellerID: 7, Title: "Bicycle", Description: "Almost new",
			Price: 320, Status: "ON_SALE", ViewCount: 3,
			Images: []string{"products/a.jpg"},
		}},
		total: 1,
	}
	h := NewProductHandler(s)

	request := httptest.NewRequest(http.MethodGet, "/api/products?page=0&size=20", nil)
	response := httptest.NewRecorder()
	h.List(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	envelope := decodeEnvelope(t, response)
	data, ok := envelope.Data.(map[string]interface{})
	if !ok {
		t.Fatalf("unexpected data shape: %T", envelope.Data)
	}
	for _, field := range []string{"content", "totalElements", "totalPages", "size", "number"} {
		if _, ok = data[field]; !ok {
			t.Fatalf("missing field %s in product page response", field)
		}
	}
}
