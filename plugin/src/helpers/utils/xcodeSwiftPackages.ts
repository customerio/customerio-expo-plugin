import type { XcodeProject } from '@expo/config-plugins';
import * as semver from 'semver';

import { readCustomerIOiOSVersion } from '../../utils/resolveRNSDK';
import { CUSTOMERIO_IOS_PACKAGE_URL, FIREBASE_IOS_SDK_PACKAGE_URL } from '../constants/ios';

/**
 * How Xcode should pick a version of a remote Swift package, as the `requirement` dictionary Xcode
 * writes into project.pbxproj. The plugin only writes "Up to Next Major".
 */
export type SwiftPackageRequirement = { kind: 'upToNextMajorVersion'; minimumVersion: string };

export type RemoteSwiftPackage = {
  /** Repository URL, written exactly as given. Matched against existing references loosely. */
  url: string;
  requirement: SwiftPackageRequirement;
};

/**
 * Fixed object ids for a package reference and its product links, which mark them as the plugin's own. Xcode and
 * CocoaPods keep object ids when they save a project, so a later prebuild can still tell them from the app's.
 */
export type PluginSwiftPackageIds = { reference: string; products: Record<string, string> };

export type AddSwiftPackageProductsOptions = {
  targetName: string;
  swiftPackage: RemoteSwiftPackage;
  /** Library products of the package to link into the target's Frameworks phase. */
  products: string[];
  /**
   * Gives what this call creates these ids, so a later prebuild can take out exactly that. An existing reference
   * with another id is the app's own and keeps the app's choice of version. Without ids, new objects get fresh ids
   * and an existing reference moves to `swiftPackage.requirement`.
   */
  pluginIds?: PluginSwiftPackageIds;
};

// The `xcode` library types parsed pbxproj objects as `any`; these are its plain dictionaries.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PbxObjects = Record<string, any>;
type ListEntry = { value: string; comment?: string };

const unquote = (value: unknown): string => String(value ?? '').replace(/^"|"$/g, '');

/**
 * Two spellings of one repository (`.git` suffix, trailing slash, letter case) are the same package
 * to Swift Package Manager, so treat them as one reference here too.
 */
const normalizeRepositoryURL = (url: unknown): string =>
  unquote(url).trim().toLowerCase().replace(/\/+$/, '').replace(/\.git$/, '');

/** `https://github.com/customerio/customerio-ios.git` -> `customerio-ios`, as Xcode names it. */
const packageDisplayName = (url: string): string =>
  unquote(url).replace(/\/+$/, '').replace(/\.git$/, '').split('/').pop() ?? url;

const section = (objects: PbxObjects, isa: string): PbxObjects => {
  objects[isa] = objects[isa] ?? {};
  return objects[isa];
};

// Reads a section without creating it, so a run that changes nothing leaves the file as it was.
const peek = (objects: PbxObjects, isa: string): PbxObjects => objects[isa] ?? {};

const isObjectEntry = (key: string) => !key.endsWith('_comment');

// The `xcode` library's own generator, which checks the id against every object in the project.
const newUuid = (project: XcodeProject): string => String(project.generateUuid());

function findNativeTarget(objects: PbxObjects, targetName: string) {
  const targets = peek(objects, 'PBXNativeTarget');
  const uuid = Object.keys(targets).find(
    (key) => isObjectEntry(key) && unquote(targets[key]?.name) === targetName
  );
  return uuid ? { uuid, target: targets[uuid] } : undefined;
}

/** Names of the Swift package products a target links, or undefined when there is no such target. */
export function linkedSwiftPackageProducts(
  project: XcodeProject,
  targetName: string
): string[] | undefined {
  const objects: PbxObjects = project.hash.project.objects;
  const found = findNativeTarget(objects, targetName);
  if (!found) {
    return undefined;
  }
  const dependencies = peek(objects, 'XCSwiftPackageProductDependency');
  return ((found.target.packageProductDependencies ?? []) as ListEntry[])
    .map((entry) => dependencies[entry.value]?.productName)
    .filter((name): name is string => name !== undefined)
    .map(unquote);
}

const referenceComment = (url: string) =>
  `XCRemoteSwiftPackageReference "${packageDisplayName(url)}"`;

function ensurePackageReference(
  project: XcodeProject,
  swiftPackage: RemoteSwiftPackage,
  pluginIds: PluginSwiftPackageIds | undefined
): string {
  const objects: PbxObjects = project.hash.project.objects;
  const references = section(objects, 'XCRemoteSwiftPackageReference');
  const wanted = normalizeRepositoryURL(swiftPackage.url);

  const existing = Object.keys(references).find(
    (key) => isObjectEntry(key) && normalizeRepositoryURL(references[key]?.repositoryURL) === wanted
  );
  const uuid = existing ?? pluginIds?.reference ?? newUuid(project);
  if (existing) {
    if (!pluginIds || existing === pluginIds.reference) {
      references[uuid].requirement = { ...swiftPackage.requirement };
    }
  } else {
    references[uuid] = {
      isa: 'XCRemoteSwiftPackageReference',
      repositoryURL: `"${swiftPackage.url}"`,
      requirement: { ...swiftPackage.requirement },
    };
    references[`${uuid}_comment`] = referenceComment(swiftPackage.url);
  }

  const rootProject = objects.PBXProject[project.hash.project.rootObject];
  const packageReferences: ListEntry[] = (rootProject.packageReferences =
    rootProject.packageReferences ?? []);
  if (!packageReferences.some((entry) => entry.value === uuid)) {
    packageReferences.push({ value: uuid, comment: referenceComment(swiftPackage.url) });
  }
  return uuid;
}

function ensureFrameworksBuildPhase(project: XcodeProject, target: PbxObjects) {
  const objects: PbxObjects = project.hash.project.objects;
  const phases = section(objects, 'PBXFrameworksBuildPhase');
  const buildPhases: ListEntry[] = (target.buildPhases = target.buildPhases ?? []);
  const existing = buildPhases.find((entry) => phases[entry.value] !== undefined);
  if (existing) {
    return phases[existing.value];
  }

  const uuid = newUuid(project);
  phases[uuid] = {
    isa: 'PBXFrameworksBuildPhase',
    buildActionMask: 2147483647,
    files: [],
    runOnlyForDeploymentPostprocessing: 0,
  };
  phases[`${uuid}_comment`] = 'Frameworks';
  buildPhases.push({ value: uuid, comment: 'Frameworks' });
  return phases[uuid];
}

/**
 * Links Swift package products into a target of the app's own Xcode project, the way Xcode's
 * "Add Package Dependencies" does: one `XCRemoteSwiftPackageReference` on the project, one
 * `XCSwiftPackageProductDependency` per product on the target, and a build file for each product
 * in the target's Frameworks phase.
 *
 * Neither `@expo/config-plugins` nor the `xcode` library it wraps has an API for Swift packages, so
 * this writes the raw objects. The `xcode` library reads and writes them unchanged.
 *
 * Safe to run on every prebuild. An existing reference to the same repository is reused, and its
 * version requirement replaced (unless `pluginIds` marks it as the app's), so a changed pin updates the project in
 * place. A product the target already links is left alone, so nothing is linked twice. Nothing else on the target
 * changes.
 */
export function addSwiftPackageProducts(
  project: XcodeProject,
  { targetName, swiftPackage, products, pluginIds }: AddSwiftPackageProductsOptions
): void {
  const objects: PbxObjects = project.hash.project.objects;
  const found = findNativeTarget(objects, targetName);
  if (!found) {
    throw new Error(`Cannot add Swift packages: the Xcode project has no target named ${targetName}.`);
  }
  const { target } = found;

  const packageUuid = ensurePackageReference(project, swiftPackage, pluginIds);
  const references = section(objects, 'XCRemoteSwiftPackageReference');
  const dependencies = section(objects, 'XCSwiftPackageProductDependency');
  const buildFiles = section(objects, 'PBXBuildFile');
  const frameworksPhase = ensureFrameworksBuildPhase(project, target);
  frameworksPhase.files = frameworksPhase.files ?? [];
  const targetDependencies: ListEntry[] = (target.packageProductDependencies =
    target.packageProductDependencies ?? []);

  const wantedURL = normalizeRepositoryURL(swiftPackage.url);
  const isFromThisPackage = (dependencyUuid: string) => {
    const dependency = dependencies[dependencyUuid];
    return (
      dependency !== undefined &&
      normalizeRepositoryURL(references[dependency.package]?.repositoryURL) === wantedURL
    );
  };

  for (const product of products) {
    let dependencyUuid = targetDependencies
      .map((entry) => entry.value)
      .find(
        (uuid) => isFromThisPackage(uuid) && unquote(dependencies[uuid]?.productName) === product
      );

    if (!dependencyUuid) {
      dependencyUuid = pluginIds?.products[product] ?? newUuid(project);
      dependencies[dependencyUuid] = {
        isa: 'XCSwiftPackageProductDependency',
        package: packageUuid,
        package_comment: referenceComment(swiftPackage.url),
        productName: product,
      };
      dependencies[`${dependencyUuid}_comment`] = product;
      targetDependencies.push({ value: dependencyUuid, comment: product });
    }

    const linked = (frameworksPhase.files as ListEntry[]).some(
      (entry) => buildFiles[entry.value]?.productRef === dependencyUuid
    );
    if (!linked) {
      const buildFileUuid = newUuid(project);
      buildFiles[buildFileUuid] = {
        isa: 'PBXBuildFile',
        productRef: dependencyUuid,
        productRef_comment: product,
      };
      buildFiles[`${buildFileUuid}_comment`] = `${product} in Frameworks`;
      frameworksPhase.files.push({ value: buildFileUuid, comment: `${product} in Frameworks` });
    }
  }
}

/**
 * The requirement the plugin's extensions put on customerio-ios: anything from the pinned version's
 * major up to the next one. The app's customerio-reactnative pod asks for the exact pin, and both
 * resolve in one Swift package graph, so the extensions always get that exact version; the range
 * only means a committed iOS project keeps resolving when customerio-reactnative moves to another pin
 * of the same major without a new prebuild. A prerelease pin is its own lower bound, since a range
 * from `X.0.0` doesn't admit `X.0.0-beta.1`.
 */
export function customerIOiOSRequirement(pinnedVersion: string): SwiftPackageRequirement {
  const parsed = semver.parse(pinnedVersion);
  if (!parsed) {
    throw new Error(`Not a version: ${pinnedVersion}`);
  }
  return {
    kind: 'upToNextMajorVersion',
    minimumVersion: parsed.prerelease.length > 0 ? parsed.version : `${parsed.major}.0.0`,
  };
}

/**
 * Links Customer.io iOS SDK products into one of the extension targets the plugin generates. The app
 * gets the same package from customerio-reactnative's podspec, so both resolve to one copy of each
 * module, at the version the installed customerio-reactnative pins.
 */
export function addCustomerIOiOSProducts(
  project: XcodeProject,
  {
    projectRoot,
    targetName,
    products,
  }: { projectRoot: string; targetName: string; products: string[] }
): void {
  addSwiftPackageProducts(project, {
    targetName,
    swiftPackage: {
      url: CUSTOMERIO_IOS_PACKAGE_URL,
      requirement: customerIOiOSRequirement(readCustomerIOiOSVersion(projectRoot)),
    },
    products,
  });
}

/**
 * Up to the next major from 13.0.0, the first Firebase release that ships only as a Swift package. A fresh resolve,
 * as after every clean prebuild, picks the newest 13.x, and the wide range still resolves next to anything else in
 * the workspace that asks for Firebase 13. Firebase 14 waits for a plugin release: customerio-ios finds the
 * Firebase methods it calls at runtime, so a major that changes them would only fail once the app runs.
 */
const FIREBASE_MESSAGING_REQUIREMENT: SwiftPackageRequirement = {
  kind: 'upToNextMajorVersion',
  minimumVersion: '13.0.0',
};

// The plugin's Firebase objects. With these ids the plugin keeps the version of a Firebase reference the app added
// itself, and removes only its own link when the app stops letting the plugin own Firebase.
const FIREBASE_IDS: PluginSwiftPackageIds = {
  reference: 'C10F12EB0000000000000001',
  products: { FirebaseMessaging: 'C10F12EB0000000000000002' },
};

// Expo names the app target after the project, but a committed ios/ can rename it, and another target can then carry
// the project's name. So this looks among application targets only, and takes the only one when none has the name.
function appTargetName(project: XcodeProject, projectName: string): string {
  const apps = Object.entries(peek(project.hash.project.objects, 'PBXNativeTarget'))
    .filter(
      ([key, target]) => isObjectEntry(key) && unquote(target.productType) === 'com.apple.product-type.application'
    )
    .map(([, target]) => unquote(target.name));
  return apps.includes(projectName) || apps.length !== 1 ? projectName : apps[0];
}

/**
 * Links FirebaseMessaging from Firebase's Swift package into the app target, for FCM when the plugin owns
 * Firebase (the `fcm` provider without `useFirebaseFromApp`). customerio-reactnative's `fcm-core` links no
 * Firebase, and customerio-ios finds this one at runtime.
 */
export function addFirebaseMessaging(project: XcodeProject, projectName: string): void {
  addSwiftPackageProducts(project, {
    targetName: appTargetName(project, projectName),
    swiftPackage: { url: FIREBASE_IOS_SDK_PACKAGE_URL, requirement: FIREBASE_MESSAGING_REQUIREMENT },
    products: ['FirebaseMessaging'],
    pluginIds: FIREBASE_IDS,
  });
}

/**
 * Takes out the FirebaseMessaging link `addFirebaseMessaging` added, from whichever target has it, and the Firebase
 * reference it added once nothing links from it. Firebase the app added itself stays.
 *
 * Returns the products that still link from the plugin's reference when this run took out the link but had to keep
 * the reference, as when React Native Firebase linked FirebaseCore from it. The reference keeps its requirement,
 * which may not suit the app's own Firebase.
 */
export function removePluginFirebaseMessaging(project: XcodeProject): string[] {
  const objects: PbxObjects = project.hash.project.objects;
  const dependencies = peek(objects, 'XCSwiftPackageProductDependency');
  const buildFiles = peek(objects, 'PBXBuildFile');
  const dependencyUuid = FIREBASE_IDS.products.FirebaseMessaging;
  const tookOutLink = dependencies[dependencyUuid] !== undefined;
  const isPluginLink = (entry: ListEntry) =>
    entry.value === dependencyUuid || buildFiles[entry.value]?.productRef === dependencyUuid;

  // Lists are reassigned only when they change, so a run that removes nothing leaves the file as it was.
  for (const phase of Object.values(peek(objects, 'PBXFrameworksBuildPhase'))) {
    if (phase?.files?.some(isPluginLink)) {
      phase.files = phase.files.filter((entry: ListEntry) => !isPluginLink(entry));
    }
  }
  for (const target of Object.values(peek(objects, 'PBXNativeTarget'))) {
    if (target?.packageProductDependencies?.some(isPluginLink)) {
      target.packageProductDependencies = target.packageProductDependencies.filter(
        (entry: ListEntry) => !isPluginLink(entry)
      );
    }
  }
  for (const key of Object.keys(buildFiles).filter((key) => buildFiles[key]?.productRef === dependencyUuid)) {
    delete buildFiles[key];
    delete buildFiles[`${key}_comment`];
  }
  delete dependencies[dependencyUuid];
  delete dependencies[`${dependencyUuid}_comment`];

  const references = peek(objects, 'XCRemoteSwiftPackageReference');
  const referenceUuid = FIREBASE_IDS.reference;
  if (references[referenceUuid] === undefined) {
    return [];
  }
  const stillLinked = Object.entries(dependencies)
    .filter(([key, dependency]) => isObjectEntry(key) && dependency.package === referenceUuid)
    .map(([, dependency]) => unquote(dependency.productName));
  if (stillLinked.length === 0) {
    delete references[referenceUuid];
    delete references[`${referenceUuid}_comment`];
    const rootProject = objects.PBXProject[project.hash.project.rootObject];
    rootProject.packageReferences = ((rootProject.packageReferences ?? []) as ListEntry[]).filter(
      (entry) => entry.value !== referenceUuid
    );
  }
  return tookOutLink ? stillLinked : [];
}
