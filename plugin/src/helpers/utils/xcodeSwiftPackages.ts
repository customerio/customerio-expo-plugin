import type { XcodeProject } from '@expo/config-plugins';
import { createHash } from 'crypto';
import * as semver from 'semver';

import { readCustomerIOiOSVersion } from '../../utils/resolveRNSDK';
import { CUSTOMERIO_IOS_PACKAGE_URL } from '../constants/ios';

/**
 * How Xcode should pick a version of a remote Swift package. Mirrors the `requirement` dictionary
 * Xcode writes into project.pbxproj.
 */
export type SwiftPackageRequirement =
  | { kind: 'exactVersion'; version: string }
  | { kind: 'upToNextMajorVersion'; minimumVersion: string }
  | { kind: 'versionRange'; minimumVersion: string; maximumVersion: string };

export type RemoteSwiftPackage = {
  /** Repository URL, written exactly as given. Matched against existing references loosely. */
  url: string;
  requirement: SwiftPackageRequirement;
};

export type AddSwiftPackageProductsOptions = {
  targetName: string;
  swiftPackage: RemoteSwiftPackage;
  /** Library products of the package to link into the target's Frameworks phase. */
  products: string[];
  /**
   * Leave the version requirement of an existing reference to the same repository as it is, for a
   * package the app may already depend on for its own reasons. Off by default: a package whose
   * version the plugin owns has its requirement replaced, so a changed pin moves it.
   */
  keepExistingRequirement?: boolean;
  /**
   * Gives the objects this call creates fixed ids derived from this tag, so a later prebuild can
   * recognise exactly what the plugin added (see {@link removeTaggedSwiftPackageProducts}) and tell
   * it apart from what the app added itself. Xcode and CocoaPods keep object ids when they rewrite
   * the project.
   */
  ownerTag?: string;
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

const dropIfEmpty = (owner: PbxObjects, key: string) => {
  const value = owner[key];
  const empty = Array.isArray(value)
    ? value.length === 0
    : value !== undefined && !Object.keys(value).some(isObjectEntry);
  if (empty) {
    delete owner[key];
  }
};

// The `xcode` library's own generator, which checks the id against every object in the project.
const newUuid = (project: XcodeProject): string => String(project.generateUuid());

/** A 24-hex-digit object id, the format Xcode uses, that is the same for the same label every time. */
export const taggedObjectId = (label: string): string =>
  createHash('sha1').update(`customerio-expo-plugin:${label}`).digest('hex').slice(0, 24).toUpperCase();

const idInUse = (objects: PbxObjects, id: string) =>
  Object.values(objects).some((entries) => typeof entries === 'object' && entries !== null && id in entries);

/** The tagged id when there is a tag and nothing uses it yet, otherwise a fresh one. */
const objectId = (project: XcodeProject, tag: string | undefined, label: string): string => {
  if (tag) {
    const id = taggedObjectId(`${tag}:${label}`);
    if (!idInUse(project.hash.project.objects, id)) {
      return id;
    }
  }
  return newUuid(project);
};

function findNativeTarget(objects: PbxObjects, targetName: string) {
  const targets = peek(objects, 'PBXNativeTarget');
  const uuid = Object.keys(targets).find(
    (key) => isObjectEntry(key) && unquote(targets[key]?.name) === targetName
  );
  return uuid ? { uuid, target: targets[uuid] } : undefined;
}

/**
 * The app target's name: Expo names it after the project, so `projectName` when such a target
 * exists, otherwise the first application target.
 */
export function findApplicationTargetName(
  project: XcodeProject,
  projectName: string | undefined
): string {
  const objects: PbxObjects = project.hash.project.objects;
  if (projectName && findNativeTarget(objects, projectName)) {
    return projectName;
  }
  const targets = peek(objects, 'PBXNativeTarget');
  const app = Object.keys(targets).find(
    (key) =>
      isObjectEntry(key) &&
      unquote(targets[key]?.productType) === 'com.apple.product-type.application'
  );
  if (!app) {
    throw new Error('Cannot add Swift packages: the Xcode project has no application target.');
  }
  return unquote(targets[app].name);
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
  keepExistingRequirement: boolean,
  ownerTag: string | undefined
): string {
  const objects: PbxObjects = project.hash.project.objects;
  const references = section(objects, 'XCRemoteSwiftPackageReference');
  const wanted = normalizeRepositoryURL(swiftPackage.url);

  const existing = Object.keys(references).find(
    (key) => isObjectEntry(key) && normalizeRepositoryURL(references[key]?.repositoryURL) === wanted
  );
  const uuid = existing ?? objectId(project, ownerTag, 'reference');
  if (existing) {
    if (!keepExistingRequirement) {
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
 * version requirement replaced unless `keepExistingRequirement` is set, so a changed pin updates the
 * project in place. A product the target already links is left alone, so nothing is linked twice.
 * Nothing else on the target changes.
 */
export function addSwiftPackageProducts(
  project: XcodeProject,
  {
    targetName,
    swiftPackage,
    products,
    keepExistingRequirement = false,
    ownerTag,
  }: AddSwiftPackageProductsOptions
): void {
  const objects: PbxObjects = project.hash.project.objects;
  const found = findNativeTarget(objects, targetName);
  if (!found) {
    throw new Error(`Cannot add Swift packages: the Xcode project has no target named ${targetName}.`);
  }
  const { target } = found;

  const packageUuid = ensurePackageReference(project, swiftPackage, keepExistingRequirement, ownerTag);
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
      dependencyUuid = objectId(project, ownerTag, `${product}:dependency`);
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
      const buildFileUuid = objectId(project, ownerTag, `${product}:buildFile`);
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
 * Undoes {@link addSwiftPackageProducts} for what it added with this `ownerTag`: unlinks those products
 * from the target, and drops the package reference too when the tagged call created it and nothing
 * links from it any more. Objects without the tagged ids are the app's own and stay, even when they
 * are for the same package and products.
 */
export function removeTaggedSwiftPackageProducts(
  project: XcodeProject,
  { targetName, ownerTag, products }: { targetName: string; ownerTag: string; products: string[] }
): void {
  const objects: PbxObjects = project.hash.project.objects;
  const found = findNativeTarget(objects, targetName);
  if (!found) {
    return;
  }
  const { target } = found;
  const dependencies = peek(objects, 'XCSwiftPackageProductDependency');
  const buildFiles = peek(objects, 'PBXBuildFile');
  const phases = peek(objects, 'PBXFrameworksBuildPhase');

  let changed = false;
  for (const product of products) {
    const dependencyUuid = taggedObjectId(`${ownerTag}:${product}:dependency`);
    const buildFileUuid = taggedObjectId(`${ownerTag}:${product}:buildFile`);
    if (dependencies[dependencyUuid] === undefined && buildFiles[buildFileUuid] === undefined) {
      continue;
    }
    changed = true;
    target.packageProductDependencies = ((target.packageProductDependencies ?? []) as ListEntry[]).filter(
      (entry) => entry.value !== dependencyUuid
    );
    for (const entry of (target.buildPhases ?? []) as ListEntry[]) {
      const phase = phases[entry.value];
      if (phase?.files) {
        phase.files = (phase.files as ListEntry[]).filter((file) => file.value !== buildFileUuid);
      }
    }
    delete buildFiles[buildFileUuid];
    delete buildFiles[`${buildFileUuid}_comment`];
    delete dependencies[dependencyUuid];
    delete dependencies[`${dependencyUuid}_comment`];
  }
  if (!changed) {
    return;
  }

  const references = peek(objects, 'XCRemoteSwiftPackageReference');
  const referenceUuid = taggedObjectId(`${ownerTag}:reference`);
  const stillLinked = Object.keys(dependencies)
    .filter(isObjectEntry)
    .some((key) => dependencies[key]?.package === referenceUuid);
  const rootProject = objects.PBXProject[project.hash.project.rootObject];
  if (references[referenceUuid] !== undefined && !stillLinked) {
    delete references[referenceUuid];
    delete references[`${referenceUuid}_comment`];
    rootProject.packageReferences = ((rootProject.packageReferences ?? []) as ListEntry[]).filter(
      (entry) => entry.value !== referenceUuid
    );
  }

  // Leave no empty lists or sections behind, as a project that never had the package.
  dropIfEmpty(target, 'packageProductDependencies');
  dropIfEmpty(rootProject, 'packageReferences');
  dropIfEmpty(objects, 'XCSwiftPackageProductDependency');
  dropIfEmpty(objects, 'XCRemoteSwiftPackageReference');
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
