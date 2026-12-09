// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import { addLiveActivityWidgetToXcodeProject } from '../../../plugin/src/ios/withCioLiveActivityWidgetXcodeProject';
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
