#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
PORT="${PORT:-8765}"
echo "Starting SpeakReady on http://127.0.0.1:${PORT} ..."
exec python3 server.py
