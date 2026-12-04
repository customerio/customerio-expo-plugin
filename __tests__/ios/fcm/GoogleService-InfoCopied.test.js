const { testAppPath, testAppName } = require("../../utils");
const fs = require("fs-extra");
const path = require("path");

const testProjectPath = testAppPath();
const iosPath = path.join(testProjectPath, "ios");
// Expo's own ios.googleServicesFile, which React Native Firebase needs, puts the plist in the app folder. Otherwise
// the Customer.io plugin copies it next to the Xcode project.
const appJson = require(path.join(testProjectPath, "app.json"));
const googleServicesFile = appJson.expo.ios?.googleServicesFile
  ? path.join(iosPath, testAppName(), "GoogleService-Info.plist")
  : path.join(iosPath, "GoogleService-Info.plist");

test("GoogleService-Info.plist is copied at the expected location in the iOS project", async () => {
  const googleServicesFileExists = fs.existsSync(googleServicesFile);

  expect(googleServicesFileExists).toBe(true);
});
