import type { ExpoConfig } from '@expo/config-types';
import { withPlugins, type ConfigPlugin } from '@expo/config-plugins';
import withCustomerIOPlugin from '../plugin/src/index';
import { isExpoVersionBelowMinimum } from '../plugin/src/ios/utils';
import { withCIOIos } from '../plugin/src/ios/withCIOIos';
import { withCIOAndroid } from '../plugin/src/android/withCIOAndroid';
import { withExpoVersion } from '../plugin/src/utils/writeExpoVersion';
import type { CustomerIOPluginOptions } from '../plugin/src/types/cio-types';

jest.mock('../plugin/src/ios/utils');
jest.mock('../plugin/src/ios/withCIOIos');
jest.mock('../plugin/src/android/withCIOAndroid');
jest.mock('../plugin/src/utils/writeExpoVersion');

const mockIsBelowMinimum = isExpoVersionBelowMinimum as jest.MockedFunction<
  typeof isExpoVersionBelowMinimum
>;
const mockWithCIOIos = withCIOIos as jest.MockedFunction<typeof withCIOIos>;
const mockWithCIOAndroid = withCIOAndroid as jest.MockedFunction<typeof withCIOAndroid>;
const mockWithExpoVersion = withExpoVersion as jest.MockedFunction<typeof withExpoVersion>;

const baseConfig = { name: 'Test', slug: 'test' } as ExpoConfig;
const baseProps: CustomerIOPluginOptions = {
  android: { androidPath: 'android' },
  ios: { iosPath: 'ios' },
};

describe('withCustomerIOPlugin geofence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWithExpoVersion.mockImplementation((c) => c);
    mockWithCIOIos.mockImplementation((c) => c);
    mockWithCIOAndroid.mockImplementation((c) => c as ExpoConfig);
  });

  it('forwards geofence to both platform mods', () => {
    const geofence = { enabled: true };
    withCustomerIOPlugin(baseConfig, { ...baseProps, geofence });

    expect(mockWithCIOIos).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.ios,
      undefined,
      geofence,
      undefined,
      undefined
    );
    expect(mockWithCIOAndroid).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.android,
      undefined,
      geofence,
      undefined,
      undefined
    );
  });
});

describe('withCustomerIOPlugin Live Notifications', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockWithExpoVersion.mockImplementation((c) => c);
    mockWithCIOIos.mockImplementation((c) => c);
    mockWithCIOAndroid.mockImplementation((c) => c as ExpoConfig);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation();
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('forwards liveNotifications to both platform mods', () => {
    const liveNotifications = { enabled: true };
    withCustomerIOPlugin(baseConfig, { ...baseProps, liveNotifications });

    expect(mockWithCIOIos).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.ios,
      undefined,
      undefined,
      liveNotifications,
      undefined
    );
    expect(mockWithCIOAndroid).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.android,
      undefined,
      undefined,
      liveNotifications,
      undefined
    );
  });

  // Auto initialization registers types from `config.liveNotifications`. Enabling the build-time
  // setup without it generates the widget and the plist key but never adds the native module, so
  // nothing is registered for push-to-start.
  it('warns when enabled alongside a config that omits liveNotifications', () => {
    withCustomerIOPlugin(baseConfig, {
      ...baseProps,
      config: { cdpApiKey: 'key' },
      liveNotifications: { enabled: true },
    });

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/config\.liveNotifications is missing/),
    );
  });

  it('does not warn when the config declares liveNotifications', () => {
    withCustomerIOPlugin(baseConfig, {
      ...baseProps,
      config: { cdpApiKey: 'key', liveNotifications: { types: [] } },
      liveNotifications: { enabled: true },
    });

    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringMatching(/config\.liveNotifications is missing/),
    );
  });

  // The JavaScript initialization path: no `config` at all, so `enabled` is the only way to ask for
  // the native artifacts and there is nothing to warn about.
  it('does not warn when there is no config at all', () => {
    withCustomerIOPlugin(baseConfig, { ...baseProps, liveNotifications: { enabled: true } });

    expect(warnSpy).not.toHaveBeenCalled();
  });

  // The build-time artifacts and the generated native registration come from different inputs, so
  // they have to be reconciled before the platform mods run. Leaving `config.liveNotifications` in
  // place while `enabled: false` removes the pod subspec emits Swift that imports an unlinked module.
  it('strips config.liveNotifications from both platforms when enabled is false', () => {
    withCustomerIOPlugin(baseConfig, {
      ...baseProps,
      config: { cdpApiKey: 'key', liveNotifications: { types: ['io.customer.livenotifications.segments'] } },
      liveNotifications: { enabled: false },
    });

    const iosSdkConfig = mockWithCIOIos.mock.calls[0][1];
    const androidSdkConfig = mockWithCIOAndroid.mock.calls[0][1];

    expect(iosSdkConfig?.liveNotifications).toBeUndefined();
    expect(androidSdkConfig?.liveNotifications).toBeUndefined();
    // Only Live Notifications is dropped — the rest of the config still has to reach the mods.
    expect(iosSdkConfig?.cdpApiKey).toBe('key');
    expect(androidSdkConfig?.cdpApiKey).toBe('key');
  });

  it('leaves config.liveNotifications intact when the feature is on', () => {
    const liveNotificationsConfig = { types: ['io.customer.livenotifications.segments'] };
    withCustomerIOPlugin(baseConfig, {
      ...baseProps,
      config: { cdpApiKey: 'key', liveNotifications: liveNotificationsConfig },
    });

    expect(mockWithCIOIos.mock.calls[0][1]?.liveNotifications).toEqual(liveNotificationsConfig);
    expect(mockWithCIOAndroid.mock.calls[0][1]?.liveNotifications).toEqual(liveNotificationsConfig);
  });
});

describe('withCustomerIOPlugin firebaseInstallationId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWithExpoVersion.mockImplementation((c) => c);
    mockWithCIOIos.mockImplementation((c) => c);
    mockWithCIOAndroid.mockImplementation((c) => c as ExpoConfig);
  });

  it('forwards firebaseInstallationId to both platform mods', () => {
    const firebaseInstallationId = { enabled: true };
    withCustomerIOPlugin(baseConfig, { ...baseProps, firebaseInstallationId });

    expect(mockWithCIOIos).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.ios,
      undefined,
      undefined,
      undefined,
      firebaseInstallationId
    );
    expect(mockWithCIOAndroid).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      baseProps.android,
      undefined,
      undefined,
      undefined,
      firebaseInstallationId
    );
  });
});

describe('withCustomerIOPlugin secret key guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWithExpoVersion.mockImplementation((c) => c);
    mockWithCIOIos.mockImplementation((c) => c);
    mockWithCIOAndroid.mockImplementation((c) => c as ExpoConfig);
  });

  it('fails the build when config.cdpApiKey is an sk_ key', () => {
    expect(() =>
      withCustomerIOPlugin(baseConfig, {
        ...baseProps,
        config: { cdpApiKey: 'sk_us_secret' },
      })
    ).toThrow(/config\.cdpApiKey is a secret key \(sk_\).*public key \(pk_\)/);
    expect(mockWithCIOIos).not.toHaveBeenCalled();
    expect(mockWithCIOAndroid).not.toHaveBeenCalled();
  });

  it('fails the build when the notification service extension env key is an sk_ key', () => {
    expect(() =>
      withCustomerIOPlugin(baseConfig, {
        ...baseProps,
        ios: { iosPath: 'ios', pushNotification: { env: { cdpApiKey: 'sk_eu_secret' } } },
      })
    ).toThrow(/ios\.pushNotification\.env\.cdpApiKey is a secret key \(sk_\)/);
    expect(mockWithCIOIos).not.toHaveBeenCalled();
  });

  it('catches an sk_ key with leading spaces', () => {
    expect(() =>
      withCustomerIOPlugin(baseConfig, {
        ...baseProps,
        config: { cdpApiKey: '  sk_us_secret' },
      })
    ).toThrow(/secret key/);
  });

  it('does not put the key in the error message', () => {
    expect(() =>
      withCustomerIOPlugin(baseConfig, {
        ...baseProps,
        config: { cdpApiKey: 'sk_us_do_not_print' },
      })
    ).toThrow(expect.objectContaining({ message: expect.not.stringContaining('do_not_print') }));
  });

  it.each(['pk_us_public', 'pk_eu_public', 'legacy-write-key'])(
    'accepts %s',
    (cdpApiKey) => {
      expect(() =>
        withCustomerIOPlugin(baseConfig, {
          ...baseProps,
          config: { cdpApiKey },
          ios: { iosPath: 'ios', pushNotification: { env: { cdpApiKey } } },
        })
      ).not.toThrow();
    }
  );
});

describe('withCustomerIOPlugin Expo SDK floor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stops before any platform setup on an Expo SDK below the floor', () => {
    mockIsBelowMinimum.mockReturnValueOnce(true);

    expect(() =>
      withCustomerIOPlugin({ ...baseConfig, sdkVersion: '52.0.0' }, baseProps)
    ).toThrow(
      'customerio-expo-plugin needs Expo SDK 53 or later, but this app uses Expo SDK 52.0.0. ' +
        'Upgrade Expo to SDK 53 or later and run prebuild again.'
    );
    expect(mockWithExpoVersion).not.toHaveBeenCalled();
    expect(mockWithCIOIos).not.toHaveBeenCalled();
    expect(mockWithCIOAndroid).not.toHaveBeenCalled();
  });
});

describe('withCustomerIOPlugin without options', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsBelowMinimum.mockReturnValue(false);
    mockWithExpoVersion.mockImplementation((c) => c);
    mockWithCIOIos.mockImplementation((c) => c);
    mockWithCIOAndroid.mockImplementation((c) => c as ExpoConfig);
  });

  it('runs for a bare plugin entry, which Expo calls with no props', () => {
    // `"plugins": ["customerio-expo-plugin"]` reaches the plugin through withPlugins with props undefined.
    const config = { ...baseConfig, _internal: { projectRoot: '/app' } };
    expect(() => withPlugins(config, [withCustomerIOPlugin as ConfigPlugin<any>])).not.toThrow();

    expect(mockWithCIOIos).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
    expect(mockWithCIOAndroid).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
  });
});
