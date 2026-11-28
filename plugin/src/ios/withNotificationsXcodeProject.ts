import type { ConfigPlugin, XcodeProject } from '@expo/config-plugins';
import { withXcodeProject } from '@expo/config-plugins';
import path from 'path';

import { PLATFORM } from '../helpers/constants/common';
import {
  CIO_NOTIFICATION_TARGET_NAME,
  CIO_REGISTER_PUSHNOTIFICATION_SNIPPET,
  DEFAULT_BUNDLE_VERSION,
} from '../helpers/constants/ios';
import { escapeForStringLiteral, resolveRegion } from '../helpers/utils/cdpApiKey';
import { replaceCodeByRegex } from '../helpers/utils/codeInjection';
import {
  addCustomerIOiOSProducts,
  linkedSwiftPackageProducts,
} from '../helpers/utils/xcodeSwiftPackages';
import type { CustomerIOPluginOptionsIOS, RichPushConfig } from '../types/cio-types';
import { logger } from '../utils/logger';
import { getIosNativeFilesPath } from '../utils/plugin';
import { validateRichPushConfig, validateString } from '../utils/validation';
import { FileManagement } from './../helpers/utils/fileManagement';
import { isExpoVersion53OrHigher, isFcmPushProvider } from './utils';

const PLIST_FILENAME = `${CIO_NOTIFICATION_TARGET_NAME}-Info.plist`;
const ENV_FILENAME = 'Env.swift';

// NSE source files registered in the Xcode group AND copied to the target
// directory. Single source of truth — both `addNotificationServiceExtensionToXcodeProject`
// (registers them in the PBXGroup) and `addRichPushXcodeProj` (copies them
// from the plugin's native-files dir) read the same arrays. Keeping these
// in sync is load-bearing: the Xcode group must reference the same files
// that exist on disk, or the build fails with "no such file" / unresolved
// references.
const NSE_PLATFORM_SPECIFIC_FILES = ['NotificationService.swift'];
const NSE_COMMON_FILES = [
  PLIST_FILENAME,
  'NotificationService.h',
  'NotificationService.m',
  ENV_FILENAME,
];

const TARGETED_DEVICE_FAMILY = `"1,2"`;
// Matches the Swift version of the host app target, which comes from Expo's iOS template (5.0).
// CocoaPods derives the version of a Swift pod without `swift_versions` from the targets that
// integrate it, and fails `pod install` when the app and the NSE disagree. Update this if the
// template changes. Kept a string so it is written as `5.0`, not `5`.
const NSE_SWIFT_VERSION = '5.0';
// What earlier plugin versions wrote to the NSE target. Only this exact value is migrated, so a
// Swift version the user set themselves is never changed.
const LEGACY_NSE_SWIFT_VERSION = '4.2';

const addNotificationServiceExtension = async (
  options: CustomerIOPluginOptionsIOS,
  xcodeProject: XcodeProject,
  isExpo53OrHigher: boolean,
) => {
  try {
    // PushService file is only needed for pre-Expo 53 code generation
    if (options.pushNotification && !isExpo53OrHigher) {
      await addPushNotificationFile(options, xcodeProject);
    }

    if (options.pushNotification?.useRichPush === true) {
      await addRichPushXcodeProj(options, xcodeProject);
    } else {
      keepRetainedNseBuilding(options, xcodeProject);
    }
    return xcodeProject;
  } catch (error: unknown) {
    // Fail the prebuild. The Podfile mod runs after this one and drops a 4.x project's extension pods,
    // so carrying on would report success for an extension that can't compile, or none at all.
    throw new Error(
      `Adding the Customer.io Notification Service Extension failed: ${String(error)}`
    );
  }
};

export const withCioNotificationsXcodeProject: ConfigPlugin<
  CustomerIOPluginOptionsIOS
> = (configOuter, props) => {
  return withXcodeProject(configOuter, async (config) => {
    const { modRequest, ios, version: bundleShortVersion } = config;
    const { appleTeamId, iosDeploymentTarget } = props;

    if (ios === undefined)
      throw new Error(
        'Adding NotificationServiceExtension failed: ios config missing from app.config.js or app.json.'
      );

    // projectName and platformProjectRoot translates to appName and iosPath in addNotificationServiceExtension()
    const { projectName, platformProjectRoot } = modRequest;
    const { bundleIdentifier, buildNumber } = ios;

    if (bundleShortVersion === undefined) {
      throw new Error(
        'Adding NotificationServiceExtension failed: version missing from app.config.js or app.json'
      );
    }

    if (bundleIdentifier === undefined) {
      throw new Error(
        'Adding NotificationServiceExtension failed: ios.bundleIdentifier missing from app.config.js or app.json'
      );
    }

    if (projectName === undefined) {
      throw new Error(
        'Adding NotificationServiceExtension failed: name missing from app.config.js or app.json'
      );
    }

    const options = {
      ...props,
      appleTeamId,
      bundleIdentifier,
      bundleShortVersion,
      bundleVersion: buildNumber || DEFAULT_BUNDLE_VERSION,
      iosPath: platformProjectRoot,
      appName: projectName,
      iosDeploymentTarget,
    } satisfies CustomerIOPluginOptionsIOS;

    config.modResults = await addNotificationServiceExtension(
      options,
      config.modResults,
      isExpoVersion53OrHigher(configOuter),
    );

    return config;
  });
};

const NSE_ENTITLEMENTS_FILENAME = 'NotificationService.entitlements';

export type AddNseTargetToXcodeProjectOptions = {
  appleTeamId?: string;
  bundleIdentifier?: string;
  iosDeploymentTarget?: string;
  appGroupId?: string;
};

const unquote = (value: unknown): string => String(value).replace(/^"|"$/g, '');

/**
 * Existing NotificationService targets keep the Swift version older plugin versions gave them,
 * because the target is only created once. Moves the legacy value to `NSE_SWIFT_VERSION` so
 * incremental `expo prebuild` runs fix projects that already have the target.
 */
export function migrateLegacyNseSwiftVersion(xcodeProject: XcodeProject): void {
  const configurations = xcodeProject.pbxXCBuildConfigurationSection();
  for (const key in configurations) {
    const buildSettings = configurations[key]?.buildSettings;
    if (
      buildSettings !== undefined &&
      unquote(buildSettings.PRODUCT_NAME) === CIO_NOTIFICATION_TARGET_NAME &&
      unquote(buildSettings.SWIFT_VERSION) === LEGACY_NSE_SWIFT_VERSION
    ) {
      buildSettings.SWIFT_VERSION = NSE_SWIFT_VERSION;
    }
  }
}

/**
 * The `xcode` library writes a new target's name quoted, and CocoaPods rewrites it unquoted, so a
 * project prebuilt again before `pod install` has the quoted form.
 */
const hasNotificationServiceTarget = (xcodeProject: XcodeProject): boolean =>
  Boolean(
    xcodeProject.pbxTargetByName(CIO_NOTIFICATION_TARGET_NAME) ??
      xcodeProject.pbxTargetByName(`"${CIO_NOTIFICATION_TARGET_NAME}"`)
  );

/**
 * Mutates the parsed XcodeProject to register the rich-push NotificationService
 * extension target: creates a PBXGroup for its files, registers the group under
 * the project's top-level group, adds the app_extension target, wires three
 * build phases (Sources, Resources, Frameworks), configures the target's build
 * settings (DEVELOPMENT_TEAM, IPHONEOS_DEPLOYMENT_TARGET, code-sign style,
 * Swift version, and CODE_SIGN_ENTITLEMENTS when `appGroupId` is set), and
 * stamps the development team attribute on both the new target and the
 * project's main target attributes.
 *
 * Idempotent — if a target named `CIO_NOTIFICATION_TARGET_NAME` is already present, only the
 * legacy Swift version is migrated (see `migrateLegacyNseSwiftVersion`).
 */
export function addNotificationServiceExtensionToXcodeProject(
  xcodeProject: XcodeProject,
  options: AddNseTargetToXcodeProjectOptions,
): XcodeProject {
  if (hasNotificationServiceTarget(xcodeProject)) {
    logger.warn(
      `${CIO_NOTIFICATION_TARGET_NAME} already exists in project. Skipping...`,
    );
    migrateLegacyNseSwiftVersion(xcodeProject);
    return xcodeProject;
  }

  const { appleTeamId, bundleIdentifier, iosDeploymentTarget, appGroupId } = options;

  // The entitlements file is generated (not copied from source), so it's listed separately
  // for the Xcode group so it appears in the file navigator.
  const allGroupFiles = [
    ...NSE_PLATFORM_SPECIFIC_FILES,
    ...NSE_COMMON_FILES,
    ...(appGroupId ? [NSE_ENTITLEMENTS_FILENAME] : []),
  ];

  // Create new PBXGroup for the extension
  const extGroup = xcodeProject.addPbxGroup(
    allGroupFiles,
    CIO_NOTIFICATION_TARGET_NAME,
    CIO_NOTIFICATION_TARGET_NAME,
  );

  // Add the new PBXGroup to the top level group. This makes the
  // files / folder appear in the file explorer in Xcode.
  const groups = xcodeProject.hash.project.objects.PBXGroup;
  Object.keys(groups).forEach((key) => {
    if (groups[key].name === undefined && groups[key].path === undefined) {
      xcodeProject.addToPbxGroup(extGroup.uuid, key);
    }
  });

  // WORK AROUND for codeProject.addTarget BUG
  // Xcode projects don't contain these if there is only one target
  // An upstream fix should be made to the code referenced in this link:
  //   - https://github.com/apache/cordova-node-xcode/blob/8b98cabc5978359db88dc9ff2d4c015cba40f150/lib/pbxProject.js#L860
  const projObjects = xcodeProject.hash.project.objects;
  projObjects.PBXTargetDependency = projObjects.PBXTargetDependency || {};
  projObjects.PBXContainerItemProxy = projObjects.PBXContainerItemProxy || {};

  // Add the NSE target. This also adds PBXTargetDependency and PBXContainerItemProxy.
  const nseTarget = xcodeProject.addTarget(
    CIO_NOTIFICATION_TARGET_NAME,
    'app_extension',
    CIO_NOTIFICATION_TARGET_NAME,
    `${bundleIdentifier}.richpush`,
  );

  // Add build phases to the new target
  xcodeProject.addBuildPhase(
    ['NotificationService.m', 'NotificationService.swift', 'Env.swift'],
    'PBXSourcesBuildPhase',
    'Sources',
    nseTarget.uuid,
  );
  xcodeProject.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', nseTarget.uuid);
  xcodeProject.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', nseTarget.uuid);

  // Edit the Deployment info of the target
  const configurations = xcodeProject.pbxXCBuildConfigurationSection();
  for (const key in configurations) {
    if (
      typeof configurations[key].buildSettings !== 'undefined' &&
      configurations[key].buildSettings.PRODUCT_NAME ===
        `"${CIO_NOTIFICATION_TARGET_NAME}"`
    ) {
      const buildSettingsObj = configurations[key].buildSettings;
      buildSettingsObj.DEVELOPMENT_TEAM = appleTeamId;
      buildSettingsObj.IPHONEOS_DEPLOYMENT_TARGET = iosDeploymentTarget || '15.1';
      buildSettingsObj.TARGETED_DEVICE_FAMILY = TARGETED_DEVICE_FAMILY;
      buildSettingsObj.CODE_SIGN_STYLE = 'Automatic';
      buildSettingsObj.SWIFT_VERSION = NSE_SWIFT_VERSION;
      if (appGroupId) {
        buildSettingsObj.CODE_SIGN_ENTITLEMENTS = `${CIO_NOTIFICATION_TARGET_NAME}/${NSE_ENTITLEMENTS_FILENAME}`;
      }
    }
  }

  // Add development team to the target & the main
  xcodeProject.addTargetAttribute('DevelopmentTeam', appleTeamId, nseTarget);
  xcodeProject.addTargetAttribute('DevelopmentTeam', appleTeamId);

  return xcodeProject;
}

/**
 * Links the push module the generated NotificationService.swift imports, as the Customer.io iOS SDK's
 * Swift package at the installed SDK's version. A target an earlier plugin version created (with the
 * customerio-reactnative-richpush pod) gains the package in place, keeping its sources and signing.
 */
const linkNseSwiftPackage = (
  xcodeProject: XcodeProject,
  iosPath: string,
  isFcmProvider: boolean,
) => {
  addCustomerIOiOSProducts(xcodeProject, {
    projectRoot: path.dirname(iosPath),
    targetName: CIO_NOTIFICATION_TARGET_NAME,
    products: [isFcmProvider ? 'MessagingPushFCM' : 'MessagingPushAPN'],
  });
};

/**
 * The push provider an existing extension was generated for, from the module its NotificationService.swift
 * imports. Prebuild only creates the extension's files once, so a later provider change doesn't reach it.
 */
const existingNseProvider = (
  iosPath: string,
  xcodeProject: XcodeProject,
): 'apn' | 'fcm' | undefined => {
  const compiled = compiledSwiftSources(xcodeProject, iosPath, CIO_NOTIFICATION_TARGET_NAME);
  const sources =
    compiled.length > 0
      ? compiled
      : [`${iosPath}/${CIO_NOTIFICATION_TARGET_NAME}/NotificationService.swift`];
  for (const sourcePath of sources.filter((source) => FileManagement.exists(source))) {
    const source = FileManagement.readFile(sourcePath);
    if (/^\s*import\s+CioMessagingPushFCM\b/m.test(source)) return 'fcm';
    if (/^\s*import\s+CioMessagingPushAPN\b/m.test(source)) return 'apn';
  }
  // The source may be gone. Then the push module an earlier 5.x prebuild linked records it, and a 4.x
  // project still has its extension's pod in the Podfile: this mod runs before the Podfile mod, which only
  // drops that pod once the extension links the package.
  const linked = linkedSwiftPackageProducts(xcodeProject, CIO_NOTIFICATION_TARGET_NAME) ?? [];
  if (linked.includes('MessagingPushFCM')) return 'fcm';
  if (linked.includes('MessagingPushAPN')) return 'apn';
  return legacyNseProvider(`${iosPath}/Podfile`);
};

/**
 * Paths of the Swift files a target compiles, wherever the app moved or renamed them, resolved through the
 * project's groups the way Xcode resolves them.
 */
const compiledSwiftSources = (
  xcodeProject: XcodeProject,
  iosPath: string,
  targetName: string,
): string[] => {
  // The `xcode` library types parsed pbxproj objects as `any`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type PbxObject = Record<string, any>;
  const objects: Record<string, PbxObject> = xcodeProject.hash.project.objects;
  const entries = (isa: string): [string, PbxObject][] =>
    Object.entries(objects[isa] ?? {}).filter(([key]) => !key.endsWith('_comment'));
  const target = entries('PBXNativeTarget').find(
    ([, candidate]) => unquote(candidate.name) === targetName,
  )?.[1];
  if (!target) {
    return [];
  }

  const groups = { ...objects.PBXGroup, ...objects.PBXVariantGroup };
  const parentOf = new Map<string, string>();
  for (const [id, group] of [...entries('PBXGroup'), ...entries('PBXVariantGroup')]) {
    for (const child of group.children ?? []) {
      parentOf.set(child.value, id);
    }
  }
  const pathOf = (id: string, entry: PbxObject): string => {
    const segments: string[] = [];
    let currentId: string | undefined = id;
    let current: PbxObject | undefined = entry;
    while (current) {
      if (current.path) segments.unshift(unquote(current.path));
      const tree = unquote(current.sourceTree);
      if (tree === '<absolute>') return path.join(...segments);
      if (tree !== '<group>') break;
      currentId = currentId ? parentOf.get(currentId) : undefined;
      current = currentId ? groups[currentId] : undefined;
    }
    return path.join(iosPath, ...segments);
  };

  return ((target.buildPhases ?? []) as { value: string }[])
    .flatMap((phase) => objects.PBXSourcesBuildPhase?.[phase.value]?.files ?? [])
    .map((file: { value: string }) => objects.PBXBuildFile?.[file.value]?.fileRef as string | undefined)
    .filter((ref): ref is string => ref !== undefined && objects.PBXFileReference?.[ref] !== undefined)
    .filter((ref) => unquote(objects.PBXFileReference[ref].path).endsWith('.swift'))
    .map((ref) => pathOf(ref, objects.PBXFileReference[ref]));
};

const legacyNseProvider = (podfilePath: string): 'apn' | 'fcm' | undefined => {
  if (!FileManagement.exists(podfilePath)) {
    return undefined;
  }
  const match = FileManagement.readFile(podfilePath).match(
    /^\s*pod[\s(]+['"]customerio-reactnative-richpush\/(apn|fcm)['"]/m
  );
  return match ? (match[1] as 'apn' | 'fcm') : undefined;
};

/**
 * Links an extension an earlier prebuild generated to the push module its source imports, so it keeps
 * building, and says when it no longer matches the config: after `useRichPush` is turned off, or after the
 * provider changes. Only a clean prebuild removes or regenerates it; 4.x left its pods in place too.
 */
const linkExistingNse = (options: CustomerIOPluginOptionsIOS, xcodeProject: XcodeProject) => {
  const configured = isFcmPushProvider(options) ? 'fcm' : 'apn';
  const richPush = options.pushNotification?.useRichPush === true;
  const provider = existingNseProvider(options.iosPath, xcodeProject) ?? (richPush ? configured : undefined);
  if (!provider) {
    logger.warn(
      `ios.pushNotification.useRichPush is off, and Customer.io can't tell which push module the ` +
        `${CIO_NOTIFICATION_TARGET_NAME} extension an earlier prebuild generated needs, so it isn't linked to ` +
        'Customer.io and may not build. Run `npx expo prebuild --clean --platform ios` to remove it.'
    );
    return;
  }
  linkNseSwiftPackage(xcodeProject, options.iosPath, provider === 'fcm');

  const reason = !richPush
      ? 'ios.pushNotification.useRichPush is off'
      : provider !== configured
        ? `the push provider is now ${configured}, but the extension was generated for ${provider}`
        : undefined;
  if (reason) {
    logger.warn(
      `${reason}. The ${CIO_NOTIFICATION_TARGET_NAME} extension an earlier prebuild generated stays as it is and ` +
        'linked to Customer.io. Run `npx expo prebuild --clean --platform ios` to regenerate it.'
    );
  }
};

const keepRetainedNseBuilding = (
  options: CustomerIOPluginOptionsIOS,
  xcodeProject: XcodeProject,
) => {
  if (hasNotificationServiceTarget(xcodeProject)) {
    linkExistingNse(options, xcodeProject);
  }
};

const addRichPushXcodeProj = async (
  options: CustomerIOPluginOptionsIOS,
  xcodeProject: XcodeProject,
) => {
  const {
    appleTeamId,
    bundleIdentifier,
    bundleShortVersion,
    bundleVersion,
    iosPath,
    iosDeploymentTarget,
  } = options;

  const isFcmProvider = isFcmPushProvider(options);
  const appGroupId = options.pushNotification?.appGroupId;

  // Skip the rest of the work if the NSE target is already in place. The pbxproj-mutating
  // helper has its own idempotency check, but bailing out here also avoids redundant file
  // copies and entitlements writes when prebuild re-runs against an already-prepared project.
  if (hasNotificationServiceTarget(xcodeProject)) {
    logger.warn(
      `${CIO_NOTIFICATION_TARGET_NAME} already exists in project. Skipping...`,
    );
    migrateLegacyNseSwiftVersion(xcodeProject);
    linkExistingNse(options, xcodeProject);
    return;
  }

  const nsePath = `${iosPath}/${CIO_NOTIFICATION_TARGET_NAME}`;
  FileManagement.mkdir(nsePath, { recursive: true });

  // Write NSE entitlements file only when appGroupId is explicitly configured
  if (appGroupId) {
    const nseEntitlementsContent = `<?xml version="1.0" encoding="UTF-8"?>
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
    FileManagement.writeFile(`${nsePath}/${NSE_ENTITLEMENTS_FILENAME}`, nseEntitlementsContent);
  }

  const getTargetFile = (filename: string) => `${nsePath}/${filename}`;

  // Copy platform-specific files
  NSE_PLATFORM_SPECIFIC_FILES.forEach((filename) => {
    FileManagement.copyFile(
      `${getIosNativeFilesPath()}/${isFcmProvider ? 'fcm' : 'apn'}/${filename}`,
      getTargetFile(filename),
    );
  });

  // Copy common files
  NSE_COMMON_FILES.forEach((filename) => {
    FileManagement.copyFile(
      `${getIosNativeFilesPath()}/common/${filename}`,
      getTargetFile(filename),
    );
  });

  /* MODIFY COPIED EXTENSION FILES */
  updateNseInfoPlist({
    bundleVersion,
    bundleShortVersion,
    infoPlistTargetFile: getTargetFile(PLIST_FILENAME),
  });
  updateNseEnv(getTargetFile(ENV_FILENAME), options.pushNotification?.env);
  updateNseNotificationService(
    getTargetFile('NotificationService.swift'),
    appGroupId,
    options.pushNotification?.apiHost,
  );

  // Register the NSE target in the parsed Xcode project
  addNotificationServiceExtensionToXcodeProject(xcodeProject, {
    appleTeamId,
    bundleIdentifier,
    iosDeploymentTarget,
    appGroupId,
  });
  linkNseSwiftPackage(xcodeProject, iosPath, isFcmProvider);
};

/**
 * Pure string transform: substitutes the `{{BUNDLE_VERSION}}` and
 * `{{BUNDLE_SHORT_VERSION}}` placeholders in the NSE Info.plist template.
 * Either or both may be provided; missing values leave the corresponding
 * placeholder untouched.
 */
export function applyBundleVersionToNsePlist(
  content: string,
  payload: { bundleVersion?: string; bundleShortVersion?: string }
): string {
  let next = content;
  if (payload.bundleVersion) {
    next = replaceCodeByRegex(next, /\{\{BUNDLE_VERSION\}\}/, payload.bundleVersion);
  }
  if (payload.bundleShortVersion) {
    next = replaceCodeByRegex(next, /\{\{BUNDLE_SHORT_VERSION\}\}/, payload.bundleShortVersion);
  }
  return next;
}

const updateNseInfoPlist = (payload: {
  bundleVersion?: string;
  bundleShortVersion?: string;
  infoPlistTargetFile: string;
}) => {
  const next = applyBundleVersionToNsePlist(
    FileManagement.readFile(payload.infoPlistTargetFile),
    payload,
  );
  FileManagement.writeFile(payload.infoPlistTargetFile, next);
};

/**
 * Pure string transform: substitutes the `{{APP_GROUP_ID_BUILDER_LINE}}`
 * placeholder in NotificationService.swift with either the configured
 * appGroupId builder line or an empty string.
 */
export function applyAppGroupIdToNotificationService(
  content: string,
  appGroupId?: string
): string {
  const builderLine = appGroupId
    ? `        .appGroupId(${JSON.stringify(appGroupId)})\n`
    : '';
  return replaceCodeByRegex(content, /\{\{APP_GROUP_ID_BUILDER_LINE\}\}/, builderLine);
}

/**
 * Pure string transform: substitutes the `{{API_HOST_BUILDER_LINE}}`
 * placeholder in NotificationService.swift with either the configured
 * apiHost builder line or an empty string.
 */
export function applyApiHostToNotificationService(
  content: string,
  apiHost?: string
): string {
  const valid = validateString(apiHost, 'apiHost', 'NotificationServiceExtension');
  const host = valid ? apiHost?.trim() : undefined;
  const builderLine = host
    ? `        .apiHost("${escapeForStringLiteral(host, PLATFORM.IOS)}")\n`
    : '';
  return content.replace(/\{\{API_HOST_BUILDER_LINE\}\}/, () => builderLine);
}

const updateNseNotificationService = (
  notificationServiceFile: string,
  appGroupId?: string,
  apiHost?: string,
) => {
  const withApiHost = applyApiHostToNotificationService(
    FileManagement.readFile(notificationServiceFile),
    apiHost,
  );
  const next = applyAppGroupIdToNotificationService(withApiHost, appGroupId);
  FileManagement.writeFile(notificationServiceFile, next);
};

/**
 * Pure string transform: substitutes the `{{CDP_API_KEY}}` and `{{REGION}}`
 * placeholders in the NSE Env.swift template. A missing region comes from the
 * key prefix (pk_eu_) when it has one, otherwise an invalid region falls back to
 * `Region.US` and logs a warning.
 */
export function applyRichPushConfigToEnv(
  content: string,
  richPushConfig?: RichPushConfig,
): string {
  const cdpApiKey = richPushConfig?.cdpApiKey;
  // Covers an env set directly in app config too, which never goes through mergeConfigWithEnvValues
  const region = resolveRegion(richPushConfig?.region, cdpApiKey);

  const escapedKey = escapeForStringLiteral(cdpApiKey || 'MISSING_API_KEY', PLATFORM.IOS);
  let next = content.replace(/\{\{CDP_API_KEY\}\}/, () => escapedKey);

  const regionKey = region?.toLowerCase() ?? '';
  const regionMap = { us: 'Region.US', eu: 'Region.EU' } as const;
  const mappedRegion = regionMap[regionKey as keyof typeof regionMap];
  if (!mappedRegion) {
    logger.warn(
      `${regionKey} is an invalid region. Please use the values from the docs: https://docs.customer.io/integrations/sdk/expo/getting-started/packages-options/#configuring-the-expo-plugin`
    );
    next = replaceCodeByRegex(next, /\{\{REGION\}\}/, regionMap.us);
  } else {
    next = replaceCodeByRegex(next, /\{\{REGION\}\}/, mappedRegion);
  }
  return next;
}

const updateNseEnv = (
  envFileName: string,
  richPushConfig?: RichPushConfig
) => {
  if (!validateRichPushConfig(richPushConfig)) {
    return;
  }
  const next = applyRichPushConfigToEnv(
    FileManagement.readFile(envFileName),
    richPushConfig,
  );
  FileManagement.writeFile(envFileName, next);
};

async function addPushNotificationFile(
  options: CustomerIOPluginOptionsIOS,
  xcodeProject: XcodeProject
) {
  // Maybe copy a different file with FCM config based on config
  const { iosPath, appName } = options;
  const isFcmProvider = isFcmPushProvider(options);
  // PushService.swift is platform-specific and always lives in the platform folder
  const sourceFile = `${isFcmProvider ? 'fcm' : 'apn'}/PushService.swift`;
  const targetFileName = 'PushService.swift';
  const appPath = `${iosPath}/${appName}`;
  const getTargetFile = (filename: string) => `${appPath}/${filename}`;
  const targetFile = getTargetFile(targetFileName);

  // Check whether {file} exists in the project. If false, then add the file
  // If {file} exists then skip and return
  if (!FileManagement.exists(getTargetFile(targetFileName))) {
    FileManagement.mkdir(appPath, {
      recursive: true,
    });

    FileManagement.copyFile(
      `${getIosNativeFilesPath()}/${sourceFile}`,
      targetFile
    );
  } else {
    logger.info(`${getTargetFile(targetFileName)} already exists. Skipping...`);
    return;
  }

  updatePushFile(options, targetFile);

  const group = xcodeProject.pbxCreateGroup('CustomerIONotifications');
  const classesKey = xcodeProject.findPBXGroupKey({ name: `${appName}` });
  xcodeProject.addToPbxGroup(group, classesKey);

  xcodeProject.addSourceFile(`${appName}/${targetFileName}`, null, group);
}

/**
 * Pure string transform: substitutes every PushService.swift placeholder
 * (`{{REGISTER_SNIPPET}}`, `{{CDP_API_KEY}}`, `{{REGION}}`,
 * `{{AUTO_TRACK_PUSH_EVENTS}}`, `{{AUTO_FETCH_DEVICE_TOKEN}}`,
 * `{{SHOW_PUSH_APP_IN_FOREGROUND}}`, `{{APP_GROUP_ID_BUILDER_LINE}}`) using
 * the configured push-notification options. Validation of the rich-push
 * config (cdpApiKey/region required) is the wrapper's responsibility.
 */
export function applyConfigToPushFile(
  content: string,
  options: CustomerIOPluginOptionsIOS,
): string {
  const richPushConfig = options.pushNotification?.env;
  const { cdpApiKey, region } = richPushConfig || {
    cdpApiKey: 'MISSING_API_KEY',
    region: undefined,
  };
  const disableNotificationRegistration =
    options.pushNotification?.disableNotificationRegistration;

  // unless this property is explicitly set to true, push notification
  // registration will be added to the AppDelegate
  const registerSnippet = disableNotificationRegistration !== true
    ? CIO_REGISTER_PUSHNOTIFICATION_SNIPPET
    : '';

  let next = replaceCodeByRegex(content, /\{\{REGISTER_SNIPPET\}\}/, registerSnippet);
  const escapedKey = escapeForStringLiteral(cdpApiKey, PLATFORM.IOS);
  next = next.replace(/\{\{CDP_API_KEY\}\}/, () => escapedKey);

  if (region) {
    next = replaceCodeByRegex(next, /\{\{REGION\}\}/, region.toUpperCase());
  }

  const autoTrackPushEvents =
    options.pushNotification?.autoTrackPushEvents !== false;
  next = replaceCodeByRegex(
    next,
    /\{\{AUTO_TRACK_PUSH_EVENTS\}\}/,
    autoTrackPushEvents.toString(),
  );

  const autoFetchDeviceToken =
    options.pushNotification?.autoFetchDeviceToken !== false;
  next = replaceCodeByRegex(
    next,
    /\{\{AUTO_FETCH_DEVICE_TOKEN\}\}/,
    autoFetchDeviceToken.toString(),
  );

  const showPushAppInForeground =
    options.pushNotification?.showPushAppInForeground !== false;
  next = replaceCodeByRegex(
    next,
    /\{\{SHOW_PUSH_APP_IN_FOREGROUND\}\}/,
    showPushAppInForeground.toString(),
  );

  const appGroupId = options.pushNotification?.appGroupId;
  const appGroupIdBuilderLine = appGroupId
    ? `        .appGroupId(${JSON.stringify(appGroupId)})\n`
    : '';
  next = replaceCodeByRegex(
    next,
    /\{\{APP_GROUP_ID_BUILDER_LINE\}\}/,
    appGroupIdBuilderLine,
  );

  return next;
}

const updatePushFile = (
  options: CustomerIOPluginOptionsIOS,
  envFileName: string
) => {
  const richPushConfig = options.pushNotification?.env;
  if (!validateRichPushConfig(richPushConfig)) {
    return;
  }
  const next = applyConfigToPushFile(FileManagement.readFile(envFileName), options);
  FileManagement.writeFile(envFileName, next);
};
