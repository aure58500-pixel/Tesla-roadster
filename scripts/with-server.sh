#!/usr/bin/env bash
# Runs a command while a Vite server (dev by default, `--dist` for the production build) is alive.
#   scripts/with-server.sh [--dist] -- node scripts/shots.mjs --sizes desktop
set -euo pipefail
cd "$(dirname "$0")/.."
MODE=""
if [[ "${1:-}" == "--dist" ]]; then MODE="--dist"; shift; fi
[[ "${1:-}" == "--" ]] && shift
LOG=${SERVER_LOG:-/tmp/roadster-server.log}
node scripts/serve.mjs $MODE > "$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  if grep -q "Local:" "$LOG" 2>/dev/null; then break; fi
  sleep 0.5
done
"$@"
