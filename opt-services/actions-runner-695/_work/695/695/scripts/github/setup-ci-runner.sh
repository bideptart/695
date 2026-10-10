#!/usr/bin/env bash
#
# Runs this repository's CI (.github/workflows/ci.yml) on THIS server instead
# of GitHub's paid machines: a self-hosted GitHub Actions runner, which GitHub
# does not charge for.
#
# Why (10 Oct 2026): every CI job on bideptart/695 "failed after 2s" on every
# branch - GitHub never started them (the account's Actions minutes / spending
# limit), not the code; the same jobs run by hand on clean copies all pass.
#
# What it does, once, as root:
#   - installs shellcheck (the one CI tool the server lacks)
#   - creates an unprivileged user `ghrunner` (no sudo, no access to /root,
#     the env files or the live site) and runs the runner as that user
#   - downloads the pinned runner release and checks its SHA-256
#   - registers it with the repository under the label `695-ci`
#   - installs and starts it as a systemd service, so it survives reboots
#
# Usage (the token comes from GitHub: repository Settings -> Actions ->
# Runners -> "New self-hosted runner" -> the value after `--token`; it is
# valid for one hour):
#
#   sudo bash scripts/github/setup-ci-runner.sh --token <TOKEN>     # install
#   sudo bash scripts/github/setup-ci-runner.sh --status            # is it running
#   sudo bash scripts/github/setup-ci-runner.sh --remove --token <REMOVAL TOKEN>
#
# The workflow asks for `runs-on: [self-hosted, linux, x64, 695-ci]`, so jobs
# wait in "Queued" until this runner is online, and run one at a time.
set -euo pipefail

REPO_URL="https://github.com/bideptart/695"
RUNNER_VERSION="2.338.0"
RUNNER_SHA256="af4b794c1bc41d73d40535e3fe092a39f9679cd8d965954c2aca25a05ca41d32"
RUNNER_USER="ghrunner"
RUNNER_DIR="/opt/actions-runner-695"
RUNNER_NAME="695-server"
RUNNER_LABELS="695-ci"

MODE="install"
TOKEN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --token) TOKEN="${2:-}"; shift 2 ;;
    --status) MODE="status"; shift ;;
    --remove) MODE="remove"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ "$(id -u)" = 0 ] || { echo "Run it with sudo (it creates a user and a service)." >&2; exit 1; }

service_name() { cat "$RUNNER_DIR/.service" 2>/dev/null || true; }

if [ "$MODE" = "status" ]; then
  svc=$(service_name)
  if [ -z "$svc" ]; then echo "No runner is installed in $RUNNER_DIR."; exit 1; fi
  systemctl --no-pager status "$svc" | head -12
  exit 0
fi

if [ "$MODE" = "remove" ]; then
  [ -n "$TOKEN" ] || { echo "--remove needs --token <removal token> (Settings -> Actions -> Runners -> the runner -> Remove)." >&2; exit 2; }
  if [ -x "$RUNNER_DIR/svc.sh" ]; then
    (cd "$RUNNER_DIR" && ./svc.sh stop || true; ./svc.sh uninstall || true)
  fi
  sudo -u "$RUNNER_USER" bash -c "cd '$RUNNER_DIR' && ./config.sh remove --token '$TOKEN'"
  echo "Runner removed from GitHub and the service uninstalled. $RUNNER_DIR and the user $RUNNER_USER are left in place."
  exit 0
fi

[ -n "$TOKEN" ] || { echo "Missing --token <TOKEN>. See the top of this script for where to get it." >&2; exit 2; }
if [ -f "$RUNNER_DIR/.runner" ]; then
  echo "A runner is already configured in $RUNNER_DIR (name: $RUNNER_NAME). Use --status, or --remove first." >&2
  exit 1
fi

echo "== tools"
if ! command -v shellcheck >/dev/null; then
  apt-get update -qq && apt-get install -y -qq shellcheck
fi
for c in git curl tar python3 logrotate shellcheck; do
  command -v "$c" >/dev/null || [ -x "/usr/sbin/$c" ] || { echo "missing: $c" >&2; exit 1; }
done
echo "   git, curl, tar, python3, logrotate, shellcheck present"

echo "== user $RUNNER_USER"
if ! id "$RUNNER_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$RUNNER_USER"
fi
echo "   $(id "$RUNNER_USER")"

echo "== runner $RUNNER_VERSION in $RUNNER_DIR"
mkdir -p "$RUNNER_DIR"
TARBALL="actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/$TARBALL" "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/${TARBALL}"
echo "${RUNNER_SHA256}  $TMP/$TARBALL" | sha256sum -c - >/dev/null || { echo "STOPPING: the download does not match the published SHA-256." >&2; exit 1; }
echo "   download verified (sha256)"
tar -xzf "$TMP/$TARBALL" -C "$RUNNER_DIR"
chown -R "$RUNNER_USER:$RUNNER_USER" "$RUNNER_DIR"
"$RUNNER_DIR/bin/installdependencies.sh" >/dev/null

echo "== register with $REPO_URL as $RUNNER_NAME [$RUNNER_LABELS]"
sudo -u "$RUNNER_USER" bash -c "cd '$RUNNER_DIR' && ./config.sh --unattended --url '$REPO_URL' --token '$TOKEN' --name '$RUNNER_NAME' --labels '$RUNNER_LABELS' --work _work --replace"

echo "== service"
(cd "$RUNNER_DIR" && ./svc.sh install "$RUNNER_USER" >/dev/null && ./svc.sh start >/dev/null)
svc=$(service_name)
systemctl is-active --quiet "$svc" && echo "   $svc is running" || { echo "   $svc did not start - see: journalctl -u $svc" >&2; exit 1; }

echo
echo "Done. On GitHub, Settings -> Actions -> Runners now lists '$RUNNER_NAME' as Idle."
echo "Open the pull request and press 'Re-run all jobs' (or push again): the checks run here."
