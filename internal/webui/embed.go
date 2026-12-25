package webui

import (
	_ "embed"
	"os"
	"strings"
)

//go:embed dist/index.html
var embeddedHTML string

// LoadHTML returns the single-file web UI HTML document.
// If overridePath or AGENT_TRACE_VIEWER_HTML points to a readable file, it is
// loaded from disk to support live UI iteration without rebuilding the binary.
func LoadHTML(overridePath string) string {
	path := strings.TrimSpace(overridePath)
	if path == "" {
		path = strings.TrimSpace(os.Getenv("AGENT_TRACE_VIEWER_HTML"))
	}
	if path != "" {
		if data, err := os.ReadFile(path); err == nil && len(data) > 0 {
			return string(data)
		}
	}
	return embeddedHTML
}
