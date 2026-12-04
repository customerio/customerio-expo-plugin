const { testAppPath, testAppName } = require("../../utils");
const fs = require("fs-extra");
const path = require("path");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
// Expo's own ios.googleServicesFile, which React Native Firebase needs, puts the plist in the app folder. Otherwise
// the Customer.io plugin copies it next to the Xcode project.
const appJson = require(path.join(testProjectPath, "app.json"));
const expoCopiesPlist = Boolean(appJson.expo.ios?.googleServicesFile);
const pluginPlist = path.join(iosPath, "GoogleService-Info.plist");
const googleServicesFile = expoCopiesPlist ? path.join(iosPath, testAppName(), "GoogleService-Info.plist") : pluginPlist;

test("GoogleService-Info.plist is copied at the expected location in the iOS project", async () => {
  const googleServicesFileExists = fs.existsSync(googleServicesFile);

  expect(googleServicesFileExists).toBe(true);
});

// A second copy from the plugin would put two GoogleService-Info.plist files in the app's resources.
(expoCopiesPlist ? test : test.skip)("the plugin adds no second GoogleService-Info.plist next to Expo's copy", () => {
  expect(fs.existsSync(pluginPlist)).toBe(false);
});
