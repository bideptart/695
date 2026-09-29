import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import PushKit

/* ---------------------------------------------------------------------------
   The one file where a VoIP app on iPhone is usually got wrong.

   Apple's rule is absolute: when a PushKit notification arrives you MUST
   report an incoming call to CallKit before the delegate method returns. Not
   after a network round trip, not once SIP has registered — before it returns.

   Miss it and iOS kills the app immediately. Miss it repeatedly and Apple
   revokes the app's PushKit entitlement, which cannot be undone from code and
   needs a support case with Apple to restore.

   So the order is: report the call first, hand the payload to JavaScript
   second, and let SIP catch up on its own. The JavaScript side matches the
   arriving INVITE to the already-ringing call by caller id — see
   matchPendingCall() in src/telephony/CallKeepService.ts.

   Written in Swift because React Native 0.77 generates a Swift AppDelegate.
   An Objective-C one is simply never compiled, and nothing warns you.
   RNCallKeep and RNVoipPushNotificationManager are Objective-C classes
   reached through MCM-Bridging-Header.h.
   --------------------------------------------------------------------------- */

@main
class AppDelegate: RCTAppDelegate, PKPushRegistryDelegate {

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    self.moduleName = "MCM"
    self.dependencyProvider = RCTAppDependencyProvider()
    self.initialProps = [:]

    /* Registered at launch, not when a screen asks. A token that arrives
       before React has mounted would otherwise be dropped, and the phone
       would silently never ring. */
    RNVoipPushNotificationManager.voipRegistration()

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }

  // MARK: - PushKit

  func pushRegistry(
    _ registry: PKPushRegistry,
    didUpdate pushCredentials: PKPushCredentials,
    for type: PKPushType
  ) {
    /* This token is what the platform stores as device_token_voip. It is sent
       at sign-in — see src/api/auth.ts — and notification-api addresses the
       VoIP push to it. */
    RNVoipPushNotificationManager.didUpdate(pushCredentials, forType: type.rawValue)
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    RNVoipPushNotificationManager.didInvalidatePushToken(forType: type.rawValue)
  }

  func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    let data = payload.dictionaryPayload

    let uuid = (data["callUuid"] as? String) ?? UUID().uuidString
    let callerId = (data["callerId"] as? String) ?? "Unknown"
    let callerName = (data["callerName"] as? String) ?? callerId

    /* FIRST. Before anything else, and before this method returns. */
    RNCallKeep.reportNewIncomingCall(
      uuid,
      handle: callerId,
      handleType: "number",
      hasVideo: false,
      localizedCallerName: callerName,
      supportsHolding: true,
      supportsDTMF: true,
      supportsGrouping: false,
      supportsUngrouping: false,
      fromPushKit: true,
      payload: data as? [AnyHashable: Any],
      withCompletionHandler: completion
    )

    /* Only now hand it to JavaScript, which registers SIP and answers. */
    RNVoipPushNotificationManager.didReceiveIncomingPush(with: payload, forType: type.rawValue)
  }

  // MARK: - CallKit continuity

  override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    /* Lets someone tap one of our calls in the phone's own recents — where
       they appear, because includesCallsInRecents is on — and redial here. */
    return RNCallKeep.application(
      application,
      continue: userActivity,
      restorationHandler: restorationHandler
    )
  }
}
