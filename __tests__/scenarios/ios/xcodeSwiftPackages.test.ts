// eslint-disable-next-line @typescript-eslint/no-require-imports
const xcode = require('xcode');
import {
  addSwiftPackageProducts,
  type RemoteSwiftPackage,
} from '../../../plugin/src/helpers/utils/xcodeSwiftPackages';
import { getFixturePath } from '../../utils';

type Project = ReturnType<typeof xcode.project>;

const CUSTOMERIO_IOS = (minimumVersion: string, url = 'https://github.com/customerio/customerio-ios.git'): RemoteSwiftPackage => ({
  url,
  requirement: { kind: 'upToNextMajorVersion', minimumVersion },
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
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
      products: ['MessagingPushAPN'],
    });

    const written: string = project.writeSync();
    expect(written).toContain('/* Begin XCRemoteSwiftPackageReference section */');
    expect(written).toMatch(
      /\/\* XCRemoteSwiftPackageReference "customerio-ios" \*\/ = \{\n\t+isa = XCRemoteSwiftPackageReference;\n\t+repositoryURL = "https:\/\/github\.com\/customerio\/customerio-ios\.git";\n\t+requirement = \{\n\t+kind = upToNextMajorVersion;\n\t+minimumVersion = 5\.0\.0;\n\t+\};\n\t+\};/
    );
    expect(written).toMatch(/\/\* MessagingPushAPN in Frameworks \*\/ = \{isa = PBXBuildFile; productRef = \w+ \/\* MessagingPushAPN \*\/; \};/);
    expect(written).toMatch(/packageReferences = \(\n\t+\w+ \/\* XCRemoteSwiftPackageReference "customerio-ios" \*\/,\n\t+\);/);
    expect(written).toMatch(/packageProductDependencies = \(\n\t+\w+ \/\* MessagingPushAPN \*\/,\n\t+\);/);

    const reread = reparse(project);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushAPN']);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/customerio/customerio-ios.git',
        requirement: { kind: 'upToNextMajorVersion', minimumVersion: '5.0.0' },
      },
    ]);
  });

  it('leaves the project unchanged when run again', () => {
    const project = load('with_existing_nse.pbxproj');
    const options = {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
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

    link('5.0.0');
    link('6.0.0');

    const reread = reparse(project);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/customerio/customerio-ios.git',
        requirement: { kind: 'upToNextMajorVersion', minimumVersion: '6.0.0' },
      },
    ]);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushAPN']);
  });

  it('shares one reference between targets', () => {
    const project = load('with_existing_nse.pbxproj');

    addSwiftPackageProducts(project, {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
      products: ['MessagingPushFCM'],
    });
    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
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
  // would give the workspace two packages with the same identity.
  it('reuses a reference to the same repository spelled differently, moving it to the pin', () => {
    const project = load('with_existing_nse.pbxproj');
    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: CUSTOMERIO_IOS('5.0.0', 'https://github.com/CustomerIO/customerio-ios/'),
      products: ['DataPipelines'],
    });

    addSwiftPackageProducts(project, {
      targetName: 'NotificationService',
      swiftPackage: CUSTOMERIO_IOS('6.0.0'),
      products: ['MessagingPushAPN'],
    });

    const reread = reparse(project);
    expect(packageReferences(reread)).toEqual([
      {
        url: 'https://github.com/CustomerIO/customerio-ios/',
        requirement: { kind: 'upToNextMajorVersion', minimumVersion: '6.0.0' },
      },
    ]);
    expect(linkedProducts(reread, 'NotificationService')).toEqual(['MessagingPushAPN']);
  });

  it('keeps the target\'s other frameworks and build phases', () => {
    const project = load('with_existing_nse.pbxproj');
    const before = target(project, 'ExpoTestbed').buildPhases.map((p: { value: string }) => p.value);
    const objects = project.hash.project.objects;
    const frameworksPhase = before.map((uuid: string) => objects.PBXFrameworksBuildPhase?.[uuid]).find(Boolean);
    const filesBefore = frameworksPhase.files.map((f: { value: string }) => f.value);

    addSwiftPackageProducts(project, {
      targetName: 'ExpoTestbed',
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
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
      swiftPackage: CUSTOMERIO_IOS('5.0.0'),
      products: ['MessagingPushAPN'],
    });

    expect(linkedProducts(reparse(project), 'NotificationService')).toEqual(['MessagingPushAPN']);
  });

  it('names the missing target', () => {
    expect(() =>
      addSwiftPackageProducts(load('vanilla.pbxproj'), {
        targetName: 'CIOLiveActivityWidget',
        swiftPackage: CUSTOMERIO_IOS('5.0.0'),
        products: ['LiveActivities_Attributes'],
      })
    ).toThrow('the Xcode project has no target named CIOLiveActivityWidget');
  });
});
