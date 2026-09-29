# Building and submitting through Expo (EAS)

**Expo account:** `sk3group` · **App Store Connect app:** `6755961280`

EAS builds on Expo's Macs and submits to Apple for you. **You do not need
Xcode, and you do not need to update macOS.** Everything below runs on any
machine with Node — including this Linux server.

---

## Why this project can use EAS at all

EAS needs a native iOS project. This is a bare React Native app, so `ios/` is
committed to the repository and EAS builds it exactly as it finds it.

That `ios/` folder was generated on **Linux** on 20 Sep 2026 and three things
were fixed in it that would each have failed a build:

1. **React Native 0.77 generates a Swift AppDelegate.** The PushKit wiring was
   written in Objective-C, and the project compiles `AppDelegate.swift` only —
   so it was never going to run, and nothing would have warned us. Rewritten
   in Swift.
2. **iOS does not need Firebase.** `notification-api` sends iOS VoIP pushes
   straight to Apple with a certificate; only Android goes through FCM.
   Firebase is now excluded from the iOS build in `react-native.config.js`,
   which removes `use_frameworks!`, its static-framework workaround, and the
   `GoogleService-Info.plist` requirement on iOS.
3. **The JavaScript imported Firebase at the top of the file**, which would
   have crashed on iOS reaching for a module no longer in the binary. It is
   now required lazily, on Android only.

---

## One-off setup

```bash
npm install --global eas-cli
eas login            # the sk3group account
```

Link the project to your Expo account. This writes a project id into the
config and is the only step that needs your account interactively:

```bash
eas init
```

## Apple credentials

EAS can create and manage the signing certificates itself — that is the main
reason to use it. It will ask for your Apple ID the first time and store what
it makes.

```bash
eas credentials
```

Choose **iOS** → **production**. Let EAS generate the Distribution
Certificate and Provisioning Profile if you have none.

**The bundle identifier must match App Store Connect app `6755961280`.**
It is currently set to `com.mycountrymobile.mcm` in
`ios/MCM.xcodeproj/project.pbxproj`. If App Store Connect says something
different, change it there first — a mismatch fails at submission, after the
build has already been paid for.

## Build

```bash
eas build --platform ios --profile production
```

15–30 minutes. It prints a URL you can watch.

## Submit to Apple

```bash
eas submit --platform ios --latest
```

Then it appears under TestFlight at
`https://appstoreconnect.apple.com/apps/6755961280/distribution/ios/version/inflight`
within 5–30 minutes.

## Android, while you are there

```bash
eas build --platform android --profile production
```

Android needs `android/app/google-services.json` from Firebase project
`ucaas-f36a6` — it is git-ignored deliberately, so add it locally before
building.

---

## What this still will not do

**An iPhone will not ring while locked.** That needs the VoIP push
certificate, which does not exist — verified absent on 181 on 19 Sep 2026
with a control. Everything else works without it.

To create it:

1. Apple Developer → Certificates → **VoIP Services Certificate** for
   `com.mycountrymobile.mcm`.
2. Export from Keychain as `.p12`, then
   `openssl pkcs12 -in voip.p12 -out voip.pem -nodes -clcerts`.
3. Copy to `/var/www/prod/notification-api/public/voip.pem` on **181** and set
   in that service's `.env`:
   ```
   VOIP_PEM_FILE_NAME=voip.pem
   VOIP_APNS_TOPIC=com.mycountrymobile.mcm.voip
   ```
   The topic **must** end in `.voip`. Apple rejects a VoIP push sent to the
   plain bundle id, and the rejection is a silent 400 that never reaches the
   handset.
4. Restart `notification-api`.

And separately: **nothing in the call path yet asks for a push at all.** That
code is written and waiting in `backend-link/`, not applied.

---

## Honest status

| | |
|---|---|
| Apple Developer account | **active** |
| App Store Connect record | **exists** — 6755961280 |
| iOS native project | **generated and committed**, never compiled |
| Swift PushKit wiring | **written**, never compiled |
| VoIP certificate | **does not exist** |
| Call path → push | **written, not applied** |
| Run on a phone | **never** |

The first EAS build is the first time this code will ever be compiled. Expect
to fix something; that is normal, and the build log will say what.
