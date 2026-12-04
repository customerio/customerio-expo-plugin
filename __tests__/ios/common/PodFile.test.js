const { testAppPath } = require("../../utils");
const { isLiveNotificationsEnabled } = require("../../../plugin/src/helpers/utils/liveNotificationsEnabled");
const { linkedSwiftPackageProducts } = require("../../../plugin/src/helpers/utils/xcodeSwiftPackages");
const fs = require("fs-extra");
const path = require("path");
const xcode = require("xcode");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
const podFilePath = path.join(iosPath, "Podfile");

// The switches follow the app's own plugin config: test-app and the compatibility workflows' default
// config turn every module on, and some compatibility rows turn geofence off.
const appJson = require(path.join(testProjectPath, "app.json"));
const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === "customerio-expo-plugin")[1];
const geofence = plugin.geofence?.enabled === true;
const location = plugin.location?.enabled === true || geofence;
const liveActivities = isLiveNotificationsEnabled(plugin.liveNotifications, plugin.config);
const push = plugin.ios?.pushNotification;
// FCM is always `fcm-core`, which links no Firebase: the app gets it from Firebase's Swift package.
const provider = !push ? "nil" : push.provider === "fcm" ? "'fcm-core'" : "'apn'";

test("Plugin writes the module switches before the targets and adds no Customer.io pods to the Podfile", async () => {
    const content = await fs.readFile(podFilePath, "utf8");

    const start = content.indexOf("# --- CustomerIO Module Switches START ---");
    const end = content.indexOf("# --- CustomerIO Module Switches END ---");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeLessThan(content.indexOf("prepare_react_native_project!"));
    expect(content.slice(start, end).split("\n").filter((line) => line.startsWith("$"))).toEqual([
        `$customerio_push_provider = ${provider}`,
        `$customerio_location_enabled = ${location}`,
        `$customerio_geofence_enabled = ${geofence}`,
        `$customerio_live_activities_enabled = ${liveActivities}`,
    ]);

    // Autolinking adds the customerio-reactnative pod, and the extensions link the Swift package.
    expect(content).not.toMatch(/pod 'customerio-reactnative/);
    expect(content).not.toMatch(/pod 'CustomerIO/);
    expect(content).not.toContain("# --- CustomerIO Host App START ---");
    expect(content).not.toContain("# --- CustomerIO Notification START ---");
    expect(content).not.toContain("# --- CustomerIO Live Activity START ---");
});

// customerio-reactnative's pod reads these switches and links the customerio-ios products they name. The push
// handlers import Live Activities behind `canImport`, so a switch the pod stopped reading would still build and
// leave the feature out. The Pods project exists after `pod install`, which a prebuild on Linux skips.
const podsProjectPath = path.join(iosPath, "Pods", "Pods.xcodeproj", "project.pbxproj");
(fs.existsSync(podsProjectPath) ? test : test.skip)("customerio-reactnative's pod links the modules the switches turn on, and none they leave off", () => {
    const pods = xcode.project(podsProjectPath);
    pods.parseSync();
    const linked = linkedSwiftPackageProducts(pods, "customerio-reactnative");

    // A switch's products must be missing when it's off too, or a pod linking a module regardless (such as
    // LocationGeofence on the rows that turn geofence off) would pass.
    const modules = [
        { on: provider === "'apn'", products: ["MessagingPushAPN"] },
        { on: provider === "'fcm-core'", products: ["MessagingPushFCM", "CioFirebaseWrapper"] },
        { on: location, products: ["Location"] },
        { on: geofence, products: ["LocationGeofence"] },
        { on: liveActivities, products: ["LiveActivities"] },
    ];
    const productsOf = (on) => modules.filter((module) => module.on === on).flatMap((module) => module.products);

    expect(linked).toEqual(expect.arrayContaining(productsOf(true)));
    expect(linked.filter((product) => productsOf(false).includes(product))).toEqual([]);
});

// Firebase stopped publishing pods at 12.19. When the plugin owns Firebase, the app gets it from Firebase's Swift
// package instead, and a Firebase pod next to it would be a second copy.
const podfileLockPath = path.join(iosPath, "Podfile.lock");
const pluginOwnsFirebase = push?.provider === "fcm" && push.useFirebaseFromApp !== true;
(fs.existsSync(podfileLockPath) && pluginOwnsFirebase ? test : test.skip)("CocoaPods installs no Firebase pod when the plugin owns Firebase", async () => {
    const lock = await fs.readFile(podfileLockPath, "utf8");
    expect(lock.split("\n").filter((line) => /^ {2}- "?Firebase/.test(line))).toEqual([]);
});
