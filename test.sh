#!/usr/bin/env bash
# Run the server and client test suites from anywhere in the repo.
#
# Usage:
#   ./test.sh                 run every test
#   ./test.sh -t "join"       extra arguments are passed to Vitest in both packages
#
# Exits 0 when every suite passes and 1 when any fails.

set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGES=(server client)
results=()
failed=0

for pkg in "${PACKAGES[@]}"; do
	dir="$ROOT/$pkg"
	echo
	echo "==> $pkg"

	if [ ! -d "$dir/node_modules" ]; then
		echo "    node_modules missing, running npm install..."
		if ! (cd "$dir" && npm install); then
			results+=("$pkg: FAILED (npm install)")
			failed=1
			continue
		fi
	fi

	# ${1+"$@"} keeps `set -u` happy with no arguments on macOS's Bash 3.2
	if (cd "$dir" && npm test -- ${1+"$@"}); then
		results+=("$pkg: passed")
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
