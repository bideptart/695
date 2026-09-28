# CREDENTIAL_GATE_V1 — a control on `build-portals.sh`, 104.131.68.96

**Status: PREPARED. NOT APPLIED.** Written 28 Sep 2026 by the Section 7 (Cloud
PBX / WebRTC) session, at the orchestrator's instruction, after an audit found
the credential leak below. Proven against copies only — the live script on
`104.131.68.96` (`/root/build-portals.sh`) is untouched, and nothing under
`/var/www` was touched.

## The problem this closes

`/root/build-portals.sh` on `104.131.68.96` builds `admin-unified` and
`web-portal` and swaps the result into `/var/www/*/dist` with **no check that
the new build is actually safe to publish.** An audit on 28 Sep found the
served `web-portal` bundle (`/var/www/web-portal/dist/assets/index-BTw5POW0.js`)
still contains the literal string `tokentokentoken` — a debug line
(`console.log(token, 'tokentokentoken')`) that prints the session token to
every browser's console. A fix for it exists (commits `b79ff5f`, `bd4c2ce`,
`814f62d` on the **215** checkout at `/home/ucaas/UCAAS/mcm-repos/web-portal`)
but the script builds a *different* checkout on `104` that doesn't have it —
see the audit note this folder's commit message links to. **Even once that is
sorted out, nothing stops the same class of bug shipping again silently.**
This patch is that check.

## What it does

Adds one function, `credential_scan()`, and one call site. After a build
succeeds and is copied to `$dst.new` (still a staging copy, not yet live), the
scan runs on it. If a known-bad marker is found:

- the swap into `$dst` **does not happen** — the previous, already-live
  version is left exactly as it was;
- the rejected build is **kept**, at `$dst.new`, for a person to look at —
  never silently deleted;
- the file and the marker are named in `/root/build-portals.log`.

If nothing is found, the script behaves exactly as it did before: same swap,
same `dst.old-<timestamp>` backup of the previous version.

**Scope, stated honestly:** `CREDENTIAL_MARKERS` holds one entry today,
`tokentokentoken` — the literal string of the confirmed incident. This is a
signature check for named incidents, not a general secret scanner. A clean
result means "none of the markers on this list are present," not "this bundle
has no credential leak." Add to the list only when a real leak has been found
and named, the same discipline the rest of `backend-patches/` uses.

## Files

| File | Purpose |
|---|---|
| `build-portals.sh.NEW` | The full replacement script. Diff against the live one before applying — see below. |
| `apply-credential-gate.sh` | Backs up the live script by name, installs the new one, checks its syntax. Refuses if the live script already carries the `CREDENTIAL_GATE_V1` marker (already applied) or doesn't exist (wrong host). Builds nothing, touches nothing under `/var/www`. |
| `rollback-credential-gate.sh` | Takes the exact backup path `apply-credential-gate.sh` printed and restores it. Does not guess the backup name. |

## The diff against the live script

```diff
--- /root/build-portals.sh   (104.131.68.96, live 28 Sep 2026)
+++ build-portals.sh.NEW
@@ -1,5 +1,11 @@
 #!/bin/bash
 # Build the two static front-ends nginx serves but that were never on this box:
 # admin-unified (the admin console) and ucaas2 (web-portal).
+#
+# CREDENTIAL_GATE_V1 - added 28 Sep 2026. Before a fresh build replaces what is
+# live, it is scanned for known credential-leak markers. A hit refuses the
+# swap and leaves the previous dist exactly as it was - see README.md in this
+# folder for why, and for the proof this refuses on the artefact it was
+# written against.
 exec > /root/build-portals.log 2>&1
 echo "=== started $(date -u +%FT%TZ) ==="

+# Known-bad markers found live and named, one at a time. This is a signature
+# check for confirmed incidents, not a general secret scanner - do not read a
+# clean result here as "no credentials leak anywhere in the bundle".
+CREDENTIAL_MARKERS=(
+  'tokentokentoken'   # session token printed raw to the console - confirmed live 28 Sep 2026, web-portal
+)
+
+credential_scan () {  # $1 = directory to scan
+  local dir="$1" marker matches found=0
+  for marker in "${CREDENTIAL_MARKERS[@]}"; do
+    matches=$(grep -rl -- "$marker" "$dir" 2>/dev/null)
+    if [ -n "$matches" ]; then
+      echo "  CREDENTIAL GATE: '$marker' found in the new build - refusing to publish"
+      echo "$matches" | sed 's/^/    /'
+      found=1
+    fi
+  done
+  return $found
+}
+
 build () {  # source dir, target dir, build command
   local src="$1" dst="$2" cmd="$3"
   echo "--- $(basename $src) -> $dst ---"
   [ -d "$src" ] || { echo "  no source"; return; }
   cd "$src"
   [ -d node_modules ] || npm install --no-audit --no-fund --silent >/dev/null 2>&1
   if eval "$cmd" >/dev/null 2>&1 && [ -d dist ]; then
     mkdir -p "$(dirname $dst)"
     rm -rf "$dst.new"; cp -a dist "$dst.new"
+    if ! credential_scan "$dst.new"; then
+      echo "  BUILD REFUSED - $dst left unchanged. The rejected build is kept at $dst.new for inspection, not deleted."
+      return
+    fi
     [ -d "$dst" ] && mv "$dst" "$dst.old-$(date +%s)"
     mv "$dst.new" "$dst"
     echo "  built and installed ($(find $dst -type f | wc -l) files)"
```

Everything else — the node_modules skip-if-present install, the two `build`
call sites, the admin-portal "unified mode" note — is **unchanged on purpose**.
This patch is scoped to one control, not a rewrite. The install-skip and the
canonical-checkout question are separate, open items; do not fold them in here.

## Proof — run 28 Sep 2026 against copies, on `104.131.68.96`, nothing live touched

**Control pair on the real, currently-served artefact** (`/root/patches-staged/build-portals-credential-gate-proof/`, a scratch copy, not `/var/www`):

```
$ cp -a /var/www/web-portal/dist  .../bad-copy      # the actual live bundle, known bad
$ cp -a .../bad-copy .../clean-copy
$ sed -i 's/tokentokentoken/[[removed-for-proof]]/g' .../clean-copy/assets/index-BTw5POW0.js

=== control 1: against the known-bad copy (must refuse) ===
  CREDENTIAL GATE: 'tokentokentoken' found in the new build - refusing to publish
    .../bad-copy/assets/index-BTw5POW0.js
exit code: 1

=== control 2: against the stripped clean copy (must pass) ===
exit code: 0
```

**Integration test of the whole `build()` function**, with fake `src`/`dst`
directories so no real path was touched:

```
TEST A — a bad build must not overwrite a previous good dist
  CREDENTIAL GATE: 'tokentokentoken' found in the new build - refusing to publish
    .../fake-integration/dst-bad.new/app.js
  BUILD REFUSED - .../dst-bad left unchanged. The rejected build is kept at .../dst-bad.new for inspection.
dst-bad/app.js afterwards: "PREVIOUS GOOD DIST - must survive a refused build"   <- unchanged, confirmed
dst-bad.new/app.js:        "tokentokentoken leak"                                <- kept, not deleted, confirmed

TEST B — a clean build must still swap in normally
  built and installed (1 files)
dst-good/app.js afterwards: "clean bundle"                                       <- the new content, confirmed
dst-good.old-<timestamp>/   exists, holds the previous content                  <- old backup still made, confirmed
```

Both controls behaved exactly as designed: refuses and preserves the old
version when the marker is present, passes through unchanged behaviour
(including the existing `.old-<timestamp>` backup) when it is not.

## Applying it (not done — needs the owner's or the orchestrator's go)

```bash
ssh mcm-backend-new
bash /path/to/backend-patches/build-portals/apply-credential-gate.sh
```

It will print the exact backup path. To roll back:

```bash
bash rollback-credential-gate.sh /root/build-portals.sh.bak-credential-gate-<STAMP>
```

## What this does NOT fix

- It does not make `build-portals.sh` build the checkout that actually has the
  fix (`215:/home/ucaas/UCAAS/mcm-repos/web-portal`) — that is the
  canonical-checkout decision, still open.
- It does not add a lockfile or change `npm install` to `npm ci` — the
  install-skip-if-present fault is still there.
- It does not remove `tokentokentoken` from what's live today — that needs a
  successful build from the fixed checkout, through whichever path is decided,
  landing on `104`.

This closes exactly one gap: **the next bad build, from any cause, will not
silently go live.**
