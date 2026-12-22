const fs = require("fs");
const path = require("path");
const {
  getArgValue,
  isFlagEnabled,
  logMessage,
  parseArgsAsObject,
  runScript,
  setNestedProperty,
} = require("../utils/cli");
const { CUSTOMER_IO_EXPO_PLUGIN_NAME, EXPO_BUILD_PROPERTIES_PLUGIN } = require("../utils/constants");

const APP_PATH = getArgValue("--app-path", { required: true });
const USE_AUTO_INIT = isFlagEnabled("--use-auto-init", { default: true });
const ANDROID_GOOGLE_SERVICES_FILE_PATH = getArgValue("--android-google-services", {
  default: "./cio-artifacts/google-services.json",
});
const IOS_GOOGLE_SERVICES_FILE_PATH = getArgValue("--ios-google-services", {
  default: "./cio-artifacts/GoogleService-Info.plist",
});
const IOS_PUSH_PROVIDER = getArgValue("--ios-push-provider");
const ADD_DEFAULT_CONFIG = isFlagEnabled("--add-default-config");
const IOS_USE_FRAMEWORKS = getArgValue("--ios-use-frameworks", {
  default: IOS_PUSH_PROVIDER === "fcm" ? "static" : undefined,
});
const REACT_NATIVE_FIREBASE = isFlagEnabled("--react-native-firebase");
const APP_JSON_FILE_PATH = path.join(APP_PATH, "app.json");

const PLUGIN_ABBREVIATIONS = {
  [CUSTOMER_IO_EXPO_PLUGIN_NAME]: "cio-plugin",
  [EXPO_BUILD_PROPERTIES_PLUGIN]: "expo-build-props",
};

// Parse additional configurations for plugin using special prefix to avoid conflicts with other Expo plugins
// e.g. --cio-plugin.android.setHighPriorityPushHandler=true --expo-build-props.ios.deploymentTarget=15.1
function getPluginConfigFromCliPrefix(pluginName) {
  const prefix = PLUGIN_ABBREVIATIONS[pluginName];
  if (!prefix) {
    logMessage(`❌ Missing CLI prefix for plugin: ${pluginName}`, "error");
    process.exit(1);
  }

  const fullPrefix = `${prefix}.`; // e.g. "cio-plugin.", etc.
  const keyValues = parseArgsAsObject();

  // The plugin checks its switches with `=== true`, so `true` and `false` are passed on as booleans.
  const configEntries = Object.entries(keyValues)
    .filter(([key]) => key.startsWith(fullPrefix))
    .map(([key, value]) => [key.replace(fullPrefix, ""), value === "true" || value === "false" ? value === "true" : value]);

  return Object.fromEntries(configEntries);
}

// Finds or adds a plugin to the plugins array.
function findOrAddPlugin(plugins, pluginName, defaultConfig = {}) {
  const index = plugins.findIndex(
    (plugin) => (Array.isArray(plugin) && plugin[0] === pluginName) || plugin === pluginName,
  );

  if (index !== -1) {
    // If found as a string, replace it with an array format
    if (typeof plugins[index] === "string") {
      plugins[index] = [pluginName, defaultConfig];
    }
    return index;
  }

  // Otherwise, add the plugin in the correct array format
  plugins.push([pluginName, defaultConfig]);
  return plugins.length - 1;
}

// Checks if an object is empty or contains only nested empty objects.
function isObjectEmpty(obj) {
  return (
    Object.keys(obj).length === 0 ||
    Object.values(obj).every((value) => typeof value === "object" && isObjectEmpty(value))
  );
}

/**
 * Main entry point for the script to handle the execution logic.
 */
function execute() {
  logMessage(`🚀 Configuring ${CUSTOMER_IO_EXPO_PLUGIN_NAME} plugin...\n`);

  // Step 1: Read and parse app.json
  logMessage("🔄 Reading and parsing app.json...");
  const appJson = JSON.parse(fs.readFileSync(APP_JSON_FILE_PATH, "utf8"));
  if (!appJson.expo?.plugins) {
    throw new Error("❌ Missing `expo.plugins` in app.json.");
  }

  // Step 2: Find or add Customer.io plugin
  logMessage("🔍 Finding or adding Customer.io plugin...");
  const cioPluginIndex = findOrAddPlugin(appJson.expo.plugins, CUSTOMER_IO_EXPO_PLUGIN_NAME, {});
  const cioPluginConfig = appJson.expo.plugins[cioPluginIndex][1];

  // Step 3: Add default configurations if flag is set
  if (ADD_DEFAULT_CONFIG) {
    logMessage("🔧 Adding default configurations...", "debug");

    // Common configurations
    const envConfig = {
      cdpApiKey: "dummy-cdp-api-key",
      region: "us",
    };
    const androidConfig = {
      googleServicesFile: ANDROID_GOOGLE_SERVICES_FILE_PATH,
      setHighPriorityPushHandler: true,
      pushNotification: {
        channel: {
          id: "cio-expo-id",
          name: "CIO Test",
          importance: 4
        },
        // icon points at the asset the expo template ships in every SDK version; color
        // matches test-app/app.json so __tests__/android/app-manifest.test.js passes
        // against both apps.
        icon: "./assets/images/icon.png",
        color: "#1DA1F2"
      }
    };
    const baseIosConfig = {
      pushNotification: {
        useRichPush: true,
        appGroupId: "group.io.customer.testbed.expo.apn.cio",
        carousel: { enabled: true },
        handleDeeplinkInKilledState: true,
      },
    };
    // Every optional module on, so the build compiles the plugin's generated Swift and Kotlin against the
    // installed customerio-reactnative with all of the module switches the plugin writes for it.
    const moduleOptions = {
      location: { enabled: true },
      geofence: { enabled: true },
      liveNotifications: { enabled: true },
    };

    if (USE_AUTO_INIT) {
      delete cioPluginConfig.ios?.pushNotification?.env;
      Object.assign(cioPluginConfig, moduleOptions, {
        config: {
          ...envConfig,
          siteId: "dummy-site-id",
          location: { trackingMode: "MANUAL" },
          geofence: { locationMode: "AUTOMATIC" },
          liveNotifications: { types: ["io.customer.livenotifications.segments"] },
          inApp: { android: { modalPresentation: "HOST_WINDOW" } },
        },
        android: androidConfig,
        ios: baseIosConfig,
      });
    } else {
      delete cioPluginConfig.config;
      Object.assign(cioPluginConfig, moduleOptions, {
        android: androidConfig,
        ios: {
          ...baseIosConfig,
          pushNotification: {
            ...baseIosConfig.pushNotification,
            env: envConfig,
          },
        },
      });
    }
  }

  // React Native Firebase's config plugin needs Expo's ios.googleServicesFile, and copies the plist into the app itself.
  if (REACT_NATIVE_FIREBASE) {
    logMessage("🔧 Adding React Native Firebase...");
    findOrAddPlugin(appJson.expo.plugins, "@react-native-firebase/app");
    findOrAddPlugin(appJson.expo.plugins, "@react-native-firebase/messaging");
    setNestedProperty(appJson, "expo.ios.googleServicesFile", IOS_GOOGLE_SERVICES_FILE_PATH);
  }

  // Step 4: Handle iOS push provider and frameworks
  // With Expo's ios.googleServicesFile set, the plugin's own copy is left off: the plugin warns that setting both can
  // put two copies of the plist in the app's resources.
  const pluginCopiesGoogleServicesFile = IOS_PUSH_PROVIDER === "fcm" && !appJson.expo.ios?.googleServicesFile;
  if (!pluginCopiesGoogleServicesFile) {
    delete cioPluginConfig.ios?.pushNotification?.googleServicesFile;
  }

  if (IOS_PUSH_PROVIDER) {
    setNestedProperty(cioPluginConfig, "ios.pushNotification.provider", IOS_PUSH_PROVIDER);
    if (pluginCopiesGoogleServicesFile) {
      setNestedProperty(cioPluginConfig, "ios.pushNotification.googleServicesFile", IOS_GOOGLE_SERVICES_FILE_PATH);
    }
  } else {
    delete cioPluginConfig.ios?.pushNotification?.provider;
  }

  // Step 5: Manage expo-build-properties
  logMessage(`🔧 Managing ${EXPO_BUILD_PROPERTIES_PLUGIN}...`);
  const buildPropsIndex = findOrAddPlugin(appJson.expo.plugins, EXPO_BUILD_PROPERTIES_PLUGIN, {});
  const buildPropsConfig = appJson.expo.plugins[buildPropsIndex][1];

  // Linkage is expo-build-properties' setting. The plugin's own ios.useFrameworks no longer has any effect.
  delete cioPluginConfig.ios?.useFrameworks;
  if (IOS_USE_FRAMEWORKS) {
    setNestedProperty(buildPropsConfig, "ios.useFrameworks", IOS_USE_FRAMEWORKS);
  } else {
    delete buildPropsConfig.ios?.useFrameworks;
  }

  // Step 6: Apply additional plugin-specific configurations
  logMessage("🔧 Applying additional configurations...");
  const cioAdditionalConfig = getPluginConfigFromCliPrefix(CUSTOMER_IO_EXPO_PLUGIN_NAME);
  Object.entries(cioAdditionalConfig).forEach(([key, value]) => {
    setNestedProperty(cioPluginConfig, key, value);
  });
  const buildPropsAdditionalConfig = getPluginConfigFromCliPrefix(EXPO_BUILD_PROPERTIES_PLUGIN);
  Object.entries(buildPropsAdditionalConfig).forEach(([key, value]) => {
    setNestedProperty(buildPropsConfig, key, value);
  });

  // If buildPropsConfig is empty after updates, revert it to a string entry
  if (isObjectEmpty(buildPropsConfig)) {
    logMessage(
      `🗑️ Reverting ${EXPO_BUILD_PROPERTIES_PLUGIN} plugin to a string entry as configuration is empty.`,
      "warning",
    );
    appJson.expo.plugins[buildPropsIndex] = EXPO_BUILD_PROPERTIES_PLUGIN; // Convert back to a string
  }

  // Step 7: Write updated app.json back to file
  fs.writeFileSync(APP_JSON_FILE_PATH, JSON.stringify(appJson, null, 2) + "\n");
  logMessage("✅ Successfully updated app.json", "success");
}

runScript(execute);
