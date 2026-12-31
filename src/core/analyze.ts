// Motion X-Ray — pure analysis engine. Turns a raw browser observation (motion traces captured
// with prefers-reduced-motion: reduce active) into deterministic verdicts for
// prefers-reduced-motion, WCAG 2.3.3 (Animation from Interactions) and 2.2.2 (Pause, Stop, Hide).

import type {
  AnalyzedTrace,
  CheckStatus,
  CriterionId,
  CriterionResult,
  CriterionTotals,
  Issue,
  MotionObservation,
  MotionReport,
  RawTrace,
  SummaryTotals,
} from './types';
import { CRITERIA, CRITERION_META } from './types';

export const TOOL_VERSION = '0.1.0';

const EMPTY_TOTALS = (): CriterionTotals => ({ fail: 0, warn: 0, pass: 0, na: 0 });

function issueId(code: string, traceIndex: number): string {
  return `${code}-${traceIndex}`;
}

function round(n: number, digits = 2): number {
  const p = Math.pow(10, digits);
  return Math.round(n * p) / p;
}

export function fingerprintFor(criterion: CriterionId, selector: string, code: string): string {
  return `${criterion}|${selector}|${code}`;
}

function issueFor(trace: RawTrace, criterion: CriterionId, severity: 'fail' | 'warn', code: string, detail: string, value?: number): Issue {
  return {
    id: issueId(code, trace.index),
    fingerprint: fingerprintFor(criterion, trace.selector, code),
    traceIndex: trace.index,
    criterion,
    severity,
    code,
    kind: trace.kind,
    element: { tag: trace.tag, name: trace.name, selector: trace.selector },
    ...(value !== undefined ? { value: round(value, 2) } : {}),
    detail,
  };
}

function kindText(t: RawTrace): string {
  switch (t.kind) {
    case 'css-animation':
      return `CSS animation "${t.animation?.name || 'keyframes'}"`;
    case 'css-transition':
      return `CSS transition on ${t.animation?.name || 'a property'}`;
    case 'waapi-animation':
      return 'Web Animations API animation (element.animate)';
    case 'js-transform':
      return 'JavaScript-driven transform loop';
    case 'js-raf-loop':
      return 'requestAnimationFrame loop';
    case 'parallax':
      return 'scroll-linked parallax transform';
    case 'smooth-scroll':
      return 'smooth scrolling (scroll-behavior: smooth)';
    case 'autoplay-video':
      return 'autoplaying <video>';
    case 'autoplay-audio':
      return 'autoplaying <audio>';
    case 'animated-gif':
      return 'animated GIF';
    case 'marquee':
      return '<marquee> element';
    case 'svg-smil':
      return 'SVG SMIL animation';
    default:
      return t.kind;
  }
}

function describeMotion(t: RawTrace): string {
  const c = t.change;
  const bits: string[] = [];
  if (c.movedPx >= 1) bits.push(`moved ${round(c.movedPx, 1)} px`);
  if (c.transformDelta >= 0.01) bits.push(`transform changed by ${round(c.transformDelta, 3)}`);
  if (c.sizeDelta >= 1) bits.push(`size changed by ${round(c.sizeDelta, 1)} px`);
  if (c.opacityDelta >= 0.05) bits.push(`opacity changed by ${round(c.opacityDelta, 2)}`);
  return bits.length ? bits.join(', ') : 'animated';
}

function isInfiniteMotion(t: RawTrace): boolean {
  if (t.animation) return !!t.animation.infinite;
  if (t.kind === 'marquee' || t.kind === 'js-raf-loop' || t.kind === 'animated-gif') return true;
  if (t.change.continuous && t.durationEstMs == null) return true;
  return false;
}

/** How long the motion runs in total (ms); null when infinite or unknown. */
export function totalDurationMs(t: RawTrace): number | null {
  if (t.animation?.infinite) return null;
  if (t.kind === 'marquee' || t.kind === 'autoplay-audio' || t.kind === 'animated-gif' || t.kind === 'autoplay-video') {
    return t.durationEstMs;
  }
  if (t.durationEstMs != null) return t.durationEstMs;
  const a = t.animation;
  if (a && a.durationMs != null) {
    const iters = a.iterations == null ? 1 : a.iterations;
    return a.durationMs * iters + (a.delayMs || 0);
  }
  return null;
}

function evaluateReducedMotion(t: RawTrace): CriterionResult {
  const id: CriterionId = 'reduced-motion';
  const value = Math.max(t.change.movedPx, t.change.transformDelta * 10, t.change.sizeDelta, t.change.opacityDelta * 10);
  return {
    id,
    status: 'fail',
    code: 'motion-under-reduce',
    value: value > 0 ? round(value, 2) : undefined,
    detail: `With prefers-reduced-motion: reduce active, ${kindText(t)} still ran (${describeMotion(t)}). The user asked for less motion and the page kept moving.`,
  };
}

function evaluate2_3_3(t: RawTrace): CriterionResult {
  const id: CriterionId = '2.3.3';
  if (t.trigger === 'auto') {
    return {
      id,
      status: 'na',
      code: 'not-interaction',
      detail: 'Not triggered by an interaction (runs on load), so 2.3.3 Animation from Interactions does not apply.',
    };
  }
  if (t.kind === 'smooth-scroll') {
    return {
      id,
      status: 'fail',
      code: 'smooth-scroll-motion',
      value: 1,
      detail: 'Smooth scrolling is still on under prefers-reduced-motion: reduce; anchor jumps animate across the viewport instead of moving instantly.',
    };
  }
  if (t.trigger === 'scroll') {
    return {
      id,
      status: 'fail',
      code: t.kind === 'parallax' ? 'parallax-motion' : 'scroll-motion',
      value: round(Math.max(t.change.movedPx, t.change.transformDelta * 10), 2),
      detail:
        t.kind === 'parallax'
          ? `Scrolling moves this element independently of the page (parallax / scroll-linked transform, ${describeMotion(t)}) while reduced motion is on.`
          : `Scrolling triggers motion on this element (${describeMotion(t)}) while reduced motion is on.`,
    };
  }
  return {
    id,
    status: 'fail',
    code: t.trigger === 'hover' ? 'hover-motion' : 'click-motion',
    value: round(Math.max(t.change.movedPx, t.change.transformDelta * 10), 2),
    detail: `${t.trigger === 'hover' ? 'Hovering' : 'Clicking'} this element still animates it (${describeMotion(t)}) with prefers-reduced-motion: reduce active. WCAG 2.3.3 (AAA) requires motion from interaction to be disableable unless essential.`,
  };
}

function evaluate2_2_2(t: RawTrace, pauseControl: boolean): CriterionResult {
  const id: CriterionId = '2.2.2';
  const mediaKind = t.kind === 'autoplay-video' || t.kind === 'autoplay-audio' || t.kind === 'animated-gif' || t.kind === 'marquee';
  // A scroll reveal starts by itself when it enters the viewport; parallax and smooth scrolling
  // only move while the user is scrolling, so 2.2.2 does not apply to them.
  const scrollReveal = t.trigger === 'scroll' && t.kind !== 'parallax' && t.kind !== 'smooth-scroll' && t.kind !== 'js-raf-loop';
  if (t.trigger !== 'auto' && !mediaKind && !scrollReveal) {
    return {
      id,
      status: 'na',
      code: 'not-automatic',
      detail: 'Driven by the user (interaction), not auto-starting, so 2.2.2 Pause, Stop, Hide does not apply.',
    };
  }
  const total = totalDurationMs(t);
  const infinite = isInfiniteMotion(t);
  if (!infinite && (total == null || total < 5000)) {
    return {
      id,
      status: 'pass',
      code: 'short-auto',
      value: total == null ? undefined : round(total, 0),
      detail: `Starts automatically but finishes within 5 seconds${total != null ? ` (${Math.round(total)} ms)` : ''}, so 2.2.2 does not require a pause control.`,
    };
  }
  if (pauseControl) {
    return {
      id,
      status: 'warn',
      code: 'long-motion-with-control',
      value: infinite ? undefined : total == null ? undefined : round(total, 0),
      detail: `Auto-starting motion keeps going (${infinite ? 'loops indefinitely' : `${Math.round(total || 0)} ms`}) but a pause/stop control candidate exists on the page — verify it actually pauses this element (WCAG 2.2.2, Level A).`,
    };
  }
  return {
    id,
    status: 'fail',
    code: t.kind === 'autoplay-video' ? 'autoplay-video' : t.kind === 'animated-gif' ? 'animated-gif' : t.kind === 'marquee' ? 'marquee' : t.kind === 'js-raf-loop' ? 'raf-loop' : 'unpausable-loop',
    value: infinite ? undefined : total == null ? undefined : round(total, 0),
    detail: `Auto-starting motion ${infinite || total == null ? 'keeps going indefinitely' : `runs ${Math.round(total)} ms (over 5 s)`} with no pause, stop or hide control found. WCAG 2.2.2 Pause, Stop, Hide (Level A).`,
  };
}

function statusFromCriteria(c: Record<CriterionId, CriterionResult>): 'pass' | 'warn' | 'fail' {
  const vals = Object.values(c).map((x) => x.status);
  if (vals.includes('fail')) return 'fail';
  if (vals.includes('warn')) return 'warn';
  return 'pass';
}

function addCriterion(totals: CriterionTotals, status: CheckStatus): void {
  if (status === 'pass') totals.pass += 1;
  else if (status === 'warn') totals.warn += 1;
  else if (status === 'fail') totals.fail += 1;
  else totals.na += 1;
}

export function analyzeTrace(trace: RawTrace, opts: { pauseControl?: boolean } = {}): AnalyzedTrace {
  const criteria: Record<CriterionId, CriterionResult> = {
    'reduced-motion': evaluateReducedMotion(trace),
    '2.3.3': evaluate2_3_3(trace),
    '2.2.2': evaluate2_2_2(trace, !!opts.pauseControl),
  };
  const issues: Issue[] = [];
  for (const c of Object.values(criteria)) {
    if (c.status === 'fail' || c.status === 'warn') {
      issues.push(issueFor(trace, c.id, c.status, c.code, c.detail, c.value));
    }
  }
  return { ...trace, criteria, issues, status: statusFromCriteria(criteria) };
}

function severityRank(s: 'fail' | 'warn'): number {
  return s === 'fail' ? 2 : 1;
}

export function analyzeMotion(observation: MotionObservation, opts: { version?: string; target?: string } = {}): MotionReport {
  const version = opts.version || TOOL_VERSION;
  const pauseControl = !!observation.stats?.pauseControl;
  const traces: AnalyzedTrace[] = observation.traces.map((t) => analyzeTrace(t, { pauseControl }));

  const allIssues: Issue[] = [];
  const byCriterion: Record<CriterionId, CriterionTotals> = {
    'reduced-motion': EMPTY_TOTALS(),
    '2.3.3': EMPTY_TOTALS(),
    '2.2.2': EMPTY_TOTALS(),
  };

  for (const t of traces) {
    for (const id of CRITERIA) addCriterion(byCriterion[id], t.criteria[id].status);
    allIssues.push(...t.issues);
  }

  // Penalty score: each violation costs points by criterion (reduced-motion 6, 2.3.3 5, 2.2.2 8),
  // each warning 2; 100 − penalty × 0.65, floored at 0. A single hover trace lands around 93,
  // one unending loop around 91, a page that ignores reduced motion everywhere near 0.
  const FAIL_PENALTY: Record<CriterionId, number> = { 'reduced-motion': 6, '2.3.3': 5, '2.2.2': 8 };
  let penalty = 0;
  for (const i of allIssues) penalty += i.severity === 'fail' ? FAIL_PENALTY[i.criterion] || 5 : 2;
  const score = Math.max(0, Math.round(100 - penalty * 0.65));

  const failures = allIssues.filter((i) => i.severity === 'fail').length;
  const warnings = allIssues.filter((i) => i.severity === 'warn').length;
  const failedTraces = traces.filter((t) => t.status === 'fail').length;
  const warnedTraces = traces.filter((t) => t.status === 'warn').length;
  const summary: SummaryTotals = {
    traces: traces.length,
    failedTraces,
    warnedTraces,
    passedTraces: traces.filter((t) => t.status === 'pass').length,
    score,
    verdict: failures > 0 ? 'fail' : warnings > 0 ? 'warn' : 'pass',
    byCriterion,
    issues: allIssues.length,
    failures,
    warnings,
    staticVerdict: observation.staticScan?.verdict || 'pass',
    staticUngatedAnimations: observation.staticScan?.ungatedAnimations || 0,
  };

  allIssues.sort((a, b) => a.traceIndex - b.traceIndex || severityRank(b.severity) - severityRank(a.severity));

  return {
    tool: 'motionxray',
    version,
    target: opts.target || observation.meta.url,
    generatedAt: observation.meta.generatedAt || new Date().toISOString(),
    page: { url: observation.meta.url, title: observation.meta.title },
    viewport: observation.meta.viewport,
    devicePixelRatio: observation.meta.devicePixelRatio,
    reducedMotion: { emulated: observation.meta.reducedMotionEmulated, matches: observation.meta.matchMediaReduced },
    summary,
    traces,
    issues: allIssues,
    staticScan: observation.staticScan,
    stats: observation.stats,
    baseline: null,
    warnings: observation.warnings || [],
    meta: {
      schema: 1,
      userAgent: observation.meta.userAgent,
      phases: observation.meta.phases,
    },
  };
}

/** Returns a validated baseline snapshot object from any parsed JSON. */
export function toBaselineSnapshot(input: any): MotionReport | null {
  if (!input || typeof input !== 'object') return null;
  if (input.tool !== 'motionxray') return null;
  if (!Array.isArray(input.issues) || !input.summary) return null;
  return input as MotionReport;
}

export function isValidReport(input: any): input is MotionReport {
  return !!(
    input &&
    typeof input === 'object' &&
    input.tool === 'motionxray' &&
    Array.isArray(input.traces) &&
    input.summary &&
    typeof input.summary.score === 'number'
  );
}

export { CRITERIA, CRITERION_META };
