package contract

import "testing"

func TestImageOptimizeEventV1Validate(t *testing.T) {
	valid := ImageOptimizeEventV1{
		Version:  ImageOptimizeEventVersion,
		Path:     "products/1700000000-abc.jpg",
		Kind:     "products",
		Filename: "1700000000-abc.jpg",
	}
	if err := valid.Validate(); err != nil {
		t.Fatalf("valid event rejected: %v", err)
	}

	invalidCases := []ImageOptimizeEventV1{
		{Version: 2, Path: "products/a.jpg", Kind: "products", Filename: "a.jpg"},
		{Version: 1, Path: "../secret.jpg", Kind: "products", Filename: "secret.jpg"},
		{Version: 1, Path: "products/a.jpg", Kind: "unknown", Filename: "a.jpg"},
		{Version: 1, Path: "products/a.jpg", Kind: "products", Filename: "b.jpg"},
		{Version: 1, Path: "products/a.jpg", Kind: "products", Filename: ""},
	}

	for index, event := range invalidCases {
		if err := event.Validate(); err == nil {
			t.Fatalf("invalid case %d was accepted: %+v", index, event)
		}
	}
}
