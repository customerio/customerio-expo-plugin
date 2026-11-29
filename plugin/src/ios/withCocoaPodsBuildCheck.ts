import type { ConfigPlugin } from '@expo/config-plugins';
import { withDangerousMod } from '@expo/config-plugins';
import type { ExpoConfig } from '@expo/config-types';

/**
 * Stops an iOS prebuild with Expo's Swift Package Manager preview on. The plugin hands its choices
 * (push provider, optional modules) to customerio-reactnative through Podfile globals, which only
 * Expo's CocoaPods build reads; under the preview the app would build without them. A dangerous mod,
 * so it stops before the Xcode project or Podfile mods write anything, and before Expo converts the
 * project to Swift Package Manager.
 */
export const withCocoaPodsBuildCheck: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      assertCocoaPodsBuild(modConfig);
      return modConfig;
    },
  ]);
};

export function assertCocoaPodsBuild(config: Pick<ExpoConfig, 'experiments'>): void {
  // Expo reads the preview from `experiments.swiftPackageManager`, which isn't in ExpoConfig's types yet.
  const experiments = config.experiments as { swiftPackageManager?: unknown } | undefined;
  if (experiments?.swiftPackageManager === true) {
    throw new Error(
      "customerio-expo-plugin supports Expo's CocoaPods iOS build, and experiments.swiftPackageManager is on " +
        'in the app config. Turn it off, then run `npx expo prebuild --clean --platform ios`.'
    );
  }
}
