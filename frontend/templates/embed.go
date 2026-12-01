// Package templates compiles the built-in card catalog into the Vercel function, where the
// frontend folder is not on disk at runtime.
package templates

import _ "embed"

// JSON is the contents of templates.json.
//
//go:embed templates.json
var JSON []byte
