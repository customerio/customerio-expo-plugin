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
 * The fcm provider without `useFirebaseFromApp` has customerio-reactnative add the FirebaseMessaging pod.
 * React Native Firebase on CocoaPods shares it, but its default Swift Package Manager mode gives the app a
 * second copy of Firebase, which fails the build. Which mode it uses isn't known at prebuild, so this says
 * what each needs, once per prebuild.
 */
export const withReactNativeFirebaseWarning: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      if (hasReactNativeFirebase(modConfig.modRequest.projectRoot)) {
        logger.warn(
          'React Native Firebase is installed. In its Swift Package Manager mode (the default from 26.1, the ' +
            'only mode from 27), set ios.pushNotification.useFirebaseFromApp to true, add ' +
            '@react-native-firebase/messaging, and use dynamic frameworks (expo-build-properties ios.useFrameworks): ' +
            'otherwise customerio-reactnative adds a second copy of Firebase and the iOS build fails. With React ' +
            'Native Firebase on CocoaPods (its ios.disableSPM option), leave useFirebaseFromApp unset.'
        );
      }
      return modConfig;
    },
  ]);
};
