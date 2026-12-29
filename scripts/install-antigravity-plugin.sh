#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_PLUGIN="${ROOT}/plugin"
SRC_BIN="${SRC_PLUGIN}/bin/agent-trace-viewer"
DST_PLUGIN="${HOME}/.gemini/config/plugins/agent-trace-viewer"

if [ ! -f "${SRC_BIN}" ]; then
  echo "==> Plugin binary not found, running build.sh first..."
  "${ROOT}/scripts/build.sh"
fi

mkdir -p "${DST_PLUGIN}"
cp -Rf "${SRC_PLUGIN}/." "${DST_PLUGIN}/"
chmod +x "${DST_PLUGIN}/bin/agent-trace-viewer"

echo "==> Installed Antigravity plugin to:"
echo "    ${DST_PLUGIN}"
echo "Next steps:"
echo "  1. Restart the agent-trace-viewer_viewer MCP server from the Plugins tab (or restart Antigravity)."
echo "  2. Open \"Agent Trace\" from the side pane \"+\" menu or the left sidebar."
