import fs from 'fs';
import path from 'path';
import * as semver from 'semver';

const RN_SDK_PACKAGE = 'customerio-reactnative';

export type ResolvedRNSDK = {
  // Absolute path to package.json inside that directory.
  packageJsonPath: string;
};

function readVersion(pkgJsonPath: string): string | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

// Resolves the customerio-reactnative SDK location starting from `fromDir`.
//
// Probe-then-fallback across npm flat, pnpm, and yarn-workspace layouts:
//   1. `fromDir/node_modules/customerio-reactnative/package.json` — preferred.
//      Works for npm flat, pnpm (the symlinked path) and yarn workspaces with
//      leaf node_modules.
//   2. `resolve-from` walking up from `fromDir` — only used when (1) misses.
//      Handles yarn classic workspaces where the dep is hoisted to a parent
//      node_modules.
//
// Returns null if neither finds the package, including the case where
// `resolve-from` itself can't be required.
export function tryResolveRNSDK(fromDir: string): ResolvedRNSDK | null {
  try {
    const directPkgJson = path.join(
      fromDir,
      'node_modules',
      RN_SDK_PACKAGE,
      'package.json'
    );
    if (fs.existsSync(directPkgJson)) {
      return {
        packageJsonPath: directPkgJson,
      };
    }

    const resolveFrom = require('resolve-from');
    const fallbackPkgJson = resolveFrom.silent(
      fromDir,
      `${RN_SDK_PACKAGE}/package.json`
    );
    if (fallbackPkgJson) {
      return {
        packageJsonPath: fallbackPkgJson,
      };
    }
  } catch {
    // Fall through to null. resolveRNSDK() turns this into a clear
    // "customerio-reactnative was not found" error for the caller.
  }

  return null;
}

// Reads the installed customerio-reactnative version starting from `fromDir`.
// Returns null if the package or its version cannot be read.
export function tryReadRNSDKVersion(fromDir: string): string | null {
  const resolved = tryResolveRNSDK(fromDir);
  return resolved ? readVersion(resolved.packageJsonPath) : null;
}

// First customerio-reactnative version whose podspec gets the Customer.io iOS SDK from its Swift
// package (through React Native's `spm_dependency`) instead of from CocoaPods pods.
export const MIN_RN_SDK_VERSION_FOR_SWIFT_PACKAGES = '8.0.0';

// Stops prebuild when an older customerio-reactnative is installed. This plugin no longer writes the
// pod lines that version needs, and it links the extensions to the iOS SDK's Swift package, so the
// app would either miss the modules it imports or carry two copies of the SDK. An unreadable version
// is let through: `pod install` still reports what it can't find.
export function assertRNSDKUsesSwiftPackages(fromDir: string): void {
  const installed = tryReadRNSDKVersion(fromDir);
  const coerced = installed ? semver.coerce(installed) : null;
  if (installed && coerced && semver.lt(coerced, MIN_RN_SDK_VERSION_FOR_SWIFT_PACKAGES)) {
    throw new Error(
      `This version of customerio-expo-plugin needs ${RN_SDK_PACKAGE} ${MIN_RN_SDK_VERSION_FOR_SWIFT_PACKAGES} or later, ` +
        `but ${installed} is installed. From ${MIN_RN_SDK_VERSION_FOR_SWIFT_PACKAGES}, the Customer.io iOS SDK comes from its ` +
        `Swift package instead of CocoaPods pods. Update ${RN_SDK_PACKAGE}, or keep customerio-expo-plugin 4.x.`
    );
  }
}

// First customerio-ios release with the `MessagingPushCarousel` product the carousel extension links.
export const MIN_IOS_SDK_VERSION_FOR_PUSH_CAROUSELS = '5.7.0';

// Stops prebuild when carousels are on and the installed customerio-reactnative builds against an iOS
// SDK without them. Otherwise Xcode fails only later, when it can't find the extension's product.
export function assertIOSSDKSupportsPushCarousels(fromDir: string): void {
  const iosVersion = readCustomerIOiOSVersion(fromDir);
  if (semver.lt(iosVersion, MIN_IOS_SDK_VERSION_FOR_PUSH_CAROUSELS)) {
    throw new Error(
      `Push carousels need the Customer.io iOS SDK ${MIN_IOS_SDK_VERSION_FOR_PUSH_CAROUSELS} or later, but ` +
        `${RN_SDK_PACKAGE} ${tryReadRNSDKVersion(fromDir)} uses ${iosVersion}. Update ${RN_SDK_PACKAGE}, or turn ` +
        `off ios.pushNotification.carousel.`
    );
  }
}

// The exact customerio-ios version the installed customerio-reactnative builds against, read from
// its package.json (`"cioNativeiOSSdkVersion": "= 5.3.1"` -> `5.3.1`). The extensions the plugin
// generates must link this same version: the app's pods and the app's own project resolve
// customerio-ios in one Swift package graph, and two different exact versions can't both resolve.
export function readCustomerIOiOSVersion(fromDir: string): string {
  const { packageJsonPath } = resolveRNSDK(fromDir);
  let declared: unknown;
  try {
    declared = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8')).cioNativeiOSSdkVersion;
  } catch {
    declared = undefined;
  }
  const version =
    typeof declared === 'string' ? declared.trim().replace(/^=\s*/, '') : '';
  if (!semver.valid(version)) {
    throw new Error(
      `Could not read the Customer.io iOS SDK version from ${packageJsonPath}: expected ` +
        `"cioNativeiOSSdkVersion" to be an exact version such as "= 5.3.1", found ${JSON.stringify(declared)}. ` +
        `Reinstall ${RN_SDK_PACKAGE}.`
    );
  }
  return version;
}

// Same as tryResolveRNSDK but throws a clear error when the package is missing.
export function resolveRNSDK(fromDir: string): ResolvedRNSDK {
  const resolved = tryResolveRNSDK(fromDir);
  if (!resolved) {
    throw new Error(
      `${RN_SDK_PACKAGE} was not found relative to ${fromDir}. ` +
      `Ensure it is installed in your project (or in a parent workspace's node_modules).`
    );
  }
  return resolved;
}
