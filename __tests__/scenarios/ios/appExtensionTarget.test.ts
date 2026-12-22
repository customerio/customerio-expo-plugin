// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import { addLiveActivityWidgetToXcodeProject } from '../../../plugin/src/ios/withCioLiveActivityWidgetXcodeProject';
import { addPushCarouselExtensionToXcodeProject } from '../../../plugin/src/ios/withCioPushCarouselXcodeProject';
import { addNotificationServiceExtensionToXcodeProject } from '../../../plugin/src/ios/withNotificationsXcodeProject';
import { getFixturePath } from '../../utils';

type Project = ReturnType<typeof xcode.project>;

const BUNDLE_ID = 'io.customer.testbed.expo';

// Each generator that registers an extension target, called without `appleTeamId`.
const generators: [string, (project: Project) => void][] = [
  [
    'NotificationService',
    (project) =>
      addNotificationServiceExtensionToXcodeProject(project, {
        bundleIdentifier: BUNDLE_ID,
      }),
  ],
  [
    'CIOLiveActivityWidget',
    (project) =>
      addLiveActivityWidgetToXcodeProject(project, {
        bundleIdentifier: BUNDLE_ID,
      }),
  ],
  [
    'CIOPushCarouselExtension',
    (project) =>
      addPushCarouselExtensionToXcodeProject(project, {
        bundleIdentifier: `${BUNDLE_ID}.CIOPushCarouselExtension`,
      }),
  ],
];

describe('ios scenarios — extension targets without appleTeamId', () => {
  // Expo writes the app's own team (`ios.appleTeamId`) onto the host target; an extension added
  // without a team must neither replace it nor write the string "undefined" anywhere.
  it.each(generators)('%s leaves signing to the app', (_name, addTarget) => {
    const project = xcode.project(
      getFixturePath('ios/pbxproj', 'vanilla.pbxproj')
    );
    project.parseSync();
    project.addTargetAttribute('DevelopmentTeam', 'HOSTTEAM1');

    addTarget(project);

    const written = project.writeSync() as string;
    expect(written).not.toMatch(/DEVELOPMENT_TEAM|DevelopmentTeam = undefined/);
    expect(written.match(/DevelopmentTeam = HOSTTEAM1;/g)).toHaveLength(1);
  });
});

describe.each(generators)('ios scenarios — %s in an app with its own Copy Files phase', (name, addTarget) => {
  // node-xcode embeds a new extension in the project's first phase named "Copy Files", whatever it copies.
  it.each([
    ['into Frameworks', 'frameworks', undefined, 0],
    ['into a PlugIns subfolder', 'app_extension', '"Vendor"', 0],
    ['into PlugIns on install builds only', 'app_extension', undefined, 1],
  ])("is embedded in the app's PlugIns folder when that phase copies %s", (_case, folderType, subfolder, installOnly) => {
    const project = xcode.project(getFixturePath('ios/pbxproj', 'vanilla.pbxproj'));
    project.parseSync();
    const app = project.getFirstTarget();
    const own = project.addBuildPhase([], 'PBXCopyFilesBuildPhase', 'Copy Files', app.uuid, folderType, subfolder);
    own.buildPhase.runOnlyForDeploymentPostprocessing = installOnly;

    addTarget(project);

    expect(own.buildPhase.files).toEqual([]);
    const objects = project.hash.project.objects;
    const added = app.firstTarget.buildPhases
      .filter(({ value }: { value: string }) => value !== own.uuid)
      .map(({ value }: { value: string }) => objects.PBXCopyFilesBuildPhase[value])
      .filter(Boolean);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      dstPath: '""',
      dstSubfolderSpec: 13,
      runOnlyForDeploymentPostprocessing: 0,
      files: [{ comment: `${name}.appex in Copy Files` }],
    });
  });
});
