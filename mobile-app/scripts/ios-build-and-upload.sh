#!/usr/bin/env bash
# Archive, export and upload to App Store Connect app 6755961280.
# macOS + Xcode only. See ios/RUNBOOK.md for the one-off setup.
set -euo pipefail

SCHEME="MCM"
WORKSPACE="ios/MCM.xcworkspace"
ARCHIVE="build/MCM.xcarchive"
EXPORT_DIR="build/export"

die() { echo "ERROR: $*" >&2; exit 1; }

[[ "$(uname -s)" == "Darwin" ]] || die "This must run on macOS. Apple does not allow iOS builds anywhere else."
command -v xcodebuild >/dev/null || die "xcodebuild not found. Install Xcode and its command line tools."
[[ -d "$WORKSPACE" ]] || die "$WORKSPACE not found. Run 'cd ios && pod install' first, and see ios/RUNBOOK.md step 1."
grep -q REPLACE_WITH_TEAM_ID ios/exportOptions.plist \
  && die "ios/exportOptions.plist still says REPLACE_WITH_TEAM_ID. Put your real Team ID in it."
: "${ASC_API_KEY_ID:?Set ASC_API_KEY_ID — see ios/RUNBOOK.md step 7}"
: "${ASC_API_ISSUER_ID:?Set ASC_API_ISSUER_ID — see ios/RUNBOOK.md step 7}"

echo "==> Archiving"
rm -rf "$ARCHIVE" "$EXPORT_DIR"
xcodebuild archive \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates \
  -authenticationKeyID "$ASC_API_KEY_ID" \
  -authenticationKeyIssuerID "$ASC_API_ISSUER_ID" \
  -authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_${ASC_API_KEY_ID}.p8"

echo "==> Verifying the archive can actually receive calls"
PLIST="$ARCHIVE/Products/Applications/$SCHEME.app/Info.plist"
# Checked here rather than after upload: a build missing the voip background
# mode installs and runs perfectly, and simply never rings. That is a whole
# wasted review cycle to discover.
/usr/libexec/PlistBuddy -c "Print :UIBackgroundModes" "$PLIST" 2>/dev/null | grep -q voip \
  || die "The archive has no 'voip' background mode. It would never ring. See ios/RUNBOOK.md step 4."
echo "    voip background mode present"

echo "==> Exporting and uploading to App Store Connect"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist ios/exportOptions.plist \
  -allowProvisioningUpdates \
  -authenticationKeyID "$ASC_API_KEY_ID" \
  -authenticationKeyIssuerID "$ASC_API_ISSUER_ID" \
  -authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_${ASC_API_KEY_ID}.p8"

cat <<'DONE'

Uploaded.

  Next: https://appstoreconnect.apple.com/apps/6755961280/distribution/ios/version/inflight
  The build appears under TestFlight in 5-30 minutes once Apple has processed it.

  Test on a REAL device through TestFlight before submitting. The simulator
  cannot receive VoIP pushes, so background calling cannot be tested any
  other way.
DONE
