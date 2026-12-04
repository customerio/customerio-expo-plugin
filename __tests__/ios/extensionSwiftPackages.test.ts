import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as semver from 'semver';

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
import { addSwiftPackageProducts } from '../../plugin/src/helpers/utils/xcodeSwiftPackages';
import { notificationServiceLacksPushModule } from '../../plugin/src/ios/withCioPodfile';
import { withFirebaseSwiftPackage } from '../../plugin/src/ios/withFirebaseSwiftPackage';
import { withCioNotificationsXcodeProject } from '../../plugin/src/ios/withNotificationsXcodeProject';
import type { CustomerIOPluginPushNotificationOptions } from '../../plugin/src/types/cio-types';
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

const describeRequirement = (requirement: Record<string, string>) => {
  switch (requirement.kind) {
    case 'exactVersion':
      return requirement.version;
    case 'upToNextMajorVersion':
      return `${requirement.minimumVersion} up to next major`;
    default:
      return `${requirement.minimumVersion}..<${requirement.maximumVersion}`;
  }
};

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
      return `${dependency.productName} @ ${describeRequirement(reference.requirement)}`;
    });
};

// The fixture keeps the quoted name the `xcode` library writes for a new target. A project that has been
// through `pod install` has it unquoted.
const unquoteNseTargetName = () => {
  const [uuid] = targetEntry('NotificationService')!;
  const targets = mockProject.hash.project.objects.PBXNativeTarget;
  targets[uuid].name = 'NotificationService';
  targets[`${uuid}_comment`] = 'NotificationService';
  return uuid;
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
      'LiveActivities_Attributes @ 5.0.0 up to next major',
      'LiveActivities_Templates @ 5.0.0 up to next major',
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
      'LiveActivities_Attributes @ 5.0.0 up to next major',
      'LiveActivities_Templates @ 5.0.0 up to next major',
    ]);
  });

  // A committed ios/ project isn't prebuilt again when customerio-reactnative moves its pin. The
  // extensions must still resolve next to the pod's new exact version, in one Swift package graph.
  it('keeps resolving when customerio-reactnative moves to another pin of the same major, untouched', async () => {
    setUpProject('vanilla.pbxproj');
    await runWidgetMod();
    const committed = mockProject.writeSync();

    setNativeVersion('= 5.3.2');
    const [[, reference]] = objectsOf('XCRemoteSwiftPackageReference');
    const { minimumVersion } = reference.requirement;
    expect(semver.satisfies('5.3.2', `>=${minimumVersion} <${semver.major(minimumVersion) + 1}.0.0`)).toBe(true);

    // And prebuilding again changes nothing until the major does.
    await runWidgetMod();
    expect(mockProject.writeSync()).toBe(committed);
    setNativeVersion('= 6.0.0');
    await runWidgetMod();
    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 6.0.0 up to next major',
      'LiveActivities_Templates @ 6.0.0 up to next major',
    ]);
    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(1);
  });

  // Projects an earlier 5.x prebuild generated pinned the extensions exactly.
  it('moves an exact customerio-ios reference to the range', async () => {
    setUpProject('vanilla.pbxproj');
    await runWidgetMod();
    const [[uuid]] = objectsOf('XCRemoteSwiftPackageReference');
    mockProject.hash.project.objects.XCRemoteSwiftPackageReference[uuid].requirement = {
      kind: 'exactVersion',
      version: '5.3.1',
    };

    await runWidgetMod();

    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 5.0.0 up to next major',
      'LiveActivities_Templates @ 5.0.0 up to next major',
    ]);
  });

  it('starts the range at a prerelease pin, which a range from X.0.0 would not admit', async () => {
    setUpProject('vanilla.pbxproj', '= 6.0.0-beta.1');

    await runWidgetMod();

    expect(swiftPackageLinks('CIOLiveActivityWidget')).toEqual([
      'LiveActivities_Attributes @ 6.0.0-beta.1 up to next major',
      'LiveActivities_Templates @ 6.0.0-beta.1 up to next major',
    ]);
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

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushAPN @ 5.0.0 up to next major']);
  });

  it('adds the package to an extension an earlier plugin version created, keeping its settings', async () => {
    setUpProject('with_existing_nse.pbxproj');
    const uuid = unquoteNseTargetName();
    const teamBefore = buildSetting('NotificationService', 'DEVELOPMENT_TEAM');

    await runNseMod('fcm');

    expect(targetEntry('NotificationService')![0]).toBe(uuid);
    expect(buildSetting('NotificationService', 'DEVELOPMENT_TEAM')).toEqual(teamBefore);
    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.0.0 up to next major']);
    expect(logger.error).not.toHaveBeenCalled();
  });

  // Only a clean prebuild removes a generated extension. 4.x left its pods, so it kept building; the
  // push module its source imports stays linked for the same reason.
  it('keeps an extension from an earlier prebuild building when useRichPush is turned off', async () => {
    setUpProject('with_existing_nse.pbxproj');
    unquoteNseTargetName();
    const nseDir = path.join(mockProjectRoot, 'ios', 'NotificationService');
    fs.mkdirSync(nseDir);
    fs.writeFileSync(path.join(nseDir, 'NotificationService.swift'), 'import Foundation\nimport CioMessagingPushFCM\n');

    await runNseMod('apn', false);

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.0.0 up to next major']);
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

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.0.0 up to next major']);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('the push provider is now apn, but the extension was generated for fcm')
    );
  });

  it('recognises an extension whose target name is still quoted, without adding a second one', async () => {
    setUpProject('with_existing_nse.pbxproj');

    await runNseMod('fcm');

    expect(objectsOf('PBXNativeTarget').filter(([, t]) => String(t.name).replace(/"/g, '') === 'NotificationService'))
      .toHaveLength(1);
    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.0.0 up to next major']);
  });

  // The Podfile mod runs after this one and drops a 4.x extension's pods; a link failure that was only
  // logged left a prebuild that reported success for an extension that can't compile.
  it('fails the prebuild when the extension can\'t be linked', async () => {
    setUpProject('vanilla.pbxproj', '~> 5.3');

    await expect(runNseMod('apn')).rejects.toThrow(
      /Adding the Customer.io Notification Service Extension failed: .*exact version/
    );
  });

  // A 4.x project whose extension source moved: its Podfile block still names the provider.
  it("takes the provider from the 4.x Podfile when the extension's source moved and useRichPush is off", async () => {
    setUpProject('with_existing_nse.pbxproj');
    unquoteNseTargetName();
    fs.writeFileSync(
      path.join(mockProjectRoot, 'ios', 'Podfile'),
      "# --- CustomerIO Notification START ---\ntarget 'NotificationService' do\n" +
        "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative'\nend\n" +
        '# --- CustomerIO Notification END ---\n'
    );

    await runNseMod('apn', false);

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushFCM @ 5.0.0 up to next major']);
  });

  // After the first 5.x prebuild the 4.x Podfile block is gone, and the push module the extension links is
  // the only record of what its moved source imports.
  it("keeps the push module an earlier prebuild linked when the extension's source moved", async () => {
    setUpProject('with_existing_nse.pbxproj');
    unquoteNseTargetName();
    const podfile = path.join(mockProjectRoot, 'ios', 'Podfile');
    fs.writeFileSync(
      podfile,
      "# --- CustomerIO Notification START ---\ntarget 'NotificationService' do\n" +
        "  pod 'customerio-reactnative-richpush/apn', :path => '../node_modules/customerio-reactnative'\nend\n" +
        '# --- CustomerIO Notification END ---\n'
    );
    await runNseMod('fcm');
    fs.writeFileSync(podfile, '');
    jest.clearAllMocks();

    await runNseMod('fcm');

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushAPN @ 5.0.0 up to next major']);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('the push provider is now fcm, but the extension was generated for apn')
    );
  });

  // The source the target compiles is the truth, wherever the app moved it, ahead of what is linked.
  it('reads the push module from the extension source the target compiles, after the app renamed it', async () => {
    setUpProject('vanilla.pbxproj');
    await runNseMod('apn');
    const nseDir = path.join(mockProjectRoot, 'ios', 'NotificationService');
    fs.rmSync(path.join(nseDir, 'NotificationService.swift'));
    fs.writeFileSync(path.join(nseDir, 'PushService.swift'), 'import Foundation\nimport CioMessagingPushFCM\n');
    const [[ref, fileRef]] = objectsOf('PBXFileReference').filter(
      ([, f]) => String(f.path).replace(/"/g, '') === 'NotificationService.swift'
    );
    mockProject.hash.project.objects.PBXFileReference[ref] = { ...fileRef, path: 'PushService.swift' };
    jest.clearAllMocks();

    await runNseMod('fcm');

    expect(swiftPackageLinks('NotificationService')).toContain('MessagingPushFCM @ 5.0.0 up to next major');
    expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('the extension was generated for'));
  });

  // With no widget, the extension is the only thing that moves the shared customerio-ios requirement.
  it("moves a retained extension's requirement with the pin when its source moved and useRichPush is off", async () => {
    setUpProject('with_existing_nse.pbxproj');
    unquoteNseTargetName();
    await runNseMod('apn');
    const [[uuid]] = objectsOf('XCRemoteSwiftPackageReference');
    mockProject.hash.project.objects.XCRemoteSwiftPackageReference[uuid].requirement = {
      kind: 'exactVersion',
      version: '5.3.1',
    };
    setNativeVersion('= 6.0.0');

    await runNseMod('apn', false);

    expect(swiftPackageLinks('NotificationService')).toEqual(['MessagingPushAPN @ 6.0.0 up to next major']);
    expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining("can't tell which push module"));
  });

  it("says it can't link an extension whose provider nothing records", async () => {
    setUpProject('with_existing_nse.pbxproj');
    unquoteNseTargetName();

    await runNseMod('apn', false);

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("can't tell which push module"));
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

describe('Podfile decision: keep the 4.x extension pod until the extension is linked', () => {
  it('keeps it while a NotificationService extension links no Customer.io push module', async () => {
    setUpProject('with_existing_nse.pbxproj');
    expect(notificationServiceLacksPushModule(mockProject)).toBe(true);

    await runNseMod('fcm');

    expect(notificationServiceLacksPushModule(mockProject)).toBe(false);
  });

  it('has nothing to keep without a NotificationService extension', () => {
    setUpProject('vanilla.pbxproj');

    expect(notificationServiceLacksPushModule(mockProject)).toBe(false);
  });
});

describe('App target Firebase Swift package', () => {
  const runFirebaseMod = (pushNotification?: CustomerIOPluginPushNotificationOptions) =>
    withFirebaseSwiftPackage(config, { iosPath: path.join(mockProjectRoot, 'ios'), pushNotification }) as unknown as Promise<unknown>;

  // An in-place prebuild of a committed ios/ after the app switches to its own Firebase.
  it('links FirebaseMessaging while the plugin owns Firebase, and takes it out once the app brings its own', async () => {
    setUpProject('with_existing_nse.pbxproj');

    await runFirebaseMod({ provider: 'fcm' });
    expect(swiftPackageLinks('ExpoTestbed')).toEqual(['FirebaseMessaging @ 13.0.0 up to next major']);

    await runFirebaseMod({ provider: 'fcm', useFirebaseFromApp: true });
    expect(swiftPackageLinks('ExpoTestbed')).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  // React Native Firebase links FirebaseCore from the Firebase reference the project already has, without changing
  // its version, so the reference can ask for another Firebase than React Native Firebase's pods.
  it("warns when it has to keep its Firebase reference because something else links from it", async () => {
    setUpProject('with_existing_nse.pbxproj');
    await runFirebaseMod({ provider: 'fcm' });
    addSwiftPackageProducts(mockProject, {
      targetName: 'ExpoTestbed',
      swiftPackage: { url: 'https://github.com/firebase/firebase-ios-sdk.git', requirement: { kind: 'upToNextMajorVersion', minimumVersion: '13.0.0' } },
      products: ['FirebaseCore'],
    });

    await runFirebaseMod({ provider: 'fcm', useFirebaseFromApp: true });

    expect(swiftPackageLinks('ExpoTestbed')).toEqual(['FirebaseCore @ 13.0.0 up to next major']);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/FirebaseCore.*Package Dependencies/s));
  });
});
