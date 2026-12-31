// Motion X-Ray Report Studio — load sample or CLI JSON, explore motion traces, compare baselines,
// and export white-label HTML / print-to-PDF reports entirely in this tab.
import sampleReportJson from './sample-report.json';
import sampleBaselineJson from './sample-baseline.json';
import {
  buildComparisonHtml,
  buildHtmlReport,
  compareToBaseline,
  criterionDetail,
  criterionLabel,
  escapeHtml,
  isValidReport,
  issueDetail,
  kindLabel,
  STATUS_LABEL,
  triggerLabel,
  verdictText,
  CRITERION_COPY,
  CRITERION_META,
  type MotionReport,
  type Issue,
  type Lang,
} from '../core/index';
import { SITE, UI } from '../content.mjs';
import { createPro } from '../../../_shared/redesign-v2/client-v2.js';

const lang: Lang = document.documentElement.lang === 'ko' ? 'ko' : 'en';
const t: any = (UI as any)[lang].studio;

type Filter = 'all' | 'issues' | 'fail' | 'warn' | 'reduced-motion' | '2.3.3' | '2.2.2';

interface State {
  current: MotionReport | null;
  baseline: MotionReport | null;
  baselineName: string;
  filter: Filter;
  tab: 'report' | 'compare' | 'export';
  proActive: boolean;
  proEmail: string | null;
}

const state: State = {
  current: null,
  baseline: null,
  baselineName: '',
  filter: 'all',
  tab: 'report',
  proActive: false,
  proEmail: null,
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function statusClass(s: string): string {
  return s === 'fail' ? 'is-fail' : s === 'warn' ? 'is-warn' : s === 'pass' ? 'is-pass' : 'is-na';
}

function fmtDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  try {
    return d.toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(iso).slice(0, 16).replace('T', ' ');
  }
}

function fmtMs(v: number | null | undefined): string {
  if (v == null) return lang === 'ko' ? '무한/미상' : '∞ / unknown';
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} s`;
  return `${Math.round(v)} ms`;
}

function setStatus(msg: string, tone: 'info' | 'ok' | 'bad' = 'info'): void {
  const el = $('dataStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = `data-status ${tone === 'bad' ? 'is-bad' : tone === 'ok' ? 'is-ok' : ''}`;
}

/* ------------------------------- rendering -------------------------------- */

function renderMeta(): void {
  const cur = $('currentMeta');
  const base = $('baselineMeta');
  if (cur) {
    cur.innerHTML = state.current
      ? `<span class="meta-chip is-current">${escapeHtml(t.currentLabel)}</span><b>${escapeHtml(state.current.target || state.current.page.url)}</b><small>${state.current.summary.traces} ${escapeHtml(t.traces)} · ${state.current.summary.failures} ${escapeHtml(t.failures)} · ${state.current.summary.warnings} ${escapeHtml(t.warnings)}</small>`
      : '';
  }
  if (base) {
    base.innerHTML = state.baseline
      ? `<span class="meta-chip is-baseline">${escapeHtml(t.baselineLabel)}</span><b>${escapeHtml(state.baselineName || state.baseline.target || 'baseline')}</b><small>${state.baseline.summary.traces} ${escapeHtml(t.traces)} · ${state.baseline.summary.score}/100</small>`
      : `<span class="meta-chip is-baseline">${escapeHtml(t.baselineLabel)}</span><small>${escapeHtml(t.baselineNone)}</small>`;
  }
}

function criteriaCard(id: keyof MotionReport['summary']['byCriterion']): string {
  const cur = state.current!;
  const c = cur.summary.byCriterion[id];
  const meta = (CRITERION_COPY as any)[lang][id];
  const tone = c.fail > 0 ? 'is-fail' : c.warn > 0 ? 'is-warn' : 'is-pass';
  return `<div class="crit-card ${tone}">
    <div class="crit-top"><b>${escapeHtml(id)}</b><span class="level">${escapeHtml(meta.level)}</span></div>
    <h3>${escapeHtml(meta.name)}</h3>
    <div class="crit-nums"><span class="n-fail">${c.fail} ${escapeHtml(STATUS_LABEL[lang].fail)}</span><span class="n-warn">${c.warn} ${escapeHtml(STATUS_LABEL[lang].warn)}</span><span class="n-pass">${c.pass} ${escapeHtml(STATUS_LABEL[lang].pass)}</span>${c.na ? `<span class="n-na">${c.na} N/A</span>` : ''}</div>
  </div>`;
}

function renderSummary(): void {
  const cur = state.current!;
  const s = cur.summary;
  const delta = state.baseline ? compareToBaseline(cur, state.baseline) : null;
  $('reportSummary').innerHTML = `
    <div class="score-card status-${statusClass(s.verdict)}">
      <span class="score-label">${escapeHtml(t.score)}</span>
      <div class="score-num"><strong data-score="${s.score}">${s.score}</strong><span>/ 100</span></div>
      <span class="verdict-pill">${escapeHtml(verdictText(s.verdict, lang))}</span>
      ${delta ? `<span class="delta-pill ${delta.scoreDelta >= 0 ? 'is-up' : 'is-down'}">${escapeHtml(t.scoreDelta)} ${delta.scoreDelta >= 0 ? '+' : ''}${delta.scoreDelta}</span>` : ''}
    </div>
    <ul class="kpi-grid">
      <li><b data-kpi="traces">${s.traces}</b><span>${escapeHtml(t.traces)}</span></li>
      <li><b data-kpi="failures">${s.failures}</b><span>${escapeHtml(t.failures)}</span></li>
      <li><b data-kpi="warnings">${s.warnings}</b><span>${escapeHtml(t.warnings)}</span></li>
      <li><b data-kpi="loops">${s.byCriterion['2.2.2'].fail}</b><span>${escapeHtml(t.loops)}</span></li>
    </ul>
    <dl class="report-meta">
      <div><dt>${escapeHtml(t.target)}</dt><dd>${escapeHtml(cur.target || cur.page.url)}</dd></div>
      <div><dt>${escapeHtml(t.viewport)}</dt><dd>${cur.viewport.width}×${cur.viewport.height}</dd></div>
      <div><dt>${escapeHtml(t.generated)}</dt><dd>${escapeHtml(fmtDate(cur.generatedAt))}</dd></div>
    </dl>
    <div class="crit-row">${(['reduced-motion', '2.3.3', '2.2.2'] as const).map(criteriaCard).join('')}</div>`;
}

function filteredTraces(): MotionReport['traces'] {
  const cur = state.current!;
  const f = state.filter;
  return cur.traces.filter((s) => {
    if (f === 'all') return true;
    if (f === 'issues') return s.status !== 'pass';
    if (f === 'fail' || f === 'warn' || f === 'pass') return s.status === f;
    const st = s.criteria[f as 'reduced-motion' | '2.3.3' | '2.2.2'].status;
    return st === 'fail' || st === 'warn';
  });
}

function filterCounts(): Record<string, number> {
  const cur = state.current!;
  const traces = cur.traces;
  return {
    all: traces.length,
    issues: traces.filter((s) => s.status !== 'pass').length,
    fail: traces.filter((s) => s.status === 'fail').length,
    warn: traces.filter((s) => s.status === 'warn').length,
    pass: traces.filter((s) => s.status === 'pass').length,
    'reduced-motion': traces.filter((s) => s.criteria['reduced-motion'].status === 'fail' || s.criteria['reduced-motion'].status === 'warn').length,
    '2.3.3': traces.filter((s) => s.criteria['2.3.3'].status === 'fail' || s.criteria['2.3.3'].status === 'warn').length,
    '2.2.2': traces.filter((s) => s.criteria['2.2.2'].status === 'fail' || s.criteria['2.2.2'].status === 'warn').length,
  };
}

function renderFilters(): void {
  const c = filterCounts();
  const defs: { id: Filter; label: string }[] = [
    { id: 'all', label: t.filterAll },
    { id: 'issues', label: t.filterIssues },
    { id: 'fail', label: t.filterFail },
    { id: 'warn', label: t.filterWarn },
    { id: 'pass', label: t.filterPass },
    { id: 'reduced-motion', label: 'reduced-motion' },
    { id: '2.3.3', label: '2.3.3' },
    { id: '2.2.2', label: '2.2.2' },
  ];
  $('reportFilters').innerHTML = defs
    .map(
      (d) =>
        `<button type="button" class="filter-btn" data-filter="${d.id}" aria-pressed="${state.filter === d.id ? 'true' : 'false'}">${escapeHtml(d.label)} <span class="f-count">${c[d.id] ?? 0}</span></button>`
    )
    .join('');
}

function renderIssues(): void {
  const cur = state.current!;
  const el = $('issueList');
  if (!cur.issues.length) {
    el.innerHTML = `<p class="empty-note">${escapeHtml(t.noFindings)}</p>`;
    return;
  }
  el.innerHTML = cur.issues
    .map((i) => {
      const trace = cur.traces.find((s) => s.index === i.traceIndex);
      const level = CRITERION_META[i.criterion]?.level || '';
      return `<article class="finding-card ${statusClass(i.severity)}" data-issue="${escapeHtml(i.fingerprint)}">
        <div class="finding-head">
          <span class="badge ${statusClass(i.severity)}">${escapeHtml(STATUS_LABEL[lang][i.severity])}</span>
          <h3>${escapeHtml(criterionLabel(i.criterion, lang))} <span class="level">${escapeHtml(level)}</span></h3>
          <button type="button" class="link-btn goto-stop" data-goto-stop="${i.traceIndex}">#${String(i.traceIndex).padStart(2, '0')} →</button>
        </div>
        <p class="finding-el"><code>&lt;${escapeHtml(i.element.tag)}&gt;</code> ${escapeHtml(i.element.name || '')} <code class="sel">${escapeHtml(i.element.selector)}</code> <span class="muted">· ${escapeHtml(kindLabel(i.kind, lang))}</span></p>
        <p class="finding-detail">${escapeHtml(issueDetail(i, trace, lang))}</p>
      </article>`;
    })
    .join('');
}

function schematic(trace: any): string {
  const col = trace.status === 'fail' ? '#C42B1C' : trace.status === 'warn' ? '#8A5300' : '#0E700E';
  const soft = trace.status === 'fail' ? '#FDE7E9' : trace.status === 'warn' ? '#FFF4CE' : '#E8F5E8';
  return `<div class="schematic" role="img" aria-label="${escapeHtml(t.tracesHead)}"><div class="sch-box" style="border:3px solid ${col};background:${soft}">&lt;${escapeHtml(trace.tag)}&gt; ${escapeHtml((trace.name || trace.selector).slice(0, 32))}</div><span>${lang === 'ko' ? 'JSON에 이미지가 없어 기하 도식으로 표시' : 'No image in this JSON — geometric diagram'}</span></div>`;
}

function traceCard(trace: any): string {
  const a = trace.animation;
  const img = trace.images?.composite
    ? `<img class="evidence-img" src="${escapeHtml(trace.images.composite)}" alt="${escapeHtml(`#${trace.index} ${trace.tag} ${trace.name || trace.selector} before / diff / after`)}" loading="lazy">`
    : schematic(trace);
  const ids = ['reduced-motion', '2.3.3', '2.2.2'] as const;
  const chips = ids
    .map((id) => {
      const c = trace.criteria[id];
      return `<span class="chip ${statusClass(c.status)}" title="${escapeHtml(criterionDetail(c, trace, lang))}"><b>${id}</b> ${escapeHtml(criterionLabel(id, lang).replace(id + ' ', ''))} · ${escapeHtml(STATUS_LABEL[lang][c.status])}</span>`;
    })
    .join('');
  const compRows = Object.entries(trace.computed || {})
    .map(([k, v]) => `<tr><td><code>${escapeHtml(k)}</code></td><td><code>${escapeHtml(String(v))}</code></td></tr>`)
    .join('');
  const animText = a ? `${a.name}${a.infinite ? ' · ∞' : a.durationMs != null ? ` · ${fmtMs(a.durationMs)}${a.iterations && a.iterations > 1 ? ` × ${a.iterations}` : ''}` : ''}` : '—';
  return `<article class="stop-card ${statusClass(trace.status)}" id="trace-${trace.index}" data-trace="${trace.index}" data-status="${trace.status}">
    <header class="stop-head">
      <span class="stop-num">#${String(trace.index).padStart(2, '0')}</span>
      <div class="stop-title"><h3>&lt;${escapeHtml(trace.tag)}&gt; ${escapeHtml(trace.name || '')}</h3><code class="sel">${escapeHtml(trace.selector)}</code></div>
      <span class="badge ${statusClass(trace.status)}">${escapeHtml(STATUS_LABEL[lang][trace.status])}</span>
    </header>
    <div class="chips">${chips}</div>
    <div class="stop-body">
      <figure class="stop-figure">${img}<figcaption>${lang === 'ko' ? '전 | 픽셀 차이 | 후' : 'Before | pixel diff | after'}</figcaption></figure>
      <div class="stop-info">
        <dl class="metrics-grid">
          <div><dt>${escapeHtml(t.kind)}</dt><dd data-m="kind">${escapeHtml(kindLabel(trace.kind, lang))}</dd></div>
          <div><dt>${escapeHtml(t.trigger)}</dt><dd data-m="trigger">${escapeHtml(triggerLabel(trace.trigger, lang))}</dd></div>
          <div><dt>${escapeHtml(t.moved)}</dt><dd data-m="moved">${trace.change.movedPx} px</dd></div>
          <div><dt>${escapeHtml(t.transformDelta)}</dt><dd data-m="transform">${trace.change.transformDelta}</dd></div>
          <div><dt>${escapeHtml(t.animation)}</dt><dd data-m="animation">${escapeHtml(animText)}</dd></div>
          <div><dt>${escapeHtml(t.duration)}</dt><dd data-m="duration">${a?.infinite ? (lang === 'ko' ? '무한 반복' : 'infinite loop') : escapeHtml(fmtMs(trace.durationEstMs))}</dd></div>
          <div><dt>${escapeHtml(t.areaShare)}</dt><dd data-m="area">${Math.round((trace.areaShare || 0) * 100)}%</dd></div>
          <div><dt>${escapeHtml(t.metrics)}</dt><dd data-m="frames">${trace.change.movingFrames} ${lang === 'ko' ? '프레임' : 'frames'}</dd></div>
        </dl>
        <details class="style-details" open><summary>${escapeHtml(t.styleChanges)}</summary>${compRows ? `<table class="cmp"><thead><tr><th>${lang === 'ko' ? '속성' : 'Property'}</th><th>${lang === 'ko' ? '값' : 'Value'}</th></tr></thead><tbody>${compRows}</tbody></table>` : `<p class="muted">${escapeHtml(t.none)}</p>`}</details>
        <details class="html-details"><summary>HTML</summary><pre class="html-snip">${escapeHtml(trace.html || '')}</pre></details>
      </div>
    </div>
    ${trace.issues?.length ? `<ul class="stop-issues">${trace.issues.map((i: Issue) => `<li class="${statusClass(i.severity)}"><b>${escapeHtml(i.criterion)}</b> ${escapeHtml(issueDetail(i, trace, lang))}</li>`).join('')}</ul>` : ''}
  </article>`;
}

function renderTraces(): void {
  const traces = filteredTraces();
  const list = $('traceList');
  if (!traces.length) {
    list.innerHTML = `<p class="empty-note">${escapeHtml(t.noFindings)}</p>`;
    return;
  }
  list.innerHTML = traces.map(traceCard).join('');
}

function renderCompare(): void {
  const cur = state.current!;
  const box = $('compareBody');
  if (!state.baseline) {
    box.innerHTML = `<div class="empty-box"><p>${escapeHtml(t.noBaseline)}</p><button type="button" class="btn btn-secondary" id="compareLoadSample">${escapeHtml(t.loadSample)}</button></div>`;
    const b = document.getElementById('compareLoadSample');
    if (b) b.addEventListener('click', loadSample);
    return;
  }
  const diff = compareToBaseline(cur, state.baseline);
  const col = (title: string, items: any[], cls: string) =>
    `<div class="diff-col ${cls}"><h3>${escapeHtml(title)} <span class="f-count">${items.length}</span></h3>${
      items.length
        ? `<ul class="diff-list">${items.map((i) => `<li><b>${escapeHtml(i.criterion)}</b> <code>${escapeHtml(i.selector)}</code> <span>${escapeHtml(i.name || '')}</span> <small>${escapeHtml(i.code)}${i.value !== undefined ? ` · ${i.value}` : ''}</small></li>`).join('')}</ul>`
        : `<p class="muted">${escapeHtml(t.none)}</p>`
    }</div>`;
  box.innerHTML = `
    <div class="compare-stats">
      <div class="base-stat ${diff.scoreDelta >= 0 ? 'is-pass' : 'is-fail'}"><span>${escapeHtml(t.scoreDelta)}</span><b data-delta="${diff.scoreDelta}">${diff.scoreDelta >= 0 ? '+' : ''}${diff.scoreDelta}</b><small>${diff.baselineScore} → ${diff.currentScore}</small></div>
      <div class="base-stat is-fail"><span>${escapeHtml(t.newIssues)}</span><b data-new="${diff.new.length}">${diff.new.length}</b></div>
      <div class="base-stat is-pass"><span>${escapeHtml(t.fixedIssues)}</span><b data-fixed="${diff.fixed.length}">${diff.fixed.length}</b></div>
      <div class="base-stat"><span>${escapeHtml(t.unchangedIssues)}</span><b data-unchanged="${diff.unchanged.length}">${diff.unchanged.length}</b></div>
    </div>
    <p class="muted small">${escapeHtml(t.baselineMeta)}: ${escapeHtml(diff.baselineTarget)} · ${escapeHtml(fmtDate(diff.baselineGeneratedAt))}</p>
    <div class="diff-cols">
      ${col(t.newIssues, diff.new, 'is-new')}
      ${col(t.fixedIssues, diff.fixed, 'is-fixed')}
      ${col(t.unchangedIssues, diff.unchanged, 'is-unchanged')}
    </div>`;
}

function renderExportState(): void {
  const compareBtn = $('downloadCompareBtn') as HTMLButtonElement | null;
  if (compareBtn) compareBtn.disabled = !state.baseline;
  const attr = $('exAttr') as HTMLInputElement | null;
  if (attr && state.proActive) attr.checked = false;
}

function renderAll(): void {
  if (!state.current) return;
  renderMeta();
  renderSummary();
  renderFilters();
  renderIssues();
  renderTraces();
  renderCompare();
  renderExportState();
}

/* -------------------------------- loading --------------------------------- */

function loadSample(): void {
  state.current = clone(sampleReportJson) as unknown as MotionReport;
  state.baseline = clone(sampleBaselineJson) as unknown as MotionReport;
  state.baselineName = state.baseline.target;
  state.filter = 'all';
  setStatus(t.sampleLoaded, 'ok');
  renderAll();
}

async function parseInto(text: string, target: 'current' | 'baseline', name: string): Promise<void> {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    setStatus(t.badJson, 'bad');
    return;
  }
  if (!isValidReport(parsed)) {
    setStatus(t.badJson, 'bad');
    return;
  }
  if (target === 'current') {
    state.current = parsed;
    setStatus(`${t.reportLoaded}: ${parsed.target || name}`, 'ok');
  } else {
    state.baseline = parsed;
    state.baselineName = parsed.target || name;
    setStatus(`${t.baselineLoaded}: ${state.baselineName}`, 'ok');
  }
  renderAll();
}

/* -------------------------------- export ---------------------------------- */

function exportOptions(includeBaseline: boolean): any {
  const val = (id: string) => (($(id) as HTMLInputElement) || ({ value: '' } as any)).value.trim();
  const checked = (id: string) => !!($(id) as HTMLInputElement)?.checked;
  const opts: any = {
    lang,
    brandName: val('exAgency') || 'Motion X-Ray',
    clientName: val('exClient'),
    preparedBy: val('exPreparedBy'),
    reportDate: val('exDate'),
    accent: val('exAccent') || '#0F766E',
    includeAttribution: checked('exAttr'),
    onlyIssues: checked('exOnlyIssues'),
    customNote: val('exNote'),
  };
  if (includeBaseline && state.baseline && checked('exIncludeBaseline')) opts.baseline = state.baseline;
  else opts.baseline = null;
  return opts;
}

function generateReportHtml(mode: 'client' | 'compare'): string {
  if (!state.current) return '';
  if (mode === 'compare' && state.baseline) {
    const opts = exportOptions(false);
    return buildComparisonHtml(state.current, state.baseline, opts);
  }
  return buildHtmlReport(state.current, exportOptions(true));
}

function downloadText(filename: string, text: string, mime = 'text/html;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

let previewUrl: string | null = null;

function showPreview(html: string): void {
  const frame = $('exportPreview') as HTMLIFrameElement | null;
  if (!frame) return;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  frame.src = previewUrl;
  frame.hidden = false;
  const hint = $('previewHint');
  if (hint) hint.textContent = t.previewHint;
}

function printReport(html: string): void {
  const w = window.open('', '_blank');
  if (!w) {
    downloadText('motionxray-client-report.html', html);
    setStatus(t.exportReady + ' (popup blocked — HTML downloaded)', 'ok');
    return;
  }
  try {
    w.document.open();
    w.document.write(html);
    w.document.close();
  } catch {
    /* cross-window write can be blocked in unusual sandboxes */
  }
  window.setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch {
      /* ignore */
    }
  }, 350);
}

function persistAgencyIfPro(): void {
  if (!state.proActive) return;
  try {
    const data = {
      agency: ($('exAgency') as HTMLInputElement).value,
      preparedBy: ($('exPreparedBy') as HTMLInputElement).value,
      accent: ($('exAccent') as HTMLInputElement).value,
    };
    localStorage.setItem('mx_agency', JSON.stringify(data));
  } catch {
    /* storage can be disabled */
  }
}

function restoreAgencyIfPro(): void {
  try {
    const raw = localStorage.getItem('mx_agency');
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.agency) ($('exAgency') as HTMLInputElement).value = data.agency;
    if (data.preparedBy) ($('exPreparedBy') as HTMLInputElement).value = data.preparedBy;
    if (data.accent) ($('exAccent') as HTMLInputElement).value = data.accent;
  } catch {
    /* ignore */
  }
}

function wireExport(): void {
  const dateInput = $('exDate') as HTMLInputElement | null;
  if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);

  $('previewReportBtn')?.addEventListener('click', () => {
    if (!state.current) return;
    const html = generateReportHtml('client');
    showPreview(html);
    persistAgencyIfPro();
    const st = $('exportStatus');
    if (st) st.textContent = t.exportReady;
  });
  $('downloadHtmlBtn')?.addEventListener('click', () => {
    if (!state.current) return;
    const html = generateReportHtml('client');
    downloadText('motionxray-client-report.html', html);
    persistAgencyIfPro();
    const st = $('exportStatus');
    if (st) st.textContent = t.exportReady;
  });
  $('printPdfBtn')?.addEventListener('click', () => {
    if (!state.current) return;
    printReport(generateReportHtml('client'));
    persistAgencyIfPro();
  });
  $('downloadCompareBtn')?.addEventListener('click', () => {
    if (!state.current || !state.baseline) return;
    const html = generateReportHtml('compare');
    downloadText('motionxray-baseline-comparison.html', html);
    const st = $('exportStatus');
    if (st) st.textContent = t.exportReady;
  });
  $('downloadJsonBtn')?.addEventListener('click', () => {
    if (!state.current) return;
    downloadText('motionxray.json', JSON.stringify(state.current, null, 2) + '\n', 'application/json');
  });
}

/* ------------------------------- pro / tabs -------------------------------- */

function paintPro(): void {
  const badge = document.getElementById('proBadge');
  if (badge) badge.dataset.on = state.proActive ? '1' : '0';
  const msg = $('proMsg');
  const go = $('proGo') as HTMLButtonElement | null;
  const input = $('proKey') as HTMLInputElement | null;
  const deact = $('proDeact') as HTMLButtonElement | null;
  if (deact) deact.hidden = !state.proActive;
  if (go) go.hidden = state.proActive;
  if (input) input.hidden = state.proActive;
  if (msg && state.proActive) {
    msg.textContent = `${t.proActive}${state.proEmail ? ' · ' + state.proEmail : ''}`;
    msg.className = 'key-msg is-ok';
  }
  if (state.proActive) restoreAgencyIfPro();
}

function wireTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.studio-tab'));
  const panels: Record<string, HTMLElement | null> = {
    report: $('panelReport'),
    compare: $('panelCompare'),
    export: $('panelExport'),
  };
  const setTab = (tab: State['tab']) => {
    state.tab = tab;
    tabs.forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.classList.toggle('is-active', on);
    });
    Object.entries(panels).forEach(([k, p]) => {
      if (p) p.hidden = k !== tab;
    });
  };
  tabs.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab as State['tab'])));
  setTab('report');
}

function wireEvents(): void {
  $('loadSampleBtn')?.addEventListener('click', loadSample);
  $('resetBtn')?.addEventListener('click', () => {
    state.current = null;
    state.baseline = null;
    state.baselineName = '';
    ($('reportFile') as HTMLInputElement).value = '';
    ($('baselineFile') as HTMLInputElement).value = '';
    ($('pasteJson') as HTMLTextAreaElement).value = '';
    setStatus('', 'info');
    renderMeta();
    const badge = document.getElementById('proBadge');
    if (badge) badge.dataset.on = state.proActive ? '1' : '0';
    loadSample();
  });
  const reportInput = $('reportFile') as HTMLInputElement;
  const baselineInput = $('baselineFile') as HTMLInputElement;
  $('loadReportBtn')?.addEventListener('click', () => reportInput.click());
  $('loadBaselineBtn')?.addEventListener('click', () => baselineInput.click());
  reportInput?.addEventListener('change', async () => {
    const f = reportInput.files?.[0];
    if (!f) return;
    await parseInto(await f.text(), 'current', f.name);
    reportInput.value = '';
  });
  baselineInput?.addEventListener('change', async () => {
    const f = baselineInput.files?.[0];
    if (!f) return;
    await parseInto(await f.text(), 'baseline', f.name);
    baselineInput.value = '';
  });
  $('pasteReportBtn')?.addEventListener('click', async () => {
    const txt = ($('pasteJson') as HTMLTextAreaElement).value;
    if (txt.trim()) await parseInto(txt, 'current', 'pasted');
  });
  $('pasteBaselineBtn')?.addEventListener('click', async () => {
    const txt = ($('pasteJson') as HTMLTextAreaElement).value;
    if (txt.trim()) await parseInto(txt, 'baseline', 'pasted');
  });

  $('reportFilters')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-filter]') as HTMLElement | null;
    if (!btn) return;
    state.filter = btn.dataset.filter as Filter;
    renderFilters();
    renderTraces();
  });
  $('issueList')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-goto-stop]') as HTMLElement | null;
    if (!btn) return;
    const idx = Number(btn.dataset.gotoStop);
    state.filter = 'all';
    renderFilters();
    renderTraces();
    const card = document.getElementById(`trace-${idx}`);
    if (card) {
      card.scrollIntoView({ behavior: 'auto', block: 'center' });
      card.classList.add('is-flash');
      window.setTimeout(() => card.classList.remove('is-flash'), 1400);
    }
  });
  wireTabs();
  wireExport();
}

function wireEventsPro(): void {
  const pro = createPro({ ui: { ...(UI as any)[lang], modal: { keep: t.keepNote } } as any, site: SITE as any });
  const input = $('proKey') as HTMLInputElement | null;
  const go = $('proGo') as HTMLButtonElement | null;
  const msg = $('proMsg');
  const deact = $('proDeact') as HTMLButtonElement | null;
  if (!input || !go || !msg) return;

  const run = async () => {
    const key = input.value.trim();
    if (!key) {
      msg.textContent = t.proEmpty;
      msg.className = 'key-msg is-bad';
      return;
    }
    msg.textContent = t.proChecking;
    msg.className = 'key-msg is-info';
    go.disabled = true;
    const res = await pro.activate(key);
    go.disabled = false;
    if (res.ok) {
      state.proActive = true;
      state.proEmail = res.email || null;
      input.value = '';
      paintPro();
      renderExportState();
      return;
    }
    const map: Record<string, string> = { empty: t.proEmpty, offline: t.proOffline };
    msg.textContent = res.message || map[res.error] || t.proBad;
    msg.className = 'key-msg is-bad';
    input.focus();
  };
  go.addEventListener('click', () => void run());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void run();
  });
  deact?.addEventListener('click', async () => {
    deact.disabled = true;
    await pro.deactivate();
    deact.disabled = false;
    state.proActive = false;
    state.proEmail = null;
    paintPro();
    renderExportState();
    const m = $('proMsg');
    if (m) {
      m.textContent = '';
      m.className = 'key-msg';
    }
  });
  (window as any).__motionxrayPro = pro;
  pro.refresh().then(() => {
    if (pro.state.active) {
      state.proActive = true;
      state.proEmail = pro.state.email || null;
      paintPro();
      renderExportState();
    }
  });
}

function boot(): void {
  wireEvents();
  wireEventsPro();
  const dateInput = $('exDate') as HTMLInputElement | null;
  if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);
  loadSample();
  (window as any).__motionxrayStudio = { state, loadSample };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
