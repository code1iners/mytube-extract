#!/usr/bin/env sh

set -eu

fail() {
  printf 'runtime dependency check failed: %s\n' "$1" >&2
  exit 1
}

print_check() {
  printf '%s: %s\n' "$1" "$2"
}

NODE_VERSION="$(node --version 2>/dev/null)" || fail 'node executable is not available'
print_check 'node' "$NODE_VERSION"

if [ -n "${EXPECTED_NODE_MAJOR:-}" ]; then
  case "$NODE_VERSION" in
    "v${EXPECTED_NODE_MAJOR}."*) ;;
    *) fail "expected Node.js major ${EXPECTED_NODE_MAJOR}, got ${NODE_VERSION}" ;;
  esac
fi
