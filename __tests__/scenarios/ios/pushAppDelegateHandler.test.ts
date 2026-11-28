import * as fs from 'fs';
import * as path from 'path';
import { applyFirebaseOwnershipToPushHandler } from '../../../plugin/src/ios/withCIOIosSwift';
import { getIosNativeFilesPath } from '../../../plugin/src/utils/plugin';

const handlerTemplate = (provider: 'apn' | 'fcm') =>
  fs.readFileSync(
    path.join(
      getIosNativeFilesPath(),
      provider,
      'CioSdkAppDelegateHandler.swift'
    ),
    'utf8'
  );

/** Returns the trimmed body of the handler's `application(_:<label>:)` method. */
const methodBody = (source: string, label: string) => {
  const match = source.match(
    new RegExp(
      `func application\\(_ application: UIApplication, ${label} [^)]*\\) \\{([^}]*)\\}`
    )
  );
  if (!match) {
    throw new Error(`application(_:${label}:) not found`);
  }
  return match[1].trim();
};

// The handler sets `MessagingPush.appDelegateIntegratedExplicitly`, which turns off the SDK's own
// app-delegate swizzling. So the SDK only sees the APNs callbacks the handler forwards, and with
// Firebase's swizzling off (`FirebaseAppDelegateProxyEnabled = NO`) nothing else gives FCM the
// APNs token.
describe.each(['apn', 'fcm'] as const)(
  'ios scenarios — %s CioSdkAppDelegateHandler',
  (provider) => {
    it('forwards the APNs device token to the Customer.io app delegate', () => {
      expect(
        methodBody(
          handlerTemplate(provider),
          'didRegisterForRemoteNotificationsWithDeviceToken'
        )
      ).toBe(
        'cioAppDelegate.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)'
      );
    });

    it('forwards APNs registration failures to the Customer.io app delegate', () => {
      expect(
        methodBody(
          handlerTemplate(provider),
          'didFailToRegisterForRemoteNotificationsWithError'
        )
      ).toBe(
        'cioAppDelegate.application(application, didFailToRegisterForRemoteNotificationsWithError: error)'
      );
    });
  }
);

describe('ios scenarios — fcm CioSdkAppDelegateHandler Firebase setup', () => {
  const configureBlock = (source: string) =>
    source
      .slice(
        source.indexOf('#endif\n\n    ') + '#endif\n\n'.length,
        source.indexOf('MessagingPush.appDelegateIntegratedExplicitly')
      )
      .trim();

  it('imports FirebaseCore and configures Firebase directly when the plugin adds Firebase', () => {
    const source = applyFirebaseOwnershipToPushHandler(
      handlerTemplate('fcm'),
      false
    );

    expect(source).toMatch(/^import FirebaseCore\nimport FirebaseMessaging$/m);
    expect(configureBlock(source)).toMatchInlineSnapshot(`
      "if (FirebaseApp.app() == nil) {
            FirebaseApp.configure()
          }"
    `);
  });

  // With useFirebaseFromApp the app target may not link FirebaseCore (React Native Firebase links it
  // there only on a second pod install), so nothing in the handler may need it at link time.
  it("finds FirebaseApp at runtime and doesn't use FirebaseCore when the app brings Firebase", () => {
    const source = applyFirebaseOwnershipToPushHandler(
      handlerTemplate('fcm'),
      true
    );

    expect(source).not.toMatch(/import FirebaseCore|FirebaseApp\./);
    expect(source).not.toMatch(/{{(FIREBASE_CORE_IMPORT|CONFIGURE_FIREBASE)}}/);
    expect(configureBlock(source)).toMatchInlineSnapshot(`
      "// The app brings Firebase (useFirebaseFromApp), so find FirebaseApp at runtime rather than linking it.
          if let firebaseAppClass = NSClassFromString("FIRApp"),
             let firebaseApp = firebaseAppClass as AnyObject as? NSObjectProtocol,
             firebaseApp.responds(to: NSSelectorFromString("defaultApp")),
             firebaseApp.responds(to: NSSelectorFromString("configure")) {
            if firebaseApp.perform(NSSelectorFromString("defaultApp"))?.takeUnretainedValue() == nil {
              _ = firebaseApp.perform(NSSelectorFromString("configure"))
            }
          } else {
            NSLog("[CustomerIO] Firebase is not in this app, so Customer.io can't receive an FCM token. ios.pushNotification.useFirebaseFromApp is set: add Firebase to the app, for example with React Native Firebase, or remove useFirebaseFromApp so the Customer.io plugin adds it.")
          }"
    `);
  });

  it('leaves the APN handler alone', () => {
    expect(
      applyFirebaseOwnershipToPushHandler(handlerTemplate('apn'), true)
    ).toBe(handlerTemplate('apn'));
  });
});
