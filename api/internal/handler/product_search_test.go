package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/search"
	"github.com/Congmoow/UniMart/api/internal/store"
)

type staleSearchProductStore struct {
	products []store.Product
}

func newSearchClientForTest(baseURL string) *search.Client {
	return search.NewClient(baseURL, "", "products")
}

func (s *staleSearchProductStore) ListProducts(context.Context, store.ProductFilter) ([]store.Product, int64, error) {
	products := make([]store.Product, 0, len(s.products))
	for _, product := range s.products {
		if product.Status == "ON_SALE" {
			products = append(products, product)
		}
	}
	return products, int64(len(products)), nil
}
func (s *staleSearchProductStore) ListProductsByIDs(_ context.Context, ids []int64) ([]store.Product, error) {
	byID := make(map[int64]store.Product, len(s.products))
	for _, product := range s.products {
		byID[product.ID] = product
	}
	out := make([]store.Product, 0, len(ids))
	for _, id := range ids {
		if product, ok := byID[id]; ok {
			out = append(out, product)
		}
	}
	return out, nil
}
func (s *staleSearchProductStore) GetProduct(context.Context, int64) (store.Product, error) {
	return store.Product{}, store.ErrNotFound
}
func (s *staleSearchProductStore) CreateProduct(context.Context, int64, contract.CreateProductRequest) (int64, error) {
	return 0, nil
}
func (s *staleSearchProductStore) UpdateProduct(context.Context, int64, int64, contract.UpdateProductRequest) error {
	return nil
}
func (s *staleSearchProductStore) DeleteProduct(context.Context, int64, int64) error { return nil }
func (s *staleSearchProductStore) UpdateProductStatus(context.Context, int64, int64, string) error {
	return nil
}
func (s *staleSearchProductStore) IncreaseView(context.Context, int64) error { return nil }
func (s *staleSearchProductStore) ListCategories(context.Context) ([]store.Category, error) {
	return nil, nil
}

func TestProductListFallsBackToDatabaseWhenSearchContainsNonSaleProduct(t *testing.T) {
	productStore := &staleSearchProductStore{products: []store.Product{
		{ID: 7, SellerID: 2, Title: "当前在售", Description: "db", Price: 10, Status: "ON_SALE"},
		{ID: 8, SellerID: 2, Title: "已预订", Description: "db", Price: 11, Status: "RESERVED"},
	}}
	searchServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"hits":[{"id":8}],"estimatedTotalHits":1,"facetDistribution":{"location":{"东门":1}}}`))
	}))
	defer searchServer.Close()

	h := NewProductHandler(productStore, newSearchClientForTest(searchServer.URL))
	response := httptest.NewRecorder()
	h.List(response, httptest.NewRequest(http.MethodGet, "/api/products?keyword=当前&size=20", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	var payload struct {
		Data contract.ProductPage `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.Data.Content) != 1 || payload.Data.Content[0].Id != 7 || payload.Data.TotalElements != 1 {
		t.Fatalf("expected database fallback to current sale product, got %+v", payload.Data)
	}
}

func TestProductSuggestionsDropStaleSearchHits(t *testing.T) {
	productStore := &staleSearchProductStore{products: []store.Product{{
		ID: 9, SellerID: 2, Title: "在售商品", Description: "db", Price: 10, Status: "ON_SALE",
	}}}
	searchServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"hits":[{"id":99,"title":"已删除商品"}]}`))
	}))
	defer searchServer.Close()

	h := NewProductHandler(productStore, newSearchClientForTest(searchServer.URL))
	response := httptest.NewRecorder()
	h.Suggestions(response, httptest.NewRequest(http.MethodGet, "/api/products/suggestions?q=商品", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", response.Code, response.Body.String())
	}
	var payload struct {
		Data []contract.SearchSuggestion `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.Data) != 1 || payload.Data[0].Id != 9 {
		t.Fatalf("expected database fallback suggestion, got %+v", payload.Data)
	}
}
