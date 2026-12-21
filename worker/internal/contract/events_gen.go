// Code generated from contracts/events/image-optimize.v1.schema.json. DO NOT EDIT.
package contract

import (
	"fmt"
	"path"
	"strings"
)

const ImageOptimizeEventVersion = 1

type ImageOptimizeEventV1 struct {
	Version     int    `json:"version"`
	Path        string `json:"path"`
	Kind        string `json:"kind"`
	Filename    string `json:"filename"`
	Traceparent string `json:"traceparent,omitempty"`
}

func (e ImageOptimizeEventV1) Validate() error {
	if e.Version != ImageOptimizeEventVersion {
		return fmt.Errorf("unsupported event version %d", e.Version)
	}
	if e.Path == "" || strings.Contains(e.Path, "..") {
		return fmt.Errorf("invalid path %q", e.Path)
	}
	if e.Kind != "avatars" && e.Kind != "products" && e.Kind != "chat" {
		return fmt.Errorf("invalid kind %q", e.Kind)
	}
	if e.Filename == "" || path.Base(e.Path) != e.Filename {
		return fmt.Errorf("filename %q does not match path %q", e.Filename, e.Path)
	}
	return nil
}
