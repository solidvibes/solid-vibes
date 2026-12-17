#!/usr/bin/env bash
# The dream skill's extract script: its Node tests, in temp folders. Never reads the real transcripts.
# Without Node it skips, except in CI.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
fail() { echo "FAIL: $*" >&2; exit 1; }

if ! command -v node >/dev/null 2>&1; then
  [ -z "${CI:-}" ] || fail "node is required in CI"
  echo "node absent: dream tests skipped"
  exit 0
fi

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
node --check "$ROOT/skills/dream/extract-messages.mjs"
node --test "$ROOT"/tests/dream/*.test.mjs > "$T/node-test.log" 2>&1 || { cat "$T/node-test.log" >&2; fail "node tests"; }

if grep -nE "node:(https?|net|dgram|dns)|fetch\(" "$ROOT/skills/dream/extract-messages.mjs"; then
  fail "the dream extract must not reach the network"
fi
