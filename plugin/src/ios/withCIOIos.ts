import type { ExpoConfig } from '@expo/config-types';
import { withEntitlementsPlist } from '@expo/config-plugins';
import type {
  CustomerIOPluginFirebaseInstallationIdOptions,
  CustomerIOPluginOptionsIOS,
  CustomerIOPluginPushNotificationOptions,
  CustomerIOPluginLiveNotificationsOptions,
  CustomerIOPluginLocationOptions,
  CustomerIOPluginGeofenceOptions,
  NativeSDKConfig,
} from '../types/cio-types';
import type { CioPushProvider } from '../helpers/utils/injectCIOPodfileCode';
import { isLiveNotificationsEnabled } from '../helpers/utils/liveNotificationsEnabled';
import { mergeConfigWithEnvValues, resolveNseApiHost } from '../utils/config';
import { logger } from '../utils/logger';
import {
  validateIosOptions,
  validatePushNotificationOptions,
} from '../utils/validation';
import {
  isExpoVersion53OrHigher,
  isExpoVersion58OrHigher,
  isFcmPushProvider,
} from './utils';
import { withAppDelegateModifications } from './withAppDelegateModifications';
import { withCIOIosSwift } from './withCIOIosSwift';
import { withLiveActivityUrlRoutingWarning } from './withLiveActivityUrlRoutingWarning';
import {
  withCioLiveActivityDisableGuard,
  withCioLiveActivityWidgetXcodeProject,
} from './withCioLiveActivityWidgetXcodeProject';
import { withFirebaseInstallationIdInfoPlist } from './withFirebaseInstallationIdInfoPlist';
import { withGeofenceAppDelegate } from './withGeofenceAppDelegate';
import { withGoogleServicesJsonFile } from './withGoogleServicesJsonFile';
import { withLiveActivityInfoPlist } from './withLiveActivityInfoPlist';
import {
  withCioPushCarousel,
  withCioPushCarouselDisableGuard,
} from './withCioPushCarouselXcodeProject';
import { withCioNotificationsXcodeProject } from './withNotificationsXcodeProject';
import { withRNSDKVersionCheck } from './withRNSDKVersionCheck';
import { withCocoaPodsBuildCheck } from './withCocoaPodsBuildCheck';
import {
  withCioPodfile,
  withUseFrameworksDeprecationWarning,
} from './withCioPodfile';
import {
  withCioPushDisableGuard,
  withReactNativeFirebaseWarning,
} from './withXcodeProject';

export function withCIOIos(
  config: ExpoConfig,
  sdkConfig?: NativeSDKConfig,
  props?: CustomerIOPluginOptionsIOS,
  location?: CustomerIOPluginLocationOptions,
  geofence?: CustomerIOPluginGeofenceOptions,
  liveNotifications?: CustomerIOPluginLiveNotificationsOptions,
  firebaseInstallationId?: CustomerIOPluginFirebaseInstallationIdOptions
) {
  const isSwiftProject = isExpoVersion53OrHigher(config);
  const usesSceneLifecycle = isExpoVersion58OrHigher(config);
  const platformConfig = mergeDeprecatedPropertiesAndLogWarnings(props);
  const locationEnabled = location?.enabled === true;
  const geofenceEnabled = geofence?.enabled === true;
  const liveNotificationsEnabled = isLiveNotificationsEnabled(
    liveNotifications,
    sdkConfig
  );
  const pushCarouselEnabled =
    platformConfig?.pushNotification?.carousel?.enabled === true;

  config = withCocoaPodsBuildCheck(config);
  config = withRNSDKVersionCheck(config, {
    pushCarousel: pushCarouselEnabled,
  });

  // The push provider, location, geofence and Live Notifications reach iOS as Podfile switches that
  // tell the customerio-reactnative podspec which Customer.io modules to link. Written on every
  // prebuild, with whatever is off set to false, so the Podfile states the app's choices explicitly.
  const pushProvider = podfilePushProvider(platformConfig);
  config = withCioPodfile(config, {
    locationEnabled,
    geofenceEnabled,
    liveActivitiesEnabled: liveNotificationsEnabled,
    pushProvider,
  });
  if (pushProvider === 'fcm') {
    config = withReactNativeFirebaseWarning(config);
  }

  if (platformConfig) {
    validateIosOptions(platformConfig);
  }
  if (platformConfig?.useFrameworks !== undefined) {
    config = withUseFrameworksDeprecationWarning(config);
  }
  if (
    platformConfig?.acknowledgedDeepLinkRouting === true &&
    !usesSceneLifecycle
  ) {
    logger.warn(
      'ios.acknowledgedDeepLinkRouting only applies to Expo SDK 58+ scene projects, so it has no effect here.'
    );
  }

  // An incremental prebuild cannot safely remove the generated Swift handler and all of its Xcode
  // references. Require Expo's clean regeneration path whenever a previously configured project
  // removes push, including when push was the last Customer.io feature.
  if (!platformConfig?.pushNotification) {
    config = withCioPushDisableGuard(config);
  }

  if (platformConfig?.pushNotification) {
    validatePushNotificationOptions(platformConfig.pushNotification);
    const useFirebaseFromApp =
      platformConfig.pushNotification.useFirebaseFromApp === true;
    if (useFirebaseFromApp && !isFcmPushProvider(platformConfig)) {
      logger.warn(
        'ios.pushNotification.useFirebaseFromApp only applies to the fcm provider, so it has no effect here.'
      );
    }
    if (isSwiftProject) {
      config = withCIOIosSwift(
        config,
        sdkConfig,
        platformConfig,
        location,
        geofence,
        liveNotificationsEnabled,
        usesSceneLifecycle
      );
    } else {
      // Auto initialization is only supported in Swift projects (Expo SDK 53+)
      // Legacy Objective-C projects only support push notifications
      config = withAppDelegateModifications(config, platformConfig);
    }

    platformConfig.pushNotification.env =
      platformConfig.pushNotification.env ||
      mergeConfigWithEnvValues(platformConfig, sdkConfig);
    platformConfig.pushNotification.apiHost = resolveNseApiHost(platformConfig, sdkConfig);
    config = withCioNotificationsXcodeProject(config, platformConfig);
    config = withGoogleServicesJsonFile(config, platformConfig);

    // Merge App Group entitlements on host only when appGroupId is explicitly set
    const appGroupId = platformConfig.pushNotification?.appGroupId;
    if (appGroupId) {
      config = withEntitlementsPlist(config, (entitlementsConfig) => {
        const entitlements = entitlementsConfig.modResults as Record<
          string,
          unknown
        >;
        const existing =
          (entitlements['com.apple.security.application-groups'] as
            | string[]
            | undefined) ?? [];
        if (!existing.includes(appGroupId)) {
          entitlements['com.apple.security.application-groups'] = [
            ...existing,
            appGroupId,
          ];
        }
        return entitlementsConfig;
      });
    }
  } else if (sdkConfig && isSwiftProject) {
    config = withCIOIosSwift(
      config,
      sdkConfig,
      platformConfig,
      location,
      geofence,
      liveNotificationsEnabled,
      usesSceneLifecycle
    );
  } else if (liveNotificationsEnabled && isSwiftProject) {
    // No push, no config. The Podfile switches above already link the optional modules and set their
    // flags (CIO_LOCATION_ENABLED / CIO_GEOFENCE_ENABLED, live activities).
    //
    // Live Notifications additionally needs the AppDelegate to route a tapped activity's URL through
    // the SDK. Without it the activity still renders, but the `opened` metric is never reported and
    // the deep link the activity carries is never forwarded. `withCIOIosSwift` is built for exactly
    // this shape — no push and no SDK config — and calls the Live Activities module directly, since
    // `CioSdkAppDelegateHandler` imports the push module this configuration does not use.
    config = withCIOIosSwift(
      config,
      sdkConfig,
      platformConfig,
      location,
      geofence,
      liveNotificationsEnabled,
      usesSceneLifecycle
    );
  }

  // Live Activities: set the host Info.plist flag and inject the widget extension target,
  // independent of push. Requires iOS 16.2+.
  // Not gated on `platformConfig`: an app can enable Live Notifications without declaring an `ios`
  // block (app.json is untyped, so `ios` being required in the TypeScript options doesn't enforce it),
  // and the widget reads only optional values from it. Requiring it here still turned the Live
  // Activities module on while skipping the plist key and the widget target, leaving nothing able to
  // start or render an activity and no warning to say why. Location and geofence already work without one.
  if (liveNotificationsEnabled) {
    config = withLiveActivityInfoPlist(config);
    config = withCioLiveActivityWidgetXcodeProject(config, {
      props: platformConfig,
      liveNotifications: sdkConfig?.liveNotifications,
      // `customWidget` lives in the build-time options rather than SDK config, so it reaches the
      // widget whether the app initializes automatically or from JavaScript.
      buildOptions: liveNotifications,
    });
  } else {
    config = withCioLiveActivityDisableGuard(config);
  }

  // Runs whether or not push is configured, so removing push on a project that had carousels also
  // stops at the clean-prebuild guard.
  if (pushCarouselEnabled) {
    config = withCioPushCarousel(config, platformConfig);
  } else {
    config = withCioPushCarouselDisableGuard(config);
  }

  // Geofence requires the iOS AppDelegate background-delivery bootstrap so cold-wake
  // transitions are delivered even when the JS runtime isn't running. Inject it whenever
  // geofence is enabled, independent of push/auto-init. Geofence is gated to Swift
  // projects (Expo SDK 53+) at the plugin entry point.
  if (geofenceEnabled && isSwiftProject) {
    config = withGeofenceAppDelegate(config);
  }

  if (usesSceneLifecycle && liveNotificationsEnabled) {
    config = withLiveActivityUrlRoutingWarning(config);
  }

  config = withFirebaseInstallationIdInfoPlist(config, {
    firebaseInstallationId,
    iosOptions: platformConfig,
  });

  return config;
}

/**
 * The push module the app links, as 4.x chose its customerio-reactnative subspec: `apn`, `fcm` (the pod
 * brings FirebaseMessaging), or `fcm-core` when the app brings its own Firebase (`useFirebaseFromApp`).
 * None without push, so the app links no push module.
 */
const podfilePushProvider = (
  platformConfig: CustomerIOPluginOptionsIOS | undefined
): CioPushProvider | undefined => {
  const pushNotification = platformConfig?.pushNotification;
  if (!pushNotification) {
    return undefined;
  }
  if (!isFcmPushProvider(platformConfig)) {
    return 'apn';
  }
  return pushNotification.useFirebaseFromApp === true ? 'fcm-core' : 'fcm';
};

/**  The basic purpose of this function is to centralize where we handle the deprecation
  by merging the deprecated properties into the new ios.pushNotification.* properties
  and logging a warning if they are set. This way, we can remove the deprecated properties
  from the top level of the ios object in the future, and update this function
  while the rest of the plugin code remains unchanged.
*/
const mergeDeprecatedPropertiesAndLogWarnings = (
  props?: CustomerIOPluginOptionsIOS
): CustomerIOPluginOptionsIOS | undefined => {
  // The deprecatedTopLevelProperties maps the top level properties
  // that are deprecated to the new ios.pushNotification.* properties
  // that should be used instead. The deprecated properties are
  // still available for backwards compatibility, but they will
  // be removed in the future.

  if (!props) {
    return props;
  }

  const deprecatedTopLevelProperties = {
    showPushAppInForeground: props.showPushAppInForeground,
    autoTrackPushEvents: props.autoTrackPushEvents,
    handleDeeplinkInKilledState: props.handleDeeplinkInKilledState,
    disableNotificationRegistration: props.disableNotificationRegistration,
    autoFetchDeviceToken: props.autoFetchDeviceToken,
  };

  // loop over all the deprecated properties and log a warning if they are set
  Object.entries(deprecatedTopLevelProperties).forEach(([key, value]) => {
    if (value !== undefined) {
      logger.warn(
        `The ios.${key} property is deprecated. Please use ios.pushNotification.${key} instead.`
      );

      if (props.pushNotification === undefined) {
        props.pushNotification = {} as CustomerIOPluginPushNotificationOptions;
      }
      const propKey = key as keyof CustomerIOPluginPushNotificationOptions;
      if (props.pushNotification[propKey] === undefined) {
        props.pushNotification = {
          ...props.pushNotification,
          [propKey]: value,
        };
      } else {
        logger.warn(
          `The ios.${key} property is deprecated. Since the value of ios.pushNotification.${key} is set, it will be used.`
        );
      }
    }
  });

  return props;
};
