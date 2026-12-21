// Package migrations embeds the versioned SQL migration files applied by
// cmd/migrate. Files are ordered by lexical name; the first one is the
// baseline schema for an empty database.
package migrations

import "embed"

// Files exposes the embedded .sql migration files.
//
//go:embed *.sql
var Files embed.FS
