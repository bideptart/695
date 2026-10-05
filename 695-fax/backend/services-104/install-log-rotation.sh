#!/usr/bin/env bash
# Stops the logs on this host growing without limit, makes the services' own
# log directories readable by their owner only, and (--scrub-old) takes the
# secrets out of the logs that were written before the logger hid them.
# Item F4 of docs/FAX-ROUND-3.md, and F7 for the scrub.
#
# WHAT WAS WRONG
#
#   nothing rotated anything     no file in /etc/logrotate.d names pm2's logs,
#                                the pm2-logrotate module is not installed, and
#                                the services' own logs/ directories only ever
#                                gain files. default-api's is 3.3 GB after a
#                                week on this host; one day's combined- log is
#                                1.3 GB
#   anybody could read them      default-api's logs/ is mode 755 and the files
#                                644, and they hold request and response bodies.
#                                The directory and most files belong to uid
#                                1001, which has no account here - the next
#                                account made on this host may be given it
#   old secrets stayed           requests-<date>.log from before the logger's
#                                redaction (2 Oct 2026 05:04 UTC) holds payment
#                                client secrets and sign-in codes in clear; the
#                                SMS service's holds the carrier's API key
#
# THERE ARE THREE KINDS OF LOG FILE HERE, AND EACH NEEDS ITS OWN ANSWER. The
# rule for all three: a file a process holds open is never truncated, never
# compressed and never deleted.
#
# 1. pm2's own logs (/root/.pm2/logs/*.log - the out and error log of every
#    app). pm2's daemon holds every one of them open, for as long as it lives.
#
#    CHOSEN: a logrotate stanza that RENAMES the log and then sends the daemon
#    SIGUSR2, on which it reopens every app's files under their own names
#    (pm2/lib/Daemon.js: the same code "pm2 reloadLogs" runs). Until it has
#    reopened, pm2 writes on into the renamed file, so that file is not
#    compressed until the rotation after (delaycompress) and no empty file is
#    put in its place (nocreate).
#
#    NOT copytruncate: lines written between the end of the copy and the
#    truncate are gone. Measured on a scratch pm2 daemon (7.0.4, this host), an
#    app writing both streams every millisecond, 14 rotations: copytruncate
#    lost 2400 of 300000 stdout lines and 3650 of 300000 stderr lines, and left
#    one torn line.
#    NOT the pm2-logrotate module: it needs the network to install, adds a
#    process to every pm2 on the host, and (by its published source; it is not
#    installed here to check) also copies and then truncates.
#    NOT "postrotate pm2 reloadLogs": logrotate is started by a systemd unit
#    with MemoryDenyWriteExecute=true, and node cannot start under that (checked
#    on this host with the same process flag: it aborts before running a line).
#    The pm2 command is node. It would work typed by hand and fail every night.
#    kill is the shell's own and needs nothing.
#
#    WHAT IT DOES NOT GUARANTEE. pm2's reopen is not perfect: it closes an
#    app's two streams and opens them one after the other, and for as long as
#    opening the first takes (about a millisecond) the app has no error stream.
#    What the app writes to stderr in that instant is dropped. Measured, same
#    scratch daemon and load: 0 of 300000 stdout lines lost in every run; on
#    stderr exactly one write per reopen (50 lines when the app wrote 50 lines
#    every millisecond). An app that logs an error every few seconds loses one
#    line about once in several thousand rotations. stdout loses nothing. The
#    signal reopens EVERY app's streams whichever log was rotated, so rotation
#    is weekly (or when a log passes the size below), not daily: one reopen a
#    week. No application is restarted or reloaded.
#
# 2. The services' own logs/ directories (default-api, SMS service), files
#    named for a day. default-api has TWO such directories: logs/ beside dist/,
#    and dist/logs/ - two of its files (dist/services/admin/TenantApiService.js
#    and VideoApiService.js) work out "../../logs" from one directory deeper
#    than the others do, and their errors- and combined- logs land there. Both
#    are covered: the daily job, the owner-only modes and the scrub.
#    requests-<date>.log and did-<date>.log are opened,
#    appended to and closed for every line (fs.appendFile) under the date of
#    the moment; errors-<date>.log and combined-<date>.log are opened once when
#    the service starts, under THAT day's date, and held open until it stops -
#    days later, sometimes.
#
#    CHOSEN: no truncation at all. A daily job (cron.daily) gzips a file once
#    its day is over, its last line is SERVICE_LOG_COMPRESS_AFTER_DAYS old and
#    NO PROCESS HAS IT OPEN, and deletes it once its last line is
#    SERVICE_LOG_DELETE_AFTER_DAYS old. logrotate cannot do this: it would have
#    to be told a file is open (it can only fail, loudly, every night), and it
#    forgets a rotated file whose original never comes back - which is why
#    another host's *.1 and *.gz files are still lying here.
#    RESIDUAL RISK: a file is checked for being open, compressed to a copy, and
#    checked again (same inode, size, time, still not open) before the original
#    goes. A line appended in the microseconds between the second check and the
#    removal would be lost; nothing appends to a file named for a past day that
#    nothing has open.
#
# 3. default-api's logs/api.log (morgan's access log): opened once at start,
#    held open, and the service has no way to be told to reopen it.
#
#    CHOSEN: the same daily job RENAMES it when it passes API_LOG_RENAME_MB.
#    The service keeps writing into the renamed file - nothing is lost - and
#    makes a new api.log when it next starts (every deploy restarts it). The
#    renamed file is compressed only when no process has it open any more.
#    RESIDUAL RISK: none to the lines. To the disk: if default-api ran for
#    months without a restart the renamed file would keep growing (about 2 MB a
#    day today). The report shows it.
#
# RETENTION (operational settings: set them in the environment to change them;
# the report prints the ones in force). With the defaults nothing younger than
# 30 days is ever deleted.
#
#   PM2_ROTATE_EVERY=weekly             daily | weekly | monthly
#   PM2_ROTATE_MAXSIZE=100M             ...or at the next nightly run once a log is bigger
#   PM2_KEEP_ROTATIONS=30               rotated files kept per log. A log is rotated at
#                                       most once a day (the date is in the name), so the
#                                       oldest of 30 is at least 30 days old; at one a week
#                                       it is 30 weeks
#   SERVICE_LOG_COMPRESS_AFTER_DAYS=7   plain for a week, so the log viewers (they list
#                                       *.log only) still show the last seven days
#   SERVICE_LOG_DELETE_AFTER_DAYS=90    counted from the file's last line
#   API_LOG_RENAME_MB=50
#
#   bash server/services-104/install-log-rotation.sh                       # report: what is there, what it would write. Changes nothing
#   bash server/services-104/install-log-rotation.sh --apply               # write the two files, set the modes. Restarts nothing
#   bash server/services-104/install-log-rotation.sh --scrub-old           # report: what the scrub would mask, counts only. Changes nothing
#   bash server/services-104/install-log-rotation.sh --scrub-old --apply   # pass every log already on disk through the redaction
#
# WHAT --apply WRITES (and nothing else; a file it replaces is copied to
# /var/backups/mcm-log-rotation first, and what it wrote is checked - logrotate's
# own dry run, bash -n and the job's dry run - or put back):
#
#   /etc/logrotate.d/mcm-pm2-logs       the stanza for 1
#   /etc/cron.daily/mcm-service-logs    the daily job for 2 and 3: a copy of
#                                       log-rotation/sweep-service-logs.sh with the
#                                       settings written in
#   the services' logs/ directories     to mode 700 and the files in them to 600,
#   (default-api's dist/logs/ too)      owned by the user the service runs as (found
#                                       from its pm2 process; root here). What they
#                                       were is recorded beside the backups
#
# logrotate only notes a log the first night it sees it: the first rotation of
# pm2's logs comes within a week of that (or the night a log is over the size).
# The daily job first runs the next morning.
#
# OWNER-ONLY. The services run with umask 0022, so a file one of them creates
# tomorrow is born 644. It is born inside a 700 directory, which no other user
# can enter, so it cannot be read; the daily job sets it to 600 as well. Files
# the daily job writes (.gz) are 600 from the start. pm2's logs are 644 in a 755
# directory, but under /root, which is 700: no other user can reach them, and
# their modes are left as they are (pm2 would make the next file 644 again).
#
# --scrub-old passes every log of the two services that is already on disk -
# requests-<date>.log, combined-<date>.log, errors-<date>.log, api.log and its
# rotated copies (plain, .1 and .gz alike) in every directory above, and each
# service's own out and error log at pm2 with their rotated copies (the lines
# its console.* calls write: nothing redacts those on the way) - through
# redactLogText of fax-settlement/requestLogRedaction.js - the file the live
# logger uses - one line at a time, as a stream: memory is bounded by the
# longest line (SCRUB_MAX_LINE_MB, 64; the longest on this host is 5 MB), not
# by the file. It prints counts and never a value. Another application's log at
# pm2 is not read.
#
# EVERY FILE IS SCRUBBED THE WAY THAT IS SAFE FOR IT, and there are two ways:
#
#   rewritten    a file nothing has open and nothing appends to any more (a
#                dated file of an earlier day, a rotated copy, a .gz): with
#                --apply a file that needs masking is read a second time and
#                written anew beside the original (mode 600, same owner and
#                times), flushed to disk, and renamed over it - never truncated
#                in place; a file that needs none is not touched, nor is its
#                directory
#   in place     a file a service IS APPENDING TO, or that a process holds open
#                - today's dated files, api.log itself (held open by default-api
#                until it restarts, and renamed only at API_LOG_RENAME_MB: its
#                old lines would otherwise stay for weeks), a combined- log of
#                the day the service started, pm2's log of the service: every
#                line that needs masking is overwritten WHERE IT STANDS with
#                exactly as many bytes as it had. The file is not renamed, not
#                truncated, not made a byte longer or shorter, and nothing at or
#                after the size it had when the scrub opened it is read or
#                written. The service appends at the end of its file, so what it
#                writes meanwhile lands after everything the scrub touches: NOT
#                A LINE CAN BE LOST. (Neither of the usual two can promise that:
#                copy-then-truncate loses what is written between the copy and
#                the truncate - measured above - and a file renamed over the
#                name is a file the service is not writing to.) To keep the
#                length a masked line is padded with spaces; where the mask is
#                LONGER than what it hides the line's masks are written as one
#                star each (or left out, where the value was empty; or as 0,
#                where a bare digit stood under a secret name); and a line
#                that still does not fit is written as stars, whole - withheld,
#                and counted in the report. A last line
#                with no line end yet is left for the next run. A .gz that a
#                process has open is skipped, and said.
#                IF THE FILE SHRINKS UNDER IT (something truncated it), that
#                file is stopped at once and the run ends with an error: a
#                write beyond the new end would fill the gap with zero bytes.
#                IF THE SCRUB IS STOPPED (Ctrl-C, a kill) it stops between two
#                lines and says how far it got; each line is one write, so it
#                is as it was or as it should be (a kill -9 inside that one
#                write can leave ONE line part new, part old, at its own
#                length). Either way: run it again - what is done is left.
#                A file nothing appended to meanwhile keeps the modification
#                time it had, so the daily job's 7- and 90-day clocks are not
#                started again.
#
# A LONG LINE OF AN OLD LOG IS SEARCHED AND KEPT. The live logger no longer
# searches an entry of more than 256 kB at all (it writes its length instead: a
# request waits while it searches). The scrub is nobody's request: it puts every
# line, however long, through the same rules with no such ceiling
# (redactStoredLogText), masks what they mask, and keeps the rest of the line.
# So the scrub does NOT take the bodies of old answers - lists of users, of
# contacts - out of the old combined- logs: those stay until the daily job
# deletes the file.
#
# The scrub and the daily job take the same lock on a directory, so they never
# work on one at once. THERE IS NO WAY BACK FROM THE SCRUB, on purpose: a copy
# of the old file would be a copy of the secrets. It masks what the logger would
# have masked - no more, and, where the logger's rules are broad, no less (a
# field named otp_set is masked like otp). A file scrubbed in place holds only
# what was in it when the scrub read it: what the service writes afterwards is
# written by the logger it is running - so run apply-log-redaction.sh --apply
# (default-api) and install-sms-api-fax.sh --apply (the SMS service) FIRST, and
# the scrub after them. Without node, or without the helper, it stops and
# changes nothing.
#
# WHAT THIS DOES NOT CHANGE: no code under any service's dist/ (only the log
# files in default-api's dist/logs/, as above), no .env, no pm2
# configuration, no pm2 module. It restarts and reloads no application; the only
# thing ever sent to pm2 is the reopen signal, by logrotate, at rotation.
#
# TO BACK OUT: remove the two files (or copy the backups back); the script
# prints the exact lines, and the line that puts the old owners and modes back.
# Rotated and compressed files stay where they are and can be read with zcat.
set -uo pipefail

APPLY=0; SCRUB=0
for arg in "$@"; do
  case "$arg" in
    --apply)     [ $APPLY = 0 ] || { echo "STOPPING: --apply was given twice. Nothing was changed." >&2; exit 2; }; APPLY=1 ;;
    --scrub-old) [ $SCRUB = 0 ] || { echo "STOPPING: --scrub-old was given twice. Nothing was changed." >&2; exit 2; }; SCRUB=1 ;;
    *)           echo "STOPPING: unknown argument '$arg'. Use no argument to report, exactly --apply, or --scrub-old with or without --apply. Nothing was changed." >&2; exit 2 ;;
  esac
done

# ---- retention. Operational settings: change them in the environment. --------
PM2_ROTATE_EVERY="${PM2_ROTATE_EVERY:-weekly}"
PM2_ROTATE_MAXSIZE="${PM2_ROTATE_MAXSIZE:-100M}"
PM2_KEEP_ROTATIONS="${PM2_KEEP_ROTATIONS:-30}"
SERVICE_LOG_COMPRESS_AFTER_DAYS="${SERVICE_LOG_COMPRESS_AFTER_DAYS:-7}"
SERVICE_LOG_DELETE_AFTER_DAYS="${SERVICE_LOG_DELETE_AFTER_DAYS:-90}"
API_LOG_RENAME_MB="${API_LOG_RENAME_MB:-50}"
SCRUB_MAX_LINE_MB="${SCRUB_MAX_LINE_MB:-64}"

# ---- where things are. The defaults are the live system; the test points every
# ---- one of them at a throwaway tree and at stubs. ---------------------------
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARTS="$HERE/log-rotation"
PM2_HOME_DIR="${PM2_HOME:-/root/.pm2}"
PM2_LOG_DIR="${PM2_LOG_DIR:-$PM2_HOME_DIR/logs}"
PM2_PID_FILE="${PM2_PID_FILE:-$PM2_HOME_DIR/pm2.pid}"
PM2_BIN="${PM2_BIN:-pm2}"
DEFAULT_API_DIR="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
SMS_API_DIR="${SMS_API_DIR:-/var/www/prod/sms-api}"
LOGROTATE_CONF_DIR="${LOGROTATE_CONF_DIR:-/etc/logrotate.d}"
LOGROTATE_BIN="${LOGROTATE_BIN:-logrotate}"
CRON_DAILY_DIR="${CRON_DAILY_DIR:-/etc/cron.daily}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mcm-log-rotation}"
NGINX_CONF_DIR="${NGINX_CONF_DIR:-/etc/nginx}"
NODE_BIN="${NODE_BIN:-node}"
REDACTION_HELPER="${REDACTION_HELPER:-$HERE/fax-settlement/requestLogRedaction.js}"
LOGROTATE_TEMPLATE="${LOGROTATE_TEMPLATE:-$PARTS/pm2-logs.logrotate.tmpl}"
SWEEPER="$PARTS/sweep-service-logs.sh"
SCRUBBER="$PARTS/scrub-request-logs.cjs"
LR_NAME="mcm-pm2-logs"
CRON_NAME="mcm-service-logs"
LR_DEST="$LOGROTATE_CONF_DIR/$LR_NAME"
CRON_DEST="$CRON_DAILY_DIR/$CRON_NAME"
# Every directory a service writes its own logs into, as "<service directory>=<log directory>".
# default-api has two: logs/ beside dist/, and dist/logs/ - two of its files
# (dist/services/admin/TenantApiService.js and VideoApiService.js) work out
# "../../logs" from one directory deeper than the others do, and land there.
LOG_TARGETS="$DEFAULT_API_DIR=$DEFAULT_API_DIR/logs $DEFAULT_API_DIR=$DEFAULT_API_DIR/dist/logs $SMS_API_DIR=$SMS_API_DIR/logs"
STAMP=$(date +%Y%m%d-%H%M%S)

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
refuse() { echo "STOPPING: $*. Nothing was changed." >&2; exit 2; }

for v in PM2_HOME_DIR PM2_LOG_DIR PM2_PID_FILE DEFAULT_API_DIR SMS_API_DIR LOGROTATE_CONF_DIR CRON_DAILY_DIR BACKUP_DIR; do
  [[ "${!v}" =~ ^/[A-Za-z0-9._/-]+$ ]] || refuse "$v ('${!v}') must be an absolute path made of letters, digits, . _ - and /"
done
case "$PM2_ROTATE_EVERY" in daily|weekly|monthly) ;; *) refuse "PM2_ROTATE_EVERY must be daily, weekly or monthly, not '$PM2_ROTATE_EVERY'" ;; esac
[[ "$PM2_ROTATE_MAXSIZE" =~ ^[1-9][0-9]*[kMG]?$ ]] || refuse "PM2_ROTATE_MAXSIZE must be a size such as 100M, not '$PM2_ROTATE_MAXSIZE'"
for v in PM2_KEEP_ROTATIONS SERVICE_LOG_COMPRESS_AFTER_DAYS SERVICE_LOG_DELETE_AFTER_DAYS SCRUB_MAX_LINE_MB; do
  [[ "${!v}" =~ ^[1-9][0-9]*$ ]] || refuse "$v must be a whole number above 0, not '${!v}'"
done
[[ "$API_LOG_RENAME_MB" =~ ^[0-9]+$ ]] || refuse "API_LOG_RENAME_MB must be a whole number (0 leaves api.log alone), not '$API_LOG_RENAME_MB'"
[ "$SERVICE_LOG_DELETE_AFTER_DAYS" -gt "$SERVICE_LOG_COMPRESS_AFTER_DAYS" ] || refuse "SERVICE_LOG_DELETE_AFTER_DAYS must be more than SERVICE_LOG_COMPRESS_AFTER_DAYS"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

human() { numfmt --to=iec "$1" 2>/dev/null || echo "$1"; }
user_of()  { getent passwd "$1" 2>/dev/null | cut -d: -f1 | grep . || echo "uid $1, which has no account here"; }
group_of() { getent group "$1" 2>/dev/null | cut -d: -f1 | grep . || echo "gid $1"; }
count_files() { find "$1" -maxdepth 1 -type f 2>/dev/null | wc -l; }
tally() { sort | uniq -c | sort -rn | awk '{ printf "%s%d x %s", (NR > 1 ? ", " : ""), $1, $2 } END { if (!NR) printf "none" }'; }
# Who has files of this directory open: "<pid> TAB <file name>" for every descriptor.
holders() {
  find /proc/[0-9]*/fd -maxdepth 1 -lname "$1/*" -printf '%h\t%l\n' 2>/dev/null |
    awk -F'\t' -v d="$1/" '{ pid = $1; sub(/^\/proc\//, "", pid); sub(/\/fd$/, "", pid); name = substr($2, length(d) + 1); if (name !~ /\//) print pid "\t" name }'
}
# By inode. The process list is made before find starts: find holds the file it
# compares against open itself, and must not find itself. What find prints is the
# answer, not how it exits (it exits with an error whenever a process ends under it).
is_open() {
  local fds=(/proc/[0-9]*/fd)
  [ -n "$(find -L "${fds[@]}" -maxdepth 1 -samefile "$1" -print -quit 2>/dev/null)" ]
}
# The nearest directory, at or above this one, that only its owner can enter.
closed_above() {
  local p="$1" m
  while [ -n "$p" ] && [ "$p" != "/" ]; do
    m=$(stat -c %a -- "$p" 2>/dev/null) || return 1
    if (( (8#$m & 011) == 0 )); then echo "$p"; return 0; fi
    p=$(dirname "$p")
  done
  return 1
}

# pm2 is only ever ASKED (jlist), and only if its daemon is already running: any
# pm2 command would start one otherwise.
APPS="$WORK/apps.tsv"; : > "$APPS"
DAEMON_PID=$(cat "$PM2_PID_FILE" 2>/dev/null || true)
if [[ "$DAEMON_PID" =~ ^[0-9]+$ ]] && grep -a -q 'God Daemon' "/proc/$DAEMON_PID/cmdline" 2>/dev/null; then
  if command -v "$PM2_BIN" > /dev/null 2>&1 && command -v python3 > /dev/null 2>&1; then
    "$PM2_BIN" jlist 2>/dev/null | python3 -c '
import json, sys
text = sys.stdin.read()
for p in json.loads(text[text.index("["):]):
    e = p.get("pm2_env") or {}
    print("\t".join(str(v if v is not None else "") for v in (p.get("name"), p.get("pid"), e.get("status"), e.get("exec_mode"), e.get("pm_cwd"), e.get("pm_out_log_path"), e.get("pm_err_log_path"))))
' > "$APPS" 2>/dev/null || : > "$APPS"
  fi
else
  DAEMON_PID=""
fi

# The user a service runs as: its pm2 process if there is one, else the owner of
# the newest file in its log directory. Takes one entry of LOG_TARGETS. Sets
# S_NAME S_LOGS S_WHAT S_PID S_UID S_GID S_UMASK S_HOW S_PM2_LOGS (the service's
# own out and error log at pm2, as pm2 says they are called).
service_facts() {
  local dir="${1%%=*}" newest
  S_NAME=${dir##*/}; S_LOGS="${1#*=}"; S_UMASK=""; S_UID=""; S_GID=""
  S_WHAT="$S_NAME's ${S_LOGS#"$dir"/}"
  S_PM2_LOGS=$(awk -F'\t' -v d="$dir" '$5 == d { for (i = 6; i <= 7; i++) if ($i != "" && $i != "/dev/null") print $i }' "$APPS" | sort -u | tr '\n' ' ')
  S_PID=$(awk -F'\t' -v d="$dir" '$5 == d && $2 ~ /^[1-9][0-9]*$/ { print $2; exit }' "$APPS")
  if [ -n "$S_PID" ] && [ -r "/proc/$S_PID/status" ]; then
    S_UID=$(awk '/^Uid:/ { print $3 }' "/proc/$S_PID/status"); S_GID=$(awk '/^Gid:/ { print $3 }' "/proc/$S_PID/status")
    S_UMASK=$(awk '/^Umask:/ { print $2 }' "/proc/$S_PID/status")
    S_HOW="its pm2 process, pid $S_PID"
  fi
  if [ -z "$S_UID" ] || [ -z "$S_GID" ]; then
    S_PID=""
    newest=$(find "$S_LOGS" -maxdepth 1 -type f -printf '%T@ %U:%G\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2)
    [ -n "$newest" ] || newest=$(stat -c '%u:%g' -- "$S_LOGS" 2>/dev/null)
    S_UID=${newest%%:*}; S_GID=${newest#*:}
    S_HOW="the owner of its newest log file - it has no running pm2 process to ask"
  fi
}

# ------------------------------------------------------------------ --scrub-old
if [ $SCRUB = 1 ]; then
  command -v "$NODE_BIN" > /dev/null 2>&1 || die "node ('$NODE_BIN') is not there: the scrub runs the logger's own redaction with it. Nothing was changed."
  [ -f "$REDACTION_HELPER" ] || die "the redaction helper is missing: $REDACTION_HELPER. Nothing was changed."
  [ -f "$SCRUBBER" ] || die "missing $SCRUBBER. Nothing was changed."
  "$NODE_BIN" -e 'const h = require(require("path").resolve(process.argv[1])); if (typeof h.redactLogText !== "function") process.exit(1);' "$REDACTION_HELPER" > /dev/null 2>&1 \
    || die "the redaction helper does not load, or has no redactLogText: $REDACTION_HELPER. Nothing was changed."
  [ $APPLY = 1 ] && SCRUB_MODE="write" || SCRUB_MODE="report"
  [ $APPLY = 1 ] && WOULD="" || WOULD="would "

  say "1. what does the masking"
  echo "   node $("$NODE_BIN" --version 2>/dev/null), redactLogText of $REDACTION_HELPER, one line at a time"
  LIVE_HELPER="$DEFAULT_API_DIR/dist/helpers/requestLogRedaction.js"
  if [ -f "$LIVE_HELPER" ]; then
    if cmp -s "$REDACTION_HELPER" "$LIVE_HELPER"; then echo "   it is byte for byte the copy default-api's logger is running"
    else echo "   default-api's logger is running a different copy ($LIVE_HELPER); the scrub uses the one named above"; fi
  fi
  echo "   only counts are printed. A value that is masked is never shown."
  TODAY=$(date -u +%Y-%m-%d)
  SECTION=1; FAILED=0; GRAND_FILES=0; GRAND_LINES=0; GRAND_MASKS=0; PLACE_FILES=0; PLACE_LINES=0; PLACE_MASKS=0; PLACE_WITHHELD=0
  DATED_OR_API='^((requests|combined|errors)-[0-9]{4}-[0-9]{2}-[0-9]{2}\.log(\.[0-9]+)?(\.gz)?|api\.log(-[0-9]{4}-[0-9]{2}-[0-9]{2}|-[0-9]{8}(-[0-9]{6})?)?(\.[0-9]+)?(\.gz)?)$'
  # One directory's files, each scrubbed the way that is safe for it:
  #   LIST    nothing has it open and nothing appends to it any more: written
  #           anew beside the original and renamed over it
  #   PLACE   a service is appending to it (today's dated file, api.log), or a
  #           process holds it open (a combined- log of the day the service
  #           started, pm2's own log): every line that needs it is overwritten
  #           where it stands, at the same length. Never renamed, never
  #           truncated - log-rotation/scrub-request-logs.cjs says why not a
  #           line can be lost that way. A .gz is never written to in place.
  scrub_directory() { # <directory> <"dated" | the plain names to take, space-separated>
    local where="$1" which="$2" name day base RC L M X F W
    LIST=(); PLACE=()
    while IFS= read -r name; do
      if [[ "$name" == *.gz ]]; then
        if is_open "$where/$name"; then echo "   $name: skipped - a process has it open, and a .gz file is not written to in place"; continue; fi
        LIST+=("$where/$name"); continue
      fi
      # The file a service is appending to: a dated file of today (or later, by
      # its name), api.log itself, a log pm2 holds - and anything a process has open.
      day=${name#*-}; day=${day%%.log*}
      if [ "$which" != dated ]; then
        if is_open "$where/$name" || [[ " $which " == *" $name "* ]]; then PLACE+=("$where/$name"); else LIST+=("$where/$name"); fi
      elif [ "$name" = "api.log" ] || { [[ "$name" =~ ^(requests|combined|errors)-[0-9-]+\.log$ ]] && [[ ! "$day" < "$TODAY" ]]; } || is_open "$where/$name"; then
        PLACE+=("$where/$name")
      else
        LIST+=("$where/$name")
      fi
    done < <(
      if [ "$which" = dated ]; then
        find "$where" -maxdepth 1 -type f -printf '%f\n' 2>/dev/null | grep -E "$DATED_OR_API" | sort
      else
        # pm2's logs of this service: each log as pm2 names it, and its rotated copies (<name>-<date>, .gz)
        for base in $which; do find "$where" -maxdepth 1 -type f \( -name "$base" -o -name "$base-[0-9]*" \) -printf '%f\n' 2>/dev/null; done | sort -u
      fi)
    STALE=$(find "$where" -maxdepth 1 -type f -name '*.scrub-tmp-*' 2>/dev/null | wc -l)
    [ "$STALE" = 0 ] || echo "   NOTE: $STALE *.scrub-tmp-* files are lying here from a scrub that was cut short. They are part-scrubbed copies: remove them."
    if [ ${#LIST[@]} = 0 ] && [ ${#PLACE[@]} = 0 ]; then echo "   no log here to read"; return 0; fi
    (
      if [ $APPLY = 1 ] && command -v flock > /dev/null 2>&1; then
        # The daily job takes the same lock: the two never work on one directory at once.
        exec 9< "$where" && flock -n 9 || exit 75
      fi
      rc=0
      if [ ${#PLACE[@]} != 0 ]; then "$NODE_BIN" "$SCRUBBER" "$REDACTION_HELPER" "$PLACE_MODE" "$SCRUB_MAX_LINE_MB" "${PLACE[@]}" > "$WORK/place.tsv" 2> "$WORK/place.err" || rc=1; else : > "$WORK/place.tsv"; fi
      if [ ${#LIST[@]} != 0 ]; then "$NODE_BIN" "$SCRUBBER" "$REDACTION_HELPER" "$SCRUB_MODE" "$SCRUB_MAX_LINE_MB" "${LIST[@]}" > "$WORK/scrub.tsv" 2> "$WORK/scrub.err" || rc=1; else : > "$WORK/scrub.tsv"; fi
      exit $rc
    )
    RC=$?
    if [ $RC = 75 ]; then echo "   the daily job is at work in this directory - nothing was read. Try again in a minute."; FAILED=1; return 0; fi
    # Counts only. The scrubber's error output is not shown: it is the one place a log line could be quoted.
    awk -F'\t' -v would="$WOULD" '
      { n = split($5, parts, "/"); name = parts[n]; held = $6; sub(/^withheld=/, "", held) }
      $1 == "failed" { printf "   %-34s NOT scrubbed: %s\n", name, ($6 == "" ? "it could not be read" : $6); failed++; next }
      $1 == "clean"  { clean++; cleanlines += $2; next }
                     { printf "   %-34s %8d lines, %6d %s, %6d masks %s IN PLACE (the file is being appended to, or held open: same file, same size)%s\n", name, $2, $3, (would == "" ? "changed" : "would change"), $4, (would == "" ? "applied" : "would be applied"), (held + 0 > 0 ? "; " held " lines withheld whole" : ""); files++; lines += $3; masks += $4; withheld += held }
      END { if (clean) printf "   %d files being appended to or held open (%d lines): nothing to mask - %s\n", clean, cleanlines, (would == "" ? "not touched" : "would not be touched")
            printf "%d %d %d %d %d\n", files, lines, masks, failed, withheld > "/dev/stderr" }' "$WORK/place.tsv" 2> "$WORK/place.sum"
    read -r F L M X W < "$WORK/place.sum" || { F=0; L=0; M=0; X=1; W=0; }
    PLACE_FILES=$((PLACE_FILES + F)); PLACE_LINES=$((PLACE_LINES + L)); PLACE_MASKS=$((PLACE_MASKS + M)); PLACE_WITHHELD=$((PLACE_WITHHELD + W))
    [ "$X" = 0 ] && [ "$(wc -l < "$WORK/place.tsv")" = "${#PLACE[@]}" ] || FAILED=1
    awk -F'\t' -v would="$WOULD" '
      { n = split($5, parts, "/"); name = parts[n] }
      $1 == "failed"      { printf "   %-34s NOT scrubbed: %s\n", name, ($6 == "" ? "it could not be read" : $6); failed++; next }
      $1 == "clean"       { clean++; cleanlines += $2; next }
                          { printf "   %-34s %8d lines, %6d %s, %6d masks %s\n", name, $2, $3, (would == "" ? "changed" : "would change"), $4, (would == "" ? "applied - rewritten" : "would be applied"); files++; lines += $3; masks += $4 }
      END { if (clean) printf "   %d other files (%d lines): nothing to mask - %s\n", clean, cleanlines, (would == "" ? "not touched" : "would not be touched")
            printf "   total: %d files %sneed masking, %d lines, %d masks%s\n", files, (would == "" ? "did " : "would "), lines, masks, (failed ? "; " failed " COULD NOT BE SCRUBBED" : "")
            printf "%d %d %d %d\n", files, lines, masks, failed > "/dev/stderr" }' "$WORK/scrub.tsv" 2> "$WORK/scrub.sum"
    read -r F L M X < "$WORK/scrub.sum" || { F=0; L=0; M=0; X=1; }
    GRAND_FILES=$((GRAND_FILES + F)); GRAND_LINES=$((GRAND_LINES + L)); GRAND_MASKS=$((GRAND_MASKS + M))
    if [ $RC != 0 ] || [ "$X" != 0 ]; then
      FAILED=1
      [ "$(wc -l < "$WORK/scrub.tsv")" = "${#LIST[@]}" ] || echo "   the scrubber stopped early; $(cat "$WORK/scrub.err" "$WORK/place.err" 2>/dev/null | wc -l) lines of its error output are withheld here"
    fi
  }
  [ $APPLY = 1 ] && PLACE_MODE="inplace" || PLACE_MODE="report-inplace"
  SEEN_PM2=" "
  for target in $LOG_TARGETS; do
    service_facts "$target"
    SECTION=$((SECTION + 1))
    say "$SECTION. $S_WHAT: $S_LOGS"
    if [ ! -d "$S_LOGS" ]; then echo "   not there - nothing to do"
    else scrub_directory "$S_LOGS" dated; fi
    # The service's own out and error log at pm2 (once for a service, whichever of its directories came first).
    case "$SEEN_PM2" in *" $S_NAME "*) continue ;; esac
    SEEN_PM2="$SEEN_PM2$S_NAME "
    NAMES=""
    for path in $S_PM2_LOGS; do [ "$(dirname "$path")" = "$PM2_LOG_DIR" ] && NAMES="${NAMES:+$NAMES }${path##*/}"; done
    SECTION=$((SECTION + 1))
    say "$SECTION. $S_NAME's own log at pm2: $PM2_LOG_DIR"
    if [ -z "$NAMES" ]; then echo "   pm2 was not running, or names no log of $S_NAME in that directory - nothing read"
    else scrub_directory "$PM2_LOG_DIR" "$NAMES"; fi
  done
  if [ $APPLY = 0 ]; then
    say "report only - no file was changed. $GRAND_FILES files would be rewritten ($GRAND_LINES lines, $GRAND_MASKS masks), and $PLACE_FILES files that are being appended to or held open would be scrubbed in place ($PLACE_LINES lines, $PLACE_MASKS masks). Re-run with --scrub-old --apply to do it. There is no way back from it, on purpose."
  else
    say "DONE - $GRAND_FILES files rewritten ($GRAND_LINES lines, $GRAND_MASKS masks), and $PLACE_FILES files scrubbed in place ($PLACE_LINES lines, $PLACE_MASKS masks). No copy of the old files was kept, on purpose."
  fi
  [ "$PLACE_WITHHELD" = 0 ] || echo "   In place, $PLACE_WITHHELD lines $([ $APPLY = 1 ] && echo were || echo 'would be') withheld whole - written as stars: their masked form is longer than the line was, and a file being appended to is never made longer."
  echo "   A file scrubbed in place holds only what was in it when the scrub read it: what the service writes afterwards is written by the logger it is running."
  [ $FAILED = 0 ] || die "some files could not be scrubbed - see above. They are as they were."
  exit 0
fi

# ---------------------------------------------------------------- the rotation
LOGROTATE=$(command -v "$LOGROTATE_BIN" 2>/dev/null || { [ -x "/usr/sbin/$LOGROTATE_BIN" ] && echo "/usr/sbin/$LOGROTATE_BIN"; } || true)
[ -n "$LOGROTATE" ] || die "logrotate ('$LOGROTATE_BIN') is not installed (apt-get install logrotate). Nothing was changed."
[ -f "$LOGROTATE_TEMPLATE" ] && [ -f "$SWEEPER" ] || die "missing $LOGROTATE_TEMPLATE or $SWEEPER. Nothing was changed."
[ -d "$PM2_LOG_DIR" ] || die "pm2's log directory is not there: $PM2_LOG_DIR. Nothing was changed."

say "1. pm2's own logs: $PM2_LOG_DIR"
N_PM2=$(find "$PM2_LOG_DIR" -maxdepth 1 -type f -name '*.log' | wc -l)
echo "   $N_PM2 logs, $(du -sh "$PM2_LOG_DIR" | cut -f1) with their rotated files. The biggest: $(find "$PM2_LOG_DIR" -maxdepth 1 -type f -name '*.log' -printf '%s\t%f\n' | sort -rn | head -3 | while IFS=$'\t' read -r s n; do printf '%s %s  ' "$n" "$(human "$s")"; done)"
holders "$PM2_LOG_DIR" > "$WORK/pm2.holders"
echo "   held open: $(cut -f2 "$WORK/pm2.holders" | sort -u | grep -c '\.log$' || true) of them$(cut -f1 "$WORK/pm2.holders" | sort -u | while read -r p; do printf ', by pid %s (%s)' "$p" "$(cat "/proc/$p/comm" 2>/dev/null)"; done)"
if [ -n "$DAEMON_PID" ]; then
  if [ -s "$APPS" ]; then
    OUTSIDE=$(awk -F'\t' -v d="$PM2_LOG_DIR/" '{ for (i = 6; i <= 7; i++) if ($i != "" && $i != "/dev/null" && index($i, d) != 1) n++ } END { print n + 0 }' "$APPS")
    CLUSTER=$(awk -F'\t' '$4 == "cluster_mode" { n++ } END { print n + 0 }' "$APPS")
    echo "   pm2's daemon is pid $DAEMON_PID and runs $(wc -l < "$APPS") apps ($(awk -F'\t' '$3 == "online"' "$APPS" | wc -l) online); $OUTSIDE of their logs are outside this directory; $CLUSTER apps in cluster mode"
    [ "$OUTSIDE" = 0 ] || echo "   NOTE: a log outside $PM2_LOG_DIR is not covered by the stanza below."
  else
    echo "   pm2's daemon is pid $DAEMON_PID; it could not be asked for its apps ('$PM2_BIN jlist' with python3)"
  fi
else
  echo "   pm2's daemon is not running (no live 'God Daemon' behind $PM2_PID_FILE); pm2 was not asked anything"
fi
CONFLICT=""
OTHERS=$(grep -lF -- "$PM2_LOG_DIR" "$LOGROTATE_CONF_DIR"/* 2>/dev/null | grep -vxF -- "$LR_DEST" | tr '\n' ' ' || true)
[ -z "$OTHERS" ] || CONFLICT="another logrotate file already names $PM2_LOG_DIR: $OTHERS"
if [ -d "$PM2_HOME_DIR/modules/pm2-logrotate" ] || grep -q '^pm2-logrotate' "$APPS" 2>/dev/null || grep -q 'pm2-logrotate' "$PM2_HOME_DIR/module_conf.json" 2>/dev/null; then
  CONFLICT="${CONFLICT:+$CONFLICT; }the pm2-logrotate module is installed and already rotates these files"
fi
if [ -n "$CONFLICT" ]; then echo "   rotation today: $CONFLICT"
elif [ -e "$LR_DEST" ]; then echo "   rotation today: $LR_DEST, from an earlier run of this script"
else echo "   rotation today: none. No file in $LOGROTATE_CONF_DIR names the directory, and the pm2-logrotate module is not installed"; fi
CLOSED=$(closed_above "$PM2_LOG_DIR" || true)
echo "   modes: directory $(stat -c '%a %U:%G' "$PM2_LOG_DIR"); files $(find "$PM2_LOG_DIR" -maxdepth 1 -type f -printf '%m\n' | tally)"
if [ -n "$CLOSED" ]; then echo "   $CLOSED is mode $(stat -c %a "$CLOSED"): no other user can reach anything below it. The modes here are left as they are."
else echo "   NOTE: other users can reach this directory. This script leaves pm2's modes alone (pm2 makes each new log with its own umask)."; fi
LOG_OWNER=$(stat -c %U "$PM2_LOG_DIR"); LOG_GROUP=$(stat -c %G "$PM2_LOG_DIR")
[ "$LOG_OWNER" != UNKNOWN ] && [ "$LOG_GROUP" != UNKNOWN ] || die "the owner of $PM2_LOG_DIR has no account on this host; logrotate needs a name to run as. Nothing was changed."

say "2. the services' own log directories"
LOG_DIRS_SPEC=""
for target in $LOG_TARGETS; do
  service_facts "$target"
  if [ ! -d "$S_LOGS" ]; then echo "   $S_WHAT: $S_LOGS is not there - left out"; continue; fi
  LOG_DIRS_SPEC="${LOG_DIRS_SPEC:+$LOG_DIRS_SPEC }$S_LOGS=$S_UID:$S_GID"
  echo "   $S_WHAT: $S_LOGS - $(count_files "$S_LOGS") files, $(du -sh "$S_LOGS" | cut -f1)"
  echo "      runs as $(user_of "$S_UID") ($S_HOW)${S_UMASK:+, umask $S_UMASK}"
  holders "$S_LOGS" > "$WORK/svc.holders"
  if [ -s "$WORK/svc.holders" ]; then
    echo "      held open now: $(cut -f2 "$WORK/svc.holders" | sort | uniq -c | awk '{ printf "%s%s (%d)", (NR > 1 ? ", " : ""), $2, $1 }') - by pid $(cut -f1 "$WORK/svc.holders" | sort -u | paste -sd' ')"
  else
    echo "      held open now: nothing"
  fi
  LEFT=$(find "$S_LOGS" -maxdepth 1 -type f \( -name '*.log.[0-9]*' -o -name '*.gz' \) | wc -l)
  NAMED=$(grep -lF -- "$S_LOGS" "$LOGROTATE_CONF_DIR"/* 2>/dev/null | tr '\n' ' ' || true)
  echo "      rotation today: $([ -e "$CRON_DEST" ] && grep -qF -- "$S_LOGS=" "$CRON_DEST" && echo "$CRON_DEST, from an earlier run of this script" || echo "none")${NAMED:+; NOTE: $NAMED names this directory}$([ "$LEFT" = 0 ] || echo " ($LEFT files ending .1 or .gz are here from some earlier rotation)")"
  echo "      modes now: directory $(stat -c '%a %u:%g' "$S_LOGS"); files $(find "$S_LOGS" -maxdepth 1 -type f -printf '%m\n' | tally); owners $(find "$S_LOGS" -maxdepth 1 -type f -printf '%U:%G\n' | tally)"
  for u in $( { stat -c %u "$S_LOGS"; find "$S_LOGS" -maxdepth 1 -type f -printf '%U\n'; } | sort -u); do
    getent passwd "$u" > /dev/null 2>&1 || echo "      NOTE: uid $u, which owns files here, has no account on this host - the next account made could be given it"
  done
  echo "      would become: directory 700, every file 600, all owned by $S_UID:$S_GID ($(user_of "$S_UID"):$(group_of "$S_GID"))"
  FOREIGN=$(cut -f1 "$WORK/svc.holders" | sort -u | while read -r p; do u=$(awk '/^Uid:/ { print $3 }' "/proc/$p/status" 2>/dev/null); [ -z "$u" ] || [ "$u" = "$S_UID" ] || [ "$u" = 0 ] || printf 'pid %s (uid %s) ' "$p" "$u"; done)
  WEB=""; [ ! -d "$NGINX_CONF_DIR" ] || WEB=$(grep -rlF -- "$S_LOGS" "$NGINX_CONF_DIR" 2>/dev/null | head -3 | tr '\n' ' ' || true)
  echo "      read by another user: ${FOREIGN:-no process of another user has a file there open}; nginx's configuration $([ -n "$WEB" ] && echo "NAMES the directory: $WEB" || echo "does not name it"). The service's own log viewer is the service: the same user"
  [ -z "$FOREIGN$WEB" ] || echo "      NOTE: whatever that is will be refused once the directory is 700."
  [ -z "$S_UMASK" ] || echo "      files the service makes itself are born with its umask ($S_UMASK), inside the 700 directory - which no other user can enter; the daily job sets them to 600"
done
[ -n "$LOG_DIRS_SPEC" ] || die "neither service has a log directory ($LOG_TARGETS). Nothing was changed."

say "3. the settings in force (set them in the environment to change them)"
echo "   pm2's logs:      rotated $PM2_ROTATE_EVERY, or at the next nightly run once over $PM2_ROTATE_MAXSIZE; $PM2_KEEP_ROTATIONS rotated files kept per log,"
echo "                    at most one a day - so nothing younger than $PM2_KEEP_ROTATIONS days is deleted; compressed from the second rotation on"
echo "   service logs:    compressed once the last line is $SERVICE_LOG_COMPRESS_AFTER_DAYS days old, deleted once it is $SERVICE_LOG_DELETE_AFTER_DAYS days old; never while a process has the file open"
echo "   api.log:         $([ "$API_LOG_RENAME_MB" = 0 ] && echo "left alone" || echo "renamed (not truncated) once over $API_LOG_RENAME_MB MB")"
if [ "$PM2_KEEP_ROTATIONS" -lt 30 ] || [ "$SERVICE_LOG_DELETE_AFTER_DAYS" -lt 30 ]; then
  echo "   NOTE: with these settings a log younger than 30 days can be deleted. The defaults keep 30 rotations and 90 days."
fi

# What would be written, built in a scratch directory and checked there first.
LR_NEW="$WORK/$LR_NAME"; CRON_NEW="$WORK/$CRON_NAME"
sed -e "s|@@PM2_LOG_DIR@@|$PM2_LOG_DIR|g" -e "s|@@PM2_PID_FILE@@|$PM2_PID_FILE|g" \
    -e "s|@@LOG_OWNER@@|$LOG_OWNER|g" -e "s|@@LOG_GROUP@@|$LOG_GROUP|g" \
    -e "s|@@PM2_ROTATE_EVERY@@|$PM2_ROTATE_EVERY|g" -e "s|@@PM2_ROTATE_MAXSIZE@@|$PM2_ROTATE_MAXSIZE|g" \
    -e "s|@@PM2_KEEP_ROTATIONS@@|$PM2_KEEP_ROTATIONS|g" "$LOGROTATE_TEMPLATE" > "$LR_NEW" || die "could not build the logrotate file. Nothing was changed."
awk -v dirs="$LOG_DIRS_SPEC" -v c="$SERVICE_LOG_COMPRESS_AFTER_DAYS" -v d="$SERVICE_LOG_DELETE_AFTER_DAYS" -v r="$API_LOG_RENAME_MB" -v tag="$CRON_NAME" '
  /^# >>> settings/ {
    print
    print "LOG_DIRS=\"${LOG_DIRS:-" dirs "}\""
    print "COMPRESS_AFTER_DAYS=\"${COMPRESS_AFTER_DAYS:-" c "}\""
    print "DELETE_AFTER_DAYS=\"${DELETE_AFTER_DAYS:-" d "}\""
    print "API_LOG_RENAME_MB=\"${API_LOG_RENAME_MB:-" r "}\""
    print "SYSLOG_TAG=\"${SYSLOG_TAG-" tag "}\""
    print "NO_ARGUMENT_MEANS=\"run\""
    skip = 1; next }
  /^# <<< settings/ { skip = 0 }
  !skip { print }' "$SWEEPER" > "$CRON_NEW" || die "could not build the daily job. Nothing was changed."
chmod 644 "$LR_NEW"; chmod 755 "$CRON_NEW"
grep -q '^NO_ARGUMENT_MEANS="run"$' "$CRON_NEW" || die "the daily job's settings could not be written in ($SWEEPER has lost its settings marks). Nothing was changed."

check_logrotate() { # <file>: logrotate's own dry run must read it without an error
  "$LOGROTATE" -d -s "$WORK/logrotate.state" "$1" > "$WORK/logrotate.out" 2>&1; local rc=$?
  if [ $rc != 0 ] || grep -q '^error:' "$WORK/logrotate.out" || grep -q '@@' "$1"; then
    grep '^error:' "$WORK/logrotate.out" | head -5 | sed 's/^/      /'
    return 1
  fi
}
check_job() { # <file>: must parse, and its dry run must complete
  bash -n "$1" 2> "$WORK/job.err" || { head -3 "$WORK/job.err" | sed 's/^/      /'; return 1; }
  bash "$1" --dry-run > "$WORK/job.out" 2> "$WORK/job.err" || { head -3 "$WORK/job.err" | sed 's/^/      /'; return 1; }
}
state_of() { if [ ! -e "$2" ]; then echo absent; elif cmp -s "$1" "$2"; then echo same; else echo differs; fi; }

case "$PM2_ROTATE_EVERY" in daily) UNIT=day ;; weekly) UNIT=week ;; *) UNIT=month ;; esac
say "4. what --apply would write"
check_logrotate "$LR_NEW" || die "logrotate does not accept the file this would write (above). Nothing was changed."
LR_STATE=$(state_of "$LR_NEW" "$LR_DEST")
case $LR_STATE in
  absent)  echo "   $LR_DEST: not there yet - would be created (mode 644). Its comments left out:" ;;
  same)    echo "   $LR_DEST: already in place, identical - nothing to write" ;;
  differs) echo "   $LR_DEST: there, but different - would be replaced (the old one kept in $BACKUP_DIR). The new one, its comments left out:" ;;
esac
[ $LR_STATE = same ] || grep -v '^#' "$LR_NEW" | sed 's/^/      /'
echo "   logrotate's own dry run reads it without complaint: $(grep -c '^considering log ' "$WORK/logrotate.out" || true) logs seen, $(grep -c 'log needs rotating' "$WORK/logrotate.out" || true) due on a first run"
echo "   (logrotate only notes a log the first night it sees it; the first rotation comes within a $UNIT of that, or the night a log is over $PM2_ROTATE_MAXSIZE)"

check_job "$CRON_NEW" || die "the daily job this would write does not run (above). Nothing was changed."
CRON_STATE=$(state_of "$CRON_NEW" "$CRON_DEST")
case $CRON_STATE in
  absent)  echo "   $CRON_DEST: not there yet - would be created (mode 755): $SWEEPER with these settings written in:" ;;
  same)    echo "   $CRON_DEST: already in place, identical - nothing to write" ;;
  differs) echo "   $CRON_DEST: there, but different - would be replaced (the old one kept in $BACKUP_DIR). Its settings:" ;;
esac
[ $CRON_STATE = same ] || sed -n '/^# >>> settings/,/^# <<< settings/p' "$CRON_NEW" | grep -v '^#' | sed 's/^/      /'
echo "   it parses, and its dry run completes. Run now, it would:"
grep -E "^   /" "$WORK/job.out" | sed 's/^/   /'
N_ACTIONS=$(grep -cE '^   would (compress|delete|rename) ' "$WORK/job.out" || true)
if [ "$N_ACTIONS" -gt 0 ]; then
  grep -E '^   would (compress|delete|rename) ' "$WORK/job.out" | head -6 | sed 's/^/      /'
  [ "$N_ACTIONS" -le 6 ] || echo "         ... and $((N_ACTIONS - 6)) more"
fi
: > "$WORK/modes.todo"
MODES_RECORD="$WORK/modes.todo" ONLY_MODES=1 bash "$CRON_NEW" --dry-run > /dev/null 2>&1 || die "the owner-only step of the daily job does not run. Nothing was changed."
N_MODES=$(wc -l < "$WORK/modes.todo")
echo "   owners and modes: $N_MODES directories and files would be changed (section 2 says from what, to what)"
if [ "$LOGROTATE_CONF_DIR" = /etc/logrotate.d ] && command -v systemctl > /dev/null 2>&1; then
  echo "   what runs them: logrotate.timer is $(systemctl is-active logrotate.timer 2>/dev/null || true) (nightly); cron is $(systemctl is-active cron 2>/dev/null || true) (cron.daily, mornings)"
fi

if [ $APPLY = 0 ]; then
  say "report only - nothing was changed. Re-run with --apply to write the two files and set the owners and modes. It restarts nothing."
  exit 0
fi

[ -z "$CONFLICT" ] || die "$CONFLICT. Two rotations on the same files would fight; remove one first. Nothing was changed."
if [ $LR_STATE = same ] && [ $CRON_STATE = same ] && [ "$N_MODES" = 0 ]; then
  say "nothing to do - both files are in place as this would write them, and the owners and modes are right"
  exit 0
fi
[ -d "$LOGROTATE_CONF_DIR" ] && [ -d "$CRON_DAILY_DIR" ] || die "$LOGROTATE_CONF_DIR or $CRON_DAILY_DIR is not there. Nothing was changed."

say "5. writing"
( umask 077; mkdir -p "$BACKUP_DIR" ) || die "could not make $BACKUP_DIR. Nothing was changed."
WROTE=""; KEPT=""
# A copy kept by an earlier run is never written over: the name is made new.
[ -z "$(ls "$BACKUP_DIR"/*"-$STAMP"* 2>/dev/null)" ] || STAMP="$STAMP-$$"
restore() {
  local dest
  for dest in $WROTE; do
    case " $KEPT " in
      *" $dest "*) cp -a "$BACKUP_DIR/${dest##*/}.before-$STAMP" "$dest" ;;
      *)           rm -f -- "$dest" ;;
    esac
  done
}
put() { # <new> <dest> <mode>
  if [ -e "$2" ]; then
    cp -a "$2" "$BACKUP_DIR/${2##*/}.before-$STAMP" || { restore; die "could not keep a copy of $2. What had been written was put back."; }
    KEPT="$KEPT $2"
    echo "   the old $2 is kept as $BACKUP_DIR/${2##*/}.before-$STAMP"
  fi
  WROTE="$WROTE $2"
  install -m "$3" "$1" "$2" || { restore; die "could not write $2. What had been written was put back."; }
  echo "   wrote $2"
}
if [ $LR_STATE != same ]; then
  put "$LR_NEW" "$LR_DEST" 644
  check_logrotate "$LR_DEST" || { restore; die "logrotate does not accept $LR_DEST as written (above). It was put back as it was; nothing else was changed."; }
  echo "   logrotate's own dry run accepts it"
fi
if [ $CRON_STATE != same ]; then
  put "$CRON_NEW" "$CRON_DEST" 755
  check_job "$CRON_DEST" || { restore; die "the daily job does not run as written (above). Both files were put back as they were."; }
  echo "   the daily job parses and its dry run completes"
fi

say "6. owners and modes"
if [ "$N_MODES" = 0 ]; then
  echo "   already right - nothing to change"
else
  MODES_RECORD="$BACKUP_DIR/modes-before-$STAMP.txt" ONLY_MODES=1 bash "$CRON_DEST" --run 2>&1 | sed 's/^/   /'
  [ "${PIPESTATUS[0]}" = 0 ] || die "some owners or modes could not be set (above). The two files are in place; what was changed is recorded in $BACKUP_DIR/modes-before-$STAMP.txt."
  echo "   what they were is recorded in $BACKUP_DIR/modes-before-$STAMP.txt"
fi

say "DONE - rotation is set up. Nothing was restarted."
echo
echo "pm2's logs are first rotated within a $UNIT (or the night one is over $PM2_ROTATE_MAXSIZE); the daily job first runs tomorrow morning."
echo "To see what the daily job would do now:   bash $CRON_DEST --dry-run"
echo "To see what logrotate would do now:       $LOGROTATE -d $LR_DEST"
echo
echo "To back out: rm $LR_DEST $CRON_DEST"
[ -z "$(ls "$BACKUP_DIR"/*.before-"$STAMP" 2>/dev/null)" ] || echo "  (or copy the *.before-$STAMP files in $BACKUP_DIR back over them)"
[ "$N_MODES" = 0 ] || echo "and, for the owners and modes:  while read -r mode owner path; do chown \"\$owner\" \"\$path\"; chmod \"\$mode\" \"\$path\"; done < $BACKUP_DIR/modes-before-$STAMP.txt"
exit 0
