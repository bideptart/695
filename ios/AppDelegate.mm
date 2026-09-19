#import "AppDelegate.h"

#import <React/RCTBundleURLProvider.h>
#import <PushKit/PushKit.h>
#import <RNCallKeep.h>
#import <RNVoipPushNotificationManager.h>
#import <Firebase.h>

/* ---------------------------------------------------------------------------
   The one file where a VoIP app on iPhone is usually got wrong.

   Apple's rule is absolute: when a PushKit notification arrives you MUST report
   an incoming call to CallKit before the delegate method returns. Not after a
   network round-trip, not once SIP has registered — before it returns.

   Miss it and iOS kills the app immediately. Miss it repeatedly and Apple
   revokes the app's PushKit privileges entirely, which cannot be undone from
   code and is a support case with Apple to restore.

   So the order here is: report the call first, hand the payload to JavaScript
   second, and let SIP catch up on its own. The JavaScript side matches the
   INVITE to the already-ringing call by caller id — see matchPendingCall() in
   src/telephony/CallKeepService.ts.
   --------------------------------------------------------------------------- */

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  self.moduleName = @"MCM";
  self.initialProps = @{};

  [FIRApp configure];

  /* Registers for VoIP pushes at launch, not when a screen asks for them. A
     token that arrives before React has mounted would otherwise be dropped,
     and the phone would silently never ring. */
  [RNVoipPushNotificationManager voipRegistration];

  return [super application:application didFinishLaunchingWithOptions:launchOptions];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge
{
  return [self bundleURL];
}

- (NSURL *)bundleURL
{
#if DEBUG
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
#endif
}

#pragma mark - PushKit

- (void)pushRegistry:(PKPushRegistry *)registry
    didUpdatePushCredentials:(PKPushCredentials *)credentials
                     forType:(PKPushType)type
{
  /* This token is what notification-api stores as device_token_voip. It is
     sent to the platform at sign-in; see src/api/auth.ts. */
  [RNVoipPushNotificationManager didUpdatePushCredentials:credentials forType:(NSString *)type];
}

- (void)pushRegistry:(PKPushRegistry *)registry
    didInvalidatePushTokenForType:(PKPushType)type
{
  [RNVoipPushNotificationManager didInvalidatePushTokenForType:(NSString *)type];
}

- (void)pushRegistry:(PKPushRegistry *)registry
    didReceiveIncomingPushWithPayload:(PKPushPayload *)payload
                              forType:(PKPushType)type
                withCompletionHandler:(void (^)(void))completion
{
  NSDictionary *data = payload.dictionaryPayload;

  NSString *uuid       = data[@"callUuid"] ?: [[NSUUID UUID] UUIDString];
  NSString *callerId   = data[@"callerId"] ?: @"Unknown";
  NSString *callerName = data[@"callerName"] ?: callerId;

  /* FIRST. Before anything else, and before this method returns. */
  [RNCallKeep reportNewIncomingCall:uuid
                             handle:callerId
                         handleType:@"number"
                           hasVideo:NO
                localizedCallerName:callerName
                    supportsHolding:YES
                       supportsDTMF:YES
                   supportsGrouping:NO
                 supportsUngrouping:NO
                        fromPushKit:YES
                            payload:data
              withCompletionHandler:completion];

  /* Only now hand it to JavaScript, which will register SIP and answer. */
  [RNVoipPushNotificationManager didReceiveIncomingPushWithPayload:payload
                                                          forType:(NSString *)type];
}

#pragma mark - CallKit continuity

- (BOOL)application:(UIApplication *)application
    continueUserActivity:(NSUserActivity *)userActivity
      restorationHandler:(void (^)(NSArray<id<UIUserActivityRestoring>> *))restorationHandler
{
  /* Lets someone tap a number in the phone's own recents — where our calls
     appear, because includesCallsInRecents is on — and have it dial here. */
  return [RNCallKeep application:application
            continueUserActivity:userActivity
              restorationHandler:restorationHandler];
}

@end
