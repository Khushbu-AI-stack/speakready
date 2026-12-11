#!/usr/bin/env bash
# Install and launch SpeakReady — Universal AI Video Interview Practice Studio.
set -euo pipefail
umask 077

ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cd "$ROOT_DIR"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

provider=""
start_server=1
open_browser=1
check_only=0
port="${PORT:-8765}"

usage() {
  cat <<'HELP'
Usage: bash setup.sh [--provider agy|claude|kiro|gemini|openai] [--port 8765] [--no-start] [--no-open] [--check]

Checks prerequisites (Python 3.9+, pdftotext for PDF resumes, and an AI provider),
writes a local .env if missing, and launches SpeakReady at http://127.0.0.1:<port>.

--provider   Choose default AI backend: agy, claude, kiro (zero-key local CLIs),
             gemini (Google Gemini API), or openai (OpenAI / Groq / Ollama).
--port       Local port for SpeakReady (default: 8765).
--no-start   Configure only; do not start the server.
--no-open    Start the server without opening a browser tab.
--check      Check prerequisites only; do not modify files or start the server.
HELP
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --provider) [ "$#" -ge 2 ] || { usage; exit 2; }; provider=$2; shift ;;
    --port) [ "$#" -ge 2 ] || { usage; exit 2; }; port=$2; shift ;;
    --no-start) start_server=0 ;;
    --no-open) open_browser=0 ;;
    --check) check_only=1 ;;
    --help|-h) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
  shift
done

find_python() {
  for cand in python3.12 python3.13 python3.11 python3; do
    if command -v "$cand" >/dev/null && "$cand" -c 'import sys; sys.exit(0 if sys.version_info >= (3,9) else 1)' 2>/dev/null; then
      python_bin=$(command -v "$cand")
      return 0
    fi
  done
  return 1
}

detect_provider() {
  if [ -n "$provider" ]; then echo "$provider"; return; fi
  if command -v agy >/dev/null; then echo "agy"; return; fi
  if command -v claude >/dev/null; then echo "claude"; return; fi
  if command -v kiro-cli >/dev/null; then echo "kiro"; return; fi
  echo "gemini"
}

if [ "$check_only" -eq 1 ]; then
  failed=0
  if find_python; then echo "Ready: $python_bin"; else echo "Missing: Python 3.9+"; failed=1; fi
  if command -v pdftotext >/dev/null; then echo "Ready: pdftotext (PDF resume upload)"; else echo "Optional missing: pdftotext (install poppler for PDF upload; TXT/MD works without it)"; fi
  for cli in agy claude kiro-cli; do
    if command -v "$cli" >/dev/null; then echo "Ready AI CLI: $cli"; fi
  done
  if [ -f .env ]; then echo "Ready: .env"; else echo "Pending: .env (will be created by setup.sh)"; fi
  exit "$failed"
fi

echo "SpeakReady · local setup"
echo "1/3 · Checking prerequisites"
find_python || { echo "Python 3.9+ is required. Install Python 3 and retry." >&2; exit 1; }

if ! command -v pdftotext >/dev/null; then
  if [ "$(uname -s)" = "Darwin" ] && command -v brew >/dev/null; then
    echo "Installing poppler for PDF resume extraction..."
    brew install poppler
  else
    echo "Note: pdftotext not found. Install poppler/poppler-utils for PDF uploads (TXT/MD uploads work right away)."
  fi
fi

mkdir -p user
chosen_provider=$(detect_provider)

echo "2/3 · Preparing local configuration (.env)"
if [ ! -f .env ]; then
  cat > .env <<EOF
# Local SpeakReady settings (never commit this file).
PORT=${port}
LLM_PROVIDER=${chosen_provider}
# Optional: specify a model override for agy/claude/kiro
# LLM_MODEL=
# Optional API keys (only needed if using gemini or openai/groq):
# GEMINI_API_KEY=
# OPENAI_API_KEY=
# OPENAI_BASE_URL=https://api.groq.com/openai/v1
# OPENAI_MODEL=openai/gpt-oss-120b
EOF
  chmod 600 .env
  echo "Created .env with LLM_PROVIDER=${chosen_provider} on PORT=${port}"
else
  echo "Keeping existing .env"
fi

echo "3/3 · Ready"
if [ "$start_server" -eq 0 ]; then
  echo "Setup complete. Start anytime with: bash start.sh"
  exit 0
fi

url="http://127.0.0.1:${port}"
echo "Starting SpeakReady at ${url} ..."
if [ "$open_browser" -eq 1 ]; then
  if [ "$(uname -s)" = "Darwin" ]; then
    (sleep 1 && open "$url") >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null; then
    (sleep 1 && xdg-open "$url") >/dev/null 2>&1 &
  fi
fi

PORT="$port" exec "$python_bin" server.py
