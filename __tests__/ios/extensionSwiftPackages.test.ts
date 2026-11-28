import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Runs the mod callback against the parsed fixture held in `mockProject`, rooted in a temp project.
let mockProject: any;
let mockProjectRoot: string;
jest.mock('@expo/config-plugins', () => ({
  withXcodeProject: (
    config: Record<string, unknown>,
    callback: (c: Record<string, unknown>) => unknown
  ) =>
    callback({
      ...config,
      modResults: mockProject,
      modRequest: {
        projectName: 'ExpoTestbed',
        platformProjectRoot: path.join(mockProjectRoot, 'ios'),
        projectRoot: mockProjectRoot,
      },
    }),
}));
jest.mock('../../plugin/src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import {
  addLiveActivityWidgetToXcodeProject,
  withCioLiveActivityWidgetXcodeProject,
} from '../../plugin/src/ios/withCioLiveActivityWidgetXcodeProject';
import { withCioNotificationsXcodeProject } from '../../plugin/src/ios/withNotificationsXcodeProject';
import {
  withCioFirebaseMessaging,
  withoutCioFirebaseMessaging,
} from '../../plugin/src/ios/withXcodeProject';
import { logger } from '../../plugin/src/utils/logger';
import { getFixturePath } from '../utils';

const config = {
  name: 'Test App',
  slug: 'test-app',
  version: '1.0.0',
  sdkVersion: '58.0.0',
  ios: { bundleIdentifier: 'com.test.app' },
} as ExpoConfig;

const tempRoots: string[] = [];

const setUpProject = (fixture: string, nativeVersion: string | undefined = '= 5.3.1') => {
  mockProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-ext-spm-'));
  tempRoots.push(mockProjectRoot);
  fs.mkdirSync(path.join(mockProjectRoot, 'ios'));
  setNativeVersion(nativeVersion);
  mockProject = xcode.project(getFixturePath('ios/pbxproj', fixture));
  mockProject.parseSync();
};

const setNativeVersion = (nativeVersion: string | undefined) => {
  const dir = path.join(mockProjectRoot, 'node_modules', 'customerio-reactnative');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'customerio-reactnative', version: '8.0.0', cioNativeiOSSdkVersion: nativeVersion })
  );
};

const objectsOf = (isa: string): [string, any][] =>
  Object.entries(mockProject.hash.project.objects[isa] ?? {}).filter(([key]) => !key.endsWith('_comment')) as [
    string,
    any,
  ][];

const targetEntry = (name: string) =>
  objectsOf('PBXNativeTarget').find(([, t]) => String(t.name).replace(/"/g, '') === name);

/** Swift package products linked into the target, with the requirement of their package. */
const swiftPackageLinks = (targetName: string) => {
  const objects = mockProject.hash.project.objects;
  const [, target] = targetEntry(targetName)!;
  const phase = target.buildPhases
    .map((entry: { value: string }) => objects.PBXFrameworksBuildPhase?.[entry.value])
    .find(Boolean);
  return phase.files
    .map((entry: { value: string }) => objects.PBXBuildFile[entry.value])
    .filter((file: { productRef?: string }) => file.productRef)
    .map((file: { productRef: string }) => {
      const dependency = objects.XCSwiftPackageProductDependency[file.productRef];
      const reference = objects.XCRemoteSwiftPackageReference[dependency.package];
      const { version, minimumVersion, maximumVersion } = reference.requirement;
      return `${dependency.productName} @ ${version ?? `${minimumVersion}..<${maximumVersion}`}`;
    });
};

const buildSetting = (targetName: string, key: string) =>
  objectsOf('XCBuildConfiguration')
    .filter(([, c]) => String(c.buildSettings?.PRODUCT_NAME).replace(/"/g, '') === targetName)
    .map(([, c]) => c.buildSettings[key]);

const runWidgetMod = () =>
  withCioLiveActivityWidgetXcodeProject(config, {
    props: { iosPath: path.join(mockProjectRoot, 'ios') },
    liveNotifications: { types: [] },
  }) as unknown as Promise<unknown>;

const runNseMod = (provider: 'apn' | 'fcm', useRichPush = true) =>
  withCioNotificationsXcodeProject(config, {
    iosPath: path.join(mockProjectRoot, 'ios'),
    pushNotification: {
      provider,
      useRichPush,
      env: { cdpApiKey: 'test_key', region: 'us' },
    },
  }) as unknown as Promise<unknown>;

afterAll(() => {
  tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true }));
});

beforeEach(() => jest.clearAllMocks());

describe('Live Activity widget Swift package', () => {
  it('links the Live Activity products into a new widget target at the installed SDK version', async () => {
    setUpProject('vanilla.pbxproj');

    await runWidgetMod();

    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 5.3.1',
      'LiveActivities_Templates @ 5.3.1',
    ]);
  });

  // A widget an earlier plugin version generated linked Customer.io pods. The upgrade adds the Swift
  // package to that same target and leaves what the app changed on it alone.
  it('adds the package to a widget target an earlier plugin version created, keeping its settings', async () => {
    setUpProject('vanilla.pbxproj');
    addLiveActivityWidgetToXcodeProject(mockProject, {
      bundleIdentifier: 'com.test.app',
      iosDeploymentTarget: '16.2',
    });
    const [uuid] = targetEntry('CIOLiveActivityWidget')!;
    objectsOf('XCBuildConfiguration')
      .filter(([, c]) => String(c.buildSettings?.PRODUCT_NAME).includes('CIOLiveActivityWidget'))
      .forEach(([, c]) => (c.buildSettings.DEVELOPMENT_TEAM = 'CUSTOMER123'));

    await runWidgetMod();

    expect(targetEntry('CIOLiveActivityWidget')![0]).toBe(uuid);
    expect(buildSetting('CIOLiveActivityWidget', 'DEVELOPMENT_TEAM')).toEqual(['CUSTOMER123', 'CUSTOMER123']);
    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 5.3.1',
      'LiveActivities_Templates @ 5.3.1',
    ]);
  });

  it('follows a changed SDK pin on the next prebuild without linking anything twice', async () => {
    setUpProject('vanilla.pbxproj');
    await runWidgetMod();

    setNativeVersion('= 5.3.2');
    await runWidgetMod();

    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 5.3.2',
      'LiveActivities_Templates @ 5.3.2',
    ]);
    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(1);
  });

  it('fails the prebuild when the installed SDK has no exact native version', async () => {
    setUpProject('vanilla.pbxproj', '~> 5.3');

    await expect(runWidgetMod()).rejects.toThrow(
      'expected "cioNativeiOSSdkVersion" to be an exact version'
    );
  });
});

describe('Notification Service Extension Swift package', () => {
  it('links the provider\'s push module into a new extension target', async () => {
    setUpProject('vanilla.pbxproj');

    await runNseMod('apn');

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushAPN @ 5.3.1']);
  });

  it('adds the package to an extension an earlier plugin version created, keeping its settings', async () => {
    setUpProject('with_existing_nse.pbxproj');
    const [uuid] = targetEntry('NotificationService')!;
    // The fixture keeps the quoted name the `xcode` library writes for a new target. A 4.x project
    // has been through `pod install`, which rewrites it unquoted.
    const targets = mockProject.hash.project.objects.PBXNativeTarget;
    targets[uuid].name = 'NotificationService';
    targets[`${uuid}_comment`] = 'NotificationService';
    const teamBefore = buildSetting('NotificationService', 'DEVELOPMENT_TEAM');

    await runNseMod('fcm');

    expect(targetEntry('NotificationService')![0]).toBe(uuid);
    expect(buildSetting('NotificationService', 'DEVELOPMENT_TEAM')).toEqual(teamBefore);
    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.3.1']);
    expect(logger.error).not.toHaveBeenCalled();
  });

  // Only a clean prebuild removes a generated extension. 4.x left its pods, so it kept building; the
  // push module its source imports stays linked for the same reason.
  it('keeps an extension from an earlier prebuild building when useRichPush is turned off', async () => {
    setUpProject('with_existing_nse.pbxproj');
    const [uuid] = targetEntry('NotificationService')!;
    const targets = mockProject.hash.project.objects.PBXNativeTarget;
    targets[uuid].name = 'NotificationService';
    targets[`${uuid}_comment`] = 'NotificationService';
    const nseDir = path.join(mockProjectRoot, 'ios', 'NotificationService');
    fs.mkdirSync(nseDir);
    fs.writeFileSync(path.join(nseDir, 'NotificationService.swift'), 'import Foundation\nimport CioMessagingPushFCM\n');

    await runNseMod('apn', false);

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.3.1']);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('npx expo prebuild --clean'));
  });

  // The extension's files are generated once; a later provider change doesn't reach them.
  it('links the module an existing extension imports when the provider changed, and says to regenerate it', async () => {
    setUpProject('vanilla.pbxproj');
    await runNseMod('fcm');
    const nseSource = path.join(mockProjectRoot, 'ios', 'NotificationService', 'NotificationService.swift');
    fs.writeFileSync(nseSource, 'import Foundation\n  import CioMessagingPushFCM // rich push\n');
    jest.clearAllMocks();

    await runNseMod('apn');

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.3.1']);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('the push provider is now apn, but the extension was generated for fcm')
    );
  });

  it('recognises an extension whose target name is still quoted, without adding a second one', async () => {
    setUpProject('with_existing_nse.pbxproj');

    await runNseMod('fcm');

    expect(objectsOf('PBXNativeTarget').filter(([, t]) => String(t.name).replace(/"/g, '') === 'NotificationService'))
      .toHaveLength(1);
    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.3.1']);
  });

  it('adds nothing when useRichPush is off and there is no extension', async () => {
    setUpProject('vanilla.pbxproj');

    await runNseMod('apn', false);

    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(0);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('shares the widget\'s package reference', async () => {
    setUpProject('vanilla.pbxproj');

    await runNseMod('apn');
    await runWidgetMod();

    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(1);
  });
});

describe('App target Firebase', () => {
  const firebaseLinks = () =>
    swiftPackageLinks('ExpoTestbed').filter((link: string) => link.startsWith('Firebase'));

  it('links FirebaseMessaging when the plugin owns Firebase, and takes it out when it stops', async () => {
    setUpProject('vanilla.pbxproj');

    await (withCioFirebaseMessaging(config) as unknown as Promise<unknown>);
    expect(firebaseLinks()).toEqual(['FirebaseMessaging @ 8.7.0..<14.0.0']);
    expect(logger.warn).not.toHaveBeenCalled();

    await (withoutCioFirebaseMessaging(config) as unknown as Promise<unknown>);
    expect(firebaseLinks()).toEqual([]);
    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(0);
  });

  it('says to set useFirebaseFromApp when React Native Firebase is installed', async () => {
    setUpProject('vanilla.pbxproj');
    const rnfb = path.join(mockProjectRoot, 'node_modules', '@react-native-firebase', 'app');
    fs.mkdirSync(rnfb, { recursive: true });
    fs.writeFileSync(path.join(rnfb, 'package.json'), '{"name":"@react-native-firebase/app"}');

    await (withCioFirebaseMessaging(config) as unknown as Promise<unknown>);

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('useFirebaseFromApp to true'));
  });
});
