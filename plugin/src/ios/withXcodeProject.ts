import type { ConfigPlugin } from '@expo/config-plugins';
import { withXcodeProject } from '@expo/config-plugins';
import fs from 'fs';
import path from 'path';

import {
  FIREBASE_IOS_SDK_PACKAGE_URL,
  FIREBASE_IOS_SDK_REQUIREMENT,
} from '../helpers/constants/ios';
import {
  addSwiftPackageProducts,
  findApplicationTargetName,
  removeTaggedSwiftPackageProducts,
} from '../helpers/utils/xcodeSwiftPackages';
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

const FIREBASE_MESSAGING_PACKAGE = {
  url: FIREBASE_IOS_SDK_PACKAGE_URL,
  requirement: FIREBASE_IOS_SDK_REQUIREMENT,
};
// Marks the Firebase objects the plugin adds, so it removes only those when it stops owning Firebase.
const FIREBASE_OWNER_TAG = 'firebase-messaging';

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
 * FCM apps that don't bring their own Firebase: links firebase-ios-sdk's FirebaseMessaging into the
 * app target as a Swift package. The generated push handler imports FirebaseCore and
 * FirebaseMessaging, and the Customer.io FCM module finds FirebaseMessaging at runtime. This takes
 * the place of the Firebase pods customerio-reactnative 7.x's `fcm` subspec installed.
 *
 * Apps that set `useFirebaseFromApp` (React Native Firebase, say) skip this, so the app keeps one
 * copy of Firebase.
 */
export const withCioFirebaseMessaging: ConfigPlugin = (config) => {
  return withXcodeProject(config, (props) => {
    if (hasReactNativeFirebase(props.modRequest.projectRoot)) {
      logger.warn(
        'React Native Firebase is installed, so the app already has Firebase. Set ' +
          'ios.pushNotification.useFirebaseFromApp to true: without it the app gets a second copy of Firebase ' +
          'from Customer.io and the iOS build can fail.'
      );
    }
    addSwiftPackageProducts(props.modResults, {
      targetName: findApplicationTargetName(
        props.modResults,
        props.modRequest.projectName
      ),
      swiftPackage: FIREBASE_MESSAGING_PACKAGE,
      products: ['FirebaseMessaging'],
      // The app may already use firebase-ios-sdk for other products, at a version it chose.
      keepExistingRequirement: true,
      ownerTag: FIREBASE_OWNER_TAG,
    });
    return props;
  });
};

/**
 * When the plugin doesn't own Firebase (the apn provider, or `useFirebaseFromApp`), takes out the
 * FirebaseMessaging link {@link withCioFirebaseMessaging} added on an earlier prebuild. Left in, an app
 * that now brings its own Firebase would link it twice. Only objects the plugin created are removed,
 * recognised by their ids: an app's own FirebaseMessaging link or firebase-ios-sdk reference stays,
 * even for the same package and version.
 */
export const withoutCioFirebaseMessaging: ConfigPlugin = (config) => {
  return withXcodeProject(config, (props) => {
    let targetName: string;
    try {
      targetName = findApplicationTargetName(props.modResults, props.modRequest.projectName);
    } catch {
      return props;
    }
    removeTaggedSwiftPackageProducts(props.modResults, {
      targetName,
      ownerTag: FIREBASE_OWNER_TAG,
      products: ['FirebaseMessaging'],
    });
    return props;
  });
};

