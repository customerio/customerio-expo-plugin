import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withRNSDKVersionCheck } from '../../plugin/src/ios/withRNSDKVersionCheck';
import { runIosDangerousMods } from '../utils';

const tempRoots: string[] = [];
afterAll(() => tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

const projectWithSDK = (version: string, iosVersion = '5.5.0'): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-rn-sdk-check-'));
  tempRoots.push(root);
  const dir = path.join(root, 'node_modules', 'customerio-reactnative');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'customerio-reactnative', version, cioNativeiOSSdkVersion: `= ${iosVersion}` })
  );
  return root;
};

const runCheck = (projectRoot: string, options = { pushCarousel: false }) =>
  runIosDangerousMods(withRNSDKVersionCheck({ name: 'Test', slug: 'test' } as ExpoConfig, options), projectRoot);

describe('customerio-reactnative version check', () => {
  // Dangerous mods run before the Xcode project and Podfile mods, which write files.
  it('stops an iOS prebuild in the dangerous mods when customerio-reactnative is older than the plugin needs', async () => {
    await expect(runCheck(projectWithSDK('8.3.0'))).rejects.toThrow(
      'needs customerio-reactnative 8.3.1 or later, but 8.3.0 is installed'
    );
  });

  it('lets a supported customerio-reactnative through', async () => {
    await expect(runCheck(projectWithSDK('8.3.1'))).resolves.toBeDefined();
  });
});

describe('push carousel iOS SDK check', () => {
  it('stops an iOS prebuild with carousels on when customerio-reactnative uses an iOS SDK without them', async () => {
    await expect(runCheck(projectWithSDK('8.3.1', '5.6.2'), { pushCarousel: true })).rejects.toThrow(
      'Push carousels need the Customer.io iOS SDK 5.7.0 or later, but customerio-reactnative 8.3.1 uses 5.6.2'
    );
  });

  it('lets carousels through from iOS SDK 5.7.0', async () => {
    await expect(runCheck(projectWithSDK('8.3.1', '5.7.0'), { pushCarousel: true })).resolves.toBeDefined();
  });

  it('lets an app without carousels through on an older iOS SDK', async () => {
    await expect(runCheck(projectWithSDK('8.3.1', '5.5.0'), { pushCarousel: false })).resolves.toBeDefined();
  });
});
