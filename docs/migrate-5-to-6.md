# Migrating from customerio-expo-plugin 5.x to 6.0

Version 6.0 changes where iOS apps with FCM push get Firebase. Firebase stopped publishing CocoaPods pods
after 12.19.0: Firebase 13 and later ship only as a Swift package. In 5.x, customerio-reactnative added
the FirebaseMessaging pod, so those apps stayed on Firebase 12. In 6.0, prebuild adds FirebaseMessaging
from Firebase's Swift package to the app target instead, so they get Firebase 13.

This only changes apps with `ios.pushNotification.provider` set to `fcm` and `useFirebaseFromApp` unset.
APN apps, apps with `useFirebaseFromApp`, Android and the JavaScript API don't change, and neither do
the plugin options. 6.0 works with the same customerio-reactnative versions as 5.x (`^8.0.0`).

## Check first: does anything else in your app bring Firebase?

Firebase's Swift package can't share an app with another copy of Firebase, or with pods of the Google
libraries Firebase is built on: GoogleUtilities, GoogleDataTransport, nanopb and PromisesObjC. Next to
Firebase's package, the iOS build fails with `Redefinition of module 'FBLPromises'`, or, with dynamic
frameworks, the app gets two copies of those libraries. If anything else brings them, let your app own
Firebase: set `useFirebaseFromApp`, and supply FirebaseMessaging the same way as the rest of your Firebase.

```json
["customerio-expo-plugin", { "ios": { "pushNotification": { "provider": "fcm", "useFirebaseFromApp": true } } }]
```

- **React Native Firebase**, in either of its modes (Swift packages, or pods with its `ios.disableSPM`
  option): set `useFirebaseFromApp` before you prebuild with 6.0, and add `@react-native-firebase/messaging`.
  In 5.x, React Native Firebase on CocoaPods shared customerio-reactnative's FirebaseMessaging pod with
  `useFirebaseFromApp` unset; in 6.0 it needs `useFirebaseFromApp` too. Prebuild warns when React Native
  Firebase is installed and `useFirebaseFromApp` is unset.
- **Other pods**, such as Google Sign-In and ML Kit. To find them, upgrade, regenerate the iOS project and
  look at what CocoaPods still installs:

  ```bash
  npm install customerio-expo-plugin@6
  npx expo prebuild --clean --platform ios
  grep -E '^  - "?(Firebase|GoogleUtilities|GoogleDataTransport|nanopb|PromisesObjC)' ios/Podfile.lock
  ```

  If you commit `ios/`, update it in place instead of `--clean` (steps 2 and 3 below), then run the `grep`.

  If it prints anything, set `useFirebaseFromApp`, add the FirebaseMessaging pod with
  `expo-build-properties`, then prebuild again (and run `pod install` if you commit `ios/`). The pod stays on
  Firebase 12 next to those pods, and, like every Firebase pod, needs `ios.useFrameworks` (`static` or
  `dynamic`):

  ```json
  ["expo-build-properties", { "ios": { "useFrameworks": "static", "extraPods": [{ "name": "FirebaseMessaging" }] } }]
  ```

With `useFirebaseFromApp`, the plugin adds no Firebase, and the Customer.io code finds your app's
FirebaseMessaging at runtime, as in 5.x. Without React Native Firebase, and with a `grep` that prints
nothing, the plugin owns Firebase: carry on below.

## What changed

- **FCM apps get FirebaseMessaging from Firebase's Swift package.** Prebuild adds
  `https://github.com/firebase/firebase-ios-sdk.git` to the app's Xcode project, up to the next major
  version from 13.0.0, and links its FirebaseMessaging product into the app target. A fresh package
  resolve, as on every clean prebuild and EAS build, picks the newest Firebase 13 release. Each prebuild
  sets that version rule again on the reference the plugin added, so move between Firebase 13 releases with
  Update to Latest Package Versions rather than by editing the rule. A project that already had its own reference to
  Firebase's package keeps its version rule, and the plugin links FirebaseMessaging from that reference.
- **The Podfile switch is `fcm-core`.** The plugin writes `$customerio_push_provider = 'fcm-core'`,
  customerio-reactnative's FCM module without the FirebaseMessaging pod. It wrote `'fcm'` in 5.x.
- **The Notification Service Extension still links no Firebase.** Its Customer.io push module doesn't
  call Firebase.
- **Switching away takes the package out.** When a later prebuild turns on `useFirebaseFromApp` or
  switches to `apn`, it removes the FirebaseMessaging link it added, and Firebase's package reference if
  nothing else uses it. A FirebaseMessaging link you added yourself stays.
- **Builds need Xcode 26.2 or later.** Firebase 13's package needs Swift 6.2.3. On EAS Build, use an
  image with Xcode 26.2 or later. Firebase 13 also needs iOS 15, below Expo's default deployment target.

## Upgrade an app that doesn't commit `ios/`

This is the default Expo setup: EAS Build runs prebuild for you. After the check above, build as usual.
To build locally, regenerate the iOS project first:

```bash
npx expo prebuild --clean --platform ios
```

## Upgrade an app that commits `ios/`

EAS Build skips prebuild when `ios/` is in your repository, so run it on your machine and commit the
result.

1. Update the plugin:

   ```bash
   npm install customerio-expo-plugin@6
   ```

2. Update the iOS project in place, keeping your own changes to it. On Expo SDK 57 and later:

   ```bash
   npx expo prebuild --no-clean --platform ios
   ```

   On Expo SDK 56 and earlier, which have no `--no-clean` option:

   ```bash
   npx expo prebuild --platform ios
   ```

3. Install pods:

   ```bash
   cd ios && pod install
   ```

   When the plugin owns Firebase, CocoaPods removes the FirebaseMessaging pod and the pods it brought.

4. Check the result. `ios/Podfile` has `$customerio_push_provider = 'fcm-core'`, and:
   - When the plugin owns Firebase, the `grep` from the check above prints nothing. In Xcode, Package
     Dependencies shows firebase-ios-sdk, and the app target lists FirebaseMessaging under Frameworks,
     Libraries, and Embedded Content.
   - With `useFirebaseFromApp`, Firebase comes only from your own setup: prebuild added nothing from
     Firebase's package.

5. When the plugin owns Firebase, build once, so Xcode resolves Firebase's package and adds it to
   `ios/<YourApp>.xcworkspace/xcshareddata/swiftpm/Package.resolved`.

6. Commit `ios/`.

Later Firebase 13 releases don't need a prebuild: in Xcode, File > Packages > Update to Latest Package
Versions, then commit `Package.resolved`.

## Troubleshooting

- **`Redefinition of module 'FBLPromises'`, or `Class FIR... is implemented in both`** at launch: the app
  gets Firebase or its Google libraries from both pods and the package. See the check above.
- **Xcode can't resolve firebase-ios-sdk**: Xcode is older than 26.2.
- **Package resolution fails on two firebase-ios-sdk versions after turning on `useFirebaseFromApp` in a
  committed `ios/`**: React Native Firebase linked FirebaseCore from the package reference 6.0 added, so
  prebuild kept that reference (and warned), and it can still ask for Firebase 13. Change its version rule
  in Xcode under Package Dependencies to the one React Native Firebase uses, or run
  `npx expo prebuild --clean --platform ios`.
- **`no such module 'FirebaseMessaging'` when building, or the app stops at launch with
  `CIO: MessagingPushFCM needs FirebaseMessaging, but it isn't linked into the app`**: with
  `useFirebaseFromApp`, your app's Firebase setup has no FirebaseMessaging, as in 5.x. Add it as described
  in the check above.
- **A CI build with `-onlyUsePackageVersionsFromResolvedFile` or `-disableAutomaticPackageResolution`
  fails**: `Package.resolved` doesn't list Firebase yet. Build once without the flag (step 5) and commit it.
- **Going back to 5.x in a committed `ios/`**: run `npx expo prebuild --clean --platform ios` with 5.x, or
  remove firebase-ios-sdk from the project's Package Dependencies first. 5.x doesn't know about the package
  and adds the FirebaseMessaging pod next to it.
