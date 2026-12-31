// Motion X-Ray — static build:
//   lib/ (npm core + CLI) → dist/ assets, pages, sitemap, robots, vercel.json, API function.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  esc,
  themeBoot,
  themeScript,
  themeToggle,
  writeRoutes,
  writeSitemap,
  writeRobots,
  writeVercel,
  hashFiles,
  buildCss,
  copyIfExists,
  TOKENS_CSS,
  BASE_CSS,
} from '../_shared/redesign-v2/kit.mjs';
import { buildLib } from './scripts/build-lib.mjs';
import { SITE, UI, CLI_COMMAND, PRICE_LINE } from './src/content.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const DOMAIN = SITE.domain;
const THEME_KEY = 'mx_theme';

const MOTION_ICON = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 12 12 3.5"/><path d="M15.5 12a3.5 3.5 0 1 1-3.5-3.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>`;

/* ------------------------------ sample loading ----------------------------- */

function loadSamples() {
  const sample = JSON.parse(fs.readFileSync(path.join(SRC, 'web/sample-report.json'), 'utf8'));
  const baseline = JSON.parse(fs.readFileSync(path.join(SRC, 'web/sample-baseline.json'), 'utf8'));
  if (sample.tool !== 'motionxray' || baseline.tool !== 'motionxray') throw new Error('sample files are not motionxray reports — run npm run sample');
  if (baseline.summary.score !== 100 || baseline.summary.traces !== 0) {
    throw new Error(`sample baseline expectation drift: score ${baseline.summary.score}, traces ${baseline.summary.traces} (want 100 / 0) — run npm run sample`);
  }
  if (sample.summary.traces < 5 || sample.summary.score > 60) {
    throw new Error(`sample expectation drift: traces ${sample.summary.traces}, score ${sample.summary.score} — run npm run sample`);
  }
  if (sample.summary.staticVerdict !== 'pass') {
    throw new Error('sample static CSS view should be PASS (the whole point of the fixture) — run npm run sample');
  }
  return { sample, baseline };
}

/* --------------------------------- chrome ---------------------------------- */

function siteHeader({ lang, active }) {
  const ko = lang === 'ko';
  const ui = UI[lang];
  const links = [
    { key: 'home', href: ko ? '/ko' : '/', label: ui.nav.home },
    { key: 'studio', href: ko ? '/ko/studio' : '/studio', label: ui.nav.studio },
    { key: 'pro', href: ko ? '/ko/pro' : '/pro', label: ui.nav.pro },
    { key: 'privacy', href: ko ? '/ko/privacy' : '/privacy', label: ui.nav.privacy },
    { key: 'github', href: SITE.githubUrl, label: 'GitHub', external: true },
  ];
  const item = (l) =>
    `<a href="${l.href}" class="nav-link${active === l.key ? ' is-active' : ''}"${active === l.key ? ' aria-current="page"' : ''}${l.external ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}</a>`;
  const sub = (key) => (key === 'studio' ? '/studio' : key === 'pro' ? '/pro' : key === 'privacy' ? '/privacy' : '');
  const otherHref = ko ? sub(active) || '/' : '/ko' + sub(active);
  return `<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="${ko ? '/ko' : '/'}"><span class="brand-mark" aria-hidden="true">${MOTION_ICON}</span><span class="brand-text">${esc(SITE.brand)}</span></a>
    <nav class="main-nav" id="siteNav" aria-label="${ko ? '주 메뉴' : 'Main'}">
      ${links.map(item).join('\n      ')}
    </nav>
    <div class="header-actions">
      <button type="button" class="nav-toggle" data-nav-toggle aria-expanded="false" aria-controls="siteNav" aria-label="${ko ? '메뉴' : 'Menu'}">☰</button>
      ${themeToggle(lang)}
      <a class="pro-badge" id="proBadge" data-on="0" href="${ko ? '/ko/pro' : '/pro'}">Pro</a>
      <a class="lang-switch" href="${otherHref}" hreflang="${ko ? 'en' : 'ko'}">${esc(ui.otherLabel)}</a>
    </div>
  </div>
</header>`;
}

function siteFooter(lang) {
  const ui = UI[lang];
  const ko = lang === 'ko';
  return `<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      <p class="footer-brand">${esc(SITE.brand)}</p>
      <p class="footer-note">${esc(ui.footer.note)}</p>
      <p class="footer-note">${esc(ui.footer.madeIn)}</p>
    </div>
    <div class="footer-links">
      <a href="${ko ? '/ko' : '/'}">${esc(ui.nav.home)}</a>
      <a href="${ko ? '/ko/studio' : '/studio'}">${esc(ui.nav.studio)}</a>
      <a href="${ko ? '/ko/pro' : '/pro'}">${esc(ui.nav.pro)}</a>
      <a href="${ko ? '/ko/privacy' : '/privacy'}">${esc(ui.nav.privacy)}</a>
      <a href="${SITE.githubUrl}" target="_blank" rel="noopener">GitHub</a>
      <a href="${SITE.crossUrl}" target="_blank" rel="noopener">${esc(SITE.crossLabel)} ↗</a>
      <a href="${SITE.cross2Url}" target="_blank" rel="noopener">${esc(SITE.cross2Label)} ↗</a>
      <a href="${SITE.supportUrl}" target="_blank" rel="noopener">${esc(ko ? '문의 · GitHub Issues' : 'Support · GitHub Issues')}</a>
    </div>
  </div>
</footer>`;
}

function pageHtml({ lang, title, desc, urlPath, enPath, koPath, ogImage, cssHref, body, extraLd = [], noIndex = false, active = 'home', scripts = [] }) {
  const ko = lang === 'ko';
  const canonical = DOMAIN + urlPath;
  const alternates = `<link rel="alternate" hreflang="en" href="${DOMAIN}${enPath}">
  <link rel="alternate" hreflang="ko" href="${DOMAIN}${koPath}">
  <link rel="alternate" hreflang="x-default" href="${DOMAIN}${enPath}">`;
  const ld = extraLd.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n  ');
  const navScript = `<script>(function(){document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('[data-nav-toggle]'):null;if(!t)return;var n=document.getElementById('siteNav');if(!n)return;var open=n.classList.toggle('is-open');t.setAttribute('aria-expanded',String(open));t.setAttribute('aria-label',open?(document.documentElement.lang==='ko'?'메뉴 닫기':'Close menu'):(document.documentElement.lang==='ko'?'메뉴':'Open menu'));});document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;var n=document.getElementById('siteNav');if(n&&n.classList.contains('is-open')){n.classList.remove('is-open');var b=document.querySelector('[data-nav-toggle]');if(b){b.setAttribute('aria-expanded','false');b.setAttribute('aria-label',document.documentElement.lang==='ko'?'메뉴':'Open menu');b.focus();}}});})();</script>`;
  return `<!doctype html>
<html lang="${lang}">
<head>
  ${themeBoot(THEME_KEY)}
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${canonical}">
  ${alternates}
  ${noIndex ? '<meta name="robots" content="noindex">' : ''}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(SITE.brand)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${DOMAIN}${ogImage || '/og.png'}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="${ko ? 'ko_KR' : 'en_US'}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#F5F6F8" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="${cssHref}">
  ${navScript}
  ${ld}
</head>
<body data-lang="${lang}">
<a class="skip-link" href="#main">${ko ? '본문으로 건너뛰기' : 'Skip to content'}</a>
${siteHeader({ lang, active })}
<main id="main">
${body}
</main>
${siteFooter(lang)}
${scripts.map((s) => `<script type="module" src="${s}"></script>`).join('\n')}
${themeScript(THEME_KEY)}
</body>
</html>`;
}

/* --------------------------------- landing --------------------------------- */

function landingBody(lang, sample, baseline) {
  const ko = lang === 'ko';
  const ui = UI[lang];
  const L = ui.landing;
  const s = sample.summary;
  const after = baseline.summary;
  const evidenceTraces = sample.traces.filter((x) => x.status !== 'pass');
  const pick = [];
  const want = ['load', 'scroll', 'hover', 'click', 'media'];
  for (const ph of want) {
    if (pick.length >= 4) break;
    const t = evidenceTraces.find((x) => x.phase === ph && x.images?.composite && !pick.includes(x));
    if (t) pick.push(t);
  }
  for (const t of evidenceTraces) {
    if (pick.length >= 4) break;
    if (t.images?.composite && !pick.includes(t)) pick.push(t);
  }
  const statusLabel = (st) => (st === 'fail' ? L.evidenceBadgeFail : st === 'warn' ? L.evidenceBadgeWarn : L.evidenceBadgePass);
  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: SITE.brand,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any',
      url: DOMAIN + (ko ? '/ko' : '/'),
      description: L.metaDesc,
      offers: [
        { '@type': 'Offer', price: '0', priceCurrency: 'USD', name: 'Free — MIT CLI + Report Studio' },
        { '@type': 'Offer', price: '9', priceCurrency: 'USD', name: 'Pro — one-time (checkout opening soon)', availability: 'https://schema.org/PreOrder' },
      ],
      inLanguage: lang,
      keywords: ko
        ? 'reduced-motion 검사, prefers-reduced-motion, WCAG 2.2.2, WCAG 2.3.3, 패럴랙스 검사, 자동재생 검사, playwright, CLI, GitHub Action'
        : 'prefers-reduced-motion checker, reduced motion test, WCAG 2.2.2, WCAG 2.3.3, parallax checker, autoplay video a11y, playwright, cli, github action',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: L.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ];

  const body = `
  <section class="hero-x" id="hero">
    <div class="wrap">
      <div class="hero-grid">
        <div class="hero-copy">
          <p class="kicker-pill">${esc(L.kicker)}</p>
          <h1>${esc(L.h1)}</h1>
          <p class="hero-lead">${esc(L.lead)}</p>
          <div class="hero-cta">
            <a class="btn btn-primary btn-lg" href="${ko ? '/ko/studio' : '/studio'}">${esc(L.primary)}</a>
            <button class="btn btn-secondary btn-lg" id="copyCliBtn" type="button">${esc(L.secondary)}</button>
          </div>
          <p class="sr-only" id="copyStatus" role="status" aria-live="polite"></p>
          <div class="cmd-line"><span class="cmd-prompt" aria-hidden="true">$</span> <code id="cliCmd">${esc(CLI_COMMAND)}</code></div>
          <p class="trust-badge"><span class="ico" aria-hidden="true">●</span> ${esc(L.trust)}</p>
          <div class="position-note">
            <span class="pn-ico" aria-hidden="true">◎</span>
            <span><b>${esc(L.positionLabel)}</b>${esc(L.position)}</span>
          </div>
          <p class="hero-price"><b>${esc(PRICE_LINE[lang])}</b></p>
        </div>
        <div class="hero-side">
          <aside class="hero-proof" id="heroProof" data-sample-score="${s.score}" data-sample-traces="${s.traces}" data-sample-failures="${s.failures}" data-sample-loops="${s.byCriterion['2.2.2'].fail}" data-baseline-score="${after.score}" aria-label="${esc(L.proofHead)}">
            <div class="proof-head">
              <span class="proof-title">${esc(L.proofHead)}</span>
              <span class="badge badge-bad">${esc(L.proofBadge)}</span>
            </div>
            <div class="proof-big"><span class="pct">${s.score}</span><span class="kb">/ 100 · ${esc(L.proofScore)}</span></div>
            <ul class="proof-kpis">
              <li><b data-proof="traces">${s.traces}</b><span>${esc(L.proofTraces)}</span></li>
              <li class="is-fail"><b data-proof="failures">${s.failures}</b><span>${esc(L.proofFailures)}</span></li>
              <li class="is-warn"><b data-proof="loops">${s.byCriterion['2.2.2'].fail}</b><span>${esc(L.proofLoops)}</span></li>
              <li class="is-pass"><b data-proof="after">${after.score}</b><span>${esc(L.proofAfter)}</span></li>
            </ul>
            <ul class="proof-criteria">
              ${['reduced-motion', '2.3.3', '2.2.2']
                .map((id) => {
                  const c = s.byCriterion[id];
                  return `<li><b>${id}</b><span>${c.fail} ${esc(ko ? '위반' : 'fail')} · ${c.warn} ${esc(ko ? '주의' : 'warn')} · ${c.na} N/A</span></li>`;
                })
                .join('')}
            </ul>
            <div class="proof-foot"><span class="aha">${esc(L.aha)}</span></div>
          </aside>
        </div>
      </div>
    </div>
  </section>

  <section class="block" id="sample">
    <div class="wrap">
      <h2>${esc(L.evidenceHead)}</h2>
      <p class="sub">${esc(L.evidenceSub)}</p>
      <figure class="filmstrip-fig">
        <img id="sampleFilmstrip" src="/assets/sample/filmstrip.png" alt="${esc(L.evidenceHead)}" width="1200" height="610" loading="lazy">
        <figcaption>${esc(L.sampleNote)}</figcaption>
      </figure>
      <div class="evidence-grid">
        ${pick
          .map((st) => {
            const nm = String(st.name || st.selector).slice(0, 38);
            return `<article class="evidence-card ${st.status === 'fail' ? 'is-fail' : 'is-warn'}" data-evidence="${st.index}">
              <img src="/assets/sample/trace-${String(st.index).padStart(2, '0')}.png" alt="#${st.index} &lt;${esc(st.tag)}&gt; ${esc(nm)} — ${esc(st.trigger)} ${esc(st.kind)}" width="320" height="180" loading="lazy">
              <div class="ev-cap"><b>#${String(st.index).padStart(2, '0')}</b> <code>&lt;${esc(st.tag)}&gt;</code> <span>${esc(nm)}</span><span class="badge ${st.status === 'fail' ? 'badge-bad' : 'badge-warn'}">${esc(statusLabel(st.status))}</span></div>
              <p class="ev-crit">${esc(st.kind)} · ${esc(st.trigger)} · ${esc(ko ? '이동' : 'moved')} ${st.change.movedPx}px${st.change.transformDelta ? ` · transform ${st.change.transformDelta}` : ''}</p>
            </article>`;
          })
          .join('\n        ')}
      </div>
    </div>
  </section>

  <section class="block" id="what">
    <div class="wrap">
      <h2>${esc(L.whatHead)}</h2>
      <p class="sub">${esc(L.whatSub)}</p>
      <div class="cards cards-3">
        ${L.whatCards.map(([h, p]) => `<div class="card"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join('\n        ')}
      </div>
    </div>
  </section>

  <section class="block" id="how">
    <div class="wrap">
      <h2>${esc(L.howHead)}</h2>
      <p class="sub">${esc(L.howSub)}</p>
      <div class="cards cards-4">
        ${L.howCards.map(([h, p], i) => `<div class="card"><div class="num">${i + 1}</div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join('\n        ')}
      </div>
    </div>
  </section>

  <section class="block" id="cli">
    <div class="wrap">
      <h2>${esc(L.cliHead)}</h2>
      <p class="sub">${esc(L.cliSub)}</p>
      <div class="cli-grid">
        <div class="cli-panel">
          <div class="cmd-line is-block"><span class="cmd-prompt" aria-hidden="true">$</span> <code>${esc(CLI_COMMAND)}</code></div>
          <p class="cli-options"><code>${esc(L.cliOptions)}</code></p>
          <ul class="output-list">
            ${L.cliOutputs.map(([f, d]) => `<li><code>${esc(f)}</code><span>${esc(d)}</span></li>`).join('\n            ')}
          </ul>
        </div>
        <div class="cli-panel">
          <pre class="code-block" tabindex="0" aria-label="GitHub Actions example"><code>${esc(`name: motion-xray
on: [pull_request]

jobs:
  motion:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: lovesm0631-glitch/motionxray@main
        with:
          url: \${{ env.PREVIEW_URL }}
          baseline: motionxray-baseline.json
          fail-on: new
          language: ko
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: motionxray-report
          path: motionxray-out`)}</code></pre>
        </div>
      </div>
    </div>
  </section>

  <section class="block" id="compare">
    <div class="wrap">
      <h2>${esc(L.compareHead)}</h2>
      <div class="compare-wrap">
        <table class="compare-table">
          <thead><tr><th scope="col"></th>${L.compareCols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${L.compareRows.map((row) => `<tr>${row.map((c, i) => `<td${i === row.length - 1 ? ' class="is-us"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
      <p class="hint compare-note">${esc(L.compareNote)}</p>
    </div>
  </section>

  <section class="wrap block" id="studio-band">
    <div class="studio-band">
      <div>
        <h2>${esc(L.studioBandHead)}</h2>
        <p>${esc(L.studioBandSub)}</p>
      </div>
      <div class="band-actions">
        <a class="btn btn-primary btn-lg" href="${ko ? '/ko/studio' : '/studio'}">${esc(L.studioBandCta)}</a>
        <a class="btn btn-secondary btn-lg" href="${ko ? '/ko/pro' : '/pro'}">${esc(L.studioBandAlt)}</a>
      </div>
    </div>
  </section>

  <section class="wrap block" id="cross">
    <div class="cross-band">
      <div>
        <h2>${esc(L.crossHead)}</h2>
        <p>${esc(L.crossSub)}</p>
      </div>
      <div class="band-actions">
        <a class="btn btn-secondary btn-lg" href="${SITE.crossUrl}" target="_blank" rel="noopener">${esc(L.crossCta)}</a>
        <a class="btn btn-secondary btn-lg" href="${SITE.cross2Url}" target="_blank" rel="noopener">${esc(L.cross2Cta)}</a>
      </div>
    </div>
  </section>

  <section class="block" id="faq">
    <div class="wrap">
      <h2>${esc(L.faqHead)}</h2>
      <div class="faq">
        ${L.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n        ')}
      </div>
    </div>
  </section>`;
  return { body, ld };
}

/* --------------------------------- studio ---------------------------------- */

function studioBody(lang) {
  const ko = lang === 'ko';
  const ui = UI[lang];
  const S = ui.studio;
  const body = `
  <section class="studio-hero">
    <div class="wrap">
      <p class="kicker-pill">${esc(S.kicker)}</p>
      <h1>${esc(S.h1)}</h1>
      <p class="hero-lead">${esc(S.lead)}</p>
      <p class="trust-badge"><span class="ico" aria-hidden="true">●</span> ${esc(S.trust)}</p>
    </div>
  </section>

  <section class="studio-tool">
    <div class="wrap">
      <div class="data-bar">
        <div class="data-actions">
          <button id="loadSampleBtn" class="btn btn-primary" type="button">${esc(S.loadSample)}</button>
          <button id="loadReportBtn" class="btn btn-secondary" type="button">${esc(S.loadReport)}</button>
          <input type="file" id="reportFile" accept=".json,application/json" hidden>
          <button id="loadBaselineBtn" class="btn btn-secondary" type="button">${esc(S.loadBaseline)}</button>
          <input type="file" id="baselineFile" accept=".json,application/json" hidden>
          <button id="resetBtn" class="btn btn-subtle" type="button">${esc(S.resetBtn)}</button>
        </div>
        <p id="dataStatus" class="data-status" role="status" aria-live="polite"></p>
        <div class="meta-chips"><div id="currentMeta" class="meta-chip-row"></div><div id="baselineMeta" class="meta-chip-row"></div></div>
        <details class="paste-box">
          <summary>${esc(S.pasteSummary)}</summary>
          <textarea id="pasteJson" class="paste-area" spellcheck="false" placeholder="${esc(S.pastePh)}" aria-label="${esc(S.pastePh)}"></textarea>
          <div class="paste-actions">
            <button id="pasteReportBtn" class="btn btn-secondary btn-sm" type="button">${esc(S.pasteReportBtn)}</button>
            <button id="pasteBaselineBtn" class="btn btn-secondary btn-sm" type="button">${esc(S.pasteBaselineBtn)}</button>
          </div>
        </details>
      </div>

      <div class="studio-tabs" role="tablist" aria-label="${esc(S.tabs.report)}">
        <button type="button" class="studio-tab is-active" data-tab="report" role="tab" aria-selected="true" aria-controls="panelReport">${esc(S.tabs.report)}</button>
        <button type="button" class="studio-tab" data-tab="compare" role="tab" aria-selected="false" aria-controls="panelCompare">${esc(S.tabs.compare)}</button>
        <button type="button" class="studio-tab" data-tab="export" role="tab" aria-selected="false" aria-controls="panelExport">${esc(S.tabs.export)}</button>
      </div>

      <section id="panelReport" class="studio-panel" role="tabpanel">
        <div id="reportSummary" class="report-summary"></div>
        <div class="section-head"><h2>${esc(S.findingsHead)}</h2></div>
        <div id="issueList" class="findings"></div>
        <div class="section-head"><h2>${esc(S.tracesHead)}</h2><p class="sub">${esc(S.tracesSub)}</p></div>
        <div id="reportFilters" class="filter-bar" role="group" aria-label="${esc(S.tracesHead)}"></div>
        <div id="traceList" class="stop-list"></div>
      </section>

      <section id="panelCompare" class="studio-panel" role="tabpanel" hidden>
        <div class="section-head"><h2>${esc(S.compareHead)}</h2><p class="sub">${esc(S.compareSub)}</p></div>
        <div id="compareBody"></div>
      </section>

      <section id="panelExport" class="studio-panel" role="tabpanel" hidden>
        <div class="section-head"><h2>${esc(S.exportHead)}</h2><p class="sub">${esc(S.exportSub)}</p></div>
        <div class="export-grid">
          <form class="export-form" id="exportForm" novalidate>
            <div class="field-row">
              <label for="exAgency">${esc(S.exAgency)}</label>
              <input id="exAgency" type="text" value="${esc(ko ? '내 접근성 스튜디오' : 'Your Agency')}" placeholder="${esc(S.exAgencyPh)}" autocomplete="organization">
            </div>
            <div class="field-row">
              <label for="exClient">${esc(S.exClient)}</label>
              <input id="exClient" type="text" placeholder="${esc(S.exClientPh)}" autocomplete="organization">
            </div>
            <div class="field-row">
              <label for="exPreparedBy">${esc(S.exPreparedBy)}</label>
              <input id="exPreparedBy" type="text" placeholder="${esc(S.exPreparedByPh)}">
            </div>
            <div class="field-row is-half">
              <div>
                <label for="exDate">${esc(S.exDate)}</label>
                <input id="exDate" type="date">
              </div>
              <div>
                <label for="exAccent">${esc(S.exAccent)}</label>
                <input id="exAccent" type="color" value="#0F766E" aria-label="${esc(S.exAccent)}">
              </div>
            </div>
            <div class="field-row">
              <label for="exNote">${esc(S.exNote)}</label>
              <textarea id="exNote" rows="3" placeholder="${esc(S.exNotePh)}"></textarea>
            </div>
            <fieldset class="checks">
              <legend class="sr-only">${esc(S.exportHead)}</legend>
              <label><input id="exAttr" type="checkbox" checked> <span>${esc(S.exAttr)}</span></label>
              <label><input id="exOnlyIssues" type="checkbox"> <span>${esc(S.exOnlyIssues)}</span></label>
              <label><input id="exIncludeBaseline" type="checkbox" checked> <span>${esc(S.exIncludeBaseline)}</span></label>
            </fieldset>
            <div class="btn-row">
              <button id="previewReportBtn" class="btn btn-primary" type="button">${esc(S.previewBtn)}</button>
              <button id="downloadHtmlBtn" class="btn btn-secondary" type="button">${esc(S.downloadHtmlBtn)}</button>
              <button id="printPdfBtn" class="btn btn-secondary" type="button">${esc(S.printPdfBtn)}</button>
              <button id="downloadCompareBtn" class="btn btn-secondary" type="button">${esc(S.downloadCompareBtn)}</button>
              <button id="downloadJsonBtn" class="btn btn-subtle" type="button">${esc(S.downloadJsonBtn)}</button>
            </div>
            <p id="exportStatus" class="data-status" role="status" aria-live="polite"></p>
          </form>

          <aside class="pro-box" id="proBox">
            <div class="pro-box-head"><h3 id="proTitle">${esc(S.proTitle)}</h3><span class="lock-tag">Pro</span></div>
            <p id="proLead">${esc(S.proLead)}</p>
            <div class="key-row">
              <input id="proKey" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(S.proKeyPh)}" aria-label="${esc(S.proKeyPh)}">
              <button id="proGo" class="btn btn-primary" type="button">${esc(S.proActivate)}</button>
            </div>
            <button id="proDeact" class="btn btn-secondary btn-sm" type="button" hidden>${esc(S.proDeactivate)}</button>
            <p id="proMsg" class="key-msg" role="status" aria-live="polite"></p>
            <p class="hint">${esc(S.keepNote)}</p>
          </aside>

          <div class="preview-wrap">
            <h3>${ko ? '미리보기' : 'Preview'}</h3>
            <p id="previewHint" class="hint"></p>
            <iframe id="exportPreview" title="${esc(S.previewBtn)}" hidden></iframe>
          </div>
        </div>
      </section>
    </div>
  </section>`;
  return { body, title: S.title, desc: S.metaDesc };
}

/* ----------------------------------- pro ----------------------------------- */

function proBody(lang) {
  const ko = lang === 'ko';
  const ui = UI[lang];
  const P = ui.pro;
  const S = ui.studio;
  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: `${SITE.brand} Pro`,
      description: P.lead,
      brand: { '@type': 'Brand', name: SITE.brand },
      offers: { '@type': 'Offer', price: '9', priceCurrency: 'USD', availability: 'https://schema.org/PreOrder', url: DOMAIN + (ko ? '/ko/pro' : '/pro') },
    },
  ];
  const body = `
  <section class="pro-hero">
    <div class="wrap">
      <p class="kicker-pill">${esc(P.kicker)}</p>
      <h1>${esc(P.h1)}</h1>
      <p class="hero-lead narrow">${esc(P.lead)}</p>
      <div class="price-panel">
        <div class="price-tag"><b>${esc(SITE.price)}</b><span>${ko ? '한 번' : 'once'}</span></div>
        <div>
          <button class="btn btn-primary btn-lg" type="button" disabled aria-disabled="true">${esc(P.buyLabel)}</button>
          <p class="hint">${esc(P.buyNote)}</p>
          <p class="hint">${esc(P.metaNote)}</p>
        </div>
      </div>
    </div>
  </section>

  <section class="wrap block">
    <div class="table-wrap">
      <table class="price-table">
        <thead><tr>${P.compareHead.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${P.rows.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td class="is-us">${esc(c)}</td></tr>`).join('')}</tbody>
      </table>
    </div>
  </section>

  <section class="wrap block">
    <div class="activate-box" id="proPanel">
      <h2 id="proPanelTitle">${esc(P.activationHead)}</h2>
      <p id="proPanelLead">${esc(P.activationLead)}</p>
      <div class="key-row" id="proActivateRow">
        <input id="proKey" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(S.proKeyPh)}" aria-label="${esc(S.proKeyPh)}">
        <button type="button" class="btn btn-primary" id="proGo">${esc(P.activate)}</button>
      </div>
      <p class="key-msg" id="proMsg" role="status" aria-live="polite"></p>
      <p class="hint">${esc(S.keepNote)}</p>
    </div>
  </section>

  <section class="wrap block">
    <h2>${esc(P.faqHead)}</h2>
    <div class="faq">${P.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
    <p class="hint pro-refund">${esc(P.refund)}</p>
  </section>`;
  return { body, ld };
}

/* --------------------------------- privacy --------------------------------- */

function privacyBody(lang) {
  const P = UI[lang].privacy;
  return `<section class="prose wrap">
    <h1>${esc(P.title)}</h1>
    <p class="lead">${esc(P.lead)}</p>
    ${P.sections.map(([h, p]) => `<h2>${esc(h)}</h2><p>${esc(p)}</p>`).join('\n    ')}
  </section>`;
}

/* ---------------------------------- build ---------------------------------- */

async function main() {
  await buildLib();
  const { sample, baseline } = loadSamples();

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(DIST, 'api'), { recursive: true });
  fs.mkdirSync(path.join(DIST, 'assets/sample'), { recursive: true });

  const v = hashFiles([
    path.join(SRC, 'web/landing.ts'),
    path.join(SRC, 'web/studio.ts'),
    path.join(SRC, 'web/pro.ts'),
    path.join(SRC, 'web/styles.css'),
    path.join(SRC, 'web/sample-report.json'),
    path.join(SRC, 'web/sample-baseline.json'),
    path.join(SRC, 'content.mjs'),
    path.join(SRC, 'core/index.ts'),
    path.join(SRC, 'core/analyze.ts'),
    path.join(SRC, 'core/baseline.ts'),
    path.join(SRC, 'core/report.ts'),
    path.join(SRC, 'core/i18n.ts'),
  ]);
  const LANDING_V = `/assets/landing.js?v=${v}`;
  const STUDIO_V = `/assets/studio.js?v=${v}`;
  const PRO_V = `/assets/pro.js?v=${v}`;
  const CSS_V = `/assets/styles.css?v=${v}`;

  await build({
    entryPoints: {
      landing: path.join(SRC, 'web/landing.ts'),
      studio: path.join(SRC, 'web/studio.ts'),
      pro: path.join(SRC, 'web/pro.ts'),
    },
    bundle: true,
    format: 'esm',
    splitting: false,
    minify: true,
    target: ['es2020'],
    outdir: path.join(DIST, 'assets'),
    entryNames: '[name]',
    logLevel: 'warning',
    legalComments: 'none',
  });

  buildCss({ tokensCss: TOKENS_CSS, baseCss: BASE_CSS, appCss: path.join(SRC, 'web/styles.css'), out: path.join(DIST, 'assets/styles.css') });
  fs.writeFileSync(path.join(DIST, 'api/verify-license.js'), fs.readFileSync(path.join(SRC, 'api/verify-license.cjs'), 'utf8'));

  copyIfExists(path.join(SRC, 'favicon.svg'), path.join(DIST, 'favicon.svg'));
  copyIfExists(path.join(SRC, 'favicon.ico'), path.join(DIST, 'favicon.ico'));
  copyIfExists(path.join(SRC, 'og.png'), path.join(DIST, 'og.png'));
  copyIfExists(path.join(SRC, 'og-en.png'), path.join(DIST, 'og-en.png'));

  // Sample evidence assets
  const sampleAssets = path.join(SRC, 'web/sample-assets');
  if (fs.existsSync(sampleAssets)) {
    for (const f of fs.readdirSync(sampleAssets)) {
      if (/^filmstrip\.png$/.test(f) || /^trace-\d+\.png$/.test(f)) fs.copyFileSync(path.join(sampleAssets, f), path.join(DIST, 'assets/sample', f));
    }
  }

  const ogImage = (lang) => (lang === 'ko' ? '/og.png' : '/og-en.png');
  const routes = [];
  const add = (p, html) => routes.push({ path: p, html });

  for (const lang of ['en', 'ko']) {
    const ko = lang === 'ko';
    const ui = UI[lang];
    const L = ui.landing;

    const land = landingBody(lang, sample, baseline);
    add(
      ko ? '/ko' : '/',
      pageHtml({
        lang,
        title: L.title,
        desc: L.metaDesc,
        urlPath: ko ? '/ko' : '/',
        enPath: '/',
        koPath: '/ko',
        ogImage: ogImage(lang),
        cssHref: CSS_V,
        body: land.body,
        extraLd: land.ld,
        active: 'home',
        scripts: [LANDING_V],
      })
    );

    const st = studioBody(lang);
    add(
      ko ? '/ko/studio' : '/studio',
      pageHtml({
        lang,
        title: st.title,
        desc: st.desc,
        urlPath: ko ? '/ko/studio' : '/studio',
        enPath: '/studio',
        koPath: '/ko/studio',
        ogImage: ogImage(lang),
        cssHref: CSS_V,
        body: st.body,
        extraLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: `${SITE.brand} Report Studio`,
            applicationCategory: 'DeveloperApplication',
            operatingSystem: 'Any',
            url: DOMAIN + (ko ? '/ko/studio' : '/studio'),
            description: st.desc,
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
            inLanguage: lang,
          },
        ],
        active: 'studio',
        scripts: [STUDIO_V],
      })
    );

    const pr = proBody(lang);
    add(
      ko ? '/ko/pro' : '/pro',
      pageHtml({
        lang,
        title: ui.pro.title,
        desc: ui.pro.metaDesc,
        urlPath: ko ? '/ko/pro' : '/pro',
        enPath: '/pro',
        koPath: '/ko/pro',
        ogImage: ogImage(lang),
        cssHref: CSS_V,
        body: pr.body,
        extraLd: pr.ld,
        active: 'pro',
        scripts: [PRO_V],
      })
    );

    add(
      ko ? '/ko/privacy' : '/privacy',
      pageHtml({
        lang,
        title: ui.privacy.title,
        desc: ui.privacy.metaDesc,
        urlPath: ko ? '/ko/privacy' : '/privacy',
        enPath: '/privacy',
        koPath: '/ko/privacy',
        ogImage: ogImage(lang),
        cssHref: CSS_V,
        body: privacyBody(lang),
        active: 'privacy',
      })
    );
  }

  const nf = UI.en;
  fs.writeFileSync(
    path.join(DIST, '404.html'),
    pageHtml({
      lang: 'en',
      title: `${nf.notFoundTitle} — ${SITE.brand}`,
      desc: nf.notFoundBody,
      urlPath: '/404',
      enPath: '/404',
      koPath: '/404',
      cssHref: CSS_V,
      noIndex: true,
      body: `<section class="prose wrap"><h1>${esc(nf.notFoundTitle)}</h1><p class="lead">${esc(nf.notFoundBody)}</p><p><a class="btn btn-primary" href="/">${esc(nf.guideCta)}</a></p></section>`,
    })
  );

  writeRoutes(DIST, routes);
  writeSitemap({ dist: DIST, domain: DOMAIN, routes: routes.map((r) => ({ path: r.path })) });
  writeRobots({ dist: DIST, domain: DOMAIN });
  writeVercel(DIST);

  const vj = JSON.parse(fs.readFileSync(path.join(DIST, 'vercel.json'), 'utf8'));
  vj.headers = vj.headers || [];
  vj.headers.push({
    source: '/(.*)',
    headers: [
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ],
  });
  fs.writeFileSync(path.join(DIST, 'vercel.json'), JSON.stringify(vj, null, 2) + '\n');

  console.log(
    `built ${routes.length} pages → dist/ · sample: ${sample.summary.traces} traces · ${sample.summary.failures} failures · score ${sample.summary.score} / after-fix reference ${baseline.summary.score}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
