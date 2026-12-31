// Motion X-Ray — report copy in English and Korean (browser-safe).

import type { CriterionId, CriterionResult, MotionReport } from './types';
import { CRITERION_META, KIND_LABEL, TRIGGER_LABEL } from './types';

export type Lang = 'en' | 'ko';

export interface CriterionCopy {
  id: CriterionId;
  level: string;
  name: string;
  short: string;
}

export const CRITERION_COPY: Record<Lang, Record<CriterionId, CriterionCopy>> = {
  en: {
    'reduced-motion': {
      id: 'reduced-motion',
      level: 'Best practice',
      name: 'prefers-reduced-motion: reduce',
      short: 'The OS asked for less motion and the page still animated the element.',
    },
    '2.3.3': {
      id: '2.3.3',
      level: 'AAA',
      name: 'Animation from Interactions',
      short: 'Hover, click or scroll still triggers spatial motion under reduced motion.',
    },
    '2.2.2': {
      id: '2.2.2',
      level: 'A',
      name: 'Pause, Stop, Hide',
      short: 'Auto-starting motion runs over 5 s or loops forever with no pause control.',
    },
  },
  ko: {
    'reduced-motion': {
      id: 'reduced-motion',
      level: '권장',
      name: '모션 줄이기 설정 준수',
      short: 'OS가 모션 줄이기를 요청했는데도 페이지가 요소를 계속 움직였습니다.',
    },
    '2.3.3': {
      id: '2.3.3',
      level: 'AAA',
      name: '상호작용 애니메이션',
      short: '모션 줄이기 상태에서도 호버·클릭·스크롤이 공간 이동 모션을 일으킵니다.',
    },
    '2.2.2': {
      id: '2.2.2',
      level: 'A',
      name: '일시정지·중지·숨기기',
      short: '자동으로 시작한 모션이 5초를 넘기거나 무한 반복인데 일시정지 수단이 없습니다.',
    },
  },
};

export const STATUS_LABEL: Record<Lang, Record<string, string>> = {
  en: { fail: 'Violation', warn: 'Warning', pass: 'Pass', na: 'N/A', 'pass-verdict': 'PASS', 'warn-verdict': 'WARN', 'fail-verdict': 'FAIL' },
  ko: { fail: '위반', warn: '주의', pass: '통과', na: '해당 없음', 'pass-verdict': '통과', 'warn-verdict': '주의', 'fail-verdict': '위반' },
};

export function criterionName(id: CriterionId, lang: Lang): string {
  return CRITERION_COPY[lang][id].name;
}

export function criterionLabel(id: CriterionId, lang: Lang): string {
  const name = CRITERION_COPY[lang][id].name;
  return id === 'reduced-motion' ? name : `${id} ${name}`;
}

export function kindLabel(kind: string, lang: Lang): string {
  const k = (KIND_LABEL as any)[kind];
  return k ? k[lang] : kind;
}

export function triggerLabel(trigger: string, lang: Lang): string {
  const t = (TRIGGER_LABEL as any)[trigger];
  return t ? t[lang] : trigger;
}

function cmp(trace: any): string {
  const c = trace?.change || {};
  const r = (n: any, d = 1) => (typeof n === 'number' ? Number(n.toFixed(d)) : 0);
  const bits: string[] = [];
  if (c.movedPx >= 1) bits.push(`moved ${r(c.movedPx)}px`);
  if (c.transformDelta >= 0.01) bits.push(`transform ${r(c.transformDelta, 3)}`);
  if (c.sizeDelta >= 1) bits.push(`size ${r(c.sizeDelta)}px`);
  if (c.opacityDelta >= 0.05) bits.push(`opacity ${r(c.opacityDelta, 2)}`);
  return bits.join(', ');
}

export function criterionDetailKo(c: CriterionResult, trace: any): string {
  const kind = kindLabel(trace?.kind || '', 'ko');
  const trig = triggerLabel(trace?.trigger || '', 'ko');
  const what = cmp(trace);
  const v = c.value;
  switch (c.id) {
    case 'reduced-motion':
      return `prefers-reduced-motion: reduce 상태에서도 ${kind}가 계속 동작했습니다${what ? ` (${what})` : ''}. 사용자는 모션을 줄여 달라고 요청했는데 페이지가 계속 움직였습니다.`;
    case '2.3.3':
      if (c.code === 'smooth-scroll-motion') return 'prefers-reduced-motion: reduce 상태에서도 스크롤이 부드럽게 이동합니다. 앵커 점프가 화면을 가로질러 애니메이션됩니다.';
      if (c.code === 'parallax-motion') return `스크롤할 때 이 요소가 페이지와 다른 속도로 움직입니다(패럴랙스/스크롤 연동 transform${what ? `, ${what}` : ''}). WCAG 2.3.3(AAA)은 상호작용 모션을 끌 수 있어야 합니다.`;
      if (c.code === 'scroll-motion') return `스크롤이 이 요소의 모션을 일으킵니다${what ? ` (${what})` : ''}. reduced-motion 상태에서는 움직이지 않아야 합니다.`;
      if (c.code === 'hover-motion') return `호버하면 이 요소가 여전히 움직입니다${what ? ` (${what})` : ''}. WCAG 2.3.3(AAA)은 상호작용 모션을 끌 수 있어야 합니다.`;
      if (c.code === 'click-motion') return `클릭하면 이 요소가 여전히 움직입니다${what ? ` (${what})` : ''}. WCAG 2.3.3(AAA)은 상호작용 모션을 끌 수 있어야 합니다.`;
      return c.detail;
    case '2.2.2':
      if (c.code === 'short-auto') return `자동으로 시작되지만 5초 안에 끝납니다${v ? ` (${Math.round(v)}ms)` : ''}. 2.2.2는 일시정지를 요구하지 않습니다.`;
      if (c.code === 'long-motion-with-control') return `자동 모션이 계속되지만 페이지에 일시정지/중지 후보 컨트롤이 있습니다. 이 요소를 실제로 멈추는지 확인하세요(2.2.2, A).`;
      return `자동으로 시작한 모션이 ${v ? `${Math.round(v)}ms(5초 초과)` : '무한히'} 계속되는데 일시정지·중지·숨기기 수단이 없습니다. WCAG 2.2.2(수준 A).`;
    default:
      return c.detail;
  }
}

export function criterionDetail(c: CriterionResult, trace: any, lang: Lang): string {
  if (lang === 'ko') return criterionDetailKo(c, trace);
  return c.detail;
}

export function issueDetail(issue: any, trace: any, lang: Lang): string {
  if (lang === 'ko') {
    const c: CriterionResult = { id: issue.criterion, status: issue.severity, code: issue.code, value: issue.value, detail: issue.detail };
    return criterionDetailKo(c, trace || { kind: issue.kind });
  }
  return issue.detail;
}

export function verdictText(verdict: MotionReport['summary']['verdict'], lang: Lang): string {
  return STATUS_LABEL[lang][`${verdict}-verdict`];
}

export const REPORT_COPY = {
  en: {
    reportTitle: 'Reduced-Motion Runtime Audit',
    subtitle: 'Real Chromium with prefers-reduced-motion: reduce + load · scroll · hover · click · media evidence',
    preparedFor: 'Prepared for',
    preparedBy: 'Prepared by',
    date: 'Date',
    target: 'Target',
    viewport: 'Viewport',
    score: 'Motion score',
    traces: 'Motion traces',
    failures: 'Violations',
    warnings: 'Warnings',
    passedTraces: 'Passing traces',
    loops: 'Loops / autoplay (2.2.2)',
    criteriaHead: 'Criteria at a glance',
    findingsHead: 'Priority findings',
    noFindings: 'No motion was observed while prefers-reduced-motion: reduce was active.',
    evidenceHead: 'Trace-by-trace evidence (filmstrip)',
    evidenceSub: 'Each cell is one moving element. Left: before, middle: magenta pixels that changed between samples, right: after. The outline marks the element box.',
    trace: 'Trace',
    element: 'Element',
    metrics: 'Measurements',
    styleChanges: 'Computed style at capture',
    none: 'None',
    baselineHead: 'Baseline comparison',
    newIssues: 'New since baseline',
    fixedIssues: 'Fixed since baseline',
    unchangedIssues: 'Unchanged',
    scoreDelta: 'Score change',
    methodHead: 'Method & how to read this report',
    method: [
      'A real headless Chromium opens the target URL with prefers-reduced-motion: reduce emulated (verified inside the page with matchMedia) at the stated viewport.',
      'On load the page is watched for ~1 s (two sample intervals). Then it is scrolled through in steps, the pointer hovers interactive candidates, toggle buttons are clicked twice, and media elements are inspected.',
      'Motion is measured twice: from the Web Animations API (document.getAnimations()) and from actual geometry — every element’s page-coordinates, transform matrix, size and opacity are sampled before and after each trigger, so rAF / GSAP / library-driven motion that no stylesheet mentions is caught too.',
      'Fills are graded: reduced-motion fails for every trace; 2.3.3 (AAA) fails for hover/click/scroll-triggered motion; 2.2.2 (A) fails for auto-starting motion over 5 s or infinite loops with no pause control.',
      'The static CSS view reads the loaded stylesheets the way a CSS-only checker does (animations declared outside prefers-reduced-motion guards) and is shown next to the runtime result.',
    ],
    limits:
      'Limits: this is an assistant, not a certification. Canvas / WebGL pixels, iframes, closed shadow roots, hover on cross-origin iframes and video content inside a canvas are not measured. Flashing (2.3.1) is not measured. Hovering and the click phase move a real pointer on the page — audit staging pages, never pages with billed or irreversible hover/click actions.',
    attribution: 'Generated with Motion X-Ray — real Chromium reduced-motion run with before/diff/after evidence.',
    footerNote: '100% local analysis · the CLI uploads nothing · motionxray.vercel.app',
    metricMoved: 'Moved',
    metricTransform: 'Transform delta',
    metricAnimation: 'Animation',
    metricDuration: 'Duration',
    metricTrigger: 'Trigger',
    metricKind: 'Motion kind',
    metricArea: 'Viewport share',
    metricOp: 'Opacity delta',
    status: 'Status',
    allTraces: 'All traces',
    issuesOnly: 'Findings only',
    yes: 'Yes',
    no: 'No',
    staticView: 'Static CSS view',
    runtimeView: 'Runtime measured',
  },
  ko: {
    reportTitle: '모션 줄이기 런타임 감사 리포트',
    subtitle: '실제 Chromium에 prefers-reduced-motion: reduce를 켜고 로드·스크롤·호버·클릭·미디어 실측',
    preparedFor: '제출 대상',
    preparedBy: '작성',
    date: '날짜',
    target: '대상 URL',
    viewport: '뷰포트',
    score: '모션 점수',
    traces: '모션 트레이스',
    failures: '위반',
    warnings: '주의',
    passedTraces: '통과 트레이스',
    loops: '무한 루프·자동재생 (2.2.2)',
    criteriaHead: '기준 한눈에 보기',
    findingsHead: '우선 조치 항목',
    noFindings: 'prefers-reduced-motion: reduce 상태에서 움직임이 관측되지 않았습니다.',
    evidenceHead: '트레이스별 증거 (필름스트립)',
    evidenceSub: '각 칸이 움직인 요소 하나입니다. 왼쪽 전, 가운데 샘플 사이에 바뀐 자홍색 픽셀, 오른쪽 후. 테두리는 요소 박스입니다.',
    trace: '트레이스',
    element: '요소',
    metrics: '측정값',
    styleChanges: '캡처 시점 계산 스타일',
    none: '없음',
    baselineHead: '베이스라인 비교',
    newIssues: '베이스라인 이후 신규',
    fixedIssues: '베이스라인 이후 해결',
    unchangedIssues: '그대로',
    scoreDelta: '점수 변화',
    methodHead: '측정 방법과 읽는 법',
    method: [
      '헤드리스 Chromium이 지정한 뷰포트로 대상 URL을 열며 prefers-reduced-motion: reduce를 에뮬레이션합니다(페이지 안 matchMedia로 확인).',
      '로드 직후 약 1초(샘플 간격 2회) 관찰한 뒤, 페이지를 단계별로 스크롤하고, 상호작용 후보에 포인터를 올려 호버하고, 토글 버튼을 두 번 클릭하고, 미디어 요소를 살펴봅니다.',
      '모션은 두 가지로 측정합니다. Web Animations API(document.getAnimations())와 실제 기하 변화 — 각 트리거 전후의 페이지 좌표·transform 행렬·크기·opacity를 샘플링하므로 스타일시트에 없는 rAF/GSAP/라이브러리 모션도 잡습니다.',
      '판정: reduced-motion은 모든 트레이스에서 위반. 2.3.3(AAA)은 호버·클릭·스크롤로 일어난 모션에서 위반. 2.2.2(A)는 자동으로 시작해 5초를 넘기거나 무한 반복인데 일시정지 수단이 없을 때 위반.',
      '정적 CSS 뷰는 로드된 스타일시트를 CSS 전용 검사기처럼 읽어(prefers-reduced-motion 가드 밖에 선언된 애니메이션) 런타임 결과 옆에 나란히 보여줍니다.',
    ],
    limits:
      '한계: 이 리포트는 보조 자료이지 인증이 아닙니다. 캔버스/WebGL 픽셀, iframe, 닫힌 shadow root, 교차 출처 iframe의 호버, 캔버스 안 영상은 측정하지 않습니다. 깜빡임(2.3.1)은 측정하지 않습니다. 호버와 클릭 단계는 실제 포인터를 움직이므로 스테이징 페이지만 감사하세요. 과금·되돌릴 수 없는 호버/클릭 동작이 있는 페이지에는 쓰지 마세요.',
    attribution: 'Motion X-Ray로 생성 — 실제 Chromium reduced-motion 실행 + 전/차이/후 증거.',
    footerNote: '100% 로컬 분석 · CLI가 아무것도 업로드하지 않음 · motionxray.vercel.app',
    metricMoved: '이동',
    metricTransform: 'transform 변화',
    metricAnimation: '애니메이션',
    metricDuration: '지속 시간',
    metricTrigger: '트리거',
    metricKind: '모션 종류',
    metricArea: '뷰포트 비율',
    metricOp: 'opacity 변화',
    status: '판정',
    allTraces: '모든 트레이스',
    issuesOnly: '발견 항목만',
    yes: '예',
    no: '아니요',
    staticView: '정적 CSS 뷰',
    runtimeView: '런타임 실측',
  },
};

export function criterionShort(id: CriterionId, lang: Lang): string {
  return CRITERION_COPY[lang][id].short;
}

export function wcagUrl(id: CriterionId): string {
  return CRITERION_META[id].url;
}
