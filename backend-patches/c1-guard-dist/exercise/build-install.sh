#!/usr/bin/env bash
# Transpile the NEW modules, one file at a time, into install/ mirroring the
# live dist layout. Installing is then a copy, never a hand step.
#
# PER FILE, NOT BUNDLED, on purpose. The live dist is a tree of CommonJS
# modules that require each other by relative path. A bundle would inline
# AuthController's half of the world into one file and diverge from the
# deployed layout the moment anything else on 181 is patched.
#
# THE PATH ALIAS. The source says `@/models/QueueModel`. tsc does not rewrite
# that in its emit and the live dist has no module-alias runtime, so a file
# left as tsc emitted it throws MODULE_NOT_FOUND on load. esbuild is given the
# alias explicitly and the result is checked below: `@/` must not survive.
#
# Usage: bash build-install.sh <path-to-default-api-source-checkout>
# Exit codes are taken from the command, never through a pipe.

set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$(cd "$HERE/.." && pwd)"
SRC="${1:-}"
REPO="$(cd "$PKG/../.." && pwd)"
ESBUILD="$REPO/node_modules/.bin/esbuild"

if [ -z "$SRC" ] || [ ! -d "$SRC/src" ]; then
    echo "usage: bash build-install.sh <default-api checkout at 81d5cd9 or later>"
    exit 2
fi
if [ ! -x "$ESBUILD" ]; then
    echo "REFUSED: no esbuild at $ESBUILD"
    exit 2
fi

OUT="$PKG/install"
mkdir -p "$OUT/services"

build_one() { # build_one <src-rel.ts> <out-rel.js>
    local from="$SRC/$1" to="$OUT/$2"
    if [ ! -f "$from" ]; then echo "REFUSED: no $from"; return 1; fi
    mkdir -p "$(dirname "$to")"
    "$ESBUILD" "$from" \
        --platform=node --format=cjs --target=es2017 \
        --loader:.ts=ts --bundle=false \
        --outfile="$to" > "$OUT/.esbuild.log" 2>&1
    local rc=$?
    if [ $rc -ne 0 ]; then echo "esbuild FAILED on $1 (exit $rc)"; cat "$OUT/.esbuild.log"; return $rc; fi

    # esbuild keeps the import specifier verbatim. Rewrite the alias to the
    # relative path the deployed dist actually uses, then prove none survives.
    python3 - "$to" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding="utf8").read()
text = re.sub(r'require\("@/([^"]+)"\)', lambda m: 'require("../%s")' % m.group(1), text)
if "MCM_PE5_QUEUE_DUTY_SCOPE_V1" not in text:
    text = text.replace('"use strict";', '"use strict";\n/*MCM_PE5_QUEUE_DUTY_SCOPE_V1*/', 1)
open(path, "w", encoding="utf8").write(text)
PY
    if grep -q '@/' "$to"; then
        echo "REFUSED: $2 still carries an unresolved @/ alias"
        grep -n '@/' "$to"
        return 1
    fi
    node --check "$to" > "$OUT/.nodecheck.log" 2>&1
    rc=$?
    if [ $rc -ne 0 ]; then echo "node --check FAILED on $2 (exit $rc)"; cat "$OUT/.nodecheck.log"; return $rc; fi
    echo "built  $2  $(md5sum "$to" | cut -d' ' -f1)  $(stat -c %s "$to") bytes"
}

status=0
build_one "src/services/QueueDutyScopeService.ts" "services/QueueDutyScopeService.js" || status=1
rm -f "$OUT/.esbuild.log" "$OUT/.nodecheck.log"

( cd "$OUT" && find . -type f -name '*.js' | sort | xargs md5sum > MD5SUMS )
echo "--- install/MD5SUMS ---"
cat "$OUT/MD5SUMS"
exit $status
