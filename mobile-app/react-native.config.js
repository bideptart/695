/* Firebase is Android-only in this app.

   iOS is woken by a VoIP push sent straight to Apple from notification-api,
   using a certificate — it never goes through Firebase. Autolinking would
   still add the Firebase pods to the iOS target, which forces
   `use_frameworks!` and its static-framework workaround, and demands a
   GoogleService-Info.plist that iOS has no use for. Excluding them here
   keeps the iOS build to what it actually needs. */
module.exports = {
  dependencies: {
    '@react-native-firebase/app': {platforms: {ios: null}},
    '@react-native-firebase/messaging': {platforms: {ios: null}},
  },
};
