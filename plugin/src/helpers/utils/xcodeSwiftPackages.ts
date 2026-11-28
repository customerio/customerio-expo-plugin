import type { XcodeProject } from '@expo/config-plugins';

import { readCustomerIOiOSVersion } from '../../utils/resolveRNSDK';
import { CUSTOMERIO_IOS_PACKAGE_URL } from '../constants/ios';

/**
 * How Xcode should pick a version of a remote Swift package. Mirrors the `requirement` dictionary
 * Xcode writes into project.pbxproj.
 */
export type SwiftPackageRequirement =
  | { kind: 'exactVersion'; version: string }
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
  const targets = section(objects, 'PBXNativeTarget');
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

function ensurePackageReference(
  project: XcodeProject,
  swiftPackage: RemoteSwiftPackage,
  keepExistingRequirement: boolean
): string {
  const objects: PbxObjects = project.hash.project.objects;
  const references = section(objects, 'XCRemoteSwiftPackageReference');
  const wanted = normalizeRepositoryURL(swiftPackage.url);

  const existing = Object.keys(references).find(
    (key) => isObjectEntry(key) && normalizeRepositoryURL(references[key]?.repositoryURL) === wanted
  );
  const uuid = existing ?? newUuid(project);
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

const referenceComment = (url: string) =>
  `XCRemoteSwiftPackageReference "${packageDisplayName(url)}"`;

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
  { targetName, swiftPackage, products, keepExistingRequirement = false }: AddSwiftPackageProductsOptions
): void {
  const objects: PbxObjects = project.hash.project.objects;
  const found = findNativeTarget(objects, targetName);
  if (!found) {
    throw new Error(`Cannot add Swift packages: the Xcode project has no target named ${targetName}.`);
  }
  const { target } = found;

  const packageUuid = ensurePackageReference(project, swiftPackage, keepExistingRequirement);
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
      dependencyUuid = newUuid(project);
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
 * Links Customer.io iOS SDK products into one of the extension targets the plugin generates, at the
 * exact version the installed customerio-reactnative builds against. The app gets the same package
 * from customerio-reactnative's podspec, so both resolve to one copy of each module.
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
      requirement: { kind: 'exactVersion', version: readCustomerIOiOSVersion(projectRoot) },
    },
    products,
  });
}

const sameRequirement = (actual: PbxObjects | undefined, wanted: SwiftPackageRequirement) => {
  if (!actual) return false;
  const wantedEntries = Object.entries(wanted);
  return (
    Object.keys(actual).length === wantedEntries.length &&
    wantedEntries.every(([key, value]) => unquote(actual[key]) === value)
  );
};

/**
 * Undoes {@link addSwiftPackageProducts} for products the plugin no longer needs: unlinks them from the
 * target, and drops the package reference once no target links anything from it.
 *
 * Only a reference with exactly this URL and this requirement counts as the plugin's. A reference to
 * the same repository that the app added itself, or whose version it changed, is left alone, along
 * with everything linked from it.
 */
export function removeSwiftPackageProducts(
  project: XcodeProject,
  { targetName, swiftPackage, products }: Omit<AddSwiftPackageProductsOptions, 'keepExistingRequirement'>
): void {
  const objects: PbxObjects = project.hash.project.objects;
  const references = peek(objects, 'XCRemoteSwiftPackageReference');
  const owned = new Set(
    Object.keys(references).filter(
      (key) =>
        isObjectEntry(key) &&
        unquote(references[key]?.repositoryURL) === swiftPackage.url &&
        sameRequirement(references[key]?.requirement, swiftPackage.requirement)
    )
  );
  const found = findNativeTarget(objects, targetName);
  if (owned.size === 0 || !found) {
    return;
  }

  const dependencies = peek(objects, 'XCSwiftPackageProductDependency');
  const buildFiles = peek(objects, 'PBXBuildFile');
  const { target } = found;
  const unlinked = new Set(
    ((target.packageProductDependencies ?? []) as ListEntry[])
      .map((entry) => entry.value)
      .filter(
        (uuid) =>
          owned.has(dependencies[uuid]?.package) &&
          products.includes(unquote(dependencies[uuid]?.productName))
      )
  );
  if (unlinked.size === 0) {
    return;
  }

  target.packageProductDependencies = (target.packageProductDependencies as ListEntry[]).filter(
    (entry) => !unlinked.has(entry.value)
  );
  const phases = peek(objects, 'PBXFrameworksBuildPhase');
  for (const entry of target.buildPhases as ListEntry[]) {
    const phase = phases[entry.value];
    if (!phase?.files) continue;
    phase.files = (phase.files as ListEntry[]).filter((file) => {
      if (!unlinked.has(buildFiles[file.value]?.productRef)) return true;
      delete buildFiles[file.value];
      delete buildFiles[`${file.value}_comment`];
      return false;
    });
  }
  for (const uuid of unlinked) {
    delete dependencies[uuid];
    delete dependencies[`${uuid}_comment`];
  }

  const stillLinked = new Set(
    Object.keys(dependencies)
      .filter(isObjectEntry)
      .map((key) => dependencies[key]?.package)
  );
  const rootProject = objects.PBXProject[project.hash.project.rootObject];
  for (const uuid of owned) {
    if (stillLinked.has(uuid)) continue;
    delete references[uuid];
    delete references[`${uuid}_comment`];
    rootProject.packageReferences = ((rootProject.packageReferences ?? []) as ListEntry[]).filter(
      (entry) => entry.value !== uuid
    );
  }

  // Leave no empty lists or sections behind, as a project that never had the package.
  dropIfEmpty(target, 'packageProductDependencies');
  dropIfEmpty(rootProject, 'packageReferences');
  dropIfEmpty(objects, 'XCSwiftPackageProductDependency');
  dropIfEmpty(objects, 'XCRemoteSwiftPackageReference');
}
