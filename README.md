<p align=center>
  <a href="https://customer.io">
    <img src="https://avatars.githubusercontent.com/u/1152079?s=200&v=4" height="60">
  </a>
</p>

[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-2.0-4baaaa.svg)](code_of_conduct.md)

# Customer.io Expo Plugin

This is the official Customer.io Expo plugin, supporting mobile apps.

The Expo plugin takes advantage of our [React Native SDK](https://github.com/customerio/customerio-reactnative), and requires very little setup. It extends the Expo config to let you customize the pre-build phase of managed workflow builds, which means you don't need to eject to a bare workflow.

After you add the plugin to your project, you'll need to install our React Native SDK and run pre-build. The plugin automatically generates and configures the necessary native code files required to make our React Native SDK to work on your project.

The plugin needs Expo SDK 53 or later, and stops prebuild with a message on older SDKs.

# Getting started

You'll find our [complete SDK documentation at https://customer.io/docs/sdk/expo](https://customer.io/docs/sdk/expo/).

Upgrading from 4.x? Version 5.0 installs the Customer.io iOS SDK from its Swift package instead of CocoaPods pods. See [Migrating from 4.x to 5.0](docs/migrate-4-to-5.md), which has extra steps for apps that commit their `ios/` folder.

## Visual notification inbox accessibility labels

The SDK ships no text of its own in the visual notification inbox — the empty state is an icon and the loading state is a spinner — so accessibility labels are the one place a string is still needed. Apps supply their own through `inApp.notificationInboxAccessibilityLabels` when they call `CustomerIO.initialize()` from JavaScript:

```ts
CustomerIO.initialize({
  cdpApiKey: '...',
  inApp: {
    siteId: '...',
    notificationInboxAccessibilityLabels: {
      bell: t('inbox.bell'),
      bellWithUnreadCount: t('inbox.unread'), // e.g. "{count} unread notifications"
      loadingIndicator: t('inbox.loading'),
      emptyState: t('inbox.empty'),
    },
  },
});
```

`bellWithUnreadCount` is a template: `{count}` is replaced with the number of unread messages when the bell is announced. Spell it any other way and nothing is substituted, so the screen reader reads the text verbatim, braces included, and never says the count — the SDK warns in the JavaScript console when it spots that. That warning is a development-build diagnostic only — it is compiled out of release builds, so a malformed template ships silently.

**These labels require JavaScript initialization.** With native auto-initialization (a `config` block in the plugin options), the SDK is initialized before JavaScript loads, so a later `CustomerIO.initialize()` call is a no-op and the labels never reach the SDK. They are deliberately not exposed as plugin options: values in `app.json` are baked in at prebuild, which would ship a capability that only works for one locale.

No label falls back to English, but the elements do not all behave the same way when one is unset:

| Unset label | Result |
| --- | --- |
| `bell` | The bell is announced as an unnamed button. |
| `bellWithUnreadCount` | Falls back to `bell`, so the button is still named — only the count goes unannounced. The badge itself is always hidden from screen readers, so the count is only ever spoken through this label. |
| `loadingIndicator` | The spinner stops being an accessibility element: VoiceOver skips it, while TalkBack still reports Android's underlying progress role. |
| `emptyState` | The empty-state icon is hidden from assistive technologies. |

So an auto-initializing app gets no configured labels, which is not the same as every element becoming unlabeled.

## In-app message color scheme

In-app messages follow the device's light or dark appearance by default. An app with its own
appearance setting — one that can disagree with the operating system — tells the SDK which variant
to render with `inApp.colorScheme`:

```ts
import { CioColorScheme, CustomerIO } from 'customerio-reactnative';

CustomerIO.initialize({
  cdpApiKey: '...',
  inApp: {
    siteId: '...',
    colorScheme: CioColorScheme.Dark, // Auto (default) | Light | Dark
  },
});
```

Because an appearance setting can change while the app is running, the scheme can also be changed
at any time:

```ts
CustomerIO.inAppMessaging.setColorScheme(CioColorScheme.Light);
```

That takes effect immediately — messages already on screen, inline views included, are re-themed in
place, so it can be called straight from the app's own appearance toggle.

**Unlike the inbox accessibility labels above, native auto-initialization only affects the config
option, not the setter — provided the plugin config turns in-app on.** With a `config` block in the
plugin options the SDK starts before JavaScript loads, so `inApp.colorScheme` never arrives, while
`setColorScheme()` reaches the already-initialized SDK and works normally. Such an app can
therefore still pin a variant by calling it once after startup.

The plugin adds the in-app messaging module when `config.siteId` is set, or when the key is a
`pk_` public key and `config.inApp.enabled` is `true`. A `pk_` key needs no `siteId` for in-app.
Without either there is no module for either path to reach: the config option is dropped as
above, and the setter logs that in-app messaging is unavailable and leaves the scheme unchanged.

Whichever light and dark variants the message renders come from the Customer.io editor. A message
authored with a single style looks the same under every scheme.

## Scene deep links with native auto-initialization

When using Expo's scene lifecycle with Customer.io native auto-initialization, register your React Native `Linking` URL listener and then call `CustomerIO.setDeepLinkRoutingReady()`. This lets the plugin deliver URLs buffered during cold launch without requiring a second SDK initialization from JavaScript.

Customer.io notification deep links are delivered to that listener as `url` events after readiness; they are not returned by `Linking.getInitialURL()`. If readiness is not signaled within ten seconds, Customer.io falls back to opening the destination through the system.

Expo SDK 58 and later deliver cold-start URLs through `SceneDelegate`, so `handleDeeplinkInKilledState` is not injected for those versions. The scene router replaces that legacy AppDelegate launch-options workaround.

## Acknowledged deep-link handler in Expo scene apps

By default, Expo scene apps receive Customer.io deep links through React Native `Linking`. To use
`CustomerIO.setDeepLinkHandler` instead, enable acknowledged routing:

```json
{
  "ios": {
    "acknowledgedDeepLinkRouting": true
  }
}
```

Then register the handler when your navigator is ready. You can register it before or after
`CustomerIO.initialize`, and cold-start links wait up to ten seconds for it:

```ts
CustomerIO.setDeepLinkHandler(async (url) => {
  await navigateTo(url);
  return true;
});

CustomerIO.initialize(config);
```

Cold-start links wait for the handler instead of going to `Linking`, so links aren't lost when your
navigator mounts after initialization. See the
[React Native SDK README](https://github.com/customerio/customerio-reactnative#-push-notifications)
for handler return values and fallback behavior.

This option requires Expo SDK 58+ and React Native 0.88+. It has no effect on older Expo versions.

## Live Activity links in Expo scene apps

Expo Router apps using the scene lifecycle must process Live Activity URLs once in a top-level
`app/+native-intent.tsx` file:

```ts
import { CustomerIO } from 'customerio-reactnative';

export async function redirectSystemPath({ path }: { path: string }) {
  return CustomerIO.liveActivities.handleWidgetUrl(path);
}
```

The helper reports the opened event and returns the customer's destination before Expo Router
navigates. Ordinary URLs pass through unchanged, and a Customer.io tracking URL without a
destination returns `null`. Do not also call the helper from a `Linking` listener because processing
the same tracking URL twice reports two opened events.

Expo apps without Expo Router should apply the same helper exactly once in their central initial-URL
and URL-subscription pipeline. The plugin does not edit customer-owned routing files.

After disabling Live Notifications in a previously generated iOS project, run `npx expo prebuild --clean --platform ios`. An incremental prebuild stops with this instruction so it cannot leave the generated widget target or linked Live Activities code behind.

## Push carousels

A push carousel is one push notification with several cards, each with its own image and, optionally,
its own link. It needs customerio-reactnative 8.3.0 or later on both platforms. Android draws
carousels with no setup. On iOS, a Notification Content Extension draws them. Turn it on and set the
App Group the app shares with its extensions:

```json
{
  "ios": {
    "pushNotification": {
      "useRichPush": true,
      "appGroupId": "group.com.example.app.cio",
      "carousel": { "enabled": true }
    }
  }
}
```

Prebuild then adds a `CIOPushCarouselExtension` target with the bundle id
`<ios.bundleIdentifier>.CIOPushCarouselExtension`, gives it and the app the App Group, and links the
Customer.io iOS SDK's `MessagingPushCarousel` Swift package product into it. Prebuild stops if
`appGroupId` is missing, because the extension passes the tapped card to the app through it. It also
stops when the installed `customerio-reactnative` uses a Customer.io iOS SDK older than 5.7.0, which
has no carousel product. If you already set an App Group for rich push, use that one: the app,
`NotificationService` and the carousel extension share it. With `useRichPush`, card images download
when the push arrives; without it, when the carousel opens.

The plugin adds the extension to `extra.eas.build.experimental.ios.appExtensions`, with its App
Group, so EAS Build can create its credentials and App Group capability. It doesn't add
`NotificationService` there: with EAS Build, list it yourself (bundle id
`<ios.bundleIdentifier>.richpush`) with the same App Group under
`com.apple.security.application-groups` in its `entitlements`. If you sign the app yourself, the
extension needs a provisioning profile with the same App Group as the app and `NotificationService`.

The SDK registers the carousel's notification category (`io.customer.push.carousel.v1`) alongside
the app's own. If your app replaces its notification categories later, include that one. Devices
show the message's ordinary push until the app has launched once with carousels on. A tap on a card
opens that card's link, or the message's link when the card has none, and records an open with the
card. A tap elsewhere opens the message's link.

On Expo SDK 57 and earlier, push links don't reach JavaScript when the iOS app was closed.
`handleDeeplinkInKilledState` works around that, but it knows only the message's own link, so it can't
open the card's. Expo SDK 58 and later use the scene lifecycle and get the card's link.

After turning carousels off in a previously generated iOS project, run `npx expo prebuild --clean --platform ios`. An incremental prebuild stops with this instruction so it cannot leave the generated extension behind.

## Silent push

A Customer.io silent push shows nothing. It wakes the app and hands your handler the key/value data
set on the message. It needs customerio-reactnative 7.3.0 or later and, on iOS, Expo SDK 53 or later.

Add the Remote notifications background mode to your app config:

```json
{
  "ios": {
    "infoPlist": {
      "UIBackgroundModes": ["remote-notification"]
    }
  }
}
```

Then set the handler in your entry file, so it's set when a silent push starts the app without
mounting it. With Expo Router, add an `index.js` and point `main` in `package.json` at it:

```js
// index.js
import 'expo-router/entry';
import { CustomerIO } from 'customerio-reactnative';

CustomerIO.pushMessaging.setBackgroundPushHandler(async ({ deliveryId, data }) => {
  await refreshInbox(data);
});
```

On iOS, the plugin passes `application(_:didReceiveRemoteNotification:fetchCompletionHandler:)` from
the generated `AppDelegate` to the Customer.io SDK, as `CioAppDelegateWrapper` does in a React Native
app: the SDK tracks Delivered for each silent push and hands it to your handler once JavaScript has
set one. Every other push goes on to Expo and other libraries as before. Android needs nothing from
the plugin.

With React Native Firebase in the app, handle silent pushes in one place. To use
`setBackgroundPushHandler`, set `android.setHighPriorityPushHandler` to `true` so Customer.io's Firebase
service gets each FCM message. To handle them in React Native Firebase, leave it unset and don't set
`setBackgroundPushHandler`. React Native Firebase's handlers see silent pushes either way. The React
Native SDK's [silent push guide](https://github.com/customerio/customerio-reactnative/blob/main/docs/silent-push.md)
covers both routes.

# Local development

[Here is a quick start guide to start with local development.](/local-development-readme.md)

# Contributing

Thanks for taking an interest in our project! We welcome your contributions.

We value an open, welcoming, diverse, inclusive, and healthy community for this project. We expect all  contributors to follow our [code of conduct](CODE_OF_CONDUCT.md).

# License

[MIT](LICENSE)
