import type { ExpoConfig } from '@expo/config-types';
import { withCIOIos } from '../../plugin/src/ios/withCIOIos';
import { isExpoVersion58OrHigher } from '../../plugin/src/ios/utils';
import { logger } from '../../plugin/src/utils/logger';
import type { CustomerIOPluginGeofenceOptions, CustomerIOPluginLocationOptions, CustomerIOPluginOptionsIOS } from '../../plugin/src/types/cio-types';

const mockWithCioPodfile = jest.fn((config: ExpoConfig, _switches?: object) => config);
const mockWithUseFrameworksDeprecationWarning = jest.fn((config: ExpoConfig) => config);
const mockWithReactNativeFirebaseWarning = jest.fn((config: ExpoConfig) => config);
const mockWithCioPushDisableGuard = jest.fn((config: ExpoConfig) => config);
const mockWithCIOIosSwift = jest.fn((config: ExpoConfig, ..._args: unknown[]) => config);
const mockWithAppDelegateModifications = jest.fn((config: ExpoConfig) => config);
const mockWithCioNotificationsXcodeProject = jest.fn((config: ExpoConfig, _props?: CustomerIOPluginOptionsIOS) => config);
const mockWithGoogleServicesJsonFile = jest.fn((config: ExpoConfig) => config);
const mockWithGeofenceAppDelegate = jest.fn((config: ExpoConfig) => config);
const mockWithLiveActivityInfoPlist = jest.fn((config: ExpoConfig) => config);
const mockWithCioLiveActivityWidgetXcodeProject = jest.fn((config: ExpoConfig) => config);
const mockWithCioLiveActivityDisableGuard = jest.fn((config: ExpoConfig) => config);
const mockWithLiveActivityUrlRoutingWarning = jest.fn((config: ExpoConfig) => config);
const mockWithCioPushCarousel = jest.fn((config: ExpoConfig, _props?: CustomerIOPluginOptionsIOS) => config);
const mockWithCioPushCarouselDisableGuard = jest.fn((config: ExpoConfig) => config);
const mockWithEntitlementsPlist = jest.fn((config: ExpoConfig, callback: (c: unknown) => unknown) => {
  callback({ ios: { bundleIdentifier: 'com.test.app' }, modResults: {} });
  return config;
});

jest.mock('@expo/config-plugins', () => ({
  withEntitlementsPlist: (config: ExpoConfig, callback: (c: unknown) => unknown) =>
    mockWithEntitlementsPlist(config, callback),
}));

jest.mock('../../plugin/src/ios/withXcodeProject', () => ({
  withReactNativeFirebaseWarning: (config: ExpoConfig) =>
    mockWithReactNativeFirebaseWarning(config),
  withCioPushDisableGuard: (config: ExpoConfig) =>
    mockWithCioPushDisableGuard(config),
}));
const mockWithCocoaPodsBuildCheck = jest.fn((config: ExpoConfig) => config);
const mockWithRNSDKVersionCheck = jest.fn((config: ExpoConfig) => config);
jest.mock('../../plugin/src/ios/withCocoaPodsBuildCheck', () => ({
  withCocoaPodsBuildCheck: (config: ExpoConfig) => mockWithCocoaPodsBuildCheck(config),
}));
jest.mock('../../plugin/src/ios/withRNSDKVersionCheck', () => ({
  withRNSDKVersionCheck: (config: ExpoConfig) => mockWithRNSDKVersionCheck(config),
}));
jest.mock('../../plugin/src/ios/withCioPodfile', () => ({
  withCioPodfile: (config: ExpoConfig, switches?: object) =>
    mockWithCioPodfile(config, switches),
  withUseFrameworksDeprecationWarning: (config: ExpoConfig) =>
    mockWithUseFrameworksDeprecationWarning(config),
}));
jest.mock('../../plugin/src/ios/withCIOIosSwift', () => ({
  withCIOIosSwift: (config: ExpoConfig, ...args: unknown[]) =>
    mockWithCIOIosSwift(config, ...args),
}));
jest.mock('../../plugin/src/ios/withAppDelegateModifications', () => ({
  withAppDelegateModifications: (config: ExpoConfig) =>
    mockWithAppDelegateModifications(config),
}));
jest.mock('../../plugin/src/ios/withNotificationsXcodeProject', () => ({
  withCioNotificationsXcodeProject: (config: ExpoConfig, props?: CustomerIOPluginOptionsIOS) =>
    mockWithCioNotificationsXcodeProject(config, props),
}));
jest.mock('../../plugin/src/ios/withGoogleServicesJsonFile', () => ({
  withGoogleServicesJsonFile: (config: ExpoConfig) =>
    mockWithGoogleServicesJsonFile(config),
}));
jest.mock('../../plugin/src/ios/withGeofenceAppDelegate', () => ({
  withGeofenceAppDelegate: (config: ExpoConfig) =>
    mockWithGeofenceAppDelegate(config),
}));
jest.mock('../../plugin/src/ios/withLiveActivityInfoPlist', () => ({
  withLiveActivityInfoPlist: (config: ExpoConfig) =>
    mockWithLiveActivityInfoPlist(config),
}));
jest.mock('../../plugin/src/ios/withCioLiveActivityWidgetXcodeProject', () => ({
  withCioLiveActivityWidgetXcodeProject: (config: ExpoConfig) =>
    mockWithCioLiveActivityWidgetXcodeProject(config),
  withCioLiveActivityDisableGuard: (config: ExpoConfig) =>
    mockWithCioLiveActivityDisableGuard(config),
}));
jest.mock('../../plugin/src/ios/withCioPushCarouselXcodeProject', () => ({
  withCioPushCarousel: (config: ExpoConfig, props?: CustomerIOPluginOptionsIOS) =>
    mockWithCioPushCarousel(config, props),
  withCioPushCarouselDisableGuard: (config: ExpoConfig) =>
    mockWithCioPushCarouselDisableGuard(config),
}));
jest.mock('../../plugin/src/ios/withLiveActivityUrlRoutingWarning', () => ({
  withLiveActivityUrlRoutingWarning: (config: ExpoConfig) =>
    mockWithLiveActivityUrlRoutingWarning(config),
}));
jest.mock('../../plugin/src/ios/utils', () => ({
  isExpoVersion53OrHigher: jest.fn(() => true),
  isExpoVersion58OrHigher: jest.fn(() => false),
  isFcmPushProvider: jest.requireActual('../../plugin/src/ios/utils').isFcmPushProvider,
}));
jest.mock('../../plugin/src/utils/logger', () => ({ logger: { warn: jest.fn() } }));

describe('withCIOIos', () => {
  const mockConfig: ExpoConfig = {
    name: 'Test App',
    slug: 'test-app',
    sdkVersion: '53.0.0',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (isExpoVersion58OrHigher as jest.Mock).mockReturnValue(false);
  });

  // Both stop a prebuild the build can't use, whatever Customer.io features the app turns on.
  it.each([
    ['without push', undefined],
    ['with push', { iosPath: '/test/ios', pushNotification: { provider: 'fcm' as const } }],
  ])('checks the CocoaPods build and the customerio-reactnative version %s', (_case, props) => {
    withCIOIos(mockConfig, undefined, props);

    expect(mockWithCocoaPodsBuildCheck).toHaveBeenCalledTimes(1);
    expect(mockWithRNSDKVersionCheck).toHaveBeenCalledTimes(1);
  });

  describe('scene lifecycle', () => {
    it('does not require JavaScript Live Activity routing before Expo SDK 58', () => {
      withCIOIos(mockConfig, undefined, undefined, undefined, undefined, { enabled: true });

      expect(mockWithLiveActivityUrlRoutingWarning).not.toHaveBeenCalled();
      expect(mockWithCIOIosSwift).toHaveBeenCalledWith(
        mockConfig,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
        false
      );
    });

    it('warns that acknowledged deep-link routing has no effect before Expo SDK 58', () => {
      withCIOIos(mockConfig, { cdpApiKey: 'key' }, {
        iosPath: 'ios',
        acknowledgedDeepLinkRouting: true,
      });

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('ios.acknowledgedDeepLinkRouting only applies to Expo SDK 58+')
      );
    });

    it('does not warn about acknowledged deep-link routing on Expo SDK 58 and later', () => {
      (isExpoVersion58OrHigher as jest.Mock).mockReturnValue(true);

      withCIOIos(mockConfig, { cdpApiKey: 'key' }, {
        iosPath: 'ios',
        acknowledgedDeepLinkRouting: true,
      });

      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('requires JavaScript Live Activity routing for Expo SDK 58 and later', () => {
      (isExpoVersion58OrHigher as jest.Mock).mockReturnValue(true);

      withCIOIos(mockConfig, undefined, undefined, undefined, undefined, { enabled: true });

      expect(mockWithLiveActivityUrlRoutingWarning).toHaveBeenCalledWith(
        mockConfig
      );
      expect(mockWithCIOIosSwift).toHaveBeenCalledWith(
        mockConfig,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
        true
      );
    });
  });

  const switches = (overrides: Partial<Record<string, boolean | string>> = {}) => ({
    locationEnabled: false,
    geofenceEnabled: false,
    liveActivitiesEnabled: false,
    ...overrides,
  });

  describe('Podfile module switches', () => {
    // Every iOS prebuild writes all the switches, off included, so the Podfile states the app's
    // choices explicitly.
    it('writes the switches, all off, when nothing is configured', () => {
      withCIOIos(mockConfig, undefined, undefined, undefined);

      expect(mockWithCioPodfile).toHaveBeenCalledTimes(1);
      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
      expect(mockWithCioPushDisableGuard).toHaveBeenCalledWith(mockConfig);
    });

    it('turns location on without adding push or initialization code', () => {
      const location: CustomerIOPluginLocationOptions = { enabled: true };

      withCIOIos(mockConfig, undefined, undefined, location);

      expect(mockWithCIOIosSwift).not.toHaveBeenCalled();
      expect(mockWithCioNotificationsXcodeProject).not.toHaveBeenCalled();
      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ locationEnabled: true })
      );
      expect(mockWithGeofenceAppDelegate).not.toHaveBeenCalled();
    });

    it('writes location off when location.enabled is false', () => {
      withCIOIos(mockConfig, undefined, undefined, { enabled: false });

      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
    });

    it('passes the switches through when push is configured', () => {
      withCIOIos(
        mockConfig,
        undefined,
        { iosPath: '/test/ios', pushNotification: { provider: 'apn' } },
        { enabled: true },
        { enabled: true },
        { enabled: true }
      );

      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({
          locationEnabled: true,
          geofenceEnabled: true,
          liveActivitiesEnabled: true,
          pushProvider: 'apn',
        })
      );
    });

    it('takes Live Activities from native initialization config', () => {
      withCIOIos(mockConfig, {
        cdpApiKey: 'key',
        liveNotifications: { types: ['io.customer.livenotifications.segments'] },
      }, undefined);

      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ liveActivitiesEnabled: true })
      );
    });

    it('keeps Live Activities off when enabled:false overrides native initialization config', () => {
      withCIOIos(
        mockConfig,
        {
          cdpApiKey: 'key',
          liveNotifications: { types: ['io.customer.livenotifications.segments'] },
        },
        { iosPath: '/test/ios' },
        undefined,
        undefined,
        { enabled: false }
      );

      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
    });
  });

  // As 4.x chose its customerio-reactnative subspec: the app links only the push module of the provider it
  // picks, or none, and gets FirebaseMessaging from the pod unless it brings its own.
  describe('push provider switch', () => {
    const pushProvider = () => (mockWithCioPodfile.mock.calls[0][1] as { pushProvider?: string }).pushProvider;

    it.each([
      [{ provider: 'apn' as const }, 'apn'],
      [{}, 'apn'],
      [{ provider: 'fcm' as const }, 'fcm'],
      [{ provider: 'fcm' as const, useFirebaseFromApp: true }, 'fcm-core'],
      [{ provider: 'apn' as const, useFirebaseFromApp: true }, 'apn'],
    ])('%j writes %s', (pushNotification, expected) => {
      withCIOIos(mockConfig, undefined, { iosPath: '/test/ios', pushNotification });

      expect(pushProvider()).toBe(expected);
    });

    it('writes none without push', () => {
      withCIOIos(mockConfig, { cdpApiKey: 'key' }, { iosPath: '/test/ios' }, { enabled: true });

      expect(pushProvider()).toBeUndefined();
    });
  });

  it('does not register the push removal guard while push is configured', () => {
    withCIOIos(mockConfig, undefined, {
      iosPath: '/test/ios',
      pushNotification: { provider: 'apn' },
    });

    expect(mockWithCioPushDisableGuard).not.toHaveBeenCalled();
  });

  describe('host app entitlements when push is enabled', () => {
    const propsWithAppGroup: CustomerIOPluginOptionsIOS = {
      iosPath: '/test/ios',
      pushNotification: {
        provider: 'apn',
        appGroupId: 'group.com.example.app',
      },
    };

    const propsWithoutAppGroup: CustomerIOPluginOptionsIOS = {
      iosPath: '/test/ios',
      pushNotification: {
        provider: 'apn',
      },
    };

    it('calls withEntitlementsPlist when appGroupId is set', () => {
      withCIOIos(mockConfig, undefined, propsWithAppGroup);

      expect(mockWithEntitlementsPlist).toHaveBeenCalledTimes(1);
    });

    it('does NOT call withEntitlementsPlist when appGroupId is not set', () => {
      withCIOIos(mockConfig, undefined, propsWithoutAppGroup);

      expect(mockWithEntitlementsPlist).not.toHaveBeenCalled();
    });

    it('adds appGroupId to com.apple.security.application-groups', () => {
      const modResults: Record<string, unknown> = {};
      mockWithEntitlementsPlist.mockImplementationOnce((config, callback) => {
        callback({ ios: { bundleIdentifier: 'com.example.app' }, modResults });
        return config;
      });

      withCIOIos(mockConfig, undefined, propsWithAppGroup);

      expect(modResults['com.apple.security.application-groups']).toEqual(['group.com.example.app']);
    });

    it('does not duplicate an existing group id', () => {
      const modResults: Record<string, unknown> = {
        'com.apple.security.application-groups': ['group.com.example.app'],
      };
      mockWithEntitlementsPlist.mockImplementationOnce((config, callback) => {
        callback({ ios: { bundleIdentifier: 'com.example.app' }, modResults });
        return config;
      });

      withCIOIos(mockConfig, undefined, propsWithAppGroup);

      expect(modResults['com.apple.security.application-groups']).toEqual(['group.com.example.app']);
    });

    it('appends new group id while preserving existing ones', () => {
      const modResults: Record<string, unknown> = {
        'com.apple.security.application-groups': ['group.other.app'],
      };
      mockWithEntitlementsPlist.mockImplementationOnce((config, callback) => {
        callback({ ios: { bundleIdentifier: 'com.example.app' }, modResults });
        return config;
      });

      withCIOIos(mockConfig, undefined, propsWithAppGroup);

      expect(modResults['com.apple.security.application-groups']).toEqual([
        'group.other.app',
        'group.com.example.app',
      ]);
    });

    it('does not call withEntitlementsPlist when push is not configured', () => {
      withCIOIos(mockConfig, undefined, { iosPath: '/test/ios' });

      expect(mockWithEntitlementsPlist).not.toHaveBeenCalled();
    });
  });

  describe('geofence-only (no push, no config)', () => {
    const geofence: CustomerIOPluginGeofenceOptions = { enabled: true };

    it('turns geofence on and injects the AppDelegate bootstrap when geofence.enabled', () => {
      withCIOIos(mockConfig, undefined, undefined, undefined, geofence);

      expect(mockWithCIOIosSwift).not.toHaveBeenCalled();
      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ geofenceEnabled: true })
      );
      expect(mockWithGeofenceAppDelegate).toHaveBeenCalledTimes(1);
    });

    it('does not inject the bootstrap when geofence.enabled is false', () => {
      withCIOIos(mockConfig, undefined, undefined, undefined, { enabled: false });

      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
      expect(mockWithGeofenceAppDelegate).not.toHaveBeenCalled();
    });

    it('combines location and geofence when both are enabled', () => {
      withCIOIos(mockConfig, undefined, undefined, { enabled: true }, geofence);

      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ locationEnabled: true, geofenceEnabled: true })
      );
      expect(mockWithGeofenceAppDelegate).toHaveBeenCalledTimes(1);
    });
  });

  describe('geofence with push', () => {
    it('injects the AppDelegate bootstrap', () => {
      const props: CustomerIOPluginOptionsIOS = {
        iosPath: '/test/ios',
        pushNotification: { provider: 'apn' },
      };

      withCIOIos(mockConfig, undefined, props, undefined, { enabled: true });

      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ geofenceEnabled: true, pushProvider: 'apn' })
      );
      expect(mockWithGeofenceAppDelegate).toHaveBeenCalledTimes(1);
    });
  });

  describe('live activities', () => {
    it('configures SDK 58 Live Activities and the JavaScript routing warning (no push/config)', () => {
      // Live Notifications without push is supported: an app can obtain a device token elsewhere and
      // hand it to Customer.io for backend-driven activities. withCIOIosSwift still configures the
      // native module, while the warning points scene hosts to the supported JavaScript URL hook.
      const props: CustomerIOPluginOptionsIOS = {
        iosPath: '/test/ios',
      };
      (isExpoVersion58OrHigher as jest.Mock).mockReturnValue(true);

      withCIOIos(mockConfig, undefined, props, undefined, undefined, { enabled: true });

      expect(mockWithCIOIosSwift).toHaveBeenCalledTimes(1);
      expect(mockWithLiveActivityInfoPlist).toHaveBeenCalledTimes(1);
      expect(mockWithCioLiveActivityWidgetXcodeProject).toHaveBeenCalledTimes(1);
      expect(mockWithLiveActivityUrlRoutingWarning).toHaveBeenCalledWith(
        mockConfig
      );
      expect(mockWithCioNotificationsXcodeProject).not.toHaveBeenCalled();
      expect(mockWithGeofenceAppDelegate).not.toHaveBeenCalled();
      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ liveActivitiesEnabled: true })
      );
    });

    it('turns Live Activities on alongside push when both are enabled', () => {
      const props: CustomerIOPluginOptionsIOS = {
        iosPath: '/test/ios',
        pushNotification: { provider: 'apn' },
      };

      withCIOIos(mockConfig, undefined, props, undefined, undefined, { enabled: true });

      expect(mockWithLiveActivityInfoPlist).toHaveBeenCalledTimes(1);
      expect(mockWithCioLiveActivityWidgetXcodeProject).toHaveBeenCalledTimes(1);
      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ liveActivitiesEnabled: true, pushProvider: 'apn' })
      );
    });

    it('does not inject the widget when liveNotifications.enabled is false', () => {
      withCIOIos(
        mockConfig,
        undefined,
        { iosPath: '/test/ios' },
        undefined,
        undefined,
        { enabled: false },
      );

      expect(mockWithLiveActivityInfoPlist).not.toHaveBeenCalled();
      expect(mockWithCioLiveActivityWidgetXcodeProject).not.toHaveBeenCalled();
      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
      expect(mockWithCioLiveActivityDisableGuard).toHaveBeenCalledWith(
        mockConfig
      );
    });

    // app.json is untyped, so `ios` being required in CustomerIOPluginOptions doesn't stop an app
    // from omitting it. Gating the widget on its presence turned the module on but skipped the plist
    // key and the target, so nothing could start or render an activity — silently. Location and
    // geofence already work without an `ios` block; this keeps Live Notifications consistent with them.
    it('injects the widget and Info.plist when there is no ios props block at all', () => {
      withCIOIos(mockConfig, undefined, undefined, undefined, undefined, { enabled: true });

      expect(mockWithCIOIosSwift).toHaveBeenCalledTimes(1);
      expect(mockWithLiveActivityInfoPlist).toHaveBeenCalledTimes(1);
      expect(mockWithCioLiveActivityWidgetXcodeProject).toHaveBeenCalledTimes(1);
      expect(mockWithCioPodfile).toHaveBeenCalledWith(
        mockConfig,
        switches({ liveActivitiesEnabled: true })
      );
    });

    it('injects the widget on the auto-init path with no ios props block', () => {
      const sdkConfig = {
        cdpApiKey: 'key',
        liveNotifications: { types: ['io.customer.livenotifications.segments'] },
      };

      withCIOIos(mockConfig, sdkConfig, undefined);

      expect(mockWithCIOIosSwift).toHaveBeenCalledTimes(1);
      expect(mockWithLiveActivityInfoPlist).toHaveBeenCalledTimes(1);
      expect(mockWithCioLiveActivityWidgetXcodeProject).toHaveBeenCalledTimes(1);
    });

    // `enabled: false` is an explicit opt-out, so it has to win over an SDK config that would
    // otherwise imply the feature. Without this an app could not turn the build-time setup off
    // without also deleting its type list.
    it('treats enabled:false as a kill switch over config.liveNotifications', () => {
      const sdkConfig = {
        cdpApiKey: 'key',
        liveNotifications: { types: ['io.customer.livenotifications.segments'] },
      };

      withCIOIos(mockConfig, sdkConfig, { iosPath: '/test/ios' }, undefined, undefined, {
        enabled: false,
      });

      expect(mockWithLiveActivityInfoPlist).not.toHaveBeenCalled();
      expect(mockWithCioLiveActivityWidgetXcodeProject).not.toHaveBeenCalled();
      expect(mockWithCioPodfile).toHaveBeenCalledWith(mockConfig, switches());
      expect(mockWithCioLiveActivityDisableGuard).toHaveBeenCalledWith(
        mockConfig
      );
    });
  });
});

describe('ios.useFrameworks', () => {
  const config = { name: 'Test App', slug: 'test-app', sdkVersion: '58.0.0' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('says it no longer has any effect when set', () => {
    withCIOIos(config, undefined, { iosPath: '/test/ios', useFrameworks: 'static' });

    expect(mockWithUseFrameworksDeprecationWarning).toHaveBeenCalledTimes(1);
  });

  it('says nothing when it is not set', () => {
    withCIOIos(config, undefined, { iosPath: '/test/ios' });

    expect(mockWithUseFrameworksDeprecationWarning).not.toHaveBeenCalled();
  });
});

describe('React Native Firebase warning for the fcm provider', () => {
  const config = { name: 'Test App', slug: 'test-app', sdkVersion: '55.0.0' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // customerio-reactnative adds FirebaseMessaging only for `fcm`.
  it('checks for React Native Firebase when customerio-reactnative adds FirebaseMessaging', () => {
    withCIOIos(config, undefined, { iosPath: '/test/ios', pushNotification: { provider: 'fcm' } });

    expect(mockWithReactNativeFirebaseWarning).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the app brings Firebase', { provider: 'fcm' as const, useFirebaseFromApp: true }],
    ['the provider is apn', { provider: 'apn' as const }],
  ])('does not check when %s', (_case, pushNotification) => {
    withCIOIos(config, undefined, { iosPath: '/test/ios', pushNotification });

    expect(mockWithReactNativeFirebaseWarning).not.toHaveBeenCalled();
  });

  it('says useFirebaseFromApp has no effect with the apn provider', () => {
    withCIOIos(
      config,
      undefined,
      { iosPath: '/test/ios', pushNotification: { provider: 'apn', useFirebaseFromApp: true } }
    );

    expect(logger.warn).toHaveBeenCalledWith(
      'ios.pushNotification.useFirebaseFromApp only applies to the fcm provider, so it has no effect here.'
    );
  });
});

describe('NSE apiHost with automatic initialization', () => {
  it('passes the derived key and region along with a pushNotification.apiHost to NSE generation', () => {
    withCIOIos(
      { name: 'Test App', slug: 'test-app', sdkVersion: '54.0.0' },
      { cdpApiKey: 'pk_eu_test' },
      { iosPath: 'ios', pushNotification: { apiHost: 'proxy.example.com/$&' } }
    );
    expect(mockWithCioNotificationsXcodeProject).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pushNotification: expect.objectContaining({
        apiHost: 'proxy.example.com/$&',
        env: { cdpApiKey: 'pk_eu_test', region: 'EU' },
      }) })
    );
  });
});


describe('NSE explicit env overrides', () => {
  it('keeps an explicit env key over automatic initialization', () => {
    withCIOIos(
      { name: 'Test App', slug: 'test-app', sdkVersion: '54.0.0' },
      { cdpApiKey: 'pk_us_app' },
      { iosPath: 'ios', pushNotification: { apiHost: 'proxy.example.com', env: { cdpApiKey: 'pk_eu_extension' } } }
    );
    expect(mockWithCioNotificationsXcodeProject).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pushNotification: expect.objectContaining({
        apiHost: 'proxy.example.com',
        env: { cdpApiKey: 'pk_eu_extension' },
      }) })
    );
  });
});


describe('NSE apiHost with JavaScript initialization', () => {
  it('keeps the required NSE key separate from the custom host', () => {
    withCIOIos(
      { name: 'Test App', slug: 'test-app', sdkVersion: '54.0.0' },
      undefined,
      { iosPath: 'ios', pushNotification: {
        apiHost: 'proxy.example.com/$&',
        env: { cdpApiKey: 'pk_eu_extension', region: 'EU' },
      } }
    );
    expect(mockWithCioNotificationsXcodeProject).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pushNotification: expect.objectContaining({
        apiHost: 'proxy.example.com/$&',
        env: { cdpApiKey: 'pk_eu_extension', region: 'EU' },
      }) })
    );
  });
});

describe('NSE apiHost falls back to config.apiHost', () => {
  it('passes config.apiHost to NSE generation when pushNotification.apiHost is not set', () => {
    withCIOIos(
      { name: 'Test App', slug: 'test-app', sdkVersion: '54.0.0' },
      { cdpApiKey: 'pk_us_test', apiHost: 'proxy.example.com/v1' },
      { iosPath: 'ios', pushNotification: {} }
    );
    expect(mockWithCioNotificationsXcodeProject).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pushNotification: expect.objectContaining({
        apiHost: 'proxy.example.com/v1',
      }) })
    );
  });
});

describe('push carousels', () => {
  const config: ExpoConfig = { name: 'Test App', slug: 'test-app', sdkVersion: '53.0.0' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('adds the carousel extension when carousels are enabled', () => {
    const props: CustomerIOPluginOptionsIOS = {
      iosPath: 'ios',
      pushNotification: { appGroupId: 'group.com.test.app.cio', carousel: { enabled: true } },
    };

    withCIOIos(config, undefined, props);

    expect(mockWithCioPushCarousel).toHaveBeenCalledWith(config, props);
    expect(mockWithCioPushCarouselDisableGuard).not.toHaveBeenCalled();
  });

  it.each([
    ['carousels are off', { iosPath: 'ios', pushNotification: {} }],
    ['push is removed', { iosPath: 'ios' }],
  ])('guards against a leftover carousel extension when %s', (_case, props) => {
    withCIOIos(config, undefined, props as CustomerIOPluginOptionsIOS);

    expect(mockWithCioPushCarousel).not.toHaveBeenCalled();
    expect(mockWithCioPushCarouselDisableGuard).toHaveBeenCalledWith(config);
  });
});
