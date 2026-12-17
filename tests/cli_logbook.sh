#!/usr/bin/env bash
# solidvibes logbook: the Node tests in tests/logbook/, then the command itself against the fixtures in a
# temp HOME. Never reads ~/.claude or writes ~/.solidvibes. Without Node it skips, except in CI.
# Runs with sessions use --html, which writes the page and exits instead of serving it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
SV="$ROOT/bin/solidvibes"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
T="$(cd "$T" && pwd -P)"

fail() { echo "FAIL: $*" >&2; exit 1; }

unset CLAUDE_CONFIG_DIR
export HOME="$T/home" TMPDIR="$T/tmp" TZ=UTC SOLIDVIBES_LOGBOOK_NO_OPEN=1
mkdir -p "$HOME" "$TMPDIR"

NEEDS="Install it from nodejs.org or with \"brew install node\", then run it again."
BIN="$T/bin"
mkdir -p "$BIN"
for tool in dirname readlink sed; do ln -s "$(command -v "$tool")" "$BIN/$tool"; done
out="$(PATH="$BIN" "$BASH" "$SV" logbook 2>&1)" && fail "missing node should exit 1"
[ "$out" = "solidvibes logbook needs Node.js 22 or newer (found: none). $NEEDS" ] || fail "missing node line: $out"
printf '#!/bin/sh\necho v18.20.4\n' > "$BIN/node"
chmod +x "$BIN/node"
out="$(PATH="$BIN" "$BASH" "$SV" logbook 2>&1)" && fail "old node should exit 1"
[ "$out" = "solidvibes logbook needs Node.js 22 or newer (found: 18). $NEEDS" ] || fail "old node line: $out"

if ! command -v node >/dev/null 2>&1; then
  [ -z "${CI:-}" ] || fail "node is required in CI"
  echo "node absent: logbook tests skipped"
  exit 0
fi

for f in "$ROOT"/lib/logbook/*.mjs; do node --check "$f"; done
node --test "$ROOT"/tests/logbook/*.test.mjs > "$T/node-test.log" 2>&1 || { cat "$T/node-test.log" >&2; fail "node tests"; }

if grep -nE "node:(https|net|dgram|dns)|http\.(request|get)\b|fetch\(" "$ROOT"/lib/logbook/*.mjs; then
  fail "the logbook must not reach the network"
fi

out="$("$SV" logbook 2>&1)" || fail "no transcripts should exit 0: $out"
printf '%s' "$out" | grep -qF "No Claude Code sessions found in ~/.claude/projects." || fail "no transcripts line: $out"

out="$("$SV" logbook --nope 2>&1)" && fail "unknown option should exit 1"
printf '%s' "$out" | grep -qF "usage: solidvibes logbook [--rebuild] [--html <file>]" || fail "usage line: $out"

PAGE="$T/logbook.html"
rm -rf "$HOME/.solidvibes"
mkdir -p "$HOME/.claude"
cp -R "$ROOT/tests/fixtures/logbook/projects" "$HOME/.claude/projects"
tree_sum() { (cd "$HOME/.claude" && find . -exec ls -ld {} + && find . -type f -exec cksum {} +) | sort | cksum; }
touch -t 202001010000 "$HOME/.claude/projects"
before="$(tree_sum)"
stamp="$(ls -ld "$HOME/.claude/projects" | awk '{ print $6, $7, $8 }')"

out="$("$SV" logbook --html "$PAGE")" || fail "first run: $out"
printf '%s\n' "$out" | grep -qF "First run: reading all of Claude Code's history once" || fail "first run line: $out"
printf '%s\n' "$out" | grep -qE "^Logbook updated in [0-9.]+ s: 3 transcripts had 38 new lines \(1 unreadable\)\.$" || fail "update line: $out"
printf '%s\n' "$out" | grep -qF "Kept: 2 sessions since 2 Nov 2026, 7 of your prompts. Last 7 days:" || fail "kept line: $out"
printf '%s\n' "$out" | grep -qE "Last 7 days: .+ Claude \(.+ with helpers\), .+ you, " || fail "agent time in the kept line: $out"
printf '%s' "$out" | grep -qF "settings screen" && fail "prompt text printed"
printf '%s\n' "$out" | grep -qxF "Wrote $PAGE (numbers only, no prompts)." || fail "--html line: $out"
[ "$(ls -l "$PAGE" | cut -c1-10)" = "-rw-------" ] || fail "--html file mode: $(ls -l "$PAGE" | cut -c1-10)"
grep -qF "settings screen" "$PAGE" && fail "prompt text in the --html file"
grep -qF "connect-src 'none'" "$PAGE" || fail "--html file allows requests"
grep -qE "https?://" "$PAGE" && fail "--html file has an outside URL"

out="$("$SV" logbook --html 2>&1)" && fail "--html without a file should exit 1"
printf '%s' "$out" | grep -qF -- "--html needs a file name" || fail "--html usage: $out"

out="$("$SV" logbook --html "$PAGE")" || fail "second run: $out"
printf '%s\n' "$out" | grep -qE "^Logbook updated in [0-9.]+ s: 0 transcripts had 0 new lines \(0 unreadable\)\.$" || fail "second run line: $out"
printf '%s' "$out" | grep -qF "First run" && fail "second run is not a first run: $out"

out="$("$SV" logbook --rebuild --html "$PAGE")" || fail "rebuild: $out"
printf '%s\n' "$out" | grep -qxF "Rebuilt from 3 transcripts." || fail "rebuild line: $out"
[ "$(tree_sum)" = "$before" ] || fail "something under ~/.claude changed"
rm "$HOME/.claude/projects/-home-user-projects-example-app/00000000-0000-0000-0000-000000000002.jsonl"
out="$("$SV" logbook --rebuild --html "$PAGE")" || fail "rebuild with one gone: $out"
printf '%s\n' "$out" | grep -qxF "Rebuilt from 2 transcripts; 1 session whose transcripts are gone was kept as it was, counted by the older rules." \
  || fail "rebuild kept line: $out"
cp "$ROOT/tests/fixtures/logbook/projects/-home-user-projects-example-app/00000000-0000-0000-0000-000000000002.jsonl" \
  "$HOME/.claude/projects/-home-user-projects-example-app/"
before="$(tree_sum)"

printf '{"version":1,"parser":0}' > "$HOME/.solidvibes/logbook/state.json"
out="$("$SV" logbook --html "$PAGE")" || fail "parser bump: $out"
printf '%s\n' "$out" | grep -qxF "The counting rules changed, so every transcript was read again." || fail "parser bump line: $out"

[ "$(tree_sum)" = "$before" ] || fail "something under ~/.claude changed"
[ "$(ls -ld "$HOME/.claude/projects" | awk '{ print $6, $7, $8 }')" = "$stamp" ] || fail "~/.claude/projects was written"

perm() { ls -ld "$1" | cut -c1-10; }
[ "$(perm "$HOME/.solidvibes/logbook")" = "drwx------" ] || fail "store folder mode: $(perm "$HOME/.solidvibes/logbook")"
while IFS= read -r f; do
  [ "$(perm "$f")" = "-rw-------" ] || fail "file mode $(perm "$f"): ${f#"$HOME"/}"
done < <(find "$HOME/.solidvibes/logbook" -type f)
while IFS= read -r d; do
  [ "$(perm "$d")" = "drwx------" ] || fail "folder mode $(perm "$d"): ${d#"$HOME"/}"
done < <(find "$HOME/.solidvibes/logbook" -type d)
[ ! -e "$HOME/.solidvibes/logbook/lock" ] || fail "lock left behind"

mv "$HOME/.claude/projects" "$T/config-projects"
mkdir -p "$T/config"
mv "$T/config-projects" "$T/config/projects"
rm -rf "$HOME/.solidvibes"
out="$(CLAUDE_CONFIG_DIR="$T/config" "$SV" logbook --html "$PAGE")" || fail "CLAUDE_CONFIG_DIR: $out"
printf '%s\n' "$out" | grep -qE "3 transcripts had 38 new lines" || fail "CLAUDE_CONFIG_DIR not read: $out"

echo "cli_logbook: ok"
