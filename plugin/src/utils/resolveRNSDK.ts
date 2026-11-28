import fs from 'fs';
import path from 'path';
import * as semver from 'semver';

const RN_SDK_PACKAGE = 'customerio-reactnative';
const REACT_NATIVE_PACKAGE = 'react-native';

export type ResolvedRNSDK = {
  // Absolute path to the package directory.
  packageDir: string;
  // Absolute path to package.json inside that directory.
  packageJsonPath: string;
};

// Reads the installed react-native package's version starting from `fromDir`.
// Used to decide which autolinking flavor will resolve customerio-reactnative
// at pod install time, so our :path agrees with what autolinking emits:
//   - RN <0.80 ships @react-native-community/cli, which uses a lexical
//     resolution (no realpath following).
//   - RN >=0.80 routes pod autolinking through expo-modules-autolinking,
//     which realpaths.
// Returns null if react-native cannot be located or its package.json cannot
// be read; callers should default to the modern (realpath) behavior in that
// case since it has been the working path for the last several Expo SDKs.
export function tryReadRNVersion(fromDir: string): string | null {
  try {
    const direct = path.join(
      fromDir,
      'node_modules',
      REACT_NATIVE_PACKAGE,
      'package.json'
    );
    if (fs.existsSync(direct)) {
      return readVersion(direct);
    }
    const resolveFrom = require('resolve-from');
    const fallback = resolveFrom.silent(
      fromDir,
      `${REACT_NATIVE_PACKAGE}/package.json`
    );
    if (fallback) {
      return readVersion(fallback);
    }
  } catch {
    // Fall through to null.
  }
  return null;
}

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
// Probe-then-fallback so the result agrees with React Native autolinking
// across npm flat, pnpm, and yarn-workspace layouts:
//   1. `fromDir/node_modules/customerio-reactnative/package.json` — preferred.
//      Works for npm flat, pnpm (the symlinked path; we never realpath it),
//      and yarn workspaces with leaf node_modules. Matches what RN
//      autolinking emits for its pod entry, so CocoaPods sees one
//      consistent :path.
//   2. `resolve-from` walking up from `fromDir` — only used when (1) misses.
//      Handles yarn classic workspaces where the dep is hoisted to a parent
//      node_modules. yarn classic has no symlinks, so the realpath is fine.
//
// Returns null if neither finds the package, including the case where
// `resolve-from` itself can't be required (mirrors tryReadRNVersion's
// graceful-failure shape so callers can rely on the documented contract).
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
        packageDir: path.dirname(directPkgJson),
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
        packageDir: path.dirname(fallbackPkgJson),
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
