/**
 * Properties set by the user in their app config file (e.g: app.json or app.plugin.js)
 * @public
 */
export type CustomerIOPluginProperties = {
  // (iOS only) Environment name and bundle identifier
  devTeam: string;
  iosDeploymentTarget: string;
};

/**
 * Plugin options for iOS platform configuration
 * @public
 */
export type CustomerIOPluginOptionsIOS = {
  iosPath: string;
  devTeam?: string;
  bundleVersion?: string;
  bundleShortVersion?: string;
  bundleIdentifier?: string;
  iosDeploymentTarget?: string;
  appleTeamId?: string;
  appName?: string;

  /**
   * @deprecated No longer has any effect. The plugin installs no Customer.io pods, so the extensions
   * need no linkage of their own. Set the app's linkage with `expo-build-properties` (`ios.useFrameworks`).
   */
  useFrameworks?: 'static' | 'dynamic';

  /**
   * Push notification build configuration. After removing this from an already generated iOS
   * project, run `npx expo prebuild --clean --platform ios` so Expo removes generated push files.
   */
  pushNotification?: CustomerIOPluginPushNotificationOptions;

  /**
   * Routes Customer.io deep links to the handler registered with `CustomerIO.setDeepLinkHandler`
   * instead of React Native `Linking`. Register the handler when your router is ready, before or
   * after `CustomerIO.initialize`. Cold-start links wait up to ten seconds for it.
   *
   * Only applies to Expo SDK 58+ scene projects and requires React Native 0.88+. Defaults to false.
   */
  acknowledgedDeepLinkRouting?: boolean;

  /**
   * @deprecated No longer has any effect. Use autoTrackPushEvents to control if push metrics should be automatically tracked by SDK.
   */
  handleNotificationClick?: boolean;

  /**
   * @deprecated Property will be removed in the future. Use ios.pushNotification.autoFetchDeviceToken instead
   */
  autoFetchDeviceToken?: boolean;

  /**
   * @deprecated Property will be removed in the future. Use ios.pushNotification.showPushAppInForeground instead
   */
  showPushAppInForeground?: boolean;

  /**
   * @deprecated Property will be removed in the future. Use ios.pushNotification.autoTrackPushEvents instead
   */
  autoTrackPushEvents?: boolean;

  /**
   * @deprecated Property will be removed in the future. Use ios.pushNotification.handleDeeplinkInKilledState instead
   */
  handleDeeplinkInKilledState?: boolean;

  /**
   * @deprecated Property will be removed in the future. Use ios.pushNotification.disableNotificationRegistration instead
   */
  disableNotificationRegistration?: boolean;
};

/**
 * Plugin options for Android platform configuration
 * @public
 */
export type CustomerIOPluginOptionsAndroid = {
  androidPath: string;
  googleServicesFile?: string;
  setHighPriorityPushHandler?: boolean;
  pushNotification?: {
    channel?: {
      id?: string;
      name?: string;
      importance?: number;
    };
    /**
     * Small icon shown in the status bar for push notifications. Without it Android falls back to
     * the app icon rendered as a grey square.
     *
     * Either a path to a local image, relative to your project root (e.g.
     * `./assets/notification-icon.png`), or a reference to a drawable your app already defines
     * (e.g. `@drawable/ic_stat_notification`). A local image is copied into the Android drawables
     * and should be white-on-transparent, as Android renders status bar icons in a single color.
     *
     * Written to the manifest as the `com.google.firebase.messaging.default_notification_icon`
     * meta-data entry.
     */
    icon?: string;
    /**
     * Accent color applied to the notification icon. Either a `#RRGGBB` hex color (written to the
     * Android color resources) or a reference to a color your app already defines (e.g.
     * `@color/notification_accent`).
     *
     * Written to the manifest as the `com.google.firebase.messaging.default_notification_color`
     * meta-data entry.
     */
    color?: string;
  };
  /**
   * Controls whether to disable Android 16 support by downgrading androidx dependencies.
   *
   * When true (default for Expo SDK 53), forces older androidx versions compatible with
   * Android API 35 and AGP 8.8.2, preventing Android 16 incompatibility errors.
   *
   * When false (default for Expo SDK 54+), allows newer androidx versions that support Android 16
   * but require Android API 36 and AGP 8.9.1+.
   *
   * If not specified, the plugin auto-detects based on Expo SDK version:
   * - Expo SDK ≤53: true (disables Android 16)
   * - Expo SDK ≥54: false (enables Android 16)
   */
  disableAndroid16Support?: boolean;
};

/**
 * Location tracking mode for the Customer.io SDK location module.
 * Location is off by default. Only used when location is enabled (plugin option location.enabled: true).
 * @public
 */
export type LocationTrackingMode = 'OFF' | 'MANUAL' | 'ON_APP_START';

/**
 * Geofence location mode for the Customer.io SDK geofence module.
 * Geofence is off by default. Only used when geofence is enabled (plugin option geofence.enabled: true).
 * 'AUTOMATIC' (SDK refreshes geofences on its own, default) or 'MANUAL' (host app drives refreshes via
 * CustomerIO.geofence.refreshFromCurrentLocation()).
 * @public
 */
export type GeofenceLocationMode = 'AUTOMATIC' | 'MANUAL';

/**
 * How modal in-app messages are shown on Android, set through `inApp.android.modalPresentation`.
 * 'ACTIVITY' (default) or 'HOST_WINDOW'.
 * @public
 */
export type ModalPresentationAndroid = 'ACTIVITY' | 'HOST_WINDOW';

/**
 * SDK configuration options for auto initialization
 * @public
 */
export type NativeSDKConfig = {
  cdpApiKey: string; // Required
  region?: 'US' | 'EU'; // Default: 'US'. The workspace region set for your workspace on the Customer.io dashboard
  autoTrackDeviceAttributes?: boolean; // Default: true
  trackApplicationLifecycleEvents?: boolean; // Default: true
  screenViewUse?: 'all' | 'inapp'; // Default: 'all'. 'all': sent to server + in-app messages, 'inapp': in-app messages only
  logLevel?: 'none' | 'error' | 'info' | 'debug'; // Default: 'debug'. Controls SDK logging verbosity
  siteId?: string; // Optional, if only siteId defined, migrationSiteId = siteId
  migrationSiteId?: string; // Optional, if only migrationSiteId defined, siteId should be null
  /**
   * Overrides the CDP API host, to route SDK traffic through your own proxy. Use a host without a
   * scheme, like `proxy.example.com`. Defaults to the host for `region`. Also applies to iOS push
   * metrics unless `ios.pushNotification.apiHost` is set.
   */
  apiHost?: string;
  /**
   * Overrides the CDN host, to route SDK traffic through your own proxy. Use a host without a
   * scheme, like `proxy.example.com`. Defaults to the host for `region`.
   */
  cdnHost?: string;
  /**
   * In-app messaging config. A `siteId` turns in-app on as before. Without one, set
   * `inApp.enabled` to true to turn it on with a `pk_` key, which needs no site ID.
   */
  inApp?: {
    enabled?: boolean;
    /**
     * Android-only in-app config. iOS ignores it.
     */
    android?: {
      /**
       * How modal in-app messages are shown on Android. 'ACTIVITY' (default) or 'HOST_WINDOW'.
       * Use 'HOST_WINDOW' if your main activity uses `launchMode="singleInstance"`, a custom or
       * empty `taskAffinity`, or a document launch mode, where modal messages can behave
       * incorrectly. It shows modal messages in your activity's window instead.
       */
      modalPresentation?: ModalPresentationAndroid;
    };
  };
  /**
   * Location module config. Location is off by default. Applied whenever the location module is
   * registered — when location.enabled is true, or when geofence.enabled is true (geofence implies
   * location). trackingMode: 'MANUAL' (host app controls when location is captured, default),
   * 'ON_APP_START' (SDK captures once per launch when app becomes active), or 'OFF'.
   */
  location?: {
    trackingMode?: LocationTrackingMode;
  };
  /**
   * Geofence module config. Geofence is off by default; only applied when plugin option geofence.enabled is true.
   * Geofence implies location, so the location module is registered automatically when geofence is enabled.
   * locationMode: 'AUTOMATIC' (default) or 'MANUAL'.
   */
  geofence?: {
    locationMode?: GeofenceLocationMode;
  };
  /**
   * iOS-only SDK config.
   * allowBackgroundDelivery: enables background delivery of geofence transitions. Defaults to true when
   * geofence is enabled, false otherwise. Set explicitly to override.
   */
  ios?: {
    allowBackgroundDelivery?: boolean;
  };
  /**
   * Live Notifications config. Its presence enables the feature; there is no
   * separate `enabled` flag to set when you use auto initialization. Setting
   * `liveNotifications.enabled` to `false` still overrides it.
   */
  liveNotifications?: LiveNotificationsSDKConfig;
};

/**
 * Location is off by default. When true, enables the Customer.io SDK location native module (iOS Podfile switch,
 * Android gradle.properties flag). Permissions and privacy keys (Info.plist, AndroidManifest)
 * remain the host app's responsibility.
 * @public
 */
export type CustomerIOPluginLocationOptions = {
  enabled?: boolean;
};

/**
 * Geofence is off by default. When true, enables the Customer.io SDK geofence native module (iOS Podfile switch,
 * Android gradle.properties flag) and injects the iOS AppDelegate background-delivery bootstrap. Geofence implies location,
 * so enabling it also enables the location module. Permissions and privacy keys (Info.plist, AndroidManifest)
 * remain the host app's responsibility.
 * @public
 */
export type CustomerIOPluginGeofenceOptions = {
  enabled?: boolean;
};

/**
 * Firebase Installation ID (FID) mode is off by default. When enabled, the SDK registers the app's Firebase
 * Installation ID instead of the FCM token. The plugin sets the Firebase opt-in flag: the
 * `FirebaseMessagingInstallationIdEnabled` Info.plist key on iOS (FCM provider only) and the
 * `firebase_messaging_installation_id_enabled` manifest meta-data on Android.
 *
 * Requires FirebaseMessaging 12.16.0+ on iOS (12.19.0+ recommended) and firebase-messaging 25.1.0+ on Android
 * (25.1.2+ recommended). Below the minimum, the SDK keeps registering the FCM token. Setting `enabled: false` removes
 * the flag on the next prebuild.
 * @public
 */
export type CustomerIOPluginFirebaseInstallationIdOptions = {
  enabled?: boolean;
};

/**
 * Combined plugin options for both iOS and Android platforms
 * @public
 */
export type CustomerIOPluginOptions = {
  config?: NativeSDKConfig; // If defined, enables auto initialization of native SDK
  android: CustomerIOPluginOptionsAndroid;
  ios: CustomerIOPluginOptionsIOS;
  /**
   * Location is off by default. When location.enabled is true, the plugin adds SDK build-time setup (Podfile switch,
   * gradle.properties). Host apps must add their own location permissions and privacy usage strings.
   */
  location?: CustomerIOPluginLocationOptions;
  /**
   * Geofence is off by default. When geofence.enabled is true, the plugin adds SDK build-time setup (Podfile switch,
   * gradle.properties) and the iOS AppDelegate background-delivery bootstrap. Geofence implies location. Host apps must add
   * their own location permissions and privacy usage strings.
   */
  geofence?: CustomerIOPluginGeofenceOptions;
  /**
   * Live Notifications build-time setup: the branding compiled into the iOS widget, the SwiftUI for
   * a custom template, and the `enabled` switch.
   *
   * Only `enabled` is specific to initializing the SDK from JavaScript — with auto initialization
   * `config.liveNotifications` turns the feature on by itself. The rest applies on both paths,
   * because it describes artifacts the plugin builds rather than anything the SDK registers.
   */
  liveNotifications?: CustomerIOPluginLiveNotificationsOptions;
  /**
   * Firebase Installation ID mode is off by default. When firebaseInstallationId.enabled is true, the SDK registers
   * the Firebase Installation ID instead of the FCM token.
   */
  firebaseInstallationId?: CustomerIOPluginFirebaseInstallationIdOptions;
};

/**
 * Live Notifications build-time setup, off by default. When enabled the plugin sets
 * `NSSupportsLiveActivities` in the host Info.plist, turns on the Live Activities module with a
 * Podfile switch, and injects a WidgetKit app-extension target that renders the SDK's built-in Live
 * Activity templates. Requires iOS 16.2+. Android needs no build-time setup.
 *
 * A custom (app-defined) template is rendered by that same generated target: name it with
 * {@link LiveNotificationsSDKConfig.customType} and hand the plugin your SwiftUI file with
 * {@link CustomerIOPluginLiveNotificationsOptions.customWidget}. You don't need a widget target of
 * your own.
 *
 * Everything here except `enabled` is consumed at build time on both initialization paths — that is
 * why {@link CustomerIOPluginLiveNotificationsOptions.branding} and `customWidget` live here rather
 * than under `config.liveNotifications`, which exists only when the SDK initializes automatically.
 * @public
 */
export type CustomerIOPluginLiveNotificationsOptions = {
  /**
   * Turn on Live Notifications build-time setup (iOS widget extension, the
   * `NSSupportsLiveActivities` Info.plist key, and the Podfile switch).
   *
   * Only needed when you initialize the SDK from JavaScript. With auto
   * initialization, `config.liveNotifications` implies this and you can omit it.
   *
   * Setting it to `false` explicitly turns the build-time setup off on either
   * path, so an app can keep `config.liveNotifications` and still opt out. If
   * the native iOS project was already generated with Live Notifications, run
   * `npx expo prebuild --clean --platform ios` to remove its widget target.
   */
  enabled?: boolean;
  /**
   * The SwiftUI that renders your custom activity type on iOS.
   *
   * Lives here rather than under `config.liveNotifications` because it is purely build-time —
   * a source file to compile into the generated widget extension and a struct to instantiate in
   * its `WidgetBundle`. It has no runtime meaning, and keeping it here is what makes it usable
   * whether you initialize the SDK automatically or from JavaScript.
   *
   * The activity's identifier is separate and belongs to SDK config: set
   * `config.liveNotifications.customType` for automatic initialization, or pass it to
   * `CustomerIO.initialize` when you initialize from JavaScript.
   */
  customWidget?: LiveNotificationCustomWidget;
  /**
   * The Kotlin that renders your custom activity type on Android.
   *
   * The Android counterpart to `customWidget`, and build-time for the same reason: a source file to
   * copy into the app and a class to instantiate where the renderer is registered.
   *
   * Pair it with `customWidget` — configuring only one leaves that activity type unrendered on the
   * other platform.
   */
  customRenderer?: LiveNotificationCustomRenderer;
  /**
   * Branding shared by every built-in template. Your `customWidget` styles itself.
   *
   * Lives here rather than under `config.liveNotifications` because neither platform reads it at
   * runtime from the plugin: on iOS it is SwiftUI compiled into the generated widget extension, and
   * on Android it is generated into your initializer. Keeping it here is what lets it reach the iOS
   * widget whether you initialize the SDK automatically or from JavaScript — SDK config only exists
   * on the automatic path, and there is no way to brand a compiled widget later.
   *
   * With automatic initialization this is the only place to set it. If you initialize from
   * JavaScript, set it here *and* pass branding to `CustomerIO.initialize`: this value is what the
   * plugin compiles into the iOS widget, and the value you pass at runtime is what Android applies —
   * the plugin generates no initializer on that path, so it cannot forward it for you.
   */
  branding?: LiveNotificationBranding;
};

/**
 * Reverse-DNS identifiers for the built-in Live Notification activity types.
 *
 * These are the same strings both native SDKs and the backend use, so a type
 * listed here matches what Customer.io sends as `notificationType`.
 * @public
 */
export const LIVE_NOTIFICATION_TYPES = {
  segments: 'io.customer.livenotifications.segments',
  countdownTimer: 'io.customer.livenotifications.countdowntimer',
} as const;

/**
 * Branding applied to every built-in Live Notification template. Set it with
 * {@link CustomerIOPluginLiveNotificationsOptions.branding}.
 *
 * The `logo` and colors are baked into the generated iOS widget at prebuild and passed to the
 * Android SDK at initialization, so one block covers both platforms. Android renders
 * `accentColorHex`; iOS renders all three colors.
 * @public
 */
export type LiveNotificationBranding = {
  /** Brand name. Reserved for future templates; not rendered today. */
  companyName?: string;
  /**
   * Logo image: either a path relative to your project root
   * (e.g. `./assets/brand-logo.png`) or an `http(s)` URL.
   *
   * A local path is copied into the Android drawables and the iOS widget's
   * asset catalog. A URL is downloaded at render time on Android and is **not
   * supported on iOS**, where the widget is compiled ahead of time.
   */
  logo?: string;
  /** Lock-screen background color as `#RRGGBB`. iOS only. */
  backgroundColorHex?: string;
  /** Primary text color as `#RRGGBB`. iOS only. */
  textColorHex?: string;
  /** Accent color as `#RRGGBB`. Android notification tint; iOS progress fill. */
  accentColorHex?: string;
};

/**
 * The SwiftUI that renders your custom Live Activity, compiled into the widget extension the
 * plugin generates. Required alongside {@link LiveNotificationsSDKConfig.customType} — without it
 * the widget has nothing to draw for that type.
 *
 * Write a plain WidgetKit widget over the SDK's `CIOCustomAttributes` (shipped by the native iOS
 * SDK, so there is no extra dependency to add and no attributes type for you to define):
 *
 * ```swift
 * import CioLiveActivities_Attributes
 * import SwiftUI
 * import WidgetKit
 *
 * struct RideshareLiveActivity: Widget {
 *     var body: some WidgetConfiguration {
 *         ActivityConfiguration(for: CIOCustomAttributes.self) { context in
 *             Text(context.state.data["status"] ?? "")
 *                 .cioWidgetUrl(context.state.cioMetadata)
 *         } dynamicIsland: { context in
 *             DynamicIsland { }
 *                 .cioWidgetUrl(context.state.cioMetadata)
 *         }
 *     }
 * }
 * ```
 *
 * **`.cioWidgetUrl(context.state.cioMetadata)` is required on both the lock-screen view and the
 * Dynamic Island.** It is the one thing the plugin cannot add for you — it never parses or rewrites
 * your SwiftUI. That modifier carries the tap URL the SDK reports `opened` from and resolves your
 * deep link with, so a custom template without it renders correctly and silently loses attribution
 * and routing on every tap. The SDK's built-in templates apply it in exactly these two places.
 *
 * Both a path and a name are needed because the plugin never parses Swift: it copies the file into
 * the widget target and instantiates `structName` in the generated `WidgetBundle`.
 * @public
 */
export type LiveNotificationCustomWidget = {
  /**
   * Path to your SwiftUI file, relative to the project root (e.g.
   * `'./ios-widgets/RideshareLiveActivity.swift'`), or absolute.
   *
   * Pass an array when the widget spans several files; all of them are compiled into the widget
   * extension. They are copied into one directory, so their file names must be unique and must not
   * collide with the files the plugin generates there.
   */
  sourceFile: string | string[];
  /**
   * Name of the `Widget` struct to instantiate in the generated `WidgetBundle`, e.g.
   * `'RideshareLiveActivity'`.
   */
  structName: string;
};

/**
 * The Android half of a custom activity type, and the counterpart to
 * {@link LiveNotificationCustomWidget}.
 *
 * Custom types have no built-in template on either platform: iOS renders yours from SwiftUI
 * compiled into the generated widget, and Android renders yours from a
 * `CustomerIOLiveNotificationsCallback` that builds a `Notification`. Kotlin cannot cross the
 * JavaScript bridge any more than SwiftUI can, so the plugin takes your file and wires it up.
 *
 * Without this, a configured `customType` still starts and reports on Android — the backend can
 * push updates to it — but nothing is ever drawn.
 * @public
 */
export type LiveNotificationCustomRenderer = {
  /**
   * Path to your Kotlin file, relative to the project root (e.g.
   * `'./android-renderers/RideshareLiveNotification.kt'`), or absolute.
   *
   * Pass an array when the renderer spans several files. Each is copied into the source tree under
   * its own `package` declaration, so every file must declare one.
   */
  sourceFile: string | string[];
  /**
   * Name of the `CustomerIOLiveNotificationsCallback` class the plugin instantiates, e.g.
   * `'RideshareLiveNotificationCallback'`. It must have a no-argument constructor and live in the
   * `package` declared by one of the files above.
   */
  className: string;
};

/**
 * Live Notifications (Android) / Live Activities (iOS) configuration applied at
 * SDK initialization. Its presence enables the feature — you don't also need
 * `liveNotifications.enabled`.
 * @public
 */
export type LiveNotificationsSDKConfig = {
  /**
   * Built-in activity types to enable, as reverse-DNS identifiers (see
   * {@link LIVE_NOTIFICATION_TYPES}). Each one is registered for push-to-start
   * and rendered by the generated iOS widget.
   *
   * Omitting this enables **every** built-in type, which is what an app that
   * chooses its types at runtime needs. To register only your own custom type,
   * set this to an empty array alongside `customType`.
   *
   * Unrecognized identifiers are ignored with a warning, so a template added in
   * a newer SDK can't break a build on an older plugin.
   */
  types?: string[];
  /**
   * Your own reverse-DNS identifier for a custom activity type, e.g. `'com.myapp.rideshare'`.
   * Setting it enables the custom template on both platforms: iOS registers the SDK's
   * `CIOCustomAttributes` under this name — which is what gives a custom activity push-to-start
   * and metrics — and Android allowlists it so its push handler stops dropping it.
   *
   * Singular by design: iOS resolves an activity's type from its Swift attributes type, and every
   * custom activity shares one. A second identifier could not be told apart, so one identifier is
   * the limit rather than a silent mis-attribution.
   *
   * This identifier only enables the type; neither platform can draw it. Pair it with the top-level
   * `liveNotifications.customWidget` (SwiftUI, iOS) and `liveNotifications.customRenderer` (Kotlin,
   * Android) — those render the activity.
   */
  customType?: string;
};

/**
 * Rich push configuration used to initialize Notification Service Extension (NSE) on the native side
 * @public
 */
export type RichPushConfig = {
  cdpApiKey: string;
  region?: string;
};

/**
 * Push carousels (iOS): push notifications with several cards, each with its own image and link.
 * Android needs no option; the SDK draws carousels there on its own.
 * @public
 */
export type CustomerIOPluginPushCarouselOptions = {
  /**
   * Adds the `CIOPushCarouselExtension` Notification Content Extension target that draws carousels.
   * Requires `ios.pushNotification.appGroupId`: the extension passes the tapped card to the app
   * through that App Group. Devices show the message's ordinary push while this is off.
   */
  enabled?: boolean;
};

/**
 * Push notification configuration options
 * @public
 */
export type CustomerIOPluginPushNotificationOptions = {
  provider?: 'apn' | 'fcm';
  googleServicesFile?: string;
  useRichPush?: boolean;
  /**
   * iOS, `fcm` provider only. Set to `true` when your app's FirebaseMessaging comes from Swift
   * packages, as with React Native Firebase in its default Swift Package Manager mode: two copies of
   * Firebase fail the iOS build. customerio-reactnative then links only Customer.io's FCM module
   * (`fcm-core`) and the Customer.io code finds your app's Firebase at runtime, so the app has to
   * supply FirebaseMessaging itself, not only FirebaseCore or Analytics.
   *
   * Leave it unset and customerio-reactnative adds the FirebaseMessaging pod (`fcm`), as 4.x did.
   * Firebase pods the app has itself share it.
   */
  useFirebaseFromApp?: boolean;
  autoFetchDeviceToken?: boolean;
  autoTrackPushEvents?: boolean;
  showPushAppInForeground?: boolean;
  disableNotificationRegistration?: boolean;
  /**
   * Adds the legacy AppDelegate killed-state deep-link workaround on Expo SDK 53–57.
   * Expo SDK 58+ delivers cold-start URLs through SceneDelegate instead.
   */
  handleDeeplinkInKilledState?: boolean;

  /**
   * Rich push config should match the values used to initialize SDK in the app.
   * Optional if `config` is provided at the top level.
   */
  env?: RichPushConfig;

  /**
   * iOS App Group identifier shared between the host app and the Notification Service Extension
   * (and the push carousel extension, when `carousel` is enabled).
   * When set, `.appGroupId(...)` is injected into the MessagingPushConfigBuilder, the identifier
   * is added to the host app entitlements, and an NSE entitlements file is written.
   * When omitted, the native SDK handles group discovery on its own and no entitlements are added.
   */
  appGroupId?: string;

  carousel?: CustomerIOPluginPushCarouselOptions;

  /**
   * Host the Notification Service Extension sends delivery metrics to, for routing them through your
   * own proxy. Use the same value as `apiHost` in the app's SDK config. With native auto-initialization,
   * defaults to `config.apiHost`, so you only need this when initializing from JavaScript. When set,
   * `.apiHost(...)` is injected into the MessagingPushConfigBuilder; when omitted, metrics go to the
   * host for `region`.
   */
  apiHost?: string;
};
