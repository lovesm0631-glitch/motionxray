// Builds the npm library + CLI bundles into lib/ (ESM).
//   lib/core/index.js — pure core engine (browser-safe: analyze, baseline, reports, colors)
//   lib/cli/index.js  — CLI, run via `npx --yes github:lovesm0631-glitch/motionxray` (playwright-core + pngjs external)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const LIB = path.join(ROOT, 'lib');

export async function buildLib() {
  fs.mkdirSync(path.join(LIB, 'core'), { recursive: true });
  fs.mkdirSync(path.join(LIB, 'cli'), { recursive: true });

  await build({
    entryPoints: [path.join(ROOT, 'src/core/index.ts')],
    outfile: path.join(LIB, 'core/index.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2020'],
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
  });

  await build({
    entryPoints: [path.join(ROOT, 'src/cli/index.ts')],
    outfile: path.join(LIB, 'cli/index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    external: ['playwright-core', 'pngjs'],
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
  });

  const cliPath = path.join(LIB, 'cli/index.js');
  let cli = fs.readFileSync(cliPath, 'utf8');
  if (!cli.startsWith('#!')) cli = '#!/usr/bin/env node\n' + cli;
  fs.writeFileSync(cliPath, cli);
  fs.chmodSync(cliPath, 0o755);

  const coreSize = fs.statSync(path.join(LIB, 'core/index.js')).size;
  const cliSize = fs.statSync(cliPath).size;
  console.log(`lib built: core ${(coreSize / 1024).toFixed(0)}KB · cli ${(cliSize / 1024).toFixed(0)}KB`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  buildLib().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
