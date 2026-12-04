import type { ConfigPlugin } from '@expo/config-plugins';
import { withDangerousMod, withXcodeProject } from '@expo/config-plugins';
import fs from 'fs';
import path from 'path';

import { logger } from '../utils/logger';

const PUSH_HANDLER_FILENAME = 'CioSdkAppDelegateHandler.swift';

// The same probe as tryResolveRNSDK: the app's own node_modules first, then a hoisted install.
function hasReactNativeFirebase(projectRoot: string): boolean {
  const manifest = '@react-native-firebase/app/package.json';
  if (fs.existsSync(path.join(projectRoot, 'node_modules', manifest))) {
    return true;
  }
  try {
    return Boolean(require('resolve-from').silent(projectRoot, manifest));
  } catch {
    return false;
  }
}

/**
 * The generated push handler imports the selected push module. Removing that module while leaving the
 * source in an incrementally generated project makes the host app fail to compile. Expo owns native
 * project regeneration, so require its clean path instead of trying to remove Xcode and host-source
 * state piecemeal.
 */
export function assertPushRemovalIsSafe(
  iosPath: string,
  projectName: string | undefined
): void {
  if (!projectName) return;

  const generatedHandlerPath = path.join(
    iosPath,
    projectName,
    PUSH_HANDLER_FILENAME
  );
  if (!fs.existsSync(generatedHandlerPath)) return;

  throw new Error(
    'Removing Customer.io push notifications from an existing iOS project requires a clean prebuild. ' +
      'Run `npx expo prebuild --clean --platform ios` so Expo removes the generated push handler and related build references.'
  );
}

export const withCioPushDisableGuard: ConfigPlugin = (config) => {
  return withXcodeProject(config, (props) => {
    assertPushRemovalIsSafe(
      props.modRequest.platformProjectRoot,
      props.modRequest.projectName
    );
    return props;
  });
};

/**
 * When the plugin owns Firebase, it adds Firebase's Swift package to the app target. React Native Firebase brings
 * its own Firebase in either of its modes (Swift packages, or pods with its `ios.disableSPM` option), and an app
 * can't use two copies, so this says to let the app own Firebase. Once per prebuild.
 */
export const withReactNativeFirebaseWarning: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      if (hasReactNativeFirebase(modConfig.modRequest.projectRoot)) {
        logger.warn(
          'React Native Firebase is installed, so set ios.pushNotification.useFirebaseFromApp to true and add ' +
            '@react-native-firebase/messaging. Otherwise the app gets Firebase both from React Native Firebase and ' +
            'from the Firebase Swift package Customer.io adds to the app target, and an app can\'t use two copies of ' +
            'Firebase. React Native Firebase in its Swift Package Manager mode (the default from 26.1, the only mode ' +
            'from 27) also needs dynamic frameworks (expo-build-properties ios.useFrameworks).'
        );
      }
      return modConfig;
    },
  ]);
};
