package search

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type ProductDocument struct {
	ID          int64   `json:"id"`
	Title       string  `json:"title"`
	Description string  `json:"description"`
	CategoryID  int64   `json:"categoryId"`
	Price       float64 `json:"price"`
	Status      string  `json:"status"`
	Location    string  `json:"location"`
	ViewCount   int64   `json:"viewCount"`
	CreatedAt   int64   `json:"createdAt"`
}

type SearchResult struct {
	IDs    []int64
	Total  int64
	Facets map[string]map[string]int64
}

type Suggestion struct {
	ID       int64   `json:"id"`
	Title    string  `json:"title"`
	Location string  `json:"location,omitempty"`
	Price    float64 `json:"price,omitempty"`
}

type Client struct {
	baseURL string
	apiKey  string
	index   string
	http    *http.Client
}

func NewClient(baseURL, apiKey, index string) *Client {
	if strings.TrimSpace(baseURL) == "" {
		return nil
	}
	if index == "" {
		index = "products"
	}
	return &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		apiKey:  apiKey,
		index:   index,
		http:    &http.Client{Timeout: 3 * time.Second},
	}
}

func (c *Client) do(ctx context.Context, method, path string, body interface{}) ([]byte, int, error) {
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, 0, err
		}
		reader = bytes.NewReader(encoded)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reader)
	if err != nil {
		return nil, 0, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return payload, resp.StatusCode, nil
}

func (c *Client) Search(ctx context.Context, query string, categoryID int64, minPrice, maxPrice float64, sort string, page, size int) ([]int64, int64, error) {
	result, err := c.SearchWithFacets(ctx, query, categoryID, "", minPrice, maxPrice, sort, page, size)
	if err != nil {
		return nil, 0, err
	}
	return result.IDs, result.Total, nil
}

func (c *Client) SearchWithFacets(ctx context.Context, query string, categoryID int64, location string, minPrice, maxPrice float64, sort string, page, size int) (SearchResult, error) {
	filters := []string{`status = "ON_SALE"`}
	if categoryID > 0 {
		filters = append(filters, fmt.Sprintf("categoryId = %d", categoryID))
	}
	if strings.TrimSpace(location) != "" {
		escaped := strings.ReplaceAll(strings.TrimSpace(location), `"`, `\"`)
		filters = append(filters, fmt.Sprintf(`location = "%s"`, escaped))
	}
	if minPrice > 0 {
		filters = append(filters, fmt.Sprintf("price >= %.2f", minPrice))
	}
	if maxPrice > 0 {
		filters = append(filters, fmt.Sprintf("price <= %.2f", maxPrice))
	}

	reqBody := map[string]interface{}{
		"q":      query,
		"limit":  size,
		"offset": page * size,
		"facets": []string{"categoryId", "location"},
		"filter": strings.Join(filters, " AND "),
	}

	switch sort {
	case "priceAsc":
		reqBody["sort"] = []string{"price:asc"}
	case "priceDesc":
		reqBody["sort"] = []string{"price:desc"}
	case "viewDesc":
		reqBody["sort"] = []string{"viewCount:desc"}
	}

	payload, status, err := c.do(ctx, http.MethodPost, "/indexes/"+c.index+"/search", reqBody)
	if err != nil {
		return SearchResult{}, err
	}
	if status >= 300 {
		return SearchResult{}, fmt.Errorf("meilisearch status %d: %s", status, string(payload))
	}

	var response struct {
		Hits []struct {
			ID json.Number `json:"id"`
		} `json:"hits"`
		EstimatedTotalHits int64                       `json:"estimatedTotalHits"`
		FacetDistribution  map[string]map[string]int64 `json:"facetDistribution"`
	}
	if err = json.Unmarshal(payload, &response); err != nil {
		return SearchResult{}, err
	}
	ids := make([]int64, 0, len(response.Hits))
	for _, hit := range response.Hits {
		id, convErr := hit.ID.Int64()
		if convErr == nil {
			ids = append(ids, id)
		}
	}
	return SearchResult{
		IDs:    ids,
		Total:  response.EstimatedTotalHits,
		Facets: response.FacetDistribution,
	}, nil
}

func (c *Client) Suggest(ctx context.Context, query string, limit int) ([]Suggestion, error) {
	if limit <= 0 || limit > 20 {
		limit = 8
	}
	reqBody := map[string]interface{}{
		"q":                    query,
		"limit":                limit,
		"filter":               `status = "ON_SALE"`,
		"attributesToRetrieve": []string{"id", "title", "location", "price"},
	}

	payload, status, err := c.do(ctx, http.MethodPost, "/indexes/"+c.index+"/search", reqBody)
	if err != nil {
		return nil, err
	}
	if status >= 300 {
		return nil, fmt.Errorf("meilisearch suggest status %d: %s", status, string(payload))
	}
	var response struct {
		Hits []Suggestion `json:"hits"`
	}
	if err = json.Unmarshal(payload, &response); err != nil {
		return nil, err
	}
	if response.Hits == nil {
		return []Suggestion{}, nil
	}
	return response.Hits, nil
}

func (c *Client) EnsureIndex(ctx context.Context) error {
	payload, status, err := c.do(ctx, http.MethodPost, "/indexes", map[string]interface{}{
		"uid": c.index, "primaryKey": "id",
	})
	if err != nil {
		return err
	}
	if status >= 300 && status != 409 && !strings.Contains(string(payload), "index_already_exists") {
		return fmt.Errorf("create index status %d: %s", status, string(payload))
	}
	_, status, err = c.do(ctx, http.MethodPatch, "/indexes/"+c.index+"/settings", map[string]interface{}{
		"searchableAttributes": []string{"title", "description", "location"},
		"filterableAttributes": []string{"status", "categoryId", "price", "location"},
		"sortableAttributes":   []string{"price", "viewCount", "createdAt"},
		"rankingRules":         []string{"words", "typo", "proximity", "attribute", "sort", "exactness", "viewCount:desc"},
		"typoTolerance": map[string]interface{}{
			"enabled": true,
			"minWordSizeForTypos": map[string]int{
				"oneTypo":  4,
				"twoTypos": 8,
			},
		},
		"faceting": map[string]int{
			"maxValuesPerFacet": 100,
		},
	})
	if err != nil {
		return err
	}
	if status >= 300 {
		return fmt.Errorf("update settings status %d", status)
	}
	return nil
}

func (c *Client) UpsertProducts(ctx context.Context, documents []ProductDocument) error {
	if len(documents) == 0 {
		return nil
	}
	payload, status, err := c.do(ctx, http.MethodPost, "/indexes/"+c.index+"/documents?primaryKey=id", documents)
	if err != nil {
		return err
	}
	if status >= 300 {
		return fmt.Errorf("upsert documents status %d: %s", status, string(payload))
	}
	return nil
}

func (c *Client) DeleteProduct(ctx context.Context, id int64) error {
	payload, status, err := c.do(ctx, http.MethodDelete, fmt.Sprintf("/indexes/%s/documents/%d", c.index, id), nil)
	if err != nil {
		return err
	}
	if status >= 300 && status != 404 {
		return fmt.Errorf("delete document status %d: %s", status, string(payload))
	}
	return nil
}

func (c *Client) DeleteProducts(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	payload, status, err := c.do(ctx, http.MethodPost, "/indexes/"+c.index+"/documents/delete-batch", ids)
	if err != nil {
		return err
	}
	if status >= 300 {
		return fmt.Errorf("delete documents batch status %d: %s", status, string(payload))
	}
	return nil
}

func (c *Client) ListDocumentIDs(ctx context.Context) ([]int64, error) {
	const pageSize = 1000
	offset := 0
	allIDs := make([]int64, 0)
	for {
		payload, status, err := c.do(ctx, http.MethodGet, fmt.Sprintf("/indexes/%s/documents?fields=id&limit=%d&offset=%d", c.index, pageSize, offset), nil)
		if err != nil {
			return nil, err
		}
		if status == http.StatusNotFound {
			return allIDs, nil
		}
		if status >= 300 {
			return nil, fmt.Errorf("list documents status %d: %s", status, string(payload))
		}
		var page struct {
			Results []struct {
				ID json.Number `json:"id"`
			} `json:"results"`
			Total int `json:"total"`
		}
		if err = json.Unmarshal(payload, &page); err != nil {
			return nil, err
		}
		for _, item := range page.Results {
			if id, convErr := item.ID.Int64(); convErr == nil {
				allIDs = append(allIDs, id)
			}
		}
		offset += len(page.Results)
		if len(page.Results) < pageSize || offset >= page.Total {
			break
		}
	}
	return allIDs, nil
}
