# Sourced, not run: by apply-log-redaction.sh and by test/patch-tree.test.sh,
# AFTER numbers-round-3/patch-tree.sh, whose restore_tree it replaces for this
# patch (patch_tree, which calls restore_tree, is that file's, unchanged).
#
#   restore_tree <dist> <stamp>
#       Puts back everything an apply with that stamp changed in <dist>, as
#       the patcher's --restore does - with one difference. This patch's
#       patcher answers a stamp NO apply ever had with an error (exit 7): a
#       stamp typed wrongly by hand must not be told "restored". But the
#       script asks for the restore of a stamp it made itself, after a
#       patcher that did not finish - and a patcher that died before it had
#       kept a single original has left nothing under that stamp. For the
#       script that answer means the tree was never touched: there is
#       nothing to put back, and that is success.
#
# $NUMBERS3_PATCHER is the patcher.

restore_tree() {
  local rc
  python3 "$NUMBERS3_PATCHER" "$1" --restore "$2"; rc=$?
  [ $rc = 7 ] && { echo "   (nothing had been kept under stamp $2: the patcher had not begun - the tree is as it was)"; return 0; }
  return $rc
}
