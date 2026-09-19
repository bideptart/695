#!/usr/bin/env bash
# One-off setup on a Mac. Run it from inside the cloned repository.
#
# It does every step a terminal can do, then stops and tells you the few
# things that can only be done in Xcode's window. It is safe to run twice —
# each step checks whether it has already been done.
set -euo pipefail

RN_VERSION="0.77.0"
APP="MCM"
BOLD=$'\033[1m'; GREEN=$'\033[32m'; RED=$'\033[31m'; YELL=$'\033[33m'; OFF=$'\033[0m'

ok()   { echo "${GREEN}  ok${OFF}  $*"; }
warn() { echo "${YELL}  !! ${OFF} $*"; }
die()  { echo "${RED}STOPPED:${OFF} $*" >&2; exit 1; }
step() { echo; echo "${BOLD}$*${OFF}"; }

step "Checking this is a Mac with the tools we need"

if [[ "$(uname -s)" != "Darwin" ]]; then
  # Overwhelmingly the cause: the person is still inside an SSH session to the
  # Linux server and has not noticed the terminal is no longer showing their
  # own machine. Say that, rather than just "not a Mac".
  die "This is $(uname -s), not a Mac — so Xcode can never exist here.

  You are almost certainly still connected to the server by SSH.
  Look at your prompt: if it says ${BOLD}$(whoami)@$(hostname -s)${OFF}, that is the SERVER,
  not your Mac.

  Type ${BOLD}exit${OFF} to leave the server, until the prompt shows your own
  computer's name, then start again from the git clone step.

  If you have no terminal open on the Mac itself: press Command and Space
  together, type Terminal, and press Return."
fi
ok "macOS $(sw_vers -productVersion)"

if ! command -v xcodebuild >/dev/null; then
  die "Xcode is not installed. Get it from the App Store, open it once to accept the licence, then run:
       sudo xcode-select --switch /Applications/Xcode.app
       xcode-select --install"
fi
ok "$(xcodebuild -version | head -1)"

if ! xcodebuild -runFirstLaunch >/dev/null 2>&1; then
  warn "Xcode wanted to finish its first-run setup. If it asked for your password, that was normal."
fi

command -v node >/dev/null || die "Node is not installed. Easiest fix:  brew install node"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
(( NODE_MAJOR >= 18 )) || die "Node $NODE_MAJOR is too old. This needs 18 or newer:  brew install node"
ok "node $(node -v)"

if ! command -v pod >/dev/null; then
  die "CocoaPods is not installed. Easiest fix:  brew install cocoapods"
fi
ok "cocoapods $(pod --version)"

step "Installing JavaScript dependencies"
if [[ -d node_modules ]]; then
  ok "node_modules already present — skipping (delete it to force a reinstall)"
else
  npm install --no-audit --no-fund
  ok "installed"
fi

step "Generating the Xcode project"
# The .xcodeproj is a large generated file and is deliberately not kept in the
# repository — it would conflict on every change and carries machine-specific
# paths. It is regenerated from the React Native template of the exact version
# in package.json, then our own files are laid over the top.
if [[ -d "ios/${APP}.xcodeproj" ]]; then
  ok "ios/${APP}.xcodeproj already exists — skipping"
else
  TMP="$(mktemp -d)"
  echo "  generating from the React Native ${RN_VERSION} template…"
  ( cd "$TMP" && npx --yes @react-native-community/cli@latest init "$APP" \
      --version "$RN_VERSION" --skip-install --skip-git-init >/dev/null 2>&1 ) \
    || die "Could not generate the template. Run this and read the error:
       cd $TMP && npx @react-native-community/cli@latest init $APP --version $RN_VERSION --skip-install"

  cp -R "$TMP/$APP/ios/$APP" ios/
  cp -R "$TMP/$APP/ios/$APP.xcodeproj" ios/
  rm -rf "$TMP"
  ok "project generated"

  # Our AppDelegate carries the PushKit wiring. Without it the phone can never
  # be woken for a call, and nothing anywhere reports an error.
  cp ios/AppDelegate.h ios/AppDelegate.mm "ios/$APP/"
  ok "PushKit AppDelegate installed over the template's"
fi

step "Installing native dependencies (this takes a few minutes the first time)"
if [[ -d "ios/Pods" ]]; then
  ok "Pods already installed — skipping (delete ios/Pods to force)"
else
  ( cd ios && pod install )
  ok "pods installed"
fi

step "Checking what still needs a human"
NEEDS=0

if [[ ! -f "ios/$APP/GoogleService-Info.plist" ]]; then
  warn "GoogleService-Info.plist is missing — Android and iOS push both need it"
  NEEDS=1
fi
if grep -q REPLACE_WITH_TEAM_ID ios/exportOptions.plist 2>/dev/null; then
  warn "ios/exportOptions.plist still has a placeholder Team ID"
  NEEDS=1
fi
if ! grep -q "voip" "ios/$APP/Info.plist" 2>/dev/null; then
  warn "Info.plist has no 'voip' background mode — the app would never ring"
  NEEDS=1
fi

echo
if [[ $NEEDS -eq 0 ]]; then
  echo "${GREEN}${BOLD}Everything scriptable is done.${OFF}"
  echo "You can now upload with:    ${BOLD}npm run ios:upload${OFF}"
else
cat <<EOF

${BOLD}Four things are left, and they need Xcode's window, not the terminal.${OFF}
Full detail is in ${BOLD}ios/RUNBOOK.md${OFF} — this is the short version.

  ${BOLD}1.${OFF} Open the workspace:      ${BOLD}open ios/${APP}.xcworkspace${OFF}
     (the .xcworkspace, NOT the .xcodeproj — the .xcodeproj alone will not build)

  ${BOLD}2.${OFF} Select the ${APP} target → Signing & Capabilities:
       - Bundle Identifier: must match the one on App Store Connect app 6755961280
       - Team: your Apple Developer team
       - tick "Automatically manage signing"

  ${BOLD}3.${OFF} Still in Signing & Capabilities, press + and add all three:
       - Push Notifications
       - Background Modes  →  tick Voice over IP, Audio, Remote notifications
       - drag in ios/${APP}.entitlements

  ${BOLD}4.${OFF} Firebase project ucaas-f36a6 → download GoogleService-Info.plist
     and drag it into the ${APP} target in Xcode.

Then put your Team ID into ios/exportOptions.plist (replacing REPLACE_WITH_TEAM_ID),
merge ios/Info.plist.template into ios/${APP}/Info.plist, and run:

     ${BOLD}npm run ios:upload${OFF}

EOF
fi
