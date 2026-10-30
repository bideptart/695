# Host guard (ported from Unified tools/hostguard.sh @ ebf82c43, logic unchanged; from the Acepeak 27 Oct incidents). Source it, then:
#   hg_require                 refuse (exit 6) unless /dev/null is the character device 1,3
#   hg_snapshot FILE           record the stat of /dev/null and the nginx temp dirs
#   hg_compare FILE            exit 6 if any of them changed since hg_snapshot
#   hg_nginx_gate              exit 5 unless every nginx temp dir is <nginx user>:root 700
# Never: py_compile.compile(x, cfile='/dev/null') (it replaces /dev/null with a regular file), or a throw-away nginx
# that keeps the compiled-in temp paths or runs as "user root" (it reset /var/lib/nginx/* to root and broke the pages).
# HG_DEVNULL / HG_NGX_TMP / HG_NGX_USER override the paths for tests only.
HG_DEVNULL=${HG_DEVNULL:-/dev/null}
HG_NGX_TMP=${HG_NGX_TMP:-/var/lib/nginx}
HG_NGX_DIRS="body proxy fastcgi uwsgi scgi"
HG_NGX_USER=${HG_NGX_USER:-$(awk '/^[[:space:]]*user[[:space:]]/ {gsub(";", "", $2); print $2; exit}' /etc/nginx/nginx.conf 2>/dev/null)}
HG_NGX_USER=${HG_NGX_USER:-www-data}

hg_require(){
  local t
  t=$(stat -c '%F %t,%T' "$HG_DEVNULL" 2>/dev/null)
  [ "$t" = "character special file 1,3" ] || { echo "!! host guard: $HG_DEVNULL is '$t', not the character device 1,3. Stop and tell the owner; nothing changed." >&2; exit 6; }
}
hg_stat(){
  stat -c '%n %F %t,%T %U:%G %a %i' "$HG_DEVNULL"
  local d; for d in $HG_NGX_DIRS; do stat -c '%n %F %U:%G %a %i' "$HG_NGX_TMP/$d" 2>/dev/null || echo "$HG_NGX_TMP/$d missing"; done
}
hg_snapshot(){ hg_stat > "$1"; }
hg_compare(){
  local now; now=$(hg_stat)
  if [ "$now" != "$(cat "$1")" ]; then
    echo "!! host guard: /dev/null or the nginx temp dirs changed during this run:" >&2
    diff <(cat "$1") <(echo "$now") >&2
    exit 6
  fi
}
hg_nginx_gate(){
  local d s
  for d in $HG_NGX_DIRS; do
    [ -d "$HG_NGX_TMP/$d" ] || continue
    s=$(stat -c '%U:%G %a' "$HG_NGX_TMP/$d")
    if [ "$s" != "$HG_NGX_USER:root 700" ]; then
      echo "!! nginx temp dir $HG_NGX_TMP/$d is '$s', expected '$HG_NGX_USER:root 700': large results-store answers would fail. Fix it first. Nothing changed." >&2
      exit 5
    fi
  done
}
