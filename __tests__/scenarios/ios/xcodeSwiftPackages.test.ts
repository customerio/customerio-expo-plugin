// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import {
  addSwiftPackageProducts,
  findApplicationTargetName,
  removeTaggedSwiftPackageProducts,
  type RemoteSwiftPackage,
} from '../../../plugin/src/helpers/utils/xcodeSwiftPackages';
import { getFixturePath } from '../../utils';

type Project = ReturnType<typeof xcode.project>;

const CUSTOMERIO_IOS = (version: string): RemoteSwiftPackage => ({
  url: 'https://github.com/customerio/customerio-ios.git',
  requirement: { kind: 'exactVersion', version },
});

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

const target = (project: Project, name: string) =>
  section(project, 'PBXNativeTarget').find(
    ([, t]) => String(t.name).replace(/"/g, '') === name
  )?.[1];

/** Product names linked through the target's Frameworks phase. */
const linkedProducts = (project: Project, targetName: string): string[] => {
  const objects = project.hash.project.objects;
  const phase = target(project, targetName).buildPhases
    .map((entry: { value: string }) => objects.PBXFrameworksBuildPhase?.[entry.value])
    .find(Boolean);
  return phase.files
    .map((entry: { value: string }) => objects.PBXBuildFile[entry.value])
    .filter((file: { productRef?: string }) => file.productRef)
    .map((file: { productRef: string }) =>
      objects.XCSwiftPackageProductDependency[file.productRef].productName
    );
};

const packageReferences = (project: Project) =>
  section(project, 'XCRemoteSwiftPackageReference').map(([, ref]) => ({
    url: String(ref.repositoryURL).replace(/"/g, ''),
    requirement: ref.requirement,
  }));

describe('ios scenarios — addSwiftPackageProducts', () => {
  it('links the products into the target the way Xcode writes them', () => {
    const project = load('with_existing_nse.pbxproj');

    addSwiftPackageProducts(project, {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['MessagingPushAPN'],
    });

    const written: string = project.writeSync();
    expect(written).toContain('/* Begin XCRemoteSwiftPackageReference section */');
    expect(written).toMatch(
      /\/\* XCRemoteSwiftPackageReference "customerio-ios" \*\/ = \{\n\t+isa = XCRemoteSwiftPackageReference;\n\t+repositoryURL = "https:\/\/github\.com\/customerio\/customerio-ios\.git";\n\t+requirement = \{\n\t+kind = exactVersion;\n\t+version = 5\.3\.1;\n\t+\};\n\t+\};/
    );
    expect(written).toMatch(/\/\* MessagingPushAPN in Frameworks \*\/ = \{isa = PBXBuildFile; productRef = \w+ \/\* MessagingPushAPN \*\/; \};/);
    expect(written).toMatch(/packageReferences = \(\n\t+\w+ \/\* XCRemoteSwiftPackageReference "customerio-ios" \*\/,\n\t+\);/);
    expect(written).toMatch(/packageProductDependencies = \(\n\t+\w+ \/\* MessagingPushAPN \*\/,\n\t+\);/);

    const reread = reparse(project);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushAPN']);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/customerio/customerio-ios.git',
        requirement: { kind: 'exactVersion', version: '5.3.1' },
      },
    ]);
  });

  it('leaves the project unchanged when run again', () => {
    const project = load('with_existing_nse.pbxproj');
    const options = {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['MessagingPushAPN'],
    };

    addSwiftPackageProducts(project, options);
    const once = project.writeSync();
    addSwiftPackageProducts(project, options);

    expect(project.writeSync()).toBe(once);
  });

  it('moves the existing reference to a new pin instead of adding a second one', () => {
    const project = load('with_existing_nse.pbxproj');
    const link = (version: string) =>
      addSwiftPackageProducts(project, {
        targetName: 'NotificationService',
        swiftPackage: CUSTOMERIO_IOS(version),
        products: ['MessagingPushAPN'],
      });

    link('5.3.1');
    link('5.4.0');

    const reread = reparse(project);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/customerio/customerio-ios.git',
        requirement: { kind: 'exactVersion', version: '5.4.0' },
      },
    ]);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushAPN']);
  });

  it('shares one reference between targets', () => {
    const project = load('with_existing_nse.pbxproj');

    addSwiftPackageProducts(project, {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['MessagingPushFCM'],
    });
    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['LiveActivities_Attributes', 'LiveActivities_Templates'],
    });

    const reread = reparse(project);
    expect(packageReferences(reread)).toHaveLength(1);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushFCM']);
    expect(linkedProducts(reread, 'ExpoTestbed')).toEqual([
      'LiveActivities_Attributes',
      'LiveActivities_Templates',
    ]);
  });

  // A reference that only differs in spelling is still the same package, and adding a second one
  // would give the workspace two packages with the same identity. The app chose that reference's
  // version, so with keepExistingRequirement it stays.
  it('reuses a reference to the same repository spelled differently, keeping its version', () => {
    const project = load('with_existing_nse.pbxproj');
    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: {
        url: 'https://github.com/Firebase/firebase-ios-sdk/',
        requirement: { kind: 'exactVersion', version: '12.19.3' },
      },
      products: ['FirebaseCore'],
    });

    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: {
        url: 'https://github.com/firebase/firebase-ios-sdk.git',
        requirement: { kind: 'versionRange', minimumVersion: '8.7.0', maximumVersion: '14.0.0' },
      },
      products: ['FirebaseMessaging'],
      keepExistingRequirement: true,
    });

    const reread = reparse(project);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/Firebase/firebase-ios-sdk/',
        requirement: { kind: 'exactVersion', version: '12.19.3' },
      },
    ]);
    expect(linkedProducts(reread, 'ExpoTestbed')).toEqual(['FirebaseCore', 'FirebaseMessaging']);
  });

  it('keeps the target\'s other frameworks and build phases', () => {
    const project = load('with_existing_nse.pbxproj');
    const before = target(project, 'ExpoTestbed').buildPhases.map((p: { value: string }) => p.value);
    const objects = project.hash.project.objects;
    const frameworksPhase = before.map((uuid: string) => objects.PBXFrameworksBuildPhase?.[uuid]).find(Boolean);
    const filesBefore = frameworksPhase.files.map((f: { value: string }) => f.value);

    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['MessagingPushAPN'],
    });

    expect(target(project, 'ExpoTestbed').buildPhases.map((p: { value: string }) => p.value)).toEqual(before);
    expect(frameworksPhase.files.slice(0, filesBefore.length).map((f: { value: string }) => f.value)).toEqual(filesBefore);
  });

  it('adds a Frameworks phase to a target that has none', () => {
    const project = load('with_existing_nse.pbxproj');
    const nse = target(project, 'NotificationService');
    const objects = project.hash.project.objects;
    nse.buildPhases = nse.buildPhases.filter(
      (entry: { value: string }) => !objects.PBXFrameworksBuildPhase?.[entry.value]
    );

    addSwiftPackageProducts(project, {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.3.1'),
      products: ['MessagingPushAPN'],
    });

    expect(linkedProducts(reparse(project), 'NotificationService')).toEqual(['MessagingPushAPN']);
  });

  it('names the missing target', () => {
    expect(() =>
      addSwiftPackageProducts(load('vanilla.pbxproj'), {
        targetName: 'CIOLiveActivityWidget',
        swiftPackage: CUSTOMERIO_IOS('5.3.1'),
        products: ['LiveActivities_Attributes'],
      })
    ).toThrow('the Xcode project has no target named CIOLiveActivityWidget');
  });
});

describe('ios scenarios — findApplicationTargetName', () => {
  it('uses the project name when a target has it', () => {
    expect(findApplicationTargetName(load('multi_target.pbxproj'), 'ExpoTestbed')).toBe('ExpoTestbed');
  });

  it('falls back to the application target when the project name matches none', () => {
    expect(findApplicationTargetName(load('multi_target.pbxproj'), 'Renamed')).toBe('ExpoTestbed');
  });
});

describe('ios scenarios — removeTaggedSwiftPackageProducts', () => {
  const PLUGIN_FIREBASE: RemoteSwiftPackage = {
    url: 'https://github.com/firebase/firebase-ios-sdk.git',
    requirement: { kind: 'versionRange', minimumVersion: '8.7.0', maximumVersion: '14.0.0' },
  };
  const TAG = 'firebase-messaging';
  const pluginAdds = (project: Project) =>
    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: PLUGIN_FIREBASE,
      products: ['FirebaseMessaging'],
      keepExistingRequirement: true,
      ownerTag: TAG,
    });
  const appAdds = (project: Project, swiftPackage: RemoteSwiftPackage, products: string[]) =>
    addSwiftPackageProducts(project, { targetName: 'ExpoTestbed', swiftPackage, products });
  const remove = (project: Project) =>
    removeTaggedSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      ownerTag: TAG,
      products: ['FirebaseMessaging'],
    });

  it('takes out the link and the reference the plugin added, back to the original project', () => {
    const project = load('with_existing_nse.pbxproj');
    const original = load('with_existing_nse.pbxproj').writeSync();
    pluginAdds(project);

    remove(project);

    expect(project.writeSync()).toBe(original);
  });

  it('keeps tagged ids through a write and a fresh parse, as after pod install', () => {
    const project = load('with_existing_nse.pbxproj');
    pluginAdds(project);
    const written = reparse(project);

    remove(written);

    expect(linkedProducts(written, 'ExpoTestbed')).toEqual([]);
    expect(packageReferences(written)).toEqual([]);
  });

  // The app linked FirebaseMessaging itself, with the very URL and range the plugin uses. Nothing marks
  // it as the plugin's, so switching to useFirebaseFromApp must leave it.
  it("leaves the app's own FirebaseMessaging link, even with the plugin's URL and range", () => {
    const project = load('with_existing_nse.pbxproj');
    appAdds(project, PLUGIN_FIREBASE, ['FirebaseMessaging']);
    pluginAdds(project);
    const before = project.writeSync();

    remove(project);

    expect(project.writeSync()).toBe(before);
    expect(linkedProducts(reparse(project), 'ExpoTestbed')).toEqual(['FirebaseMessaging']);
  });

  // The app had firebase-ios-sdk at its own pin; the plugin added FirebaseMessaging to that reference.
  it("takes out its link from the app's reference and keeps the app's reference and pin", () => {
    const project = load('with_existing_nse.pbxproj');
    appAdds(
      project,
      { url: PLUGIN_FIREBASE.url, requirement: { kind: 'exactVersion', version: '12.17.0' } },
      ['FirebaseAnalytics']
    );
    pluginAdds(project);
    expect(linkedProducts(reparse(project), 'ExpoTestbed')).toEqual(['FirebaseAnalytics', 'FirebaseMessaging']);

    remove(project);

    const reread = reparse(project);
    expect(linkedProducts(reread, 'ExpoTestbed')).toEqual(['FirebaseAnalytics']);
    expect(packageReferences(reread)).toEqual([
      { url: PLUGIN_FIREBASE.url, requirement: { kind: 'exactVersion', version: '12.17.0' } },
    ]);
  });

  // React Native Firebase links FirebaseCore into the app target through any reference with its URL,
  // which can be the plugin's.
  it('keeps the reference it created while another product still links from it', () => {
    const project = load('with_existing_nse.pbxproj');
    pluginAdds(project);
    appAdds(project, PLUGIN_FIREBASE, ['FirebaseCore']);

    remove(project);

    const reread = reparse(project);
    expect(linkedProducts(reread, 'ExpoTestbed')).toEqual(['FirebaseCore']);
    expect(packageReferences(reread)).toHaveLength(1);
  });

  it('changes nothing when the plugin never added the link', () => {
    const project = load('with_existing_nse.pbxproj');
    const before = project.writeSync();

    remove(project);

    expect(project.writeSync()).toBe(before);
  });
});
