#!/bin/sh
# Plays every stage in several styles with tools/play-bot.ts (5 at a time, about 2 minutes) and prints what it noticed.
# Run: TTOTD_DIR=<game folder> npm run -s scan [style ...]      styles: good late scenery slow noscenery none
: "${TTOTD_DIR:?set TTOTD_DIR to the game folder}"
cd "$(dirname "$0")/.." || exit 1
OUT=$(mktemp -d)
[ $# -gt 0 ] || set -- good late scenery slow noscenery
for s in "$@"; do for n in 2 4 6 3 1 5; do echo "$n $s"; done; done |
  OUT=$OUT xargs -P 5 -L 1 sh -c 'node --experimental-transform-types --disable-warning=ExperimentalWarning tools/play-bot.ts $0 $1 > "$OUT/$1-$0.txt" 2>&1'
for f in "$OUT"/*.txt; do grep -v '^  words\|^  edges\|^  missed' "$f" | cut -c1-240; done
rm -r "$OUT"
