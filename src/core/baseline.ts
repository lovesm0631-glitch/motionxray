// Motion X-Ray — baseline comparison and CI gate helpers (browser-safe).

import type { BaselineDiff, BaselineEntry, Issue, MotionReport } from './types';
import { isValidReport } from './analyze';

export function issuesToEntries(issues: Issue[]): BaselineEntry[] {
  return issues.map((i) => ({
    fingerprint: i.fingerprint || `${i.criterion}|${i.element.selector}|${i.code}`,
    criterion: i.criterion,
    severity: i.severity,
    selector: i.element.selector,
    name: i.element.name,
    traceIndex: i.traceIndex,
    code: i.code,
    kind: i.kind,
    value: i.value,
  }));
}

/** Compares the current report's issues against a baseline report (same fingerprint = same issue). */
export function compareToBaseline(current: MotionReport, baseline: MotionReport): BaselineDiff {
  const baseEntries = issuesToEntries(baseline.issues || []);
  const curEntries = issuesToEntries(current.issues || []);
  const baseMap = new Map<string, BaselineEntry>();
  for (const e of baseEntries) if (!baseMap.has(e.fingerprint)) baseMap.set(e.fingerprint, e);
  const curMap = new Map<string, BaselineEntry>();
  for (const e of curEntries) if (!curMap.has(e.fingerprint)) curMap.set(e.fingerprint, e);

  const fresh: BaselineEntry[] = [];
  const unchanged: BaselineEntry[] = [];
  for (const [fp, e] of curMap) {
    if (baseMap.has(fp)) unchanged.push({ ...baseMap.get(fp)!, traceIndex: e.traceIndex });
    else fresh.push(e);
  }
  const fixed: BaselineEntry[] = [];
  for (const [fp, e] of baseMap) if (!curMap.has(fp)) fixed.push(e);

  return {
    baselineTarget: baseline.target || baseline.page?.url || 'baseline',
    baselineGeneratedAt: baseline.generatedAt || '',
    baselineScore: baseline.summary?.score ?? 0,
    currentScore: current.summary.score,
    scoreDelta: current.summary.score - (baseline.summary?.score ?? 0),
    traceCountDelta: current.summary.traces - (baseline.summary?.traces ?? 0),
    new: fresh,
    fixed,
    unchanged,
    unchangedCount: unchanged.length,
  };
}

export function attachBaseline(current: MotionReport, baseline: MotionReport): MotionReport {
  return { ...current, baseline: compareToBaseline(current, baseline) };
}

export function parseReportJson(text: string): MotionReport {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch (err: any) {
    throw new Error(`Not valid JSON: ${err && err.message ? err.message : err}`);
  }
  if (!isValidReport(parsed)) {
    throw new Error('Not a Motion X-Ray report (expected tool: "motionxray", traces[], summary).');
  }
  return parsed;
}

export type GateMode = 'any' | 'critical' | 'new' | 'none';

export interface GateResult {
  passed: boolean;
  mode: GateMode;
  message: string;
}

export function parseFailOn(value: string | null | undefined): GateMode {
  const v = String(value || '').trim().toLowerCase();
  if (!v) return 'none';
  if (v === 'any' || v === 'critical' || v === 'new') return v;
  if (v === 'none' || v === 'off' || v === 'false') return 'none';
  throw new Error(`Bad --fail-on "${value}". Use: any, critical, new, none`);
}

export function evaluateGate(report: MotionReport, mode: GateMode): GateResult {
  if (mode === 'none') return { passed: true, mode, message: 'no gate' };
  if (mode === 'any') {
    const fails = report.issues.filter((i) => i.severity === 'fail').length;
    return { passed: fails === 0, mode, message: fails ? `${fails} failure(s)` : 'no failures' };
  }
  if (mode === 'critical') {
    const critical = report.issues.filter((i) => i.severity === 'fail' && (i.criterion === '2.2.2' || i.criterion === '2.3.3')).length;
    return { passed: critical === 0, mode, message: critical ? `${critical} critical failure(s) (2.2.2 / 2.3.3)` : 'no critical failures' };
  }
  // new: requires a baseline; with no baseline, falls back to any failure.
  if (report.baseline) {
    const n = report.baseline.new.length;
    return { passed: n === 0, mode, message: n ? `${n} new issue(s) since baseline` : 'no new issues since baseline' };
  }
  const fails = report.issues.filter((i) => i.severity === 'fail').length;
  return { passed: fails === 0, mode, message: fails ? `${fails} failure(s) (no baseline loaded)` : 'no failures (no baseline loaded)' };
}

/** A compact PR-comment / job-summary Markdown report. */
export function buildMarkdownReport(report: MotionReport, opts: { lang?: 'en' | 'ko' } = {}): string {
  const ko = opts.lang === 'ko';
  const s = report.summary;
  const lines: string[] = [];
  const badge = s.verdict === 'pass' ? (ko ? '통과' : 'PASS') : s.verdict === 'warn' ? (ko ? '주의' : 'WARN') : (ko ? '위반' : 'FAIL');
  lines.push(`## ${ko ? '🎬 Motion X-Ray 감사 결과' : '🎬 Motion X-Ray audit'} — ${badge} · ${s.score}/100`);
  lines.push('');
  lines.push(ko ? `**대상:** ${report.target}` : `**Target:** ${report.target}`);
  lines.push(
    ko
      ? `**뷰포트:** ${report.viewport.width}×${report.viewport.height} · **reduced-motion 켠 채 관측된 모션:** ${s.traces} · **실패:** ${s.failures} · **주의:** ${s.warnings}`
      : `**Viewport:** ${report.viewport.width}×${report.viewport.height} · **Motion traces under prefers-reduced-motion: reduce:** ${s.traces} · **Failures:** ${s.failures} · **Warnings:** ${s.warnings}`
  );
  lines.push(
    ko
      ? `**정적 CSS 검사 뷰:** ${s.staticVerdict === 'pass' ? '통과 (가드 밖 애니메이션 0)' : `미가드 애니메이션 ${s.staticUngatedAnimations}`} → **런타임 실측:** ${s.traces}개 모션 트레이스`
      : `**Static CSS view:** ${s.staticVerdict === 'pass' ? 'PASS (0 ungated animations)' : `${s.staticUngatedAnimations} ungated animation(s)`} → **Runtime measured:** ${s.traces} motion trace(s)`
  );
  lines.push('');
  lines.push(`| ${ko ? '기준' : 'Criterion'} | ${ko ? '실패' : 'Fail'} | ${ko ? '주의' : 'Warn'} | ${ko ? '통과' : 'Pass'} | N/A |`);
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const id of ['reduced-motion', '2.3.3', '2.2.2'] as const) {
    const c = s.byCriterion[id];
    lines.push(`| ${id} | ${c.fail} | ${c.warn} | ${c.pass} | ${c.na} |`);
  }
  lines.push('');
  if (report.baseline) {
    const b = report.baseline;
    lines.push(
      ko
        ? `**베이스라인 비교:** 신규 ${b.new.length} · 해결 ${b.fixed.length} · 유지 ${b.unchanged.length} · 점수 ${b.scoreDelta >= 0 ? '+' : ''}${b.scoreDelta}`
        : `**Baseline diff:** ${b.new.length} new · ${b.fixed.length} fixed · ${b.unchanged.length} unchanged · score ${b.scoreDelta >= 0 ? '+' : ''}${b.scoreDelta}`
    );
    lines.push('');
  }
  if (!report.issues.length) {
    lines.push(ko ? '`prefers-reduced-motion: reduce` 상태에서 움직임이 관측되지 않았습니다. 🎉' : 'No motion was observed while `prefers-reduced-motion: reduce` was active. 🎉');
    lines.push('');
  } else {
    lines.push(`| # | ${ko ? '요소' : 'Element'} | ${ko ? '모션' : 'Motion'} | ${ko ? '트리거' : 'Trigger'} | ${ko ? '기준' : 'Criterion'} | ${ko ? '판정' : 'Result'} |`);
    lines.push('| ---: | --- | --- | --- | --- | --- |');
    for (const i of report.issues.slice(0, 40)) {
      const icon = i.severity === 'fail' ? '❌' : '⚠️';
      lines.push(
        `| ${i.traceIndex} | \`${escapeMd(i.element.selector)}\` ${escapeMd(i.element.name).slice(0, 32)} | ${escapeMd(i.kind)} | ${escapeMd(i.code)} | ${i.criterion} | ${icon} ${i.severity} |`
      );
    }
    if (report.issues.length > 40) lines.push(ko ? `\n… 외 ${report.issues.length - 40}건 (전체는 HTML/JSON 리포트)` : `\n…and ${report.issues.length - 40} more (see the HTML/JSON report)`);
    lines.push('');
  }
  lines.push('');
  lines.push(
    ko
      ? `<sub>Motion X-Ray ${report.version} · 실제 Chromium에 prefers-reduced-motion: reduce를 켜고 로드·스크롤·호버·클릭·미디어를 실측 · 증거 이미지는 아티팩트 참고</sub>`
      : `<sub>Motion X-Ray ${report.version} · real Chromium with prefers-reduced-motion: reduce, driven through load · scroll · hover · click · media · evidence images in the uploaded artifact</sub>`
  );
  return lines.join('\n') + '\n';
}

function escapeMd(s: string): string {
  return String(s || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}
