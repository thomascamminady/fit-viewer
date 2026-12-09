import { defineConfig } from '@vscode/test-cli';

// `npm run test:integration` runs every configuration; pick one with `-- --label stable`.
const shared = {
  files: 'out/test/integration/**/*.test.js',
  mocha: { ui: 'tdd', timeout: 60_000 },
  launchArgs: ['--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes'],
};

export default defineConfig([
  { ...shared, label: 'stable', version: 'stable' },
  // The oldest VS Code that package.json's engines field claims to support.
  { ...shared, label: 'minimum', version: '1.96.0' },
]);
