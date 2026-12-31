// Motion X-Ray — static site / SEO / packaging checks against the built dist/ + docs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const DOMAIN = 'https://motionxray.vercel.app';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(DIST);
const pages = files
  .filter((f) => f.endsWith('index.html') || path.basename(f) === '404.html')
  .map((f) => {
    const rel = path.relative(DIST, f).replace(/\\/g, '/');
    let route = '/' + rel.replace(/index\.html$/, '').replace(/\/$/, '');
    if (route === '/404.html') route = '/404';
    return { file: f, route, html: fs.readFileSync(f, 'utf8') };
  });

const ROUTES = ['/', '/ko', '/studio', '/ko/studio', '/pro', '/ko/pro', '/privacy', '/ko/privacy'];
const existsInDist = (urlPath) => {
  const clean = urlPath.split('#')[0].split('?')[0];
  if (!clean || clean === '/') return fs.existsSync(path.join(DIST, 'index.html'));
  const rel = clean.replace(/^\//, '');
  const candidates = [path.join(DIST, rel), path.join(DIST, rel + '.html'), path.join(DIST, rel, 'index.html')];
  return candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile());
};

test('all required routes were built', () => {
  for (const r of ROUTES) assert.ok(pages.some((p) => p.route === r), `missing route ${r}`);
});

test('every page declares <html lang> en or ko', () => {
  for (const p of pages) assert.match(p.html, /<html lang="(en|ko)">/, p.route);
});

test('every page has a title between 20 and 75 characters', () => {
  for (const p of pages) {
    const m = p.html.match(/<title>([^<]*)<\/title>/);
    assert.ok(m, `title missing: ${p.route}`);
    const text = m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    assert.ok(text.length >= 20 && text.length <= 75, `${p.route}: title length ${text.length} ("${text}")`);
  }
});

test('every page has a meta description between 60 and 170 characters', () => {
  for (const p of pages) {
    const m = p.html.match(/<meta name="description" content="([^"]*)">/);
    assert.ok(m, `description missing: ${p.route}`);
    assert.ok(m[1].length >= 60 && m[1].length <= 170, `${p.route}: description length ${m[1].length}`);
  }
});

test('every indexable page has canonical URL, hreflang alternates and Open Graph/Twitter meta', () => {
  for (const p of pages) {
    if (p.route === '/404') continue;
    assert.ok(p.html.includes(`<link rel="canonical" href="${DOMAIN}${p.route}">`), `canonical ${p.route}`);
    assert.ok(p.html.includes('hreflang="en"'), `hreflang en ${p.route}`);
    assert.ok(p.html.includes('hreflang="ko"'), `hreflang ko ${p.route}`);
    assert.ok(p.html.includes('hreflang="x-default"'), `hreflang x-default ${p.route}`);
    for (const prop of ['og:type', 'og:title', 'og:description', 'og:url', 'og:image', 'og:locale']) {
      assert.ok(p.html.includes(`property="${prop}"`), `${p.route}: missing ${prop}`);
    }
    assert.ok(p.html.includes('name="twitter:card"'), p.route);
  }
});

test('Korean pages use the Korean OG image and English pages the English one', () => {
  for (const p of pages) {
    if (p.route === '/404') continue;
    const isKo = p.html.includes('<html lang="ko">');
    const m = p.html.match(/property="og:image" content="([^"]+)"/);
    assert.ok(m, p.route);
    const want = isKo ? '/og.png' : '/og-en.png';
    assert.ok(m[1].endsWith(want), `${p.route}: og:image ${m[1]} should end with ${want}`);
    assert.ok(fs.existsSync(path.join(DIST, want)), `missing ${want}`);
  }
});

test('landing pages carry SoftwareApplication + FAQPage JSON-LD', () => {
  for (const p of pages.filter((x) => x.route === '/' || x.route === '/ko')) {
    const blocks = [...p.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.ok(blocks.some((b) => b['@type'] === 'SoftwareApplication'), p.route);
    assert.ok(blocks.some((b) => b['@type'] === 'FAQPage'), p.route);
    const app = blocks.find((b) => b['@type'] === 'SoftwareApplication');
    assert.equal(app.name, 'Motion X-Ray');
    assert.ok(app.offers.some((o) => o.price === '0'));
    assert.ok(app.offers.some((o) => o.price === '9'));
  }
});

test('pro pages carry a Product offer at $9 with a pre-order status and no Gumroad purchase link', () => {
  for (const p of pages.filter((x) => x.route === '/pro' || x.route === '/ko/pro')) {
    const blocks = [...p.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const prod = blocks.find((b) => b['@type'] === 'Product');
    assert.ok(prod, p.route);
    assert.equal(prod.offers.price, '9');
    assert.equal(prod.offers.availability, 'https://schema.org/PreOrder');
    assert.ok(!p.html.includes('gumroad.com'), 'no Gumroad purchase link before the product is live');
  }
});

test('every indexable page has exactly one <h1>', () => {
  for (const p of pages) {
    if (p.route === '/404') continue;
    const count = (p.html.match(/<h1[\s>]/g) || []).length;
    assert.equal(count, 1, `${p.route}: ${count} h1`);
  }
});

test('404 page is noindex, not in sitemap, and sitemap lists every route', () => {
  const nf = pages.find((p) => p.route === '/404');
  assert.ok(nf.html.includes('name="robots" content="noindex"'));
  const sitemap = fs.readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('/404'));
  for (const r of ROUTES) assert.ok(sitemap.includes(`<loc>${DOMAIN}${r}</loc>`), `sitemap missing ${r}`);
  const robots = fs.readFileSync(path.join(DIST, 'robots.txt'), 'utf8');
  assert.ok(robots.includes(`Sitemap: ${DOMAIN}/sitemap.xml`));
});

test('vercel.json has cleanUrls, asset caching, no-store API and security headers', () => {
  const v = JSON.parse(fs.readFileSync(path.join(DIST, 'vercel.json'), 'utf8'));
  assert.equal(v.cleanUrls, true);
  const all = JSON.stringify(v);
  assert.ok(all.includes('/assets/(.*)') && all.includes('immutable'));
  assert.ok(all.includes('/api/(.*)') && all.includes('no-store'));
  assert.ok(all.includes('Referrer-Policy') && all.includes('X-Frame-Options') && all.includes('Permissions-Policy'));
});

test('every internal link and asset referenced by HTML exists in dist', () => {
  for (const p of pages) {
    const refs = [...p.html.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]);
    for (const ref of refs) {
      if (ref.startsWith('//')) continue;
      assert.ok(existsInDist(ref), `${p.route}: broken internal reference ${ref}`);
    }
  }
});

test('pages do not load third-party scripts or stylesheets', () => {
  for (const p of pages) {
    assert.ok(!/<script[^>]+src="https?:/i.test(p.html), `${p.route}: external script`);
    assert.ok(!/<link[^>]+rel="stylesheet"[^>]+href="https?:/i.test(p.html) && !/<link[^>]+href="https?:[^>]+rel="stylesheet"/i.test(p.html), `${p.route}: external stylesheet`);
    assert.ok(!/google-analytics|googletagmanager|plausible|posthog|hotjar/i.test(p.html), `${p.route}: analytics snippet`);
  }
});

test('static scan passes on the sample fixture while the report shows runtime motion (the core claim)', () => {
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/web/sample-report.json'), 'utf8'));
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/web/sample-baseline.json'), 'utf8'));
  assert.equal(sample.summary.staticVerdict, 'pass');
  assert.equal(sample.summary.staticUngatedAnimations, 0);
  assert.ok(sample.summary.traces >= 8, 'sample must show runtime traces the static scan missed');
  assert.ok(sample.summary.byCriterion['reduced-motion'].fail === sample.summary.traces);
  const kinds = new Set(sample.traces.map((t) => t.kind));
  for (const k of ['js-transform', 'waapi-animation', 'parallax', 'autoplay-video', 'animated-gif', 'smooth-scroll']) assert.ok(kinds.has(k), `sample missing kind ${k}`);
  assert.equal(baseline.summary.score, 100);
  assert.equal(baseline.summary.traces, 0);
  assert.ok(sample.traces.every((t) => t.criteria && t.change && typeof t.index === 'number'));
});

test('pages never suggest the unpublished npm package as an install path', () => {
  for (const p of pages) {
    assert.ok(!p.html.includes('npx --yes motionxray'), `${p.route}: npx --yes motionxray`);
    assert.ok(!p.html.includes('npm install -g motionxray'), `${p.route}: npm install -g motionxray`);
    assert.ok(!p.html.includes('npmjs.com/package/motionxray'), `${p.route}: npmjs link`);
  }
  for (const p of pages.filter((x) => x.route === '/' || x.route === '/ko')) {
    assert.ok(p.html.includes('npx --yes github:lovesm0631-glitch/motionxray'), `${p.route}: real GitHub command`);
    assert.ok(p.html.includes('prefers-reduced-motion'), `${p.route}: reduced-motion hook`);
    assert.ok(p.html.includes('focusxray.vercel.app'), `${p.route}: Focus X-Ray cross link`);
    assert.ok(p.html.includes('bilalmlkdev/motion-audit'), `${p.route}: honest runtime-tool comparison`);
  }
});

test('README (EN/KO), action.yml and package.json are consistent and honest', () => {
  const en = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const ko = fs.readFileSync(path.join(ROOT, 'README.ko.md'), 'utf8');
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'motionxray');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.bin.motionxray, './lib/cli/index.js');
  assert.ok(pkg.files.includes('lib') && pkg.files.includes('README.ko.md'));
  assert.equal(pkg.scripts.prepare, 'node scripts/build-lib.mjs');
  for (const [name, doc] of [['EN', en], ['KO', ko]]) {
    assert.ok(doc.includes('npx --yes github:lovesm0631-glitch/motionxray'), `${name}: real CLI command`);
    assert.ok(/not published on npm|아직 npm에 게시하지|아직 npm에 발행하지/i.test(doc), `${name}: npm status note`);
    assert.ok(doc.includes('focusxray.vercel.app'), `${name}: Focus X-Ray cross link`);
    assert.ok(doc.includes('motionxray.vercel.app'), `${name}: live URL`);
    assert.ok(doc.includes('github.com/lovesm0631-glitch/motionxray'), `${name}: GitHub URL`);
    assert.ok(/MotionSpec/.test(doc) && /bilalmlkdev\/motion-audit/.test(doc), `${name}: honest comparison of static + runtime tools`);
    assert.ok(/2\.2\.2/.test(doc) && /2\.3\.3/.test(doc), `${name}: WCAG criteria`);
    assert.ok(/prefers-reduced-motion/.test(doc), `${name}: reduced-motion`);
    assert.ok(/filmstrip/i.test(doc), `${name}: filmstrip`);
    assert.ok(/baseline/i.test(doc), `${name}: baseline`);
    assert.ok(/action\.yml|GitHub Action/i.test(doc), `${name}: GitHub Action`);
    assert.ok(!/npx --yes motionxray\b/.test(doc), `${name}: no unpublished npx --yes motionxray`);
  }
  for (const needle of ["using: 'composite'", 'motionxray', 'url:', 'baseline', 'fail-on', 'upload-artifact', 'GITHUB_STEP_SUMMARY', 'gh pr comment', 'phases']) {
    assert.ok(action.includes(needle), `action.yml missing ${needle}`);
  }
  assert.ok(action.includes('github:lovesm0631-glitch/motionxray'));
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'github-action-example.yml')));
});
