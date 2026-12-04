const { testAppPath, testAppName, isExpoVersion53OrHigher, usesFirebaseFromApp } = require("../../utils");
const fs = require("fs-extra");
const path = require("path");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
const appDelegateHandlerPath = path.join(iosPath, `${testAppName()}/CioSdkAppDelegateHandler.swift`);

// CioSdkAppDelegateHandler.swift is only relevant for versions lower than Expo 53. The snapshot is the plugin's own
// Firebase setup; __tests__/scenarios/ios/pushAppDelegateHandler.test.ts covers the useFirebaseFromApp handler.
(isExpoVersion53OrHigher() && !usesFirebaseFromApp() ? describe : describe.skip)("Expo 53 FCM CioSdkAppDelegateHandler tests", () => {
  test("Plugin creates expected CioSdkAppDelegateHandler.swift", async () => {
    const content = await fs.readFile(appDelegateHandlerPath, "utf8");

    expect(content).toMatchSnapshot();
  });
});
