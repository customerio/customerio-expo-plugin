import type { ConfigPlugin } from '@expo/config-plugins';
import { withGradleProperties } from '@expo/config-plugins';
import type { PropertiesItem } from '@expo/config-plugins/build/android/Properties';

import type { CustomerIOPluginGeofenceOptions } from '../types/cio-types';
import { enableGradleProperty } from '../utils/android';

const CUSTOMERIO_GEOFENCE_ENABLED_KEY = 'customerio_geofence_enabled';

/**
 * Adds or updates customerio_geofence_enabled in android/gradle.properties when geofence.enabled is true.
 * The Customer.io React Native SDK reads this to enable the geofence native module; geofence implies location,
 * so the SDK also enables the location module from this flag alone.
 */
export const withGeofenceGradleProperties: ConfigPlugin<{
  geofence?: CustomerIOPluginGeofenceOptions;
}> = (config, props) => {
  if (props?.geofence?.enabled !== true) {
    return config;
  }

  return withGradleProperties(config, (config) => {
    const items = config.modResults as PropertiesItem[];
    config.modResults = enableGradleProperty(items, CUSTOMERIO_GEOFENCE_ENABLED_KEY);
    return config;
  });
};
