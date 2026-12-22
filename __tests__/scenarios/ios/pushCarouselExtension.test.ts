// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import type { ExpoConfig } from '@expo/config-types';
import {
  addPushCarouselExtensionToXcodeProject,
  withCioPushCarousel,
} from '../../../plugin/src/ios/withCioPushCarouselXcodeProject';
import { getFixturePath } from '../../utils';

const TARGET = 'CIOPushCarouselExtension';
const BUNDLE_ID = 'io.customer.testbed.expo';
const APP_GROUP = 'group.io.customer.testbed.expo.cio';

const loadProject = (name: string) => {
  const project = xcode.project(getFixturePath('ios/pbxproj', name));
  project.parseSync();
  return project;
};

const buildSettingsFor = (
  project: ReturnType<typeof xcode.project>,
  targetName: string
) =>
  Object.values(project.pbxXCBuildConfigurationSection())
    .filter(
      (c): c is { buildSettings: Record<string, unknown> } =>
        typeof c === 'object' &&
        c !== null &&
        (c as { buildSettings?: { PRODUCT_NAME?: string } }).buildSettings
          ?.PRODUCT_NAME === `"${targetName}"`
    )
    .map((c) => c.buildSettings);

const expoConfig = (extra?: ExpoConfig['extra']): ExpoConfig => ({
  name: 'Testbed',
  slug: 'testbed',
  ios: { bundleIdentifier: BUNDLE_ID },
  extra,
});

describe('ios scenarios — addPushCarouselExtensionToXcodeProject', () => {
  it('signs the target with its entitlements, team and a bundle id under the host app', () => {
    const project = loadProject('vanilla.pbxproj');

    addPushCarouselExtensionToXcodeProject(project, {
      appleTeamId: 'TESTTEAM1',
      bundleIdentifier: `${BUNDLE_ID}.${TARGET}`,
    });

    const settings = buildSettingsFor(project, TARGET);
    expect(settings.length).toBeGreaterThan(0);
    for (const buildSettings of settings) {
      expect(buildSettings).toMatchObject({
        CODE_SIGN_ENTITLEMENTS: `${TARGET}/${TARGET}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        DEVELOPMENT_TEAM: 'TESTTEAM1',
        IPHONEOS_DEPLOYMENT_TARGET: '15.1',
        PRODUCT_BUNDLE_IDENTIFIER: `"${BUNDLE_ID}.${TARGET}"`,
        SWIFT_VERSION: '5.0',
      });
    }
  });
});

describe('ios scenarios — withCioPushCarousel', () => {
  it('refuses to configure carousels without an App Group', () => {
    expect(() =>
      withCioPushCarousel(expoConfig(), {
        pushNotification: { carousel: { enabled: true } },
      } as never)
    ).toThrow(/needs ios\.pushNotification\.appGroupId/);
  });

  it("registers the extension and its App Group with EAS Build, keeping the app's own entries", () => {
    const widget = { targetName: 'MyWidget', bundleIdentifier: `${BUNDLE_ID}.MyWidget` };
    const stale = { targetName: TARGET, bundleIdentifier: 'old.id' };
    const config = withCioPushCarousel(
      expoConfig({
        router: { origin: false },
        eas: { projectId: 'abc', build: { experimental: { ios: { appExtensions: [widget, stale] } } } },
      }),
      { pushNotification: { appGroupId: APP_GROUP, carousel: { enabled: true } } } as never
    );

    expect(config.extra).toEqual({
      router: { origin: false },
      eas: {
        projectId: 'abc',
        build: {
          experimental: {
            ios: {
              appExtensions: [
                widget,
                {
                  targetName: TARGET,
                  bundleIdentifier: `${BUNDLE_ID}.${TARGET}`,
                  entitlements: { 'com.apple.security.application-groups': [APP_GROUP] },
                },
              ],
            },
          },
        },
      },
    });
  });

  // An app that enables carousels and prebuilds only Android needs no iOS bundle id yet.
  it('leaves EAS Build alone when ios.bundleIdentifier is missing', () => {
    const config = withCioPushCarousel({ ...expoConfig(), ios: {} }, {
      pushNotification: { appGroupId: APP_GROUP, carousel: { enabled: true } },
    } as never);

    expect(config.extra).toBeUndefined();
  });
});
