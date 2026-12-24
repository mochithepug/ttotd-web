#!/bin/zsh
# Every drill and every Boss-mode fight in several styles, 5 at a time (about a minute); the lines to look at.
#   TTOTD_DIR=<game folder> npm run -s scan:modes
out=${OUT:-$(mktemp -d)}
bot() { MAX=${MAX:-14000} node --experimental-transform-types --disable-warning=ExperimentalWarning tools/mode-bot.ts "$@" >| $out/$1-$2-$3-${4:-0}.txt 2>&1; }
if [[ $1 == --one ]]; then shift; bot "$@"; exit; fi
export OUT=$out
{
  for b in 25 9 21 11 15 13 5 17 19 1 7 23 3; do for s in good mid slow wrong none; do echo drill $b $s; done; done
  echo drill 17 civ
  for b in 0 1 2 3 4 5 6 7 8; do for s in good slow wrong none; do echo boss $b $s; done; echo boss $b mid 4; done
} | xargs -P 5 -L 1 $0 --one
cat $out/*.txt
