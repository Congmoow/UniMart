package search

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSearchEncodesFiltersAndMapsHits(t *testing.T) {
	var gotPath string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.RequestURI()
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Errorf("missing bearer key")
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
	if len(result.IDs) != 2 || result.IDs[0] != 12 || result.IDs[1] != 7 || result.Total != 2 {
		t.Fatalf("unexpected search result: %+v", result)
	}
	if result.Facets["categoryId"]["3"] != 2 {
		t.Fatalf("expected facet distribution, got %+v", result.Facets)
	}
	for _, want := range []string{"q=bike", "limit=10", "offset=10", "status", "categoryId", "location", "price", "sort=price%3Aasc", "facets="} {
		if !strings.Contains(gotPath, want) {
			t.Fatalf("path %q missing %q", gotPath, want)
		}
	}
}

func TestSuggestReturnsHits(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.RawQuery, "attributesToRetrieve=") {
			t.Errorf("expected attributesToRetrieve query param, got %s", r.URL.RawQuery)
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
	if len(hits) != 1 || hits[0].Title != "Road Bike" {
		t.Fatalf("unexpected suggestions: %+v", hits)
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
