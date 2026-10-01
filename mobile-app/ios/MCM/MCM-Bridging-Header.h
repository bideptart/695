//  Lets the Swift AppDelegate reach the two Objective-C libraries that do the
//  actual work of waking the phone and driving the system call screen.
//
//  Without use_frameworks! in the Podfile, this bridging header is how Swift
//  sees them. If the Podfile ever gains use_frameworks!, these imports must
//  become `import RNCallKeep` / `import RNVoipPushNotification` in Swift
//  instead, and this file goes away.

#import <RNCallKeep/RNCallKeep.h>
#import <RNVoipPushNotification/RNVoipPushNotificationManager.h>
