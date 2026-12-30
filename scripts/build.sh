#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="${ROOT}/web"
BIN_DIR="${ROOT}/bin"
PLUGIN_BIN_DIR="${ROOT}/plugin/bin"
ENSO_PLUGIN_DIR="${ROOT}/enso-plugin"
ORCA_PLUGIN_DIR="${ROOT}/orca-plugin"

mkdir -p "${BIN_DIR}" "${PLUGIN_BIN_DIR}" "${ENSO_PLUGIN_DIR}" "${ORCA_PLUGIN_DIR}"

echo "==> Building single-file web UI..."
(
  cd "${WEB_DIR}"
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
  npm run build
)

echo "==> Building Go binary..."
(
  cd "${ROOT}"
  go build -trimpath -o "${BIN_DIR}/agent-trace-viewer" ./cmd/agent-trace-viewer
)

cp -f "${ROOT}/internal/webui/dist/index.html" "${ENSO_PLUGIN_DIR}/view.html"
cp -f "${ROOT}/internal/webui/dist/index.html" "${ORCA_PLUGIN_DIR}/panel.html"
cp -f "${BIN_DIR}/agent-trace-viewer" "${PLUGIN_BIN_DIR}/agent-trace-viewer"
chmod +x "${BIN_DIR}/agent-trace-viewer" "${PLUGIN_BIN_DIR}/agent-trace-viewer"

echo "==> Done! Built:"
echo "    ${BIN_DIR}/agent-trace-viewer"
echo "    ${PLUGIN_BIN_DIR}/agent-trace-viewer"
echo "    ${ENSO_PLUGIN_DIR}/view.html"
echo "    ${ORCA_PLUGIN_DIR}/panel.html"
