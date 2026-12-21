#!/usr/bin/env bash
# usage: WORK=<dir> COMMIT=<sha> run-all.sh   -> output/<variant>.txt: the [f12-*] lines of each run
set -u
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$here/output"
for v in "a-root" "a-mem" "a-mem tsconfig" "a-untitled" "a-ws" "b" "b tsconfig" "b-mem" "ws-control" "ws-control tsconfig"; do
  n="$(echo "$v" | tr ' ' '-')"
  "$here/run.sh" $v > "$WORK/run-$n.log" 2>&1
  # keep the original order, drop the duplicated "%c INFO" console echoes;
  # an em dash of the hover text is written as \u2014 (the repository's prose check bans the character)
  sed 's/\x1b\[[0-9;]*m//g' "$WORK/run-$n.log" | grep -E '^\[f12-|^exit ' | sed 's/\xe2\x80\x94/\\u2014/g' > "$here/output/$n.txt"
  echo "$n: $(grep -c . "$here/output/$n.txt") lines"
done
