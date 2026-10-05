#!/usr/bin/env bash
# Adds the fax module to the SMS service.
#
# default-api's FaxController forwards four calls to sms-api - fax/send,
# fax/to-number-list, fax/list and fax/webhook/inbound - and sms-api had none of
# them (404). So nothing in fax could work: a send was charged, failed and
# refunded; the history never loaded; an inbound fax was logged and dropped.
# The module that once answered those calls existed only in a running bundle on
# a host that has since been retired, and is in no repository.
#
# sms-api-fax/ is that module written again, from what default-api sends and the
# portal reads. This script puts it into the service's source, builds the same
# single-file bundle the service already runs, tests it, and swaps it in.
#
# It is also how a newer sms-api-fax/ replaces an installed one: the module's
# files are written over the ones already in the source, and the rest is the
# same. The second round (docs/FAX-V2-CONTRACT.md: idempotent send, settlement
# by the carrier's page count, unread counts, filters) added no route. The third
# (docs/FAX-LICENCE-MODEL.md: a page allowance per line and a usage summary)
# adds three - fax/allowance/claim, fax/allowance/release and fax/usage - and
# the fourth (docs/FAX-ROUND-3.md: a company's fax history, and a webhook answer
# that says when a fax has just arrived) adds one, fax/ledger. Each set is added
# to a source that has the ones before it as well as to one that has none.
#
#   bash server/services-104/install-sms-api-fax.sh            # build + test, change nothing
#   bash server/services-104/install-sms-api-fax.sh --apply    # also install and restart sms-api
#
# What a run does:
#   1. checks the service's source rebuilds to EXACTLY the bundle now running -
#      otherwise we would be shipping changes nobody chose along with the fax.
#      (One other state is accepted: an earlier install of this module was
#      backed out, so the bundle running is the one this script kept.)
#   2. copies the source to a temporary directory, adds the module, builds
#   3. runs the fax tests (rules, what the request log may hold - compared
#      rule for rule with default-api's copy -, repository on a throwaway
#      MongoDB, the carrier and media calls on local stand-ins, and the built
#      bundle over HTTP)
#   -- report-only stops here --
#   4. writes the module into the service's source, keeps the old bundle beside
#      the new one, restarts sms-api
#   5. asks the running service whether the fax routes answer - as THIS module
#      answers them - and the SMS routes still do; if not, puts the old bundle
#      back by itself
#
# THE LOG RULES ARE PART OF THE BUNDLE. This service's request logger masks with
# its own copy of default-api's rules (sms-api-fax/src/helpers/
# requestLogRedaction.ts). A change to a rule - the gaps closed on 2 October
# 2026: a document's address in the platform's internal forms, a sign-in's
# `credential`, a signed token under any name - reaches this service only by a
# rebuild of its one bundle, which is this script: the same one command, and
# the same restart of sms-api. (default-api's copy: apply-log-redaction.sh.)
#
# It needs nothing new installed and no new settings: it reads PRIVATE_CALL_SECRET,
# MAIN_API_URL and WEBHOOK_URL, which sms-api already has.
#
# To back out by hand: --apply prints the exact line.
#
# BACKING OUT HAS AN ORDER once default-api carries the third round
# (apply-numbers-round-3.sh --apply): default-api FIRST, then this service. A
# round-3 default-api sends the carrier's key to this service in the
# x-fax-carrier header and nowhere else; a bundle from before this round does
# not read that header, so with the old bundle back and default-api left as it
# is, every fax send is refused "Fax is not configured". --apply says so beside
# the line it prints, whenever the bundle it would put back is such a one.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to build and test, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OVERLAY="$HERE/sms-api-fax"
SRC="${SMS_API_SOURCE:-/root/UCAAS/mcm-repos/sms-api}"
LIVE="${SMS_API_LIVE:-/var/www/prod/sms-api}"
BUNDLE="$LIVE/dist/src/index.js"
DEFAULT_API_ENV=/var/www/prod/default-api/.env
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }

[ -d "$OVERLAY/src" ] || die "$OVERLAY/src not found"
[ -f "$SRC/webpack.config.js" ] && [ -d "$SRC/src" ] && [ -d "$SRC/node_modules" ] || die "no buildable sms-api source at $SRC"
[ -f "$BUNDLE" ] || die "$BUNDLE not found"

patch_routes() { # $1 = path to routes/api.ts. Idempotent.
  # Three sets of routes: the four of the first install, then the three of the
  # allowance, then the history's one. A source that already has some of them
  # is given only the rest, and ends up the same, line for line, as one that
  # had none.
  python3 - "$1" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()
FIRST_IMPORT = 'import { faxListValidation, faxSendValidation, faxToNumberListValidation } from "@/schemas/Fax";\n'
WEBHOOK_ROUTE = '        this.router.post(`${this.path}/fax/webhook/inbound`, SmsAuth, this.fax.webhook);\n'
ALLOWANCE_IMPORT = 'import { faxAllowanceClaimValidation, faxAllowanceReleaseValidation, faxUsageValidation } from "@/schemas/Fax";\n'
USAGE_ROUTE = "        this.router.post(`${this.path}/fax/usage`, SmsAuth, Validator(faxUsageValidation, 'body'), this.fax.usage);\n"
first = [
    ('import { TendDlcBrandController } from "@/controllers/TenDlcBrandController";\n',
     'import { FaxController } from "@/controllers/FaxController";\n' + FIRST_IMPORT, 'after'),
    ('    public brand = new TendDlcBrandController();\n',
     '    public fax = new FaxController();\n', 'after'),
    ('        //Brand Creation\n',
     '        // Fax. SmsAuth comes FIRST here: these are only ever called by\n'
     '        // default-api, and a caller without the internal secret should learn\n'
     '        // nothing - not even what a valid request looks like.\n'
     "        this.router.post(`${this.path}/fax/send`, SmsAuth, Validator(faxSendValidation, 'body'), this.fax.sendFax);\n"
     "        this.router.post(`${this.path}/fax/to-number-list`, SmsAuth, Validator(faxToNumberListValidation, 'body'), this.fax.toNumberList);\n"
     "        this.router.post(`${this.path}/fax/list`, SmsAuth, Validator(faxListValidation, 'body'), this.fax.faxList);\n"
     + WEBHOOK_ROUTE + '\n', 'before'),
]
allowance = [
    (FIRST_IMPORT, ALLOWANCE_IMPORT, 'after'),
    (WEBHOOK_ROUTE,
     '        // The page allowance of a fax line, and what each line used in a month.\n'
     "        this.router.post(`${this.path}/fax/allowance/claim`, SmsAuth, Validator(faxAllowanceClaimValidation, 'body'), this.fax.allowanceClaim);\n"
     "        this.router.post(`${this.path}/fax/allowance/release`, SmsAuth, Validator(faxAllowanceReleaseValidation, 'body'), this.fax.allowanceRelease);\n"
     + USAGE_ROUTE, 'after'),
]
ledger = [
    (ALLOWANCE_IMPORT, 'import { faxLedgerValidation } from "@/schemas/Fax";\n', 'after'),
    (USAGE_ROUTE,
     "        // A company's fax history: a row per fax, and nothing of the documents.\n"
     "        this.router.post(`${this.path}/fax/ledger`, SmsAuth, Validator(faxLedgerValidation, 'body'), this.fax.ledger);\n", 'after'),
]
steps = []
if 'FaxController' not in src:
    steps += first
if 'fax/allowance/claim' not in src:
    steps += allowance
if 'fax/ledger' not in src:
    steps += ledger
for anchor, addition, where in steps:
    if src.count(anchor) != 1:
        sys.stderr.write('anchor not found exactly once: %r\n' % anchor.strip())
        sys.exit(3)
    src = src.replace(anchor, anchor + addition if where == 'after' else addition + anchor)
if steps:
    open(path, 'w').write(src)
PY
}

# The three files of the service's OWN that the fax module needs changed, each
# by exact text that must be there exactly once. Idempotent: a file that carries
# the marker (MCM_FAX_LOG_V1) is left alone, so a source that has been through
# this before ends up the same, byte for byte, as one that has not. If a file
# is not what this was cut for, nothing is written to any of the three.
#
#   src/middleware/Logger.ts            the request log. It wrote every request
#       and response body to logs/requests-<date>.log and hid one thing, a
#       top-level `password`: the carrier's key, one-time codes, signed
#       addresses and the address of every fax document went into the file as
#       they were. The logged COPY of each body, and the finished line - the
#       address included - now go through helpers/requestLogRedaction (the same
#       rules default-api's request log has, held to them by a test). Only the
#       text written to the file changes: the request the handlers see and the
#       answer the caller gets are not touched.
#   src/base/BaseController.ts          an error answer said where in the
#       service's code the error was thrown (`location`: a webpack path and
#       line). That stays in the service's own log line; it is no longer sent
#       to the caller.
#   src/middleware/SecurityAlertBarrier.ts   the internal code was accepted in
#       the address (?securityCode=), which is what a request log, a proxy and
#       an access log keep. Every caller sends it in the x-secure-code header;
#       the address form is no longer accepted.
patch_shared() { # $1 = an sms-api source root. Idempotent; all three or none.
  python3 - "$1" <<'PY'
import sys
root = sys.argv[1]
MARK = "MCM_FAX_LOG_V1"

LOGGER = [
    ('import path from "path";\n',
     'import path from "path";\n'
     '/* MCM_FAX_LOG_V1: what this file may write is decided in helpers/requestLogRedaction -\n'
     '   field names it never knew (otp, the carrier\'s credentials, a document\'s address),\n'
     '   values that are secret whatever they are called, and the address line. Only the text\n'
     '   written to the log changes: not the request, not the response. */\n'
     'import { redactLogText, requestBodyForLog as bodyAsLogged, responseBodyForLog as answerAsLogged } from "@/helpers/requestLogRedaction";\n'),
    ('        const requestBodyForLog = { ...req.body };\n',
     '        const requestBodyForLog: any = bodyAsLogged(req.body);\n'),
    ('            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\\n`;\n            fs.appendFileSync(logFilePath, log);\n',
     '            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\\n`;\n            fs.appendFileSync(logFilePath, redactLogText(log));\n'),
    ('            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${responseBody}\\n\\n`;\n            fs.appendFileSync(logFilePath, log);\n',
     '            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${answerAsLogged(responseBody)}\\n\\n`;\n            fs.appendFileSync(logFilePath, redactLogText(log));\n'),
]
CONTROLLER = [
    ('                error: {\n                    message,\n                    location, // add location info in response if needed\n                },\n',
     '                error: {\n'
     '                    /* MCM_FAX_LOG_V1: where in the code it happened is in this service\'s\n'
     '                       own log line above; it is not sent to whoever is calling. */\n'
     '                    message,\n                },\n'),
]
BARRIER = [
    ('        String(req.headers["x-secure-code"] || "").trim() ||\n        String(req.query?.securityCode || "").trim() ||\n        String((req.body as any)?.securityCode || "").trim();\n',
     '        /* MCM_FAX_LOG_V1: from the header (or the body) - not from the address,\n'
     '           which is what a request log, a proxy and an access log keep. */\n'
     '        String(req.headers["x-secure-code"] || "").trim() ||\n        String((req.body as any)?.securityCode || "").trim();\n'),
]
planned = []
for rel, edits in (("src/middleware/Logger.ts", LOGGER), ("src/base/BaseController.ts", CONTROLLER), ("src/middleware/SecurityAlertBarrier.ts", BARRIER)):
    path = root + "/" + rel
    try:
        src = open(path).read()
    except OSError:
        sys.stderr.write("the service's own file is not there: %s\n" % rel)
        sys.exit(3)
    if MARK in src:
        continue
    for anchor, replacement in edits:
        if src.count(anchor) != 1:
            sys.stderr.write("anchor not found exactly once in %s: %r\n" % (rel, anchor.strip()[:90]))
            sys.exit(3)
        src = src.replace(anchor, replacement)
    planned.append((path, src))
for path, src in planned:
    open(path, "w").write(src)
PY
}

add_module() { # $1 = an sms-api source root
  cp -a "$OVERLAY/src/." "$1/src/" && mkdir -p "$1/test" && cp -a "$OVERLAY/test/." "$1/test/" && patch_routes "$1/src/routes/api.ts" && patch_shared "$1"
}

build_in() { # $1 = source root; builds dist/src/index.js there
  ( cd "$1" && rm -rf dist && npx --no-install webpack --config webpack.config.js ) > "$WORK/build.log" 2>&1 \
    && grep -q 'compiled successfully' "$WORK/build.log" && node --check "$1/dist/src/index.js"
}

copy_source() { # $1 = destination. node_modules is linked, not copied.
  mkdir -p "$1" && cp -a "$SRC/src" "$SRC/package.json" "$SRC/webpack.config.js" "$SRC/tsconfig.json" "$1/" \
    && { [ -d "$SRC/test" ] && cp -a "$SRC/test" "$1/" || true; } && ln -s "$SRC/node_modules" "$1/node_modules"
}

kept_copy_of_running() { # prints the name of a bundle this script kept that IS the one running
  local kept
  for kept in "$BUNDLE".bak-fax-*; do
    [ -f "$kept" ] && cmp -s "$kept" "$BUNDLE" && { basename "$kept"; return 0; }
  done
  return 1
}

say "1. is the source the service is running?"
if grep -q 'fax/webhook/inbound' "$BUNDLE"; then
  echo "   the running bundle already has the fax routes"
  ALREADY=1
else
  ALREADY=0
fi
if grep -q 'FaxController' "$SRC/src/routes/api.ts" 2>/dev/null; then
  echo "   the source at $SRC already has a fax module, from an earlier install"
  SOURCE_HAS_FAX=1
else
  SOURCE_HAS_FAX=0
fi
# Asked every time, not only before the first install: a newer module goes in
# over an older one, and whatever else has changed in the source since the
# service was built would go in with it.
copy_source "$WORK/base" || die "could not copy $SRC"
build_in "$WORK/base" || { tail -15 "$WORK/build.log"; die "the service's own source does not build"; }
if cmp -s "$WORK/base/dist/src/index.js" "$BUNDLE"; then
  echo "   yes: $SRC rebuilds to exactly the running bundle ($(sha256sum "$BUNDLE" | cut -c1-12))"
elif [ $SOURCE_HAS_FAX = 1 ] && KEPT=$(kept_copy_of_running); then
  # An install that was backed out leaves the module in the source and the
  # previous bundle running. That is a state this script made, so it may go on.
  echo "   no - but the running bundle is $KEPT, the one kept before an earlier install."
  echo "   That install was backed out; the source still has its module. Going on from the source."
else
  die "$SRC does NOT rebuild to the running bundle.
  Installing from it would ship whatever else differs, along with the fax module.
  Find out what the running service was built from first."
fi

say "2. build with the fax module"
copy_source "$WORK/new" || die "could not copy $SRC"
add_module "$WORK/new" || die "could not add the module (see the anchor message above)"
build_in "$WORK/new" || { tail -20 "$WORK/build.log"; die "the bundle with the fax module does not build"; }
NEW="$WORK/new/dist/src/index.js"
# The module and the changes to the service's own files go in the same way
# every time. Proved here, on copies, before anything is tested or installed:
#   again   the module is added a second time to the copy that already has it:
#           not a byte of the source changes
#   fresh   a copy of the source as it was before it ever had the module (the
#           routes file this script kept at the first install, and none of the
#           module's own files) is given the module: it ends up byte for byte
#           the source that is built above
sums() { ( cd "$1" && find src test -type f -exec sha256sum {} + 2>/dev/null | sort -k2 ); }
sums "$WORK/new" > "$WORK/new.sums"
add_module "$WORK/new" || die "adding the module a second time failed (see the anchor message above)"
sums "$WORK/new" > "$WORK/again.sums"
cmp -s "$WORK/new.sums" "$WORK/again.sums" || die "adding the module a second time CHANGED the source - it must not. Nothing was installed."
echo "   added a second time: not a byte of the source changes"
FIRST_KEPT=$(ls "$SRC"/src/routes/api.ts.bak-fax-* 2>/dev/null | sort | head -1)
if [ -n "$FIRST_KEPT" ] && ! grep -q 'FaxController' "$FIRST_KEPT"; then
  copy_source "$WORK/fresh" || die "could not copy $SRC"
  cp "$FIRST_KEPT" "$WORK/fresh/src/routes/api.ts"
  ( cd "$OVERLAY" && find src test -type f ) | while IFS= read -r f; do rm -f "$WORK/fresh/$f"; done
  add_module "$WORK/fresh" || die "could not add the module to the source as it was before it had one"
  sums "$WORK/fresh" > "$WORK/fresh.sums"
  cmp -s "$WORK/new.sums" "$WORK/fresh.sums" || die "a source that never had the module does NOT end up the same as one that had: $(diff "$WORK/new.sums" "$WORK/fresh.sums" | grep -c '^[<>]') files differ. Nothing was installed."
  echo "   a source that never had the module ends up byte for byte the same"
elif [ $SOURCE_HAS_FAX = 0 ]; then
  echo "   the source has never had the module: this is the first install"
else
  echo "   (no copy of the routes file from before the first install was found to compare with)"
fi
for own in src/middleware/Logger.ts src/base/BaseController.ts src/middleware/SecurityAlertBarrier.ts; do
  grep -q 'MCM_FAX_LOG_V1' "$WORK/new/$own" || die "$own was not changed in the copy. Nothing was installed."
done
grep -q 'securityCode' "$WORK/new/src/middleware/SecurityAlertBarrier.ts" && grep -q 'req.query' "$WORK/new/src/middleware/SecurityAlertBarrier.ts" && die "the internal code is still read from the address in the copy. Nothing was installed."
echo "   built: $(stat -c %s "$NEW") bytes, sha $(sha256sum "$NEW" | cut -c1-12)  (running: $(stat -c %s "$BUNDLE") bytes)"

say "3. tests"
# What the request log may hold is decided by this service's copy of the rules
# default-api uses (fax-settlement/requestLogRedaction.js). The rules' own test
# compares the two, input by input, when it is told where the other copy is -
# so it is told: a rule that is in one and not in the other stops the install.
REDACTION_REFERENCE="$HERE/fax-settlement/requestLogRedaction.js"
[ -f "$REDACTION_REFERENCE" ] || die "missing $REDACTION_REFERENCE: this service's log rules could not be compared with default-api's. Nothing was installed."
if ! ( cd "$WORK/new" && FAX_REDACTION_REFERENCE="$REDACTION_REFERENCE" bash test/run-fax-tests.sh ) > "$WORK/tests.log" 2>&1; then
  sed 's/^/   /' "$WORK/tests.log" | tail -40
  die "the fax tests failed. Nothing was installed."
fi
sed 's/^/   /' "$WORK/tests.log"
# The same rules reach default-api by another script. Which copy it is running
# is said here, and is not a reason to stop: the two are installed one after
# the other, in either order.
RUNNING_RULES="$(dirname "$DEFAULT_API_ENV")/dist/helpers/requestLogRedaction.js"
if [ -f "$RUNNING_RULES" ]; then
  if cmp -s "$REDACTION_REFERENCE" "$RUNNING_RULES"; then echo "   default-api is running these same log rules"
  else echo "   NOTE: default-api is running an EARLIER copy of the log rules than this checkout's - apply-log-redaction.sh --apply brings it"; fi
fi

if [ $APPLY = 0 ]; then
  say "report only - nothing was changed. Re-run with --apply to install this bundle and restart sms-api."
  exit 0
fi
if [ $ALREADY = 1 ] && cmp -s "$NEW" "$BUNDLE"; then
  say "nothing to do - the running bundle is already this build"
  exit 0
fi

say "4. installing"
# Kept whenever the routes file is about to change: on a first install, and
# when the allowance routes or the history's are added to an earlier one.
if [ $SOURCE_HAS_FAX = 0 ] || ! grep -q 'fax/allowance/claim' "$SRC/src/routes/api.ts" || ! grep -q 'fax/ledger' "$SRC/src/routes/api.ts"; then
  cp -a "$SRC/src/routes/api.ts" "$SRC/src/routes/api.ts.bak-fax-$STAMP"
fi
# And the three files of the service's own that are about to change (patch_shared).
for own in src/middleware/Logger.ts src/base/BaseController.ts src/middleware/SecurityAlertBarrier.ts; do
  grep -q 'MCM_FAX_LOG_V1' "$SRC/$own" 2>/dev/null || cp -a "$SRC/$own" "$SRC/$own.bak-fax-$STAMP" || die "could not keep a copy of $SRC/$own. Nothing was installed."
done
add_module "$SRC" || die "could not write the module into $SRC. The running service was not touched."
mkdir -p "$SRC/dist/src" && cp "$NEW" "$SRC/dist/src/index.js"
echo "   source updated: $SRC"
BACKUP="$BUNDLE.bak-fax-$STAMP"
cp -a "$BUNDLE" "$BACKUP" || die "could not back up the running bundle. Nothing was installed."
# The line that puts the previous bundle back - and what has to be backed out
# BEFORE it, when the previous bundle cannot read what a round-3 default-api sends.
ORDER=""
grep -q 'x-fax-carrier' "$BACKUP" || ORDER="FIRST back out default-api if it carries the third round (apply-numbers-round-3.sh prints the line: patch_dist.py <dist> --restore <stamp>, then pm2 restart default-api) - the bundle being put back does not read the x-fax-carrier header, and a round-3 default-api sends the carrier's key nowhere else, so every fax send would be refused \"Fax is not configured\". THEN: "
backout() {
  if [ -n "$ORDER" ]; then
    echo "  BACK OUT default-api FIRST, THEN THIS SERVICE - never this service alone:"
    echo "  the bundle this puts back does not read the x-fax-carrier header. If default-api carries the third"
    echo "  round (apply-numbers-round-3.sh --apply), it sends the carrier's key in that header and nowhere else,"
    echo "  and every fax send would be refused \"Fax is not configured\". So:"
    echo "    1. default-api: the back-out line apply-numbers-round-3.sh printed"
    echo "       (python3 .../numbers-round-3/patch_dist.py <default-api>/dist --restore <its stamp> && pm2 restart default-api)"
    echo "    2. then: cp -a $BACKUP $BUNDLE && pm2 restart sms-api"
  else
    echo "  cp -a $BACKUP $BUNDLE && pm2 restart sms-api"
    echo "  (the bundle this puts back reads the x-fax-carrier header too, so default-api can stay as it is)"
  fi
}
cp "$NEW" "$BUNDLE.new-$STAMP" && chown --reference="$BACKUP" "$BUNDLE.new-$STAMP" && chmod --reference="$BACKUP" "$BUNDLE.new-$STAMP" \
  && mv "$BUNDLE.new-$STAMP" "$BUNDLE" || die "could not put the new bundle in place. The running service was not touched."
echo "   bundle installed (previous kept as $(basename "$BACKUP"))"
pm2 restart sms-api > /dev/null || die "pm2 could not restart sms-api. Put the old bundle back: ${ORDER}cp -a $BACKUP $BUNDLE && pm2 restart sms-api"
echo "   sms-api restarted"

say "5. is the running service right?"
read_env() { { grep -E "^$2=" "$1" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r'; }
SECRET=$(read_env "$LIVE/.env" PRIVATE_CALL_SECRET)
PORT=$(read_env "$LIVE/.env" PORT); PORT=${PORT:-3004}
probe() { # route, body, then extra curl args. Prints "<status> <message-or-shape>".
  local route="$1" body="$2"; shift 2
  curl -s -m 10 -X POST -H 'Content-Type: application/json' "$@" -d "$body" -w ' %{http_code}' "http://localhost:$PORT/api/v1/$route" |
    python3 -c 'import sys,json,re
raw=sys.stdin.read(); m=re.search(r" (\d{3})$",raw); body=raw[:m.start()] if m else raw
try:
    d=json.loads(body); res=(d.get("data") or {}).get("result"); res=res if isinstance(res,dict) else {}
    msg=(d.get("error") or {}).get("message") or ("rows=%d" % len(res["rows"]) if "rows" in res else "lines=%d used=%s" % (len(res["lines"]), sum(l["used"] for l in res["lines"])) if "lines" in res else (d.get("data") or {}).get("message") or "")
except Exception: msg=body[:60]
print((m.group(1) if m else "000"), msg)'
}
TENANT=(-H "x-secure-code: $SECRET" -H 'x-tenant-company_uuid: 00000000-0000-0000-0000-000000000000' -H 'x-user-uuid: 00000000-0000-0000-0000-000000000000')
for _ in $(seq 1 30); do
  [ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://localhost:$PORT/")" != "000" ] && break
  sleep 1
done
A=$(probe fax/list '{"filters":{"faxMessageId":"10000000000_10000000001"}}' "${TENANT[@]}")
B=$(probe fax/list '{}')
C=$(probe sms/did-list '{}' "${TENANT[@]}")
D=$(probe fax/to-number-list '{}' "${TENANT[@]}")
# Only the second round's module refuses a filter that is not one of the
# choices; the first took no notice and answered 200.
E=$(probe fax/list '{"filters":{"faxMessageId":"10000000000_10000000001","status":"not-a-status"}}' "${TENANT[@]}")
# The allowance routes, which only this module has - the one before it answers
# 404, so these are the probes that tell the new bundle from the old. None of
# them writes anything: the usage of a line nobody has is read, and is nothing;
# a claim with no line and a give-back with no month are refused before a count
# is touched. A claim that could succeed is never made here: it would take a
# real page from a real line.
F=$(probe fax/usage '{"lines":["10000000000"],"period":"2000-01"}' "${TENANT[@]}")
G=$(probe fax/allowance/claim '{"pages":1,"included":1}' "${TENANT[@]}")
H=$(probe fax/allowance/release '{"line":"10000000000","pages":1}' "${TENANT[@]}")
I=$(probe fax/allowance/claim '{"line":"10000000000","pages":1,"included":1}')
# The history, which only this module has - the one before it answers 404.
# Asked for no line at all, it is answered without the database being read;
# asked for more rows than one answer may carry, it is refused; and without
# the internal secret it says nothing, like the rest.
J=$(probe fax/ledger '{"lines":[]}' "${TENANT[@]}")
K=$(probe fax/ledger '{"limit":201}' "${TENANT[@]}")
L=$(probe fax/ledger '{}')
echo "   fax/list, as default-api calls it:        $A"
echo "   fax/list, without the internal secret:    $B"
echo "   fax/list, with a status that is not one:  $E"
echo "   fax/to-number-list with nothing in it:    $D"
echo "   fax/usage, for a line nobody has:         $F"
echo "   fax/allowance/claim with no line:         $G"
echo "   fax/allowance/release with no month:      $H"
echo "   fax/allowance/claim, without the secret:  $I"
echo "   fax/ledger, for no line at all:           $J"
echo "   fax/ledger, for 201 rows at once:         $K"
echo "   fax/ledger, without the internal secret:  $L"
echo "   sms/did-list, as before:                  $C"
OK=1
[ "$A" = "200 rows=0" ] || OK=0
case "$B" in "401 Unauthorized internal request") ;; *) OK=0 ;; esac
[ "$E" = "422 Status must be delivered, received, failed or pending" ] || OK=0
case "$D" in "422 "*) ;; *) OK=0 ;; esac
[ "$F" = "200 lines=1 used=0" ] || OK=0
[ "$G" = "422 Line must be a fax number" ] || OK=0
[ "$H" = "422 Period must be a month, as YYYY-MM" ] || OK=0
case "$I" in "401 Unauthorized internal request") ;; *) OK=0 ;; esac
[ "$J" = "200 rows=0" ] || OK=0
[ "$K" = "422 Limit must be a whole number from 1 to 200" ] || OK=0
case "$L" in "401 Unauthorized internal request") ;; *) OK=0 ;; esac
case "$C" in "200 "*) ;; *) OK=0 ;; esac

if [ $OK = 1 ]; then
  say "DONE - the fax routes answer and the SMS routes still do"
  echo
  echo "To back out:"
  backout
  exit 0
fi

echo
echo "   NOT right - putting the previous bundle back"
cp -a "$BACKUP" "$BUNDLE" && pm2 restart sms-api > /dev/null \
  && die "the new bundle did not behave and the previous one was restored. The source at $SRC still has the module; nothing else changed." \
  || die "the new bundle did not behave AND the previous one could not be restored. Run: ${ORDER}cp -a $BACKUP $BUNDLE && pm2 restart sms-api"
