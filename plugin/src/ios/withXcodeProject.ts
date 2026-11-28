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
 * The fcm provider without `useFirebaseFromApp` has customerio-reactnative add FirebaseMessaging. An app
 * with React Native Firebase already has Firebase, and in React Native Firebase's Swift Package Manager
 * mode the two copies fail the build. Says so once per prebuild.
 */
export const withReactNativeFirebaseWarning: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      if (hasReactNativeFirebase(modConfig.modRequest.projectRoot)) {
        logger.warn(
          'React Native Firebase is installed, so the app already has Firebase. Set ' +
            'ios.pushNotification.useFirebaseFromApp to true: without it customerio-reactnative adds its own ' +
            'FirebaseMessaging, and two copies of Firebase can fail the iOS build.'
        );
      }
      return modConfig;
    },
  ]);
};
