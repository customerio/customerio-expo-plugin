import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Runs the mod callbacks against the parsed project held in `mockProject`, rooted in a temp project.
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
import { withCioPushCarousel } from '../../plugin/src/ios/withCioPushCarouselXcodeProject';
import { withCioNotificationsXcodeProject } from '../../plugin/src/ios/withNotificationsXcodeProject';
import type { CustomerIOPluginOptionsIOS } from '../../plugin/src/types/cio-types';
import { getFixturePath } from '../utils';

const TARGET = 'CIOPushCarouselExtension';
const APP_GROUP = 'group.com.test.app.cio';

const config = {
  name: 'Test App',
  slug: 'test-app',
  version: '1.2.3',
  sdkVersion: '58.0.0',
  ios: { bundleIdentifier: 'com.test.app', buildNumber: '42' },
} as ExpoConfig;

const props: CustomerIOPluginOptionsIOS = {
  iosPath: 'ios',
  pushNotification: {
    provider: 'apn',
    useRichPush: true,
    appGroupId: APP_GROUP,
    carousel: { enabled: true },
    env: { cdpApiKey: 'test_key', region: 'us' },
  },
};

const tempRoots: string[] = [];

const setUpProject = (fixture: string) => {
  mockProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-carousel-'));
  tempRoots.push(mockProjectRoot);
  fs.mkdirSync(path.join(mockProjectRoot, 'ios'));
  const rnDir = path.join(mockProjectRoot, 'node_modules', 'customerio-reactnative');
  fs.mkdirSync(rnDir, { recursive: true });
  fs.writeFileSync(
    path.join(rnDir, 'package.json'),
    JSON.stringify({ name: 'customerio-reactnative', version: '8.2.0', cioNativeiOSSdkVersion: '= 5.7.0' })
  );
  mockProject = xcode.project(getFixturePath('ios/pbxproj', fixture));
  mockProject.parseSync();
};

/**
 * Runs the real carousel and NotificationService mods in the order a prebuild does: the plugin adds
 * the carousel's mod after NotificationService's, and Expo runs the last mod added first.
 */
const prebuild = async () => {
  await (withCioPushCarousel(config, props) as unknown as Promise<unknown>);
  await (withCioNotificationsXcodeProject(config, props) as unknown as Promise<unknown>);
};

/** Writes the project to disk and parses it again, so the next run sees the names node-xcode wrote. */
const writeAndReopen = (): string => {
  const file = path.join(mockProjectRoot, 'ios', 'project.pbxproj');
  const written = mockProject.writeSync() as string;
  fs.writeFileSync(file, written);
  mockProject = xcode.project(file);
  mockProject.parseSync();
  return written;
};

const unquote = (value: unknown) => String(value ?? '').replace(/^"|"$/g, '');

const objectsOf = (isa: string): [string, any][] =>
  Object.entries(mockProject.hash.project.objects[isa] ?? {}).filter(([key]) => !key.endsWith('_comment')) as [
    string,
    any,
  ][];

const targetNames = () => objectsOf('PBXNativeTarget').map(([, target]) => unquote(target.name));

const targetNamed = (name: string) => {
  const [entry] = objectsOf('PBXNativeTarget').filter(([, target]) => unquote(target.name) === name);
  return entry[1];
};

/** Build files and file references a target compiles. */
const compiledBy = (targetName: string) => {
  const objects = mockProject.hash.project.objects;
  const phase = targetNamed(targetName)
    .buildPhases.map((entry: { value: string }) => objects.PBXSourcesBuildPhase?.[entry.value])
    .find(Boolean);
  return phase.files.map((entry: { value: string }) => {
    const fileRef = objects.PBXBuildFile[entry.value].fileRef;
    return { buildFile: entry.value, fileRef, path: unquote(objects.PBXFileReference[fileRef].path) };
  });
};

/** Swift package products a target links, from its Frameworks phase. */
const linkedProducts = (targetName: string): string[] => {
  const objects = mockProject.hash.project.objects;
  const phase = targetNamed(targetName)
    .buildPhases.map((entry: { value: string }) => objects.PBXFrameworksBuildPhase?.[entry.value])
    .find(Boolean);
  return phase.files
    .map((entry: { value: string }) => objects.PBXBuildFile[entry.value])
    .filter((file: { productRef?: string }) => file.productRef)
    .map((file: { productRef: string }) => {
      const dependency = objects.XCSwiftPackageProductDependency[file.productRef];
      const reference = objects.XCRemoteSwiftPackageReference[dependency.package];
      return `${unquote(dependency.productName)} @ ${reference.requirement.minimumVersion}`;
    });
};

/** Paths of the files a target's Copy Files phases put straight in its PlugIns folder on every build. */
const plugInsOf = (targetName: string): string[] => {
  const objects = mockProject.hash.project.objects;
  return targetNamed(targetName)
    .buildPhases.map((entry: { value: string }) => objects.PBXCopyFilesBuildPhase?.[entry.value])
    .filter(
      (phase: any) =>
        phase?.dstSubfolderSpec === 13 && unquote(phase.dstPath) === '' && phase.runOnlyForDeploymentPostprocessing === 0
    )
    .flatMap((phase: { files: { value: string }[] }) => phase.files)
    .map((entry: { value: string }) => unquote(objects.PBXFileReference[objects.PBXBuildFile[entry.value].fileRef].path));
};

/** Build settings of each of a target's configurations. */
const buildSettingsOf = (targetName: string): Record<string, unknown>[] => {
  const objects = mockProject.hash.project.objects;
  const list = objects.XCConfigurationList[targetNamed(targetName).buildConfigurationList];
  return list.buildConfigurations.map(
    (entry: { value: string }) => objects.XCBuildConfiguration[entry.value].buildSettings
  );
};

const expectNoSharedSources = (targets: string[]) => {
  const compiled = targets.flatMap(compiledBy);
  expect(new Set(compiled.map((file: { buildFile: string }) => file.buildFile)).size).toBe(compiled.length);
  expect(new Set(compiled.map((file: { fileRef: string }) => file.fileRef)).size).toBe(compiled.length);
};

afterAll(() => {
  tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true }));
});

beforeEach(() => jest.clearAllMocks());

describe('push carousel extension, through the real mods', () => {
  it('writes the extension files with the App Group and app version', async () => {
    setUpProject('vanilla.pbxproj');

    await prebuild();

    const dir = path.join(mockProjectRoot, 'ios', TARGET);
    expect(fs.readFileSync(path.join(dir, 'CIOPushCarouselViewController.swift'), 'utf8')).toBe(
      'import CioMessagingPushCarousel\n\n' +
        'class CIOPushCarouselViewController: PushCarouselViewController {\n' +
        `    override var appGroupId: String? { "${APP_GROUP}" }\n` +
        '}\n'
    );
    const plist = fs.readFileSync(path.join(dir, `${TARGET}-Info.plist`), 'utf8');
    expect(plist).toContain('<string>io.customer.push.carousel.v1</string>');
    expect(plist).toContain('<string>$(PRODUCT_MODULE_NAME).CIOPushCarouselViewController</string>');
    expect(plist).toContain('<string>1.2.3</string>');
    expect(plist).toContain('<string>42</string>');
    expect(fs.readFileSync(path.join(dir, `${TARGET}.entitlements`), 'utf8')).toContain(APP_GROUP);
  });

  // Each run starts from the file the previous one wrote, so it sees the quoted names node-xcode writes.
  // Xcode's content extension template names its source NotificationViewController.swift, and node-xcode
  // reuses a file reference with the same path, so the generated file needs a name of its own.
  it("changes nothing on a second prebuild and leaves an existing content extension's source its own", async () => {
    setUpProject('with_existing_content_extension.pbxproj');
    const [existing] = compiledBy('NotificationContent');

    await prebuild();
    const first = writeAndReopen();
    await prebuild();
    const second = writeAndReopen();

    expect(second).toBe(first);
    const targets = ['ExpoTestbed', 'NotificationContent', 'NotificationService', TARGET];
    for (const name of targets) {
      expect(targetNames().filter((target) => target === name)).toHaveLength(1);
    }
    expectNoSharedSources(targets);
    expect(compiledBy('NotificationContent')).toEqual([existing]);
    expect(compiledBy(TARGET).map((file: { path: string }) => file.path)).toEqual([
      'CIOPushCarouselViewController.swift',
    ]);
    expect(linkedProducts(TARGET)).toEqual(['MessagingPushCarousel @ 5.0.0']);
    expect(linkedProducts('NotificationService')).toEqual(['MessagingPushAPN @ 5.0.0']);
    expect(objectsOf('XCRemoteSwiftPackageReference')).toHaveLength(1);
    expect(plugInsOf('ExpoTestbed').sort()).toEqual([
      `${TARGET}.appex`,
      'NotificationContent.appex',
      'NotificationService.appex',
    ]);
  });

  // Expo writes `ios.appleTeamId` to every target on each prebuild, before this mod adds the extension.
  it.each([undefined, 'PLUGINTEAM'])(
    "gives the extension the app's team from ios.appleTeamId when the plugin team is %s",
    async (pluginTeam) => {
      setUpProject('vanilla.pbxproj');

      await (withCioPushCarousel(
        { ...config, ios: { ...config.ios, appleTeamId: 'APPTEAM01' } },
        { ...props, appleTeamId: pluginTeam }
      ) as unknown as Promise<unknown>);

      const settings = buildSettingsOf(TARGET);
      expect(settings.length).toBeGreaterThan(0);
      settings.forEach((buildSettings) => expect(buildSettings.DEVELOPMENT_TEAM).toBe('APPTEAM01'));
    }
  );

  // Expo moves the app target to a changed bundle id on every prebuild. An extension left on the old id
  // can't be embedded, and EAS prepares credentials for the new one. CocoaPods rewrites target names unquoted.
  it.each([
    ['as node-xcode writes it', `"${TARGET}"`],
    ['as CocoaPods rewrites it', TARGET],
  ])(
    "moves an existing extension named %s to the app's new bundle id and team",
    async (_, writtenName) => {
      setUpProject('vanilla.pbxproj');
      await (withCioPushCarousel(config, { ...props, appleTeamId: 'OLDTEAM01' }) as unknown as Promise<unknown>);
      writeAndReopen();
      const [uuid, target] = objectsOf('PBXNativeTarget').find(([, entry]) => unquote(entry.name) === TARGET)!;
      target.name = writtenName;

      await (withCioPushCarousel(
        { ...config, ios: { ...config.ios, bundleIdentifier: 'com.test.app.staging' } },
        { ...props, appleTeamId: 'NEWTEAM01' }
      ) as unknown as Promise<unknown>);

      expect(targetNames().filter((name) => name === TARGET)).toHaveLength(1);
      const settings = buildSettingsOf(TARGET);
      expect(settings.length).toBeGreaterThan(0);
      settings.forEach((buildSettings) => {
        expect(unquote(buildSettings.PRODUCT_BUNDLE_IDENTIFIER)).toBe(`com.test.app.staging.${TARGET}`);
        expect(buildSettings.DEVELOPMENT_TEAM).toBe('NEWTEAM01');
      });
      const attributes = mockProject.getFirstProject().firstProject.attributes.TargetAttributes;
      expect(attributes[uuid].DevelopmentTeam).toBe('NEWTEAM01');
    }
  );

  it('stops the iOS prebuild when ios.bundleIdentifier is missing', async () => {
    setUpProject('vanilla.pbxproj');

    await expect(
      withCioPushCarousel({ ...config, ios: {} }, props) as unknown as Promise<unknown>
    ).rejects.toThrow(/ios\.bundleIdentifier missing/);
  });
});
