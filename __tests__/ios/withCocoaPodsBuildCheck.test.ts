import type { ExpoConfig } from '@expo/config-types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withCocoaPodsBuildCheck } from '../../plugin/src/ios/withCocoaPodsBuildCheck';
import { runIosDangerousMods } from '../utils';

const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-cocoapods-check-'));
afterAll(() => fs.rmSync(projectRoot, { recursive: true, force: true }));

const run = (experiments?: Record<string, unknown>) =>
  runIosDangerousMods(
    withCocoaPodsBuildCheck({ name: 'Test', slug: 'test', experiments } as ExpoConfig),
    projectRoot
  );

describe("Expo's Swift Package Manager preview", () => {
  // The Podfile globals that carry the push provider and module switches only reach Expo's CocoaPods build.
  it('stops an iOS prebuild in the dangerous mods when experiments.swiftPackageManager is on', async () => {
    await expect(run({ swiftPackageManager: true })).rejects.toThrow(
      "supports Expo's CocoaPods iOS build, and experiments.swiftPackageManager is on"
    );
  });

  it.each([undefined, {}, { swiftPackageManager: false }])('lets experiments %j through', async (experiments) => {
    await expect(run(experiments)).resolves.toBeDefined();
  });
});
