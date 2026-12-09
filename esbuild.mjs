// Bundles the extension host, the webview and the integration tests.
//
//   node esbuild.mjs               development build (sourcemaps, integration tests)
//   node esbuild.mjs --production  minified build for packaging, plus third-party notices
//   node esbuild.mjs --watch       rebuild on change

import * as esbuild from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {esbuild.BuildOptions} */
const common = {
  bundle: true,
  minify: production,
  sourcemap: production ? false : 'linked',
  logLevel: 'info',
  metafile: true,
};

/** @type {esbuild.BuildOptions[]} */
const builds = [
  {
    ...common,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'dist/extension.js',
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
  },
  {
    ...common,
    // Emits dist/webview.js and, from the imported stylesheets, dist/webview.css.
    entryPoints: { webview: 'src/webview/main.ts' },
    outdir: 'dist',
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
    loader: { '.png': 'dataurl', '.svg': 'dataurl' },
  },
];

if (!production) {
  builds.push({
    ...common,
    entryPoints: ['test/integration/*.test.ts'],
    outdir: 'out/test/integration',
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode', 'mocha'],
  });
}

/** Collect the license of every npm package that ended up in a bundle. */
function writeThirdPartyNotices(results) {
  const packages = new Map();
  for (const result of results) {
    for (const input of Object.keys(result.metafile.inputs)) {
      const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
      if (match) {
        packages.set(match[1], true);
      }
    }
  }
  const sections = [...packages.keys()].sort().map((dir) => {
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const licenseFile = readdirSync(dir).find((name) => /^(licen[cs]e|copying)/i.test(name));
    const text = licenseFile ? readFileSync(path.join(dir, licenseFile), 'utf8').trim() : `License: ${pkg.license}`;
    return `${pkg.name}@${pkg.version} (${pkg.license ?? 'see below'})\n${'-'.repeat(60)}\n${text}\n`;
  });
  const header = 'FIT File Viewer bundles the following third-party software.\n\n';
  writeFileSync('dist/THIRD_PARTY_NOTICES.txt', header + sections.join('\n\n'));
  console.log(`Wrote dist/THIRD_PARTY_NOTICES.txt (${packages.size} packages)`);
}

if (watch) {
  const contexts = await Promise.all(builds.map((options) => esbuild.context(options)));
  await Promise.all(contexts.map((context) => context.watch()));
} else {
  const results = await Promise.all(builds.map((options) => esbuild.build(options)));
  if (production) {
    if (!existsSync('dist')) {
      mkdirSync('dist');
    }
    writeThirdPartyNotices(results);
  }
}
