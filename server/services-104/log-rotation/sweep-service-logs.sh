#!/bin/bash
# The daily job for the log directories the services write themselves
# (default-api's logs/ and the SMS service's logs/). install-log-rotation.sh
# installs a copy of this file, with its settings written in, as
# /etc/cron.daily/mcm-service-logs. Read that script's header for the reasons.
#
# Three rules, and nothing here breaks them:
#
#   it never truncates a file     there is no ">" onto a log and no copytruncate
#   it never compresses or        a file any process has open (looked up in
#   deletes a file that is open   /proc/<pid>/fd, by inode) is left exactly as
#                                 it is, however old its name or its last line
#   it never deletes anything     a file goes only when its last line is older
#   young                         than DELETE_AFTER_DAYS
#
# What it does, in each directory of LOG_DIRS:
#
#   owner-only        the directory to 0700 and every file in it to 0600, owned
#                     by the user the service runs as. A file the service made
#                     since yesterday was born with the service's umask (0644);
#                     it was already out of reach inside the 0700 directory
#   api.log           when it is over API_LOG_RENAME_MB it is RENAMED to
#                     api.log-<date>. The service keeps writing into the renamed
#                     file through the descriptor it holds - not a line is lost -
#                     and makes a new api.log the next time it starts
#   finished files    requests-, errors-, combined-, did-<date>.log from a day
#                     that is over, their .1 leftovers, and renamed api.log
#                     files: gzip'd once the last line is COMPRESS_AFTER_DAYS
#                     old (the copy is checked against the original, byte count
#                     and gzip's own checksum, before the original goes), deleted
#                     once it is DELETE_AFTER_DAYS old
#   everything else   a name it does not know is not touched (its mode aside)
#
#   sweep-service-logs.sh --dry-run    say what would be done, change nothing
#   sweep-service-logs.sh --run        do it
#
# With no argument the copy in the repository is a dry run; the installed copy
# runs (cron gives it no argument). ONLY_MODES=1 does the owner-only step and
# nothing else. MODES_RECORD=<file> appends "<mode> <uid:gid> <path>" for every
# item whose owner or mode is changed, as it was before.
set -uo pipefail
PATH="${PATH:+$PATH:}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# >>> settings - install-log-rotation.sh writes its own values between these two marks
LOG_DIRS="${LOG_DIRS:-}"
COMPRESS_AFTER_DAYS="${COMPRESS_AFTER_DAYS:-7}"
DELETE_AFTER_DAYS="${DELETE_AFTER_DAYS:-90}"
API_LOG_RENAME_MB="${API_LOG_RENAME_MB:-50}"
SYSLOG_TAG="${SYSLOG_TAG-}"
NO_ARGUMENT_MEANS="dry-run"
# <<< settings
REQUIRE_ROOT="${REQUIRE_ROOT:-1}"
ONLY_MODES="${ONLY_MODES:-0}"
MODES_RECORD="${MODES_RECORD:-}"

case "${1:-}" in
  "")        MODE="$NO_ARGUMENT_MEANS" ;;
  --dry-run) MODE="dry-run" ;;
  --run)     MODE="run" ;;
  *)         echo "STOPPING: unknown argument '$1'. Use --dry-run or --run. Nothing was changed." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

stop() { echo "STOPPING: $*. Nothing was changed." >&2; exit 2; }
for v in COMPRESS_AFTER_DAYS DELETE_AFTER_DAYS API_LOG_RENAME_MB; do
  [[ "${!v}" =~ ^[0-9]+$ ]] || stop "$v must be a whole number, not '${!v}'"
done
[ "$COMPRESS_AFTER_DAYS" -ge 1 ] || stop "COMPRESS_AFTER_DAYS must be at least 1"
[ "$DELETE_AFTER_DAYS" -gt "$COMPRESS_AFTER_DAYS" ] || stop "DELETE_AFTER_DAYS must be more than COMPRESS_AFTER_DAYS"
[ -n "$LOG_DIRS" ] || stop "LOG_DIRS is not set (\"<directory>=<uid>:<gid> ...\")"
for entry in $LOG_DIRS; do
  [[ "$entry" =~ ^/[A-Za-z0-9._/-]+=[0-9]+:[0-9]+$ ]] || stop "LOG_DIRS entry '$entry' is not <absolute directory>=<uid>:<gid>"
done
# Which files are open is read from every process's descriptors. Only root can
# read another user's, and a file somebody else holds open would look free.
if [ "$REQUIRE_ROOT" != 0 ] && [ "$(id -u)" != 0 ]; then
  echo "STOPPING: this must run as root, to see which files other users' processes hold open. Nothing was changed." >&2
  exit 3
fi

DATED='^(requests|errors|combined|did)-([0-9]{4}-[0-9]{2}-[0-9]{2})\.log(\.[0-9]+)?(\.gz)?$'
API_ROTATED='^api\.log(\.[0-9]+|-[0-9]{8}(-[0-9]{6})?)(\.gz)?$'
NOW=$(date +%s)
TODAY=$(date -u +%Y-%m-%d)
if [ "$MODE" = run ]; then V_SET="set"; V_REN="renamed"; V_DEL="deleted"; V_GZ="compressed"
else V_SET="would set"; V_REN="would rename"; V_DEL="would delete"; V_GZ="would compress"; fi
FAILED=0
TOTALS=""

# Does any process have this file open? By inode, so a renamed file is still
# found. The list of processes is made HERE, before find starts: find keeps the
# file it compares against open itself, and must not find itself. And it is what
# find PRINTS that answers, never how it exits: a process that ends while it is
# being looked at makes find exit with an error, and so does every process that
# may not be read - with the answer already printed.
is_open() {
  local fds=(/proc/[0-9]*/fd)
  [ -n "$(find -L "${fds[@]}" -maxdepth 1 -samefile "$1" -print -quit 2>/dev/null)" ]
}
human() { numfmt --to=iec --suffix=B "$1" 2>/dev/null || echo "$1 bytes"; }

set_owner_and_mode() { # <path> <uid:gid> <mode> <what it is now: "mode uid:gid">
  [ -z "$MODES_RECORD" ] || echo "$4 $1" >> "$MODES_RECORD"
  [ "$MODE" = run ] || return 0
  [ "${4#* }" = "$2" ] || chown "$2" -- "$1" || return 1
  [ "${4%% *}" = "$3" ] || chmod "$3" -- "$1" || return 1
}

compress_file() { # <file> <uid:gid>   0 done, 1 failed, 2 it changed or was opened meanwhile
  local f="$1" own="$2" part="$1.gz.part" before bytes
  before=$(stat -c '%i:%s:%Y' -- "$f") || return 1
  bytes=${before#*:}; bytes=${bytes%%:*}
  ( umask 077; nice -n 19 gzip -c -- "$f" > "$part" ) || { rm -f -- "$part"; return 1; }
  # The copy must unpack (gzip checks its own checksum) to exactly as many bytes.
  [ "$(gzip -dc < "$part" | wc -c)" = "$bytes" ] || { rm -f -- "$part"; return 1; }
  if [ "$(stat -c '%i:%s:%Y' -- "$f" 2>/dev/null)" != "$before" ] || is_open "$f"; then rm -f -- "$part"; return 2; fi
  touch -r "$f" -- "$part" && chmod 600 -- "$part" || { rm -f -- "$part"; return 1; }
  [ "$(stat -c '%u:%g' -- "$part")" = "$own" ] || chown "$own" -- "$part" || { rm -f -- "$part"; return 1; }
  mv -- "$part" "$f.gz" && rm -f -- "$f"
}

sweep_dir() { # <directory> <uid:gid>
  local dir="$1" own="$2" f name now_is age size target rc
  local n_modes=0 n_renamed=0 n_gz=0 b_gz=0 n_del=0 b_del=0 n_open=0 n_young=0 n_unknown=0 n_fail=0
  if [ ! -d "$dir" ] || [ -L "$dir" ]; then echo "   $dir: not there - nothing to do"; return 0; fi
  if [ "$MODE" = run ] && command -v flock >/dev/null 2>&1; then
    # install-log-rotation.sh --scrub-old takes the same lock: the two never work on one directory at once.
    exec 9<"$dir" && flock -n 9 || { echo "   $dir: another run is at work here - left to it"; exec 9<&-; return 0; }
  fi

  # 1. owner-only
  now_is=$(stat -c '%a %u:%g' -- "$dir") || { echo "   $dir: cannot be read"; FAILED=1; return 0; }
  if [ "$now_is" != "700 $own" ]; then
    set_owner_and_mode "$dir" "$own" 700 "$now_is" || n_fail=$((n_fail + 1))
    echo "   $V_SET the directory owner-only: $dir ($now_is -> 700 $own)"
  fi
  for f in "$dir"/* "$dir"/.[!.]*; do
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    now_is=$(stat -c '%a %u:%g' -- "$f") || continue
    [ "$now_is" = "600 $own" ] && continue
    set_owner_and_mode "$f" "$own" 600 "$now_is" || n_fail=$((n_fail + 1))
    n_modes=$((n_modes + 1))
  done
  [ $n_modes = 0 ] || echo "   $V_SET $n_modes files to 600 $own"
  if [ "$ONLY_MODES" != 0 ]; then
    [ $n_fail = 0 ] || FAILED=1
    echo "   $dir: $V_SET owner-only modes on $n_modes files"
    exec 9<&- 2>/dev/null
    return 0
  fi

  # 2. api.log: renamed when it is big. Never truncated, never compressed while open.
  f="$dir/api.log"
  if [ -f "$f" ] && [ ! -L "$f" ] && [ "$API_LOG_RENAME_MB" -gt 0 ]; then
    size=$(stat -c %s -- "$f")
    if [ "$size" -ge $((API_LOG_RENAME_MB * 1048576)) ]; then
      target="$f-$(date -u +%Y%m%d)"
      [ ! -e "$target" ] && [ ! -e "$target.gz" ] || target="$target-$(date -u +%H%M%S)"
      if [ -e "$target" ] || [ -e "$target.gz" ]; then
        echo "   api.log: ${target##*/} is already there - not renamed"; n_fail=$((n_fail + 1))
      else
        echo "   $V_REN api.log ($(human "$size")) to ${target##*/}; the service writes on into it until it next starts"
        if [ "$MODE" = run ]; then mv -n -- "$f" "$target" || n_fail=$((n_fail + 1)); fi
        n_renamed=1
      fi
    fi
  fi

  # 3. finished files
  for f in "$dir"/*; do
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    name=${f##*/}
    [ "$name" = api.log ] && continue
    if [[ "$name" =~ $DATED ]]; then
      # Today's files are the ones being written, open or not.
      [[ "${BASH_REMATCH[2]}" < "$TODAY" ]] || { n_young=$((n_young + 1)); continue; }
    elif [[ ! "$name" =~ $API_ROTATED ]]; then
      n_unknown=$((n_unknown + 1)); continue
    fi
    size=$(stat -c '%s %Y' -- "$f") || continue
    age=$(( (NOW - ${size#* }) / 86400 )); size=${size%% *}
    if [ "$age" -ge "$DELETE_AFTER_DAYS" ]; then
      if is_open "$f"; then n_open=$((n_open + 1)); echo "   $name: last written $age days ago but a process has it open - left alone"; continue; fi
      echo "   $V_DEL $name ($(human "$size"), last written $age days ago)"
      if [ "$MODE" = run ]; then rm -f -- "$f" || { n_fail=$((n_fail + 1)); continue; }; fi
      n_del=$((n_del + 1)); b_del=$((b_del + size))
    elif [[ "$name" != *.gz ]] && [ "$age" -ge "$COMPRESS_AFTER_DAYS" ]; then
      if is_open "$f"; then n_open=$((n_open + 1)); echo "   $name: last written $age days ago but a process has it open - left alone"; continue; fi
      if [ -e "$f.gz" ]; then echo "   $name: $name.gz is already there - both left as they are"; n_fail=$((n_fail + 1)); continue; fi
      echo "   $V_GZ $name ($(human "$size"), last written $age days ago)"
      if [ "$MODE" = run ]; then
        compress_file "$f" "$own"; rc=$?
        if [ $rc = 2 ]; then n_open=$((n_open + 1)); echo "   $name: it changed or was opened while being compressed - left alone"; continue; fi
        if [ $rc != 0 ]; then n_fail=$((n_fail + 1)); echo "   $name: could not be compressed - left as it is"; continue; fi
      fi
      n_gz=$((n_gz + 1)); b_gz=$((b_gz + size))
    else
      n_young=$((n_young + 1))
    fi
  done
  exec 9<&- 2>/dev/null
  [ $n_fail = 0 ] || FAILED=1
  echo "   $dir: $V_GZ $n_gz ($(human $b_gz)), $V_DEL $n_del ($(human $b_del)), $V_REN api.log: $([ $n_renamed = 1 ] && echo yes || echo no), $V_SET owner-only modes on $n_modes; left alone: $n_open held open, $n_young not due, $n_unknown not recognised$([ $n_fail = 0 ] || echo "; $n_fail COULD NOT BE DONE")"
  TOTALS="$TOTALS ${dir}: compressed=$n_gz deleted=$n_del renamed=$n_renamed modes=$n_modes open=$n_open failed=$n_fail;"
}

for entry in $LOG_DIRS; do
  sweep_dir "${entry%%=*}" "${entry#*=}"
done

if [ "$MODE" = run ] && [ -n "$SYSLOG_TAG" ] && command -v logger >/dev/null 2>&1; then
  logger -t "$SYSLOG_TAG" -- "$TOTALS" 2>/dev/null || true
fi
[ "$MODE" = run ] || echo "   dry run - nothing was changed"
exit $FAILED
