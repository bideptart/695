#!/usr/bin/env bash
# S0-6. The one dry-run guard every backend-patches apply*.sh sources.
#
# Before this, the 62 apply scripts had opposite defaults: thirteen dry-ran
# without a flag, forty-seven reached a live host the moment you typed their
# name. That is the whole of S0-6. From here, nothing applies without --apply.
#
# The sourcing script sets MCM_PATCH_DRY on the line above, to one of:
#   '--check'   the script has its own dry-run flag; the guard supplies it
#   ''          the script has no dry-run mode; the guard stops before the body
#   'native'    the script already gates itself on --apply; args pass through
#
# This file is SOURCED, not run, so `set --` here rewrites the caller's own
# arguments and `exit` here ends the caller.

if [ "${MCM_PATCH_DRY-unset}" = unset ]; then
  echo "patch-guard: MCM_PATCH_DRY must be set before sourcing this file" >&2
  exit 2
fi

mcm_patch_apply=0
for _mcm_arg in ${1+"$@"}; do
  if [ "$_mcm_arg" = "--apply" ]; then mcm_patch_apply=1; fi
done

if [ "$MCM_PATCH_DRY" != native ]; then
  # --apply is the guard's own flag here, so the script body never sees it.
  _mcm_kept=()
  for _mcm_arg in ${1+"$@"}; do
    if [ "$_mcm_arg" != "--apply" ]; then _mcm_kept+=("$_mcm_arg"); fi
  done
  set -- ${_mcm_kept+"${_mcm_kept[@]}"}

  if [ "$mcm_patch_apply" = 0 ]; then
    if [ -n "$MCM_PATCH_DRY" ]; then
      _mcm_have=0
      for _mcm_arg in ${1+"$@"}; do
        if [ "$_mcm_arg" = "$MCM_PATCH_DRY" ]; then _mcm_have=1; fi
      done
      if [ "$_mcm_have" = 0 ]; then set -- "$MCM_PATCH_DRY" ${1+"$@"}; fi
      echo "DRY RUN ($MCM_PATCH_DRY): nothing will be written. Re-run with --apply to install." >&2
    else
      echo "DRY RUN: $0 has no dry-run mode of its own, so it stops here and changes nothing." >&2
      echo "Read the script, then re-run with --apply to install." >&2
      exit 0
    fi
  fi
fi

unset _mcm_arg _mcm_kept _mcm_have
