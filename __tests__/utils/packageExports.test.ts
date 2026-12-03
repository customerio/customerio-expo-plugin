import { createRequire } from 'module';
import * as path from 'path';

const repoRoot = path.resolve(__dirname, '../..');
// Requiring the package by its own name makes Node apply package.json `exports`, as it does in an app.
const requireFromPackage = createRequire(path.join(repoRoot, 'package.json'));

// `expo install` only adds the plugin to the app config when it can resolve the plugin file:
// Expo SDK 58 looks up `customerio-expo-plugin/app.plugin`, SDK 54 `customerio-expo-plugin/app.plugin.js`.
test.each([
  'customerio-expo-plugin/app.plugin',
  'customerio-expo-plugin/app.plugin.js',
])('exports %s as the config plugin file', (specifier) => {
  expect(requireFromPackage.resolve(specifier)).toBe(
    path.join(repoRoot, 'plugin', 'app.plugin.js')
  );
});
