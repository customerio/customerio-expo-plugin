#!/bin/bash

# Asserts that the pnpm dev apps are built with correct artifacts.
# Run after both setup-test-app-pnpm.sh and setup-test-app-pnpm-monorepo.sh.
#
# Two regression dimensions:
#
#   1. The Podfile carries the Customer.io module switches and no Customer.io
#      pod lines. The plugin used to write pod lines with a baked :path, which
#      had to match what React Native autolinking emitted under pnpm; it now
#      writes none, so autolinking's own customerio-reactnative pod is the only
#      one. The actual validity of the install is verified by `pod install`
#      succeeding in the steps that ran before this script.
#
#   2. `expoVersion` must be present in the installed customerio-reactnative
#      package.json. The RN SDK reads this at runtime to set User-Agent
#      attribution to "Expo" instead of "ReactNative". Under pnpm the
#      postinstall hook can be silently skipped, so the plugin's prebuild-
#      time write must land the field reliably.

set -e

source "$(dirname "$0")/utils.sh"

print_heading "Verifying pnpm dev apps..."

failures=0

PODFILES=(
  "test-app-pnpm/ios/Podfile"
  "test-app-pnpm-monorepo/apps/mobile/ios/Podfile"
)

# Apps whose customerio-reactnative install we need to inspect. The actual
# package.json may land at the leaf app's node_modules (default pnpm
# isolated layout) OR at a parent's node_modules (pnpm hoisted layout, or
# yarn-classic-style hoisting in workspaces) — so we walk up from each app
# and use the first match.
APP_DIRS=(
  "test-app-pnpm"
  "test-app-pnpm-monorepo/apps/mobile"
)

# Echoes the path to customerio-reactnative/package.json reachable from
# $1 by walking up directories, or returns 1 if none is found.
find_cio_pkg_json() {
  local dir="$1"
  while :; do
    local candidate="$dir/node_modules/customerio-reactnative/package.json"
    if [ -f "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
    local parent
    parent=$(dirname "$dir")
    if [ "$parent" = "$dir" ]; then
      return 1
    fi
    dir="$parent"
  done
}

echo
print_blue "Checking the Customer.io Podfile switches..."
for podfile in "${PODFILES[@]}"; do
  if [ ! -f "$podfile" ]; then
    echo "::error::$podfile does not exist — did the prebuild step run?"
    failures=$((failures + 1))
    continue
  fi

  missing=""
  for global in customerio_location_enabled customerio_geofence_enabled customerio_live_activities_enabled; do
    grep -qE "^\\\$$global = (true|false)$" "$podfile" || missing="$missing \$$global"
  done
  grep -qE "^\\\$customerio_push_provider = ('apn'|'fcm'|'fcm-core'|nil)$" "$podfile" || missing="$missing \$customerio_push_provider"
  if [ -n "$missing" ]; then
    echo "::error::$podfile is missing the Customer.io module switches:$missing"
    failures=$((failures + 1))
    continue
  fi

  # The podspec reads the switches when CocoaPods evaluates it, so they must come before any target.
  switches_end=$(grep -n "^# --- CustomerIO Module Switches END ---$" "$podfile" | head -1 | cut -d: -f1)
  first_target=$(grep -nE "^target '" "$podfile" | head -1 | cut -d: -f1)
  if [ -z "$switches_end" ] || { [ -n "$first_target" ] && [ "$switches_end" -gt "$first_target" ]; }; then
    echo "::error::$podfile sets the Customer.io module switches after its first target."
    failures=$((failures + 1))
    continue
  fi

  pod_lines=$(grep -E "^[[:space:]]*pod '(customerio-reactnative|CustomerIO|CioFirebaseWrapper)" "$podfile" || true)
  if [ -n "$pod_lines" ]; then
    echo "::error::$podfile still has Customer.io pod lines:"
    echo "$pod_lines" | sed 's/^/    /'
    failures=$((failures + 1))
    continue
  fi

  echo "  OK: $podfile"
done

echo
print_blue "Checking expoVersion in customerio-reactnative/package.json..."
for app_dir in "${APP_DIRS[@]}"; do
  if ! pkg=$(find_cio_pkg_json "$app_dir"); then
    echo "::error::could not find customerio-reactnative/package.json reachable from $app_dir — did pnpm install run?"
    failures=$((failures + 1))
    continue
  fi

  if grep -q '"expoVersion"' "$pkg"; then
    echo "  OK: $pkg"
  else
    echo "::error::$pkg is missing expoVersion."
    echo "User-Agent attribution will report ReactNative instead of Expo."
    failures=$((failures + 1))
  fi
done

echo
if [ "$failures" -ne 0 ]; then
  echo "::error::pnpm dev app verification failed: $failures issue(s)."
  exit 1
fi

print_success "✅ pnpm dev apps verified."
