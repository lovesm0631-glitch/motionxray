// Motion X-Ray — core public API (browser-safe: bundled into the CLI and the web Report Studio).
export * from './types';
export { analyzeMotion, analyzeTrace, fingerprintFor, isValidReport, toBaselineSnapshot, totalDurationMs, TOOL_VERSION } from './analyze';
export { compareToBaseline, attachBaseline, parseReportJson, evaluateGate, parseFailOn, buildMarkdownReport, issuesToEntries } from './baseline';
export type { GateMode, GateResult } from './baseline';
export {
  CRITERION_COPY,
  STATUS_LABEL,
  REPORT_COPY,
  criterionName,
  criterionLabel,
  kindLabel,
  triggerLabel,
  criterionDetail,
  issueDetail,
  verdictText,
  wcagUrl,
} from './i18n';
export type { Lang, CriterionCopy } from './i18n';
export { buildHtmlReport, buildComparisonHtml, terminalSummary, escapeHtml } from './report';
export type { HtmlReportOptions } from './report';
