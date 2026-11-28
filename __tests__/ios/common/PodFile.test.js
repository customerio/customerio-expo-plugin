const { testAppPath } = require("../../utils");
const fs = require("fs-extra");
const path = require("path");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
const podFilePath = path.join(iosPath, "Podfile");

test("Plugin writes the module switches before the targets and adds no Customer.io pods to the Podfile", async () => {
    const content = await fs.readFile(podFilePath, "utf8");

    // test-app/app.json turns on location, geofence and Live Notifications.
    expect(content).toContain("# --- CustomerIO Module Switches START ---");
    expect(content).toContain("$customerio_location_enabled = true");
    expect(content).toContain("$customerio_geofence_enabled = true");
    expect(content).toContain("$customerio_live_activities_enabled = true");
    // The push module the app links, from the configured provider (the test app has no useFirebaseFromApp).
    const appJson = require(path.join(testProjectPath, "app.json"));
    const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === "customerio-expo-plugin")[1];
    expect(content).toContain(`$customerio_push_provider = '${plugin.ios.pushNotification.provider}'`);
    expect(content.indexOf("# --- CustomerIO Module Switches END ---")).toBeLessThan(
        content.indexOf("prepare_react_native_project!")
    );

    // Autolinking adds the customerio-reactnative pod, and the extensions link the Swift package.
    expect(content).not.toMatch(/pod 'customerio-reactnative/);
    expect(content).not.toMatch(/pod 'CustomerIO/);
    expect(content).not.toContain("# --- CustomerIO Host App START ---");
    expect(content).not.toContain("# --- CustomerIO Notification START ---");
    expect(content).not.toContain("# --- CustomerIO Live Activity START ---");
});
