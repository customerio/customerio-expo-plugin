import { logger } from '../../utils/logger';

/**
 * The optional Customer.io iOS modules the app links. customerio-reactnative's podspec reads them
 * from Podfile globals; with none set it falls back to the app's android/gradle.properties, which an
 * iOS-only prebuild doesn't have and which has no Live Activities key. So the plugin always writes
 * all three.
 */
export type CioModuleSwitches = {
  locationEnabled: boolean;
  /** Geofence needs the Location module too, so it turns location on as well. */
  geofenceEnabled: boolean;
  liveActivitiesEnabled: boolean;
};

const SWITCHES_BLOCK_START = '# --- CustomerIO Module Switches START ---';
const SWITCHES_BLOCK_END = '# --- CustomerIO Module Switches END ---';

/**
 * Blocks customerio-expo-plugin 4.x wrote: the app target's customerio-reactnative subspec line and
 * the extension targets' Customer.io pods. Customer.io ships no pods any more (autolinking adds the
 * customerio-reactnative pod on its own, and the extensions link the iOS SDK's Swift package), so an
 * in-place prebuild of an older project removes them. Pods an app added inside one of these blocks
 * stay, with the target line around them.
 */
const LEGACY_BLOCKS: ReadonlyArray<readonly [start: string, end: string]> = [
  ['# --- CustomerIO Host App START ---', '# --- CustomerIO Host App END ---'],
  ['# --- CustomerIO Notification START ---', '# --- CustomerIO Notification END ---'],
  ['# --- CustomerIO Live Activity START ---', '# --- CustomerIO Live Activity END ---'],
];

/** The managed block of Podfile globals. Exported for tests. */
export function buildModuleSwitchesBlock(switches: CioModuleSwitches): string {
  return [
    SWITCHES_BLOCK_START,
    '# Read by the customerio-reactnative podspec to choose the Customer.io iOS modules it links.',
    `$customerio_location_enabled = ${switches.locationEnabled || switches.geofenceEnabled}`,
    `$customerio_geofence_enabled = ${switches.geofenceEnabled}`,
    `$customerio_live_activities_enabled = ${switches.liveActivitiesEnabled}`,
    SWITCHES_BLOCK_END,
  ].join('\n');
}

/**
 * Pure string transform for the whole Customer.io part of the Podfile: removes the blocks earlier
 * plugin versions wrote, and writes the module switches as top-level globals ahead of the targets.
 *
 * The globals must be set before CocoaPods evaluates the customerio-reactnative podspec, so they go
 * before `prepare_react_native_project!` (falling back to the first target, then the top of the
 * file). An existing switches block is replaced where it is. Running it twice gives the same file.
 */
export function applyCioPodfileChanges(
  podfileContent: string,
  switches: CioModuleSwitches
): string {
  const withoutLegacy = LEGACY_BLOCKS.reduce(
    (contents, [start, end]) => removeManagedBlock(contents, start, end),
    podfileContent
  );
  return upsertModuleSwitches(withoutLegacy, buildModuleSwitchesBlock(switches));
}

function upsertModuleSwitches(contents: string, block: string): string {
  const start = contents.indexOf(SWITCHES_BLOCK_START);
  if (start >= 0) {
    const endMarker = contents.indexOf(SWITCHES_BLOCK_END, start);
    if (endMarker < 0) {
      logger.warn(
        `Found ${SWITCHES_BLOCK_START} without ${SWITCHES_BLOCK_END}; Customer.io left the Podfile unchanged`
      );
      return contents;
    }
    const end = endMarker + SWITCHES_BLOCK_END.length;
    return `${contents.slice(0, start)}${block}${contents.slice(end)}`;
  }

  const anchors = [/^prepare_react_native_project!/m, /^target\s+['"]/m];
  for (const anchor of anchors) {
    const match = anchor.exec(contents);
    if (match) {
      return `${contents.slice(0, match.index)}${block}\n\n${contents.slice(match.index)}`;
    }
  }
  return `${block}\n\n${contents}`;
}

// Pod lines 4.x wrote inside its blocks.
const CUSTOMER_IO_POD_LINE = /^\s*pod[\s(]+['"](customerio-reactnative|CustomerIO|CioFirebaseWrapper)/;
// The rest of what 4.x wrote: an extension's `target ... do`, its `use_frameworks!` line and `end`.
const GENERATED_LINE = /^\s*(target\s+['"][^'"]+['"]\s+do|use_frameworks!.*|end)\s*$/;

function removeManagedBlock(contents: string, startMarker: string, endMarker: string): string {
  const start = contents.indexOf(startMarker);
  if (start < 0) {
    return contents;
  }

  const endMarkerStart = contents.indexOf(endMarker, start + startMarker.length);
  if (endMarkerStart < 0) {
    logger.warn(
      `Found ${startMarker} without ${endMarker}; Customer.io could not remove it. ` +
        'Delete that block from ios/Podfile: Customer.io no longer installs pods there.'
    );
    return contents;
  }

  let end = endMarkerStart + endMarker.length;
  if (contents[end] === '\n') {
    end += 1;
  }

  // An extension block is a whole `target ... end`, so anything the app added to it keeps its target
  // and `use_frameworks!` line. A block with nothing but what 4.x wrote goes entirely.
  const kept = contents
    .slice(start + startMarker.length, endMarkerStart)
    .split('\n')
    .filter((line) => line.trim() !== '' && !CUSTOMER_IO_POD_LINE.test(line));
  if (kept.every((line) => GENERATED_LINE.test(line))) {
    return `${contents.slice(0, start)}${contents.slice(end)}`;
  }

  logger.warn(
    `Removed the Customer.io pods from the block marked ${startMarker} in ios/Podfile and kept the rest ` +
      'of it, which is now yours to maintain.'
  );
  return `${contents.slice(0, start)}${kept.join('\n')}\n${contents.slice(end)}`;
}
