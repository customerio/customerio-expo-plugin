import type { ExpoConfig } from '@expo/config-types';
import { isExpoVersionBelowMinimum } from '../../plugin/src/ios/utils';

const config = (sdkVersion?: string) => ({ name: 'Test', slug: 'test', sdkVersion }) as ExpoConfig;

describe('isExpoVersionBelowMinimum', () => {
  it.each(['50.0.0', '52.0.0', '52.0.0-preview.3'])('flags Expo SDK %s', (sdkVersion) => {
    expect(isExpoVersionBelowMinimum(config(sdkVersion))).toBe(true);
  });

  // Canary and preview builds of a supported SDK must get through, which an `expo` peer range
  // wouldn't allow.
  it.each(['53.0.0', '53.0.0-preview.1', '58.0.0', '59.0.0-canary-20260826-27f94d4'])(
    'lets Expo SDK %s through',
    (sdkVersion) => {
      expect(isExpoVersionBelowMinimum(config(sdkVersion))).toBe(false);
    }
  );

  it('lets an app config without an SDK version through', () => {
    expect(isExpoVersionBelowMinimum(config())).toBe(false);
  });
});
