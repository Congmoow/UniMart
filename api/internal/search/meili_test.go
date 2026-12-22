package search

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestSearchEncodesFiltersAndMapsHits(t *testing.T) {
	var gotMethod string
	var gotPath string
	var gotBody map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.Path
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Errorf("missing bearer key")
		}
		if err := json.NewDecoder(r.Body).Decode(&gotBody); err != nil {
			t.Errorf("decode search body: %v", err)
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"hits":               []map[string]interface{}{{"id": 12}, {"id": 7}},
			"estimatedTotalHits": 2,
			"facetDistribution": map[string]map[string]int64{
				"categoryId": {"3": 2},
				"location":   {"北门": 1},
			},
		})
	}))
	defer server.Close()

	client := NewClient(server.URL, "test-key", "products")
	result, err := client.SearchWithFacets(context.Background(), "bike", 3, "北门", 10, 100, "priceAsc", 1, 10)
	if err != nil {
		t.Fatalf("search failed: %v", err)
	}
	if gotMethod != http.MethodPost || gotPath != "/indexes/products/search" {
		t.Fatalf("expected POST /indexes/products/search, got %s %s", gotMethod, gotPath)
	}
	if len(result.IDs) != 2 || result.IDs[0] != 12 || result.IDs[1] != 7 || result.Total != 2 {
		t.Fatalf("unexpected search result: %+v", result)
	}
	if result.Facets["categoryId"]["3"] != 2 {
		t.Fatalf("expected facet distribution, got %+v", result.Facets)
	}
	if gotBody["q"] != "bike" || gotBody["limit"].(float64) != 10 || gotBody["offset"].(float64) != 10 {
		t.Fatalf("unexpected query params in body: %+v", gotBody)
	}
	filter, _ := gotBody["filter"].(string)
	for _, want := range []string{`status = "ON_SALE"`, "categoryId = 3", `location = "北门"`, "price >= 10.00", "price <= 100.00"} {
		if !strings.Contains(filter, want) {
			t.Fatalf("filter %q missing %q", filter, want)
		}
	}
	if !reflect.DeepEqual(gotBody["facets"], []interface{}{"categoryId", "location"}) {
		t.Fatalf("expected facets array, got %#v", gotBody["facets"])
	}
	if !reflect.DeepEqual(gotBody["sort"], []interface{}{"price:asc"}) {
		t.Fatalf("expected sort array, got %#v", gotBody["sort"])
	}
}

func TestSuggestReturnsHits(t *testing.T) {
	var gotMethod string
	var gotBody map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		if err := json.NewDecoder(r.Body).Decode(&gotBody); err != nil {
			t.Errorf("decode suggest body: %v", err)
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"hits": []map[string]interface{}{{"id": 1, "title": "Road Bike", "location": "北门", "price": 299}},
		})
	}))
	defer server.Close()

	client := NewClient(server.URL, "", "products")
	hits, err := client.Suggest(context.Background(), "bik", 5)
	if err != nil {
		t.Fatalf("suggest failed: %v", err)
	}
	if gotMethod != http.MethodPost {
		t.Fatalf("expected POST search for suggest, got %s", gotMethod)
	}
	if !reflect.DeepEqual(gotBody["attributesToRetrieve"], []interface{}{"id", "title", "location", "price"}) {
		t.Fatalf("unexpected attributesToRetrieve: %#v", gotBody["attributesToRetrieve"])
	}
	if len(hits) != 1 || hits[0].Title != "Road Bike" {
		t.Fatalf("unexpected suggestions: %+v", hits)
	}
}

func TestListDocumentIDsAndDeleteBatch(t *testing.T) {
	var deletedIDs []int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/indexes/products/documents":
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"results": []map[string]int64{{"id": 1}, {"id": 2}, {"id": 9}},
				"total":   3,
			})
		case r.Method == http.MethodPost && r.URL.Path == "/indexes/products/documents/delete-batch":
			if err := json.NewDecoder(r.Body).Decode(&deletedIDs); err != nil {
				t.Errorf("decode delete batch: %v", err)
			}
			w.WriteHeader(http.StatusAccepted)
			_, _ = w.Write([]byte(`{"taskUid":2}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client := NewClient(server.URL, "k", "products")
	ids, err := client.ListDocumentIDs(context.Background())
	if err != nil {
		t.Fatalf("list doc ids: %v", err)
	}
	if !reflect.DeepEqual(ids, []int64{1, 2, 9}) {
		t.Fatalf("unexpected doc ids: %v", ids)
	}
	if err := client.DeleteProducts(context.Background(), []int64{9}); err != nil {
		t.Fatalf("delete batch: %v", err)
	}
	if !reflect.DeepEqual(deletedIDs, []int64{9}) {
		t.Fatalf("unexpected deleted ids: %v", deletedIDs)
	}
}

func TestEnsureIndexConfiguresTypoToleranceAndFacets(t *testing.T) {
	var settings map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPatch {
			if err := json.NewDecoder(r.Body).Decode(&settings); err != nil {
				t.Errorf("decode settings: %v", err)
			}
		}
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"taskUid":1}`))
	}))
	defer server.Close()

	client := NewClient(server.URL, "k", "products")
	if err := client.EnsureIndex(context.Background()); err != nil {
		t.Fatalf("ensure index: %v", err)
	}
	if settings["typoTolerance"] == nil || settings["faceting"] == nil || settings["rankingRules"] == nil {
		t.Fatalf("expected typoTolerance, faceting and rankingRules in settings, got %+v", settings)
	}
}

func TestNewClientReturnsNilWithoutURL(t *testing.T) {
	if NewClient("", "", "") != nil {
		t.Fatal("empty base URL should disable search client")
	}
}
