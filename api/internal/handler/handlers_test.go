package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"github.com/Congmoow/UniMart/pkg/auth"
	"github.com/Congmoow/UniMart/pkg/objectstore"
	"github.com/go-chi/chi/v5"
	"golang.org/x/crypto/bcrypt"
)

// emptyStore implements store.Store with "not found" defaults so each test only
// overrides the methods its scenario touches.
type emptyStore struct{}

func (emptyStore) CreateUser(context.Context, string, string, string, string) (store.User, error) {
	return store.User{}, nil
}

func (emptyStore) FindUserByStudentIDOrPhone(context.Context, string) (store.User, error) {
	return store.User{}, store.ErrNotFound
}

func (emptyStore) FindUserByID(context.Context, int64) (store.User, error) {
	return store.User{}, store.ErrNotFound
}

func (emptyStore) UpdatePassword(context.Context, int64, string, time.Time) error { return nil }

func (emptyStore) FindProfile(context.Context, int64) (store.Profile, error) {
	return store.Profile{}, store.ErrNotFound
}

func (emptyStore) CreateRefreshSession(context.Context, int64, string, string, string, time.Time) error {
	return nil
}

func (emptyStore) FindRefreshSession(context.Context, string) (store.RefreshSession, error) {
	return store.RefreshSession{}, store.ErrNotFound
}

func (emptyStore) RotateRefreshSession(context.Context, string, string, string, string, time.Time, time.Time) error {
	return nil
}

func (emptyStore) RevokeRefreshSession(context.Context, string, time.Time) error { return nil }

func (emptyStore) RevokeAllRefreshSessions(context.Context, int64, time.Time) error { return nil }

func (emptyStore) ListProducts(context.Context, store.ProductFilter) ([]store.Product, int64, error) {
	return nil, 0, nil
}

func (emptyStore) ListProductsByIDs(context.Context, []int64) ([]store.Product, error) {
	return nil, nil
}

func (emptyStore) GetProduct(context.Context, int64) (store.Product, error) {
	return store.Product{}, store.ErrNotFound
}

func (emptyStore) CreateProduct(context.Context, int64, contract.CreateProductRequest) (int64, error) {
	return 0, nil
}

func (emptyStore) UpdateProduct(context.Context, int64, int64, contract.UpdateProductRequest) error {
	return nil
}

func (emptyStore) DeleteProduct(context.Context, int64, int64) error { return nil }

func (emptyStore) UpdateProductStatus(context.Context, int64, int64, string) error { return nil }

func (emptyStore) IncreaseView(context.Context, int64) error { return nil }

func (emptyStore) ListCategories(context.Context) ([]store.Category, error) { return nil, nil }

func (emptyStore) UpdateUserProfile(context.Context, int64, *string, *string, *string, *string, *string, *string, *string, *string, string) error {
	return nil
}

func (emptyStore) CountUserProducts(context.Context, int64) (int64, int64, error) { return 0, 0, nil }

func (emptyStore) ListUserProducts(context.Context, int64, string, store.PageOptions) ([]store.Product, error) {
	return nil, nil
}

func (emptyStore) ListFavorites(context.Context, int64, store.PageOptions) ([]store.FavoriteItem, error) {
	return nil, nil
}

func (emptyStore) AddFavorite(context.Context, int64, int64) (store.FavoriteItem, error) {
	return store.FavoriteItem{}, nil
}

func (emptyStore) RemoveFavorite(context.Context, int64, int64) error { return nil }

func (emptyStore) IsFavorited(context.Context, int64, int64) (bool, error) { return false, nil }

func (emptyStore) CreateOrder(context.Context, int64, contract.CreateOrderRequest) (store.Order, error) {
	return store.Order{}, nil
}

func (emptyStore) GetOrder(context.Context, int64) (store.Order, error) {
	return store.Order{}, store.ErrNotFound
}

func (emptyStore) ListOrdersByBuyer(context.Context, int64, string, store.PageOptions) ([]store.Order, error) {
	return nil, nil
}

func (emptyStore) ListOrdersBySeller(context.Context, int64, string, store.PageOptions) ([]store.Order, error) {
	return nil, nil
}

func (emptyStore) ShipOrder(context.Context, int64, int64) (store.Order, error) {
	return store.Order{}, nil
}

func (emptyStore) CompleteOrder(context.Context, int64, int64) (store.Order, error) {
	return store.Order{}, nil
}

func (emptyStore) CancelOrder(context.Context, int64, int64) (store.Order, error) {
	return store.Order{}, nil
}

func (emptyStore) StartChatSession(context.Context, int64, int64) (store.ChatSession, error) {
	return store.ChatSession{}, nil
}

func (emptyStore) CheckChatSessionAccess(context.Context, int64, int64) error {
	return nil
}

func (emptyStore) ListChatSessions(context.Context, int64, store.PageOptions) ([]store.ChatSession, error) {
	return nil, nil
}

func (emptyStore) ListChatMessages(context.Context, int64, int64, store.MessageQueryOptions) ([]store.ChatMessage, error) {
	return nil, nil
}

func (emptyStore) SendChatMessage(context.Context, int64, int64, string, string) (store.ChatMessage, error) {
	return store.ChatMessage{}, nil
}

func (emptyStore) MarkChatRead(context.Context, int64, int64) error { return nil }

func (emptyStore) RecallChatMessage(context.Context, int64, int64) (store.ChatMessage, error) {
	return store.ChatMessage{}, nil
}

func (emptyStore) AdminStatistics(context.Context) (store.AdminStats, error) {
	return store.AdminStats{}, nil
}

func (emptyStore) AdminListUsers(context.Context, string, int, int) ([]store.User, int64, error) {
	return nil, 0, nil
}

func (emptyStore) AdminToggleUser(context.Context, int64) (store.User, error) {
	return store.User{}, nil
}

func (emptyStore) AdminListProducts(context.Context, string, int, int) ([]store.Product, int64, error) {
	return nil, 0, nil
}

func (emptyStore) AdminDeleteProduct(context.Context, int64) error { return nil }

func (emptyStore) AdminListOrders(context.Context, string, int, int) ([]store.Order, int64, error) {
	return nil, 0, nil
}

func (emptyStore) AdminListCategories(context.Context) ([]store.Category, error) { return nil, nil }

func (emptyStore) AdminCreateCategory(context.Context, string) (store.Category, error) {
	return store.Category{}, nil
}

func (emptyStore) AdminDeleteCategory(context.Context, int64) error { return nil }

func jsonRequest(method, target, body string) *http.Request {
	return httptest.NewRequest(method, target, strings.NewReader(body))
}

func withClaims(request *http.Request, id int64) *http.Request {
	claims := &auth.Claims{ID: id, StudentID: "20240001", Role: "USER"}
	return request.WithContext(context.WithValue(request.Context(), ClaimsKey, claims))
}

func withParams(request *http.Request, params map[string]string) *http.Request {
	routeCtx := chi.NewRouteContext()
	for key, value := range params {
		routeCtx.URLParams.Add(key, value)
	}
	return request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeCtx))
}

func errorEnvelopeOf(t *testing.T, response *httptest.ResponseRecorder) map[string]interface{} {
	t.Helper()
	var payload map[string]interface{}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode error envelope: %v", err)
	}
	return payload
}

func dataMap(t *testing.T, response *httptest.ResponseRecorder) map[string]interface{} {
	t.Helper()
	envelope := decodeEnvelope(t, response)
	data, ok := envelope.Data.(map[string]interface{})
	if !ok {
		t.Fatalf("expected object data, got %T", envelope.Data)
	}
	return data
}

type registerStore struct {
	emptyStore
	createErr error
	user      store.User
}

func (s *registerStore) CreateUser(context.Context, string, string, string, string) (store.User, error) {
	if s.createErr != nil {
		return store.User{}, s.createErr
	}
	return s.user, nil
}

func (s *registerStore) FindProfile(_ context.Context, userID int64) (store.Profile, error) {
	return store.Profile{ID: 1, UserID: userID, Name: "Ada", Credit: 700}, nil
}

func TestRegisterCreatesSessionAndCookie(t *testing.T) {
	s := &registerStore{user: store.User{ID: 5, StudentID: "20240001", Role: "USER", Enabled: true}}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	request := jsonRequest(http.MethodPost, "/api/auth/register",
		`{"studentId":"20240001","password":"secret123","name":"Ada"}`)
	response := httptest.NewRecorder()
	h.Register(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	envelope := decodeEnvelope(t, response)
	if !envelope.Success || envelope.Message != "注册成功" {
		t.Fatalf("unexpected envelope: %+v", envelope)
	}
	if token, _ := dataMap(t, response)["token"].(string); token == "" {
		t.Fatal("expected an access token in the register response")
	}
	found := false
	for _, cookie := range response.Result().Cookies() {
		if cookie.Name == "refreshToken" && cookie.Value != "" && cookie.HttpOnly {
			found = true
		}
	}
	if !found {
		t.Fatal("expected a refreshToken cookie")
	}
}

func TestRegisterValidatesPayload(t *testing.T) {
	h := NewAuthHandler(&registerStore{}, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	cases := map[string]string{
		"short password": `{"studentId":"20240001","password":"123"}`,
		"short student":  `{"studentId":"2024","password":"secret123"}`,
		"bad phone":      `{"studentId":"20240001","password":"secret123","phone":"12345"}`,
		"invalid json":   `{`,
	}
	for name, body := range cases {
		response := httptest.NewRecorder()
		h.Register(response, jsonRequest(http.MethodPost, "/api/auth/register", body))
		if response.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d", name, response.Code)
		}
	}
}

func TestRegisterMapsDuplicateAccountToBadRequest(t *testing.T) {
	s := &registerStore{createErr: store.ErrNotFound}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())
	response := httptest.NewRecorder()
	h.Register(response, jsonRequest(http.MethodPost, "/api/auth/register",
		`{"studentId":"20240001","password":"secret123"}`))

	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
}

type loginStore struct {
	emptyStore
	user store.User
}

func (s *loginStore) FindUserByStudentIDOrPhone(context.Context, string) (store.User, error) {
	return s.user, nil
}

func (s *loginStore) FindProfile(_ context.Context, userID int64) (store.Profile, error) {
	return store.Profile{ID: userID, UserID: userID, Credit: 700}, nil
}

func TestLoginRejectsDisabledAccount(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("secret123"), bcrypt.MinCost)
	s := &loginStore{user: store.User{ID: 7, StudentID: "20240001", PasswordHash: string(hash), Enabled: false}}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.Login(response, jsonRequest(http.MethodPost, "/api/auth/login",
		`{"studentId":"20240001","password":"secret123"}`))

	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for disabled account, got %d", response.Code)
	}
}

type refreshStore struct {
	emptyStore
	session  store.RefreshSession
	user     store.User
	rotated  bool
	fromHash string
	toHash   string
}

func (s *refreshStore) FindRefreshSession(context.Context, string) (store.RefreshSession, error) {
	return s.session, nil
}

func (s *refreshStore) FindUserByID(context.Context, int64) (store.User, error) {
	return s.user, nil
}

func (s *refreshStore) RotateRefreshSession(_ context.Context, currentHash, nextHash, _, _ string, _, _ time.Time) error {
	s.rotated = true
	s.fromHash = currentHash
	s.toHash = nextHash
	return nil
}

func refreshRequest(token string) *http.Request {
	request := httptest.NewRequest(http.MethodPost, "/api/auth/refresh", nil)
	request.AddCookie(&http.Cookie{Name: "refreshToken", Value: token})
	return request
}

func TestRefreshRotatesTheSessionToken(t *testing.T) {
	s := &refreshStore{
		session: store.RefreshSession{UserID: 7, ExpiresAt: time.Now().Add(time.Hour)},
		user:    store.User{ID: 7, StudentID: "20240001", Enabled: true},
	}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.Refresh(response, refreshRequest("old-token"))

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if !s.rotated {
		t.Fatal("expected the refresh session to be rotated")
	}
	if s.fromHash == s.toHash {
		t.Fatal("expected the rotated session hash to change")
	}
	var refreshed bool
	for _, cookie := range response.Result().Cookies() {
		if cookie.Name == "refreshToken" && cookie.Value != "" && cookie.Value != "old-token" {
			refreshed = true
		}
	}
	if !refreshed {
		t.Fatal("expected a new refreshToken cookie")
	}
}

func TestRefreshRejectsMissingAndRevokedTokens(t *testing.T) {
	h := NewAuthHandler(&refreshStore{}, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.Refresh(response, httptest.NewRequest(http.MethodPost, "/api/auth/refresh", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without cookie, got %d", response.Code)
	}

	revokedAt := time.Now()
	s := &refreshStore{session: store.RefreshSession{
		UserID: 7, ExpiresAt: time.Now().Add(time.Hour), RevokedAt: &revokedAt,
	}}
	h = NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())
	response = httptest.NewRecorder()
	h.Refresh(response, refreshRequest("revoked-token"))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for revoked session, got %d", response.Code)
	}
}

type logoutStore struct {
	emptyStore
	revokedHash string
}

func (s *logoutStore) RevokeRefreshSession(_ context.Context, tokenHash string, _ time.Time) error {
	s.revokedHash = tokenHash
	return nil
}

func TestLogoutRevokesRefreshSessionAndClearsCookie(t *testing.T) {
	s := &logoutStore{}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	request := withClaims(refreshRequest("live-token"), 7)
	response := httptest.NewRecorder()
	h.Logout(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if s.revokedHash == "" || s.revokedHash == "live-token" {
		t.Fatalf("expected the refresh token hash to be revoked, got %q", s.revokedHash)
	}
	cleared := false
	for _, cookie := range response.Result().Cookies() {
		if cookie.Name == "refreshToken" && cookie.MaxAge < 0 {
			cleared = true
		}
	}
	if !cleared {
		t.Fatal("expected the refreshToken cookie to be cleared")
	}
}

type meStore struct {
	emptyStore
	user store.User
}

func (s *meStore) FindUserByID(context.Context, int64) (store.User, error) { return s.user, nil }

func TestMeFallsBackToDefaultProfile(t *testing.T) {
	s := &meStore{user: store.User{ID: 7, StudentID: "20240001", Role: "USER"}}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.Me(response, withClaims(httptest.NewRequest(http.MethodGet, "/api/auth/me", nil), 7))

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	profile, ok := dataMap(t, response)["profile"].(map[string]interface{})
	if !ok {
		t.Fatal("expected a profile object in the response")
	}
	if profile["credit"].(float64) != 700 || profile["name"] != "20240001" {
		t.Fatalf("unexpected fallback profile: %+v", profile)
	}
}

func TestMeRequiresClaims(t *testing.T) {
	h := NewAuthHandler(&meStore{}, auth.NewManager("secret", 15*time.Minute, nil), testConfig())
	response := httptest.NewRecorder()
	h.Me(response, httptest.NewRequest(http.MethodGet, "/api/auth/me", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", response.Code)
	}
}

type resetStore struct {
	emptyStore
	user        store.User
	updatedHash string
	revokedAll  bool
}

func (s *resetStore) FindUserByID(context.Context, int64) (store.User, error) { return s.user, nil }

func (s *resetStore) UpdatePassword(_ context.Context, _ int64, passwordHash string, _ time.Time) error {
	s.updatedHash = passwordHash
	return nil
}

func (s *resetStore) RevokeAllRefreshSessions(context.Context, int64, time.Time) error {
	s.revokedAll = true
	return nil
}

func TestResetPasswordRejectsWrongOldPassword(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("secret123"), bcrypt.MinCost)
	s := &resetStore{user: store.User{ID: 7, PasswordHash: string(hash)}}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.ResetPassword(response, withClaims(jsonRequest(http.MethodPost, "/api/auth/reset-password",
		`{"oldPassword":"wrong-one","newPassword":"newsecret"}`), 7))

	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
	if s.updatedHash != "" || s.revokedAll {
		t.Fatal("password must not be updated when the old password is wrong")
	}
}

func TestResetPasswordUpdatesHashAndRevokesSessions(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("secret123"), bcrypt.MinCost)
	s := &resetStore{user: store.User{ID: 7, PasswordHash: string(hash)}}
	h := NewAuthHandler(s, auth.NewManager("secret", 15*time.Minute, nil), testConfig())

	response := httptest.NewRecorder()
	h.ResetPassword(response, withClaims(jsonRequest(http.MethodPost, "/api/auth/reset-password",
		`{"oldPassword":"secret123","newPassword":"newsecret"}`), 7))

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if bcrypt.CompareHashAndPassword([]byte(s.updatedHash), []byte("newsecret")) != nil {
		t.Fatal("expected the new password to be stored as a bcrypt hash")
	}
	if !s.revokedAll {
		t.Fatal("expected all refresh sessions to be revoked")
	}
}

type productStore struct {
	emptyStore
	product    store.Product
	getErr     error
	createdFor int64
	createCall int
	viewed     int64
	listFilter store.ProductFilter
	total      int64
}

func (s *productStore) ListProducts(_ context.Context, filter store.ProductFilter) ([]store.Product, int64, error) {
	s.listFilter = filter
	return []store.Product{s.product}, s.total, nil
}

func (s *productStore) GetProduct(context.Context, int64) (store.Product, error) {
	if s.getErr != nil {
		return store.Product{}, s.getErr
	}
	return s.product, nil
}

func (s *productStore) CreateProduct(_ context.Context, sellerID int64, _ contract.CreateProductRequest) (int64, error) {
	s.createdFor = sellerID
	s.createCall++
	return 42, nil
}

func (s *productStore) IncreaseView(_ context.Context, id int64) error {
	s.viewed = id
	return nil
}

func TestProductListComputesTotalPages(t *testing.T) {
	s := &productStore{
		product: store.Product{ID: 1, Title: "Bicycle", Price: 320, Status: "ON_SALE"},
		total:   21,
	}
	h := NewProductHandler(s, nil)

	response := httptest.NewRecorder()
	h.List(response, httptest.NewRequest(http.MethodGet, "/api/products?page=0&size=20&categoryId=3&minPrice=10", nil))

	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	data := dataMap(t, response)
	if data["totalPages"].(float64) != 2 || data["totalElements"].(float64) != 21 {
		t.Fatalf("unexpected pagination: %+v", data)
	}
	if s.listFilter.CategoryID != 3 || s.listFilter.MinPrice != 10 {
		t.Fatalf("expected filters to be forwarded, got %+v", s.listFilter)
	}
}

func TestProductListRejectsInvalidPagination(t *testing.T) {
	h := NewProductHandler(&productStore{}, nil)
	for _, target := range []string{"/api/products?size=0", "/api/products?size=101", "/api/products?page=-1"} {
		response := httptest.NewRecorder()
		h.List(response, httptest.NewRequest(http.MethodGet, target, nil))
		if response.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d", target, response.Code)
		}
	}
}

func TestProductGetMapsMissingProductToNotFound(t *testing.T) {
	h := NewProductHandler(&productStore{getErr: store.ErrNotFound}, nil)

	response := httptest.NewRecorder()
	h.Get(response, withParams(httptest.NewRequest(http.MethodGet, "/api/products/9", nil), map[string]string{"id": "9"}))
	if response.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.Get(response, withParams(httptest.NewRequest(http.MethodGet, "/api/products/abc", nil), map[string]string{"id": "abc"}))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid id, got %d", response.Code)
	}
}

func TestProductGetMapsStoreErrorToInternalServerError(t *testing.T) {
	h := NewProductHandler(&productStore{getErr: errors.New("connection refused")}, nil)

	response := httptest.NewRecorder()
	h.Get(response, withParams(httptest.NewRequest(http.MethodGet, "/api/products/9", nil), map[string]string{"id": "9"}))
	if response.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 for store error, got %d", response.Code)
	}
}

func TestProductCreateValidatesAndUsesClaimedSeller(t *testing.T) {
	s := &productStore{}
	h := NewProductHandler(s, nil)

	response := httptest.NewRecorder()
	h.Create(response, withClaims(jsonRequest(http.MethodPost, "/api/products",
		`{"title":"","description":"","price":0}`), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for incomplete payload, got %d", response.Code)
	}
	if s.createCall != 0 {
		t.Fatal("store must not be called for an invalid payload")
	}

	response = httptest.NewRecorder()
	h.Create(response, withClaims(jsonRequest(http.MethodPost, "/api/products",
		`{"title":"Bicycle","description":"Almost new","price":320,"location":"North gate"}`), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if s.createdFor != 7 {
		t.Fatalf("expected the product to be created for the claimed seller, got %d", s.createdFor)
	}
	if dataMap(t, response)["id"].(float64) != 42 {
		t.Fatal("expected the created product id in the response")
	}
}

func TestProductMutationsRequireClaims(t *testing.T) {
	h := NewProductHandler(&productStore{}, nil)
	handlers := map[string]http.HandlerFunc{
		"create": h.Create,
		"update": h.Update,
		"delete": h.Delete,
		"status": h.UpdateStatus,
	}
	for name, handler := range handlers {
		response := httptest.NewRecorder()
		handler(response, withParams(jsonRequest(http.MethodPost, "/api/products/1", `{}`), map[string]string{"id": "1"}))
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("%s: expected 401, got %d", name, response.Code)
		}
	}
}

func TestProductIncreaseViewForwardsProductID(t *testing.T) {
	s := &productStore{}
	h := NewProductHandler(s, nil)

	response := httptest.NewRecorder()
	h.IncreaseView(response, withParams(httptest.NewRequest(http.MethodPost, "/api/products/11/view", nil), map[string]string{"id": "11"}))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if s.viewed != 11 {
		t.Fatalf("expected product 11 to be counted, got %d", s.viewed)
	}
}

type orderStore struct {
	emptyStore
	order          store.Order
	createErr      error
	buyerID        int64
	completed      bool
	listBuyer      bool
	listSel        bool
	lastStatus     string
	lastPage       store.PageOptions
	getProductHits int
	findUserHits   int
}

func (s *orderStore) GetProduct(context.Context, int64) (store.Product, error) {
	s.getProductHits++
	return store.Product{}, store.ErrNotFound
}

func (s *orderStore) FindUserByID(context.Context, int64) (store.User, error) {
	s.findUserHits++
	return store.User{}, store.ErrNotFound
}

func (s *orderStore) CreateOrder(_ context.Context, buyerID int64, _ contract.CreateOrderRequest) (store.Order, error) {
	s.buyerID = buyerID
	if s.createErr != nil {
		return store.Order{}, s.createErr
	}
	return s.order, nil
}

func (s *orderStore) GetOrder(context.Context, int64) (store.Order, error) { return s.order, nil }

func (s *orderStore) ListOrdersByBuyer(_ context.Context, _ int64, status string, page store.PageOptions) ([]store.Order, error) {
	s.listBuyer = true
	s.lastStatus = status
	s.lastPage = page
	return []store.Order{s.order}, nil
}

func (s *orderStore) ListOrdersBySeller(_ context.Context, _ int64, status string, page store.PageOptions) ([]store.Order, error) {
	s.listSel = true
	s.lastStatus = status
	s.lastPage = page
	return []store.Order{s.order}, nil
}

func (s *orderStore) CompleteOrder(context.Context, int64, int64) (store.Order, error) {
	s.completed = true
	completedOrder := s.order
	completedOrder.Status = "COMPLETED"
	return completedOrder, nil
}

func TestOrderCreateValidatesPhoneAndMapsDomainErrors(t *testing.T) {
	s := &orderStore{}
	h := NewOrderHandler(s)

	response := httptest.NewRecorder()
	h.Create(response, withClaims(jsonRequest(http.MethodPost, "/api/orders",
		`{"productId":3,"meetLocation":"Gate","contactName":"Ada","contactPhone":"123"}`), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid phone, got %d", response.Code)
	}

	s.createErr = &store.DomainError{Status: http.StatusConflict, Message: "商品已售出"}
	response = httptest.NewRecorder()
	h.Create(response, withClaims(jsonRequest(http.MethodPost, "/api/orders",
		`{"productId":3,"meetLocation":"Gate","contactName":"Ada","contactPhone":"13900000000"}`), 7))
	if response.Code != http.StatusConflict {
		t.Fatalf("expected the domain status to be used, got %d", response.Code)
	}
	if errorEnvelopeOf(t, response)["message"] != "商品已售出" {
		t.Fatal("expected the domain message to be returned")
	}
	if s.buyerID != 7 {
		t.Fatalf("expected buyer 7, got %d", s.buyerID)
	}
}

func TestOrderDetailForbidsUnrelatedUsers(t *testing.T) {
	s := &orderStore{order: store.Order{ID: 9, BuyerID: 7, SellerID: 8, Status: "PENDING"}}
	h := NewOrderHandler(s)

	response := httptest.NewRecorder()
	h.GetDetail(response, withClaims(withParams(httptest.NewRequest(http.MethodGet, "/api/orders/9", nil),
		map[string]string{"id": "9"}), 99))
	if response.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.GetDetail(response, withClaims(withParams(httptest.NewRequest(http.MethodGet, "/api/orders/9", nil),
		map[string]string{"id": "9"}), 8))
	if response.Code != http.StatusOK {
		t.Fatalf("expected the seller to read the order, got %d", response.Code)
	}
}

func TestOrderCompleteReturnsTransitionedStatus(t *testing.T) {
	s := &orderStore{order: store.Order{ID: 9, BuyerID: 7, SellerID: 8, Status: "SHIPPED"}}
	h := NewOrderHandler(s)

	response := httptest.NewRecorder()
	h.Complete(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/orders/9/complete", nil),
		map[string]string{"id": "9"}), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if !s.completed {
		t.Fatal("expected the store transition to run")
	}
	if dataMap(t, response)["status"] != "COMPLETED" {
		t.Fatalf("unexpected status payload: %+v", dataMap(t, response))
	}
}

func TestOrderListFiltersByStatusAndRole(t *testing.T) {
	s := &orderStore{order: store.Order{ID: 1, Status: "PENDING"}}
	h := NewOrderHandler(s)

	response := httptest.NewRecorder()
	h.ListMine(response, withClaims(httptest.NewRequest(http.MethodGet, "/api/orders/me?status=SHIPPED", nil), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if !s.listBuyer {
		t.Fatal("expected buyer orders to be queried by default")
	}
	if items, ok := decodeEnvelope(t, response).Data.([]interface{}); !ok || len(items) != 0 {
		t.Fatalf("expected the status filter to drop pending orders, got %+v", decodeEnvelope(t, response).Data)
	}

	response = httptest.NewRecorder()
	h.ListMine(response, withClaims(httptest.NewRequest(http.MethodGet, "/api/orders/me?role=SELL", nil), 7))
	if !s.listSel {
		t.Fatal("expected seller orders to be queried when role=SELL")
	}
}

type chatStore struct {
	emptyStore
	session     store.ChatSession
	message     store.ChatMessage
	startErr    error
	accessErr   error
	recallErr   error
	sentContent string
	sentType    string
	readSession int64
}

func (s *chatStore) CheckChatSessionAccess(context.Context, int64, int64) error {
	return s.accessErr
}

func (s *chatStore) StartChatSession(context.Context, int64, int64) (store.ChatSession, error) {
	if s.startErr != nil {
		return store.ChatSession{}, s.startErr
	}
	return s.session, nil
}

func (s *chatStore) ListChatSessions(context.Context, int64, store.PageOptions) ([]store.ChatSession, error) {
	return []store.ChatSession{s.session}, nil
}

func (s *chatStore) ListChatMessages(context.Context, int64, int64, store.MessageQueryOptions) ([]store.ChatMessage, error) {
	return []store.ChatMessage{s.message}, nil
}

func (s *chatStore) SendChatMessage(_ context.Context, _ int64, _ int64, content, msgType string) (store.ChatMessage, error) {
	s.sentContent = content
	s.sentType = msgType
	msg := s.message
	if msg.Type == "" {
		msg.Type = msgType
	}
	return msg, nil
}

func (s *chatStore) MarkChatRead(_ context.Context, _ int64, sessionID int64) error {
	s.readSession = sessionID
	return nil
}

func (s *chatStore) RecallChatMessage(context.Context, int64, int64) (store.ChatMessage, error) {
	if s.recallErr != nil {
		return store.ChatMessage{}, s.recallErr
	}
	recalled := s.message
	recalled.IsRecalled = true
	return recalled, nil
}

func TestChatStartMapsDomainError(t *testing.T) {
	s := &chatStore{startErr: &store.DomainError{Status: http.StatusBadRequest, Message: "不能和自己聊天"}}
	h := NewChatHandler(s, nil)

	response := httptest.NewRecorder()
	h.Start(response, withClaims(jsonRequest(http.MethodPost, "/api/chat/start", `{"productId":3}`), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
	if errorEnvelopeOf(t, response)["message"] != "不能和自己聊天" {
		t.Fatal("expected the domain message to be returned")
	}
}

func TestChatSendRejectsEmptyContent(t *testing.T) {
	s := &chatStore{}
	h := NewChatHandler(s, nil)

	response := httptest.NewRecorder()
	h.Send(response, withClaims(jsonRequest(http.MethodPost, "/api/chat/messages", `{"sessionId":3,"content":""}`), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
	if s.sentContent != "" {
		t.Fatal("store must not be called for an empty message")
	}
}

func TestChatSendReturnsPersistedMessage(t *testing.T) {
	s := &chatStore{message: store.ChatMessage{ID: 11, SessionID: 3, SenderID: 7, Content: "hi", Type: "TEXT"}}
	h := NewChatHandler(s, nil)

	response := httptest.NewRecorder()
	h.Send(response, withClaims(jsonRequest(http.MethodPost, "/api/chat/messages", `{"sessionId":3,"content":"hi"}`), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	data := dataMap(t, response)
	if data["content"] != "hi" || data["sessionId"].(float64) != 3 {
		t.Fatalf("unexpected message payload: %+v", data)
	}
	if s.sentContent != "hi" {
		t.Fatalf("expected the content to be persisted, got %q", s.sentContent)
	}
}

func TestChatMessagesRejectInvalidSessionID(t *testing.T) {
	h := NewChatHandler(&chatStore{}, nil)
	response := httptest.NewRecorder()
	h.Messages(response, withClaims(withParams(httptest.NewRequest(http.MethodGet, "/api/chat/sessions/x/messages", nil),
		map[string]string{"sessionId": "x"}), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
}

func TestChatMarkReadAndRecall(t *testing.T) {
	s := &chatStore{message: store.ChatMessage{ID: 11, SessionID: 3, SenderID: 7}}
	h := NewChatHandler(s, nil)

	response := httptest.NewRecorder()
	h.MarkRead(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/chat/sessions/3/read", nil),
		map[string]string{"sessionId": "3"}), 7))
	if response.Code != http.StatusOK || s.readSession != 3 {
		t.Fatalf("expected session 3 to be marked read, got status %d and session %d", response.Code, s.readSession)
	}

	response = httptest.NewRecorder()
	h.Recall(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/chat/messages/11/recall", nil),
		map[string]string{"messageId": "11"}), 7))
	if response.Code != http.StatusOK || dataMap(t, response)["isRecalled"] != true {
		t.Fatalf("expected the message to be recalled, got %d: %s", response.Code, response.Body.String())
	}

	s.recallErr = &store.DomainError{Status: http.StatusForbidden, Message: "只能撤回自己的消息"}
	response = httptest.NewRecorder()
	h.Recall(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/chat/messages/11/recall", nil),
		map[string]string{"messageId": "11"}), 7))
	if response.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", response.Code)
	}
}

func TestChatIssueWSTicketEnforcesAccessAndStoresShortLivedTicket(t *testing.T) {
	s := &chatStore{}
	var savedTicket string
	var savedPayload []byte
	var savedTTL time.Duration
	h := NewChatHandler(s, nil)
	h.saveTicket = func(_ context.Context, ticket string, payload []byte, ttl time.Duration) error {
		savedTicket = ticket
		savedPayload = payload
		savedTTL = ttl
		return nil
	}

	resp := httptest.NewRecorder()
	h.IssueWSTicket(resp, withClaims(jsonRequest(http.MethodPost, "/api/chat/ws-ticket", `{"sessionId":5}`), 7))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}
	data := dataMap(t, resp)
	if data["ticket"] != savedTicket || savedTicket == "" || savedTTL != wsTicketTTL {
		t.Fatalf("unexpected ticket response: data=%+v saved=%q ttl=%v", data, savedTicket, savedTTL)
	}
	var parsed map[string]int64
	if err := json.Unmarshal(savedPayload, &parsed); err != nil || parsed["userId"] != 7 || parsed["sessionId"] != 5 {
		t.Fatalf("unexpected ticket payload: %s err=%v", string(savedPayload), err)
	}

	s.accessErr = &store.DomainError{Status: http.StatusForbidden, Message: "无权访问此会话"}
	forbiddenResp := httptest.NewRecorder()
	h.IssueWSTicket(forbiddenResp, withClaims(jsonRequest(http.MethodPost, "/api/chat/ws-ticket", `{"sessionId":5}`), 99))
	if forbiddenResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider, got %d", forbiddenResp.Code)
	}
}

type favoriteStore struct {
	emptyStore
	product    store.Product
	addCalls   int
	removeCall int
}

func (s *favoriteStore) GetProduct(context.Context, int64) (store.Product, error) {
	if s.product.ID == 0 {
		return store.Product{}, store.ErrNotFound
	}
	return s.product, nil
}

func (s *favoriteStore) AddFavorite(context.Context, int64, int64) (store.FavoriteItem, error) {
	s.addCalls++
	return store.FavoriteItem{ID: 1, UserID: 7, ProductID: 3, Product: s.product}, nil
}

func (s *favoriteStore) RemoveFavorite(context.Context, int64, int64) error {
	s.removeCall++
	return nil
}

func (s *favoriteStore) ListFavorites(context.Context, int64, store.PageOptions) ([]store.FavoriteItem, error) {
	return []store.FavoriteItem{{ID: 1, UserID: 7, ProductID: 3, Product: s.product}}, nil
}

func TestFavoriteAddRejectsUnknownProduct(t *testing.T) {
	s := &favoriteStore{}
	h := NewFavoriteHandler(s)

	response := httptest.NewRecorder()
	h.Add(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/favorites/3", nil),
		map[string]string{"productId": "3"}), 7))
	if response.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", response.Code)
	}
	if s.addCalls != 0 {
		t.Fatal("store must not add a favorite for a missing product")
	}
}

func TestFavoriteAddRemoveAndList(t *testing.T) {
	s := &favoriteStore{product: store.Product{ID: 3, Title: "Bicycle"}}
	h := NewFavoriteHandler(s)

	response := httptest.NewRecorder()
	h.Add(response, withClaims(withParams(httptest.NewRequest(http.MethodPost, "/api/favorites/3", nil),
		map[string]string{"productId": "3"}), 7))
	if response.Code != http.StatusOK || s.addCalls != 1 {
		t.Fatalf("expected the favorite to be added, got %d", response.Code)
	}
	if product, ok := dataMap(t, response)["product"].(map[string]interface{}); !ok || product["title"] != "Bicycle" {
		t.Fatalf("unexpected favorite payload: %s", response.Body.String())
	}

	response = httptest.NewRecorder()
	h.Remove(response, withClaims(withParams(httptest.NewRequest(http.MethodDelete, "/api/favorites/3", nil),
		map[string]string{"productId": "3"}), 7))
	if response.Code != http.StatusOK || s.removeCall != 1 {
		t.Fatalf("expected the favorite to be removed, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.List(response, withClaims(httptest.NewRequest(http.MethodGet, "/api/favorites", nil), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if items, ok := decodeEnvelope(t, response).Data.([]interface{}); !ok || len(items) != 1 {
		t.Fatalf("expected one favorite, got %+v", decodeEnvelope(t, response).Data)
	}
}

type userStore struct {
	emptyStore
	user store.User
}

func (s *userStore) FindUserByID(context.Context, int64) (store.User, error) {
	if s.user.ID == 0 {
		return store.User{}, store.ErrNotFound
	}
	return s.user, nil
}

func TestUserProfileNotFound(t *testing.T) {
	h := NewUserHandler(&userStore{})
	response := httptest.NewRecorder()
	h.GetProfile(response, withParams(httptest.NewRequest(http.MethodGet, "/api/users/5", nil), map[string]string{"userId": "5"}))
	if response.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", response.Code)
	}
}

func TestUserUpdateProfileValidatesPhone(t *testing.T) {
	s := &userStore{user: store.User{ID: 7, StudentID: "20240001"}}
	h := NewUserHandler(s)

	response := httptest.NewRecorder()
	h.UpdateProfile(response, withClaims(jsonRequest(http.MethodPut, "/api/users/me", `{"phone":"123"}`), 7))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.UpdateProfile(response, withClaims(jsonRequest(http.MethodPut, "/api/users/me", `{"phone":"13900000000","name":"Ada"}`), 7))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if dataMap(t, response)["studentId"] != "20240001" {
		t.Fatal("expected the updated profile to be returned")
	}
}

type adminStore struct {
	emptyStore
	stats        store.AdminStats
	usersPage    int
	usersSize    int
	deleteErr    error
	toggleUser   store.User
	revokedUsers []int64
}

func (s *adminStore) AdminToggleUser(context.Context, int64) (store.User, error) {
	return s.toggleUser, nil
}

func (s *adminStore) RevokeAllRefreshSessions(_ context.Context, userID int64, _ time.Time) error {
	s.revokedUsers = append(s.revokedUsers, userID)
	return nil
}

func (s *adminStore) AdminStatistics(context.Context) (store.AdminStats, error) {
	return s.stats, nil
}

func (s *adminStore) AdminListUsers(_ context.Context, _ string, page, size int) ([]store.User, int64, error) {
	s.usersPage = page
	s.usersSize = size
	return []store.User{{ID: 7, StudentID: "20240001", Enabled: true}}, 1, nil
}

func (s *adminStore) AdminCreateCategory(_ context.Context, name string) (store.Category, error) {
	return store.Category{ID: 1, Name: name}, nil
}

func (s *adminStore) AdminDeleteCategory(context.Context, int64) error { return s.deleteErr }

func TestAdminStatisticsReturnsCounters(t *testing.T) {
	s := &adminStore{stats: store.AdminStats{TotalUsers: 10, TotalProducts: 4, TotalOrders: 2, TodayUsers: 1}}
	h := NewAdminHandler(s)

	response := httptest.NewRecorder()
	h.Statistics(response, httptest.NewRequest(http.MethodGet, "/api/admin/statistics", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	data := dataMap(t, response)
	if data["totalUsers"].(float64) != 10 || data["totalOrders"].(float64) != 2 {
		t.Fatalf("unexpected statistics: %+v", data)
	}
}

func TestAdminUsersApplyPaginationDefaults(t *testing.T) {
	s := &adminStore{}
	h := NewAdminHandler(s)

	response := httptest.NewRecorder()
	h.Users(response, httptest.NewRequest(http.MethodGet, "/api/admin/users", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	if s.usersPage != 1 || s.usersSize != 20 {
		t.Fatalf("expected page 1 / size 20 defaults, got %d / %d", s.usersPage, s.usersSize)
	}
	if dataMap(t, response)["pageSize"].(float64) != 20 {
		t.Fatal("expected pageSize in the response")
	}
}

func TestAdminMutationsValidateIDsAndNames(t *testing.T) {
	h := NewAdminHandler(&adminStore{})

	response := httptest.NewRecorder()
	h.ToggleUser(response, withParams(httptest.NewRequest(http.MethodPut, "/api/admin/users/x/toggle-status", nil),
		map[string]string{"userId": "x"}))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.CreateCategory(response, jsonRequest(http.MethodPost, "/api/admin/categories", `{"name":""}`))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}

	response = httptest.NewRecorder()
	h.CreateCategory(response, jsonRequest(http.MethodPost, "/api/admin/categories", `{"name":"新分类"}`))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}

	s := &adminStore{deleteErr: &store.DomainError{Status: http.StatusNotFound, Message: "分类不存在"}}
	h = NewAdminHandler(s)
	response = httptest.NewRecorder()
	h.DeleteCategory(response, withParams(httptest.NewRequest(http.MethodDelete, "/api/admin/categories/5", nil),
		map[string]string{"categoryId": "5"}))
	if response.Code != http.StatusNotFound {
		t.Fatalf("expected the domain status, got %d", response.Code)
	}
}

func multipartUpload(t *testing.T, field, filename string, content []byte) *http.Request {
	t.Helper()
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	part, err := writer.CreateFormFile(field, filename)
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	if _, err = part.Write(content); err != nil {
		t.Fatalf("write form file: %v", err)
	}
	if err = writer.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/upload/product", body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	return request
}

func TestUploadRejectsUnsupportedExtension(t *testing.T) {
	h := NewUploadHandler(t.TempDir(), nil, nil)

	response := httptest.NewRecorder()
	h.ProductImage(response, multipartUpload(t, "image", "notes.txt", []byte("hello")))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
}

func TestUploadPersistsFileAndReturnsURL(t *testing.T) {
	uploadDir := t.TempDir()
	h := NewUploadHandler(uploadDir, nil, nil)

	validJPEG := []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9}
	response := httptest.NewRecorder()
	h.ProductImage(response, multipartUpload(t, "image", "photo.jpg", validJPEG))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	url, _ := dataMap(t, response)["url"].(string)
	if !strings.HasPrefix(url, "/uploads/products/") {
		t.Fatalf("unexpected upload url %q", url)
	}
	stored := filepath.Join(uploadDir, "products", strings.TrimPrefix(url, "/uploads/products/"))
	content, err := os.ReadFile(stored)
	if err != nil {
		t.Fatalf("expected the upload to be stored: %v", err)
	}
	if !bytes.Equal(content, validJPEG) {
		t.Fatalf("unexpected stored content %x", content)
	}
}

func TestUploadRejectsDisguisedNonImageBytes(t *testing.T) {
	h := NewUploadHandler(t.TempDir(), nil, nil)
	response := httptest.NewRecorder()
	h.ProductImage(response, multipartUpload(t, "image", "fake.jpg", []byte("not-a-real-image")))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for disguised file, got %d: %s", response.Code, response.Body.String())
	}
}

type fakeObjectStore struct {
	files map[string]struct {
		body        []byte
		contentType string
	}
}

func (f *fakeObjectStore) Put(_ context.Context, key string, reader io.Reader, _ int64, contentType string) error {
	data, err := io.ReadAll(reader)
	if err != nil {
		return err
	}
	f.files[key] = struct {
		body        []byte
		contentType string
	}{body: data, contentType: contentType}
	return nil
}

func (f *fakeObjectStore) Open(_ context.Context, key string) (io.ReadCloser, string, int64, error) {
	item, ok := f.files[key]
	if !ok {
		return nil, "", 0, objectstore.ErrNotFound
	}
	return io.NopCloser(bytes.NewReader(item.body)), item.contentType, int64(len(item.body)), nil
}

func (f *fakeObjectStore) Exists(_ context.Context, key string) (bool, error) {
	_, ok := f.files[key]
	return ok, nil
}

func (f *fakeObjectStore) Delete(_ context.Context, key string) error {
	delete(f.files, key)
	return nil
}

func (f *fakeObjectStore) PresignPut(_ context.Context, key string, _ time.Duration) (string, error) {
	return "http://localhost/minio/unimart-uploads/" + key, nil
}

func TestUploadPresignAndCompleteEnforcesOwnershipMagicBytesAndSize(t *testing.T) {
	validJPEG := []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9}
	memObjects := &fakeObjectStore{
		files: make(map[string]struct {
			body        []byte
			contentType string
		}),
	}
	h := &UploadHandler{objects: memObjects, localTickets: make(map[string]presignTicket)}

	// 1. User 7 requests a presigned upload.
	presignResp := httptest.NewRecorder()
	h.Presign(presignResp, withClaims(httptest.NewRequest(http.MethodPost, "/api/upload/presign?kind=products&filename=photo.jpg", nil), 7))
	if presignResp.Code != http.StatusOK {
		t.Fatalf("expected 200 presign, got %d: %s", presignResp.Code, presignResp.Body.String())
	}
	presignData := dataMap(t, presignResp)
	filename := presignData["filename"].(string)
	key := "products/" + filename

	// Simulate PUT of a valid JPEG.
	memObjects.files[key] = struct {
		body        []byte
		contentType string
	}{body: validJPEG, contentType: "image/jpeg"}

	// 2. Another user (ID=8) must be forbidden from completing user 7's upload.
	hijackResp := httptest.NewRecorder()
	h.Complete(hijackResp, withClaims(jsonRequest(http.MethodPost, "/api/upload/complete",
		`{"kind":"products","filename":"`+filename+`"}`), 8))
	if hijackResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-owner complete, got %d", hijackResp.Code)
	}

	// 3. Owner completes successfully.
	completeResp := httptest.NewRecorder()
	h.Complete(completeResp, withClaims(jsonRequest(http.MethodPost, "/api/upload/complete",
		`{"kind":"products","filename":"`+filename+`"}`), 7))
	if completeResp.Code != http.StatusOK {
		t.Fatalf("expected 200 owner complete, got %d: %s", completeResp.Code, completeResp.Body.String())
	}

	// 4. Replaying complete for the same presigned ticket is rejected.
	replayResp := httptest.NewRecorder()
	h.Complete(replayResp, withClaims(jsonRequest(http.MethodPost, "/api/upload/complete",
		`{"kind":"products","filename":"`+filename+`"}`), 7))
	if replayResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for replayed complete, got %d", replayResp.Code)
	}

	// 5. Uploading HTML disguised as .jpg must be rejected and deleted from object storage.
	xssPresign := httptest.NewRecorder()
	h.Presign(xssPresign, withClaims(httptest.NewRequest(http.MethodPost, "/api/upload/presign?kind=products&filename=evil.jpg", nil), 7))
	xssFilename := dataMap(t, xssPresign)["filename"].(string)
	xssKey := "products/" + xssFilename
	memObjects.files[xssKey] = struct {
		body        []byte
		contentType string
	}{body: []byte("<html><script>alert(1)</script></html>"), contentType: "text/html"}

	xssComplete := httptest.NewRecorder()
	h.Complete(xssComplete, withClaims(jsonRequest(http.MethodPost, "/api/upload/complete",
		`{"kind":"products","filename":"`+xssFilename+`"}`), 7))
	if xssComplete.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for disguised HTML upload, got %d: %s", xssComplete.Code, xssComplete.Body.String())
	}
	if _, stillExists := memObjects.files[xssKey]; stillExists {
		t.Fatal("disguised HTML object must be deleted from object storage on rejection")
	}

	// 6. Oversized object (>10MB) must be rejected and deleted.
	bigPresign := httptest.NewRecorder()
	h.Presign(bigPresign, withClaims(httptest.NewRequest(http.MethodPost, "/api/upload/presign?kind=products&filename=huge.jpg", nil), 7))
	bigFilename := dataMap(t, bigPresign)["filename"].(string)
	bigKey := "products/" + bigFilename
	oversized := make([]byte, maxUploadSize+1)
	copy(oversized, validJPEG)
	memObjects.files[bigKey] = struct {
		body        []byte
		contentType string
	}{body: oversized, contentType: "image/jpeg"}

	bigComplete := httptest.NewRecorder()
	h.Complete(bigComplete, withClaims(jsonRequest(http.MethodPost, "/api/upload/complete",
		`{"kind":"products","filename":"`+bigFilename+`"}`), 7))
	if bigComplete.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for oversized upload, got %d", bigComplete.Code)
	}
	if _, stillExists := memObjects.files[bigKey]; stillExists {
		t.Fatal("oversized object must be deleted from object storage on rejection")
	}
}

func TestServeObjectNeutralizesMaliciousStoredContentType(t *testing.T) {
	memObjects := &fakeObjectStore{
		files: map[string]struct {
			body        []byte
			contentType string
		}{
			"products/xss.jpg":   {body: []byte("<script>alert(1)</script>"), contentType: "text/html"},
			"products/shell.svg": {body: []byte("<svg onload=alert(1)/>"), contentType: "image/svg+xml"},
		},
	}
	h := &UploadHandler{objects: memObjects}

	resp := httptest.NewRecorder()
	h.ServeObject(resp, httptest.NewRequest(http.MethodGet, "/uploads/products/xss.jpg", nil))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.Code)
	}
	if resp.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected sanitized image/jpeg content type, got %q", resp.Header().Get("Content-Type"))
	}
	if resp.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("expected nosniff header, got %q", resp.Header().Get("X-Content-Type-Options"))
	}
	if !strings.Contains(resp.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("expected sandbox CSP header, got %q", resp.Header().Get("Content-Security-Policy"))
	}

	svgResp := httptest.NewRecorder()
	h.ServeObject(svgResp, httptest.NewRequest(http.MethodGet, "/uploads/products/shell.svg", nil))
	if svgResp.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for disallowed svg extension, got %d", svgResp.Code)
	}
}

func TestServeObjectReturns404AndNegotiatesDerivatives(t *testing.T) {
	memObjects := &fakeObjectStore{
		files: map[string]struct {
			body        []byte
			contentType string
		}{
			"products/item.png":  {body: []byte("png-body"), contentType: "image/png"},
			"products/item.webp": {body: []byte("webp-body"), contentType: "image/webp"},
			"products/item.avif": {body: []byte("avif-body"), contentType: "image/avif"},
		},
	}
	h := &UploadHandler{objects: memObjects}

	missingResp := httptest.NewRecorder()
	h.ServeObject(missingResp, httptest.NewRequest(http.MethodGet, "/uploads/products/missing.png", nil))
	if missingResp.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing key, got %d", missingResp.Code)
	}

	avifReq := httptest.NewRequest(http.MethodGet, "/uploads/products/item.png", nil)
	avifReq.Header.Set("Accept", "image/avif,image/webp,*/*")
	avifResp := httptest.NewRecorder()
	h.ServeObject(avifResp, avifReq)
	if avifResp.Code != http.StatusOK || avifResp.Header().Get("Content-Type") != "image/avif" || avifResp.Body.String() != "avif-body" {
		t.Fatalf("expected AVIF negotiation, got %d ct=%q body=%q", avifResp.Code, avifResp.Header().Get("Content-Type"), avifResp.Body.String())
	}
	if !strings.Contains(avifResp.Header().Get("Vary"), "Accept") {
		t.Fatalf("expected Vary: Accept header, got %q", avifResp.Header().Get("Vary"))
	}

	webpReq := httptest.NewRequest(http.MethodGet, "/uploads/products/item.png", nil)
	webpReq.Header.Set("Accept", "image/webp,image/png")
	webpResp := httptest.NewRecorder()
	h.ServeObject(webpResp, webpReq)
	if webpResp.Code != http.StatusOK || webpResp.Header().Get("Content-Type") != "image/webp" || webpResp.Body.String() != "webp-body" {
		t.Fatalf("expected WebP negotiation, got %d ct=%q body=%q", webpResp.Code, webpResp.Header().Get("Content-Type"), webpResp.Body.String())
	}

	origReq := httptest.NewRequest(http.MethodGet, "/uploads/products/item.png", nil)
	origReq.Header.Set("Accept", "*/*")
	origResp := httptest.NewRecorder()
	h.ServeObject(origResp, origReq)
	if origResp.Code != http.StatusOK || origResp.Header().Get("Content-Type") != "image/png" || origResp.Body.String() != "png-body" {
		t.Fatalf("expected original PNG fallback, got %d ct=%q body=%q", origResp.Code, origResp.Header().Get("Content-Type"), origResp.Body.String())
	}
}

func TestChatSendPreservesImageTypeAndSessionHydratesPartner(t *testing.T) {
	now := time.Now()
	s := &chatStore{
		session: store.ChatSession{
			ID: 5, ProductID: 9, BuyerID: 7, SellerID: 8, CreatedAt: now, UpdatedAt: now,
			Product: &store.Product{ID: 9, SellerID: 8, Title: "Desk Lamp", Price: 45, Images: []string{"/uploads/products/lamp.jpg"}},
			Buyer:   &store.UserWithProfile{User: store.User{ID: 7, StudentID: "20260001"}, Profile: &store.Profile{Name: "Buyer Ada"}},
			Seller:  &store.UserWithProfile{User: store.User{ID: 8, StudentID: "20260002"}, Profile: &store.Profile{Name: "Seller Bob", AvatarURL: "/uploads/avatars/bob.png"}},
			LastMessage: &store.ChatMessage{
				ID: 33, SessionID: 5, SenderID: 8, Content: "Still available", Type: "TEXT", CreatedAt: now,
			},
			UnreadCount: 2,
		},
		message: store.ChatMessage{ID: 12, SessionID: 5, SenderID: 7, Content: "/uploads/chat/pic.png", Type: "IMAGE"},
	}
	h := NewChatHandler(s, nil)

	sendResp := httptest.NewRecorder()
	h.Send(sendResp, withClaims(jsonRequest(http.MethodPost, "/api/chat/messages", `{"sessionId":5,"content":"/uploads/chat/pic.png","type":"IMAGE"}`), 7))
	if sendResp.Code != http.StatusOK || s.sentType != "IMAGE" {
		t.Fatalf("expected IMAGE message type persisted, got status=%d type=%q", sendResp.Code, s.sentType)
	}

	listResp := httptest.NewRecorder()
	h.Sessions(listResp, withClaims(httptest.NewRequest(http.MethodGet, "/api/chat/sessions", nil), 7))
	if listResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", listResp.Code)
	}
	items := decodeEnvelope(t, listResp).Data.([]interface{})
	first := items[0].(map[string]interface{})
	if first["partnerId"].(float64) != 8 || first["partnerName"] != "Seller Bob" || first["partnerAvatar"] != "/uploads/avatars/bob.png" {
		t.Fatalf("unexpected partner fields: %+v", first)
	}
	if first["productTitle"] != "Desk Lamp" || first["productThumbnail"] != "/uploads/products/lamp.jpg" || first["unreadCount"].(float64) != 2 {
		t.Fatalf("unexpected product/unread fields: %+v", first)
	}
}

func TestUserProfileIncludesCampusMajorGradeAndBio(t *testing.T) {
	s := &mockStore{
		user: store.User{ID: 7, StudentID: "20240001", Phone: "13800138000", Role: "USER", Enabled: true},
		profile: store.Profile{
			ID: 7, UserID: 7, Name: "Ada", StudentID: "20240001",
			AvatarURL: "/uploads/avatars/ada.png", Campus: "下沙校区", Major: "计算机科学", Grade: "2023级", Bio: "爱惜物品", Credit: 750,
		},
	}
	h := NewUserHandler(s)
	resp := httptest.NewRecorder()
	h.GetProfile(resp, withParams(httptest.NewRequest(http.MethodGet, "/api/users/7", nil), map[string]string{"userId": "7"}))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.Code)
	}
	data := dataMap(t, resp)
	if data["campus"] != "下沙校区" || data["major"] != "计算机科学" || data["grade"] != "2023级" || data["bio"] != "爱惜物品" {
		t.Fatalf("missing profile fields at top level: %+v", data)
	}
	nested := data["profile"].(map[string]interface{})
	if nested["campus"] != "下沙校区" || nested["major"] != "计算机科学" || nested["grade"] != "2023级" || nested["bio"] != "爱惜物品" {
		t.Fatalf("missing profile fields in nested profile: %+v", nested)
	}
}

func TestUploadPresignRequiresObjectStorage(t *testing.T) {
	h := NewUploadHandler(t.TempDir(), nil, nil)

	response := httptest.NewRecorder()
	h.Presign(response, httptest.NewRequest(http.MethodPost, "/api/upload/presign?kind=products&filename=a.jpg", nil))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", response.Code)
	}
}

func TestServeObjectFallsBackToNotFoundWithoutObjectStorage(t *testing.T) {
	h := NewUploadHandler(t.TempDir(), nil, nil)
	response := httptest.NewRecorder()
	h.ServeObject(response, httptest.NewRequest(http.MethodGet, "/uploads/products/a.jpg", nil))
	if response.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", response.Code)
	}
}

func TestUploadCompleteRequiresObjectStorageAndValidatesPath(t *testing.T) {
	h := NewUploadHandler(t.TempDir(), nil, nil)
	response := httptest.NewRecorder()
	h.Complete(response, jsonRequest(http.MethodPost, "/api/upload/complete", `{"kind":"products","filename":"a.jpg"}`))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", response.Code)
	}
}

func TestProductLatestReturnsSlice(t *testing.T) {
	s := &mockStore{
		products: []store.Product{{
			ID: 1, SellerID: 7, Title: "Keyboard", Description: "Mechanical",
			Price: 199, Status: "ON_SALE", Images: []string{"/uploads/products/k.jpg"},
		}},
		total: 1,
	}
	h := NewProductHandler(s, nil)
	response := httptest.NewRecorder()
	h.Latest(response, httptest.NewRequest(http.MethodGet, "/api/products/latest", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	items, ok := decodeEnvelope(t, response).Data.([]interface{})
	if !ok || len(items) != 1 {
		t.Fatalf("expected array of 1 product, got %T (%v)", decodeEnvelope(t, response).Data, decodeEnvelope(t, response).Data)
	}
}

func TestProductSuggestionsFallbackToStore(t *testing.T) {
	s := &mockStore{
		products: []store.Product{{ID: 3, SellerID: 7, Title: "Road Bike", Location: "北门", Price: 280, Status: "ON_SALE"}},
		total:    1,
	}
	h := NewProductHandler(s, nil)
	response := httptest.NewRecorder()
	h.Suggestions(response, httptest.NewRequest(http.MethodGet, "/api/products/suggestions?q=bike", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	items, ok := decodeEnvelope(t, response).Data.([]interface{})
	if !ok || len(items) != 1 {
		t.Fatalf("expected 1 suggestion, got %+v", decodeEnvelope(t, response).Data)
	}
}

func TestAdminResponseKeysMatchFrontendContract(t *testing.T) {
	s := &adminStore{stats: store.AdminStats{TotalUsers: 2, TotalProducts: 1, TotalOrders: 1}}
	h := NewAdminHandler(s)

	statsResp := httptest.NewRecorder()
	h.Statistics(statsResp, httptest.NewRequest(http.MethodGet, "/api/admin/statistics", nil))
	statsData := dataMap(t, statsResp)
	for _, key := range []string{"orderStatusDistribution", "salesTrend", "userGrowthTrend"} {
		if _, ok := statsData[key].([]interface{}); !ok {
			t.Fatalf("expected array field %s in statistics, got %T", key, statsData[key])
		}
	}

	usersResp := httptest.NewRecorder()
	h.Users(usersResp, httptest.NewRequest(http.MethodGet, "/api/admin/users", nil))
	if _, ok := dataMap(t, usersResp)["users"].([]interface{}); !ok {
		t.Fatalf("expected users array in admin users response")
	}

	productsResp := httptest.NewRecorder()
	h.Products(productsResp, httptest.NewRequest(http.MethodGet, "/api/admin/products", nil))
	if _, ok := dataMap(t, productsResp)["products"].([]interface{}); !ok {
		t.Fatalf("expected products array in admin products response")
	}

	ordersResp := httptest.NewRecorder()
	h.Orders(ordersResp, httptest.NewRequest(http.MethodGet, "/api/admin/orders", nil))
	if _, ok := dataMap(t, ordersResp)["orders"].([]interface{}); !ok {
		t.Fatalf("expected orders array in admin orders response")
	}
}

func TestProductListRejectsNegativePageWithClearMessage(t *testing.T) {
	h := NewProductHandler(&mockStore{}, nil)
	response := httptest.NewRecorder()
	h.List(response, httptest.NewRequest(http.MethodGet, "/api/products?page=-1&size=20", nil))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", response.Code)
	}
	msg, _ := errorEnvelopeOf(t, response)["message"].(string)
	if !strings.Contains(msg, "page 必须大于等于 0") {
		t.Fatalf("unexpected error message: %q", msg)
	}
}

type fakeSessionRevoker struct {
	disabled []int64
	enabled  []int64
}

func (f *fakeSessionRevoker) DisableUser(_ context.Context, userID int64) {
	f.disabled = append(f.disabled, userID)
}

func (f *fakeSessionRevoker) EnableUser(_ context.Context, userID int64) {
	f.enabled = append(f.enabled, userID)
}

func TestAdminToggleUserRevokesSessionsImmediatelyOnDisable(t *testing.T) {
	s := &adminStore{toggleUser: store.User{ID: 19, StudentID: "20240019", Enabled: false}}
	revoker := &fakeSessionRevoker{}
	h := NewAdminHandler(s).WithSessionRevoker(revoker)

	resp := httptest.NewRecorder()
	h.ToggleUser(resp, withParams(httptest.NewRequest(http.MethodPut, "/api/admin/users/19/toggle-status", nil),
		map[string]string{"userId": "19"}))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.Code)
	}
	if len(s.revokedUsers) != 1 || s.revokedUsers[0] != 19 {
		t.Fatalf("expected refresh sessions revoked for user 19, got %+v", s.revokedUsers)
	}
	if len(revoker.disabled) != 1 || revoker.disabled[0] != 19 {
		t.Fatalf("expected live access/ws revocation for user 19, got %+v", revoker.disabled)
	}

	// Re-enabling clears the disabled marker.
	s.toggleUser.Enabled = true
	enableResp := httptest.NewRecorder()
	h.ToggleUser(enableResp, withParams(httptest.NewRequest(http.MethodPut, "/api/admin/users/19/toggle-status", nil),
		map[string]string{"userId": "19"}))
	if enableResp.Code != http.StatusOK || len(revoker.enabled) != 1 || revoker.enabled[0] != 19 {
		t.Fatalf("expected EnableUser called on re-enable, code=%d enabled=%+v", enableResp.Code, revoker.enabled)
	}
}

func TestDecodeJSONRejectsOversizedPayloadWith413(t *testing.T) {
	h := NewAuthHandler(&registerStore{}, auth.NewManager("secret", 15*time.Minute, nil), testConfig())
	oversized := `{"studentId":"20240001","password":"` + strings.Repeat("a", maxJSONBodyBytes+64) + `"}`
	resp := httptest.NewRecorder()
	h.Register(resp, jsonRequest(http.MethodPost, "/api/auth/register", oversized))
	if resp.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized JSON body, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestSoftDeletedProductReturns404PubliclyButRemainsVisibleInOrderDetail(t *testing.T) {
	deletedProduct := store.Product{ID: 33, SellerID: 8, Title: "Archived Bike", Price: 180, Status: "DELETED"}

	ph := NewProductHandler(&productStore{product: deletedProduct}, nil)
	productResp := httptest.NewRecorder()
	ph.Get(productResp, withParams(httptest.NewRequest(http.MethodGet, "/api/products/33", nil), map[string]string{"id": "33"}))
	if productResp.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for soft-deleted product detail, got %d", productResp.Code)
	}

	oh := NewOrderHandler(&mockStore{
		products: []store.Product{deletedProduct},
		user:     store.User{ID: 7, StudentID: "20240001"},
		profile:  store.Profile{UserID: 7, Name: "Buyer"},
	})
	order := store.Order{ID: 9, OrderNo: "ORD-ARCHIVED", ProductID: 33, BuyerID: 7, SellerID: 8, PriceSnapshot: 180, Status: "COMPLETED"}
	detail := oh.detail(httptest.NewRequest(http.MethodGet, "/api/orders/9", nil), order)
	if detail.ProductTitle == nil || *detail.ProductTitle != "Archived Bike" {
		t.Fatalf("expected historical order to retain soft-deleted product title, got %+v", detail)
	}
}

func TestOrderListUsesPrehydratedRelationsWithoutNPlusOne(t *testing.T) {
	s := &orderStore{
		order: store.Order{
			ID: 55, OrderNo: "ORD-BATCH", ProductID: 3, BuyerID: 7, SellerID: 8, Status: "PENDING",
			Product: &store.Product{ID: 3, SellerID: 8, Title: "Prehydrated Lamp", Price: 66, Images: []string{"/uploads/products/lamp.jpg"}},
			Buyer:   &store.UserWithProfile{User: store.User{ID: 7, StudentID: "20240007"}, Profile: &store.Profile{Name: "Buyer Seven"}},
			Seller:  &store.UserWithProfile{User: store.User{ID: 8, StudentID: "20240008"}, Profile: &store.Profile{Name: "Seller Eight"}},
		},
	}
	h := NewOrderHandler(s)
	resp := httptest.NewRecorder()
	h.ListMine(resp, withClaims(httptest.NewRequest(http.MethodGet, "/api/orders/me?limit=15&offset=5", nil), 7))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.Code)
	}
	if s.getProductHits != 0 || s.findUserHits != 0 {
		t.Fatalf("expected zero per-order N+1 lookups, got product=%d user=%d", s.getProductHits, s.findUserHits)
	}
	if s.lastPage.Limit != 15 || s.lastPage.Offset != 5 {
		t.Fatalf("expected pagination forwarded, got %+v", s.lastPage)
	}
	items := decodeEnvelope(t, resp).Data.([]interface{})
	first := items[0].(map[string]interface{})
	if first["productTitle"] != "Prehydrated Lamp" || first["buyerName"] != "Buyer Seven" || first["sellerName"] != "Seller Eight" {
		t.Fatalf("unexpected prehydrated fields: %+v", first)
	}
}
