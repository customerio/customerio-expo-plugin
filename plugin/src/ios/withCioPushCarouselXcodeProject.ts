import type { ConfigPlugin, XcodeProject } from '@expo/config-plugins';
import { withXcodeProject } from '@expo/config-plugins';
import type { ExpoConfig } from '@expo/config-types';
import path from 'path';

import {
  BUNDLE_SHORT_VERSION_TEMPLATE_REGEX,
  BUNDLE_VERSION_TEMPLATE_REGEX,
  CIO_PUSH_CAROUSEL_TARGET_NAME,
  DEFAULT_BUNDLE_SHORT_VERSION,
  DEFAULT_BUNDLE_VERSION,
} from '../helpers/constants/ios';
import { FileManagement } from '../helpers/utils/fileManagement';
import { addCustomerIOiOSProducts } from '../helpers/utils/xcodeSwiftPackages';
import type { CustomerIOPluginOptionsIOS } from '../types/cio-types';
import { getIosNativeFilesPath } from '../utils/plugin';
import {
  addAppExtensionTarget,
  appGroupEntitlementsPlist,
  hasNativeTarget,
  nativeTargetKey,
} from './appExtensionTarget';

const PLIST_FILENAME = `${CIO_PUSH_CAROUSEL_TARGET_NAME}-Info.plist`;
// A Customer.io name, so the file can't share a reference with another content extension's
// NotificationViewController.swift (node-xcode reuses a file reference with the same path).
const VIEW_CONTROLLER_FILENAME = 'CIOPushCarouselViewController.swift';
const ENTITLEMENTS_FILENAME = `${CIO_PUSH_CAROUSEL_TARGET_NAME}.entitlements`;
const CAROUSEL_SWIFT_PACKAGE_PRODUCTS = ['MessagingPushCarousel'];

/** An entry of `extra.eas.build.experimental.ios.appExtensions` (https://docs.expo.dev/build-reference/app-extensions/). */
type EasAppExtension = {
  targetName: string;
  bundleIdentifier: string;
  entitlements?: Record<string, unknown>;
};

/**
 * Adds the `CIOPushCarouselExtension` Notification Content Extension that draws push carousels, links
 * the Customer.io iOS SDK's `MessagingPushCarousel` Swift package product into it, and registers it
 * with EAS Build. The extension, the host app and the NotificationService target share
 * `pushNotification.appGroupId`: the extension writes the tapped card there for the app to open.
 */
export const withCioPushCarousel: ConfigPlugin<CustomerIOPluginOptionsIOS> = (
  configOuter,
  props
) => {
  const appGroupId = props.pushNotification?.appGroupId;
  if (!appGroupId) {
    throw new Error(
      'ios.pushNotification.carousel needs ios.pushNotification.appGroupId. The push carousel extension ' +
        'passes the tapped card to the app through that App Group.'
    );
  }
  // EAS Build reads app config before prebuild runs, so a generated target is invisible to it
  // unless the config names it. The entitlements let EAS give the extension's profile the App Group.
  // Without an iOS bundle id there is nothing to register yet, and an Android-only prebuild goes on;
  // the iOS mod below stops instead, as NotificationService does.
  const bundleIdentifier = configOuter.ios?.bundleIdentifier;
  const config: ExpoConfig = bundleIdentifier
    ? {
        ...configOuter,
        extra: addEasAppExtension(configOuter.extra, {
          targetName: CIO_PUSH_CAROUSEL_TARGET_NAME,
          bundleIdentifier: `${bundleIdentifier}.${CIO_PUSH_CAROUSEL_TARGET_NAME}`,
          entitlements: { 'com.apple.security.application-groups': [appGroupId] },
        }),
      }
    : configOuter;

  return withXcodeProject(config, async (xcodeConfig) => {
    const iosBundleIdentifier = xcodeConfig.ios?.bundleIdentifier;
    if (iosBundleIdentifier === undefined) {
      throw new Error(
        'Adding the push carousel extension failed: ios.bundleIdentifier missing from app.config.js or app.json.'
      );
    }
    const iosPath = xcodeConfig.modRequest.platformProjectRoot;

    // Rewritten on every prebuild, so a changed App Group or app version reaches an existing target.
    const extensionPath = `${iosPath}/${CIO_PUSH_CAROUSEL_TARGET_NAME}`;
    const templatePath = `${getIosNativeFilesPath()}/carousel`;
    FileManagement.mkdir(extensionPath, { recursive: true });
    FileManagement.writeFile(
      `${extensionPath}/${VIEW_CONTROLLER_FILENAME}`,
      applyAppGroupIdToViewController(
        FileManagement.readFile(`${templatePath}/${VIEW_CONTROLLER_FILENAME}`),
        appGroupId
      )
    );
    FileManagement.writeFile(
      `${extensionPath}/${PLIST_FILENAME}`,
      FileManagement.readFile(`${templatePath}/${PLIST_FILENAME}`)
        .replace(
          BUNDLE_VERSION_TEMPLATE_REGEX,
          xcodeConfig.ios?.buildNumber || DEFAULT_BUNDLE_VERSION
        )
        .replace(
          BUNDLE_SHORT_VERSION_TEMPLATE_REGEX,
          xcodeConfig.version || DEFAULT_BUNDLE_SHORT_VERSION
        )
    );
    FileManagement.writeFile(
      `${extensionPath}/${ENTITLEMENTS_FILENAME}`,
      appGroupEntitlementsPlist(appGroupId)
    );

    addPushCarouselExtensionToXcodeProject(xcodeConfig.modResults, {
      // Expo writes `ios.appleTeamId` to every target on each prebuild, but before this mod adds its
      // own, so a new extension reaches it only on the next prebuild. Taking it first keeps the
      // extension on the app's team from the start.
      appleTeamId: xcodeConfig.ios?.appleTeamId ?? props.appleTeamId,
      bundleIdentifier: `${iosBundleIdentifier}.${CIO_PUSH_CAROUSEL_TARGET_NAME}`,
    });
    addCustomerIOiOSProducts(xcodeConfig.modResults, {
      projectRoot: path.dirname(iosPath),
      targetName: CIO_PUSH_CAROUSEL_TARGET_NAME,
      products: CAROUSEL_SWIFT_PACKAGE_PRODUCTS,
    });
    return xcodeConfig;
  });
};

/**
 * Prevents an incremental prebuild from leaving a previously generated carousel extension behind
 * after carousels are turned off. node-xcode has no complete target-removal operation; Expo's clean
 * regeneration does.
 */
export const withCioPushCarouselDisableGuard: ConfigPlugin = (configOuter) => {
  return withXcodeProject(configOuter, (config) => {
    if (hasNativeTarget(config.modResults, CIO_PUSH_CAROUSEL_TARGET_NAME)) {
      throw new Error(
        'Turning off Customer.io push carousels in an existing iOS project requires a clean prebuild. ' +
          'Run `npx expo prebuild --clean --platform ios` so Expo removes the generated carousel extension.'
      );
    }
    return config;
  });
};

/** Returns `extra` with the extension in EAS's app extension list, replacing an entry for the same target. */
function addEasAppExtension(
  extra: ExpoConfig['extra'],
  appExtension: EasAppExtension
): ExpoConfig['extra'] {
  const eas = extra?.eas ?? {};
  const build = eas.build ?? {};
  const experimental = build.experimental ?? {};
  const ios = experimental.ios ?? {};
  const others = ((ios.appExtensions ?? []) as EasAppExtension[]).filter(
    (existing) => existing.targetName !== appExtension.targetName
  );
  return {
    ...extra,
    eas: {
      ...eas,
      build: {
        ...build,
        experimental: {
          ...experimental,
          ios: { ...ios, appExtensions: [...others, appExtension] },
        },
      },
    },
  };
}

/** Fills the App Group the generated view controller reads its taps from. */
function applyAppGroupIdToViewController(
  content: string,
  appGroupId: string
): string {
  return content.replace(/\{\{APP_GROUP_ID\}\}/, () =>
    JSON.stringify(appGroupId)
  );
}

/**
 * Registers the carousel extension target. Later prebuilds give the existing target the current bundle
 * id and team instead: Expo moves the app to a changed `ios.bundleIdentifier` on every prebuild, an
 * extension's bundle id has to start with the app's, and EAS prepares credentials for the current one.
 */
export function addPushCarouselExtensionToXcodeProject(
  xcodeProject: XcodeProject,
  options: {
    appleTeamId?: string;
    bundleIdentifier: string;
  }
): void {
  const targetKey = nativeTargetKey(xcodeProject, CIO_PUSH_CAROUSEL_TARGET_NAME);
  if (targetKey) {
    updateSigning(xcodeProject, targetKey, options);
    return;
  }

  addAppExtensionTarget(xcodeProject, {
    targetName: CIO_PUSH_CAROUSEL_TARGET_NAME,
    bundleIdentifier: options.bundleIdentifier,
    appleTeamId: options.appleTeamId,
    // MessagingPushCarousel needs iOS 15. Fixed, like the Live Activity widget's, so an older
    // `iosDeploymentTarget` for NotificationService can't make this target unbuildable. Devices below
    // it show the ordinary push.
    iosDeploymentTarget: '15.1',
    groupFiles: [
      VIEW_CONTROLLER_FILENAME,
      PLIST_FILENAME,
      ENTITLEMENTS_FILENAME,
    ],
    sourceFiles: [VIEW_CONTROLLER_FILENAME],
    buildSettings: {
      CODE_SIGN_ENTITLEMENTS: `${CIO_PUSH_CAROUSEL_TARGET_NAME}/${ENTITLEMENTS_FILENAME}`,
    },
  });
}

/** Sets the bundle id, and the team when there is one, the way `addAppExtensionTarget` first wrote them. */
function updateSigning(
  xcodeProject: XcodeProject,
  targetKey: string,
  { appleTeamId, bundleIdentifier }: { appleTeamId?: string; bundleIdentifier: string }
): void {
  const objects = xcodeProject.hash.project.objects;
  const list = objects.XCConfigurationList[objects.PBXNativeTarget[targetKey].buildConfigurationList];
  for (const { value } of list.buildConfigurations as { value: string }[]) {
    const buildSettings = objects.XCBuildConfiguration[value].buildSettings;
    buildSettings.PRODUCT_BUNDLE_IDENTIFIER = `"${bundleIdentifier}"`;
    if (appleTeamId) {
      buildSettings.DEVELOPMENT_TEAM = appleTeamId;
    }
  }
  if (appleTeamId) {
    xcodeProject.addTargetAttribute('DevelopmentTeam', appleTeamId, { uuid: targetKey });
  }
}
