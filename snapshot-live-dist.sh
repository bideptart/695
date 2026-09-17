#!/usr/bin/env bash
set -euo pipefail

source_dir=/home/mycountrymobile-web/dist
snapshot_dir=/home/ucaas/mycountrymobile-web/.release-baselines/live-dist-before-analytics-20260917

if [[ ! -d "$source_dir" || ! -f "$source_dir/index.html" ]]; then
  echo "Live dist was not found at $source_dir" >&2
  exit 1
fi

if [[ -e "$snapshot_dir" ]]; then
  echo "Snapshot already exists at $snapshot_dir; nothing was changed."
  exit 0
fi

install -d -o ucaas -g ucaas /home/ucaas/mycountrymobile-web/.release-baselines
cp -a -- "$source_dir" "$snapshot_dir"
chown -R ucaas:ucaas "$snapshot_dir"

echo "Created read-only deployment baseline: $snapshot_dir"
