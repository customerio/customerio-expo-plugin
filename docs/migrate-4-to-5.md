# Migrating from customerio-expo-plugin 4.x to 5.0

Version 5.0 works with customerio-reactnative 8.0, which gets the native Customer.io iOS SDK
(customerio-ios) from its Swift package instead of from CocoaPods pods. Your app keeps building with
CocoaPods, on EAS Build too. Android and the JavaScript API don't change, and neither do the plugin
options, apart from `ios.useFrameworks` (below).

## What changed

- **Needs customerio-reactnative 8.** CocoaPods' central repository (trunk) stops accepting
  new versions on December 2, 2026, so new customerio-ios versions can't be published there.
  customerio-reactnative 7.4.0 with plugin 4.6.0 ships customerio-ios 5.3.1.
  An iOS prebuild stops with a message if an older customerio-reactnative is installed. Each plugin
  release names the customerio-reactnative versions it works with as its peer dependency. Plugin 5.0.0 works
  with 8.0.0 only, 5.0.1 and 5.0.2 with 8.0.x, and 5.0.3 to 5.1.0 with every customerio-reactnative 8
  release (`^8.0.0`). From the release after 5.1.0, the plugin needs customerio-reactnative 8.3.1 or a
  later 8 release (`^8.3.1`), the first whose iOS and Android SDKs both send queued events after the
  user leaves the app.
- **No Customer.io pod is installed.** The plugin no longer writes pod lines. React Native's
  autolinking adds the customerio-reactnative pod, and that pod adds customerio-ios as a Swift package.
- **Optional iOS modules and the push provider are Podfile switches.** The plugin writes this block at
  the top of `ios/Podfile`, from your `location`, `geofence`, Live Notifications and push settings:

  ```ruby
  # --- CustomerIO Module Switches START ---
  # Read by the customerio-reactnative podspec to choose the Customer.io iOS modules it links.
  $customerio_push_provider = 'apn'
  $customerio_location_enabled = true
  $customerio_geofence_enabled = true
  $customerio_live_activities_enabled = true
  # --- CustomerIO Module Switches END ---
  ```

  As with 4.x, the app links only the push module of the provider it uses: `apn`; `fcm`, where
  customerio-reactnative also adds FirebaseMessaging, as 4.x's `fcm` subspec did; or `fcm-core` with
  `useFirebaseFromApp`, where your app brings Firebase. Without `ios.pushNotification` the provider is
  `nil` and no push module is linked.

- **The extensions link customerio-ios as a Swift package.** The Notification Service Extension
  (rich push) and the Live Activity widget get `https://github.com/customerio/customerio-ios.git` in
  the app's Xcode project, up to the next major version from the one customerio-reactnative builds
  against (its `cioNativeiOSSdkVersion`). The app's pod asks for that exact version, so the pod and the
  extensions resolve to one copy of customerio-ios, at the pod's version.
- **FCM apps get Firebase as before.** Unless you set `ios.pushNotification.useFirebaseFromApp`,
  customerio-reactnative adds the FirebaseMessaging pod (Firebase 12), as 4.x's `fcm` subspec did. Firebase
  pods your app has itself, including React Native Firebase on CocoaPods (its `ios.disableSPM` option,
  below), share it, so leave `useFirebaseFromApp` unset for them. As in 4.x, Firebase's pods need `ios.useFrameworks`
  (`static` or `dynamic`) in `expo-build-properties`: without it `pod install` stops with `The following
  Swift pods cannot yet be integrated as static libraries`.
- **Set `useFirebaseFromApp` when your app's FirebaseMessaging comes from Swift packages**, as with React
  Native Firebase in its Swift Package Manager mode, the default from 26.1. Otherwise the app links two
  copies of Firebase and fails to build; prebuild warns when React Native Firebase is installed. React Native
  Firebase in that mode also needs `ios.useFrameworks: "dynamic"` in `expo-build-properties`: with
  `static`, `pod install` stops. With `useFirebaseFromApp`, customerio-reactnative adds no Firebase and the
  Customer.io code finds your app's Firebase at runtime, so your app has to supply FirebaseMessaging
  itself, not only FirebaseCore or Analytics (with React Native Firebase, `@react-native-firebase/messaging`).
  Without it the iOS build stops with `no such module 'FirebaseMessaging'`.

  ```json
  ["customerio-expo-plugin", { "ios": { "pushNotification": { "provider": "fcm", "useFirebaseFromApp": true } } }]
  ```

  React Native Firebase in its Swift Package Manager mode needs 26.3.3 or later; 27.x, which brings
  Firebase 13, only has that mode. From 26.1 to 26.3.2, that mode copies Firebase's frameworks into the app
  only from the second `pod install`, so a fresh build, which is what EAS does, fails at launch with
  `Library not loaded: @rpath/Firebase.framework/Firebase`, with or without Customer.io. Update React
  Native Firebase. On 26.2 to 26.3.2 you can instead switch it to CocoaPods with its own config plugin
  option, which writes `$RNFirebaseDisableSPM = true` into the Podfile on every prebuild (a line added to
  the Podfile by hand is gone after a clean prebuild, as on EAS):

  ```json
  ["@react-native-firebase/app", { "ios": { "disableSPM": true } }]
  ```

  26.1 has no such option, so update it.

- **`ios.useFrameworks` in the plugin options no longer does anything.** It only set the linkage of
  the extension targets' pods, and there are none now. Remove it; prebuild warns while it's set. Keep
  setting your app's linkage with `expo-build-properties` (`ios.useFrameworks`), as before.
- **Needs Expo SDK 53 or later.** React Native registers customerio-reactnative's iOS modules from
  0.79, the version in Expo SDK 53. On older SDKs an iOS app can build with those modules missing, so
  the Customer.io SDK does nothing. The plugin now stops with a message on older SDKs, for both
  platforms, when Expo reads the app config (prebuild does). If your app is on Expo SDK 52 or older,
  upgrade Expo before the steps below.

## Upgrade an app that doesn't commit `ios/`

This is the default Expo setup: EAS Build runs prebuild for you.

```bash
npm install customerio-expo-plugin@5 customerio-reactnative@8
```

Build as usual. To build locally, regenerate the iOS project first:

```bash
npx expo prebuild --clean --platform ios
```

## Upgrade an app that commits `ios/`

EAS Build skips prebuild when `ios/` is in your repository, so the plugin can't update the project
during the build. Run it on your machine and commit the result.

1. Update the packages:

   ```bash
   npm install customerio-expo-plugin@5 customerio-reactnative@8
   ```

2. Update the iOS project in place, keeping your own changes to it. On Expo SDK 57 and later:

   ```bash
   npx expo prebuild --no-clean --platform ios
   ```

   On Expo SDK 56 and earlier, which have no `--no-clean` option:

   ```bash
   npx expo prebuild --platform ios
   ```

   From SDK 57, a plain `npx expo prebuild` deletes and recreates `ios/`, which also works if `ios/`
   has no changes of your own.

   If your project's Podfile had your own pods inside a Customer.io block (between
   `# --- CustomerIO ... START ---` and `END` lines), prebuild removes the Customer.io lines and keeps
   your pods, with the target they were in. That block keeps its `use_frameworks!` line, and the plugin
   no longer updates it: keep it matching the app's `ios.useFrameworks` in `expo-build-properties`.

3. Install pods:

   ```bash
   cd ios && pod install
   ```

   CocoaPods removes the old Customer.io pods and the pod setup it had added to the extension targets.

4. Check the result:
   - `ios/Podfile` has the module switches block and no `pod 'customerio-reactnative...'` or
     `pod 'CustomerIO...'` lines.
   - `ios/Podfile.lock` lists no `CustomerIO`, `CioFirebaseWrapper` or `customerio-reactnative-richpush`
     pods.
   - In Xcode, Package Dependencies shows customerio-ios, and the NotificationService and
     CIOLiveActivityWidget targets list its products under Frameworks and Libraries.

5. Build once, so Xcode resolves the Swift packages and writes
   `ios/<YourApp>.xcworkspace/xcshareddata/swiftpm/Package.resolved`.

6. Commit `ios/`: the Podfile, Podfile.lock, `project.pbxproj` and `Package.resolved` all changed.

### Every later customerio-reactnative update

From plugin 5.0.3, a customerio-reactnative 8 release installs on its own, minor versions included:

```bash
npm install customerio-reactnative@8
```

A new customerio-reactnative major version needs the plugin release that names it in its peer
dependency. Update the two together: install the new customerio-expo-plugin with a
customerio-reactnative version from that range. Installing customerio-reactnative outside the
plugin's range on its own leaves the app with an unmet peer dependency: npm warns `ERESOLVE
overriding peer dependency`, and every later `npm install` and `npm ci`, including EAS Build's, stops
with `ERESOLVE`.

When the new customerio-reactnative moves to another customerio-ios version of the same major, running
`pod install` is enough: the extensions accept any version up to the next major, and resolve to the
one the app's pod asks for. Build once, then commit the updated Podfile.lock and `Package.resolved`. A CI
build with `-onlyUsePackageVersionsFromResolvedFile` or `-disableAutomaticPackageResolution` fails while
`Package.resolved` still has the old version.

When it moves to a new customerio-ios major, repeat steps 2 to 6 so the extensions accept it. Until
you do, Xcode can't resolve the Swift packages, because the pod and the extensions ask for versions
that don't overlap.

## Troubleshooting

- **`needs customerio-reactnative 8.3.1 or later`**: update customerio-reactnative, or go back to the
  plugin version you had.
- **`needs Expo SDK 53 or later`**: upgrade Expo to SDK 53 or later, then run prebuild again.
- **`supports Expo's CocoaPods iOS build`**: the app config turns on Expo's Swift Package Manager preview
  (`experiments.swiftPackageManager`). The plugin passes your push provider and modules to
  customerio-reactnative through the Podfile, which only the CocoaPods build reads. Turn the preview off
  and run prebuild again, in place if you commit `ios/` (step 2 above). Only a project an earlier prebuild
  already converted to Swift Package Manager needs `npx expo prebuild --clean --platform ios`, which
  Expo asks for itself.
- **`Found # --- CustomerIO ... START --- without ... END`**: a Customer.io block in `ios/Podfile` was
  edited by hand. Delete what's left of it and run prebuild again.
- **`Signing for "Customer.io_CioMessagingPush" requires a development team`** (or another
  `Customer.io_` name) when archiving: your build passes one signing identity to every target, as
  fastlane's `gym` with `codesigning_identity` does, or `xcodebuild CODE_SIGN_IDENTITY=...`. The
  `Customer.io_` targets are the resource bundles of the customerio-ios Swift package, which hold its
  privacy manifests. Xcode signs Swift package targets automatically, so with that identity and no
  team they fail. In 4.x they came from pods, whose resource bundles CocoaPods leaves unsigned. Any
  one of these fixes it:
  - If your build sets provisioning profiles for the app and its extensions, as fastlane `match` or
    `sigh` do, pass the identity's full name, such as `Apple Distribution: Your Company (TEAMID)`, and
    add `CODE_SIGN_STYLE=Manual` to that command (with gym, `xcargs: "CODE_SIGN_STYLE=Manual"`). With
    a generic name such as `Apple Development`, the archive still fails.
  - Drop the build-wide identity and pass only your team, `DEVELOPMENT_TEAM=TEAMID` (with gym,
    `xcargs: "DEVELOPMENT_TEAM=TEAMID"`), so each target signs with its own settings.
  - Set signing per target in the Xcode project instead of for the whole build.

  EAS Build's default signing and Xcode's automatic signing set it per target, so they don't hit this.
