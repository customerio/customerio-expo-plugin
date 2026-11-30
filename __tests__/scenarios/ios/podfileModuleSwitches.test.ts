import { applyCioPodfileChanges } from '../../../plugin/src/helpers/utils/injectCIOPodfileCode';
import { logger } from '../../../plugin/src/utils/logger';

jest.mock('../../../plugin/src/utils/logger', () => ({
  logger: { warn: jest.fn() },
}));

const OFF = {
  locationEnabled: false,
  geofenceEnabled: false,
  liveActivitiesEnabled: false,
};

// The shape of Expo's template Podfile, cut down to the lines the transform cares about.
const expoPodfile = [
  'require File.join(File.dirname(`node --print "require.resolve(\'expo/package.json\')"`), "scripts/autolinking")',
  '',
  "platform :ios, '16.4'",
  '',
  'prepare_react_native_project!',
  '',
  "target 'TestApp' do",
  '  use_expo_modules!',
  '  config = use_native_modules!(config_command)',
  '  use_react_native!(',
  '    :path => config[:reactNativePath],',
  '  )',
  '',
  '  post_install do |installer|',
  '    react_native_post_install(installer)',
  '  end',
  'end',
  '',
].join('\n');

// What customerio-expo-plugin 4.x left in that Podfile: the app target's subspec line before
// post_install, then the widget and notification extension targets appended at the end. The
// notification block was appended without a trailing newline.
const podfileFrom4x =
  expoPodfile.replace(
    '  post_install do |installer|',
    [
      '# --- CustomerIO Host App START ---',
      "  pod 'customerio-reactnative', :subspecs => ['fcm', 'geofence', 'liveactivities'], :path => '../node_modules/customerio-reactnative'",
      '# --- CustomerIO Host App END ---',
      '  post_install do |installer|',
    ].join('\n')
  ) +
  [
    '# --- CustomerIO Live Activity START ---',
    "target 'CIOLiveActivityWidget' do",
    '  use_frameworks! :linkage => :static',
    "  pod 'CustomerIOLiveActivitiesTemplates'",
    "  pod 'CustomerIOLiveActivitiesAttributes'",
    'end',
    '# --- CustomerIO Live Activity END ---',
    '# --- CustomerIO Notification START ---',
    "target 'NotificationService' do",
    '  use_frameworks! :linkage => :static',
    "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative'",
    'end',
    '# --- CustomerIO Notification END ---',
  ].join('\n');

describe('ios scenarios — applyCioPodfileChanges', () => {
  beforeEach(() => jest.clearAllMocks());

  it('writes the switches before prepare_react_native_project!, off included', () => {
    expect(applyCioPodfileChanges(expoPodfile, OFF)).toMatchInlineSnapshot(`
      "require File.join(File.dirname(\`node --print "require.resolve('expo/package.json')"\`), "scripts/autolinking")

      platform :ios, '16.4'

      # --- CustomerIO Module Switches START ---
      # Read by the customerio-reactnative podspec to choose the Customer.io iOS modules it links.
      $customerio_push_provider = nil
      $customerio_location_enabled = false
      $customerio_geofence_enabled = false
      $customerio_live_activities_enabled = false
      # --- CustomerIO Module Switches END ---

      prepare_react_native_project!

      target 'TestApp' do
        use_expo_modules!
        config = use_native_modules!(config_command)
        use_react_native!(
          :path => config[:reactNativePath],
        )

        post_install do |installer|
          react_native_post_install(installer)
        end
      end
      "
    `);
  });

  it.each(['apn', 'fcm', 'fcm-core'] as const)(
    'writes the push provider %s with the switches',
    (pushProvider) => {
      const next = applyCioPodfileChanges(expoPodfile, {
        ...OFF,
        pushProvider,
      });

      expect(next).toContain(
        `choose the Customer.io iOS modules it links.\n$customerio_push_provider = '${pushProvider}'\n$customerio_location_enabled = false`
      );
    }
  );

  // All four are always written, so the Podfile states the app's choices explicitly; nil is no push
  // provider.
  it('writes the push provider as nil without push, replacing one an earlier prebuild wrote', () => {
    const withPush = applyCioPodfileChanges(expoPodfile, {
      ...OFF,
      pushProvider: 'fcm-core',
    });

    const next = applyCioPodfileChanges(withPush, OFF);

    expect(next).toContain('$customerio_push_provider = nil\n');
    expect(next).toBe(applyCioPodfileChanges(expoPodfile, OFF));
  });

  it('turns location on with geofence, since geofence needs the Location module', () => {
    const next = applyCioPodfileChanges(expoPodfile, {
      ...OFF,
      geofenceEnabled: true,
    });

    expect(next).toContain('$customerio_location_enabled = true');
    expect(next).toContain('$customerio_geofence_enabled = true');
    expect(next).toContain('$customerio_live_activities_enabled = false');
  });

  it('replaces the switches in place when they change, and is stable on a rerun', () => {
    const first = applyCioPodfileChanges(expoPodfile, OFF);
    const changed = applyCioPodfileChanges(first, {
      locationEnabled: true,
      geofenceEnabled: false,
      liveActivitiesEnabled: true,
    });

    expect(changed).toBe(
      first
        .replace(
          '$customerio_location_enabled = false',
          '$customerio_location_enabled = true'
        )
        .replace(
          '$customerio_live_activities_enabled = false',
          '$customerio_live_activities_enabled = true'
        )
    );
    expect(
      applyCioPodfileChanges(changed, {
        locationEnabled: true,
        geofenceEnabled: false,
        liveActivitiesEnabled: true,
      })
    ).toBe(changed);
    expect(
      (changed.match(/CustomerIO Module Switches START/g) ?? []).length
    ).toBe(1);
  });

  it('removes every block plugin 4.x wrote and leaves the rest of the Podfile as it was', () => {
    const switches = {
      locationEnabled: false,
      geofenceEnabled: true,
      liveActivitiesEnabled: true,
    };

    expect(applyCioPodfileChanges(podfileFrom4x, switches)).toBe(
      applyCioPodfileChanges(expoPodfile, switches)
    );
  });

  it('gives the same Podfile when an upgraded project is prebuilt again', () => {
    const upgraded = applyCioPodfileChanges(podfileFrom4x, OFF);

    expect(applyCioPodfileChanges(upgraded, OFF)).toBe(upgraded);
    expect(upgraded).not.toMatch(/pod '(customerio-reactnative|CustomerIO)/);
  });

  // An app could add its own pods to the extension target inside the plugin's 4.x block (the test app
  // did, for a shared Swift pod). Dropping them would break any extension code that imports them.
  it("keeps the app's own pods from a 4.x extension block, with their target", () => {
    const withAppPod = podfileFrom4x.replace(
      "  pod 'customerio-reactnative-richpush/fcm'",
      "  pod 'Sentry', '~> 9.0'\n  pod 'customerio-reactnative-richpush/fcm'"
    );

    const next = applyCioPodfileChanges(withAppPod, OFF);

    expect(next.slice(next.indexOf("target 'NotificationService' do"))).toBe(
      [
        "target 'NotificationService' do",
        '  use_frameworks! :linkage => :static',
        "  pod 'Sentry', '~> 9.0'",
        'end',
        '',
      ].join('\n')
    );
    expect(next).not.toMatch(
      /CustomerIO (Notification|Live Activity|Host App)/
    );
    expect(next).not.toMatch(/pod '(customerio-reactnative|CustomerIO)/);
    expect(applyCioPodfileChanges(next, OFF)).toBe(next);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('kept the rest of it')
    );
  });

  // Only the exact pod names earlier plugin versions wrote are Customer.io's to remove.
  it.each([
    ["pod 'CustomerIO-NotificationMetrics'"],
    ["pod 'Adapters', :path => '../CustomerIOAdapters'"],
  ])('keeps an app pod named like a Customer.io one, or with a Customer.io path: %s', (line) => {
    const withAppPod = podfileFrom4x.replace(
      "  pod 'customerio-reactnative-richpush/fcm'",
      `  ${line}\n  pod 'customerio-reactnative-richpush/fcm'`
    );

    const next = applyCioPodfileChanges(withAppPod, OFF);

    expect(next).toContain(
      `target 'NotificationService' do\n  use_frameworks! :linkage => :static\n  ${line}\nend\n`
    );
    expect(next).not.toContain('richpush');
  });

  it.each([
    ["pod('Sentry', '~> 9.0')", "pod('Sentry', '~> 9.0')"],
    ['# Sentry for crash reports', '# Sentry for crash reports'],
  ])(
    'keeps app-authored Ruby such as %s in a 4.x extension block',
    (line, expected) => {
      const withAppLine = podfileFrom4x.replace(
        "  pod 'customerio-reactnative-richpush/fcm'",
        `  ${line}\n  pod('customerio-reactnative-richpush/fcm')`
      );

      const next = applyCioPodfileChanges(withAppLine, OFF);

      expect(next).toContain(
        `target 'NotificationService' do\n  use_frameworks! :linkage => :static\n  ${expected}\nend\n`
      );
      expect(next).not.toContain('richpush');
    }
  );

  it.each([
    [
      "  pod 'customerio-reactnative-richpush/fcm',\n    :path => '../node_modules/customerio-reactnative'",
    ],
    [
      "  pod('customerio-reactnative-richpush/fcm',\n      :path => '../node_modules/customerio-reactnative')",
    ],
    [
      "  pod 'customerio-reactnative-richpush/fcm', \\\n    :path => '../node_modules/customerio-reactnative' # rich push",
    ],
    [
      "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative', :configurations => [\n    'Debug',\n    'Release'\n  ]",
    ],
    [
      "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative', :inhibit_warnings => {\n    :all => true\n  }",
    ],
    [
      "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative(',\n    :configurations => ['Release']",
    ],
    [
      "  pod 'customerio-reactnative-richpush/fcm', :path => '../release #2/customerio-reactnative', :configurations => [\n    'Release'\n  ] # rich push",
    ],
  ])(
    'removes a Customer.io pod declared over several lines, whole: %j',
    (declaration) => {
      const edited = podfileFrom4x.replace(
        "  pod 'customerio-reactnative-richpush/fcm', :path => '../node_modules/customerio-reactnative'",
        declaration
      );

      const next = applyCioPodfileChanges(edited, OFF);

      expect(next).toBe(applyCioPodfileChanges(podfileFrom4x, OFF));
      expect(next).not.toContain("target 'NotificationService'");
    }
  );

  it('keeps a commented-out Customer.io pod line out of the way', () => {
    const edited = podfileFrom4x.replace(
      "  pod 'customerio-reactnative-richpush/fcm'",
      "# pod 'customerio-reactnative-richpush/apn'\n  pod 'customerio-reactnative-richpush/fcm'"
    );

    expect(() => applyCioPodfileChanges(edited, OFF)).not.toThrow();
  });

  // Rewriting a block edited beyond what can be taken apart would leave Ruby that doesn't parse, or a
  // trunk pod behind. Stop before writing anything, and say what to remove.
  it('stops with what to remove when an edited block still names a Customer.io pod', () => {
    const edited = podfileFrom4x.replace(
      "  pod 'customerio-reactnative-richpush/fcm'",
      "  richpush = 'customerio-reactnative-richpush/fcm'\n  pod richpush"
    );

    expect(() => applyCioPodfileChanges(edited, OFF)).toThrow(
      /# --- CustomerIO Notification START --- was edited.*richpush = 'customerio-reactnative-richpush\/fcm'/
    );
  });

  it('keeps the 4.x NotificationService block when asked, and still removes the others', () => {
    const next = applyCioPodfileChanges(podfileFrom4x, OFF, {
      keepLegacyNotificationBlock: true,
    });

    expect(next).toContain(
      "# --- CustomerIO Notification START ---\ntarget 'NotificationService' do"
    );
    expect(next).toContain("pod 'customerio-reactnative-richpush/fcm'");
    expect(next).not.toMatch(/CustomerIO (Host App|Live Activity) START/);
  });

  it('falls back to the first target when the Podfile has no prepare_react_native_project!', () => {
    const podfile = "platform :ios, '16.4'\n\ntarget 'TestApp' do\nend\n";

    expect(applyCioPodfileChanges(podfile, OFF)).toMatch(
      /platform :ios, '16\.4'\n\n# --- CustomerIO Module Switches START ---[\s\S]*# --- CustomerIO Module Switches END ---\n\ntarget 'TestApp' do/
    );
  });

  it('puts the switches at the top when there is no target either', () => {
    expect(applyCioPodfileChanges('# empty\n', OFF)).toMatch(
      /^# --- CustomerIO Module Switches START ---[\s\S]*END ---\n\n# empty\n$/
    );
  });

  it('leaves a 4.x block without its end marker in place and says what to delete', () => {
    const broken = expoPodfile.replace(
      '  post_install do |installer|',
      "# --- CustomerIO Host App START ---\n  pod 'customerio-reactnative/apn'\n  post_install do |installer|"
    );

    const next = applyCioPodfileChanges(broken, OFF);

    expect(next).toContain("pod 'customerio-reactnative/apn'");
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Found # --- CustomerIO Host App START --- without # --- CustomerIO Host App END ---'
      )
    );
  });

  it('leaves a switches block without its end marker unchanged', () => {
    const broken = `# --- CustomerIO Module Switches START ---\n$customerio_location_enabled = true\n${expoPodfile}`;

    expect(applyCioPodfileChanges(broken, OFF)).toBe(broken);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
