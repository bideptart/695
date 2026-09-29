# Getting this onto App Store Connect

**App Store Connect record:** app id `6755961280` — it already exists, which
means the Apple Developer account is in place.

**This cannot be done from server 215.** Building a signed `.ipa` requires
macOS and Xcode; that is Apple's restriction, not ours. 215 is Linux and has no
`xcodebuild`, `pod`, `xcrun`, `altool` or `fastlane` — checked on 19 Sep 2026.

Everything below runs **on a Mac**, once. After that, `npm run ios:upload`
is a single command.

---

## Before you start — the one thing still missing

The **VoIP push certificate does not exist.** Verified on 181 on 19 Sep 2026:
`VOIP_PEM_FILE_NAME` is unset in `notification-api/.env` and no `.pem`, `.p8`
or `.p12` file exists anywhere in that service. Control: the same search for
`.json` returned two files, so the search works and the zero is real.

You can upload and ship a build without it. **The app simply will not ring on
a locked iPhone until it is installed.** Do step 6 or accept that limitation
knowingly.

---

## 1. Generate the Xcode project shell

The `.xcodeproj` is a large generated file and is not kept in this repository.
Create it from the React Native template of the exact version in
`package.json` (0.77.0), then keep only its `ios/` folder:

```bash
cd /tmp
npx @react-native-community/cli@latest init MCM --version 0.77.0 --skip-install
cp -R /tmp/MCM/ios/MCM /path/to/mycountrymobile-mobile/ios/
cp -R /tmp/MCM/ios/MCM.xcodeproj /path/to/mycountrymobile-mobile/ios/
```

## 2. Drop our files over the template's

```bash
cd /path/to/mycountrymobile-mobile/ios
cp AppDelegate.h AppDelegate.mm MCM/
```

Then merge `Info.plist.template` into `MCM/Info.plist`. **Read its comments
first** — each key there prevents a failure that never appears at build time,
only as a phone that will not ring.

## 3. Set the identity

In Xcode, select the MCM target:

| Setting | Value |
|---|---|
| Bundle Identifier | must match the one on app `6755961280` |
| Team | your Apple Developer team |
| Deployment target | 15.1 |
| Signing | Automatically manage signing |

Put the same Team ID into `exportOptions.plist`, replacing
`REPLACE_WITH_TEAM_ID`.

## 4. Capabilities

Signing & Capabilities → add all three:

- **Push Notifications**
- **Background Modes** → tick *Voice over IP*, *Audio…*, *Remote notifications*
- Attach `MCM.entitlements` (it sets `aps-environment` to `production` —
  `development` there is the commonest reason a build uploads fine and then
  never receives a push)

## 5. Firebase

Download `GoogleService-Info.plist` from Firebase project **`ucaas-f36a6`** —
which already exists; its service account is installed on 181 — and add it to
the Xcode target.

## 6. The VoIP certificate

1. Apple Developer → Certificates → **VoIP Services Certificate** for this
   bundle id.
2. Export from Keychain as `.p12`, then:
   ```bash
   openssl pkcs12 -in voip.p12 -out voip.pem -nodes -clcerts
   ```
3. Copy to `/var/www/prod/notification-api/public/voip.pem` on **181**, and set
   in that service's `.env`:
   ```
   VOIP_PEM_FILE_NAME=voip.pem
   VOIP_APNS_TOPIC=<bundle id>.voip
   ```
   The topic **must** end in `.voip`. Apple rejects a VoIP push sent to the
   plain bundle id, and the rejection is a silent 400 that never reaches the
   handset.
4. Restart `notification-api` and confirm it starts clean.

## 7. Install and build

```bash
npm install
cd ios && pod install && cd ..
npm run ios:upload
```

That script archives, exports and uploads. It needs two environment variables —
an App Store Connect API key is far better than an Apple ID password here,
because it does not need two-factor approval on every run:

```bash
export ASC_API_KEY_ID=...        # App Store Connect → Users and Access → Integrations
export ASC_API_ISSUER_ID=...
# and the .p8 key file at ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8
```

---

## What happens after the upload

1. The build appears under **TestFlight** in 5–30 minutes after Apple processes it.
2. Apple emails about any missing compliance answers — `ITSAppUsesNonExemptEncryption`
   is already set to `false` in our plist, which covers the usual one.
3. **Test on a real device through TestFlight before submitting for review.**
   The simulator cannot receive VoIP pushes, so background calling is untestable
   any other way.

## What review will ask about

A calling app gets stricter scrutiny than average. Expect to have ready:

- **A working demo account.** Reviewers must be able to sign in and place a
  real call. Give them a real extension with credit on it.
- **Why the app needs VoIP background mode** — it is a business phone; the
  answer is that it receives calls.
- The first submission for a VoIP app is rarely the one that passes. Budget for
  a rejection and a resubmission.

---

## Honest status

| | |
|---|---|
| App Store Connect record | **exists** — `6755961280` |
| Apple Developer account | **exists** — implied by the record above |
| Signed build | **does not exist.** Never compiled, on any machine |
| VoIP certificate | **does not exist.** Verified absent on 181 |
| Inbound-call push link | **written, not applied.** See `backend-link/` |
| Tested on a device | **never** |

The app passes its type and code checks. It has never been run.
