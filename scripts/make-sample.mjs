// Regenerates the built-in Report Studio sample from the real CLI on the bundled fixtures.
//   npm run sample
// Outputs: src/web/sample-report.json (before fix), src/web/sample-baseline.json (after fix),
//          src/web/sample-assets/filmstrip.png, trace-NN.png
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'lib/cli/index.js');
const FIXTURES = path.join(ROOT, 'tests/fixtures');
const OUT = path.join(ROOT, 'test-out', 'sample-gen');
const WEB = path.join(ROOT, 'src/web');
const ASSETS = path.join(WEB, 'sample-assets');

function run(args) {
  const env = { ...process.env };
  // Optional: extra shared-library folders for headless Chromium on minimal Linux images.
  // Set MOTIONXRAY_LD_LIBRARY_PATH (colon-separated) only when your system needs it.
  const extraLibDirs = String(env.MOTIONXRAY_LD_LIBRARY_PATH || '').split(path.delimiter).filter(Boolean);
  if (extraLibDirs.length) env.LD_LIBRARY_PATH = [env.LD_LIBRARY_PATH, ...extraLibDirs].filter(Boolean).join(':');
  execFileSync(process.execPath, [CLI, ...args], { cwd: ROOT, env, stdio: 'inherit' });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ASSETS, { recursive: true });
for (const f of fs.readdirSync(ASSETS)) fs.unlinkSync(path.join(ASSETS, f));

// Before fix → current sample report
run([path.join(FIXTURES, 'site-static-pass'), '--out', path.join(OUT, 'before'), '--quiet']);
const before = JSON.parse(fs.readFileSync(path.join(OUT, 'before/motionxray.json'), 'utf8'));
before.target = 'Built-in sample — Aurora Studio landing (before fix)';
before.page = { url: 'fixture://aurora-studio/before', title: 'Aurora Studio — static CSS passes, runtime fails' };
fs.writeFileSync(path.join(WEB, 'sample-report.json'), JSON.stringify(before, null, 2) + '\n');
fs.copyFileSync(path.join(OUT, 'before/filmstrip.png'), path.join(ASSETS, 'filmstrip.png'));
for (const trace of before.traces) {
  const name = `trace-${String(trace.index).padStart(2, '0')}.png`;
  const src = path.join(OUT, 'before/traces', name);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(ASSETS, name));
}

// After fix → reference baseline (reduced-motion honoured: 0 traces, 100)
run([path.join(FIXTURES, 'site-reduced-fixed'), '--out', path.join(OUT, 'after'), '--quiet']);
const after = JSON.parse(fs.readFileSync(path.join(OUT, 'after/motionxray.json'), 'utf8'));
after.target = 'Built-in sample — Aurora Studio landing (after reduced-motion fix)';
after.page = { url: 'fixture://aurora-studio/after', title: 'Aurora Studio — reduced-motion fix applied' };
fs.writeFileSync(path.join(WEB, 'sample-baseline.json'), JSON.stringify(after, null, 2) + '\n');

console.log(
  `sample generated: before ${before.summary.traces} traces · ${before.summary.failures} failures · score ${before.summary.score} (static view ${before.summary.staticVerdict}) / after score ${after.summary.score} (${after.summary.traces} traces)`
);
