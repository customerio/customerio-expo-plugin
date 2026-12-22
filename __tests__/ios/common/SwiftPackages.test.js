const { testAppPath, testAppName } = require("../../utils");
const { isLiveNotificationsEnabled } = require("../../../plugin/src/helpers/utils/liveNotificationsEnabled");
const fs = require("fs-extra");
const path = require("path");
const xcode = require("xcode");
const semver = require("semver");

const testProjectPath = testAppPath();
const pbxprojPath = path.join(testProjectPath, "ios", `${testAppName()}.xcodeproj`, "project.pbxproj");
const appJson = require(path.join(testProjectPath, "app.json"));
const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === "customerio-expo-plugin")[1];
const push = plugin.ios?.pushNotification;
const provider = push?.provider;
// Which extensions and modules exist follows the app's own plugin config. test-app and the compatibility
// workflows' default config turn them all on.
const richPush = push?.useRichPush === true;
const liveActivities = isLiveNotificationsEnabled(plugin.liveNotifications, plugin.config);
const carousel = push?.carousel?.enabled === true;

const project = xcode.project(pbxprojPath);
project.parseSync();
const objects = project.hash.project.objects;
const entries = (isa) => Object.entries(objects[isa] || {}).filter(([key]) => !key.endsWith("_comment"));
const unquote = (value) => String(value).replace(/"/g, "");

/** `Product @ repository` for each Swift package product the target links, or undefined without the target. */
const linkedProducts = (targetName) => {
    const found = entries("PBXNativeTarget").find(([, t]) => unquote(t.name) === targetName);
    if (!found) {
        return undefined;
    }
    const [, target] = found;
    const phase = target.buildPhases.map((p) => (objects.PBXFrameworksBuildPhase || {})[p.value]).find(Boolean);
    return phase.files
        .map((f) => objects.PBXBuildFile[f.value])
        .filter((file) => file.productRef)
        .map((file) => {
            const dependency = objects.XCSwiftPackageProductDependency[file.productRef];
            const reference = objects.XCRemoteSwiftPackageReference[dependency.package];
            return `${dependency.productName} @ ${unquote(reference.repositoryURL)}`;
        });
};

const installedNativeVersion = () => {
    const pkg = require(require.resolve("customerio-reactnative/package.json", { paths: [testProjectPath] }));
    return pkg.cioNativeiOSSdkVersion.replace(/^=\s*/, "");
};

test("customerio-ios is referenced once, up to the next major from the installed customerio-reactnative's pin", () => {
    const references = entries("XCRemoteSwiftPackageReference").filter(([, r]) =>
        unquote(r.repositoryURL) === "https://github.com/customerio/customerio-ios.git"
    );
    expect(references).toHaveLength(richPush || liveActivities || carousel ? 1 : 0);
    if (references.length === 0) {
        return;
    }
    const { kind, minimumVersion } = references[0][1].requirement;
    expect(kind).toBe("upToNextMajorVersion");
    expect(semver.major(minimumVersion)).toBe(semver.major(installedNativeVersion()));
    expect(semver.lte(minimumVersion, installedNativeVersion())).toBe(true);
});

test("the extensions link the Customer.io products they import, once each", () => {
    const cio = "https://github.com/customerio/customerio-ios.git";
    expect(linkedProducts("NotificationService")).toEqual(
        richPush ? [`${provider === "fcm" ? "MessagingPushFCM" : "MessagingPushAPN"} @ ${cio}`] : undefined
    );
    expect(linkedProducts("CIOLiveActivityWidget")).toEqual(
        liveActivities ? [`LiveActivities_Attributes @ ${cio}`, `LiveActivities_Templates @ ${cio}`] : undefined
    );
    expect(linkedProducts("CIOPushCarouselExtension")).toEqual(carousel ? [`MessagingPushCarousel @ ${cio}`] : undefined);
});

// customerio-reactnative's pod brings the Customer.io SDK, and FirebaseMessaging for `fcm`. With useFirebaseFromApp,
// the app's own Firebase setup can link Firebase into the app target: React Native Firebase links FirebaseCore.
test("the plugin links no Swift package into the app target", () => {
    const appFirebase = (product) => push?.useFirebaseFromApp === true && product.endsWith("@ https://github.com/firebase/firebase-ios-sdk.git");
    expect(linkedProducts(testAppName()).filter((product) => !appFirebase(product))).toEqual([]);
});
