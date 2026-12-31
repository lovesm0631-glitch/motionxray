// Motion X-Ray — real CLI runs against local fixture pages (Chromium via playwright-core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'lib/cli/index.js');
const FIXTURES = path.join(ROOT, 'tests/fixtures');
fs.mkdirSync(path.join(ROOT, 'test-out'), { recursive: true });
const TMP = fs.mkdtempSync(path.join(ROOT, 'test-out', 'cli-'));

function baseEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  // Optional: extra shared-library folders for headless Chromium on minimal Linux images.
  // Set MOTIONXRAY_LD_LIBRARY_PATH (colon-separated) only when your system needs it.
  const extraLibDirs = String(env.MOTIONXRAY_LD_LIBRARY_PATH || '').split(path.delimiter).filter(Boolean);
  if (extraLibDirs.length) env.LD_LIBRARY_PATH = [env.LD_LIBRARY_PATH, ...extraLibDirs].filter(Boolean).join(':');
  return env;
}

function runCli(args, env = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd: ROOT, env: baseEnv(env), timeout: 180000, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({ code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

const fixture = (name) => path.join(FIXTURES, name);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

let beforeRun;
let beforeReport;

test('CLI: --help prints usage and exits 0', async () => {
  const r = await runCli(['--help']);
  assert.equal(r.code, 0);
  assert.ok(r.stdout.includes('Usage'));
  assert.ok(r.stdout.includes('--fail-on'));
  assert.ok(r.stdout.includes('--phases'));
  assert.ok(r.stdout.includes('github:lovesm0631-glitch/motionxray'));
  assert.ok(!r.stdout.includes('npx --yes motionxray '), 'help must not suggest installing the unpublished npm name');
  assert.ok(!r.stdout.includes('npm install -g motionxray'), 'package is not published on npm');
});

test('CLI: invoked through a bin symlink (.bin/motionxray) still runs', async () => {
  const binDir = path.join(TMP, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const link = path.join(binDir, 'motionxray');
  try {
    fs.unlinkSync(link);
  } catch {}
  fs.symlinkSync(CLI, link);
  const r = await new Promise((resolve) => {
    execFile(link, ['--help'], { cwd: ROOT, env: baseEnv(), timeout: 60000 }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes('Usage'), `expected usage text, got: ${r.stdout}${r.stderr}`);
});

test('CLI: --version prints the version', async () => {
  const r = await runCli(['--version']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), '0.1.0');
});

test('CLI: no target or missing target exits 1 with a clear error', async () => {
  const r1 = await runCli([]);
  assert.equal(r1.code, 1);
  assert.ok(r1.stderr.includes('No target given'));
  const r2 = await runCli([path.join(TMP, 'does-not-exist')]);
  assert.equal(r2.code, 1);
  assert.ok(r2.stderr.includes('Target not found'));
});

test('CLI: static-pass fixture (JS motion only) — static CSS view PASS, runtime fails with all motion kinds, evidence + reports written, --fail-on any exits 2', async () => {
  const out = path.join(TMP, 'before-out');
  const base = path.join(TMP, 'before.json');
  beforeRun = await runCli([fixture('site-static-pass'), '--out', out, '--save-baseline', base, '--fail-on', 'any']);
  assert.equal(beforeRun.code, 2, beforeRun.stderr);
  beforeReport = readJson(path.join(out, 'motionxray.json'));

  // report files
  for (const f of ['motionxray.json', 'motionxray.md', 'motionxray-report.html', 'filmstrip.png']) {
    assert.ok(fs.existsSync(path.join(out, f)), `missing ${f}`);
    assert.ok(fs.statSync(path.join(out, f)).size > 200, `${f} is empty`);
  }
  assert.ok(fs.existsSync(base));

  const r = beforeReport;
  assert.equal(r.tool, 'motionxray');
  assert.equal(r.version, '0.1.0');
  assert.equal(r.reducedMotion.emulated, true);
  assert.equal(r.reducedMotion.matches, true, 'matchMedia must report reduce inside the page');
  assert.equal(r.staticScan.verdict, 'pass');
  assert.equal(r.staticScan.ungatedAnimations, 0);
  assert.equal(r.staticScan.keyframes, 0);
  assert.equal(r.summary.staticVerdict, 'pass');
  assert.ok(r.summary.traces >= 8, `expected >= 8 traces, got ${r.summary.traces}`);
  assert.ok(r.summary.score <= 60, `expected low score, got ${r.summary.score}`);
  assert.equal(r.summary.verdict, 'fail');
  assert.equal(r.summary.byCriterion['reduced-motion'].fail, r.summary.traces);

  const kinds = new Set(r.traces.map((t) => t.kind));
  for (const k of ['js-transform', 'waapi-animation', 'parallax', 'autoplay-video', 'animated-gif', 'smooth-scroll']) {
    assert.ok(kinds.has(k), `missing trace kind ${k}; got ${[...kinds].join(', ')}`);
  }
  const badge = r.traces.find((t) => t.selector === '#orbit-badge');
  assert.ok(badge, 'rAF badge trace');
  assert.equal(badge.phase, 'load');
  assert.equal(badge.trigger, 'auto');
  assert.equal(badge.change.continuous, true);
  assert.equal(badge.criteria['2.2.2'].status, 'fail');
  assert.ok(badge.change.transformDelta > 0.05, `badge transform delta ${badge.change.transformDelta}`);

  const card = r.traces.find((t) => t.selector === '#card-1');
  assert.ok(card, 'hover card trace');
  assert.equal(card.trigger, 'hover');
  assert.equal(card.kind, 'waapi-animation');
  assert.equal(card.animation.durationMs, 360);
  assert.equal(card.criteria['2.3.3'].code, 'hover-motion');

  const hero = r.traces.find((t) => t.selector === '#hero-art');
  assert.ok(hero, 'parallax trace');
  assert.equal(hero.kind, 'parallax');
  assert.equal(hero.criteria['2.3.3'].code, 'parallax-motion');

  const panel = r.traces.find((t) => t.selector === '#faq-panel');
  assert.ok(panel, 'click toggle trace');
  assert.equal(panel.trigger, 'click');

  const video = r.traces.find((t) => t.kind === 'autoplay-video');
  assert.ok(video && video.animation.infinite === true);
  assert.equal(video.criteria['2.2.2'].code, 'autoplay-video');
  const gif = r.traces.find((t) => t.kind === 'animated-gif');
  assert.ok(gif && gif.criteria['2.2.2'].code === 'animated-gif');

  // Every trace is graded against the three criteria; every trace fails reduced-motion.
  for (const t of r.traces) {
    assert.ok(t.criteria['reduced-motion'] && t.criteria['2.3.3'] && t.criteria['2.2.2'], `criteria missing on #${t.index}`);
    assert.ok(Array.isArray(t.issues) && t.issues.length >= 1);
    assert.equal(t.status, 'fail');
  }
  assert.equal(r.issues.length, r.summary.failures + r.summary.warnings);

  // Evidence images: composite embedded as data URL + files on disk
  const withImg = r.traces.filter((t) => t.images && typeof t.images.composite === 'string');
  assert.ok(withImg.length >= r.summary.traces - 1, `expected evidence for nearly all traces, got ${withImg.length}/${r.summary.traces}`);
  for (const t of withImg) {
    assert.ok(t.images.composite.startsWith('data:image/png;base64,'), `trace #${t.index} composite is not embedded`);
    const b = String(t.index).padStart(2, '0');
    for (const suffix of ['.png', '-before.png', '-after.png', '-diff.png']) {
      assert.ok(fs.existsSync(path.join(out, 'traces', `trace-${b}${suffix}`)), `missing trace-${b}${suffix}`);
    }
  }
  // The three screenshots of a parallaxtrace differ (before vs after really moved pixels)
  const heroIdx = String(hero.index).padStart(2, '0');
  const b1 = fs.readFileSync(path.join(out, 'traces', `trace-${heroIdx}-before.png`));
  const b2 = fs.readFileSync(path.join(out, 'traces', `trace-${heroIdx}-after.png`));
  assert.ok(!b1.equals(b2), 'before/after evidence for the parallax trace should differ');

  const md = fs.readFileSync(path.join(out, 'motionxray.md'), 'utf8');
  assert.ok(md.includes('Motion X-Ray audit'));
  assert.ok(md.includes('Static CSS view'));
  assert.ok(md.includes('PASS (0 ungated animations)'));
  const html = fs.readFileSync(path.join(out, 'motionxray-report.html'), 'utf8');
  assert.ok(html.includes('Reduced-Motion Runtime Audit'));
  assert.ok(html.includes('data:image/png;base64,'));
  assert.ok(!/<script/i.test(html), 'report must have no scripts');

  const stdout = beforeRun.stdout;
  assert.ok(stdout.includes('FAIL'));
  assert.ok(stdout.includes('Static CSS view: PASS (0 ungated animations)'));
  assert.ok(stdout.includes('GATE FAILED (any)'));
});

test('CLI: reduced-fixed fixture is clean (0 traces, 100, --fail-on critical exits 0, --json prints JSON)', async () => {
  const out = path.join(TMP, 'after-out');
  const r = await runCli([fixture('site-reduced-fixed'), '--out', out, '--fail-on', 'critical', '--json']);
  assert.equal(r.code, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.summary.traces, 0);
  assert.equal(report.summary.score, 100);
  assert.equal(report.summary.verdict, 'pass');
  assert.equal(report.summary.staticVerdict, 'pass');
  assert.equal(report.stats.jsQueriesReducedMotion, true, 'the fixed page checks matchMedia in its own JS');
  assert.equal(report.reducedMotion.matches, true);
  assert.ok(report.stats.videos >= 1, 'video element still counted');
  assert.ok(fs.existsSync(path.join(out, 'motionxray.json')));
  assert.ok(!fs.existsSync(path.join(out, 'filmstrip.png')), 'no filmstrip when nothing moved');
});

test('CLI: baseline diff — fixed page against the before report shows all issues fixed, score up, --fail-on new exits 0', async () => {
  const out = path.join(TMP, 'after-baseline');
  const r = await runCli([fixture('site-reduced-fixed'), '--out', out, '--baseline', path.join(TMP, 'before.json'), '--fail-on', 'new', '--quiet']);
  assert.equal(r.code, 0, r.stderr);
  const report = readJson(path.join(out, 'motionxray.json'));
  assert.ok(report.baseline, 'baseline diff missing');
  assert.equal(report.baseline.new.length, 0);
  assert.equal(report.baseline.fixed.length, beforeReport.issues.length);
  assert.equal(report.baseline.scoreDelta, 100 - beforeReport.summary.score);
  assert.equal(report.baseline.baselineScore, beforeReport.summary.score);
  assert.equal(report.baseline.currentScore, 100);
  const md = fs.readFileSync(path.join(out, 'motionxray.md'), 'utf8');
  assert.ok(md.includes('Baseline diff'));
  const html = fs.readFileSync(path.join(out, 'motionxray-report.html'), 'utf8');
  assert.ok(html.includes('Baseline comparison'));
  assert.ok(html.includes('Fixed since baseline'));
});

test('CLI: reverse baseline (before page against after report) reports new issues and fails --fail-on new with exit 2', async () => {
  const out = path.join(TMP, 'before-with-new');
  const afterJson = path.join(TMP, 'after-baseline/motionxray.json');
  const r = await runCli([fixture('site-static-pass'), '--out', out, '--baseline', afterJson, '--fail-on', 'new', '--phases', 'scroll', '--quiet']);
  assert.equal(r.code, 2, r.stderr);
  const report = readJson(path.join(out, 'motionxray.json'));
  assert.ok(report.baseline.new.length > 0);
  assert.equal(report.baseline.fixed.length, 0);
  assert.ok(report.baseline.scoreDelta < 0);
});

test('CLI: --phases load --max-traces 1 --no-embed --lang ko --viewport 390x844 --json (mobile, Korean, relative image paths)', async () => {
  const out = path.join(TMP, 'load-only');
  const r = await runCli([fixture('site-static-pass'), '--out', out, '--phases', 'load', '--max-traces', '1', '--no-embed', '--lang', 'ko', '--viewport', '390x844', '--json']);
  assert.equal(r.code, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.viewport.width, 390);
  assert.equal(report.viewport.height, 844);
  assert.equal(report.traces.length, 1);
  assert.equal(report.stats.scrollSteps, 0);
  assert.equal(report.stats.hoverCandidates, 0);
  assert.equal(report.stats.clickCandidates, 0);
  const t = report.traces[0];
  assert.equal(t.selector, '#orbit-badge');
  if (t.images) {
    assert.ok(!String(t.images.composite).startsWith('data:'), 'no-embed keeps relative paths');
    assert.equal(t.images.composite, `traces/trace-0${t.index}.png`);
  }
  const md = fs.readFileSync(path.join(out, 'motionxray.md'), 'utf8');
  assert.ok(md.includes('Motion X-Ray 감사 결과'));
  assert.ok(md.includes('정적 CSS 검사 뷰'));
  const html = fs.readFileSync(path.join(out, 'motionxray-report.html'), 'utf8');
  assert.ok(html.includes('모션 줄이기 런타임 감사 리포트'));
});

test('CLI: bad options fail fast with exit 1', async () => {
  const r1 = await runCli(['--phases', 'load,teleport', fixture('site-static-pass')]);
  assert.equal(r1.code, 1);
  assert.ok(r1.stderr.includes('Unknown --phases'));
  const r2 = await runCli(['--fail-on', 'whatever', fixture('site-static-pass')]);
  assert.equal(r2.code, 1);
  assert.ok(r2.stderr.includes('Bad --fail-on'));
  const r3 = await runCli(['--viewport', 'abc', fixture('site-static-pass')]);
  assert.equal(r3.code, 1);
  assert.ok(r3.stderr.includes('Bad --viewport'));
  const r4 = await runCli(['--unknown-flag']);
  assert.equal(r4.code, 1);
  assert.ok(r4.stderr.includes('Unknown option'));
});
