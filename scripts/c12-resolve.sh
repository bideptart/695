#!/bin/bash
# Resolve "Cannot find module" errors automatically, one build at a time.
#
# For each module the compiler cannot find, take the compiled JavaScript that
# already runs in production and write a .d.ts describing its exports. The
# implementation is never rewritten - only declared - so proven code is kept
# exactly as it is.
#
#   ./c12-resolve.sh          one pass
#   ./c12-resolve.sh 6        up to six passes, stopping when it stops helping
set -uo pipefail
W=/root/wt-c12-recover
DIST=/var/www/prod/default-api/dist
LOG=/tmp/c12-build.log
MAX=${1:-1}

pass=0
while [ "$pass" -lt "$MAX" ]; do
  pass=$((pass+1))
  echo "=== pass $pass ==="

  cd "$W" || exit 1
  npm run build >"$LOG" 2>&1 && { echo "  BUILD OK"; find dist -iname '*c12*' | sed 's/^/    /'; exit 0; }

  before=$(grep -c 'error TS' "$LOG")
  mapfile -t mods < <(grep -ohE "Cannot find module '[^']+'" "$LOG" \
      | sed -E "s/Cannot find module '//; s/'$//; s|^@/||; s|^\./||; s|^\.\./||" | sort -u)

  if [ "${#mods[@]}" -eq 0 ]; then
    echo "  $before error(s) left, none of them a missing module:"
    grep -E 'error TS' "$LOG" | sed -E 's|^.*/src/|    src/|' | cut -c1-120 | sort -u | head -12
    exit 1
  fi

  added=0
  for m in "${mods[@]}"; do
    js=$(find "$DIST" -path "*/${m}.js" ! -name '*.bak*' 2>/dev/null | head -1)
    if [ -z "$js" ]; then
      echo "    $m - NOT in dist either, needs writing by hand"
      continue
    fi
    out="$W/src/$m.d.ts"
    mkdir -p "$(dirname "$out")"
    {
      echo "// Declaration only. The implementation is the compiled JavaScript already"
      echo "// running in production; its TypeScript was lost with server 181."
      grep -ohE 'exports\.[A-Za-z_][A-Za-z0-9_]* =' "$js" | sed 's/exports\.//;s/ =//' | sort -u | while read -r n; do
        [ "$n" = default ] && continue
        case "$n" in [a-z]*) echo "export declare function $n(...args: any[]): any;";;
                     *)      echo "export declare const $n: any;";; esac
      done
      if grep -q 'exports\.default =' "$js"; then
        echo "declare const _default: any;"; echo "export default _default;"
      fi
    } > "$out"
    echo "    declared $m ($(stat -c%s "$js") bytes of compiled JS)"
    added=$((added+1))
  done

  [ "$added" -eq 0 ] && { echo "  nothing more can be resolved automatically"; exit 1; }
done
echo "=== stopped after $MAX pass(es); run again to continue ==="
