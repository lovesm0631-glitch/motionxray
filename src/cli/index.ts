#!/usr/bin/env node
// Motion X-Ray CLI — `npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000`
// Opens the page in real headless Chromium with prefers-reduced-motion: reduce emulated, watches it
// on load, scrolls, hovers, clicks and inspects media, and reports every element that still moves
// with before / pixel-diff / after evidence.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import {
  analyzeMotion,
  attachBaseline,
  buildHtmlReport,
  buildMarkdownReport,
  evaluateGate,
  kindLabel,
  parseFailOn,
  parseReportJson,
  terminalSummary,
  triggerLabel,
  TOOL_VERSION,
  type AnimationInfo,
  type Lang,
  type MotionKind,
  type MotionObservation,
  type MotionPhase,
  type MotionReport,
  type MotionSource,
  type MotionTrigger,
  type RawTrace,
  type Rect,
  type ViewportSpec,
} from '../core/index';
import { VERSION, findChromeExecutable } from './cli-core';
import { PROBE_SOURCE } from './probe';

export { VERSION, findChromeExecutable };

/* ------------------------------- arg parsing ------------------------------- */

export interface CliArgs {
  target: string;
  out: string;
  viewport: ViewportSpec;
  maxTraces: number;
  maxScrollSteps: number;
  maxHover: number;
  maxClick: number;
  phases: MotionPhase[];
  baseline: string | null;
  saveBaseline: string | null;
  failOn: string;
  lang: Lang;
  json: boolean;
  quiet: boolean;
  embed: boolean;
  timeout: number;
  wait: number;
  help: boolean;
  version: boolean;
}

const ALL_PHASES: MotionPhase[] = ['load', 'scroll', 'hover', 'click', 'media'];

export function parseCliArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    target: '',
    out: 'motionxray-out',
    viewport: { id: '1280x800', width: 1280, height: 800 },
    maxTraces: 40,
    maxScrollSteps: 8,
    maxHover: 12,
    maxClick: 4,
    phases: ALL_PHASES.slice(),
    baseline: null,
    saveBaseline: null,
    failOn: 'none',
    lang: 'en',
    json: false,
    quiet: false,
    embed: true,
    timeout: 30000,
    wait: 400,
    help: false,
    version: false,
  };
  const valueFlags = new Set([
    '--out',
    '--viewport',
    '--max-traces',
    '--max-scroll-steps',
    '--max-hover',
    '--max-click',
    '--phases',
    '--baseline',
    '--save-baseline',
    '--fail-on',
    '--lang',
    '--timeout',
    '--wait',
  ]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--version' || a === '-v') args.version = true;
    else if (a === '--json') args.json = true;
    else if (a === '--quiet' || a === '-q') args.quiet = true;
    else if (a === '--no-embed') args.embed = false;
    else if (valueFlags.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${a}`);
      if (a === '--out') args.out = v;
      else if (a === '--viewport') {
        const m = v.match(/^(\d+)(?:x(\d+))?$/i);
        if (!m) throw new Error(`Bad --viewport "${v}" (use 1280x800 or 390x844)`);
        const width = Number(m[1]);
        const height = m[2] ? Number(m[2]) : width >= 1000 ? 800 : 844;
        if (width < 200 || height < 200 || width > 4000 || height > 4000) throw new Error(`--viewport out of range: ${v}`);
        args.viewport = { id: `${width}x${height}`, width, height };
      } else if (a === '--max-traces') {
        const n = parseInt(v, 10);
        if (!Number.isFinite(n) || n < 1) throw new Error(`--max-traces must be a positive integer (got "${v}")`);
        args.maxTraces = Math.min(200, n);
      } else if (a === '--max-scroll-steps') {
        const n = parseInt(v, 10);
        args.maxScrollSteps = Number.isFinite(n) && n >= 0 ? Math.min(40, n) : 8;
      } else if (a === '--max-hover') {
        const n = parseInt(v, 10);
        args.maxHover = Number.isFinite(n) && n >= 0 ? Math.min(60, n) : 12;
      } else if (a === '--max-click') {
        const n = parseInt(v, 10);
        args.maxClick = Number.isFinite(n) && n >= 0 ? Math.min(20, n) : 4;
      } else if (a === '--phases') {
        const list = v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) as MotionPhase[];
        const bad = list.filter((p) => !ALL_PHASES.includes(p));
        if (bad.length) throw new Error(`Unknown --phases entry: ${bad.join(', ')} (use ${ALL_PHASES.join(', ')})`);
        args.phases = ALL_PHASES.filter((p) => list.includes(p));
      } else if (a === '--baseline') args.baseline = v;
      else if (a === '--save-baseline') args.saveBaseline = v;
      else if (a === '--fail-on') args.failOn = v;
      else if (a === '--lang') args.lang = v === 'ko' ? 'ko' : 'en';
      else if (a === '--timeout') args.timeout = Math.max(1000, parseInt(v, 10) || 30000);
      else if (a === '--wait') args.wait = Math.max(0, parseInt(v, 10) || 0);
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!args.target) {
      args.target = a;
    } else {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }
  return args;
}

const HELP = `Motion X-Ray ${VERSION} — prefers-reduced-motion: reduce, measured in a real browser.

Usage
  npx --yes github:lovesm0631-glitch/motionxray <URL | file.html | directory> [options]
  In a cloned repo (after npm install): npx motionxray <URL | file.html | directory> [options]

Options
  --out <dir>               Output directory (default: ./motionxray-out)
  --viewport <WxH>          Viewport to test (default: 1280x800, e.g. 390x844 for mobile)
  --phases <list>           load,scroll,hover,click,media (default: all)
  --max-traces <n>          Maximum motion traces to report (default: 40)
  --max-scroll-steps <n>    Scroll steps through the page (default: 8)
  --max-hover <n>           Hover candidates to try (default: 12)
  --max-click <n>           Toggle controls to click twice (default: 4)
  --baseline <file>         Compare with a previous motionxray.json (new / fixed / unchanged)
  --save-baseline <file>    Also write this run's motionxray.json to a baseline file
  --fail-on <mode>          CI gate: any | critical (2.2.2 / 2.3.3) | new (needs baseline) | none
  --lang <en|ko>            Report language (default: en)
  --json                    Print the full report JSON to stdout
  --quiet                   Less console output
  --no-embed                Do not embed evidence images as data URLs in motionxray.json
  --timeout <ms>            Page navigation timeout (default: 30000)
  --wait <ms>               Extra wait after load before watching (default: 400)

Outputs (in --out)
  motionxray.json           machine-readable report (traces, verdicts, measurements, baseline)
  motionxray.md             PR-comment / job-summary Markdown
  motionxray-report.html    self-contained HTML report (print to PDF from any browser)
  filmstrip.png             labelled filmstrip of every motion trace
  traces/trace-01.png       before | pixel diff | after evidence per trace (+ -before/-after/-diff PNG)

Exit codes: 0 ok · 1 error · 2 CI gate failed

Environment
  MOTIONXRAY_CHROME         Chromium / Chrome executable path (auto-detected from Playwright cache)
`;

/* ------------------------------ local server ------------------------------- */

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

async function startStaticServer(rootDir: string): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(u.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.resolve(rootDir, `.${rel}`);
      if (!file.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('not found');
          return;
        }
        const head = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
        const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range));
        if (range && (range[1] || range[2])) {
          const start = range[1] ? parseInt(range[1], 10) : 0;
          const end = range[2] ? Math.min(parseInt(range[2], 10), data.length - 1) : data.length - 1;
          res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Content-Length': String(end - start + 1) });
          res.end(data.subarray(start, end + 1));
          return;
        }
        res.writeHead(200, { ...head, 'Content-Length': String(data.length) });
        res.end(data);
      });
    } catch {
      res.writeHead(500);
      res.end('error');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { server, port };
}

function resolveTarget(target: string): { kind: 'url' | 'server'; baseUrl?: string; root?: string; entry?: string; missing?: boolean } {
  if (/^https?:\/\//i.test(target)) return { kind: 'url', baseUrl: target };
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) return { kind: 'server', missing: true };
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    let entry = 'index.html';
    if (!fs.existsSync(path.join(abs, entry))) {
      const htmls = fs.readdirSync(abs).filter((f) => /\.html?$/i.test(f)).sort();
      if (!htmls.length) return { kind: 'server', missing: true };
      entry = htmls[0];
    }
    return { kind: 'server', root: abs, entry };
  }
  return { kind: 'server', root: path.dirname(abs), entry: path.basename(abs) };
}

/* ------------------------------ pixel utilities ---------------------------- */

function round(n: number, d = 2): number {
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function cropPng(src: PNG, x: number, y: number, w: number, h: number): PNG {
  const out = new PNG({ width: w, height: h });
  for (let row = 0; row < h; row++) {
    const srcStart = ((y + row) * src.width + x) * 4;
    const dstStart = row * w * 4;
    src.data.copy(out.data, dstStart, srcStart, srcStart + w * 4);
  }
  return out;
}

function resizeFit(src: PNG, maxW: number, maxH: number): PNG {
  const scale = Math.min(maxW / src.width, maxH / src.height);
  if (Math.abs(scale - 1) < 0.02) return src;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / w) * src.width));
      const sy = Math.min(src.height - 1, Math.floor((y / h) * src.height));
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = 255;
    }
  }
  return out;
}

function compositePanels(panels: PNG[], gap = 8, bg = [226, 224, 232]): PNG {
  const maxH = Math.max(...panels.map((p) => p.height));
  const width = panels.reduce((n, p) => n + p.width, 0) + gap * (panels.length + 1);
  const height = maxH + gap * 2;
  const out = new PNG({ width, height });
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bg[0];
    out.data[i + 1] = bg[1];
    out.data[i + 2] = bg[2];
    out.data[i + 3] = 255;
  }
  let x = gap;
  for (const p of panels) {
    const y = gap + Math.floor((maxH - p.height) / 2);
    for (let row = 0; row < p.height; row++) {
      const srcStart = row * p.width * 4;
      const dstStart = ((y + row) * width + x) * 4;
      p.data.copy(out.data, dstStart, srcStart, srcStart + p.width * 4);
    }
    x += p.width + gap;
  }
  return out;
}

function diffHeatmap(cropPre: PNG, mask: Uint8Array, wPx: number, hPx: number): PNG {
  const out = new PNG({ width: wPx, height: hPx });
  for (let y = 0; y < hPx; y++) {
    for (let x = 0; x < wPx; x++) {
      const i = (y * wPx + x) * 4;
      if (mask[y * wPx + x]) {
        out.data[i] = 255;
        out.data[i + 1] = 0;
        out.data[i + 2] = 200;
        out.data[i + 3] = 255;
      } else {
        const g = Math.round((cropPre.data[i] + cropPre.data[i + 1] + cropPre.data[i + 2]) / 3);
        const v = Math.round(180 + g * 0.25);
        out.data[i] = v;
        out.data[i + 1] = v;
        out.data[i + 2] = v;
        out.data[i + 3] = 255;
      }
    }
  }
  return out;
}

function drawOutline(img: PNG, x1: number, y1: number, x2: number, y2: number, col = [15, 118, 110], thick = 2): void {
  const set = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const i = (y * img.width + x) * 4;
    img.data[i] = col[0];
    img.data[i + 1] = col[1];
    img.data[i + 2] = col[2];
    img.data[i + 3] = 255;
  };
  for (let t = 0; t < thick; t++) {
    for (let x = x1; x <= x2; x++) {
      set(x, y1 + t);
      set(x, y2 - t);
    }
    for (let y = y1; y <= y2; y++) {
      set(x1 + t, y);
      set(x2 - t, y);
    }
  }
}

interface Evidence {
  compositeBuf: Buffer;
  beforeBuf: Buffer;
  afterBuf: Buffer;
  diffBuf: Buffer;
  changedPixels: number;
  compositeDataUrl: string;
}

function buildEvidence(shotA: Buffer, shotB: Buffer, rect: Rect, viewport: { width: number; height: number }): Evidence | null {
  let pre: PNG;
  let post: PNG;
  try {
    pre = PNG.sync.read(shotA);
    post = PNG.sync.read(shotB);
  } catch {
    return null;
  }
  const scale = pre.width / viewport.width || 1;
  const pad = 22;
  let cx1 = clamp(Math.floor(rect.x - pad), 0, viewport.width);
  let cy1 = clamp(Math.floor(rect.y - pad), 0, viewport.height);
  let cx2 = clamp(Math.ceil(rect.x + rect.width + pad), 0, viewport.width);
  let cy2 = clamp(Math.ceil(rect.y + rect.height + pad), 0, viewport.height);
  if (rect.width <= 0 || rect.height <= 0 || cx2 - cx1 < 12 || cy2 - cy1 < 12) {
    const midX = clamp(Math.round(rect.x + rect.width / 2), 0, viewport.width);
    const midY = clamp(Math.round(rect.y + rect.height / 2), 0, viewport.height);
    cx1 = clamp(midX - 160, 0, viewport.width);
    cx2 = clamp(midX + 160, 0, viewport.width);
    cy1 = clamp(midY - 90, 0, viewport.height);
    cy2 = clamp(midY + 90, 0, viewport.height);
  }
  // Very wide / tall elements (full-width headings, hero panels) are cropped to a readable window.
  if (cx2 - cx1 > 460) cx2 = cx1 + 460;
  if (cy2 - cy1 > 360) cy2 = cy1 + 360;
  const sx = clamp(Math.round(cx1 * scale), 0, pre.width - 1);
  const sy = clamp(Math.round(cy1 * scale), 0, pre.height - 1);
  const wPx = Math.max(1, Math.min(pre.width - sx, Math.round((cx2 - cx1) * scale)));
  const hPx = Math.max(1, Math.min(pre.height - sy, Math.round((cy2 - cy1) * scale)));
  const cropPre = cropPng(pre, sx, sy, wPx, hPx);
  const cropPost = cropPng(post, sx, sy, wPx, hPx);
  // Outline the element box in the "after" crop.
  const ex1 = clamp(Math.round((rect.x - cx1) * scale), 0, wPx - 1);
  const ey1 = clamp(Math.round((rect.y - cy1) * scale), 0, hPx - 1);
  const ex2 = clamp(Math.round((rect.x + rect.width - cx1) * scale), 0, wPx - 1);
  const ey2 = clamp(Math.round((rect.y + rect.height - cy1) * scale), 0, hPx - 1);
  if (ex2 - ex1 > 3 && ey2 - ey1 > 3) drawOutline(cropPost, ex1, ey1, ex2, ey2);
  const mask = new Uint8Array(wPx * hPx);
  let changed = 0;
  for (let y = 0; y < hPx; y++) {
    for (let x = 0; x < wPx; x++) {
      const i = (y * wPx + x) * 4;
      const dr = Math.abs(cropPre.data[i] - cropPost.data[i]);
      const dg = Math.abs(cropPre.data[i + 1] - cropPost.data[i + 1]);
      const db = Math.abs(cropPre.data[i + 2] - cropPost.data[i + 2]);
      if (Math.max(dr, dg, db) > 24) {
        changed++;
        mask[y * wPx + x] = 1;
      }
    }
  }
  const heat = diffHeatmap(cropPre, mask, wPx, hPx);
  const composite = compositePanels([resizeFit(cropPre, 320, 180), resizeFit(heat, 320, 180), resizeFit(cropPost, 320, 180)]);
  const compositeBuf = PNG.sync.write(composite);
  return {
    compositeBuf,
    beforeBuf: PNG.sync.write(cropPre),
    afterBuf: PNG.sync.write(cropPost),
    diffBuf: PNG.sync.write(heat),
    changedPixels: changed,
    compositeDataUrl: 'data:image/png;base64,' + compositeBuf.toString('base64'),
  };
}

function escapeHtmlCli(s: any): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function filmstripHtml(report: MotionReport, dataUrls: Map<number, string>, lang: Lang): string {
  const ko = lang === 'ko';
  const colorFor = (s: string) => (s === 'fail' ? '#C42B1C' : s === 'warn' ? '#8A5300' : '#0E700E');
  const softFor = (s: string) => (s === 'fail' ? '#FDE7E9' : s === 'warn' ? '#FFF4CE' : '#E8F5E8');
  const cells = report.traces
    .slice(0, 12)
    .map((t) => {
      const img = dataUrls.get(t.index);
      if (!img) return '';
      const st = t.status === 'fail' ? (ko ? '위반' : 'FAIL') : t.status === 'warn' ? (ko ? '주의' : 'WARN') : ko ? '통과' : 'PASS';
      const bits: string[] = [];
      if (t.criteria['2.3.3'].status === 'fail') bits.push('2.3.3');
      if (t.criteria['2.2.2'].status === 'fail') bits.push('2.2.2');
      return `<figure class="cell" style="border-color:${colorFor(t.status)}">
        <img src="${img}" alt="">
        <figcaption><b>#${String(t.index).padStart(2, '0')}</b> <span class="tag">&lt;${escapeHtmlCli(t.tag)}&gt;</span> <span class="nm">${escapeHtmlCli((t.name || t.selector).slice(0, 34))}</span><span class="st" style="background:${softFor(t.status)};color:${colorFor(t.status)}">${st}${bits.length ? ' · ' + bits.join(' ') : ''}</span></figcaption>
      </figure>`;
    })
    .join('');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;padding:18px;background:#f6f5f9;font-family:'Segoe UI',Pretendard,-apple-system,'Apple SD Gothic Neo',sans-serif;color:#17161a}
    .head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 12px}
    .head h1{font-size:17px;margin:0;letter-spacing:-.02em}.head span{font-size:12px;color:#6c6b75;font-weight:700}
    .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    .cell{margin:0;background:#fff;border:1px solid #e2e0e8;border-top:4px solid;border-radius:9px;overflow:hidden}
    .cell img{display:block;width:100%;height:auto;background:#fff}
    figcaption{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;padding:6px 8px;font-size:10.5px;border-top:1px solid #eceaf0;line-height:1.25}
    .cell b{font-variant-numeric:tabular-nums}.tag{font-family:Consolas,monospace;color:#4b4a52}.nm{flex:1;min-width:0;color:#4b4a52;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .st{padding:1px 6px;border-radius:999px;font-weight:800;font-size:9.5px;white-space:nowrap}
    </style></head><body>
    <div class="head"><h1>Motion X-Ray — ${ko ? 'reduced-motion 모션 트레이스 필름스트립' : 'motion traces under prefers-reduced-motion: reduce'}</h1><span>${escapeHtmlCli(report.viewport.width + '×' + report.viewport.height)} · ${report.summary.score}/100</span></div>
    <div class="grid">${cells}</div></body></html>`;
}

/* ------------------------------ trace building ----------------------------- */

const NON_SPATIAL = /^(color|background-color|background-image|border.*color|outline-color|box-shadow|text-decoration.*|fill|stroke|opacity|filter|caret-color|accent-color|column-rule-color|text-shadow)$/i;

function isSpatialTransition(name: string | null | undefined): boolean {
  if (!name) return true;
  const parts = String(name).split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return true;
  return parts.some((p) => !NON_SPATIAL.test(p));
}

interface ProbeAnimation {
  selector: string;
  pseudo: string | null;
  tag: string;
  role: string | null;
  name: string;
  html: string;
  rect: Rect;
  scroll: { x: number; y: number };
  viewport: { width: number; height: number };
  animation: AnimationInfo & { ctor: string; currentTime: number | null };
}

interface ProbeMotion {
  selector: string;
  tag: string;
  role: string | null;
  name: string;
  html: string;
  rect: Rect;
  viewport: { width: number; height: number };
  scroll: { x: number; y: number };
  inViewport: boolean;
  position: string;
  anchored: boolean;
  transformBefore: string;
  transformAfter: string;
  opacityBefore: string;
  opacityAfter: string;
  transformDelta: number;
  movedPx: number;
  sizeDelta: number;
  opacityDelta: number;
  areaShare: number;
  computedAnim: Record<string, string>;
}

interface ProbeDiff {
  motions: ProbeMotion[];
  animations: ProbeAnimation[];
  dt: number;
}

interface Agg {
  phase: MotionPhase;
  trigger: MotionTrigger;
  kind: MotionKind;
  source: MotionSource;
  selector: string;
  tag: string;
  role: string | null;
  name: string;
  html: string;
  rect: Rect;
  viewport: { width: number; height: number };
  scroll: { x: number; y: number };
  animation: (AnimationInfo & { ctor?: string }) | null;
  computed: Record<string, string>;
  transformBefore: string;
  transformAfter: string;
  opacityBefore: string;
  opacityAfter: string;
  transformDelta: number;
  movedPx: number;
  sizeDelta: number;
  opacityDelta: number;
  observedMs: number;
  movingFrames: number;
  areaShare: number;
  durationEstMs: number | null;
  notes: string[];
  shotA?: Buffer;
  shotB?: Buffer;
  hasShots: boolean;
}

const KIND_RANK: Record<string, number> = {
  'css-animation': 5,
  'waapi-animation': 4,
  'css-transition': 3,
  'parallax': 2,
  'js-transform': 1,
  'js-raf-loop': 0,
};

function pickAnimation(selector: string, animations: ProbeAnimation[]): { info: AnimationInfo; ctor: string } | null {
  const list = animations.filter((a) => a.selector === selector && !a.pseudo);
  const css = list.find((a) => a.animation.ctor === 'CSSAnimation');
  if (css) return { info: css.animation, ctor: 'CSSAnimation' };
  const trans = list.find((a) => a.animation.ctor === 'CSSTransition' && isSpatialTransition(a.animation.name));
  if (trans) return { info: trans.animation, ctor: 'CSSTransition' };
  const waapi = list.find((a) => a.animation.ctor !== 'CSSAnimation' && a.animation.ctor !== 'CSSTransition');
  if (waapi) return { info: waapi.animation, ctor: waapi.animation.ctor || 'Animation' };
  return null;
}

function cleanAnimation(a: AnimationInfo & { ctor?: string; currentTime?: number | null }): AnimationInfo {
  return {
    name: a.name,
    source: a.source,
    durationMs: a.durationMs,
    iterations: a.iterations,
    infinite: a.infinite,
    delayMs: a.delayMs,
    easing: a.easing,
    playState: a.playState,
  };
}

function computedSnapshot(m: ProbeMotion, anim: AnimationInfo | null): Record<string, string> {
  const out: Record<string, string> = {
    transform: m.transformAfter,
    opacity: m.opacityAfter,
  };
  if (m.computedAnim?.animationName && m.computedAnim.animationName !== 'none') out.animationName = m.computedAnim.animationName;
  if (m.computedAnim?.animationDuration) out.animationDuration = m.computedAnim.animationDuration;
  if (m.computedAnim?.transitionDuration && m.computedAnim.transitionDuration !== '0s') out.transitionDuration = m.computedAnim.transitionDuration;
  if (m.computedAnim?.transitionProperty && m.computedAnim.transitionProperty !== 'all') out.transitionProperty = m.computedAnim.transitionProperty;
  if (m.computedAnim?.willChange && m.computedAnim.willChange !== 'auto') out.willChange = m.computedAnim.willChange;
  if (anim) out.motionSource = `${anim.name} (${anim.source})`;
  return out;
}

function estimateDuration(anim: AnimationInfo | null, continuous: boolean, observedMs: number): number | null {
  if (anim) {
    if (anim.infinite) return null;
    if (anim.durationMs != null) {
      const iters = anim.iterations == null ? 1 : anim.iterations;
      return round(anim.durationMs * iters + (anim.delayMs || 0), 0);
    }
  }
  return continuous ? null : round(observedMs, 0);
}

/* ----------------------------------- main ---------------------------------- */

export interface RunResult {
  exitCode: number;
  report?: MotionReport;
  outDir?: string;
  files?: string[];
  gate?: { passed: boolean; mode: string; message: string } | null;
}

export async function runCli(argv: string[], log: (s: string) => void = console.log): Promise<RunResult> {
  const args = parseCliArgs(argv);
  if (args.help) {
    log(HELP);
    return { exitCode: 0 };
  }
  if (args.version) {
    log(VERSION);
    return { exitCode: 0 };
  }
  if (!args.target) throw new Error('No target given. Usage: npx --yes github:lovesm0631-glitch/motionxray <URL | file.html | directory> [options] (see --help)');
  const gateMode = parseFailOn(args.failOn);
  const startedAt = Date.now();

  const resolved = resolveTarget(args.target);
  if (resolved.missing) throw new Error(`Target not found: ${args.target}`);
  let server: http.Server | null = null;
  let baseUrl = resolved.baseUrl || '';
  if (resolved.kind === 'server') {
    const s = await startStaticServer(resolved.root!);
    server = s.server;
    baseUrl = `http://127.0.0.1:${s.port}/${encodeURIComponent(resolved.entry || 'index.html').replace(/%2F/g, '/')}`;
  }

  const execPath = findChromeExecutable();
  if (!execPath) throw new Error('Chromium was not found. Run `npx playwright install chromium` or set MOTIONXRAY_CHROME to a Chromium/Chrome executable path.');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    headless: true,
    executablePath: execPath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });

  const warnings: string[] = [];
  const agg = new Map<string, Agg>();
  const stats = {
    elementsScanned: 0,
    animationsSeen: 0,
    rafCallbacks: 0,
    rafPerSec: 0,
    scrollSteps: 0,
    hoverCandidates: 0,
    clickCandidates: 0,
    videos: 0,
    gifs: 0,
    marquees: 0,
    svgAnimations: 0,
    durationMs: 0,
    jsQueriesReducedMotion: false,
    pauseControl: false,
  };
  const seenAnimKeys = new Set<string>();

  try {
    const context = await browser.newContext({
      viewport: { width: args.viewport.width, height: args.viewport.height },
      deviceScaleFactor: 1,
      locale: 'en-US',
      reducedMotion: 'reduce',
    });
    await context.addInitScript({ content: PROBE_SOURCE });
    const page = await context.newPage();
    page.setDefaultTimeout(args.timeout);
    page.on('pageerror', (e: any) => warnings.push(`Page script error: ${e && e.message ? e.message : e}`));
    page.on('dialog', (d: any) => d.dismiss().catch(() => undefined));

    await page.goto(baseUrl, { waitUntil: 'load', timeout: args.timeout });
    try {
      await page.waitForLoadState('networkidle', { timeout: 2500 });
    } catch {
      /* long-polling pages never go idle */
    }
    await page.waitForTimeout(args.wait);
    const pageTitle: string = await page.title().catch(() => '');
    const userAgent: string = await page.evaluate(() => navigator.userAgent).catch(() => '');
    const dpr: number = await page.evaluate(() => window.devicePixelRatio || 1).catch(() => 1);
    const matchMediaReduced: boolean = await page.evaluate(() => (window as any).__mx.reduceMatches).catch(() => false);

    const recordDiff = (
      d: ProbeDiff,
      phase: MotionPhase,
      trigger: MotionTrigger,
      kindHint: MotionKind | null,
      shotA: Buffer | null,
      shotB: Buffer | null,
      filter?: (m: ProbeMotion, pick: { info: AnimationInfo; ctor: string } | null) => boolean,
      extraAnimations: ProbeAnimation[] = []
    ): number => {
      let count = 0;
      const allAnims = [...(d.animations || []), ...extraAnimations];
      for (const a of allAnims) {
        const key = `${a.selector}|${a.animation.ctor}|${a.animation.name}`;
        if (!seenAnimKeys.has(key)) {
          seenAnimKeys.add(key);
          stats.animationsSeen++;
        }
      }
      for (const m of d.motions || []) {
        const pick = pickAnimation(m.selector, allAnims);
        if (filter && !filter(m, pick)) continue;
        // One element is reported once — in the first phase where its motion was observed.
        let seenInOtherPhase = false;
        for (const v of agg.values()) {
          if (v.selector === m.selector && v.phase !== phase) {
            seenInOtherPhase = true;
            break;
          }
        }
        if (seenInOtherPhase) continue;
        let kind: MotionKind;
        let source: MotionSource;
        let anim: AnimationInfo | null = null;
        if (kindHint === 'parallax') {
          // The element's page-coordinates shifted while the page scrolled → parallax / scroll-linked motion.
          kind = 'parallax';
          source = 'scroll';
          if (pick && pick.ctor === 'CSSAnimation') {
            anim = cleanAnimation(pick.info);
            kind = 'css-animation';
            source = 'css';
          }
        } else if (pick) {
          anim = cleanAnimation(pick.info);
          if (pick.ctor === 'CSSAnimation') {
            kind = 'css-animation';
            source = 'css';
          } else if (pick.ctor === 'CSSTransition') {
            kind = 'css-transition';
            source = 'css';
          } else {
            kind = 'waapi-animation';
            source = 'waapi';
          }
        } else {
          kind = 'js-transform';
          source = 'js';
        }
        count++;
        const key = `${phase}|${m.selector}`;
        const existing = agg.get(key);
        if (existing) {
          existing.movingFrames += 1;
          existing.observedMs += d.dt || 0;
          existing.movedPx = Math.max(existing.movedPx, m.movedPx);
          existing.transformDelta = Math.max(existing.transformDelta, m.transformDelta);
          existing.sizeDelta = Math.max(existing.sizeDelta, m.sizeDelta);
          existing.opacityDelta = Math.max(existing.opacityDelta, m.opacityDelta);
          existing.transformAfter = m.transformAfter;
          existing.opacityAfter = m.opacityAfter;
          // Keep the first sighting's rect/scroll so they always match the stored evidence shots.
          existing.areaShare = m.areaShare;
          if (!existing.animation && anim) existing.animation = anim;
          if (anim) existing.computed = computedSnapshot(m, existing.animation);
          if ((KIND_RANK[kind] || 0) > (KIND_RANK[existing.kind] || 0)) {
            existing.kind = kind;
            existing.source = source;
            if (anim) existing.animation = anim;
          }
          continue;
        }
        agg.set(key, {
          phase,
          trigger,
          kind,
          source,
          selector: m.selector,
          tag: m.tag,
          role: m.role || null,
          name: m.name,
          html: m.html,
          rect: m.rect,
          viewport: m.viewport,
          scroll: m.scroll,
          animation: anim,
          computed: computedSnapshot(m, anim),
          transformBefore: m.transformBefore,
          transformAfter: m.transformAfter,
          opacityBefore: m.opacityBefore,
          opacityAfter: m.opacityAfter,
          transformDelta: m.transformDelta,
          movedPx: m.movedPx,
          sizeDelta: m.sizeDelta,
          opacityDelta: m.opacityDelta,
          observedMs: d.dt || 0,
          movingFrames: 1,
          areaShare: m.areaShare,
          durationEstMs: null,
          notes: [],
          shotA: shotA || undefined,
          shotB: shotB || undefined,
          hasShots: !!(shotA && shotB),
        });
      }
      return count;
    };

    const addSynthetic = (partial: Partial<Agg> & { phase: MotionPhase; trigger: MotionTrigger; kind: MotionKind; source: MotionSource; selector: string; tag: string; name: string }) => {
      const key = `${partial.phase}|${partial.selector}|${partial.kind}`;
      if (agg.has(key)) return;
      const rect = partial.rect || { x: 0, y: 0, width: args.viewport.width, height: args.viewport.height };
      agg.set(key, {
        phase: partial.phase,
        trigger: partial.trigger,
        kind: partial.kind,
        source: partial.source,
        selector: partial.selector,
        tag: partial.tag,
        role: null,
        name: partial.name,
        html: partial.html || '',
        rect,
        viewport: { width: args.viewport.width, height: args.viewport.height },
        scroll: partial.scroll || { x: 0, y: 0 },
        animation: partial.animation || null,
        computed: partial.computed || {},
        transformBefore: partial.transformBefore || 'none',
        transformAfter: partial.transformAfter || 'none',
        opacityBefore: '1',
        opacityAfter: '1',
        transformDelta: partial.transformDelta || 0,
        movedPx: partial.movedPx || 0,
        sizeDelta: 0,
        opacityDelta: 0,
        observedMs: partial.observedMs || 0,
        movingFrames: partial.movingFrames || 1,
        areaShare: partial.areaShare || round((rect.width * rect.height) / (args.viewport.width * args.viewport.height), 4),
        durationEstMs: partial.durationEstMs === undefined ? null : partial.durationEstMs,
        notes: partial.notes || [],
        shotA: partial.shotA,
        shotB: partial.shotB,
        hasShots: !!(partial.shotA && partial.shotB),
      });
    };

    const shot = async (): Promise<Buffer> => page.screenshot({ type: 'png', caret: 'hide' });

    /* ------------------------------- load phase ------------------------------ */
    if (args.phases.includes('load')) {
      const raf0 = await page.evaluate(() => (window as any).__mx.rafStats());
      stats.elementsScanned = await page.evaluate(() => (window as any).__mx.snapshot());
      const shotA = await shot();
      await page.waitForTimeout(260);
      const d1: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
      const shotB = await shot();
      await page.waitForTimeout(220);
      const d2: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
      const raf1 = await page.evaluate(() => (window as any).__mx.rafStats());
      stats.rafPerSec = Math.max(stats.rafPerSec, raf1.rafPerSec || 0);
      stats.rafCallbacks = raf1.rafCount || 0;
      recordDiff(d1, 'load', 'auto', null, shotA, shotB);
      recordDiff(d2, 'load', 'auto', null, shotB, shotB);
      stats.animationsSeen = Math.max(stats.animationsSeen, seenAnimKeys.size);
      stats.jsQueriesReducedMotion = (raf1.mqCalls || 0) > 0;
      // Hot requestAnimationFrame loop with no moved DOM element → canvas / WebGL / off-DOM loop.
      const loadCount = [...agg.values()].filter((a) => a.phase === 'load' && a.kind !== 'js-raf-loop').length;
      if ((raf1.rafPerSec || 0) >= 30 && loadCount === 0) {
        addSynthetic({
          phase: 'load',
          trigger: 'auto',
          kind: 'js-raf-loop',
          source: 'js',
          selector: 'html',
          tag: 'html',
          name: `requestAnimationFrame loop (~${Math.round(raf1.rafPerSec)} callbacks/s)`,
          html: '<html> — no DOM element moved; motion is likely drawn in canvas / WebGL or off-DOM',
          rect: { x: 0, y: Math.round(args.viewport.height * 0.25), width: args.viewport.width, height: Math.round(args.viewport.height * 0.5) },
          shotA,
          shotB,
          observedMs: 480,
          movingFrames: 2,
          notes: [`rAF callbacks per second: ${raf1.rafPerSec}`],
        });
      }
      if ((raf1.animEvents || 0) > 0 && loadCount === 0) {
        warnings.push(`CSS animationstart fired ${raf1.animEvents} time(s) but no moving element was sampled — try a longer --wait or --phases load.`);
      }
    }

    /* ------------------------------ scroll phase ----------------------------- */
    if (args.phases.includes('scroll')) {
      const sInfo: any = await page.evaluate(() => (window as any).__mx.scrollInfo());
      if (sInfo.scrollBehaviorHtml === 'smooth' || sInfo.scrollBehaviorBody === 'smooth') {
        const el = sInfo.scrollBehaviorHtml === 'smooth' ? 'html' : 'body';
        addSynthetic({
          phase: 'scroll',
          trigger: 'scroll',
          kind: 'smooth-scroll',
          source: 'css',
          selector: el,
          tag: el,
          name: 'scroll-behavior: smooth',
          computed: { scrollBehavior: 'smooth' },
          rect: { x: Math.round(args.viewport.width * 0.15), y: Math.round(args.viewport.height * 0.3), width: Math.round(args.viewport.width * 0.7), height: Math.round(args.viewport.height * 0.4) },
        });
      }
      const total = Math.max(0, sInfo.scrollHeight - sInfo.innerHeight);
      const stepPx = Math.max(120, Math.round(sInfo.innerHeight * 0.7));
      const steps = total <= 20 ? (total > 0 ? 1 : 0) : args.maxScrollSteps > 0 ? Math.min(args.maxScrollSteps, Math.max(1, Math.ceil(total / stepPx))) : 0;
      stats.scrollSteps = steps;
      const scrollPositions: number[] = [];
      for (let s = 1; s <= steps; s++) scrollPositions.push(Math.round((total * s) / steps));
      for (const y of scrollPositions) {
        await page.evaluate(() => (window as any).__mx.snapshot());
        const shotPre = await shot();
        await page.evaluate((top: number) => window.scrollTo({ top, left: 0, behavior: 'instant' as any }), y);
        await page.waitForTimeout(130);
        const dn: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        const shotPost1 = await shot();
        await page.waitForTimeout(220);
        const dn2: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        const shotPost2 = await shot();
        // Elements that moved in dn2 are scroll-triggered animations (reveals). Elements that only
        // shifted their page-coordinates while scrolling (and stopped) are parallax / scroll-linked.
        const dn2Sel = new Set((dn2.motions || []).map((m) => m.selector));
        recordDiff(dn2, 'scroll', 'scroll', null, shotPost1, shotPost2, (m) => !m.anchored);
        recordDiff(
          dn,
          'scroll',
          'scroll',
          'parallax',
          shotPre,
          shotPost1,
          (m, pick) => !dn2Sel.has(m.selector) && !m.anchored && !pick
        );
      }
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' as any }));
      await page.waitForTimeout(120);
    }

    /* ------------------------------ hover phase ------------------------------ */
    if (args.phases.includes('hover') && args.maxHover > 0) {
      const cands: { selector: string; tag: string; name: string }[] = await page.evaluate((max: number) => (window as any).__mx.hoverCandidates(max), args.maxHover);
      stats.hoverCandidates = cands.length;
      for (const c of cands) {
        const pos: any = await page.evaluate((sel: string) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as any });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
        }, c.selector);
        if (!pos) continue;
        if (pos.x < 1 || pos.y < 1 || pos.x > args.viewport.width - 1 || pos.y > args.viewport.height - 1) continue;
        await page.waitForTimeout(70);
        await page.evaluate(() => (window as any).__mx.snapshot());
        const shotA = await shot();
        await page.mouse.move(pos.x, pos.y);
        await page.waitForTimeout(170);
        const d1: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        const shotB = await shot();
        await page.waitForTimeout(140);
        const d2: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        recordDiff(d1, 'hover', 'hover', null, shotA, shotB);
        recordDiff(d2, 'hover', 'hover', null, shotB, shotB, undefined, d1.animations || []);
        await page.mouse.move(1, 1);
        await page.waitForTimeout(80);
      }
    }

    /* ------------------------------ click phase ------------------------------ */
    if (args.phases.includes('click') && args.maxClick > 0) {
      const urlBefore = page.url();
      const cands: { selector: string; tag: string; name: string }[] = await page.evaluate((max: number) => (window as any).__mx.clickCandidates(max), args.maxClick);
      stats.clickCandidates = cands.length;
      for (const c of cands) {
        if (page.url() !== urlBefore) {
          warnings.push('Page navigated during the click phase; remaining toggles were skipped.');
          break;
        }
        const pos: any = await page.evaluate((sel: string) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as any });
          const r = el.getBoundingClientRect();
          const helpers = (window as any).__mx._helpers;
          const inside: string[] = [];
          const nodes = [el].concat(Array.prototype.slice.call(el.querySelectorAll('*'), 0, 40));
          for (let i = 0; i < nodes.length; i++) inside.push(helpers.cssPath(nodes[i]));
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, inside };
        }, c.selector);
        if (!pos) continue;
        if (pos.x < 1 || pos.y < 1 || pos.x > args.viewport.width - 1 || pos.y > args.viewport.height - 1) continue;
        await page.waitForTimeout(70);
        await page.evaluate(() => (window as any).__mx.snapshot());
        const shotA = await shot();
        await page.mouse.click(pos.x, pos.y);
        await page.waitForTimeout(200);
        const d1: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        const shotB = await shot();
        await page.waitForTimeout(140);
        const d2: ProbeDiff = await page.evaluate(() => (window as any).__mx.diff());
        const insideSet = new Set<string>(pos.inside || []);
        const clickFilter = (m: ProbeMotion, pick: { info: AnimationInfo; ctor: string } | null) => !!pick || insideSet.has(m.selector);
        if (process.env.MX_DEBUG) {
          console.error('[mx:click]', c.selector, 'animations:', (d1.animations || []).map((a) => `${a.selector}|${a.animation.ctor}|${a.animation.name}`).join(' ; '));
          console.error('[mx:click] motions d1:', (d1.motions || []).map((m) => `${m.selector} moved=${m.movedPx} td=${m.transformDelta}`).join(' ; '));
          console.error('[mx:click] motions d2:', (d2.motions || []).map((m) => `${m.selector} moved=${m.movedPx} td=${m.transformDelta}`).join(' ; '));
        }
        recordDiff(d1, 'click', 'click', null, shotA, shotB, clickFilter);
        recordDiff(d2, 'click', 'click', null, shotB, shotB, clickFilter, d1.animations || []);
        // Restore the toggled state by clicking the same spot again.
        if (page.url() === urlBefore) {
          await page.mouse.click(pos.x, pos.y);
          await page.waitForTimeout(120);
        }
      }
    }

    /* ------------------------------ media phase ------------------------------ */
    if (args.phases.includes('media')) {
      const media: any = await page.evaluate(() => (window as any).__mx.probeMedia());
      stats.videos = (media.videos || []).length;
      stats.gifs = (media.gifs || []).length;
      stats.marquees = (media.marquees || []).length;
      stats.svgAnimations = (media.smil || []).length;

      const focusEl = async (sel: string) => {
        return page.evaluate((s: string) => {
          const el = document.querySelector(s);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as any });
          const r = el.getBoundingClientRect();
          return { rect: { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 }, scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) }, vw: window.innerWidth, vh: window.innerHeight };
        }, sel);
      };

      for (const v of media.videos || []) {
        if (v.paused || !v.autoplay) continue;
        const info: any = await focusEl(v.selector);
        if (!info) continue;
        await page.waitForTimeout(60);
        const t0: number = await page.evaluate((s: string) => {
          const el: any = document.querySelector(s);
          return el ? el.currentTime : -1;
        }, v.selector);
        const shotA = await shot();
        await page.waitForTimeout(340);
        const t1: number = await page.evaluate((s: string) => {
          const el: any = document.querySelector(s);
          return el ? el.currentTime : -1;
        }, v.selector);
        const shotB = await shot();
        if (t1 > t0 + 0.03) {
          const durMs = v.duration != null ? round(v.duration * 1000, 0) : null;
          addSynthetic({
            phase: 'media',
            trigger: 'auto',
            kind: 'autoplay-video',
            source: 'media',
            selector: v.selector,
            tag: 'video',
            name: v.name || 'autoplay video',
            html: v.html,
            rect: info.rect,
            scroll: info.scroll,
            animation: { name: 'video', source: 'media', durationMs: durMs, iterations: null, infinite: !!v.loop, delayMs: 0, easing: null, playState: 'running' },
            computed: { autoplay: String(!!v.autoplay), muted: String(!!v.muted), loop: String(!!v.loop), paused: String(!!v.paused) },
            durationEstMs: v.loop ? null : durMs,
            observedMs: 340,
            movingFrames: 2,
            shotA,
            shotB,
            notes: [`currentTime ${t0.toFixed(2)}s → ${t1.toFixed(2)}s while prefers-reduced-motion: reduce`],
          });
        }
      }
      for (const a of media.audios || []) {
        if (a.paused || !a.autoplay) continue;
        const info: any = await focusEl(a.selector);
        if (!info) continue;
        const shotA = await shot();
        await page.waitForTimeout(300);
        const shotB = await shot();
        addSynthetic({
          phase: 'media',
          trigger: 'auto',
          kind: 'autoplay-audio',
          source: 'media',
          selector: a.selector,
          tag: 'audio',
          name: a.name || 'autoplay audio',
          html: a.html,
          rect: info.rect,
          scroll: info.scroll,
          animation: { name: 'audio', source: 'media', durationMs: a.duration != null ? round(a.duration * 1000, 0) : null, iterations: null, infinite: !!a.loop, delayMs: 0, easing: null, playState: 'running' },
          durationEstMs: a.duration != null ? round(a.duration * 1000, 0) : null,
          shotA,
          shotB,
        });
      }
      for (const m of media.marquees || []) {
        const info: any = await focusEl(m.selector);
        if (!info) continue;
        const shotA = await shot();
        await page.waitForTimeout(260);
        const shotB = await shot();
        addSynthetic({
          phase: 'media',
          trigger: 'auto',
          kind: 'marquee',
          source: 'dom',
          selector: m.selector,
          tag: 'marquee',
          name: m.name || 'marquee',
          html: m.html,
          rect: info.rect,
          scroll: info.scroll,
          shotA,
          shotB,
          observedMs: 260,
          movingFrames: 2,
        });
      }
      for (const s of media.smil || []) {
        const info: any = await focusEl(s.selector);
        if (!info) continue;
        const shotA = await shot();
        await page.waitForTimeout(260);
        const shotB = await shot();
        addSynthetic({
          phase: 'media',
          trigger: 'auto',
          kind: 'svg-smil',
          source: 'smil',
          selector: s.selector,
          tag: s.tag,
          name: s.name || 'SVG animation',
          html: s.html,
          rect: info.rect,
          scroll: info.scroll,
          shotA,
          shotB,
          observedMs: 260,
          movingFrames: 2,
        });
      }
      for (const g of media.gifs || []) {
        const info: any = await focusEl(g.selector);
        if (!info) continue;
        const shotA = await shot();
        await page.waitForTimeout(300);
        const shotB = await shot();
        addSynthetic({
          phase: 'media',
          trigger: 'auto',
          kind: 'animated-gif',
          source: 'media',
          selector: g.selector,
          tag: 'img',
          name: g.name || g.src || 'animated GIF',
          html: g.html,
          rect: info.rect,
          scroll: info.scroll,
          animation: { name: 'gif', source: 'media', durationMs: null, iterations: null, infinite: true, delayMs: 0, easing: null, playState: 'running' },
          computed: { frames: String(g.frames) },
          shotA,
          shotB,
          observedMs: 300,
          movingFrames: 2,
          notes: [`${g.frames > 0 ? g.frames + ' frames' : 'frame count unknown'}`],
        });
      }
    }

    stats.pauseControl = await page.evaluate(() => (window as any).__mx.pauseControl()).catch(() => false);
    const staticScan: any = await page.evaluate(() => (window as any).__mx.scanStatic()).catch(() => ({ keyframes: 0, ungatedAnimations: 0, reduceBlocks: 0, verdict: 'pass', sheetsRead: 0, sheetsSkipped: 0 }));
    stats.durationMs = Date.now() - startedAt;

    /* ------------------------------ build traces ----------------------------- */
    const phaseOrder: MotionPhase[] = ['load', 'scroll', 'hover', 'click', 'media'];
    const aggs = [...agg.values()].sort((a, b) => phaseOrder.indexOf(a.phase) - phaseOrder.indexOf(b.phase));
    const traces: RawTrace[] = [];
    const evidenceByIndex = new Map<number, Evidence>();
    for (const a of aggs) {
      if (traces.length >= args.maxTraces) break;
      const idx = traces.length + 1;
      const continuous = a.movingFrames >= 2 && (a.observedMs >= 300 || a.kind === 'js-raf-loop' || a.kind === 'marquee' || a.kind === 'animated-gif' || a.kind === 'autoplay-video' || a.kind === 'svg-smil' || a.kind === 'autoplay-audio');
      const durationEstMs = a.durationEstMs != null ? a.durationEstMs : estimateDuration(a.animation, continuous, a.observedMs);
      const trace: RawTrace = {
        index: idx,
        phase: a.phase,
        trigger: a.trigger,
        kind: a.kind,
        source: a.source,
        selector: a.selector,
        tag: a.tag,
        role: a.role,
        name: a.name,
        html: a.html,
        rect: a.rect,
        viewport: a.viewport,
        scroll: a.scroll,
        animation: a.animation ? cleanAnimation(a.animation) : null,
        computed: a.computed,
        change: {
          transformBefore: a.transformBefore,
          transformAfter: a.transformAfter,
          opacityBefore: a.opacityBefore,
          opacityAfter: a.opacityAfter,
          transformDelta: round(a.transformDelta, 4),
          movedPx: round(a.movedPx, 2),
          sizeDelta: round(a.sizeDelta, 2),
          opacityDelta: round(a.opacityDelta, 3),
          observedMs: round(a.observedMs, 0),
          movingFrames: a.movingFrames,
          continuous,
        },
        areaShare: a.areaShare,
        durationEstMs,
        notes: a.notes,
      };
      if (a.hasShots && a.shotA && a.shotB && a.shotA.length && a.shotB.length) {
        const ev = buildEvidence(a.shotA, a.shotB, a.rect, a.viewport);
        if (ev) {
          evidenceByIndex.set(idx, ev);
          trace.images = { composite: args.embed ? ev.compositeDataUrl : `traces/trace-${String(idx).padStart(2, '0')}.png` };
        }
      }
      traces.push(trace);
    }
    if (aggs.length > traces.length) warnings.push(`Capped at --max-traces ${args.maxTraces} (${aggs.length} motion traces observed).`);

    const generatedAt = new Date().toISOString();
    const observation: MotionObservation = {
      version: 1,
      meta: {
        url: baseUrl,
        title: pageTitle,
        generatedAt,
        viewport: args.viewport,
        devicePixelRatio: dpr,
        reducedMotionEmulated: true,
        matchMediaReduced,
        phases: args.phases,
        userAgent,
      },
      traces,
      staticScan: {
        keyframes: staticScan.keyframes || 0,
        ungatedAnimations: staticScan.ungatedAnimations || 0,
        reduceBlocks: staticScan.reduceBlocks || 0,
        verdict: staticScan.verdict === 'issues' ? 'issues' : 'pass',
        sheetsRead: staticScan.sheetsRead || 0,
        sheetsSkipped: staticScan.sheetsSkipped || 0,
      },
      stats: { ...stats, durationMs: Date.now() - startedAt },
      warnings,
    };

    let report: MotionReport = analyzeMotion(observation, { version: VERSION || TOOL_VERSION, target: args.target });
    report.warnings = warnings;

    if (args.baseline) {
      const bpath = path.resolve(args.baseline);
      if (!fs.existsSync(bpath)) throw new Error(`Baseline file not found: ${args.baseline}`);
      const baselineReport = parseReportJson(fs.readFileSync(bpath, 'utf8'));
      report = attachBaseline(report, baselineReport);
    }

    /* --------------------------------- writes -------------------------------- */
    const outDir = path.resolve(args.out);
    const tracesDir = path.join(outDir, 'traces');
    fs.mkdirSync(tracesDir, { recursive: true });
    const files: string[] = [];
    for (const trace of traces) {
      const ev = evidenceByIndex.get(trace.index);
      if (!ev) continue;
      const base = `trace-${String(trace.index).padStart(2, '0')}`;
      fs.writeFileSync(path.join(tracesDir, `${base}.png`), ev.compositeBuf);
      fs.writeFileSync(path.join(tracesDir, `${base}-before.png`), ev.beforeBuf);
      fs.writeFileSync(path.join(tracesDir, `${base}-after.png`), ev.afterBuf);
      fs.writeFileSync(path.join(tracesDir, `${base}-diff.png`), ev.diffBuf);
      if (!args.embed) {
        trace.images = { composite: `traces/${base}.png`, before: `traces/${base}-before.png`, after: `traces/${base}-after.png`, diff: `traces/${base}-diff.png` };
      }
      files.push(path.join(tracesDir, `${base}.png`));
    }

    // Filmstrip (labelled PNG rendered by the same Chromium).
    let filmstripDataUrl: string | null = null;
    let filmBuf: Buffer | null = null;
    if (traces.length) {
      const dataUrls = new Map<number, string>();
      for (const [i, e] of evidenceByIndex) dataUrls.set(i, e.compositeDataUrl);
      try {
        const stripCtx = await browser.newContext({ viewport: { width: 1200, height: 600 }, deviceScaleFactor: 1 });
        const stripPage = await stripCtx.newPage();
        await stripPage.setContent(filmstripHtml(report, dataUrls, args.lang), { waitUntil: 'load' });
        filmBuf = await stripPage.screenshot({ fullPage: true, type: 'png' });
        filmstripDataUrl = 'data:image/png;base64,' + filmBuf.toString('base64');
        await stripCtx.close();
      } catch (err: any) {
        warnings.push(`Filmstrip rendering skipped: ${err && err.message ? err.message : err}`);
      }
    }
    if (filmBuf) {
      fs.writeFileSync(path.join(outDir, 'filmstrip.png'), filmBuf);
      files.push(path.join(outDir, 'filmstrip.png'));
    }

    const htmlReport = buildHtmlReport(report, { lang: args.lang, filmstripDataUrl });
    const htmlPath = path.join(outDir, 'motionxray-report.html');
    fs.writeFileSync(htmlPath, htmlReport);
    files.push(htmlPath);

    const md = buildMarkdownReport(report, { lang: args.lang });
    const mdPath = path.join(outDir, 'motionxray.md');
    fs.writeFileSync(mdPath, md);
    files.push(mdPath);

    const jsonPath = path.join(outDir, 'motionxray.json');
    const jsonPayload = JSON.stringify(report, null, 2) + '\n';
    fs.writeFileSync(jsonPath, jsonPayload);
    files.push(jsonPath);

    if (args.saveBaseline) {
      const savePath = path.resolve(args.saveBaseline);
      fs.mkdirSync(path.dirname(savePath), { recursive: true });
      fs.writeFileSync(savePath, jsonPayload);
      files.push(savePath);
    }

    const gate = evaluateGate(report, gateMode);

    if (args.json) {
      log(jsonPayload.trimEnd());
    } else if (!args.quiet) {
      for (const line of terminalSummary(report, args.lang)) log(line);
      for (const f of files) log(`  wrote ${path.relative(process.cwd(), f)}`);
      if (!gate.passed) log(`  GATE FAILED (${gate.mode}): ${gate.message}`);
    }

    const exitCode = gate.passed ? 0 : 2;
    return { exitCode, report, outDir, files, gate };
  } finally {
    await browser.close().catch(() => undefined);
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const res = await runCli(argv);
    return res.exitCode;
  } catch (err: any) {
    console.error(`motionxray: ${err && err.message ? err.message : err}`);
    return 1;
  }
}

function isMainEntry(): boolean {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(self);
  }
}

if (isMainEntry()) {
  main().then((code) => process.exit(code));
}
