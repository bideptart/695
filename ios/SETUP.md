# iOS setup

Everything here is a one-off. None of it can be done without an Apple
Developer account, which is the single hard prerequisite for the iOS app.

## 1. Capabilities in Xcode

Signing & Capabilities → add:

- **Push Notifications**
- **Background Modes** → tick *Voice over IP*, *Audio, AirPlay and Picture in
  Picture*, *Remote notifications*

## 2. The VoIP push certificate

This is the piece the platform is currently missing. Verified on 181 on
19 September 2026: `VOIP_PEM_FILE_NAME` is unset and no certificate file
exists anywhere in `notification-api`.

1. Apple Developer → Certificates → **VoIP Services Certificate** for the app's
   bundle id.
2. Export it from Keychain as `.p12`, then convert:
   ```bash
   openssl pkcs12 -in voip.p12 -out voip.pem -nodes -clcerts
   ```
3. Put `voip.pem` in `notification-api/public/` on 181 and set in `.env`:
   ```
   VOIP_PEM_FILE_NAME=voip.pem
   VOIP_APNS_TOPIC=<bundle id>.voip
   ```
   The topic **must** end in `.voip` — Apple rejects a VoIP push sent to the
   plain bundle id, and the rejection is a silent 400 that never reaches the
   handset.

## 3. AppDelegate

`react-native-voip-push-notification` requires PushKit wiring in
`AppDelegate.mm`. Follow that package's README exactly; the critical rule is
that the PushKit callback **must** report a call to CallKit before it returns.
iOS terminates the app if it does not, and revokes PushKit privileges after
repeated offences.

## 4. Pods

```bash
cd ios && pod install
```

## 5. Testing

The simulator cannot receive VoIP pushes. Background-call behaviour must be
tested on a real device, signed with a real provisioning profile.
