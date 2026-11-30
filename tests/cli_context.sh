#!/usr/bin/env bash
# solidvibes context --hook: silent without a manifest, under 400k, with no transcript, and for a
# sub-agent's answer; one note at 400k or more, a firmer one at 600k, from the last main-thread answer; always exits 0.
set -euo pipefail

SV="$(cd "$(dirname "$0")/.." && pwd -P)/bin/solidvibes"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

P="$T/project"
mkdir -p "$P/.solidvibes"
TR="$T/session.jsonl"
answer() { # <cache_read> [sidechain]
  printf '{"type":"assistant","isSidechain":%s,"message":{"usage":{"input_tokens":5,"cache_creation_input_tokens":1000,"cache_read_input_tokens":%s,"output_tokens":300}}}\n' "${2:-false}" "$1"
}
hook() { printf '{"session_id":"s","transcript_path":"%s","prompt":"hi"}' "$TR" | CLAUDE_PROJECT_DIR="$P" "$SV" context --hook; }

{ echo '{"type":"user","message":{"content":"hi"}}'; answer 450000; } > "$TR"
[ -z "$(hook)" ] || fail "no manifest should be silent"

echo '{}' > "$P/.solidvibes/manifest.json"
out="$(hook)"
printf '%s' "$out" | grep -q "about 451k tokens" || fail "450k should nudge: $out"
[ "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" = 1 ] || fail "one line only: $out"

answer 650000 >> "$TR"
out="$(hook)"
printf '%s' "$out" | grep -q "past 600k" || fail "650k should ask plainly: $out"
printf '%s' "$out" | grep -q "suggest a fresh start" && fail "650k should not also nudge: $out"

answer 100000 >> "$TR"
[ -z "$(hook)" ] || fail "the last answer is under 400k"

answer 500000 true >> "$TR"
[ -z "$(hook)" ] || fail "a sub-agent's answer should not count"

rm "$TR"
[ -z "$(hook)" ] || fail "missing transcript should be silent"
printf 'not json' | CLAUDE_PROJECT_DIR="$P" "$SV" context --hook >/dev/null || fail "bad input should exit 0"

echo ok
