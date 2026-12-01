#!/bin/bash

set -e

echo "Setting up the test project..."

cd test-app

# Apply the local.env values that belong to the checked-in app config.
node ../scripts/applyLocalEnvValues.js

# The static half of the graph comes straight from the committed lockfile, so
# two runs of the same commit resolve identical versions. Before this was
# committed, a plain `npm install` against floating ranges (`~55.0.x`,
# `^6.9.0`) resolved three different `customerio-reactnative` versions across
# three CI runs in two days.
echo "Installing dependencies from the committed lockfile..."
npm ci

# The Customer.io plugin is the one deliberately-floating edge, installed as an
# explicit step so the version is chosen here rather than by range resolution.
# package.json pins `customerio-reactnative` exactly, inside the plugin's peer
# range, so installing the plugin leaves it where `npm ci` put it. A plugin
# whose peer range leaves out that pin stops here with `ERESOLVE`.
#
# `--no-save` keeps the plugin install in node_modules only. Without it, npm rewrites
# the committed package.json and package-lock.json mid-run, which would leave a
# dirty tree and make a later `npm ci` resolve something other than what is
# committed — reintroducing the drift this lockfile exists to prevent.
SDK_VERSION="$(node ../scripts/applyLocalEnvValues.js --print-sdk-version)"
if [ -n "$SDK_VERSION" ]; then
  echo "Installing published customerio-expo-plugin@$SDK_VERSION..."
  npm install "customerio-expo-plugin@$SDK_VERSION" --no-save
  PLUGIN_INSTALL_SOURCE=published
else
  echo "No sdkVersion in local.env — installing the locally built plugin tarball..."
  bash ../scripts/install-plugin-tarball.sh ..
  PLUGIN_INSTALL_SOURCE=tarball
fi

# Nothing in the committed tree records which plugin is installed, so capture it
# now -- before prebuild -- or the app cannot tell a source build from a
# published one.
node ../scripts/applyLocalEnvValues.js --record-plugin-install "$PLUGIN_INSTALL_SOURCE"

echo "Running expo prebuild..."
npx expo prebuild

cd ..
echo "Test project setup complete."
