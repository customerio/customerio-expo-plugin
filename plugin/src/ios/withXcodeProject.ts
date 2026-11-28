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
} from '../helpers/utils/xcodeSwiftPackages';

const PUSH_HANDLER_FILENAME = 'CioSdkAppDelegateHandler.swift';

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
    addSwiftPackageProducts(props.modResults, {
      targetName: findApplicationTargetName(
        props.modResults,
        props.modRequest.projectName
      ),
      swiftPackage: {
        url: FIREBASE_IOS_SDK_PACKAGE_URL,
        requirement: FIREBASE_IOS_SDK_REQUIREMENT,
      },
      products: ['FirebaseMessaging'],
      // The app may already use firebase-ios-sdk for other products, at a version it chose.
      keepExistingRequirement: true,
    });
    return props;
  });
};
