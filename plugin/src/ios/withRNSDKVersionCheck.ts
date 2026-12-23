import type { ConfigPlugin } from '@expo/config-plugins';
import { withDangerousMod } from '@expo/config-plugins';

import {
  assertIOSSDKSupportsPushCarousels,
  assertRNSDKUsesSwiftPackages,
} from '../utils/resolveRNSDK';

/**
 * Stops an iOS prebuild when the installed customerio-reactnative is older than this plugin needs, or,
 * with push carousels on, builds against an iOS SDK without them. Expo runs dangerous mods before the
 * Xcode project and Podfile mods, so an in-place prebuild stops before it writes anything, rather than
 * leaving a project half moved to the Swift package.
 */
export const withRNSDKVersionCheck: ConfigPlugin<{ pushCarousel: boolean }> = (
  config,
  { pushCarousel }
) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      assertRNSDKUsesSwiftPackages(modConfig.modRequest.projectRoot);
      if (pushCarousel) {
        assertIOSSDKSupportsPushCarousels(modConfig.modRequest.projectRoot);
      }
      return modConfig;
    },
  ]);
};
