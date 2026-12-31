// Motion X-Ray — pure-core unit tests (analysis, scoring, baseline diff, gate, Markdown, HTML).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMotion,
  analyzeTrace,
  attachBaseline,
  buildComparisonHtml,
  buildHtmlReport,
  buildMarkdownReport,
  compareToBaseline,
  evaluateGate,
  fingerprintFor,
  isValidReport,
  parseFailOn,
  parseReportJson,
  terminalSummary,
  totalDurationMs,
} from '../lib/core/index.js';

function trace(over = {}) {
  return {
    index: 1,
    phase: 'load',
    trigger: 'auto',
    kind: 'js-transform',
    source: 'js',
    selector: '#badge',
    tag: 'div',
    role: null,
    name: '★',
    html: '<div id="badge">★</div>',
    rect: { x: 10, y: 10, width: 64, height: 64 },
    viewport: { width: 1280, height: 800 },
    scroll: { x: 0, y: 0 },
    animation: null,
    computed: { transform: 'rotate(12deg)' },
    change: {
      transformBefore: 'none',
      transformAfter: 'rotate(12deg)',
      opacityBefore: '1',
      opacityAfter: '1',
      transformDelta: 0.365,
      movedPx: 6.6,
      sizeDelta: 0,
      opacityDelta: 0,
      observedMs: 480,
      movingFrames: 2,
      continuous: true,
    },
    areaShare: 0.01,
    durationEstMs: null,
    notes: [],
    ...over,
  };
}

function observation(traces, stats = {}) {
  return {
    version: 1,
    meta: {
      url: 'http://localhost:3000',
      title: 'Demo',
      generatedAt: '2026-12-31T00:00:00.000Z',
      viewport: { id: '1280x800', width: 1280, height: 800 },
      devicePixelRatio: 1,
      reducedMotionEmulated: true,
      matchMediaReduced: true,
      phases: ['load', 'scroll', 'hover', 'click', 'media'],
      userAgent: 'test',
    },
    traces,
    staticScan: { keyframes: 0, ungatedAnimations: 0, reduceBlocks: 0, verdict: 'pass', sheetsRead: 1, sheetsSkipped: 0 },
    stats: {
      elementsScanned: 40,
      animationsSeen: 2,
      rafCallbacks: 50,
      rafPerSec: 50,
      scrollSteps: 2,
      hoverCandidates: 3,
      clickCandidates: 1,
      videos: 0,
      gifs: 0,
      marquees: 0,
      svgAnimations: 0,
      durationMs: 1000,
      jsQueriesReducedMotion: false,
      pauseControl: false,
      ...stats,
    },
    warnings: [],
  };
}

test('auto infinite JS transform loop fails reduced-motion and 2.2.2, and 2.3.3 is n/a', () => {
  const r = analyzeTrace(trace());
  assert.equal(r.criteria['reduced-motion'].status, 'fail');
  assert.equal(r.criteria['reduced-motion'].code, 'motion-under-reduce');
  assert.equal(r.criteria['2.3.3'].status, 'na');
  assert.equal(r.criteria['2.2.2'].status, 'fail');
  assert.equal(r.criteria['2.2.2'].code, 'unpausable-loop');
  assert.equal(r.status, 'fail');
  assert.equal(r.issues.length, 2);
});

test('hover-triggered WAAPI motion fails 2.3.3 (hover-motion) and is n/a for 2.2.2', () => {
  const r = analyzeTrace(
    trace({
      phase: 'hover',
      trigger: 'hover',
      kind: 'waapi-animation',
      source: 'waapi',
      selector: '#card-1',
      animation: { name: 'waapi', source: 'waapi', durationMs: 360, iterations: 1, infinite: false, delayMs: 0, easing: 'ease-out', playState: 'running' },
      durationEstMs: 360,
      change: { ...trace().change, continuous: false, movingFrames: 1, observedMs: 170 },
    })
  );
  assert.equal(r.criteria['2.3.3'].status, 'fail');
  assert.equal(r.criteria['2.3.3'].code, 'hover-motion');
  assert.equal(r.criteria['2.2.2'].status, 'na');
  assert.ok(totalDurationMs(trace({ animation: { name: 'waapi', source: 'waapi', durationMs: 360, iterations: 2, infinite: false, delayMs: 100 } })) === 820);
});

test('parallax on scroll fails 2.3.3 (parallax-motion); scroll reveal fails scroll-motion', () => {
  const p = analyzeTrace(trace({ phase: 'scroll', trigger: 'scroll', kind: 'parallax', source: 'scroll', selector: '#hero-art' }));
  assert.equal(p.criteria['2.3.3'].code, 'parallax-motion');
  assert.equal(p.criteria['2.2.2'].status, 'na');
  const reveal = analyzeTrace(
    trace({
      phase: 'scroll',
      trigger: 'scroll',
      kind: 'waapi-animation',
      source: 'waapi',
      animation: { name: 'waapi', source: 'waapi', durationMs: 750, iterations: 1, infinite: false, delayMs: 0, easing: null, playState: 'running' },
      durationEstMs: 750,
    })
  );
  assert.equal(reveal.criteria['2.3.3'].code, 'scroll-motion');
  assert.equal(reveal.criteria['2.2.2'].status, 'pass');
  assert.equal(reveal.criteria['2.2.2'].code, 'short-auto');
});

test('auto motion finishing under 5 s passes 2.2.2; over 5 s or infinite fails; pause control downgrades to warn', () => {
  const shortAnim = trace({
    animation: { name: 'fade', source: 'css', durationMs: 800, iterations: 1, infinite: false, delayMs: 0, easing: 'ease', playState: 'running' },
    kind: 'css-animation',
    source: 'css',
    durationEstMs: 800,
    change: { ...trace().change, continuous: false, movingFrames: 1 },
  });
  assert.equal(analyzeTrace(shortAnim).criteria['2.2.2'].status, 'pass');
  const longAnim = trace({
    animation: { name: 'spin', source: 'css', durationMs: 2000, iterations: 4, infinite: false, delayMs: 0, easing: 'linear', playState: 'running' },
    kind: 'css-animation',
    source: 'css',
    durationEstMs: 8000,
  });
  assert.equal(analyzeTrace(longAnim).criteria['2.2.2'].status, 'fail');
  const infiniteCss = trace({
    animation: { name: 'spin', source: 'css', durationMs: 2000, iterations: null, infinite: true, delayMs: 0, easing: 'linear', playState: 'running' },
    kind: 'css-animation',
    source: 'css',
  });
  assert.equal(totalDurationMs(infiniteCss), null);
  assert.equal(analyzeTrace(infiniteCss).criteria['2.2.2'].status, 'fail');
  const withPause = analyzeTrace(infiniteCss, { pauseControl: true });
  assert.equal(withPause.criteria['2.2.2'].status, 'warn');
  assert.equal(withPause.criteria['2.2.2'].code, 'long-motion-with-control');
});

test('media traces: autoplay video (loop → fail 2.2.2), animated GIF fails, short non-loop video passes 2.2.2', () => {
  const vid = trace({ phase: 'media', trigger: 'auto', kind: 'autoplay-video', source: 'media', selector: '#reel', tag: 'video', animation: { name: 'video', source: 'media', durationMs: 6000, iterations: null, infinite: true, delayMs: 0, easing: null, playState: 'running' }, durationEstMs: null, change: { ...trace().change, movedPx: 0, transformDelta: 0 } });
  assert.equal(analyzeTrace(vid).criteria['2.2.2'].code, 'autoplay-video');
  const shortVid = trace({ ...vid, animation: { ...vid.animation, infinite: false }, durationEstMs: 3000 });
  assert.equal(analyzeTrace(shortVid).criteria['2.2.2'].status, 'pass');
  const gif = trace({ phase: 'media', trigger: 'auto', kind: 'animated-gif', source: 'media', selector: '#pulse', tag: 'img', animation: null, durationEstMs: null });
  assert.equal(analyzeTrace(gif).criteria['2.2.2'].code, 'animated-gif');
  const marquee = trace({ phase: 'media', trigger: 'auto', kind: 'marquee', source: 'dom', selector: 'marquee', tag: 'marquee', animation: null });
  assert.equal(analyzeTrace(marquee).criteria['2.2.2'].code, 'marquee');
});

test('smooth scroll fails 2.3.3 with smooth-scroll-motion and is n/a for 2.2.2', () => {
  const r = analyzeTrace(trace({ phase: 'scroll', trigger: 'scroll', kind: 'smooth-scroll', source: 'css', selector: 'html', tag: 'html', change: { ...trace().change, movedPx: 0, transformDelta: 0, continuous: false } }));
  assert.equal(r.criteria['2.3.3'].code, 'smooth-scroll-motion');
  assert.equal(r.criteria['2.2.2'].status, 'na');
});

test('empty observation scores 100 pass; one hover trace scores in the 90s; the full fixture-like set drops to the teens', () => {
  const clean = analyzeMotion(observation([]));
  assert.equal(clean.summary.score, 100);
  assert.equal(clean.summary.verdict, 'pass');
  assert.equal(clean.summary.traces, 0);

  const one = analyzeMotion(observation([trace({ phase: 'hover', trigger: 'hover', kind: 'waapi-animation', source: 'waapi', animation: { name: 'waapi', source: 'waapi', durationMs: 300, iterations: 1, infinite: false, delayMs: 0, easing: null, playState: 'running' }, durationEstMs: 300, change: { ...trace().change, continuous: false, movingFrames: 1 } })]));
  assert.ok(one.summary.score >= 90 && one.summary.score < 100, `one hover trace score ${one.summary.score}`);
  assert.equal(one.summary.verdict, 'fail');

  const many = analyzeMotion(
    observation([
      trace({ index: 1 }),
      trace({ index: 2, phase: 'scroll', trigger: 'scroll', kind: 'parallax', source: 'scroll', selector: '#hero' }),
      trace({ index: 3, phase: 'scroll', trigger: 'scroll', kind: 'smooth-scroll', source: 'css', selector: 'html', tag: 'html' }),
      trace({ index: 4, phase: 'media', trigger: 'auto', kind: 'autoplay-video', source: 'media', selector: '#reel', tag: 'video', animation: { name: 'video', source: 'media', durationMs: 6000, iterations: null, infinite: true, delayMs: 0, easing: null, playState: 'running' } }),
      trace({ index: 5, phase: 'media', trigger: 'auto', kind: 'animated-gif', source: 'media', selector: '#pulse', tag: 'img' }),
    ])
  );
  assert.ok(many.summary.score <= 65, `many-trace score ${many.summary.score}`);
  assert.equal(many.summary.traces, 5);
  assert.equal(many.summary.byCriterion['reduced-motion'].fail, 5);
  assert.equal(many.summary.failures, many.issues.length);
  assert.equal(many.summary.staticVerdict, 'pass');
  assert.equal(many.summary.verdict, 'fail');
});

test('fingerprints, baseline diff (new/fixed/unchanged) and attachBaseline', () => {
  assert.equal(fingerprintFor('2.3.3', '#card-1', 'hover-motion'), '2.3.3|#card-1|hover-motion');
  const a = analyzeMotion(observation([trace({ index: 1 }), trace({ index: 2, selector: '#hero', phase: 'scroll', trigger: 'scroll', kind: 'parallax', source: 'scroll' })]));
  const b = analyzeMotion(observation([trace({ index: 1 }), trace({ index: 2, selector: '#new', phase: 'hover', trigger: 'hover', kind: 'css-transition', source: 'css', animation: { name: 'transform', source: 'css', durationMs: 200, iterations: 1, infinite: false, delayMs: 0, easing: null, playState: 'running' }, durationEstMs: 200 })]));
  const diff = compareToBaseline(b, a);
  assert.ok(diff.fixed.some((i) => i.selector === '#hero'));
  assert.ok(diff.unchanged.some((i) => i.selector === '#badge'));
  assert.ok(diff.new.some((i) => i.selector === '#new'));
  assert.equal(diff.currentScore, b.summary.score);
  assert.equal(diff.baselineScore, a.summary.score);
  const withBase = attachBaseline(b, a);
  assert.ok(withBase.baseline && withBase.baseline.new.length === diff.new.length);
  assert.ok(isValidReport(withBase));
  assert.equal(parseReportJson(JSON.stringify(withBase)).tool, 'motionxray');
  assert.throws(() => parseReportJson('{"tool":"focusxray"}'), /Not a Motion X-Ray report/);
  assert.throws(() => parseReportJson('not json'), /Not valid JSON/);
});

test('gate modes: none / any / critical / new (+ parseFailOn)', () => {
  assert.equal(parseFailOn('any'), 'any');
  assert.equal(parseFailOn('off'), 'none');
  assert.throws(() => parseFailOn('banana'), /Bad --fail-on/);
  const r = analyzeMotion(observation([trace()]));
  assert.equal(evaluateGate(r, 'none').passed, true);
  assert.equal(evaluateGate(r, 'any').passed, false);
  assert.equal(evaluateGate(r, 'critical').passed, false);
  const shortOnly = analyzeMotion(
    observation([
      trace({
        phase: 'scroll',
        trigger: 'scroll',
        kind: 'waapi-animation',
        source: 'waapi',
        animation: { name: 'waapi', source: 'waapi', durationMs: 750, iterations: 1, infinite: false, delayMs: 0, easing: null, playState: 'running' },
        durationEstMs: 750,
        change: { ...trace().change, continuous: false, movingFrames: 1 },
      }),
    ])
  );
  assert.equal(evaluateGate(shortOnly, 'critical').passed, false, '2.3.3 fail is critical');
  const warnOnly = analyzeMotion(observation([trace()], { pauseControl: true }));
  // reduced-motion still fails → any fails; but a warning-only page would pass any.
  assert.equal(evaluateGate(warnOnly, 'any').passed, false);
  const clean = analyzeMotion(observation([]));
  assert.equal(evaluateGate(clean, 'any').passed, true);
  const withNew = { ...clean, issues: r.issues, baseline: compareToBaseline(r, clean) };
  assert.equal(evaluateGate(withNew, 'new').passed, false);
  assert.equal(evaluateGate(clean, 'new').passed, true);
});

test('Markdown report (EN/KO) and terminal summary carry the verdict, criteria and static-vs-runtime line', () => {
  const r = analyzeMotion(observation([trace(), trace({ index: 2, phase: 'hover', trigger: 'hover', kind: 'css-transition', source: 'css', selector: '#btn', animation: { name: 'transform', source: 'css', durationMs: 200, iterations: 1, infinite: false, delayMs: 0, easing: null, playState: 'running' }, durationEstMs: 200 })]), { target: 'http://localhost:3000' });
  const md = buildMarkdownReport(r, { lang: 'en' });
  assert.ok(md.includes('Motion X-Ray audit'));
  assert.ok(md.includes('Static CSS view'));
  assert.ok(md.includes('PASS (0 ungated animations)'));
  assert.ok(md.includes('2.2.2'));
  assert.ok(md.includes('#badge'));
  const mdKo = buildMarkdownReport(r, { lang: 'ko' });
  assert.ok(mdKo.includes('Motion X-Ray 감사 결과'));
  assert.ok(mdKo.includes('정적 CSS 검사 뷰'));
  const term = terminalSummary(r, 'en').join('\n');
  assert.ok(term.includes('motion traces 2'));
  assert.ok(term.includes('Static CSS view: PASS'));
});

test('HTML report is self-contained, escapes user strings and embeds evidence + baseline diff', () => {
  const r = analyzeMotion(observation([trace({ name: '<img src=x onerror=alert(1)>' })]), { target: 'http://localhost:3000/?a=<b>' });
  const html = buildHtmlReport({ ...r, traces: r.traces.map((t) => ({ ...t, images: { composite: 'data:image/png;base64,AAAA' } })) }, { lang: 'en', filmstripDataUrl: 'data:image/png;base64,BBBB' });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('data:image/png;base64,AAAA'));
  assert.ok(html.includes('data:image/png;base64,BBBB'));
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'), 'element name must be escaped');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!/<script/i.test(html.replace(/<script type="application\/ld\+json">/g, '')), 'report has no scripts');
  assert.ok(html.includes('prefers-reduced-motion: reduce'));
  assert.ok(html.includes('Motion X-Ray'));
  const ko = buildHtmlReport(r, { lang: 'ko' });
  assert.ok(ko.includes('모션 줄이기 런타임 감사 리포트'));
  const cmp = buildComparisonHtml(r, analyzeMotion(observation([])), { lang: 'en' });
  assert.ok(cmp.includes('Baseline comparison'));
  assert.ok(cmp.includes('Fixed since baseline'));
});
