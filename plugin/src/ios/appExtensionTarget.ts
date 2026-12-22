import type { XcodeProject } from '@expo/config-plugins';

// Matches the Swift version of the host app target, which comes from Expo's iOS template (5.0).
// CocoaPods derives the version of a Swift pod without `swift_versions` from the targets that
// integrate it, and fails `pod install` when the app and an extension disagree. Update this if the
// template changes. Kept a string so it is written as `5.0`, not `5`.
export const EXTENSION_SWIFT_VERSION = '5.0';

export type AppExtensionTargetOptions = {
  targetName: string;
  /** An app extension's bundle id must start with the host app's. */
  bundleIdentifier: string;
  appleTeamId?: string;
  iosDeploymentTarget: string;
  /** Files in the target's folder, listed in its Xcode group so they show in the navigator. */
  groupFiles: string[];
  sourceFiles: string[];
  resourceFiles?: string[];
  /** Build settings this extension needs beyond the ones every Customer.io extension shares. */
  buildSettings?: Record<string, string>;
};

/**
 * The `xcode` library writes a new target's name quoted, and CocoaPods rewrites it unquoted, so a
 * project prebuilt again before `pod install` has the quoted form.
 */
export function hasNativeTarget(
  xcodeProject: XcodeProject,
  targetName: string
): boolean {
  return Boolean(
    xcodeProject.pbxTargetByName(targetName) ??
    xcodeProject.pbxTargetByName(`"${targetName}"`)
  );
}

/** The key of the target named `targetName`, written quoted or not (see `hasNativeTarget`). */
export function nativeTargetKey(
  xcodeProject: XcodeProject,
  targetName: string
): string | null {
  return (
    xcodeProject.findTargetKey(targetName) ??
    xcodeProject.findTargetKey(`"${targetName}"`)
  );
}

/**
 * Registers an app extension target in the parsed Xcode project: a group for its folder under the
 * project's top-level group, the target itself (the `xcode` library also embeds it in the host
 * app), its Sources, Resources and Frameworks phases, its build settings and the development team.
 * Without `appleTeamId` it writes no team, leaving signing to the app's own settings (Expo's
 * `ios.appleTeamId`, EAS). Callers check that the target doesn't exist yet.
 */
export function addAppExtensionTarget(
  xcodeProject: XcodeProject,
  options: AppExtensionTargetOptions
): void {
  const { targetName, appleTeamId } = options;

  const group = xcodeProject.addPbxGroup(
    options.groupFiles,
    targetName,
    targetName
  );
  const groups = xcodeProject.hash.project.objects.PBXGroup;
  Object.keys(groups).forEach((key) => {
    if (groups[key].name === undefined && groups[key].path === undefined) {
      xcodeProject.addToPbxGroup(group.uuid, key);
    }
  });

  // WORK AROUND for xcodeProject.addTarget BUG (cordova-node-xcode): single-target projects lack
  // these sections, which addTarget assumes exist.
  // https://github.com/apache/cordova-node-xcode/blob/8b98cabc5978359db88dc9ff2d4c015cba40f150/lib/pbxProject.js#L860
  const projObjects = xcodeProject.hash.project.objects;
  projObjects.PBXTargetDependency = projObjects.PBXTargetDependency || {};
  projObjects.PBXContainerItemProxy = projObjects.PBXContainerItemProxy || {};

  const target = xcodeProject.addTarget(
    targetName,
    'app_extension',
    targetName,
    options.bundleIdentifier
  );
  embedInHostPlugIns(xcodeProject, target.pbxNativeTarget.productReference);

  xcodeProject.addBuildPhase(
    options.sourceFiles,
    'PBXSourcesBuildPhase',
    'Sources',
    target.uuid
  );
  xcodeProject.addBuildPhase(
    options.resourceFiles ?? [],
    'PBXResourcesBuildPhase',
    'Resources',
    target.uuid
  );
  xcodeProject.addBuildPhase(
    [],
    'PBXFrameworksBuildPhase',
    'Frameworks',
    target.uuid
  );

  const configurations = xcodeProject.pbxXCBuildConfigurationSection();
  for (const key in configurations) {
    const buildSettings = configurations[key].buildSettings;
    if (
      buildSettings !== undefined &&
      buildSettings.PRODUCT_NAME === `"${targetName}"`
    ) {
      if (appleTeamId) {
        buildSettings.DEVELOPMENT_TEAM = appleTeamId;
      }
      Object.assign(buildSettings, {
        IPHONEOS_DEPLOYMENT_TARGET: options.iosDeploymentTarget,
        TARGETED_DEVICE_FAMILY: `"1,2"`,
        CODE_SIGN_STYLE: 'Automatic',
        SWIFT_VERSION: EXTENSION_SWIFT_VERSION,
        ...options.buildSettings,
      });
    }
  }

  if (appleTeamId) {
    xcodeProject.addTargetAttribute('DevelopmentTeam', appleTeamId, target);
    xcodeProject.addTargetAttribute('DevelopmentTeam', appleTeamId);
  }
}

type CopyFilesPhase = { files: { value: string }[] };

/**
 * `addTarget` gives the host app a new Copy Files phase that copies into its PlugIns folder, then
 * embeds the extension in the project's first phase named "Copy Files", which can belong to another
 * target or copy somewhere else. This moves the extension into the phase made for it.
 */
function embedInHostPlugIns(
  xcodeProject: XcodeProject,
  productReference: string
): void {
  const objects = xcodeProject.hash.project.objects;
  const copyPhases: Record<string, CopyFilesPhase> =
    objects.PBXCopyFilesBuildPhase;
  const hostPhases: { value: string }[] =
    xcodeProject.getFirstTarget().firstTarget.buildPhases;
  const ownPhase = copyPhases[hostPhases[hostPhases.length - 1].value];
  const isProduct = (file: { value: string }) =>
    objects.PBXBuildFile[file.value]?.fileRef === productReference;
  const holder = Object.values(copyPhases).find(
    (phase) => typeof phase === 'object' && phase.files.some(isProduct)
  ) as CopyFilesPhase;

  const file = holder.files.find(isProduct) as { value: string };
  holder.files = holder.files.filter((entry) => entry !== file);
  ownPhase.files.push(file);
}

/** Entitlements that give a target the App Group it shares with the host app. */
export function appGroupEntitlementsPlist(appGroupId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>${appGroupId}</string>
  </array>
</dict>
</plist>
`;
}
