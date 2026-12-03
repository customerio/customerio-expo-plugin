import type { ExpoConfig } from '@expo/config-types';

import { withCIOAndroid } from './android/withCIOAndroid';
import { assertNotSecretCdpApiKey } from './helpers/utils/cdpApiKey';
import { resolveSdkConfigForLiveNotifications } from './helpers/utils/liveNotificationsEnabled';
import { isExpoVersionBelowMinimum, MIN_EXPO_SDK_MAJOR } from './ios/utils';
import { withCIOIos } from './ios/withCIOIos';
import type {
  CustomerIOPluginOptions,
  LocationTrackingMode,
  ModalPresentationAndroid,
  NativeSDKConfig,
} from './types/cio-types';
import { logger } from './utils/logger';
import { withExpoVersion } from './utils/writeExpoVersion';

export type { LocationTrackingMode, ModalPresentationAndroid, NativeSDKConfig };

// Entry point for config plugin
function withCustomerIOPlugin(
  config: ExpoConfig,
  // Expo passes no props for a bare `"customerio-expo-plugin"` entry, which `npx expo install` writes.
  props: CustomerIOPluginOptions = {} as CustomerIOPluginOptions
) {
  // A secret key must never be built into the app or the notification service extension.
  assertNotSecretCdpApiKey(props.config?.cdpApiKey, 'config.cdpApiKey');
  assertNotSecretCdpApiKey(props.ios?.pushNotification?.env?.cdpApiKey, 'ios.pushNotification.env.cdpApiKey');

  // On older SDKs an iOS app can build with the Customer.io SDK doing nothing: customerio-reactnative
  // registers its iOS modules through codegen's `modulesProvider`, which React Native reads from 0.79
  // (Expo SDK 53). Checked while Expo resolves the app config, so prebuild stops before it writes any
  // native files. It isn't a peer dependency on `expo` because npm rejects canary and preview versions
  // against any peer range.
  if (isExpoVersionBelowMinimum(config)) {
    throw new Error(
      `customerio-expo-plugin needs Expo SDK ${MIN_EXPO_SDK_MAJOR} or later, but this app uses Expo SDK ` +
        `${config.sdkVersion}. Upgrade Expo to SDK ${MIN_EXPO_SDK_MAJOR} or later and run prebuild again.`
    );
  }

  // Auto initialization registers activity types from `config.liveNotifications`. Enabling the
  // build-time setup without it produces an app whose initializer never adds the Live Activities
  // module: nothing is registered for push-to-start, and a JavaScript `start()` has no module to
  // reach. Warn rather than throw — the flag is still the right way to opt in when initializing
  // from JavaScript, which is exactly the case where `config` is absent.
  if (
    props.liveNotifications?.enabled &&
    props.config &&
    !props.config.liveNotifications
  ) {
    logger.warn(
      'liveNotifications.enabled is set and the Customer.io SDK initializes automatically, but ' +
      'config.liveNotifications is missing, so no activity types are registered. Add ' +
      'config.liveNotifications with types and/or customType, or drop liveNotifications.enabled.'
    );
  }

  // Belt-and-suspenders write of the plugin version into the RN SDK's
  // package.json. The postinstall hook does the same write at install time;
  // this covers installs where postinstall didn't run cleanly (pnpm with
  // strict store layouts, --ignore-scripts, cached CI installs, etc).
  config = withExpoVersion(config);

  // Resolved once, here, because both platforms have to see the same thing: an explicit
  // `liveNotifications.enabled: false` has to remove the native registration as well as the
  // build-time artifacts, or the generated code references modules the build no longer links.
  const sdkConfig = resolveSdkConfigForLiveNotifications(
    props.liveNotifications,
    props.config
  );

  // Apply platform specific modifications
  config = withCIOIos(config, sdkConfig, props.ios, props.location, props.geofence, props.liveNotifications, props.firebaseInstallationId);
  config = withCIOAndroid(config, sdkConfig, props.android, props.location, props.geofence, props.liveNotifications, props.firebaseInstallationId);

  return config;
}

export default withCustomerIOPlugin;
