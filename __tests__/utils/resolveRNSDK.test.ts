import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  assertRNSDKUsesSwiftPackages,
  readCustomerIOiOSVersion,
} from '../../plugin/src/utils/resolveRNSDK';

const tempRoots: string[] = [];
afterAll(() => tempRoots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

const projectWith = (pkg: Record<string, unknown> | null): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cio-rn-sdk-'));
  tempRoots.push(root);
  if (pkg) {
    const dir = path.join(root, 'node_modules', 'customerio-reactnative');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'customerio-reactnative', ...pkg })
    );
  }
  return root;
};

describe('assertRNSDKUsesSwiftPackages', () => {
  it.each(['8.0.0', '8.1.2', '8.0.0-beta.1', '9.0.0'])('accepts customerio-reactnative %s', (version) => {
    expect(() => assertRNSDKUsesSwiftPackages(projectWith({ version }))).not.toThrow();
  });

  it.each(['7.4.0', '7.1.0', '6.9.0'])(
    'stops prebuild with customerio-reactnative %s and says what to do',
    (version) => {
      expect(() => assertRNSDKUsesSwiftPackages(projectWith({ version }))).toThrow(
        `needs customerio-reactnative 8.0.0 or later, but ${version} is installed`
      );
    }
  );

  it('lets an unreadable version through for pod install to report', () => {
    expect(() => assertRNSDKUsesSwiftPackages(projectWith(null))).not.toThrow();
    expect(() => assertRNSDKUsesSwiftPackages(projectWith({ version: 42 }))).not.toThrow();
  });
});

describe('readCustomerIOiOSVersion', () => {
  it.each([
    ['= 5.3.1', '5.3.1'],
    ['=5.4.0', '5.4.0'],
    ['5.3.2', '5.3.2'],
    [' = 6.0.0-beta.1 ', '6.0.0-beta.1'],
  ])('reads %j as %s', (declared, expected) => {
    expect(
      readCustomerIOiOSVersion(projectWith({ version: '8.0.0', cioNativeiOSSdkVersion: declared }))
    ).toBe(expected);
  });

  it.each([['~> 5.3'], ['>= 5.3.1'], [''], [undefined]])(
    'refuses %j, which is not one exact version',
    (declared) => {
      expect(() =>
        readCustomerIOiOSVersion(
          projectWith({ version: '8.0.0', cioNativeiOSSdkVersion: declared })
        )
      ).toThrow('expected "cioNativeiOSSdkVersion" to be an exact version');
    }
  );

  it('names the missing package', () => {
    expect(() => readCustomerIOiOSVersion(projectWith(null))).toThrow(
      'customerio-reactnative was not found'
    );
  });
});
