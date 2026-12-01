import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withRNSDKVersionCheck } from '../../plugin/src/ios/withRNSDKVersionCheck';
import { runIosDangerousMods } from '../utils';

const tempRoots: string[] = [];
afterAll(() => tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

const projectWithSDK = (version: string): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-rn-sdk-check-'));
  tempRoots.push(root);
  const dir = path.join(root, 'node_modules', 'customerio-reactnative');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'customerio-reactnative', version }));
  return root;
};

const runCheck = (projectRoot: string) =>
  runIosDangerousMods(withRNSDKVersionCheck({ name: 'Test', slug: 'test' } as ExpoConfig), projectRoot);

describe('customerio-reactnative version check', () => {
  // Dangerous mods run before the Xcode project and Podfile mods, which write files.
  it('stops an iOS prebuild in the dangerous mods when customerio-reactnative is older than 8.0.0', async () => {
    await expect(runCheck(projectWithSDK('7.4.0'))).rejects.toThrow(
      'needs customerio-reactnative 8.0.0 or later, but 7.4.0 is installed'
    );
  });

  it('lets customerio-reactnative 8 through', async () => {
    await expect(runCheck(projectWithSDK('8.0.0'))).resolves.toBeDefined();
  });
});
