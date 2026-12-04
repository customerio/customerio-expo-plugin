import type { ConfigPlugin } from '@expo/config-plugins';
import { withXcodeProject } from '@expo/config-plugins';

import {
  addFirebaseMessaging,
  removePluginFirebaseMessaging,
} from '../helpers/utils/xcodeSwiftPackages';
import type { CustomerIOPluginOptionsIOS } from '../types/cio-types';
import { pluginOwnsFirebase } from './utils';

/**
 * When the plugin owns Firebase, links FirebaseMessaging from Firebase's Swift package into the app target (Expo
 * names it after the project). Otherwise takes out a link an earlier prebuild added, so an in-place prebuild after
 * switching to `useFirebaseFromApp` or `apn` leaves the app with only its own Firebase. The Notification Service
 * Extension needs no Firebase: its push module doesn't call it.
 */
export const withFirebaseSwiftPackage: ConfigPlugin<CustomerIOPluginOptionsIOS | undefined> = (
  config,
  platformConfig
) => {
  return withXcodeProject(config, (xcodeConfig) => {
    if (pluginOwnsFirebase(platformConfig)) {
      addFirebaseMessaging(xcodeConfig.modResults, xcodeConfig.modRequest.projectName as string);
    } else {
      removePluginFirebaseMessaging(xcodeConfig.modResults);
    }
    return xcodeConfig;
  });
};
