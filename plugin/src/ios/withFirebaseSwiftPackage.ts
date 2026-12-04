import type { ConfigPlugin } from '@expo/config-plugins';
import { withXcodeProject } from '@expo/config-plugins';

import {
  addFirebaseMessaging,
  removePluginFirebaseMessaging,
} from '../helpers/utils/xcodeSwiftPackages';
import type { CustomerIOPluginOptionsIOS } from '../types/cio-types';
import { logger } from '../utils/logger';
import { pluginOwnsFirebase } from './utils';

/**
 * When the plugin owns Firebase, links FirebaseMessaging from Firebase's Swift package into the app target. Otherwise
 * takes out a link an earlier prebuild added, so an in-place prebuild after switching to `useFirebaseFromApp` or `apn`
 * leaves the app with only its own Firebase. The Notification Service Extension needs no Firebase: its push module
 * doesn't call it.
 */
export const withFirebaseSwiftPackage: ConfigPlugin<CustomerIOPluginOptionsIOS | undefined> = (
  config,
  platformConfig
) => {
  return withXcodeProject(config, (xcodeConfig) => {
    if (pluginOwnsFirebase(platformConfig)) {
      addFirebaseMessaging(xcodeConfig.modResults, xcodeConfig.modRequest.projectName as string);
      return xcodeConfig;
    }
    const stillLinked = removePluginFirebaseMessaging(xcodeConfig.modResults);
    if (stillLinked.length > 0) {
      logger.warn(
        `Took FirebaseMessaging out of the app target, but kept the Firebase Swift package reference Customer.io ` +
          `added, because something still links ${stillLinked.join(', ')} from it. It asks for Firebase up to the next ` +
          `major version from 13.0.0. If React Native Firebase or your own Firebase setup needs another version, ` +
          `change it in Xcode under Package Dependencies, or regenerate ios/ with npx expo prebuild --clean.`
      );
    }
    return xcodeConfig;
  });
};
