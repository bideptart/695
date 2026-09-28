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

**A second, previously-unconfirmed leak of the same class was found while
proving the widened patterns below, in a different file of the same live
bundle:** `/var/www/web-portal/dist/assets/index-Dkn9gwCw.js` contains
`console.log("password",r)` — the meeting password, in the clear, to every
browser's console. This is the second half of what `814f62d` fixed
(`meeting-info-modal/index.tsx`), confirmed **still live today**, independent
of and in addition to the `tokentokentoken` finding. Lower severity, per that
commit's own note — the value is shown on screen anyway — but it is a second
real, currently-shipping instance of exactly the pattern this gate exists for.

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

**Scope, stated honestly:** the check is two mechanisms, kept separate on
purpose. `CREDENTIAL_MARKERS` holds exact literal strings — one entry today,
`tokentokentoken` — safe against a minified bundle because the literal
survives minification even when the variable name does not. `CREDENTIAL_LOG_PATTERNS`
holds a wider, still-bounded class: a `console.log`/`warn`/`error`/`info` call
with a credential-shaped literal (`Bearer`, `Authorization`, `password`) in
the same statement — bounded to *near a console call* so it does not fire on
ordinary code that legitimately sends a Bearer header or names a password
field (both are proven below, in "legitimate look-alikes"). This is a
signature check for named incidents and named classes, not a general secret
scanner. A clean result means "none of the markers or patterns on this list
matched," not "this bundle has no credential leak of any kind." Add to either
list only when a real leak or a real class of one has been found and named,
the same discipline the rest of `backend-patches/` uses.

## Files

| File | Purpose |
|---|---|
| `build-portals.sh.NEW` | The full replacement script. Diff against the live one before applying — see below. |
| `apply-credential-gate.sh` | Backs up the live script by name, installs the new one, checks its syntax. Refuses if the live script already carries the `CREDENTIAL_GATE_V1` marker (already applied) or doesn't exist (wrong host). Builds nothing, touches nothing under `/var/www`. |
| `rollback-credential-gate.sh` | Takes the exact backup path `apply-credential-gate.sh` printed and restores it. Does not guess the backup name. |

## The diff against the live script

Generated fresh against the live script re-fetched moments before this
commit, so it can't drift from what's actually on `104.131.68.96`:

```diff
--- /root/build-portals.sh   (104.131.68.96, live, re-fetched 28 Sep 2026)	2026-09-28 11:58:06.026021853 +0000
+++ build-portals.sh.NEW	2026-09-28 11:56:22.903486304 +0000
@@ -1,9 +1,62 @@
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
+# check for named incidents and named classes, not a general secret scanner -
+# do not read a clean result here as "no credentials leak anywhere in the
+# bundle". Exact literal strings only - safe against a minified bundle
+# because the literal survives minification even when variable names do not.
+CREDENTIAL_MARKERS=(
+  'tokentokentoken'   # session token printed raw to the console - confirmed live 28 Sep 2026, web-portal
+)
+
+# The same class, one step wider: a console call with a credential-shaped
+# literal in the same statement. Bounded to "near a console.* call" on
+# purpose - matching "Bearer" or "Authorization" anywhere in a bundle would
+# also hit ordinary code that legitimately sends one, and a control that
+# fires on normal code gets disabled by whoever it blocks first. Each entry
+# below is traceable to a real incident or a real class, not a guess:
+#   - password: the second confirmed incident (meeting-info-modal, fixed
+#     alongside tokentokentoken, 28 Sep 2026) - same shape, generalised
+#   - Bearer / Authorization: the same class as the confirmed token leak,
+#     not yet observed live - included because a bearer token logged via
+#     "Bearer "+token or a raw Authorization header value is the identical
+#     failure, not a new one
+CREDENTIAL_LOG_PATTERNS=(
+  "console\\.(log|warn|error|info)\\([^;]{0,200}(Bearer|Authorization)"
+  "console\\.(log|warn|error|info)\\([^;]{0,200}['\"]password['\"]"
+)
+
+credential_scan () {  # $1 = directory to scan
+  local dir="$1" marker pattern matches found=0
+  for marker in "${CREDENTIAL_MARKERS[@]}"; do
+    matches=$(grep -rl -- "$marker" "$dir" 2>/dev/null)
+    if [ -n "$matches" ]; then
+      echo "  CREDENTIAL GATE: '$marker' found in the new build - refusing to publish"
+      echo "$matches" | sed 's/^/    /'
+      found=1
+    fi
+  done
+  for pattern in "${CREDENTIAL_LOG_PATTERNS[@]}"; do
+    matches=$(grep -rlE -- "$pattern" "$dir" 2>/dev/null)
+    if [ -n "$matches" ]; then
+      echo "  CREDENTIAL GATE: pattern '$pattern' found in the new build - refusing to publish"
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
@@ -13,6 +66,10 @@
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

=== control 2: against the copy with only the token marker stripped ===
  CREDENTIAL GATE: pattern 'console\.(log|warn|error|info)\([^;]{0,200}['"]password['"]' found in the new build - refusing to publish
    .../clean-copy/assets/index-Dkn9gwCw.js
exit code: 1
```

**Control 2 does not pass, and that is a finding, not a bug in the gate.**
Stripping only `tokentokentoken` from a copy of the real live bundle and
re-scanning it with the widened patterns surfaced a **second, previously-
unconfirmed leak in the same live bundle**: `console.log("password",r)` in a
different file, `assets/index-Dkn9gwCw.js` — the meeting-password log that
`814f62d` also fixed, independently confirmed still shipping. See "The problem
this closes" above. So a third copy, with *both* known leaks stripped, is the
one that actually represents "clean":

```
$ cp -a .../bad-copy .../clean-copy-both
$ sed -i 's/tokentokentoken/[[removed]]/g'                         .../clean-copy-both/assets/index-BTw5POW0.js
$ sed -i 's/console\.log("password",r)/[[removed]]/'                .../clean-copy-both/assets/index-Dkn9gwCw.js

=== control 3: both real leaks stripped (must pass) ===
exit code: 0
```

**Pattern-class proof**, six synthetic one-line files, each testing one
direction (`pattern-tests/` in the same scratch dir):

```
BAD  console.log("Bearer "+e); ...                    -> refused (Bearer|Authorization pattern)
BAD  console.error("Authorization",h)                 -> refused (Bearer|Authorization pattern)
BAD  console.warn("password",p)                       -> refused (password pattern)

GOOD fetch(u,{headers:{Authorization:"Bearer "+e}})   -> passes (no console call - legitimate network code)
GOOD console.log("tokenLength",e.length)              -> passes (the existing, deliberately-kept safe log)
GOOD React.createElement("input",{type:"password"...}) -> passes (a password field, not a password log)
```

Every "GOOD" case above is a real shape already present in this codebase or
named in the orchestrator's own audit as intentionally safe — the point of
testing them explicitly is that a control which also fires on those would be
disabled within a week by whoever it blocked first, per the instruction this
widening was done under.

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

All controls behaved exactly as designed: refuses and preserves the old
version when a marker or pattern is present (including one nobody had
confirmed live before this proof), passes through unchanged behaviour
(including the existing `.old-<timestamp>` backup) when a bundle is actually
clean of everything on the list, and does not fire on any of the legitimate
look-alikes it would sit next to in real code.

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
