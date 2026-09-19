#import <RCTAppDelegate.h>
#import <UIKit/UIKit.h>
#import <PushKit/PushKit.h>

/* PKPushRegistryDelegate is what lets iOS wake this app for a call. Without
   it declared here the PushKit callbacks in AppDelegate.mm are never invoked
   and the phone never rings — with no error anywhere to explain why. */
@interface AppDelegate : RCTAppDelegate <PKPushRegistryDelegate>

@end
