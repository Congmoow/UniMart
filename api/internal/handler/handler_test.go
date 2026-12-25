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
	"github.com/go-chi/chi/v5"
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
	orders      []store.Order
	shipErr     error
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
	h := NewProductHandler(s, nil)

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

func (m *mockStore) CountUserProducts(ctx context.Context, userID int64) (int64, int64, error) {
	return 3, 1, nil
}

func (m *mockStore) ListUserProducts(ctx context.Context, userID int64, status string, page store.PageOptions) ([]store.Product, error) {
	return m.products, nil
}

func (m *mockStore) IsFavorited(ctx context.Context, userID, productID int64) (bool, error) {
	return true, nil
}

func TestUserProfileIncludesCounts(t *testing.T) {
	s := &mockStore{
		user:    store.User{ID: 7, StudentID: "20240001", Phone: "13800138000", Role: "USER", Enabled: true},
		profile: store.Profile{ID: 7, UserID: 7, Name: "Ada", StudentID: "20240001", Credit: 720},
	}
	h := NewUserHandler(s)
	request := httptest.NewRequest(http.MethodGet, "/api/users/7", nil)
	routeCtx := chi.NewRouteContext()
	routeCtx.URLParams.Add("userId", "7")
	request = request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeCtx))
	response := httptest.NewRecorder()
	h.GetProfile(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	envelope := decodeEnvelope(t, response)
	data, ok := envelope.Data.(map[string]interface{})
	if !ok {
		t.Fatalf("unexpected profile data: %T", envelope.Data)
	}
	if data["studentId"] != "20240001" || data["name"] != "Ada" {
		t.Fatalf("unexpected profile fields: %+v", data)
	}
}

func TestFavoriteCheckReturnsBoolean(t *testing.T) {
	s := &mockStore{}
	h := NewFavoriteHandler(s)
	request := httptest.NewRequest(http.MethodGet, "/api/favorites/check/12", nil)
	routeCtx := chi.NewRouteContext()
	routeCtx.URLParams.Add("productId", "12")
	request = request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeCtx))
	request = request.WithContext(context.WithValue(request.Context(), ClaimsKey, &auth.Claims{ID: 7, StudentID: "20240001"}))
	response := httptest.NewRecorder()
	h.Check(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	envelope := decodeEnvelope(t, response)
	data, ok := envelope.Data.(map[string]interface{})
	if !ok || data["isFavorited"] != true {
		t.Fatalf("expected isFavorited=true, got %+v", envelope.Data)
	}
}

func (m *mockStore) ListOrdersByBuyer(ctx context.Context, buyerID int64, status string, page store.PageOptions) ([]store.Order, error) {
	return m.orders, nil
}

func (m *mockStore) ListOrdersBySeller(ctx context.Context, sellerID int64, status string, page store.PageOptions) ([]store.Order, error) {
	return m.orders, nil
}

func (m *mockStore) ShipOrder(ctx context.Context, userID, orderID int64) (store.Order, error) {
	if m.shipErr != nil {
		return store.Order{}, m.shipErr
	}
	return store.Order{ID: orderID, Status: "SHIPPED"}, nil
}

func TestOrderListEnvelope(t *testing.T) {
	s := &mockStore{orders: []store.Order{{ID: 9, OrderNo: "ORD9", ProductID: 2, BuyerID: 7, SellerID: 8, PriceSnapshot: 320, Status: "PENDING"}}}
	h := NewOrderHandler(s)
	request := httptest.NewRequest(http.MethodGet, "/api/orders/me", nil)
	request = request.WithContext(context.WithValue(request.Context(), ClaimsKey, &auth.Claims{ID: 7, StudentID: "20240001"}))
	response := httptest.NewRecorder()
	h.ListMine(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	envelope := decodeEnvelope(t, response)
	items, ok := envelope.Data.([]interface{})
	if !ok || len(items) != 1 {
		t.Fatalf("expected one order, got %+v", envelope.Data)
	}
	first, _ := items[0].(map[string]interface{})
	if first["orderNo"] != "ORD9" || first["status"] != "PENDING" {
		t.Fatalf("unexpected order payload: %+v", first)
	}
}

func TestOrderShipMapsDomainError(t *testing.T) {
	s := &mockStore{shipErr: &store.DomainError{Status: 403, Message: "无权操作此订单"}}
	h := NewOrderHandler(s)
	request := httptest.NewRequest(http.MethodPost, "/api/orders/9/ship", nil)
	routeCtx := chi.NewRouteContext()
	routeCtx.URLParams.Add("id", "9")
	request = request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeCtx))
	request = request.WithContext(context.WithValue(request.Context(), ClaimsKey, &auth.Claims{ID: 7, StudentID: "20240001"}))
	response := httptest.NewRecorder()
	h.Ship(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", response.Code)
	}
}

func (m *mockStore) GetProduct(ctx context.Context, id int64) (store.Product, error) {
	if len(m.products) > 0 {
		return m.products[0], nil
	}
	return store.Product{}, store.ErrNotFound
}

func (m *mockStore) StartChatSession(ctx context.Context, userID, productID int64) (store.ChatSession, error) {
	return store.ChatSession{}, store.ErrNotFound
}

func (m *mockStore) ListProductsByIDs(ctx context.Context, ids []int64) ([]store.Product, error) {
	return m.products, nil
}
