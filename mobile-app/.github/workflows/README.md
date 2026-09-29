# Building iOS without owning a Mac

Apple requires macOS to build an iPhone app. They do not require it to be
*your* macOS. `ios-release.yml` runs the whole build on a GitHub-hosted Mac
and uploads straight to App Store Connect app **6755961280**.

Use this when the local Mac cannot run a current Xcode — which is what
happened on 19 Sep 2026: macOS 26.5.2, and the App Store only offering an
Xcode that needs 26.6.

## Five secrets, set once

GitHub → the repository → **Settings** → **Secrets and variables** →
**Actions** → **New repository secret**.

| Secret | Where it comes from |
|---|---|
| `APPLE_TEAM_ID` | Apple Developer → Membership. Ten characters, like `A1B2C3D4E5` |
| `ASC_API_KEY_ID` | App Store Connect → Users and Access → **Integrations** → App Store Connect API → generate a key with the **App Manager** role. This is the Key ID |
| `ASC_API_ISSUER_ID` | The Issuer ID shown on that same page |
| `ASC_API_KEY_P8_BASE64` | The `.p8` file that page downloads — **it can only be downloaded once**. Then: `base64 -i AuthKey_XXX.p8 \| pbcopy` |
| `GOOGLE_SERVICE_INFO_PLIST_BASE64` | Firebase project `ucaas-f36a6` → add an iOS app → download `GoogleService-Info.plist`. Then: `base64 -i GoogleService-Info.plist \| pbcopy` |

An **API key, not an Apple ID password**: a password needs two-factor
approval every time, which cannot work unattended.

## Running it

Actions tab → **Build and upload iOS** → **Run workflow**.

About 20–30 minutes. If it fails, the build logs are attached to the run.

**Cost:** macOS runners are billed at 10x on private repositories. A build is
roughly 20–30 runner-minutes, so budget accordingly.

## What it will not do

- **It cannot make a locked iPhone ring.** That needs the VoIP push
  certificate, which does not exist — verified absent on 181 on 19 Sep 2026.
  See `ios/RUNBOOK.md` step 6.
- **It cannot test anything.** It compiles and uploads. Whether a call
  connects is only answerable on a real handset through TestFlight.
