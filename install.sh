#!/usr/bin/env bash
# Install dependencies for the server and client from anywhere in the repo.
#
# Usage:
#   ./install.sh          npm install in both packages
#   ./install.sh --ci     npm ci instead: a clean, exact install from the lockfiles
#                         (deletes node_modules first; use in CI or to fix a broken install)
#
# Exits 0 when every install succeeds and 1 when any fails.

set -u

usage() {
	echo "Usage: $0 [--ci]" >&2
	exit 1
}

npm_cmd="install"
while [ $# -gt 0 ]; do
	case "$1" in
		--ci) npm_cmd="ci" ;;
		-h|--help) usage ;;
		*) echo "Unknown option: $1" >&2; usage ;;
	esac
	shift
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGES=(server client)
results=()
failed=0

for pkg in "${PACKAGES[@]}"; do
	echo
	echo "==> $pkg: npm $npm_cmd"

	if (cd "$ROOT/$pkg" && npm "$npm_cmd"); then
		results+=("$pkg: installed")
	else
		results+=("$pkg: FAILED")
		failed=1
	fi
done

echo
echo "==> Summary"
for line in "${results[@]}"; do
	echo "    $line"
done

exit "$failed"
