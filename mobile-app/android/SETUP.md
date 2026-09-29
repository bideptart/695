# Android setup

## 1. Firebase

A Firebase project already exists for this platform. Verified on 181 on
19 September 2026: `notification-api/public/` contains
`ucaas-f36a6-firebase-adminsdk-fbsvc-0bfb2e2d4e.json`, so the **server half is
already credentialed** — project `ucaas-f36a6`.

What is needed is the *client* half:

1. Firebase console → project `ucaas-f36a6` → add an Android app with this
   app's package name.
2. Download `google-services.json` into `android/app/`.
   It is git-ignored deliberately: it identifies the app and should come from
   the console, not from a copy in the repository.

## 2. Gradle

`android/build.gradle`:
```gradle
classpath 'com.google.gms:google-services:4.4.2'
```

`android/app/build.gradle`, at the bottom:
```gradle
apply plugin: 'com.google.gms.google-services'
```

## 3. Manifest

Merge `MANIFEST-ADDITIONS.xml` into `android/app/src/main/AndroidManifest.xml`.
Read the comments in that file before dropping any line: each permission there
prevents a specific failure that does not show up at build time.

## 4. minSdk

`android/build.gradle` → `minSdkVersion = 24`. react-native-webrtc and
ConnectionService both require it.

## 5. Battery optimisation

Some manufacturers — Xiaomi, Oppo, Vivo, Samsung to a lesser extent — kill
background apps aggressively regardless of what Android says. On those phones a
high-priority FCM message can still be delayed or dropped. The app should point
people at the battery-optimisation exemption when it detects a missed wake.
This is a known limitation of every calling app on Android, not something this
code can fully solve.
