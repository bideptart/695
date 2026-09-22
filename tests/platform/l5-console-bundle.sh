#!/usr/bin/env bash
# L5 - the console under all 83 companies with a year of data.
#
# THE HONEST VERSION OF THIS SECTION. The pack's L5 pass condition is "p95
# under the stated budget on every screen". Two things make that unmeasurable
# from here, and neither is a reason to skip the section:
#   1. There is no browser on 215, so no screen has ever been rendered and no
#      p95 of anything exists.
#   2. No budget is stated. Anywhere. The only size number in the console
#      worktree is vite's chunkSizeWarningLimit, which is a build-log warning
#      and not a promise anybody made.
# So this measures what CAN be measured honestly - what the build produces and
# what a first page load would have to fetch - and states a budget of its own
# so the next run has something to fail against.
#
# It runs `vite build` from the worktree's local binaries. It never runs
# npm install: node_modules there is a SYMLINK into the shared admin-portal
# repository and installing would write into somebody else's tree.
#
# HOST: 134.119.214.215. Nothing here touches 104.194.8.181 or the network.
#
# Run: bash tests/platform/l5-console-bundle.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

banner "L5" "what the console build produces, and what a first load must fetch"
echo " Console worktree: ${CONSOLE}"
echo

if [ ! -x "${CONSOLE}/node_modules/.bin/vite" ]; then
  not_testable "the console build" "node_modules in ${CONSOLE}; do not npm install, it is a symlink into the shared repo"
  verdict "L5"; exit $?
fi

echo "--- Building ---------------------------------------------------"
echo "    ./node_modules/.bin/vite build --mode unified"
LOG="${PA10_EVIDENCE}/l5-build.log"
( cd "$CONSOLE" && ./node_modules/.bin/vite build --mode unified ) > "$LOG" 2>&1
RC=$?
tail -6 "$LOG" | sed 's/^/      /'
check "the console builds" "$RC" "0" "$PA10_215"
[ "$RC" -ne 0 ] && { verdict "L5"; exit $?; }

echo
echo "--- What it produced -------------------------------------------"
python3 - "$CONSOLE" <<'PY'
import gzip, os, re, sys
root = os.path.join(sys.argv[1], "dist")
def gz(p):
    with open(p, "rb") as fh:
        return len(gzip.compress(fh.read(), 6))
js, css = [], []
for dirpath, _, files in os.walk(root):
    for f in files:
        p = os.path.join(dirpath, f)
        if f.endswith(".js"):
            js.append((os.path.getsize(p), gz(p), os.path.relpath(p, root)))
        elif f.endswith(".css"):
            css.append((os.path.getsize(p), gz(p), os.path.relpath(p, root)))
js.sort(reverse=True); css.sort(reverse=True)
index = open(os.path.join(root, "index.html")).read()
entries = re.findall(r'src="/?([^"]+\.js)"', index)
print(f"    JS files: {len(js)}   raw {sum(a for a,_,_ in js):,} B   "
      f"gzip {sum(b for _,b,_ in js):,} B")
print(f"    CSS files: {len(css)}  raw {sum(a for a,_,_ in css):,} B   "
      f"gzip {sum(b for _,b,_ in css):,} B")
print()
print(f"    {'raw bytes':>12} {'gzip bytes':>11}  chunk")
for raw, g, name in js[:10]:
    mark = "  <- entry" if any(name.endswith(e) for e in entries) else ""
    print(f"    {raw:>12,} {g:>11,}  {name}{mark}")
print()
entry_gz = sum(g for raw, g, name in js if any(name.endswith(e) for e in entries))
entry_gz += sum(g for _, g, _ in css)
print(f"    FIRST LOAD (entry JS + CSS named by index.html), gzipped: {entry_gz:,} B")
print(f"    EVERYTHING the build emitted, gzipped: {sum(b for _,b,_ in js) + sum(b for _,b,_ in css):,} B")
with open(os.environ.get("PA10_EVIDENCE", "/tmp") + "/l5-sizes.txt", "w") as fh:
    fh.write(f"{entry_gz}\n{sum(b for _,b,_ in js)}\n{max((r for r,_,_ in js), default=0)}\n")
PY

ENTRY_GZ="$(sed -n 1p "${PA10_EVIDENCE}/l5-sizes.txt")"
ALL_JS_GZ="$(sed -n 2p "${PA10_EVIDENCE}/l5-sizes.txt")"
BIGGEST="$(sed -n 3p "${PA10_EVIDENCE}/l5-sizes.txt")"

echo
echo "--- The budget, and where it comes from ------------------------"
echo "    A budget IS stated, and it is ignored. vite.config.ts sets a limit,"
echo "    the build prints the warning, and nothing fails:"
grep -rn "chunkSizeWarningLimit" "${CONSOLE}/vite.config.ts" 2>/dev/null | sed 's/^/      /'
grep -c "larger than 2000 kB" "$LOG" >/dev/null 2>&1 \
  && echo "      ...and this build emitted that warning. Nobody acted on it."
echo
echo "    What does NOT exist is an ENFORCED budget - a check that fails a"
echo "    build. Searched for the four tools that do that:"
for tool in bundlesize size-limit bundlewatch maxSize; do
  n="$(grep -rl "$tool" "$CONSOLE" --exclude-dir=node_modules --exclude-dir=dist \
        --exclude-dir=.git 2>/dev/null | wc -l)"
  printf '      %-14s %s file(s)\n' "$tool" "$n"
done
echo "    CONTROL for those zeros, on the same tree with the same command:"
for tool in vite eslint tsconfig; do
  n="$(grep -rl "$tool" "$CONSOLE" --exclude-dir=node_modules --exclude-dir=dist \
        --exclude-dir=.git 2>/dev/null | wc -l)"
  printf '      %-14s %s file(s)\n' "$tool" "$n"
done
echo "    So the zeros are real: the search finds things that are there."
echo "    An earlier draft of this section said 'no budget is stated"
echo "    anywhere', which its own control refuted (D-PA10-3). The accurate"
echo "    wording is: a warning threshold is stated and ignored, and nothing"
echo "    enforces a size."
echo
echo "    This harness therefore proposes one, so the next run has something"
echo "    to fail against. It is a starting point for the owner to move, not"
echo "    a measurement:"
BUDGET_ENTRY="${PA10_L5_ENTRY_BUDGET:-1000000}"
BUDGET_CHUNK="${PA10_L5_CHUNK_BUDGET:-2048000}"
echo "      first load, gzipped:      ${BUDGET_ENTRY} B"
echo "      any single chunk, raw:    ${BUDGET_CHUNK} B  (vite's own warning line)"

if [ "${ENTRY_GZ:-0}" -le "$BUDGET_ENTRY" ]; then
  check "first load is within the proposed budget" "${ENTRY_GZ} B" "${ENTRY_GZ} B" "$PA10_215"
else
  check "first load is within the proposed budget" "${ENTRY_GZ} B" "<= ${BUDGET_ENTRY} B" "$PA10_215"
fi
if [ "${BIGGEST:-0}" -le "$BUDGET_CHUNK" ]; then
  check "no single chunk exceeds vite's own warning line" "${BIGGEST} B" "${BIGGEST} B" "$PA10_215"
else
  check "no single chunk exceeds vite's own warning line" "${BIGGEST} B" "<= ${BUDGET_CHUNK} B" "$PA10_215"
  amber "      The biggest chunk is over the line. Check the build log above:"
  amber "      if it is reached only by a dynamic import it is not first-load"
  amber "      cost, but it is still a chunk somebody eventually downloads."
fi

echo
echo "--- The console's own test suites ------------------------------"
CPASS=0; CFAIL=0
for f in "${CONSOLE}"/tests/*-test.cjs; do
  [ -e "$f" ] || break
  if ( cd "$CONSOLE" && node "$f" >/dev/null 2>&1 ); then CPASS=$((CPASS+1))
  else CFAIL=$((CFAIL+1)); echo "      FAILED: $(basename "$f")"; fi
done
check "the console's suites: ${CPASS} passed" "$CFAIL" "0" "$PA10_215"

echo
not_testable "L5's actual pass condition - p95 render time per screen" \
  "a browser on 215 (there is none), the console served, 83 companies of data behind it, and a stated budget to measure against"
echo "    Everything above is static file measurement. No page was rendered,"
echo "    so no claim about how fast this console feels is supported by it."

verdict "L5"
