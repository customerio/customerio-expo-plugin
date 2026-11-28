import type { ConfigPlugin } from '@expo/config-plugins';
import { withPodfile } from '@expo/config-plugins';

import {
  applyCioPodfileChanges,
  type CioModuleSwitches,
} from '../helpers/utils/injectCIOPodfileCode';
import { logger } from '../utils/logger';
import { assertRNSDKUsesSwiftPackages } from '../utils/resolveRNSDK';

/**
 * Writes the Customer.io module switches into the Podfile and removes the pod blocks earlier plugin
 * versions wrote. Runs on every iOS prebuild, whatever is enabled: without the switches the
 * customerio-reactnative podspec reads android/gradle.properties instead.
 */
export const withCioPodfile: ConfigPlugin<CioModuleSwitches> = (config, switches) => {
  return withPodfile(config, (podfileConfig) => {
    assertRNSDKUsesSwiftPackages(podfileConfig.modRequest.projectRoot);
    podfileConfig.modResults.contents = applyCioPodfileChanges(
      podfileConfig.modResults.contents,
      switches
    );
    return podfileConfig;
  });
};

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
