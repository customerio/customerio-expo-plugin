import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withReactNativeFirebaseWarning } from '../../plugin/src/ios/withXcodeProject';
import { logger } from '../../plugin/src/utils/logger';
import { runIosDangerousMods } from '../utils';

jest.mock('../../plugin/src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

const tempRoots: string[] = [];
afterAll(() => tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

const project = ({ withReactNativeFirebase }: { withReactNativeFirebase: boolean }): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-rnfb-warning-'));
  tempRoots.push(root);
  if (withReactNativeFirebase) {
    const dir = path.join(root, 'node_modules', '@react-native-firebase', 'app');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"@react-native-firebase/app"}');
  }
  return root;
};

const run = (projectRoot: string) =>
  runIosDangerousMods(withReactNativeFirebaseWarning({ name: 'Test', slug: 'test' } as ExpoConfig), projectRoot);

describe('React Native Firebase with the fcm provider', () => {
  beforeEach(() => jest.clearAllMocks());

  it('says to set useFirebaseFromApp when React Native Firebase is installed', async () => {
    await run(project({ withReactNativeFirebase: true }));

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /useFirebaseFromApp to true, add @react-native-firebase\/messaging, and use dynamic frameworks.*CocoaPods.*leave useFirebaseFromApp unset/
      )
    );
  });

  it('says nothing without React Native Firebase', async () => {
    await run(project({ withReactNativeFirebase: false }));

    expect(logger.warn).not.toHaveBeenCalled();
  });
});
