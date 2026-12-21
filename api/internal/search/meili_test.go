package search

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
		})
	}))
	defer server.Close()

	client := NewClient(server.URL, "test-key", "products")
	ids, total, err := client.Search(context.Background(), "bike", 3, 10, 100, "priceAsc", 1, 10)
	if err != nil {
		t.Fatalf("search failed: %v", err)
	}
	if len(ids) != 2 || ids[0] != 12 || ids[1] != 7 || total != 2 {
		t.Fatalf("unexpected search result: ids=%v total=%d", ids, total)
	}
	for _, want := range []string{"q=bike", "limit=10", "offset=10", "status", "categoryId", "price", "sort=price%3Aasc"} {
		if !containsString(gotPath, want) {
			t.Fatalf("path %q missing %q", gotPath, want)
		}
	}
}

func TestNewClientReturnsNilWithoutURL(t *testing.T) {
	if NewClient("", "", "") != nil {
		t.Fatal("empty base URL should disable search client")
	}
}

func containsString(haystack, needle string) bool {
	for i := 0; i+len(needle) <= len(haystack); i++ {
		if haystack[i:i+len(needle)] == needle {
			return true
		}
	}
	return false
}
