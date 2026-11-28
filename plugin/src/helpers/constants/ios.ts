export const GROUP_IDENTIFIER_TEMPLATE_REGEX = /{{GROUP_IDENTIFIER}}/gm;
export const BUNDLE_SHORT_VERSION_TEMPLATE_REGEX = /{{BUNDLE_SHORT_VERSION}}/gm;
export const BUNDLE_VERSION_TEMPLATE_REGEX = /{{BUNDLE_VERSION}}/gm;
export const CIO_DIDFINISHLAUNCHINGMETHOD_REGEX =
  /.*\[super(\s)application:application(\s)didFinishLaunchingWithOptions:launchOptions\];/;

export const CIO_DIDFAILTOREGISTERFORREMOTENOTIFICATIONSWITHERROR_REGEX =
  /return \[super application:application didFailToRegisterForRemoteNotificationsWithError:error\];/;

export const CIO_DIDFAILTOREGISTERFORREMOTENOTIFICATIONSWITHERRORFULL_REGEX =
  /(- \(void\)application:\(UIApplication \*\)application didFailToRegisterForRemoteNotificationsWithError:\(NSError \*\)error(\s|\n)*?\{)(.|\n){2}.*\n\}/;

export const CIO_DIDREGISTERFORREMOTENOTIFICATIONSWITHDEVICETOKEN_REGEX =
  /return \[super application:application didRegisterForRemoteNotificationsWithDeviceToken:deviceToken\];/;

export const CIO_APPDELEGATEDECLARATION_REGEX =
  /@implementation AppDelegate(.|\n)/;

export const CIO_APPDELEGATEHEADER_REGEX =
  /(@interface AppDelegate\s*:\s*EXAppDelegateWrapper\s*)(<([^>]+)>)?/;

export const CIO_RCTBRIDGE_DEEPLINK_MODIFIEDOPTIONS_REGEX =
  /^\s*RCTBridge\s*\*\s*\w+\s*=\s*\[\s*self\.reactDelegate\s+createBridgeWithDelegate:self\s+launchOptions:launchOptions\s*\];\s*$/gm;

export const CIO_LAUNCHOPTIONS_DEEPLINK_MODIFIEDOPTIONS_REGEX =
  /^\s*return\s\[\s*super\s*application:\s*application\s*didFinishLaunchingWithOptions\s*:\s*launchOptions\s*\];/gm;

export const CIO_DEEPLINK_COMMENT_REGEX =
  /\sDeep link workaround for app killed state start/gm;
export const DEFAULT_BUNDLE_VERSION = '1';
export const DEFAULT_BUNDLE_SHORT_VERSION = '1.0';
export const CIO_TARGET_NAME = 'CustomerIOSDK';
export const CIO_NOTIFICATION_TARGET_NAME = 'NotificationService';
export const CIO_LIVE_ACTIVITY_WIDGET_TARGET_NAME = 'CIOLiveActivityWidget';
// Live Activities require iOS 16.2+; used as the injected widget extension's deployment target.
export const DEFAULT_LIVE_ACTIVITY_DEPLOYMENT_TARGET = '16.2';

// The Customer.io iOS SDK's Swift package. Spelled exactly as customerio-reactnative's podspec passes
// it to React Native's `spm_dependency`, so the Pods project and the app project name one package.
export const CUSTOMERIO_IOS_PACKAGE_URL =
  'https://github.com/customerio/customerio-ios.git';

// Spelled exactly as React Native Firebase writes it (`sdkVersions.ios.firebaseSpmUrl`): it looks up
// an existing app-project reference by this string, and two spellings of one repository would give
// the workspace two packages with the same identity.
export const FIREBASE_IOS_SDK_PACKAGE_URL =
  'https://github.com/firebase/firebase-ios-sdk.git';

// The range customerio-reactnative 7.x's `fcm` subspec allowed for FirebaseMessaging. A range rather
// than a minimum on a current major, so the app's other Firebase users (React Native Firebase asks
// for up to the next major from its default) still resolve to one version. Swift Package Manager
// picks the newest version every requirement allows.
export const FIREBASE_IOS_SDK_REQUIREMENT = {
  kind: 'versionRange',
  minimumVersion: '8.7.0',
  maximumVersion: '14.0.0',
} as const;

export const CIO_APPDELEGATEHEADER_IMPORT_SNIPPET = `#import <UserNotifications/UserNotifications.h>`;
export const CIO_APPDELEGATEHEADER_USER_NOTIFICATION_CENTER_SNIPPET =
  'UNUserNotificationCenterDelegate';
export const CIO_PUSHNOTIFICATIONHANDLERDECLARATION_SNIPPET = `
CIOAppPushNotificationsHandler* pnHandlerObj = [[CIOAppPushNotificationsHandler alloc] init];
`;
export const CIO_RCTBRIDGE_DEEPLINK_MODIFIEDOPTIONS_SNIPPET = `
RCTBridge *bridge = [self.reactDelegate createBridgeWithDelegate:self launchOptions:modifiedLaunchOptions];
`;

export const CIO_LAUNCHOPTIONS_MODIFIEDOPTIONS_SNIPPET = `
return [super application:application didFinishLaunchingWithOptions:modifiedLaunchOptions];`;

export const CIO_DIDFAILTOREGISTERFORREMOTENOTIFICATIONSWITHERROR_SNIPPET = `
  [super application:application didFailToRegisterForRemoteNotificationsWithError:error];
  [pnHandlerObj application:application error:error];
`;

export const CIO_DIDREGISTERFORREMOTENOTIFICATIONSWITHDEVICETOKEN_SNIPPET = `
  [super application:application didRegisterForRemoteNotificationsWithDeviceToken:deviceToken];
  return [pnHandlerObj application:application deviceToken:deviceToken];
`;

export const CIO_CONFIGURECIOSDKPUSHNOTIFICATION_SNIPPET = `
  // Register for push notifications
  [pnHandlerObj registerPushNotification];
`;

export const CIO_INITIALIZECIOSDK_SNIPPET = `  
  [pnHandlerObj initializeCioSdk];

// Code to make the CIO SDK compatible with expo-notifications package.
// 
// The CIO SDK and expo-notifications both need to handle when a push gets clicked. However, iOS only allows one click handler to be set per app.
// To get around this limitation, we set the CIO SDK as the click handler. The CIO SDK sets itself up so that when another SDK or host iOS app 
// sets itself as the click handler, the CIO SDK will still be able to handle when the push gets clicked, even though it's not the designated 
// click handler in iOS at runtime. 
// 
// This should work for most SDKs. However, expo-notifications is unique in it's implementation. It will not setup push click handling it if detects 
// that another SDK or host iOS app has already set itself as the click handler:
// https://github.com/expo/expo/blob/1b29637bec0b9888e8bc8c310476293a3e2d9786/packages/expo-notifications/ios/EXNotifications/Notifications/EXNotificationCenterDelegate.m#L31-L37
// ...to get around this, we must manually set it as the click handler after the CIO SDK. That's what this code block does.
//
// Note: Initialize the native iOS SDK and setup SDK push click handling before running this code. 
# if __has_include(<EXNotifications/EXNotificationCenterDelegate.h>)
  // Creating a new instance, as the comments in expo-notifications suggests, does not work. With this code, if you send a CIO push to device and click on it,
  // no push metrics reporting will occur.
  // EXNotificationCenterDelegate *notificationCenterDelegate = [[EXNotificationCenterDelegate alloc] init];

  // ...instead, get the singleton reference from Expo. 
  id<UNUserNotificationCenterDelegate> notificationCenterDelegate = (id<UNUserNotificationCenterDelegate>) [EXModuleRegistryProvider getSingletonModuleForClass:[EXNotificationCenterDelegate class]];
  UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
  center.delegate = notificationCenterDelegate;
# endif
`;

export const CIO_CONFIGUREDEEPLINK_KILLEDSTATE_SNIPPET = `
// Deep link workaround for app killed state start
NSMutableDictionary *modifiedLaunchOptions = [NSMutableDictionary dictionaryWithDictionary:launchOptions];
  if (launchOptions[UIApplicationLaunchOptionsRemoteNotificationKey]) {
      NSDictionary *pushContent = launchOptions[UIApplicationLaunchOptionsRemoteNotificationKey];
      if (pushContent[@"CIO"] && pushContent[@"CIO"][@"push"] && pushContent[@"CIO"][@"push"][@"link"]) {
        NSString *initialURL = pushContent[@"CIO"][@"push"][@"link"];
          if (!launchOptions[UIApplicationLaunchOptionsURLKey]) {
              modifiedLaunchOptions[UIApplicationLaunchOptionsURLKey] = [NSURL URLWithString:initialURL];
          }
      }
  }
//Deep link workaround for app killed state ends
`;

export const CIO_CONFIGUREDEEPLINK_KILLEDSTATE_SWIFT_SNIPPET = `
    // Deep link workaround for app killed state start
    var modifiedLaunchOptions = launchOptions
    if let launchOptions = launchOptions,
       let pushContent = launchOptions[UIApplication.LaunchOptionsKey.remoteNotification] as? [AnyHashable: Any],
       let cio = pushContent["CIO"] as? [String: Any],
       let push = cio["push"] as? [String: Any],
       let link = push["link"] as? String,
       !launchOptions.keys.contains(UIApplication.LaunchOptionsKey.url) {
        
        var mutableLaunchOptions = launchOptions
        mutableLaunchOptions[UIApplication.LaunchOptionsKey.url] = URL(string: link)
        modifiedLaunchOptions = mutableLaunchOptions
    }
    // Deep link workaround for app killed state ends
`;

export const CIO_REGISTER_PUSHNOTIFICATION_SNIPPET = `
@objc(registerPushNotification)
  public func registerPushNotification() {

    let center  = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.sound, .alert, .badge]) { (granted, error) in
      if error == nil{
        DispatchQueue.main.async {
          UIApplication.shared.registerForRemoteNotifications()
        }
      }
    }
  }`;

// How the FCM push handler gets Firebase configured. When the plugin adds Firebase, the app target
// links FirebaseCore and calls it directly.
export const CIO_FIREBASE_CORE_IMPORT_SNIPPET = 'import FirebaseCore\n';
export const CIO_CONFIGURE_FIREBASE_SNIPPET = `if (FirebaseApp.app() == nil) {
      FirebaseApp.configure()
    }`;

// With ios.pushNotification.useFirebaseFromApp the app brings Firebase, from pods or from React Native
// Firebase's Swift packages, and the app target may not link FirebaseCore itself (React Native
// Firebase links it there only on a second pod install). Finding FirebaseApp through the
// Objective-C runtime, the way the Customer.io SDK finds FirebaseMessaging, leaves the app target with
// no link-time Firebase dependency.
export const CIO_CONFIGURE_FIREBASE_FROM_APP_SNIPPET = `// The app brings Firebase (useFirebaseFromApp), so find FirebaseApp at runtime rather than linking it.
    if let firebaseAppClass = NSClassFromString("FIRApp"),
       let firebaseApp = firebaseAppClass as AnyObject as? NSObjectProtocol,
       firebaseApp.responds(to: NSSelectorFromString("defaultApp")),
       firebaseApp.responds(to: NSSelectorFromString("configure")) {
      if firebaseApp.perform(NSSelectorFromString("defaultApp"))?.takeUnretainedValue() == nil {
        _ = firebaseApp.perform(NSSelectorFromString("configure"))
      }
    } else {
      NSLog("[CustomerIO] Firebase is not in this app, so Customer.io can't receive an FCM token. ios.pushNotification.useFirebaseFromApp is set: add Firebase to the app, for example with React Native Firebase, or remove useFirebaseFromApp so the Customer.io plugin adds it.")
    }`;

export const CIO_REGISTER_PUSHNOTIFICATION_SNIPPET_v2 = `
    let center  = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.sound, .alert, .badge]) { (granted, error) in
      if error == nil{
        DispatchQueue.main.async {
          UIApplication.shared.registerForRemoteNotifications()
        }
      }
    }`;

export const CIO_REGISTER_PUSH_NOTIFICATION_PLACEHOLDER = /\{\{REGISTER_SNIPPET\}\}/;
// Regex to match MessagingPush initialization in AppDelegate (different from NSE initialization)
export const CIO_MESSAGING_PUSH_APP_DELEGATE_INIT_REGEX = /(MessagingPush(?:APN|FCM)\.initialize)/;
export const CIO_NATIVE_SDK_INITIALIZE_CALL = 'CustomerIOSDKInitializer.initialize()';
export const CIO_NATIVE_SDK_INITIALIZE_SNIPPET = `// Auto Initialize Native Customer.io SDK
    ${CIO_NATIVE_SDK_INITIALIZE_CALL}
    `;
