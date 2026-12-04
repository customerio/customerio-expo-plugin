# Migrating from customerio-expo-plugin 5.x to 6.0

Version 6.0 changes where iOS apps with FCM push get Firebase. Firebase stopped publishing CocoaPods pods
after 12.19.0: Firebase 13 and later ship only as a Swift package. In 5.x, customerio-reactnative added
the FirebaseMessaging pod, so those apps stayed on Firebase 12. In 6.0, prebuild adds FirebaseMessaging
from Firebase's Swift package to the app target instead, so they get Firebase 13.

This only changes apps with `ios.pushNotification.provider` set to `fcm` and `useFirebaseFromApp` unset.
APN apps, apps with `useFirebaseFromApp`, Android and the JavaScript API don't change, and neither do
the plugin options. 6.0 works with the same customerio-reactnative versions as 5.x (`^8.0.0`).

## Check first: other Firebase or Google pods in your app

Firebase's Swift package can't share an app with Firebase pods, or with pods of the Google libraries
Firebase is built on: GoogleUtilities, GoogleDataTransport, nanopb and PromisesObjC. React Native
Firebase brings them in either of its modes (Swift packages, or pods with its `ios.disableSPM` option),
and so do pods such as Google Sign-In and ML Kit. Next to Firebase's package, the iOS build fails with
`Redefinition of module 'FBLPromises'`, or, with dynamic frameworks, the app gets two copies of those
libraries.

To check, upgrade, regenerate the iOS project and look at what CocoaPods still installs:

```bash
npm install customerio-expo-plugin@6
npx expo prebuild --clean --platform ios
grep -E '^  - "?(Firebase|GoogleUtilities|GoogleDataTransport|nanopb|PromisesObjC)' ios/Podfile.lock
```

If you commit `ios/`, update it in place instead of `--clean` (steps 2 and 3 below), then run the
`grep`.

If `grep` prints nothing, nothing else needs those libraries: carry on below. If it prints anything,
another library brings them, so let your app own Firebase: set `useFirebaseFromApp`, and supply
FirebaseMessaging the same way as the rest of your Firebase.

```json
["customerio-expo-plugin", { "ios": { "pushNotification": { "provider": "fcm", "useFirebaseFromApp": true } } }]
```

- With React Native Firebase, add `@react-native-firebase/messaging`. In 5.x, React Native Firebase on
  CocoaPods shared customerio-reactnative's FirebaseMessaging pod with `useFirebaseFromApp` unset; in
  6.0 it needs `useFirebaseFromApp` too. Prebuild warns when React Native Firebase is installed and
  `useFirebaseFromApp` is unset.
- Without it, add the FirebaseMessaging pod with `expo-build-properties`. It stays on Firebase 12 next
  to those pods, and, like every Firebase pod, needs `ios.useFrameworks` (`static` or `dynamic`):

  ```json
  ["expo-build-properties", { "ios": { "useFrameworks": "static", "extraPods": [{ "name": "FirebaseMessaging" }] } }]
  ```

With `useFirebaseFromApp`, the Customer.io code finds your app's FirebaseMessaging at runtime, as in 5.x.

## What changed

- **FCM apps get FirebaseMessaging from Firebase's Swift package.** Prebuild adds
  `https://github.com/firebase/firebase-ios-sdk.git` to the app's Xcode project, up to the next major
  version from 13.0.0, and links its FirebaseMessaging product into the app target. A fresh package
  resolve, as on every clean prebuild and EAS build, picks the newest Firebase 13 release. A project that
  already references Firebase's package keeps its own version rule, and the plugin links FirebaseMessaging
  from that reference.
- **The Podfile switch is `fcm-core`.** The plugin writes `$customerio_push_provider = 'fcm-core'`,
  customerio-reactnative's FCM module without the FirebaseMessaging pod. It wrote `'fcm'` in 5.x.
- **The Notification Service Extension still links no Firebase.** Its Customer.io push module doesn't
  call Firebase.
- **Switching away takes the package out.** When a later prebuild turns on `useFirebaseFromApp` or
  switches to `apn`, it removes the FirebaseMessaging link it added, and Firebase's package reference if
  nothing else uses it. A FirebaseMessaging link you added yourself stays.
- **Builds need Xcode 26.2 or later.** Firebase 13's package needs Swift 6.2. On EAS Build, use an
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

   CocoaPods removes the FirebaseMessaging pod and the pods it brought.

4. Check the result:
   - `ios/Podfile` has `$customerio_push_provider = 'fcm-core'`.
   - The `grep` from the check above prints nothing.
   - In Xcode, Package Dependencies shows firebase-ios-sdk, and the app target lists FirebaseMessaging
     under Frameworks, Libraries, and Embedded Content.

5. Build once, so Xcode resolves Firebase's package and adds it to
   `ios/<YourApp>.xcworkspace/xcshareddata/swiftpm/Package.resolved`.

6. Commit `ios/`: `project.pbxproj`, the Podfile, Podfile.lock and `Package.resolved` all changed.

Later Firebase 13 releases don't need a prebuild: in Xcode, File > Packages > Update to Latest Package
Versions, then commit `Package.resolved`.

## Troubleshooting

- **`Redefinition of module 'FBLPromises'`, or `Class FIR... is implemented in both`** at launch: the app
  gets Firebase or its Google libraries from both pods and the package. See the check above.
- **Xcode can't resolve firebase-ios-sdk**: Xcode is older than 26.2.
- **`no such module 'FirebaseMessaging'` with `useFirebaseFromApp`**: your app's Firebase setup has no
  FirebaseMessaging, as in 5.x. Add it as described in the check above.
- **A CI build with `-onlyUsePackageVersionsFromResolvedFile` or `-disableAutomaticPackageResolution`
  fails**: `Package.resolved` doesn't list Firebase yet. Build once without the flag (step 5) and commit it.
- **Going back to 5.x in a committed `ios/`**: run `npx expo prebuild --clean --platform ios` with 5.x, or
  remove firebase-ios-sdk from the project's Package Dependencies first. 5.x doesn't know about the package
  and adds the FirebaseMessaging pod next to it.
