// Motion X-Ray — shared types (browser-safe: imported by the core, CLI and Report Studio).

export type CriterionId = 'reduced-motion' | '2.3.3' | '2.2.2';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'na';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSpec {
  id: string;
  width: number;
  height: number;
}

/** Where in the run the motion was observed. */
export type MotionPhase = 'load' | 'scroll' | 'hover' | 'click' | 'media';

/** What set the motion off. */
export type MotionTrigger = 'auto' | 'scroll' | 'hover' | 'click';

/** How the motion is produced. */
export type MotionSource = 'css' | 'waapi' | 'js' | 'media' | 'smil' | 'scroll' | 'dom';

export type MotionKind =
  | 'css-animation'
  | 'css-transition'
  | 'waapi-animation'
  | 'js-transform'
  | 'js-raf-loop'
  | 'parallax'
  | 'smooth-scroll'
  | 'autoplay-video'
  | 'autoplay-audio'
  | 'animated-gif'
  | 'marquee'
  | 'svg-smil';

export interface AnimationInfo {
  /** animation-name for CSS animations, transition property for CSS transitions, or "waapi". */
  name: string;
  source: MotionSource;
  /** One iteration duration in ms (null when unknown). */
  durationMs: number | null;
  /** Iteration count (null when unknown / infinite). */
  iterations: number | null;
  infinite: boolean;
  delayMs: number | null;
  easing: string | null;
  playState: string | null;
}

export interface MotionChange {
  transformBefore: string;
  transformAfter: string;
  opacityBefore: string;
  opacityAfter: string;
  /** Largest transform matrix component delta (scale / rotate / skew / translate). */
  transformDelta: number;
  /** Largest page-coordinate movement of the element box in CSS px (scroll is compensated). */
  movedPx: number;
  /** Largest width/height delta in CSS px. */
  sizeDelta: number;
  opacityDelta: number;
  /** How long the element was watched while moving. */
  observedMs: number;
  /** How many sample intervals showed movement (2+ = kept moving). */
  movingFrames: number;
  /** True when the element kept moving across consecutive samples (loop / long animation). */
  continuous: boolean;
}

export interface RawTrace {
  /** 1-based trace number. */
  index: number;
  phase: MotionPhase;
  trigger: MotionTrigger;
  kind: MotionKind;
  source: MotionSource;
  selector: string;
  tag: string;
  role: string | null;
  /** Accessible name / visible text of the element. */
  name: string;
  html: string;
  /** Element box in viewport CSS px at the last sample. */
  rect: Rect;
  viewport: { width: number; height: number };
  scroll: { x: number; y: number };
  animation: AnimationInfo | null;
  /** Computed style values sampled at the element. */
  computed: Record<string, string>;
  change: MotionChange;
  /** Element area ÷ viewport area (0–1). */
  areaShare: number;
  /** Estimated total run time of the motion (ms). null = infinite / unknown. */
  durationEstMs: number | null;
  images?: {
    composite?: string;
    before?: string;
    after?: string;
    diff?: string;
  };
  notes?: string[];
}

export interface StaticScan {
  /** @keyframes rules found in the stylesheets (same-origin / inline). */
  keyframes: number;
  /** Animations declared outside a prefers-reduced-motion: reduce block. */
  ungatedAnimations: number;
  /** prefers-reduced-motion media blocks found. */
  reduceBlocks: number;
  /** What a CSS-only static checker would say about the loaded stylesheets. */
  verdict: 'pass' | 'issues';
  /** How many stylesheets could be read (cross-origin sheets cannot be inspected). */
  sheetsRead: number;
  sheetsSkipped: number;
}

export interface RunStats {
  elementsScanned: number;
  animationsSeen: number;
  rafCallbacks: number;
  rafPerSec: number;
  scrollSteps: number;
  hoverCandidates: number;
  clickCandidates: number;
  videos: number;
  gifs: number;
  marquees: number;
  svgAnimations: number;
  durationMs: number;
  /** Whether the page's own scripts call matchMedia('(prefers-reduced-motion…)'). */
  jsQueriesReducedMotion: boolean;
  /** Whether a pause / stop control was found on the page. */
  pauseControl: boolean;
}

export interface MotionObservation {
  version: 1;
  meta: {
    url: string;
    title: string;
    generatedAt: string;
    viewport: ViewportSpec;
    devicePixelRatio: number;
    reducedMotionEmulated: boolean;
    /** Evaluated inside the page: matchMedia('(prefers-reduced-motion: reduce)').matches */
    matchMediaReduced: boolean;
    phases: MotionPhase[];
    userAgent?: string;
  };
  traces: RawTrace[];
  staticScan: StaticScan;
  stats: RunStats;
  warnings: string[];
}

export interface CriterionResult {
  id: CriterionId;
  status: CheckStatus;
  /** Machine-readable code for localization/tests (e.g. "interaction-motion"). */
  code: string;
  /** Numeric value measured (moved px, duration ms…) when relevant. */
  value?: number;
  /** English detail sentence (JSON/report default). */
  detail: string;
}

export interface Issue {
  id: string;
  fingerprint: string;
  traceIndex: number;
  criterion: CriterionId;
  severity: 'fail' | 'warn';
  code: string;
  kind: MotionKind;
  element: { tag: string; name: string; selector: string };
  value?: number;
  detail: string;
}

export interface AnalyzedTrace extends RawTrace {
  status: 'pass' | 'warn' | 'fail';
  criteria: Record<CriterionId, CriterionResult>;
  issues: Issue[];
}

export interface CriterionTotals {
  fail: number;
  warn: number;
  pass: number;
  na: number;
}

export interface SummaryTotals {
  /** Motion traces observed under prefers-reduced-motion: reduce. */
  traces: number;
  failedTraces: number;
  warnedTraces: number;
  passedTraces: number;
  /** 0–100 weighted score (pass = 1, warn = 0.5, fail = 0, na excluded). */
  score: number;
  verdict: 'pass' | 'warn' | 'fail';
  byCriterion: Record<CriterionId, CriterionTotals>;
  issues: number;
  failures: number;
  warnings: number;
  /** Static CSS scan verdict for the same page (what a CSS-only checker would report). */
  staticVerdict: 'pass' | 'issues';
  staticUngatedAnimations: number;
}

export interface BaselineEntry {
  fingerprint: string;
  criterion: CriterionId;
  severity: 'fail' | 'warn';
  selector: string;
  name: string;
  traceIndex: number;
  code: string;
  kind: MotionKind;
  value?: number;
}

export interface BaselineDiff {
  baselineTarget: string;
  baselineGeneratedAt: string;
  baselineScore: number;
  currentScore: number;
  scoreDelta: number;
  traceCountDelta: number;
  new: BaselineEntry[];
  fixed: BaselineEntry[];
  unchanged: BaselineEntry[];
  unchangedCount: number;
}

export interface MotionReport {
  tool: 'motionxray';
  version: string;
  target: string;
  generatedAt: string;
  page: { url: string; title: string };
  viewport: ViewportSpec;
  devicePixelRatio: number;
  reducedMotion: { emulated: boolean; matches: boolean };
  summary: SummaryTotals;
  traces: AnalyzedTrace[];
  issues: Issue[];
  staticScan: StaticScan;
  stats: RunStats;
  baseline: BaselineDiff | null;
  warnings: string[];
  meta: {
    schema: 1;
    userAgent?: string;
    phases: MotionPhase[];
  };
}

export interface BaselineSnapshot {
  tool: 'motionxray';
  version: string;
  target: string;
  generatedAt: string;
  summary: SummaryTotals;
  issues: Issue[];
  baseline: BaselineDiff | null;
}

export const CRITERIA: CriterionId[] = ['reduced-motion', '2.3.3', '2.2.2'];

export const CRITERION_META: Record<
  CriterionId,
  { level: 'A' | 'AA' | 'AAA' | 'best-practice'; name: string; nameKo: string; url: string }
> = {
  'reduced-motion': {
    level: 'best-practice',
    name: 'prefers-reduced-motion: reduce',
    nameKo: '모션 줄이기 설정 준수',
    url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
  },
  '2.3.3': {
    level: 'AAA',
    name: 'Animation from Interactions',
    nameKo: '상호작용 애니메이션',
    url: 'https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html',
  },
  '2.2.2': {
    level: 'A',
    name: 'Pause, Stop, Hide',
    nameKo: '일시정지·중지·숨기기',
    url: 'https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html',
  },
};

export const TRIGGER_LABEL: Record<MotionTrigger, { en: string; ko: string }> = {
  auto: { en: 'auto (on load)', ko: '자동 (로드 시)' },
  scroll: { en: 'scroll', ko: '스크롤' },
  hover: { en: 'hover', ko: '호버' },
  click: { en: 'click', ko: '클릭' },
};

export const KIND_LABEL: Record<MotionKind, { en: string; ko: string }> = {
  'css-animation': { en: 'CSS animation', ko: 'CSS 애니메이션' },
  'css-transition': { en: 'CSS transition', ko: 'CSS 트랜지션' },
  'waapi-animation': { en: 'Web Animations API', ko: 'Web Animations API' },
  'js-transform': { en: 'JS transform loop', ko: 'JS transform 반복' },
  'js-raf-loop': { en: 'requestAnimationFrame loop', ko: 'requestAnimationFrame 루프' },
  parallax: { en: 'Parallax / scroll-linked', ko: '패럴랙스 / 스크롤 연동' },
  'smooth-scroll': { en: 'Smooth scrolling', ko: '부드러운 스크롤' },
  'autoplay-video': { en: 'Autoplay video', ko: '자동재생 비디오' },
  'autoplay-audio': { en: 'Autoplay audio', ko: '자동재생 오디오' },
  'animated-gif': { en: 'Animated GIF', ko: '움직이는 GIF' },
  marquee: { en: '<marquee>', ko: '<marquee>' },
  'svg-smil': { en: 'SVG SMIL animation', ko: 'SVG SMIL 애니메이션' },
};

export const PHASE_LABEL: Record<MotionPhase, { en: string; ko: string }> = {
  load: { en: 'On load', ko: '로드 직후' },
  scroll: { en: 'On scroll', ko: '스크롤 중' },
  hover: { en: 'On hover', ko: '호버 시' },
  click: { en: 'On click', ko: '클릭 시' },
  media: { en: 'Media', ko: '미디어' },
};
