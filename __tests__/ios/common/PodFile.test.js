const { testAppPath } = require("../../utils");
const { isLiveNotificationsEnabled } = require("../../../plugin/src/helpers/utils/liveNotificationsEnabled");
const fs = require("fs-extra");
const path = require("path");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
const podFilePath = path.join(iosPath, "Podfile");

// The switches follow the app's own plugin config: test-app turns every module on, while the
// compatibility workflows' default config leaves them off.
const appJson = require(path.join(testProjectPath, "app.json"));
const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === "customerio-expo-plugin")[1];
const geofence = plugin.geofence?.enabled === true;
const location = plugin.location?.enabled === true || geofence;
const liveActivities = isLiveNotificationsEnabled(plugin.liveNotifications, plugin.config);
const push = plugin.ios?.pushNotification;
// For FCM the pod adds FirebaseMessaging (`fcm`), unless the app brings its own (`fcm-core`).
const provider = !push
    ? "nil"
    : push.provider !== "fcm"
        ? "'apn'"
        : push.useFirebaseFromApp === true ? "'fcm-core'" : "'fcm'";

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
