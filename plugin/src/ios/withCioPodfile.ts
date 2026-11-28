import type { ConfigPlugin, XcodeProject } from '@expo/config-plugins';
import { IOSConfig, withPodfile } from '@expo/config-plugins';

import {
  applyCioPodfileChanges,
  type CioModuleSwitches,
  LEGACY_NOTIFICATION_BLOCK_START,
} from '../helpers/utils/injectCIOPodfileCode';
import { CIO_NOTIFICATION_TARGET_NAME } from '../helpers/constants/ios';
import { linkedSwiftPackageProducts } from '../helpers/utils/xcodeSwiftPackages';
import { logger } from '../utils/logger';
import { assertRNSDKUsesSwiftPackages } from '../utils/resolveRNSDK';

/**
 * Writes the Customer.io module switches into the Podfile and removes the pod blocks earlier plugin
 * versions wrote. Runs on every iOS prebuild, whatever is enabled: without the switches the
 * customerio-reactnative podspec reads android/gradle.properties instead.
 */
export const withCioPodfile: ConfigPlugin<CioModuleSwitches> = (config, switches) => {
  return withPodfile(config, (podfileConfig) => {
    const { projectRoot } = podfileConfig.modRequest;
    assertRNSDKUsesSwiftPackages(projectRoot);
    const keepLegacyNotificationBlock =
      podfileConfig.modResults.contents.includes(LEGACY_NOTIFICATION_BLOCK_START) &&
      notificationServiceNotYetLinked(projectRoot);
    if (keepLegacyNotificationBlock) {
      logger.warn(
        `The ${CIO_NOTIFICATION_TARGET_NAME} extension isn't linked to the Customer.io Swift package, so ` +
          "Customer.io kept its earlier pod in ios/Podfile. Run `npx expo prebuild --clean --platform ios` " +
          'to regenerate the extension.'
      );
    }
    podfileConfig.modResults.contents = applyCioPodfileChanges(
      podfileConfig.modResults.contents,
      switches,
      { keepLegacyNotificationBlock }
    );
    return podfileConfig;
  });
};

/**
 * True when the app has a NotificationService extension that links no Customer.io push module from the
 * Swift package. Expo runs this Podfile mod after the Xcode project mod, so the project on disk already
 * has whatever link the extension mod added. Exported for tests.
 */
export function notificationServiceLacksPushModule(project: XcodeProject): boolean {
  const products = linkedSwiftPackageProducts(project, CIO_NOTIFICATION_TARGET_NAME);
  return products !== undefined && !products.some((name) => /^MessagingPush(APN|FCM)$/.test(name));
}

function notificationServiceNotYetLinked(projectRoot: string): boolean {
  let project: XcodeProject;
  try {
    project = IOSConfig.XcodeUtils.getPbxproj(projectRoot);
  } catch {
    return false;
  }
  return notificationServiceLacksPushModule(project);
}

/**
 * Says that `ios.useFrameworks` no longer does anything. In a mod, so it prints once per prebuild:
 * Expo evaluates the config, and so the plugin function, several times.
 */
export const withUseFrameworksDeprecationWarning: ConfigPlugin = (config) => {
  return withPodfile(config, (podfileConfig) => {
    logger.warn(
      'ios.useFrameworks no longer has any effect and can be removed. Set linkage with expo-build-properties (ios.useFrameworks).'
    );
    return podfileConfig;
  });
};
