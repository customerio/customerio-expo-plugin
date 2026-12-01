import type { ConfigPlugin } from '@expo/config-plugins';
import { withDangerousMod } from '@expo/config-plugins';

import { assertRNSDKUsesSwiftPackages } from '../utils/resolveRNSDK';

/**
 * Stops an iOS prebuild when the installed customerio-reactnative is older than this plugin needs.
 * Expo runs dangerous mods before the Xcode project and Podfile mods, so an in-place prebuild stops
 * before it writes anything, rather than leaving a project half moved to the Swift package.
 */
export const withRNSDKVersionCheck: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      assertRNSDKUsesSwiftPackages(modConfig.modRequest.projectRoot);
      return modConfig;
    },
  ]);
};
