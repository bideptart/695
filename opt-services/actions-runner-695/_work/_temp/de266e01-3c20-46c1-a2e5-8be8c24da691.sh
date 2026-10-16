set -e
for f in scripts/*.sh scripts/github/*.sh tests/*.sh .husky/pre-push; do
  [ -f "$f" ] || continue
  bash -n "$f"
  echo "  parses: $f"
done
