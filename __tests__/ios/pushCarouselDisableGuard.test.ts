import type { ExpoConfig } from '@expo/config-types';

let mockExistingTarget: object | null = null;

jest.mock('@expo/config-plugins', () => ({
  withXcodeProject: (
    _config: ExpoConfig,
    callback: (config: Record<string, unknown>) => unknown
  ) =>
    callback({
      modResults: {
        pbxTargetByName: jest.fn((name: string) =>
          name === '"CIOPushCarouselExtension"' ? mockExistingTarget : null
        ),
      },
    }),
}));

import { withCioPushCarouselDisableGuard } from '../../plugin/src/ios/withCioPushCarouselXcodeProject';

const config = { name: 'Test App', slug: 'test-app' } as ExpoConfig;

describe('withCioPushCarouselDisableGuard', () => {
  beforeEach(() => {
    mockExistingTarget = null;
  });

  it('allows a project with no generated carousel extension', () => {
    expect(() => withCioPushCarouselDisableGuard(config)).not.toThrow();
  });

  it('requires a clean prebuild when the generated carousel extension exists', () => {
    mockExistingTarget = { name: 'CIOPushCarouselExtension' };

    expect(() => withCioPushCarouselDisableGuard(config)).toThrow(
      'npx expo prebuild --clean --platform ios'
    );
  });
});
