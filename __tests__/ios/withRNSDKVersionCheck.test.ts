import type { ExpoConfig } from '@expo/config-types';
import { BaseMods, evalModsAsync } from '@expo/config-plugins';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withRNSDKVersionCheck } from '../../plugin/src/ios/withRNSDKVersionCheck';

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

// Runs the iOS dangerous mods the way Expo does, with only the dangerous provider, so nothing else reads or
// writes the project.
const runIosDangerousMods = (projectRoot: string) => {
  const config = withRNSDKVersionCheck({ name: 'Test', slug: 'test' } as ExpoConfig);
  const withProvider = BaseMods.withGeneratedBaseMods(config, {
    platform: 'ios',
    providers: { dangerous: BaseMods.provider({ getFilePath: () => '', read: async () => ({}), write: async () => {} }) },
  });
  return evalModsAsync(withProvider, { projectRoot, platforms: ['ios'], assertMissingModProviders: false });
};

describe('customerio-reactnative version check', () => {
  // Dangerous mods run before the Xcode project and Podfile mods, which write files.
  it('stops an iOS prebuild in the dangerous mods when customerio-reactnative is older than 8.0.0', async () => {
    await expect(runIosDangerousMods(projectWithSDK('7.4.0'))).rejects.toThrow(
      'needs customerio-reactnative 8.0.0 or later, but 7.4.0 is installed'
    );
  });

  it('lets customerio-reactnative 8 through', async () => {
    await expect(runIosDangerousMods(projectWithSDK('8.0.0'))).resolves.toBeDefined();
  });
});
