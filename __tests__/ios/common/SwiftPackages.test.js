const { testAppPath, testAppName } = require("../../utils");
const fs = require("fs-extra");
const path = require("path");
const xcode = require("xcode");

const testProjectPath = testAppPath();
const pbxprojPath = path.join(testProjectPath, "ios", `${testAppName()}.xcodeproj`, "project.pbxproj");
const appJson = require(path.join(testProjectPath, "app.json"));
const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === "customerio-expo-plugin")[1];
const provider = plugin.ios.pushNotification.provider;
const ownsFirebase = provider === "fcm" && plugin.ios.pushNotification.useFirebaseFromApp !== true;

const project = xcode.project(pbxprojPath);
project.parseSync();
const objects = project.hash.project.objects;
const entries = (isa) => Object.entries(objects[isa] || {}).filter(([key]) => !key.endsWith("_comment"));
const unquote = (value) => String(value).replace(/"/g, "");

/** `Product @ repository` for each Swift package product the target links. */
const linkedProducts = (targetName) => {
    const [, target] = entries("PBXNativeTarget").find(([, t]) => unquote(t.name) === targetName);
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

test("customerio-ios is referenced once, at the installed customerio-reactnative's exact version", () => {
    const references = entries("XCRemoteSwiftPackageReference").filter(([, r]) =>
        unquote(r.repositoryURL) === "https://github.com/customerio/customerio-ios.git"
    );
    expect(references).toHaveLength(1);
    expect(references[0][1].requirement).toEqual({ kind: "exactVersion", version: installedNativeVersion() });
});

test("the extensions link the Customer.io products they import, once each", () => {
    const cio = "https://github.com/customerio/customerio-ios.git";
    expect(linkedProducts("NotificationService")).toEqual([
        `${provider === "fcm" ? "MessagingPushFCM" : "MessagingPushAPN"} @ ${cio}`,
    ]);
    expect(linkedProducts("CIOLiveActivityWidget")).toEqual([
        `LiveActivities_Attributes @ ${cio}`,
        `LiveActivities_Templates @ ${cio}`,
    ]);
});

test("the app target links FirebaseMessaging only when the plugin owns Firebase", () => {
    expect(linkedProducts(testAppName())).toEqual(
        ownsFirebase ? ["FirebaseMessaging @ https://github.com/firebase/firebase-ios-sdk.git"] : []
    );
});
