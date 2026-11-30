# solidvibes context --hook
#   For the UserPromptSubmit hook. Reads the hook JSON on stdin, takes transcript_path, and sums the
#   last main-thread answer's input_tokens + cache_creation_input_tokens + cache_read_input_tokens.
#   At CONTEXT_NUDGE tokens or more, prints one note for the AI to suggest a fresh start once; at
#   CONTEXT_PUSH or more, a firmer note to ask for it plainly, with why.
#   Silent unless $CLAUDE_PROJECT_DIR (default: .) has .solidvibes/manifest.json. Always exits 0.

CONTEXT_NUDGE=400000
CONTEXT_PUSH=600000

context_num() { # <line> <key>
  printf '%s' "$1" | sed -nE 's/.*"'"$2"'"[[:space:]]*:[[:space:]]*([0-9]+).*/\1/p'
}

cli_context() {
  [ "${1:-}" = --hook ] || { echo "usage: solidvibes context --hook" >&2; return 1; }
  local input transcript line used k n
  input="$(cat)"
  [ -f "${CLAUDE_PROJECT_DIR:-.}/.solidvibes/manifest.json" ] || return 0
  transcript="$(printf '%s' "$input" | tr -d '\n\r' | sed -nE 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)".*/\1/p')"
  [ -f "$transcript" ] || return 0
  line="$(tail -n 500 "$transcript" | grep '"type":"assistant"' | grep '"usage"' | grep -v '"isSidechain":true' | tail -n 1)" || true
  [ -n "$line" ] || return 0
  used=0
  for k in input_tokens cache_creation_input_tokens cache_read_input_tokens; do
    n="$(context_num "$line" "$k")"
    used=$((used + ${n:-0}))
  done
  [ "$used" -ge "$CONTEXT_NUDGE" ] || return 0
  if [ "$used" -ge "$CONTEXT_PUSH" ]; then
    echo "Solid Vibes: this conversation holds about $((used / 1000))k tokens, past 600k. At this size answers get slower, cost more per message and miss earlier details. At the start of your reply, ask the owner plainly to start fresh now, with that reason in one sentence: say bye so nothing is lost, then hello in a new chat. Finish what they asked first only if it is one quick step."
    return 0
  fi
  echo "Solid Vibes: this conversation holds about $((used / 1000))k tokens. Once, in one line at the end of your reply, suggest a fresh start: say bye and start a new chat with hello, or /compact. Skip it if you already suggested it in this conversation."
}
