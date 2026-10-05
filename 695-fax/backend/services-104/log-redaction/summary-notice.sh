# Sourced, not run: by apply-log-redaction.sh, apply-number-ageing.sh and
# apply-numbers-round-3.sh - the three scripts that install the third round's
# helpers BY CONTENT. Two of those helpers (helpers/requestLogRedaction.js,
# helpers/numbersRound3.js) carry the log redaction's later rules, and with
# them a change in what default-api's logs KEEP. Whichever of the three is
# applied first from this checkout brings it. None of them may do that without
# saying so: each prints the same words, before (in its report-only run) and
# after.
#
#   logs_change_arrives <dist>
#       0 when an apply from this checkout would install, on that tree, a
#       helper that turns the service-log summary and the ceiling on: this
#       checkout's helpers have them, and the tree's do not yet.
#
#   logs_change_notice <the service's directory> [installed]
#       The words. With `installed`, in the past tense.
#
# $NOTICE_HERE is the folder of the scripts (server/services-104).

logs_change_arrives() {
  local dist="$1"
  grep -qs 'serviceLogLine' "$NOTICE_HERE/numbers-round-3/numbersRound3.js" && grep -qs 'SCAN_MAX' "$NOTICE_HERE/fax-settlement/requestLogRedaction.js" || return 1
  grep -qs 'serviceLogLine' "$dist/helpers/numbersRound3.js" && grep -qs 'serviceLogLine' "$dist/helpers/requestLogRedaction.js" && grep -qs 'SCAN_MAX' "$dist/helpers/requestLogRedaction.js" && return 1
  return 0
}

logs_change_notice() {
  local live="$1" did="${2:-}"
  if [ "$did" = installed ]; then
    echo "WHAT default-api's LOGS KEEP HAS CHANGED WITH THIS. The third round's helpers that were just brought up to date"
  else
    echo "   THIS ALSO CHANGES WHAT default-api's LOGS KEEP. The third round's helpers this would bring up to date"
  fi
  cat <<EOF
   (helpers/requestLogRedaction.js, helpers/numbersRound3.js - installed by content) carry the log redaction's later rules:
   - THE SERVICE LOG (combined-<date>.log, errors-<date>.log) NO LONGER KEEPS THE BODY OF AN INTERNAL ANSWER. A list is
     written as "[list of N]"; a text over 300 characters is redacted, cut, and says how long it was; an object stops at
     four levels and forty fields. The message, the address called, the status and an error's message and stack are kept.
     WHO LOSES WHAT: anybody who reads those logs - on the host, or through the back office's log viewers (/api/logs,
     /api/didw/logs) - to see WHAT AN INTERNAL SERVICE ANSWERED: which rows a list held, a long text, the inside of a deep
     object, the items of a list inside an error's answer. They now see how many, how long, and which fields.
     To have answers whole while chasing a fault: SERVICE_LOG_BODIES=full in $live/.env, then pm2 restart default-api -
     and take the line out again afterwards.
   - A LOG ENTRY LONGER THAN 256 kB IS NOT SEARCHED AND NOT KEPT: it is written as "[withheld: N bytes, too long to scan]".
     In the request log that is a request whose body and answer together are longer than that (a large list's answer; a
     handful a day): the entry keeps WHICH REQUEST IT WAS - the time, the method, the address without its query, the
     status - and nothing of either body. With SERVICE_LOG_BODIES=full it is also any whole answer longer than that.
   - More is masked in every log: a document's address in the forms the platform uses inside itself and by the company's
     id, the document's name beside it, a sign-in's \`credential\`, a signed token under any name.
   The rest of that work - the lines default-api writes straight to pm2's log - is apply-log-redaction.sh.
EOF
}
