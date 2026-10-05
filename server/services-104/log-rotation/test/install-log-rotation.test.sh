#!/usr/bin/env bash
# Tests install-log-rotation.sh, the daily job it installs and the request log
# scrub, in throwaway directory trees. Nothing outside mktemp is read for
# writing or written: every path the script knows is pointed into the sandbox,
# pm2 is a stub that records what it is asked, and the environment is emptied
# (env -i) so that no setting of the machine it runs on leaks in.
#
#   bash server/services-104/log-rotation/test/install-log-rotation.test.sh
#
# Needs bash, coreutils, findutils, gzip and python3; logrotate for everything
# that installs or rotates (the script cannot check its own file without it)
# and node for the scrub. Without one of them those tests are SKIPPED, loudly;
# REQUIRE_LOGROTATE=1 / REQUIRE_NODE=1 (CI) turn the skip into a failure.
#
# The tests that matter most are the ones about losing lines. A writer appends
# numbered lines to a log file it holds open while the real logrotate, or the
# real daily job, does its work; afterwards every number must be in the rotated
# files plus the live file, once. Each has its control: the same writer with the
# protection taken away, where lines ARE lost and the same count must say so.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SCRIPT="$ROOT/install-log-rotation.sh"
SWEEPER="$ROOT/log-rotation/sweep-service-logs.sh"
TEMPLATE="$ROOT/log-rotation/pm2-logs.logrotate.tmpl"
HELPER="$ROOT/fax-settlement/requestLogRedaction.js"

TESTS=0; PASS=0; FAIL=0
ok()   { TESTS=$((TESTS + 1)); PASS=$((PASS + 1)); echo "ok $TESTS - $1"; }
no()   { TESTS=$((TESTS + 1)); FAIL=$((FAIL + 1)); echo "not ok $TESTS - $1"; [ -z "${2:-}" ] || printf '%s\n' "$2" | head -12 | sed 's/^/#    /'; }
is()   { if [ "$2" = "$3" ]; then ok "$1"; else no "$1" "got: $2
wanted: $3"; fi; }
holds()  { local d="$1"; shift; if "$@" > /dev/null 2>&1; then ok "$d"; else no "$d"; fi; }
fails() { local d="$1"; shift; if "$@" > /dev/null 2>&1; then no "$d"; else ok "$d"; fi; }
has()  { if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else no "$1" "the output does not have: $3"; fi; }
lacks() { if printf '%s' "$2" | grep -qF -- "$3"; then no "$1" "the output has what it must not"; else ok "$1"; fi; }

LOGROTATE=$(command -v logrotate 2>/dev/null || { [ -x /usr/sbin/logrotate ] && echo /usr/sbin/logrotate; } || true)
NODE=$(command -v node 2>/dev/null || true)
ME=$(id -un); MYGROUP=$(id -gn); MYIDS="$(id -u):$(id -g)"
[ "$(id -u)" = 0 ] && AM_ROOT=1 || AM_ROOT=0
TODAY=$(date -u +%Y-%m-%d)
day() { date -u -d "$1 days ago" +%Y-%m-%d; }

SANDBOXES=""; PIDS=""
cleanup() {
  local p
  for p in $PIDS; do kill "$p" 2>/dev/null; done
  wait 2>/dev/null
  for p in $SANDBOXES; do case "$p" in */logrot-test.*) rm -rf "$p" ;; esac; done
}
trap cleanup EXIT

# A throwaway tree shaped like the host: pm2's home, the two services, /etc.
# Sets SB and RUN (the command prefix that runs anything inside the sandbox).
fresh() {
  SB=$(mktemp -d "${TMPDIR:-/tmp}/logrot-test.XXXXXX") || exit 1
  SANDBOXES="$SANDBOXES $SB"
  mkdir -p "$SB/pm2/logs" "$SB/pm2/modules" "$SB/default-api/logs" "$SB/sms-api/logs" \
           "$SB/etc/logrotate.d" "$SB/etc/cron.daily" "$SB/etc/nginx" "$SB/bin" "$SB/tmp" "$SB/ctl" "$SB/home"
  printf 'one\ntwo\nthree\n' > "$SB/pm2/logs/default-api-out.log"
  printf 'an error\n' > "$SB/pm2/logs/default-api-error.log"
  : > "$SB/pm2/logs/sms-api-out.log"
  printf 'GET / 200\n' > "$SB/default-api/logs/api.log"
  printf 'today\n' > "$SB/default-api/logs/requests-$TODAY.log"
  printf 'today\n' > "$SB/default-api/logs/combined-$TODAY.log"
  printf 'today\n' > "$SB/sms-api/logs/requests-$TODAY.log"
  # Stands where pm2's daemon stands: a live process whose command line says so.
  cat > "$SB/bin/daemon.sh" <<'EOF'
#!/usr/bin/env bash
trap '' USR2
while :; do sleep 1; done
EOF
  bash "$SB/bin/daemon.sh" "PM2 v0.0.0: God Daemon (sandbox)" & DAEMON=$!
  PIDS="$PIDS $DAEMON"
  echo "$DAEMON" > "$SB/pm2/pm2.pid"
  # pm2 itself: answers jlist, and writes down everything it is asked.
  cat > "$SB/bin/pm2" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$SB/tmp/pm2.calls"
[ "\$1" = jlist ] || exit 0
cat <<JSON
[{"name":"default-api","pid":$DAEMON,"pm2_env":{"status":"online","exec_mode":"fork_mode","pm_cwd":"$SB/default-api","pm_out_log_path":"$SB/pm2/logs/default-api-out.log","pm_err_log_path":"$SB/pm2/logs/default-api-error.log"}},
 {"name":"sms-api","pid":0,"pm2_env":{"status":"stopped","exec_mode":"fork_mode","pm_cwd":"$SB/sms-api","pm_out_log_path":"$SB/pm2/logs/sms-api-out.log","pm_err_log_path":"$SB/pm2/logs/sms-api-error.log"}}]
JSON
EOF
  chmod +x "$SB/bin/pm2"
  : > "$SB/tmp/pm2.calls"
  RUN=(env -i "PATH=$PATH" "HOME=$SB/home" "TMPDIR=$SB/tmp" "PM2_HOME=$SB/pm2" "PM2_BIN=$SB/bin/pm2"
       "DEFAULT_API_DIR=$SB/default-api" "SMS_API_DIR=$SB/sms-api" "LOGROTATE_CONF_DIR=$SB/etc/logrotate.d"
       "CRON_DAILY_DIR=$SB/etc/cron.daily" "BACKUP_DIR=$SB/backups" "NGINX_CONF_DIR=$SB/etc/nginx"
       "SYSLOG_TAG=" "REQUIRE_ROOT=0")
  CONF="$SB/etc/logrotate.d/mcm-pm2-logs"
  JOB="$SB/etc/cron.daily/mcm-service-logs"
}
script() { "${RUN[@]}" bash "$SCRIPT" "$@"; }
# Everything in the sandbox but its scratch directory: names, kinds, modes,
# owners, sizes, times and contents. Two equal digests: nothing was changed.
digest() {
  ( cd "$SB" && find . -path ./tmp -prune -o -printf '%p %y %m %U:%G %s %T@ %l\n' | LC_ALL=C sort
    cd "$SB" && find . -path ./tmp -prune -o -type f -exec sha256sum {} + | LC_ALL=C sort ) | sha256sum | cut -d' ' -f1
}
# The same without modes and owners, as a list: what differs between two of these was written.
contents() { ( cd "$SB" && find . -path ./tmp -prune -o -type f -printf '%p %s %T@ ' -exec sha256sum {} \; | awk '{ print $1, $2, $3, $4 }' | LC_ALL=C sort ); }
sha() { sha256sum "$1" | cut -d' ' -f1; }

# A process that appends numbered lines to a log file it holds open.
#   reopen  reopens the file under its name on SIGUSR2, as pm2's daemon does
#   hold    never reopens (winston, morgan, a createWriteStream)
#   pause   writes 100 lines, waits for <ctl>/resume holding the file open, writes 100 more
make_writer() {
  cat > "$SB/bin/writer.sh" <<'EOF'
#!/usr/bin/env bash
LOG=$2; MODE=$3; CTL=$4
exec 3>> "$LOG"
case "$MODE" in reopen) trap 'exec 3>> "$LOG"' USR2 ;; *) trap '' USR2 ;; esac
i=0
if [ "$MODE" = pause ]; then
  while [ $i -lt 100 ]; do i=$((i + 1)); echo "line $i" >&3; done
  : > "$CTL/paused"
  until [ -e "$CTL/resume" ]; do sleep 0.05; done
  while [ $i -lt 200 ]; do i=$((i + 1)); echo "line $i" >&3; done
else
  : > "$CTL/started"
  until [ -e "$CTL/stop" ]; do i=$((i + 1)); echo "line $i" >&3; done
fi
exec 3>&-
echo "$i" > "$CTL/count"
EOF
}
start_writer() { # <log file> <mode> <control directory> -> WRITER
  mkdir -p "$3"; rm -f "$3"/*
  bash "$SB/bin/writer.sh" "PM2 v0.0.0: God Daemon (sandbox writer)" "$1" "$2" "$3" & WRITER=$!
  PIDS="$PIDS $WRITER"
}
wait_for() { local n=0; until [ -e "$1" ]; do sleep 0.05; n=$((n + 1)); [ $n -lt 400 ] || return 1; done; }
# Every number from 1 to <last> must be in these files (plain or .gz), once.
account() {
  local last="$1" f; shift
  for f in "$@"; do
    [ -e "$f" ] || continue
    case "$f" in *.gz) gzip -dc < "$f" ;; *) cat "$f" ;; esac
  done | awk -v last="$last" '
    /^line [0-9]+$/ { seen[$2]++; next } { bad++ }
    END { for (i = 1; i <= last; i++) { if (!(i in seen)) missing++; else if (seen[i] > 1) twice++ }
          printf "missing=%d twice=%d malformed=%d\n", missing, twice, bad }'
}

# ============================================================== 1. arguments
fresh
BEFORE=$(digest)
OUT=$(script 2>&1); RC=$?
is "no argument: completes" "$RC" 0
is "no argument: nothing in the sandbox was changed" "$(digest)" "$BEFORE"
if [ -n "$LOGROTATE" ]; then
  has "no argument: says it only reported, and how to apply" "$OUT" "report only - nothing was changed. Re-run with --apply"
  has "no argument: shows the retention in force (30 rotations)" "$OUT" "30 rotated files kept per log"
  has "no argument: shows the retention in force (7 and 90 days)" "$OUT" "compressed once the last line is 7 days old, deleted once it is 90 days old"
  has "no argument: says what the modes are now" "$OUT" "modes now: directory 755 $MYIDS; files 3 x 644"
  has "no argument: says what the modes would become" "$OUT" "would become: directory 700, every file 600, all owned by $MYIDS"
  has "no argument: says which user the service runs as, found from its pm2 process" "$OUT" "runs as $ME (its pm2 process, pid $DAEMON)"
fi
for bad in "--nope" "--apply extra" "extra --apply" "--apply --apply" "--scrub-old --scrub-old" "--scrub-old --nope" "-apply" "--APPLY"; do
  # shellcheck disable=SC2086
  ERR=$(script $bad 2>&1 > /dev/null); RC=$?
  is "'$bad' is refused with exit 2" "$RC" 2
  has "'$bad' says STOPPING on stderr" "$ERR" "STOPPING:"
done
ERR=$(script "" 2>&1 > /dev/null); RC=$?
is "an empty argument is refused with exit 2" "$RC" 2
ERR=$("${RUN[@]}" PM2_KEEP_ROTATIONS=many bash "$SCRIPT" 2>&1 > /dev/null); RC=$?
is "a setting that is not a number is refused with exit 2" "$RC" 2
is "none of the refused runs changed anything" "$(digest)" "$BEFORE"
is "pm2 was only ever asked for its list" "$(sort -u "$SB/tmp/pm2.calls" | tr '\n' ' ')" "jlist "

if [ -z "$LOGROTATE" ]; then
  echo "# SKIP: logrotate is not installed (apt-get install logrotate). The script cannot check the file it"
  echo "# SKIP: writes without it and refuses to run, so every test that installs or rotates is skipped."
  [ "${REQUIRE_LOGROTATE:-0}" = 0 ] || no "logrotate is installed (REQUIRE_LOGROTATE=1)"
else

# ================================================================== 2. --apply
[ $AM_ROOT = 1 ] && chown 12345:12345 "$SB/default-api/logs" "$SB/default-api/logs/api.log"   # as on the host: an owner with no account
contents > "$SB/tmp/before.list"
OUT=$(script --apply 2>&1); RC=$?
is "--apply: completes" "$RC" 0
contents > "$SB/tmp/after.list"
WRITTEN=$(diff "$SB/tmp/before.list" "$SB/tmp/after.list" | sed -n 's/^> \([^ ]*\) .*/\1/p' | sed -E 's/[0-9]{8}-[0-9]{6}/STAMP/' | tr '\n' ' ')
is "--apply: wrote the two files and the record of the old modes, and nothing else" "$WRITTEN" "./backups/modes-before-STAMP.txt ./etc/cron.daily/mcm-service-logs ./etc/logrotate.d/mcm-pm2-logs "
is "--apply: changed or removed no file that was there" "$(diff "$SB/tmp/before.list" "$SB/tmp/after.list" | grep -c '^<')" 0
cat > "$SB/tmp/expected.conf" <<EOF
$SB/pm2/logs/*.log {
    su $ME $MYGROUP
    weekly
    maxsize 100M
    rotate 30
    dateext
    missingok
    notifempty
    nocreate
    compress
    delaycompress
    sharedscripts
    postrotate
        pid=\$(cat $SB/pm2/pm2.pid 2>/dev/null) || exit 0
        [ -n "\$pid" ] || exit 0
        grep -a -q 'God Daemon' "/proc/\$pid/cmdline" 2>/dev/null || exit 0
        kill -USR2 "\$pid" 2>/dev/null || true
    endscript
}
EOF
is "--apply: the logrotate file is exactly the expected stanza" "$(grep -v '^#' "$CONF" | diff - "$SB/tmp/expected.conf" && echo same)" "same"
is "--apply: the logrotate file is mode 644" "$(stat -c %a "$CONF")" 644
fails "--apply: the logrotate file names neither copytruncate nor a pm2 command" grep -Eq '^[[:space:]]*(copytruncate|pm2 )' "$CONF"
holds "--apply: the real logrotate reads it without an error" "$LOGROTATE" -d -s "$SB/tmp/check.state" "$CONF"
is "--apply: the daily job is mode 755" "$(stat -c %a "$JOB")" 755
holds "--apply: the daily job parses" bash -n "$JOB"
cat > "$SB/tmp/expected.settings" <<EOF
LOG_DIRS="\${LOG_DIRS:-$SB/default-api/logs=$MYIDS $SB/sms-api/logs=$MYIDS}"
COMPRESS_AFTER_DAYS="\${COMPRESS_AFTER_DAYS:-7}"
DELETE_AFTER_DAYS="\${DELETE_AFTER_DAYS:-90}"
API_LOG_RENAME_MB="\${API_LOG_RENAME_MB:-50}"
SYSLOG_TAG="\${SYSLOG_TAG-mcm-service-logs}"
NO_ARGUMENT_MEANS="run"
EOF
is "--apply: the daily job carries exactly the expected settings" "$(sed -n '/^# >>> settings/,/^# <<< settings/p' "$JOB" | grep -v '^#' | diff - "$SB/tmp/expected.settings" && echo same)" "same"
is "--apply: the rest of the daily job is the file in the repository, line for line" \
   "$(diff <(sed '/^# >>> settings/,/^# <<< settings/d' "$JOB") <(sed '/^# >>> settings/,/^# <<< settings/d' "$SWEEPER") && echo same)" "same"
is "--apply: default-api's log directory is owner-only, the service's user" "$(stat -c '%a %u:%g' "$SB/default-api/logs")" "700 $MYIDS"
is "--apply: the SMS service's log directory is owner-only" "$(stat -c '%a %u:%g' "$SB/sms-api/logs")" "700 $MYIDS"
is "--apply: every log file in both is 600 and the service user's" "$(find "$SB/default-api/logs" "$SB/sms-api/logs" -type f -printf '%m %U:%G\n' | sort -u)" "600 $MYIDS"
is "--apply: pm2's own log files were left as they were" "$(find "$SB/pm2/logs" -type f -printf '%m\n' | sort -u)" "644"
if [ $AM_ROOT = 1 ]; then
  is "--apply: the record holds what the directory was (another owner, 755)" "$(grep -c "^755 12345:12345 $SB/default-api/logs\$" "$SB"/backups/modes-before-*.txt)" 1
else
  ok "--apply: the record holds what the directory was # SKIP the change of owner needs root; the modes are checked"
fi
is "--apply: the record has a line for each of the six items changed" "$(wc -l < "$(ls "$SB"/backups/modes-before-*.txt)")" 6
has "--apply: says how to back out" "$OUT" "To back out: rm $CONF $JOB"
is "--apply: pm2 was asked for its list and told nothing" "$(grep -vc '^jlist$' "$SB/tmp/pm2.calls")" 0

BEFORE=$(digest)
OUT=$(script --apply 2>&1); RC=$?
is "a second --apply: completes" "$RC" 0
has "a second --apply: finds nothing left to do" "$OUT" "nothing to do"
is "a second --apply: changed nothing at all" "$(digest)" "$BEFORE"
OUT=$(script 2>&1)
is "a report after --apply: changed nothing" "$(digest)" "$BEFORE"
has "a report after --apply: says the files are in place" "$OUT" "already in place, identical"

# ===================================================== 3. replacing, and failing
OLD=$(sha "$CONF"); OLDJOB=$(sha "$JOB")
OUT=$("${RUN[@]}" PM2_KEEP_ROTATIONS=45 bash "$SCRIPT" --apply 2>&1); RC=$?
is "a changed setting: --apply completes" "$RC" 0
holds "a changed setting: the file now carries it" grep -q '^    rotate 45$' "$CONF"
is "a changed setting: the file it replaced is kept, byte for byte" "$(sha "$(ls "$SB"/backups/mcm-pm2-logs.before-* | head -1)")" "$OLD"
is "a changed setting: the daily job, which did not change, was not rewritten" "$(sha "$JOB")" "$OLDJOB"
is "a changed setting: no backup or anything else was left inside logrotate's directory" "$(ls "$SB/etc/logrotate.d" | tr '\n' ' ')" "mcm-pm2-logs "

# A template the real logrotate does not accept: caught before anything is written.
sed 's/^    rotate /    rotat /' "$TEMPLATE" > "$SB/tmp/broken.tmpl"
BEFORE=$(digest); OLD=$(sha "$CONF")
OUT=$("${RUN[@]}" "LOGROTATE_TEMPLATE=$SB/tmp/broken.tmpl" bash "$SCRIPT" --apply 2>&1); RC=$?
fails "a broken config: --apply does not complete" [ "$RC" = 0 ]
has "a broken config: says STOPPING" "$OUT" "STOPPING: logrotate does not accept the file this would write"
is "a broken config: the file in place is still the previous one" "$(sha "$CONF")" "$OLD"
is "a broken config: nothing at all was changed" "$(digest)" "$BEFORE"

# A file that passes in the scratch directory but fails once installed: put back.
cat > "$SB/bin/logrotate-fails-installed" <<EOF
#!/usr/bin/env bash
for a in "\$@"; do case "\$a" in "$SB/etc/logrotate.d"/*) echo "error: stub: the installed file is refused"; exit 1 ;; esac; done
exec "$LOGROTATE" "\$@"
EOF
chmod +x "$SB/bin/logrotate-fails-installed"
OLD=$(sha "$CONF"); OLDJOB=$(sha "$JOB")
OUT=$("${RUN[@]}" PM2_KEEP_ROTATIONS=60 "LOGROTATE_BIN=$SB/bin/logrotate-fails-installed" bash "$SCRIPT" --apply 2>&1); RC=$?
fails "a file that fails once installed: --apply does not complete" [ "$RC" = 0 ]
has "a file that fails once installed: says it was put back" "$OUT" "It was put back as it was"
is "a file that fails once installed: the previous file is restored, byte for byte" "$(sha "$CONF")" "$OLD"
is "a file that fails once installed: the daily job is untouched" "$(sha "$JOB")" "$OLDJOB"
rm -f "$CONF"
OUT=$("${RUN[@]}" "LOGROTATE_BIN=$SB/bin/logrotate-fails-installed" bash "$SCRIPT" --apply 2>&1); RC=$?
fails "a file that fails once installed, none before it: --apply does not complete" [ "$RC" = 0 ]
fails "a file that fails once installed, none before it: the new file is removed again" [ -e "$CONF" ]

# Somebody else already rotates pm2's logs: refuse rather than fight.
printf '%s/pm2/logs/*.log {\n    copytruncate\n}\n' "$SB" > "$SB/etc/logrotate.d/pm2-root"
BEFORE=$(digest)
OUT=$(script --apply 2>&1); RC=$?
fails "another rotation of the same logs: --apply does not complete" [ "$RC" = 0 ]
has "another rotation of the same logs: says which file" "$OUT" "another logrotate file already names"
is "another rotation of the same logs: nothing was changed" "$(digest)" "$BEFORE"
is "in all of it pm2 was only ever asked for its list" "$(sort -u "$SB/tmp/pm2.calls" | tr '\n' ' ')" "jlist "

# ====== 3b. default-api's SECOND log directory (dist/logs/): the daily job and the modes
# Two of default-api's files write their logs one directory deeper than the
# rest do. It is covered like the first - and nothing else under dist/ is touched.
fresh
DL="$SB/default-api/dist/logs"; mkdir -p "$DL"
D10=$(day 10)
printf '{"level":"info","message":"x"}\n' > "$DL/combined-$TODAY.log"
for i in $(seq 1 50); do echo "line $i"; done > "$DL/errors-$D10.log"; touch -d "10 days ago" "$DL/errors-$D10.log"
printf '"use strict";\n' > "$SB/default-api/dist/app.js"
chmod 755 "$SB/default-api/dist" "$DL"; chmod 644 "$DL"/* "$SB/default-api/dist/app.js"
BEFORE=$(digest)
OUT=$(script 2>&1); RC=$?
is "a second log directory: the report completes and changes nothing" "$RC $(digest)" "0 $BEFORE"
has "a second log directory: the report names it, apart from the first" "$OUT" "default-api's dist/logs: $DL - 2 files"
has "a second log directory: ...and what it is now" "$(printf '%s' "$OUT" | grep -A6 "default-api's dist/logs: " | grep 'modes now')" "modes now: directory 755 $MYIDS; files 2 x 644"
OUT=$(script --apply 2>&1); RC=$?
is "a second log directory: --apply completes" "$RC" 0
holds "a second log directory: the daily job is told of it, between the two it knew" grep -qF "LOG_DIRS=\"\${LOG_DIRS:-$SB/default-api/logs=$MYIDS $DL=$MYIDS $SB/sms-api/logs=$MYIDS}\"" "$JOB"
is "a second log directory: it is owner-only, the service's user" "$(stat -c '%a %u:%g' "$DL")" "700 $MYIDS"
is "a second log directory: every log file in it is 600" "$(find "$DL" -type f -printf '%m %U:%G\n' | sort -u)" "600 $MYIDS"
is "NEGATIVE CONTROL a second log directory: dist/ itself and the code beside it are left exactly as they were" "$(stat -c '%a' "$SB/default-api/dist" "$SB/default-api/dist/app.js" | tr '\n' ' ')" "755 644 "
"${RUN[@]}" bash "$JOB" > /dev/null 2>&1; RC=$?
is "a second log directory: the daily job completes" "$RC" 0
holds "a second log directory: a finished file there is compressed" [ -e "$DL/errors-$D10.log.gz" ]
is "a second log directory: ...with every line in it, once" "$(account 50 "$DL/errors-$D10.log.gz")" "missing=0 twice=0 malformed=0"
holds "a second log directory: today's file there is left alone" [ -f "$DL/combined-$TODAY.log" ]
is "a second log directory: nothing but log files was ever in the job's way: the code is byte for byte what it was" "$(cat "$SB/default-api/dist/app.js")" '"use strict";'

# ============================ 4. pm2's logs: rename, signal, reopen - no line lost
fresh; make_writer
script --apply > /dev/null 2>&1 || no "sandbox for the rotation test could not be set up"
start_writer "$SB/pm2/logs/writer-out.log" reopen "$SB/ctl/w1"
echo "$WRITER" > "$SB/pm2/pm2.pid"          # the writer stands where pm2's daemon stands
wait_for "$SB/ctl/w1/started"
mkdir -p "$SB/collected"; ROUNDS=0; REOPENED=0; PACKED=0
for round in 1 2 3 4 5; do
  sleep 0.1
  "$LOGROTATE" -f -s "$SB/tmp/rotate.state" "$CONF" > "$SB/tmp/rotate.out" 2>&1 && ROUNDS=$((ROUNDS + 1))
  wait_for "$SB/pm2/logs/writer-out.log" && REOPENED=$((REOPENED + 1))
  [ -z "$(ls "$SB"/pm2/logs/writer-out.log-*.gz 2>/dev/null)" ] || PACKED=$((PACKED + 1))
  # The date is in a rotated file's name, so a second rotation the same day needs it out of the way.
  for f in "$SB"/pm2/logs/writer-out.log-*; do [ -e "$f" ] && mv "$f" "$SB/collected/round-$round"; done
done
sleep 0.1; : > "$SB/ctl/w1/stop"; wait_for "$SB/ctl/w1/count"; LAST=$(cat "$SB/ctl/w1/count")
is "rename + reopen: the real logrotate ran the generated file five times, forced" "$ROUNDS" 5
is "rename + reopen: the writer reopened its log under its own name every time" "$REOPENED" 5
is "rename + reopen: the file being written to was never compressed" "$PACKED" 0
is "rename + reopen: five rotated files" "$(ls "$SB/collected" | wc -l)" 5
holds "rename + reopen: the writer wrote throughout (more than 1000 lines)" [ "$LAST" -gt 1000 ]
is "rename + reopen: every one of the $LAST lines is in the rotated files plus the live file, once" \
   "$(account "$LAST" "$SB"/collected/* "$SB/pm2/logs/writer-out.log")" "missing=0 twice=0 malformed=0"
holds "rename + reopen: lines went on arriving in the live file after the last rotation" [ -s "$SB/pm2/logs/writer-out.log" ]

# The control: the same stanza without delaycompress, and a writer that never
# reopens. logrotate compresses the file while it is being written to and
# removes it; what the writer writes afterwards is in no file. The count must
# say so - if it did not, the "missing=0" above would prove nothing.
grep -v '^    delaycompress$' "$CONF" > "$SB/tmp/unsafe.conf"; chmod 644 "$SB/tmp/unsafe.conf"
rm -f "$SB"/pm2/logs/writer-out.log*
start_writer "$SB/pm2/logs/writer-out.log" hold "$SB/ctl/w2"
echo "$WRITER" > "$SB/pm2/pm2.pid"
wait_for "$SB/ctl/w2/started"; sleep 0.2
"$LOGROTATE" -f -s "$SB/tmp/unsafe.state" "$SB/tmp/unsafe.conf" > /dev/null 2>&1
sleep 0.3; : > "$SB/ctl/w2/stop"; wait_for "$SB/ctl/w2/count"; LAST=$(cat "$SB/ctl/w2/count")
LOST=$(account "$LAST" "$SB"/pm2/logs/writer-out.log* | sed -E 's/missing=([0-9]+).*/\1/')
holds "control: compressed at once and never reopened, lines ARE lost and the count shows it ($LOST of $LAST)" [ "$LOST" -gt 0 ]

# ================== 5. the services' logs: nothing a process has open is touched
fresh; make_writer
script --apply > /dev/null 2>&1 || no "sandbox for the daily job test could not be set up"
L="$SB/default-api/logs"
D10=$(day 10); D12=$(day 12)
for i in $(seq 1 300); do echo "line $i"; done > "$L/combined-$D10.log"; touch -d "10 days ago" "$L/combined-$D10.log"
FINISHED_MTIME=$(stat -c %Y "$L/combined-$D10.log")
printf 'kept\n' > "$L/requests-$(day 89).log.1"; gzip "$L/requests-$(day 89).log.1"; touch -d "89 days ago" "$L/requests-$(day 89).log.1.gz"
printf 'old\n' > "$L/requests-$(day 91).log.1"; gzip "$L/requests-$(day 91).log.1"; touch -d "91 days ago" "$L/requests-$(day 91).log.1.gz"
printf 'old\n' > "$L/did-$(day 95).log"; touch -d "95 days ago" "$L/did-$(day 95).log"
printf 'young\n' > "$L/errors-$(day 3).log"; touch -d "3 days ago" "$L/errors-$(day 3).log"
printf 'whose is this\n' > "$L/notes.txt"; touch -d "200 days ago" "$L/notes.txt"
printf 'old leftover\n' > "$L/api.log.1"; touch -d "20 days ago" "$L/api.log.1"
touch -d "200 days ago" "$L/requests-$TODAY.log"     # today's by its name, whatever its time says
# winston: opened once, on the day in its name, and held open since. Quiet for ten days.
start_writer "$L/errors-$D10.log" pause "$SB/ctl/held"
wait_for "$SB/ctl/held/paused"; touch -d "10 days ago" "$L/errors-$D10.log"

BEFORE=$(digest)
OUT=$("${RUN[@]}" bash "$JOB" --dry-run 2>&1); RC=$?
is "the daily job, --dry-run: completes" "$RC" 0
is "the daily job, --dry-run: changed nothing" "$(digest)" "$BEFORE"
has "the daily job, --dry-run: would compress the finished file" "$OUT" "would compress combined-$D10.log"
has "the daily job, --dry-run: would leave the file a process has open" "$OUT" "errors-$D10.log: last written 10 days ago but a process has it open - left alone"
ERR=$("${RUN[@]}" bash "$JOB" --nope 2>&1 > /dev/null); RC=$?
is "the daily job: an unknown argument is refused with exit 2" "$RC" 2
is "the daily job: the refused run changed nothing" "$(digest)" "$BEFORE"
OUT=$("${RUN[@]}" bash "$SWEEPER" 2>&1); RC=$?
is "the copy in the repository, no argument and no settings: refuses, exit 2" "$RC" 2
if [ $AM_ROOT = 0 ]; then
  ERR=$("${RUN[@]}" REQUIRE_ROOT=1 bash "$JOB" 2>&1 > /dev/null); RC=$?
  is "the daily job refuses to run as anybody but root, who alone sees every open file" "$RC" 3
else
  ok "the daily job refuses to run as anybody but root # SKIP this run is root"
fi

# morgan: api.log, held open and written to all the while.
: > "$L/api.log"
start_writer "$L/api.log" hold "$SB/ctl/api"
wait_for "$SB/ctl/api/started"
n=0; until [ "$(stat -c %s "$L/api.log")" -ge 1200000 ]; do sleep 0.05; n=$((n + 1)); [ $n -lt 600 ] || break; done
OUT=$("${RUN[@]}" API_LOG_RENAME_MB=1 bash "$JOB" 2>&1); RC=$?          # no argument: as cron runs it
is "the daily job, as cron runs it: completes" "$RC" 0
RENAMED=$(ls "$L"/api.log-[0-9]* 2>/dev/null | head -1)
holds "api.log: renamed once over the size" [ -n "$RENAMED" ]
fails "api.log: no file was put in its place, and it was not truncated" [ -e "$L/api.log" ]
"${RUN[@]}" API_LOG_RENAME_MB=1 bash "$JOB" > /dev/null 2>&1
fails "api.log: the renamed file is not compressed while the service is writing to it" [ -e "$RENAMED.gz" ]
sleep 0.1; : > "$SB/ctl/api/stop"; wait_for "$SB/ctl/api/count"; LAST=$(cat "$SB/ctl/api/count")
is "api.log: every one of the $LAST lines is in the renamed file, once - the writer never noticed" \
   "$(account "$LAST" "$RENAMED" "$L/api.log")" "missing=0 twice=0 malformed=0"
touch -d "10 days ago" "$RENAMED"
"${RUN[@]}" API_LOG_RENAME_MB=1 bash "$JOB" > /dev/null 2>&1
holds "api.log: once nobody has it open, and it is old enough, it is compressed" [ -e "$RENAMED.gz" ]
is "api.log: every line is in the compressed file, once" "$(account "$LAST" "$RENAMED.gz")" "missing=0 twice=0 malformed=0"

holds "a finished file: compressed" [ -e "$L/combined-$D10.log.gz" ]
fails "a finished file: the original is gone" [ -e "$L/combined-$D10.log" ]
is "a finished file: every line is in the compressed file, once" "$(account 300 "$L/combined-$D10.log.gz")" "missing=0 twice=0 malformed=0"
is "a finished file: the compressed file is 600, the service user's, with the original's time" \
   "$(stat -c '%a %u:%g %Y' "$L/combined-$D10.log.gz")" "600 $MYIDS $FINISHED_MTIME"
is "a file a process has open: still there, and not compressed" "$(ls "$L" | grep "^errors-$D10" | tr '\n' ' ')" "errors-$D10.log "
holds "a leftover of an older rotation (api.log.1): compressed" [ -e "$L/api.log.1.gz" ]
holds "89 days old: kept" [ -e "$L/requests-$(day 89).log.1.gz" ]
fails "91 days old: deleted" [ -e "$L/requests-$(day 91).log.1.gz" ]
fails "95 days old and never compressed: deleted" [ -e "$L/did-$(day 95).log" ]
holds "3 days old: left plain" [ -f "$L/errors-$(day 3).log" ]
holds "today's file: left alone whatever its time says" [ -f "$L/requests-$TODAY.log" ]
holds "a name the job does not know: left alone" [ -f "$L/notes.txt" ]
is "files made since --apply (born 644) are 600 after the daily job" "$(find "$L" -type f -printf '%m\n' | sort -u)" "600"
is "no half-written file is left behind" "$(ls "$L" | grep -c '\.part$')" 0
# Now the file the process still holds is old enough to DELETE. It must still be there.
touch -d "100 days ago" "$L/errors-$D10.log"
OUT=$("${RUN[@]}" bash "$JOB" 2>&1)
holds "a file a process has open: not deleted either, at 100 days" [ -f "$L/errors-$D10.log" ]
: > "$SB/ctl/held/resume"; wait_for "$SB/ctl/held/count"
is "a file a process has open: all 200 lines, before and after, are in it" "$(account 200 "$L/errors-$D10.log")" "missing=0 twice=0 malformed=0"

# The control: what a job WITHOUT the open-file check would have done to it.
start_writer "$L/combined-$D12.log" pause "$SB/ctl/unguarded"
wait_for "$SB/ctl/unguarded/paused"
gzip "$L/combined-$D12.log"
: > "$SB/ctl/unguarded/resume"; wait_for "$SB/ctl/unguarded/count"
is "control: compressing a file a process has open loses what it writes next, and the count shows it" \
   "$(account 200 "$L/combined-$D12.log.gz" "$L/combined-$D12.log")" "missing=100 twice=0 malformed=0"

fi   # logrotate

# ================================================================ 6. --scrub-old
if [ -z "$NODE" ]; then
  echo "# SKIP: node is not installed: the scrub runs the logger's own redaction with it, and is not tested here."
  [ "${REQUIRE_NODE:-0}" = 0 ] || no "node is installed (REQUIRE_NODE=1)"
else
fresh
L="$SB/default-api/logs"; SL="$SB/sms-api/logs"
# Every value below is made up.
S_PAYMENT="FAKEsecretvalue987"; S_OTP="771904"; S_TOKEN="tokFAKE9f8e7d6c5b"; S_CARD="4242424242424242"
S_OTP2="880215"; S_PASSWORD="hunter2FAKE"; S_GZ="gzFAKEsecret555"; S_OLD="oldFAKEsecret444"; S_TODAY="todayFAKEsecret333"
S_TELNYX_TAIL="QwErTyUiOpAsDfGhJkLzXc"; S_TELNYX="KEY0A1B2C3D4E5F60718293A4B5C6D7E8F9_$S_TELNYX_TAIL"
S_TELNYX_TODAY_TAIL="ZxCvBnMaSdFgHjKlPoIuYt"; S_TELNYX_TODAY="KEY9F8E7D6C5B4A39281706F5E4D3C2B1A0_$S_TELNYX_TODAY_TAIL"
# Signed addresses: the signature (and the credential) is what opens the file.
S_SIGV4="0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0"; S_CRED="AKIAEXAMPLEFAKE0001"
S_OLDSIG="FAKEoldStyleSigAbCd9"; S_SIG="FAKEsigvalue0123456789abcdef"
{
  printf '\n[2026-09-20T10:00:00.000Z] Request: POST IP: 10.0.0.1 URL: api.example.test/api/fax/buy-did-numbers - Body: {"did":"+15550100"}\n'
  printf '[2026-09-20T10:00:00.100Z] Response: 200 - Body: {"data":{"payment_intent":"pi_3FAKEabc987_secret_%s"}}\n' "$S_PAYMENT"
  printf '\n[2026-09-20T10:00:01.000Z] Request: POST IP: 10.0.0.2 URL: api.example.test/api/verify-otp - Body: {"email":"a@example.test","otp":"%s"}\n' "$S_OTP"
  printf '[2026-09-20T10:00:01.100Z] Response: 200 - Body: {"success":true}\n'
  printf '\n[2026-09-20T10:00:02.000Z] Request: GET IP: 10.0.0.3 URL: api.example.test/api/logs/file?page=2&token=%s - Body: {}\n' "$S_TOKEN"
  printf '[2026-09-20T10:00:02.100Z] Response: 200 - Body: {"ok":true,"password":"*****"}\n'
  printf '\n[2026-09-20T10:00:03.000Z] Request: POST IP: 10.0.0.4 URL: api.example.test/api/pay - Body: {"note":"card %s was used","phone":"+15550102"}\n' "$S_CARD"
  printf '[2026-09-20T10:00:03.100Z] Response: 200 - Body: {"ok":true}\n'
  printf '\n[2026-09-20T10:00:04.000Z] Request: POST IP: 10.0.0.5 URL: api.example.test/api/login - Body: {"email_otp":"%s","password":"%s"}\n' "$S_OTP2" "$S_PASSWORD"
  printf '[2026-09-20T10:00:04.100Z] Response: 200 - Body: {"name":"caf\xc3\xa9 \xff\xfe bytes that are not text"}\n'
  printf '\n[2026-09-20T10:00:05.000Z] Request: POST IP: 10.0.0.8 URL: api.example.test/api/fax/upload-url - Body: {"name":"file.pdf"}\n'
  printf '[2026-09-20T10:00:05.100Z] Response: 200 - Body: {"upload_url":"https://uploads.example.test/faxes/abc/file.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=%s%%2F20260920%%2Fus-east-1%%2Fs3%%2Faws4_request&X-Amz-Date=20260920T100005Z&X-Amz-Expires=3600&X-Amz-Signature=%s&X-Amz-SignedHeaders=host"}\n' "$S_CRED" "$S_SIGV4"
  printf '\n[2026-09-20T10:00:06.000Z] Request: POST IP: 10.0.0.9 URL: api.example.test/api/fax/webhook - Body: {"link":"https://media.example.test/fax/preview/doc-1.pdf?AWSAccessKeyId=AKIAEXAMPLEFAKE0002&Expires=1790000000&Signature=%s%%3D"}\n' "$S_OLDSIG"
  printf '[2026-09-20T10:00:06.100Z] Response: 200 - Body: {"ok":true}\n'
  printf 'a last line with no newline at its end'
} > "$L/requests-2026-09-20.log"
cp "$L/requests-2026-09-20.log" "$SB/tmp/original.log"
printf '[2026-09-19T10:00:00.000Z] Request: POST IP: 10.0.0.6 URL: api.example.test/api/x - Body: {"client_secret":"%s"}\nplain\n' "$S_OLD" > "$L/requests-2026-09-19.log.1"
printf 'before\n[2026-09-18T10:00:00.000Z] Response: 200 - Body: {"otp":"%s"}\nafter\n' "$S_GZ" | gzip > "$L/requests-2026-09-18.log.1.gz"
printf '[2026-09-17T10:00:00.000Z] Request: GET IP: 10.0.0.7 URL: api.example.test/api/ping - Body: {}\n' > "$L/requests-2026-09-17.log"
printf '[%sT00:10:00.000Z] Response: 200 - Body: {"otp":"%s"}\nan ordinary line\n' "$TODAY" "$S_TODAY" > "$L/requests-$TODAY.log"
# What the live SMS service wrote today: the carrier's key, in the file it is still appending to.
printf '[%sT00:20:00.000Z] Request: POST sms.example.test/api/v1/fax/send - Body: {"to":"+15550103","telnyx_details":{"telnyx_api_key":"%s","telnyx_fax_app_id":"2755550001"}}\n' "$TODAY" "$S_TELNYX_TODAY" > "$SL/requests-$TODAY.log"
printf '[2026-09-21T10:00:00.000Z] Request: POST sms.example.test/api/v1/fax/send - Body: {"to":"+15550101","telnyx_details":{"telnyx_api_key":"%s","telnyx_fax_app_id":"2755550001"}}\n[2026-09-21T10:00:00.200Z] Response: 200 - Body: {"queued":true}\n' "$S_TELNYX" > "$SL/requests-2026-09-21.log"
printf '[2026-09-21T10:00:01.000Z] Request: POST sms.example.test/api/v1/fax/webhook - Body: {"media_url":"https://files.example.test/preview/fax-1.pdf?sig=%s&page=1"}\n' "$S_SIG" >> "$SL/requests-2026-09-21.log"
# The other logs a service writes, which hold the address of a fax document:
# the whole answer of an internal call (combined-), and the line of the request
# that fetched one (api.log and its rotated copies). The file name is what
# opens the document; `c-1` is whose it is.
S_DOC="FAKEdoc21281509aaaa4bbb.pdf"; S_DOC2="FAKEdoc0c0ffee5d00d.pdf"
printf '{"level":"info","message":"Sms API call successful: http://localhost:3004/api/v1/fax/list","responseData":{"data":{"result":{"rows":[{"faxId":"f-1","storedMediaUrl":"https://api.example.test/api/media/direct/c-1/fax/%s","pageCount":2}]}}},"timestamp":"2026-09-20T10:00:00.000Z"}\n{"level":"info","message":"an ordinary line"}\n' "$S_DOC" > "$L/combined-2026-09-20.log"
printf 'GET /api/media/direct/c-1/fax/%s 200 3.1 ms 48213\nPOST /api/login 422 35.1 ms 93\n' "$S_DOC2" > "$L/api.log.1"
printf 'GET /api/media/direct/c-1/fax/%s 200 2.0 ms 48213\n' "$S_DOC2" | gzip > "$L/api.log.2.gz"
printf 'GET /api/media/direct/c-1/fax/%s 200 2.0 ms 48213\nGET /api/user/info 200 1.0 ms 512\n' "$S_DOC" > "$L/api.log"   # the one being appended to
printf '{"level":"error","message":"nothing to hide here"}\n' > "$L/errors-2026-09-20.log"
# The gaps the first hour of the logs showed (2 October 2026), each in a file of its own kind:
#   a sign-in with Google posts `credential`, the person's ID token (three runs of base64url)
#   the document's address in the form the platform uses inside itself - an `endpoint`, the media service's own address
#   default-api's SECOND log directory, dist/logs/, which two of its files write into
#   the line pm2's log gets when the support sign-in code is used: the person's address
S_JWT="FAKEpayloadZm9yLXRoaXMtdGVzdC1vbmx5"; S_DOC3="FAKEdoc5eed5eed5eed.pdf"; S_DOC4="FAKErecording_1790000000-442.mp4"; S_MAIL="adaFAKElovelace"
printf '[2026-09-16T10:00:00.000Z] Request: POST IP: 10.0.0.9 URL: api.example.test/api/auth/google - Body: {"credential":"eyJhbGciOiJSUzI1NiJ9.eyJ%s.c2lnbmF0dXJlLW1hZGUtdXA","device_id":"d-1"}\n[2026-09-16T10:00:00.100Z] Response: 200 - Body: {"success":true}\n' "$S_JWT" > "$L/requests-2026-09-16.log"
printf '{"endpoint":"direct/c-1/fax/%s","error":"AxiosError: Request failed with status code 404","level":"error","message":"Media server call failed"}\n{"level":"info","message":"Media server call successful: http://localhost:3005/api/v1/direct/c-1/video_recording/%s","responseStatus":200}\n{"level":"info","message":"an ordinary line"}\n' "$S_DOC3" "$S_DOC4" > "$L/combined-2026-09-16.log"
mkdir -p "$SB/default-api/dist/logs"; DL="$SB/default-api/dist/logs"
printf '{"endpoint":"direct/c-1/fax/%s","error":"x","level":"error","message":"Tenant API call failed"}\n' "$S_DOC3" > "$DL/errors-2026-09-16.log"
printf '{"level":"info","message":"Tenant API call successful: http://localhost:3002/api/v1/x?token=%s"}\n' "$S_TOKEN" > "$DL/combined-$TODAY.log"
printf '2026-09-20T10:00:00: [MASTER_OTP] bypass used email=%s@example.test device=d-1 ip=203.0.113.9 env=production\n' "$S_MAIL" >> "$SB/pm2/logs/default-api-error.log"
printf '2026-09-10T10:00:00: [MASTER_OTP] bypass used email=%s@example.test device=d-2 ip=203.0.113.9 env=production\nan ordinary line\n' "$S_MAIL" > "$SB/pm2/logs/default-api-error.log-20260913"
printf 'GET /api/x?token=%s 200\n' "$S_TOKEN" | gzip > "$SB/pm2/logs/default-api-out.log-20260906.gz"
printf 'GET /api/x?token=%s 200\n' "$S_TOKEN" > "$SB/pm2/logs/some-other-app-out.log"   # not a log of either service: never read
touch -d '2026-09-20 12:00:00 UTC' "$L/requests-2026-09-20.log" "$L/requests-2026-09-19.log.1" "$L/requests-2026-09-18.log.1.gz" "$L/requests-2026-09-17.log" "$SL/requests-2026-09-21.log" \
  "$L/combined-2026-09-20.log" "$L/api.log.1" "$L/api.log.2.gz" "$L/errors-2026-09-20.log"
APILOG_BEFORE=$(stat -c '%i %s' "$L/api.log")
OTHER_APP_BEFORE=$(stat -c '%i %s %Y' "$SB/pm2/logs/some-other-app-out.log")
MTIME=$(date -u -d '2026-09-20 12:00:00 UTC' +%s)
CLEAN_BEFORE=$(stat -c '%i %a %Y' "$L/requests-2026-09-17.log")
TODAYS_BEFORE=$(stat -c '%i %s' "$L/requests-$TODAY.log" "$SL/requests-$TODAY.log")
SECRETS="$S_PAYMENT $S_OTP $S_TOKEN $S_CARD $S_OTP2 $S_PASSWORD $S_GZ $S_OLD $S_TODAY $S_TELNYX_TAIL $S_TELNYX_TODAY_TAIL $S_SIGV4 $S_CRED $S_OLDSIG $S_SIG $S_DOC $S_DOC2 $S_JWT $S_DOC3 $S_DOC4 $S_MAIL"
leaked() { local s n=0; for s in $SECRETS; do printf '%s' "$1" | grep -qaF -- "$s" && n=$((n + 1)); done; echo $n; }
SCRUB=("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT")

BEFORE=$(digest)
OUT=$("${SCRUB[@]}" --scrub-old 2>&1); RC=$?
is "--scrub-old alone: completes" "$RC" 0
is "--scrub-old alone: changed nothing" "$(digest)" "$BEFORE"
SQ=$(printf '%s' "$OUT" | tr -s ' ')
has "--scrub-old alone: counts what it would do to the fixture (7 lines, 9 masks)" "$SQ" "requests-2026-09-20.log 22 lines, 7 would change, 9 masks would be applied"
has "--scrub-old alone: counts the .gz file too" "$(printf '%s' "$OUT" | grep 'requests-2026-09-18.log.1.gz' | tr -s ' ')" "3 lines, 1 would change, 1 masks"
has "--scrub-old alone: counts the SMS service's file" "$SQ" "requests-2026-09-21.log 3 lines, 2 would change, 2 masks"
has "--scrub-old alone: today's file is read and counted, and said to be scrubbed where it stands" "$SQ" \
    "requests-$TODAY.log 2 lines, 1 would change, 1 masks would be applied IN PLACE (the file is being appended to, or held open: same file, same size)"
has "--scrub-old alone: the carrier key the SMS service wrote today is counted too" "$SQ" \
    "requests-$TODAY.log 1 lines, 1 would change, 1 masks would be applied IN PLACE"
has "--scrub-old alone: GAP b - the ID token a sign-in with Google posted is counted" "$SQ" "requests-2026-09-16.log 2 lines, 1 would change, 1 masks would be applied"
has "--scrub-old alone: GAP a - the document's address in its two internal forms is counted" "$SQ" "combined-2026-09-16.log 3 lines, 2 would change, 2 masks would be applied"
has "--scrub-old alone: GAP d - default-api's second log directory is read: it has a section of its own" "$OUT" "default-api's dist/logs: $DL"
has "--scrub-old alone: GAP d - ...a finished file there is counted" "$SQ" "errors-2026-09-16.log 1 lines, 1 would change, 1 masks would be applied"
has "--scrub-old alone: GAP d - ...and the one it is appending to there, in place" "$SQ" "combined-$TODAY.log 1 lines, 1 would change, 1 masks would be applied IN PLACE"
has "--scrub-old alone: the service's own log at pm2 has a section" "$OUT" "default-api's own log at pm2: $SB/pm2/logs"
has "--scrub-old alone: ...the line written when the support sign-in code was used is counted, in the log pm2 writes to" "$SQ" "default-api-error.log 2 lines, 1 would change, 1 masks would be applied IN PLACE"
has "--scrub-old alone: ...and in a rotated copy of it, plain and .gz" "$SQ" "default-api-error.log-20260913 2 lines, 1 would change, 1 masks would be applied"
has "--scrub-old alone: ...the .gz one" "$(printf '%s' "$OUT" | grep 'default-api-out.log-20260906.gz' | tr -s ' ')" "1 lines, 1 would change, 1 masks"
lacks "--scrub-old alone: another application's log at pm2 is not read" "$OUT" "some-other-app"
has "--scrub-old alone: the combined log's fax document address is counted" "$SQ" "combined-2026-09-20.log 2 lines, 1 would change, 1 masks would be applied"
has "--scrub-old alone: a rotated access log is counted, plain and .gz" "$SQ" "api.log.1 2 lines, 1 would change, 1 masks would be applied"
has "--scrub-old alone: ...the .gz one" "$(printf '%s' "$OUT" | grep 'api.log.2.gz' | tr -s ' ')" "1 lines, 1 would change, 1 masks"
has "--scrub-old alone: GAP c - api.log itself is read and counted, and said to be scrubbed where it stands" "$SQ" \
    "api.log 2 lines, 1 would change, 1 masks would be applied IN PLACE"
has "--scrub-old alone: says it only reported, and counts the two ways of writing apart" "$OUT" \
    "report only - no file was changed. 12 files would be rewritten (20 lines, 22 masks), and 5 files that are being appended to or held open would be scrubbed in place (5 lines, 5 masks)."
is "--scrub-old alone: prints none of the values it would mask" "$(leaked "$OUT")" 0
OUT=$("${RUN[@]}" "REDACTION_HELPER=$SB/tmp/no-such-helper.js" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
fails "the helper missing: --scrub-old --apply stops" [ "$RC" = 0 ]
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" "NODE_BIN=$SB/bin/no-such-node" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
fails "node missing: --scrub-old --apply stops" [ "$RC" = 0 ]
is "the helper or node missing: nothing was changed" "$(digest)" "$BEFORE"

sleep 30 3< "$L/requests-2026-09-19.log.1" & HOLDER=$!; PIDS="$PIDS $HOLDER"; sleep 0.2
HELD_BEFORE=$(stat -c '%i %s' "$L/requests-2026-09-19.log.1")
OUT=$("${SCRUB[@]}" --scrub-old --apply 2>&1); RC=$?
is "--scrub-old --apply: completes" "$RC" 0
is "--scrub-old --apply: prints none of the values it masked" "$(leaked "$OUT")" 0
has "--scrub-old --apply: a file of an earlier day that a process has open is scrubbed where it stands - not skipped, not replaced" "$(printf '%s' "$OUT" | tr -s ' ')" \
    "requests-2026-09-19.log.1 2 lines, 1 changed, 1 masks applied IN PLACE"
is "--scrub-old --apply: ...it is the same file (inode) at the same size, and the process still has it" "$(stat -c '%i %s' "$L/requests-2026-09-19.log.1") $(readlink "/proc/$HOLDER/fd/3")" "$HELD_BEFORE $L/requests-2026-09-19.log.1"
fails "--scrub-old --apply: ...and no longer holds what it held" grep -qF "$S_OLD" "$L/requests-2026-09-19.log.1"
holds "--scrub-old --apply: ...its other line is byte for byte what it was" grep -qxF 'plain' "$L/requests-2026-09-19.log.1"
has "--scrub-old --apply: today's file is scrubbed where it stands" "$(printf '%s' "$OUT" | tr -s ' ')" \
    "requests-$TODAY.log 2 lines, 1 changed, 1 masks applied IN PLACE"
has "--scrub-old --apply: says what it did, the two ways of writing apart" "$OUT" \
    "DONE - 11 files rewritten (19 lines, 21 masks), and 6 files scrubbed in place (6 lines, 6 masks)."
kill "$HOLDER" 2>/dev/null; wait "$HOLDER" 2>/dev/null
OUT=$("${SCRUB[@]}" --apply --scrub-old 2>&1); RC=$?                       # the other order
is "--apply --scrub-old (the other order): completes" "$RC" 0
has "--apply --scrub-old (the other order): finds nothing left - a file scrubbed in place is not scrubbed twice" "$OUT" "DONE - 0 files rewritten (0 lines, 0 masks), and 0 files scrubbed in place (0 lines, 0 masks)."
is "after the scrub: none of the made-up secrets is in any scrubbed file (plain, .1, .gz, SMS service)" \
   "$(leaked "$(cat "$L/requests-2026-09-20.log" "$L/requests-2026-09-19.log.1" "$SL/requests-2026-09-21.log"; gzip -dc < "$L/requests-2026-09-18.log.1.gz")")" 0
fails "after the scrub: the carrier key is gone from the SMS service's log" grep -qF "KEY0A1B2C3D4E5F6" "$SL/requests-2026-09-21.log"
is "after the scrub: exactly the seven lines that held a secret changed; every other line is byte for byte the same" \
   "$(diff --old-line-format='%dn ' --new-line-format='' --unchanged-line-format='' "$SB/tmp/original.log" "$L/requests-2026-09-20.log")" "3 5 8 11 14 18 20 "
holds "after the scrub: a pre-signed upload address keeps its host, path, date and expiry; the credential and the signature are hidden" grep -qF \
   'https://uploads.example.test/faxes/abc/file.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=*****&X-Amz-Date=20260920T100005Z&X-Amz-Expires=3600&X-Amz-Signature=*****&X-Amz-SignedHeaders=host' "$L/requests-2026-09-20.log"
holds "after the scrub: an old-style signed link keeps its host, path and Expires; the Signature is hidden" grep -qF \
   'https://media.example.test/fax/preview/doc-1.pdf?AWSAccessKeyId=AKIAEXAMPLEFAKE0002&Expires=1790000000&Signature=*****' "$L/requests-2026-09-20.log"
holds "after the scrub: the carrier's address of a fax document (media_url) is hidden whole - its name and its signature" grep -qF \
   '{"media_url":"*****"}' "$SL/requests-2026-09-21.log"
fails "after the scrub: ...nothing of that address is left" grep -qF 'files.example.test/preview' "$SL/requests-2026-09-21.log"
is "after the scrub: no fax document's name is left in the combined log or in a rotated access log (plain, .gz)" \
   "$(leaked "$(cat "$L/combined-2026-09-20.log" "$L/api.log.1"; gzip -dc < "$L/api.log.2.gz")")" 0
holds "after the scrub: whose document it was stays readable in the access log; the file's name does not" grep -qF 'GET /api/media/direct/c-1/fax/***** 200 3.1 ms 48213' "$L/api.log.1"
holds "after the scrub: the combined log keeps the answer, with the document's address hidden" grep -qF '"faxId":"f-1","storedMediaUrl":"*****","pageCount":2' "$L/combined-2026-09-20.log"
holds "after the scrub: the other line of the access log is byte for byte what it was" grep -qxF 'POST /api/login 422 35.1 ms 93' "$L/api.log.1"
fails "after the scrub: GAP c - api.log itself, being appended to, no longer holds the document's name" grep -qF "$S_DOC" "$L/api.log"
is "after the scrub: GAP c - api.log is the same file at the same size: scrubbed where it stands, never replaced, truncated or made longer" "$(stat -c '%i %s' "$L/api.log")" "$APILOG_BEFORE"
holds "after the scrub: GAP c - whose document it was stays readable; the line keeps its length (padded before its end)" grep -qE '^GET /api/media/direct/c-1/fax/\*{5} 200 2\.0 ms 48213 +$' "$L/api.log"
holds "after the scrub: GAP c - its other line is byte for byte what it was" grep -qxF 'GET /api/user/info 200 1.0 ms 512' "$L/api.log"
is "after the scrub: GAP a - neither internal form of a document's address is left: the endpoint, the media service's own address" \
   "$(leaked "$(cat "$L/combined-2026-09-16.log" "$DL/errors-2026-09-16.log")")" 0
holds "after the scrub: GAP a - whose document it was stays readable in both" grep -qF '{"endpoint":"direct/c-1/fax/*****","error":"AxiosError: Request failed with status code 404"' "$L/combined-2026-09-16.log"
holds "after the scrub: GAP a - ...the media service's address" grep -qF 'Media server call successful: http://localhost:3005/api/v1/direct/c-1/video_recording/*****"' "$L/combined-2026-09-16.log"
holds "after the scrub: GAP b - the ID token is hidden, the rest of the sign-in's line is as it was" grep -qF 'URL: api.example.test/api/auth/google - Body: {"credential":"*****","device_id":"d-1"}' "$L/requests-2026-09-16.log"
is "after the scrub: GAP d - nothing secret is left in default-api's second log directory, in the finished file or the one being appended to" "$(leaked "$(cat "$DL"/*)")" 0
is "after the scrub: pm2's log of the service - the one pm2 writes to, its rotated copy, the .gz - no longer holds the person's address or the token" \
   "$(leaked "$(cat "$SB/pm2/logs/default-api-error.log" "$SB/pm2/logs/default-api-error.log-20260913"; gzip -dc < "$SB/pm2/logs/default-api-out.log-20260906.gz")")" 0
holds "after the scrub: ...who used the support code stays traceable: the first letter and the domain" grep -qE '\[MASTER_OTP\] bypass used email=a\*{5}@example\.test device=d-1 ip=203\.0\.113\.9 env=production +$' "$SB/pm2/logs/default-api-error.log"
holds "after the scrub: ...the line before it in pm2's log is byte for byte what it was" grep -qxF 'an error' "$SB/pm2/logs/default-api-error.log"
is "NEGATIVE CONTROL after the scrub: another application's log at pm2 was not read or touched" "$(stat -c '%i %s %Y' "$SB/pm2/logs/some-other-app-out.log")" "$OTHER_APP_BEFORE"
is "after the scrub: an error log with nothing to hide was not rewritten" "$(stat -c '%Y' "$L/errors-2026-09-20.log")" "$MTIME"
holds "after the scrub: a payment keeps its id, only the secret part is hidden" grep -qF 'pi_3FAKEabc987_secret_*****' "$L/requests-2026-09-20.log"
holds "after the scrub: the bytes that are not text are still there" grep -qaF "$(printf '\xff\xfe')" "$L/requests-2026-09-20.log"
is "after the scrub: mode 600, same owner, same time" "$(stat -c '%a %u:%g %Y' "$L/requests-2026-09-20.log")" "600 $MYIDS $MTIME"
is "after the scrub: the .gz is still a good .gz, 600, same time" "$(gzip -t "$L/requests-2026-09-18.log.1.gz" && stat -c '%a %Y' "$L/requests-2026-09-18.log.1.gz")" "600 $MTIME"
is "after the scrub: the lines around the secret in the .gz are untouched" "$(gzip -dc < "$L/requests-2026-09-18.log.1.gz" | sed -n '1p;3p' | tr '\n' ' ')" "before after "
is "after the scrub: a file with nothing to mask was not rewritten at all" "$(stat -c '%i %a %Y' "$L/requests-2026-09-17.log")" "$CLEAN_BEFORE"
fails "after the scrub: today's file, being appended to, no longer holds the code" grep -qF "$S_TODAY" "$L/requests-$TODAY.log"
fails "after the scrub: the SMS service's file of today no longer holds the carrier's key" grep -qF "$S_TELNYX_TODAY_TAIL" "$SL/requests-$TODAY.log"
is "after the scrub: both of today's files are the same files at the same sizes" "$(stat -c '%i %s' "$L/requests-$TODAY.log" "$SL/requests-$TODAY.log")" "$TODAYS_BEFORE"
holds "after the scrub: today's file keeps its other line byte for byte" grep -qxF 'an ordinary line' "$L/requests-$TODAY.log"
is "after the scrub: no temporary file is left" "$(find "$SB/default-api" "$SB/sms-api" -name '*.scrub-tmp-*' | wc -l)" 0
BEFORE=$(digest)
OUT=$("${SCRUB[@]}" --scrub-old --apply 2>&1); RC=$?
is "a second --scrub-old --apply: completes" "$RC" 0
has "a second --scrub-old --apply: masks nothing" "$OUT" "DONE - 0 files rewritten (0 lines, 0 masks), and 0 files scrubbed in place (0 lines, 0 masks)."
is "a second --scrub-old --apply: changed nothing at all" "$(digest)" "$BEFORE"
is "the scrub never asked pm2 for anything but its list" "$(sort -u "$SB/tmp/pm2.calls" | tr '\n' ' ')" "jlist "

# ---- a file being appended to, scrubbed in place: NOT A LINE IS LOST ------------
# api.log as default-api holds it: two lines that need masking among its first,
# and a writer that holds the file open and appends to it all the while - before
# the scrub, during it and after it.
fresh; make_writer
L="$SB/default-api/logs"
SCRUB=("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT")
S_LIVE="liveFAKEsecret222"; S_LIVEDOC="FAKEdoc7e577e577e57.pdf"
{ printf 'GET /api/x?token=%s 200\n' "$S_LIVE"; printf 'GET /api/media/direct/c-1/fax/%s 200 2.0 ms 48213\n' "$S_LIVEDOC"; } > "$L/api.log"
start_writer "$L/api.log" hold "$SB/ctl/live"
wait_for "$SB/ctl/live/started"
n=0; until [ "$(stat -c %s "$L/api.log")" -ge 200000 ]; do sleep 0.05; n=$((n + 1)); [ $n -lt 600 ] || break; done
LIVE_INODE=$(stat -c %i "$L/api.log")
OUT=$("${SCRUB[@]}" --scrub-old --apply 2>&1); RC=$?
SIZE_AT_SCRUB=$(stat -c %s "$L/api.log")
sleep 0.2; : > "$SB/ctl/live/stop"; wait_for "$SB/ctl/live/count"; LAST=$(cat "$SB/ctl/live/count")
is "in place, under a writer: the scrub completes" "$RC" 0
has "in place, under a writer: it says it scrubbed api.log where it stands" "$(printf '%s' "$OUT" | grep ' api.log ' | tr -s ' ')" "2 changed, 2 masks applied IN PLACE"
is "in place, under a writer: every one of the $LAST lines the writer wrote - before, during and after the scrub - is in the file, once; the two masked lines are the only others" \
   "$(account "$LAST" "$L/api.log")" "missing=0 twice=0 malformed=2"
holds "in place, under a writer: the writer went on writing after the scrub (the file grew)" [ "$(stat -c %s "$L/api.log")" -gt "$SIZE_AT_SCRUB" ]
is "in place, under a writer: it is the same file" "$(stat -c %i "$L/api.log")" "$LIVE_INODE"
is "in place, under a writer: neither value is left in it" "$(grep -caF -e "$S_LIVE" -e "$S_LIVEDOC" "$L/api.log")" 0
holds "in place, under a writer: the masked lines kept their place and their length" [ "$(head -2 "$L/api.log" | wc -c)" = "$(printf 'GET /api/x?token=%s 200\nGET /api/media/direct/c-1/fax/%s 200 2.0 ms 48213\n' "$S_LIVE" "$S_LIVEDOC" | wc -c)" ]
# THE CONTROL: the usual way to clean a file - a clean copy moved over its name -
# on a file a service is appending to. What the service writes next goes to the
# file it has open, which no longer has a name: those lines are in no file.
start_writer "$L/held.log" pause "$SB/ctl/moved"
wait_for "$SB/ctl/moved/paused"
sed 's/secret/*****/' "$L/held.log" > "$L/held.log.new" && mv "$L/held.log.new" "$L/held.log"
: > "$SB/ctl/moved/resume"; wait_for "$SB/ctl/moved/count"
is "THE CONTROL: a clean copy moved over the name of a file being appended to loses every line written after it, and the count shows it" \
   "$(account 200 "$L/held.log")" "missing=100 twice=0 malformed=0"
# ...and the scrubber's own rewrite refuses such a file rather than do that.
start_writer "$L/requests-2026-09-15.log" hold "$SB/ctl/refused"
wait_for "$SB/ctl/refused/started"
printf '{"otp":"%s"}\n' "$S_LIVE" >> "$L/requests-2026-09-15.log"
OUT=$("$NODE" "$ROOT/log-rotation/scrub-request-logs.cjs" "$HELPER" write 64 "$L/requests-2026-09-15.log" 2>/dev/null); RC=$?
: > "$SB/ctl/refused/stop"; wait_for "$SB/ctl/refused/count"; LAST=$(cat "$SB/ctl/refused/count")
has "the rewrite, handed a file that is being appended to: refuses it (it changed while it was being read) and leaves it" "$(printf '%s' "$OUT" | cut -f1,6)" "failed	it changed while it was being read"
is "the rewrite, handed a file that is being appended to: ...not a line of it was lost" "$(account "$LAST" "$L/requests-2026-09-15.log")" "missing=0 twice=0 malformed=1"

# ---- in place: a mask longer than what it hides ------------------------------------
# One digit becomes one star, not five; an empty value has nothing to hide and
# stays as it is; a one-letter address stays (its first letter and its domain
# are all of it); and a line whose masked form cannot be made to fit is
# withheld whole - written as stars, and counted.
fresh
PL="$SB/pm2/logs/default-api-error.log"
printf '{"otp":"7"}\n{"otp":""}\n2026-09-20T10:00:00: [MASTER_OTP] bypass used email=a@example.test device=d-1\nan ordinary line\n' > "$PL"
SIZE=$(stat -c '%i %s' "$PL")
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
is "in place, a short value: completes" "$RC" 0
is "in place, a short value: the same file at the same size" "$(stat -c '%i %s' "$PL")" "$SIZE"
is "in place, a short value: one digit is one star; an empty value and a one-letter address, which hide nothing, are as they were; the last line is untouched" "$(cat "$PL")" \
   "$(printf '{"otp":"*"}\n{"otp":""}\n2026-09-20T10:00:00: [MASTER_OTP] bypass used email=a@example.test device=d-1\nan ordinary line')"
lacks "in place, a short value: no line was withheld" "$OUT" "withheld whole"
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1)
has "in place, a short value: a second run finds nothing left" "$OUT" "DONE - 0 files rewritten (0 lines, 0 masks), and 0 files scrubbed in place (0 lines, 0 masks)."
# A helper whose masked line is longer whatever is done to its stars.
printf 'exports.redactLogText = (text) => text.replace("grows", "grows-and-grows-*****");\n' > "$SB/tmp/growing-helper.js"
printf 'before\na line that grows\nafter\n' > "$PL"
SIZE=$(stat -c '%i %s' "$PL")
OUT=$("${RUN[@]}" "REDACTION_HELPER=$SB/tmp/growing-helper.js" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
is "in place, a line that cannot be fitted: completes" "$RC" 0
is "in place, a line that cannot be fitted: it is written as stars, whole, at its own length; its neighbours are untouched" "$(cat "$PL")" "$(printf 'before\n*****************\nafter')"
is "in place, a line that cannot be fitted: the same file at the same size" "$(stat -c '%i %s' "$PL")" "$SIZE"
has "in place, a line that cannot be fitted: the report counts it" "$OUT" "In place, 1 lines were withheld whole"

# ---- in place: a bare digit under a secret name, and the file's time ----------------
fresh
PL="$SB/pm2/logs/default-api-error.log"
printf '{"otp":1}\n{"otp":7,"a":2}\nan ordinary line\n' > "$PL"
touch -d '2026-09-20 12:00:00 UTC' "$PL"
SIZE=$(stat -c '%i %s %Y' "$PL")
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
is "in place, a bare digit: completes" "$RC" 0
is "in place, a bare digit: \"otp\":1 is written as \"otp\":0 - the line is kept, at its length, and the digit is gone" "$(cat "$PL")" "$(printf '{"otp":0}\n{"otp":0,"a":2}\nan ordinary line')"
lacks "in place, a bare digit: no line was withheld" "$OUT" "withheld whole"
is "in place: the same file at the same size WITH THE TIME IT HAD - the daily job's clocks are not started again" "$(stat -c '%i %s %Y' "$PL")" "$SIZE"
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1)
has "in place, a bare digit: a second run finds nothing left" "$OUT" "DONE - 0 files rewritten (0 lines, 0 masks), and 0 files scrubbed in place (0 lines, 0 masks)."
# The control for the time: a writer appending while the scrub runs - then the time is the writer's, not the old one.
make_writer
printf '{"otp":"771904"}\n' > "$SB/default-api/logs/api.log"; touch -d '2026-09-20 12:00:00 UTC' "$SB/default-api/logs/api.log"
start_writer "$SB/default-api/logs/api.log" hold "$SB/ctl/timed"
wait_for "$SB/ctl/timed/started"
"${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply > /dev/null 2>&1
: > "$SB/ctl/timed/stop"; wait_for "$SB/ctl/timed/count"
holds "NEGATIVE CONTROL in place: a file that WAS appended to meanwhile keeps the time of its last line, not the old one" [ "$(stat -c %Y "$SB/default-api/logs/api.log")" -gt "$(date -u -d '2026-09-21' +%s)" ]

# ---- a long line of an old log: searched and kept, not replaced by its length ---------
fresh
L="$SB/default-api/logs"
LONG=$(head -c 300000 /dev/zero | tr '\0' 'x')
printf '{"level":"info","message":"call successful","responseData":{"pad":"%s","token":"%s","after":"kept"}}\n{"level":"info","message":"an ordinary line"}\n' "$LONG" "longFAKEtoken999" > "$L/combined-2026-09-20.log"
touch -d '2026-09-20 12:00:00 UTC' "$L/combined-2026-09-20.log"
SIZE_BEFORE=$(stat -c %s "$L/combined-2026-09-20.log")
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
is "a long line: the scrub completes" "$RC" 0
fails "a long line (300 kB) of an old log: its secret is gone" grep -qF "longFAKEtoken999" "$L/combined-2026-09-20.log"
holds "a long line of an old log: the line is KEPT - what stood after the secret is still there" grep -qF '"token":"*****","after":"kept"}}' "$L/combined-2026-09-20.log"
is "a long line of an old log: the file is shorter by exactly what the mask saved" "$(stat -c %s "$L/combined-2026-09-20.log")" "$((SIZE_BEFORE - 16 + 5))"
is "NEGATIVE CONTROL a long line: the LIVE logger's function would not have searched it - it writes its length" \
   "$("$NODE" -e 'const h = require(process.argv[1]); const line = "{\"token\":\"longFAKEtoken999\",\"pad\":\"" + "x".repeat(300000) + "\"}"; process.stdout.write(h.redactLogText(line))' "$HELPER")" "[withheld: 300037 bytes, too long to scan]"

# ---- in place: the file SHRINKS under the scrub -------------------------------------
# A helper that, asked about one line, truncates the file being scrubbed - what
# a copy-then-truncate rotation, or a hand, does at the worst moment. Without a
# look at the size before the write, the line would be written at its old
# offset, beyond the new end, and everything between would be zero bytes.
fresh
PL="$SB/pm2/logs/default-api-error.log"
cat > "$SB/tmp/shrinking-helper.js" <<EOF
const real = require("$HELPER");
exports.WITHHELD = real.WITHHELD;
exports.redactLogText = (text) => { if (text.includes("the line it shrinks at")) require("fs").truncateSync("$PL", 40); return real.redactLogText(text); };
EOF
{ printf 'a first line, with nothing to hide in it\n'; for i in $(seq 1 200); do echo "filler line $i"; done; printf '{"otp":"771904","note":"the line it shrinks at"}\nafter\n'; } > "$PL"
OUT=$("${RUN[@]}" "REDACTION_HELPER=$SB/tmp/shrinking-helper.js" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
fails "a file that shrinks under the scrub: the run does NOT end well" [ "$RC" = 0 ]
has "a file that shrinks under the scrub: it is said, with the two sizes and nothing of the file" "$(printf '%s' "$OUT" | tr -s ' ')" "default-api-error.log NOT scrubbed: it SHRANK while it was being scrubbed ("
has "a file that shrinks under the scrub: the run says some files could not be scrubbed" "$OUT" "some files could not be scrubbed"
is "a file that shrinks under the scrub: it is the 40 bytes it was cut to - nothing was written beyond its end" "$(stat -c %s "$PL")" 40
is "a file that shrinks under the scrub: not one zero byte is in it" "$(tr -d -c '\000' < "$PL" | wc -c)" 0
is "a file that shrinks under the scrub: nothing of its lines is printed" "$(printf '%s' "$OUT" | grep -c -e 771904 -e 'filler line')" 0
# THE CONTROL: the same write with no look at the size first.
printf 'forty bytes are all that is left of it..\n' > "$SB/tmp/cut.log"
"$NODE" -e 'const fs = require("fs"); const fd = fs.openSync(process.argv[1], "r+"); fs.writeSync(fd, Buffer.from("{\"otp\":\"*****\"}"), 0, 15, 3000); fs.closeSync(fd);' "$SB/tmp/cut.log"
holds "THE CONTROL: the same write made without looking leaves a file of zero bytes between its end and the line" [ "$(tr -d -c '\000' < "$SB/tmp/cut.log" | wc -c)" -gt 2900 ]

# ---- in place: the scrub is STOPPED part-way ----------------------------------------
# A helper that, asked about one line, sends the scrub the signal a Ctrl-C or a
# kill sends. The scrub hears it between two blocks, stops between two lines,
# says how far it got and ends with an error; a second run does the rest.
fresh
PL="$SB/pm2/logs/default-api-error.log"
cat > "$SB/tmp/stopping-helper.js" <<EOF
const real = require("$HELPER");
exports.WITHHELD = real.WITHHELD;
exports.redactLogText = (text) => { if (text.includes("the line it is stopped at")) process.kill(process.pid, "SIGTERM"); return real.redactLogText(text); };
EOF
{ printf '{"otp":"771904","note":"the line it is stopped at"}\n'; for i in $(seq 1 60000); do echo "filler line $i, long enough that the file is more than one block of a megabyte"; done; printf '{"otp":"880215","note":"in a later block"}\nlast\n'; } > "$PL"
SIZE=$(stat -c '%i %s' "$PL")
OUT=$("${RUN[@]}" "REDACTION_HELPER=$SB/tmp/stopping-helper.js" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
fails "a scrub that is stopped: the run does NOT end well" [ "$RC" = 0 ]
has "a scrub that is stopped: it says so, how far it got, and that a second run does the rest" "$(printf '%s' "$OUT" | tr -s ' ')" \
    "default-api-error.log NOT scrubbed: stopped before it was finished; 1 of its lines had been scrubbed, and a second run does the rest"
is "a scrub that is stopped: the same file at the same size" "$(stat -c '%i %s' "$PL")" "$SIZE"
is "a scrub that is stopped: the line it had done is done, and whole; the one in a later block is as it was, and whole" \
   "$(head -1 "$PL" | sed 's/ *$//'; grep -c '{"otp":"880215","note":"in a later block"}' "$PL")" "$(printf '{"otp":"*****","note":"the line it is stopped at"}\n1')"
is "a scrub that is stopped: every other line is byte for byte what it was" "$(grep -c '^filler line [0-9]*, long enough that the file is more than one block of a megabyte$' "$PL")" 60000
OUT=$("${RUN[@]}" "REDACTION_HELPER=$HELPER" bash "$SCRIPT" --scrub-old --apply 2>&1); RC=$?
is "a scrub that is stopped: a second run completes" "$RC" 0
has "a scrub that is stopped: ...and does only what was left" "$(printf '%s' "$OUT" | grep 'default-api-error.log' | tr -s ' ')" "1 changed, 1 masks applied IN PLACE"
is "a scrub that is stopped: ...neither code is in the file any more" "$(grep -c -e 771904 -e 880215 "$PL")" 0
fi   # node

echo
echo "# tests $TESTS"
echo "# pass $PASS"
echo "# fail $FAIL"
[ "$FAIL" = 0 ]
