# solidvibes logbook [--rebuild] [--html <file>]
#   What Claude Code did on this computer. Reads ~/.claude/projects (or $CLAUDE_CONFIG_DIR/projects)
#   read-only into its own store in ~/.solidvibes/logbook. The one command that needs Node.js 22+
#   (docs/decisions/2026-12-03-logbook-needs-node.md); the logic is in lib/logbook/.

cli_logbook() {
  local version major
  version="none"
  if command -v node >/dev/null 2>&1; then
    version="$(node --version 2>/dev/null || true)"
    version="${version#v}"
    [ -n "$version" ] || version="unknown"
  fi
  major="${version%%.*}"
  case "$major" in
    ""|*[!0-9]*) major=0 ;;
  esac
  if [ "$major" -lt 22 ]; then
    [ "$version" = none ] || version="${version%%.*}"
    echo "solidvibes logbook needs Node.js 22 or newer (found: $version). Install it from nodejs.org or with \"brew install node\", then run it again." >&2
    return 1
  fi
  exec node "$SOLIDVIBES_ROOT/lib/logbook/main.mjs" "$@"
}
