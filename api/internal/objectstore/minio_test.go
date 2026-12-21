package objectstore

import (
	"net/url"
	"testing"
)

func TestRewritePresignPrefixPreservesHostAndSignature(t *testing.T) {
	signed, err := url.Parse("http://localhost/unimart-uploads/products/a.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef")
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	rewritten := RewritePresignPrefix(signed, "/minio")
	if rewritten.Host != "localhost" {
		t.Fatalf("host mutated: %s", rewritten.Host)
	}
	if rewritten.Path != "/minio/unimart-uploads/products/a.jpg" {
		t.Fatalf("unexpected path: %s", rewritten.Path)
	}
	if rewritten.RawQuery != signed.RawQuery {
		t.Fatalf("query mutated: %s", rewritten.RawQuery)
	}
}
