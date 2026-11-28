import { logger } from '../../utils/logger';

/**
 * The Customer.io iOS modules the app links. customerio-reactnative's podspec reads them from Podfile
 * globals; with none set it falls back to the app's android/gradle.properties, which an iOS-only
 * prebuild doesn't have and which has no Live Activities key. So the plugin always writes all four.
 */
export type CioModuleSwitches = {
  locationEnabled: boolean;
  /** Geofence needs the Location module too, so it turns location on as well. */
  geofenceEnabled: boolean;
  liveActivitiesEnabled: boolean;
  /** The push module to link, as 7.x's push subspecs chose it. Absent when push is off: none is linked. */
  pushProvider?: CioPushProvider;
};

/**
 * The podspec's providers are `apn`, `fcm` (FCM, plus firebase-ios-sdk's FirebaseMessaging) and
 * `fcm-core` (FCM, using the app's FirebaseMessaging). The plugin only writes `apn` and `fcm-core`: for
 * FCM the app always brings Firebase itself, either from the plugin's own link in the app project or
 * through `useFirebaseFromApp`, so the pod must not add a second copy.
 */
export type CioPushProvider = 'apn' | 'fcm-core';

// The Podfile global the customerio-reactnative podspec reads to pick the push module.
export const PUSH_PROVIDER_GLOBAL = '$customerio_push_provider';

const SWITCHES_BLOCK_START = '# --- CustomerIO Module Switches START ---';
const SWITCHES_BLOCK_END = '# --- CustomerIO Module Switches END ---';

/**
 * Blocks customerio-expo-plugin 4.x wrote: the app target's customerio-reactnative subspec line and
 * the extension targets' Customer.io pods. Customer.io ships no pods any more (autolinking adds the
 * customerio-reactnative pod on its own, and the extensions link the iOS SDK's Swift package), so an
 * in-place prebuild of an older project removes them. Pods an app added inside one of these blocks
 * stay, with the target line around them.
 */
export const LEGACY_NOTIFICATION_BLOCK_START = '# --- CustomerIO Notification START ---';
const LEGACY_BLOCKS: ReadonlyArray<readonly [start: string, end: string]> = [
  ['# --- CustomerIO Host App START ---', '# --- CustomerIO Host App END ---'],
  [LEGACY_NOTIFICATION_BLOCK_START, '# --- CustomerIO Notification END ---'],
  ['# --- CustomerIO Live Activity START ---', '# --- CustomerIO Live Activity END ---'],
];

/** The managed block of Podfile globals. Exported for tests. */
export function buildModuleSwitchesBlock(switches: CioModuleSwitches): string {
  return [
    SWITCHES_BLOCK_START,
    '# Read by the customerio-reactnative podspec to choose the Customer.io iOS modules it links.',
    `${PUSH_PROVIDER_GLOBAL} = ${switches.pushProvider ? `'${switches.pushProvider}'` : 'nil'}`,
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
  switches: CioModuleSwitches,
  {
    keepLegacyNotificationBlock = false,
  }: {
    /**
     * Keep 4.x's NotificationService block: the extension's pod is the only record of which push
     * module it needs until the extension links the Swift package instead.
     */
    keepLegacyNotificationBlock?: boolean;
  } = {}
): string {
  const withoutLegacy = LEGACY_BLOCKS.filter(
    ([start]) => !(keepLegacyNotificationBlock && start === LEGACY_NOTIFICATION_BLOCK_START)
  ).reduce(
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

// The pods 4.x put in its blocks, as the first line of a `pod` declaration.
const CUSTOMER_IO_POD_NAME = /(customerio-reactnative|CustomerIO|CioFirebaseWrapper)/;
const CUSTOMER_IO_POD_START = new RegExp(`^\\s*pod[\\s(]+['"]${CUSTOMER_IO_POD_NAME.source}`);
// The rest of what 4.x wrote: an extension's `target ... do`, its `use_frameworks!` line and `end`.
const GENERATED_LINE = /^\s*(target\s+['"][^'"]+['"]\s+do|use_frameworks!.*|end)\s*$/;

// A line's code without its `# comment`. A `#` inside a quoted string, as in a path, is code.
const code = (line: string) => {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = undefined;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === '#') {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
};

// How many brackets a line of code leaves open, not counting any inside a quoted string.
const openBrackets = (line: string) => {
  const unquoted = line.replace(/'(\\.|[^'\\])*'|"(\\.|[^"\\])*"/g, '');
  return (unquoted.match(/[([{]/g) ?? []).length - (unquoted.match(/[)\]}]/g) ?? []).length;
};

/**
 * Lines of a block without its Customer.io `pod` declarations, each removed whole: a declaration
 * continues onto the next line after a trailing comma or backslash, or while a bracket is open.
 */
function withoutCustomerIOPods(lines: string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!CUSTOMER_IO_POD_START.test(lines[i])) {
      kept.push(lines[i]);
      continue;
    }
    let depth = 0;
    for (;;) {
      const line = code(lines[i]);
      depth += openBrackets(line);
      const continues = depth > 0 || /[,\\]$/.test(line);
      if (!continues || i + 1 >= lines.length) break;
      i++;
    }
  }
  return kept;
}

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
  const kept = withoutCustomerIOPods(
    contents.slice(start + startMarker.length, endMarkerStart).split('\n')
  ).filter((line) => line.trim() !== '');
  // Anything still naming a Customer.io pod was edited into a shape this can't take apart safely.
  const leftover = kept.find((line) => CUSTOMER_IO_POD_NAME.test(code(line)));
  if (leftover !== undefined) {
    throw new Error(
      `ios/Podfile: the block marked ${startMarker} was edited, and Customer.io can't remove its ` +
        `Customer.io pods safely (at "${leftover.trim()}"). Delete the Customer.io pod declarations ` +
        'from that block, or the whole block, and run prebuild again: Customer.io no longer installs pods.'
    );
  }
  if (kept.every((line) => GENERATED_LINE.test(line))) {
    return `${contents.slice(0, start)}${contents.slice(end)}`;
  }

  logger.warn(
    `Removed the Customer.io pods from the block marked ${startMarker} in ios/Podfile and kept the rest ` +
      'of it, which is now yours to maintain.'
  );
  return `${contents.slice(0, start)}${kept.join('\n')}\n${contents.slice(end)}`;
}
