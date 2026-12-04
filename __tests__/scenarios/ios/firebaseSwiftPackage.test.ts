// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import {
  addFirebaseMessaging,
  addSwiftPackageProducts,
  removePluginFirebaseMessaging,
} from '../../../plugin/src/helpers/utils/xcodeSwiftPackages';
import { getFixturePath } from '../../utils';

type Project = ReturnType<typeof xcode.project>;

const FIREBASE = 'https://github.com/firebase/firebase-ios-sdk.git';

const load = (name: string): Project => {
  const project = xcode.project(getFixturePath('ios/pbxproj', name));
  project.parseSync();
  return project;
};

// Writes the project out and parses it again, so assertions see what Xcode would read.
const reparse = (project: Project): Project => {
  const written = xcode.project('unused');
  written.hash = require('xcode/lib/parser/pbxproj').parse(project.writeSync());
  return written;
};

const section = (project: Project, isa: string) =>
  Object.entries(project.hash.project.objects[isa] ?? {}).filter(
    ([key]) => !key.endsWith('_comment')
  ) as [string, any][];

/** `Product @ repository (requirement)` for each Swift package product the target links. */
const links = (project: Project, targetName: string): string[] => {
  const objects = project.hash.project.objects;
  const [, target] = section(project, 'PBXNativeTarget').find(
    ([, t]) => String(t.name).replace(/"/g, '') === targetName
  )!;
  const phase = target.buildPhases
    .map((entry: { value: string }) => objects.PBXFrameworksBuildPhase?.[entry.value])
    .find(Boolean);
  return phase.files
    .map((entry: { value: string }) => objects.PBXBuildFile[entry.value])
    .filter((file: { productRef?: string }) => file.productRef)
    .map((file: { productRef: string }) => {
      const dependency = objects.XCSwiftPackageProductDependency[file.productRef];
      const reference = objects.XCRemoteSwiftPackageReference[dependency.package];
      const { kind, minimumVersion, version } = reference.requirement;
      return `${dependency.productName} @ ${String(reference.repositoryURL).replace(/"/g, '')} (${kind} ${minimumVersion ?? version})`;
    });
};

/** Firebase added to the app target the way an app adds it in Xcode, pinned to an exact version. */
const addAppFirebase = (project: Project, product: string) => {
  addSwiftPackageProducts(project, {
    targetName: 'ExpoTestbed',
    swiftPackage: { url: FIREBASE, requirement: { kind: 'upToNextMajorVersion', minimumVersion: '13.0.0' } },
    products: [product],
  });
  const [[, reference]] = section(project, 'XCRemoteSwiftPackageReference');
  reference.requirement = { kind: 'exactVersion', version: '13.1.1' };
};

describe('ios scenarios — Firebase Swift package on the app target', () => {
  it('links FirebaseMessaging into the app target, up to the next major from 13.0.0, and nothing into the extension', () => {
    const project = load('with_existing_nse.pbxproj');

    addFirebaseMessaging(project, 'ExpoTestbed');

    const reread = reparse(project);
    expect(links(reread, 'ExpoTestbed')).toEqual([
      `FirebaseMessaging @ ${FIREBASE} (upToNextMajorVersion 13.0.0)`,
    ]);
    expect(links(reread, 'NotificationService')).toEqual([]);
  });

  // A committed ios/ can rename the app target; Expo still names the project's folder and modRequest.projectName after
  // the .xcodeproj, and another target (a unit test target, say) can carry that name.
  it('links into the only app target when it is named differently from the project', () => {
    const project = load('with_existing_nse.pbxproj');
    const target = (name: string) =>
      section(project, 'PBXNativeTarget').find(([, t]) => String(t.name).replace(/"/g, '') === name)![1];
    target('ExpoTestbed').name = 'ClientApp';
    target('NotificationService').name = 'ExpoTestbed';

    addFirebaseMessaging(project, 'ExpoTestbed');

    const reread = reparse(project);
    expect(links(reread, 'ClientApp')).toEqual([`FirebaseMessaging @ ${FIREBASE} (upToNextMajorVersion 13.0.0)`]);
    expect(links(reread, 'ExpoTestbed')).toEqual([]);
  });

  // A committed project whose app already added Firebase's package chose its version.
  it("shares the app's own Firebase reference and keeps its version", () => {
    const project = load('with_existing_nse.pbxproj');
    addAppFirebase(project, 'FirebaseAnalytics');

    addFirebaseMessaging(project, 'ExpoTestbed');

    const reread = reparse(project);
    expect(section(reread, 'XCRemoteSwiftPackageReference')).toHaveLength(1);
    expect(links(reread, 'ExpoTestbed')).toEqual([
      `FirebaseAnalytics @ ${FIREBASE} (exactVersion 13.1.1)`,
      `FirebaseMessaging @ ${FIREBASE} (exactVersion 13.1.1)`,
    ]);
  });

  // So a plugin release that changes the requirement updates a committed project on its next prebuild.
  it('moves its own reference to the current requirement', () => {
    const project = load('with_existing_nse.pbxproj');
    addFirebaseMessaging(project, 'ExpoTestbed');
    const [[, reference]] = section(project, 'XCRemoteSwiftPackageReference');
    reference.requirement = { kind: 'upToNextMajorVersion', minimumVersion: '12.0.0' };

    addFirebaseMessaging(project, 'ExpoTestbed');

    expect(links(reparse(project), 'ExpoTestbed')).toEqual([
      `FirebaseMessaging @ ${FIREBASE} (upToNextMajorVersion 13.0.0)`,
    ]);
  });

  it('leaves the project unchanged when run again', () => {
    const project = load('with_existing_nse.pbxproj');
    addFirebaseMessaging(project, 'ExpoTestbed');
    const once = project.writeSync();

    addFirebaseMessaging(project, 'ExpoTestbed');

    expect(project.writeSync()).toBe(once);
  });
});

// When the app stops letting the plugin own Firebase (useFirebaseFromApp, or the apn provider) in a project an
// earlier prebuild set up. Each test reads the project back first, as the next prebuild does.
describe('ios scenarios — removing the plugin-owned Firebase link', () => {
  it('takes out the link and reference the plugin added', () => {
    const setUp = load('with_existing_nse.pbxproj');
    addFirebaseMessaging(setUp, 'ExpoTestbed');
    const project = reparse(setUp);

    expect(removePluginFirebaseMessaging(project)).toEqual([]);

    expect(links(reparse(project), 'ExpoTestbed')).toEqual([]);
    expect(project.writeSync()).not.toMatch(/firebase|C10F12EB/i);
  });

  it('keeps a FirebaseMessaging link the app added itself', () => {
    const setUp = load('with_existing_nse.pbxproj');
    addAppFirebase(setUp, 'FirebaseMessaging');
    const project = reparse(setUp);
    const before = project.writeSync();

    expect(removePluginFirebaseMessaging(project)).toEqual([]);

    expect(project.writeSync()).toBe(before);
  });

  // React Native Firebase links FirebaseCore from whichever Firebase reference the project already has.
  it('keeps the reference the plugin added while something else links from it, and names what does', () => {
    const setUp = load('with_existing_nse.pbxproj');
    addFirebaseMessaging(setUp, 'ExpoTestbed');
    addSwiftPackageProducts(setUp, {
      targetName: 'ExpoTestbed',
      swiftPackage: { url: FIREBASE, requirement: { kind: 'upToNextMajorVersion', minimumVersion: '13.0.0' } },
      products: ['FirebaseCore'],
    });
    const project = reparse(setUp);

    expect(removePluginFirebaseMessaging(project)).toEqual(['FirebaseCore']);

    expect(links(reparse(project), 'ExpoTestbed')).toEqual([
      `FirebaseCore @ ${FIREBASE} (upToNextMajorVersion 13.0.0)`,
    ]);
    expect(removePluginFirebaseMessaging(reparse(project))).toEqual([]);
  });
});
