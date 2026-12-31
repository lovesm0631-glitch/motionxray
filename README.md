# Motion X-Ray

**Before you ship, X-ray motion. — Static CSS checks pass. Your page still moves.**

Motion X-Ray opens your page in a real headless Chromium browser with **`prefers-reduced-motion: reduce`** active, then drives it: it watches the page on load, scrolls through it in steps, hovers interactive controls, clicks toggle buttons twice, and inspects `<video>` / `<audio>` / GIF / `<marquee>` / SMIL. Every element that still moves becomes a **motion trace** with a before | magenta pixel-diff | after image, its computed styles, the animation timing, and verdicts for **prefers-reduced-motion**, **WCAG 2.2.2 (Pause, Stop, Hide, A)** and **WCAG 2.3.3 (Animation from Interactions, AAA)** — plus a static-CSS view side by side, JSON, Markdown for PR comments, a self-contained HTML report, a labelled filmstrip and baseline new/fixed/unchanged diff.

- 🌐 **Web + Report Studio (100% local in your tab):** https://motionxray.vercel.app · 한국어: https://motionxray.vercel.app/ko · Studio: https://motionxray.vercel.app/studio
- 📦 **CLI (runs straight from GitHub — not published on npm yet):** `npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000`
- 🐙 **Source:** https://github.com/lovesm0631-glitch/motionxray
- 🧹 **Siblings — accessibility X-Ray family:** [Focus X-Ray](https://focusxray.vercel.app) (real Tab presses + before/after pixel diff, WCAG 2.4.7 / 2.4.11 / 2.4.13 / 1.4.11) and [CSS X-Ray](https://cssxray.vercel.app) (find the CSS you can actually delete).

---

## Why a static CSS checker is not enough

A static scanner reads your linked stylesheets and looks for `animation:` / transitions outside a `@media (prefers-reduced-motion: reduce)` block. That is useful, and **MotionSpec** / **wcagkit** / **Lighthouse** do it well. But a stylesheet can declare a perfect media query and the page can still ignore it in JavaScript. The demo fixture in this repo (`tests/fixtures/site-static-pass`) proves it:

| | Static CSS view (what a CSS-only checker reports) | Runtime measured by Motion X-Ray |
| --- | --- | --- |
| `@keyframes` / ungated CSS animations | **0 — PASS** | — |
| `requestAnimationFrame` rotating badge | not visible | trace #01 · js-transform · infinite loop → 2.2.2 |
| `scroll-behavior: smooth` set from script | not visible | trace #02 · smooth-scroll → 2.3.3 |
| Web Animations API scroll reveals (`element.animate`) | not visible | traces #03, #05 · waapi-animation → 2.3.3 |
| Hero parallax transform on scroll | not visible | trace #04 · parallax → 2.3.3 |
| Hover zoom on cards (WAAPI) | not visible | traces #06–#08 · hover → 2.3.3 |
| Accordion panel slide on click (WAAPI) | not visible | trace #09 · click → 2.3.3 |
| `<video autoplay muted loop>` | not visible | trace #10 · autoplay-video → 2.2.2 |
| Animated GIF | not visible | trace #11 · animated-gif → 2.2.2 |
| **Score** | PASS | **16 / 100 · 11 traces · 22 violations** (after the fix: **100**) |

`tests/fixtures/site-reduced-fixed` is the same page with every script checking `matchMedia('(prefers-reduced-motion: reduce)')`, no autoplay and a still image instead of the GIF → **0 traces, 100/100**. `npm run sample` regenerates the built-in sample from real CLI runs on both fixtures.

### Compared with nearby tools (checked 2026-12-31)

| | MotionSpec (static CSS) | wcagkit (static) | [bilalmlkdev/motion-audit](https://github.com/bilalmlkdev/motion-audit) | [npm motion-audit](https://www.npmjs.com/package/motion-audit) | **Motion X-Ray** |
| --- | --- | --- | --- | --- | --- |
| Real Chromium run | No (fetches CSS) | No (browser fetch) | Yes, two passes | Yes (Playwright) | Yes, reduced-motion emulated and verified with `matchMedia` |
| Web Animations API | No | No | Yes | Yes | Yes (`document.getAnimations()`) |
| JS rAF / GSAP transform, measured geometrically | No | No | No | Partial (per-frame) | **Yes** — page coordinates, transform matrix, size, opacity per element |
| Hover / click / scroll-triggered motion | No | No | No (hover, focus, click out of scope) | Hover / press / focus feedback | **Yes** — hover + click twice + scroll |
| Parallax / scroll-linked transform | No | No | Only smooth scroll | No | **Yes** (page-coordinate diff, excludes fixed/sticky) |
| Autoplay video · animated GIF · marquee · SMIL | Autoplay >5 s (static) | Static HTML guess | Video, marquee | Video | **Video, audio, GIF frame count, marquee, SMIL** |
| Before \| pixel-diff \| after screenshots per finding | No | No | No | Contact sheets | **Yes**, one composite per trace |
| Baseline diff + PR comment + GitHub Action | No | No | Workflow example only | `compare` command | **Action, Markdown PR comment, new/fixed/unchanged** |
| Korean report + local Report Studio viewer | No | No | No | No | **Yes** |
| Price | Free · $9 report | Free | Free (MIT, ★1) | Free (MIT, ~83 weekly downloads) | Free MIT CLI · Pro $9 once |

Honest notes: MotionSpec states it reads static CSS and that "runtime JS/GSAP motion is out of scope". `bilalmlkdev/motion-audit` (MIT, created 2026-10-24) is a real two-pass Chromium auditor and is the closest runtime alternative; it explicitly leaves hover/focus/click states out of scope and reports no screenshots or baseline. `npm motion-audit` (NahuelMosse, MIT v1.1.0) is a frame-by-frame motion/jank observer with reduced-motion checks, not a WCAG 2.2.2/2.3.3 evidence report. If one of them already fits your workflow, use it — Motion X-Ray adds triggered interactions, geometry-based JS/parallax detection, per-trace pixel evidence and a baseline gate.

## Quick start

Motion X-Ray is **not published on npm yet** (`npx motionxray` will 404), so the CLI is installed straight from GitHub (Node 20+). The first run builds `lib/` through the package `prepare` script.

```bash
# A local dev server
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000

# A local folder or HTML file (served on a temporary localhost port)
npx --yes github:lovesm0631-glitch/motionxray ./dist
npx --yes github:lovesm0631-glitch/motionxray ./index.html

# Mobile viewport, Korean report, load + scroll phases only
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --viewport 390x844 --lang ko --phases load,scroll

# Save a baseline, then gate only NEW motion in CI
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --save-baseline motionxray-baseline.json
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --baseline motionxray-baseline.json --fail-on new
```

Working on the repo instead? `git clone https://github.com/lovesm0631-glitch/motionxray.git && cd motionxray && npm install` builds `lib/` locally — then `npx motionxray http://localhost:3000` (or `node lib/cli/index.js …`) works inside that folder.

### Browser for the CLI

`playwright-core` does not download a browser on its own. Run `npx playwright install chromium`, or point `MOTIONXRAY_CHROME` at a Chromium/Chrome executable. A cached Playwright Chromium under `~/.cache/ms-playwright` is found automatically.

## Options

```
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
```

Exit codes: `0` ok · `1` error · `2` CI gate failed.

## What the CLI produces (`--out`, default `./motionxray-out`)

| File | What it is |
| --- | --- |
| `motionxray.json` | Machine-readable report: traces, criteria, measurements, static CSS view, stats, baseline diff (evidence PNG composites embedded as data URLs unless `--no-embed`) |
| `motionxray.md` | PR comment / GitHub Job Summary Markdown |
| `motionxray-report.html` | Self-contained HTML report (no scripts, inline evidence) — print to PDF from any browser |
| `filmstrip.png` | Labelled filmstrip of every motion trace |
| `traces/trace-01.png` | Before \| pixel diff \| after composite per trace |
| `traces/trace-01-before.png` `-after.png` `-diff.png` | Full-resolution crops for the ticket |

## How it works

1. **Open with reduced motion on.** `browser.newContext({ reducedMotion: 'reduce' })`, then the CLI re-checks `matchMedia('(prefers-reduced-motion: reduce)').matches` inside the page and records it (`reducedMotion.matches`).
2. **Load phase (~1 s).** Two sample intervals with a geometry snapshot on each: every element's page coordinates (`rect + scroll`), transform matrix, size, opacity. Moving elements are recorded with their matched Web Animations API entry (CSS animation name, duration, iterations, easing) or as JS transform loops. A hot `requestAnimationFrame` loop with no moved DOM element is reported as `js-raf-loop` (canvas / WebGL).
3. **Scroll phase.** The page is scrolled in up to `--max-scroll-steps` steps with instant scroll. Page-coordinate changes during the scroll (excluding `fixed` / `sticky` ancestors) are **parallax**; motion that starts after the scroll settles is a **scroll-triggered animation** (WAAPI/CSS reveals). `scroll-behavior: smooth` — even when set from script — is reported.
4. **Hover phase.** Up to `--max-hover` candidates (`a[href]`, `button`, `[role=button]`, `summary`, `[role=tab]`, cards, `[class*=btn]`…) are scrolled into view, hovered with a real pointer and diffed.
5. **Click phase.** Up to `--max-click` toggle-style controls (`button[aria-expanded]`, `[role=tab]`, `[data-toggle]`, `summary`, `button[aria-controls]`) are clicked twice to restore the state; submit/buy/login-looking labels and links are skipped.
6. **Media phase.** Playing autoplay `<video>` (checked that `currentTime` advances), autoplay audio, animated GIFs (GIF frame count parsed from the bytes), `<marquee>`, SVG SMIL.
7. **Grade.** `reduced-motion` fails for every trace. `2.3.3` fails for hover / click / scroll-triggered motion (incl. parallax, smooth scroll). `2.2.2` fails for auto-starting motion over 5 s or infinite loops without a pause control (a visible pause/stop control candidate downgrades it to a warning).
8. **Evidence.** Screenshots before/after each trigger are cropped around the element, diffed per pixel (magenta) and composed into before | diff | after.
9. **Score.** 100 − 0.65 × penalty (fail: reduced-motion 6, 2.3.3 5, 2.2.2 8; warn 2), floored at 0. A single hover trace lands around 93, one unending loop around 91, a page that ignores reduced motion everywhere near 0.

## GitHub Action

See `action.yml` (composite) and `docs/github-action-example.yml`. It installs Chromium, runs the CLI, writes the Markdown to `$GITHUB_STEP_SUMMARY`, posts a PR comment, uploads the report directory and applies the `--fail-on` gate.

```yaml
name: motion-xray
on: [pull_request]
jobs:
  motion:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: lovesm0631-glitch/motionxray@main
        with:
          url: ${{ env.PREVIEW_URL }}
          baseline: motionxray-baseline.json
          fail-on: new
          language: ko
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: motionxray-report
          path: motionxray-out
```

## Report Studio (web, 100% local)

https://motionxray.vercel.app/studio (한국어: /ko/studio) loads the built-in sample or your own `motionxray.json`: filter traces by criterion, open each trace's evidence and computed styles, compare against a baseline (new / fixed / unchanged), and export a white-label HTML report or print-ready PDF. Files are read with the File API and never uploaded; there are no analytics or tracking scripts.

## Pro ($9 once, checkout opening soon)

Free: MIT CLI, GitHub Action, Report Studio. Pro removes the "Generated with Motion X-Ray" attribution line from exports and remembers your agency details in this browser. The license endpoint `/api/verify-license` verifies Gumroad keys fail-closed and caps a key at 3 devices.

## Limits

- Canvas / WebGL pixels are not measured (a hot rAF loop with no DOM motion is reported as `js-raf-loop`).
- Iframes, closed shadow roots, flashing (2.3.1) and video content drawn inside a canvas are out of scope.
- Only the captured viewport and the driven interaction path are exercised. Cross-origin stylesheets cannot be read by the static CSS view (they are counted as skipped). A one-shot entrance animation that finishes inside the `--wait` settle window (default 400 ms) can be missed — lower `--wait` to catch very fast intros.
- Hovering and clicking move a real pointer and press real controls (twice). Audit staging or throwaway environments — never pages where hover/click actions are billed or irreversible. Use `--phases` to skip hover or click.
- This is an assistant, not a certification.

## Development

```bash
npm install            # also builds lib/ (prepare)
npm run build          # lib/ + dist/ (8 pages, assets, sitemap, vercel.json, api function)
npm run sample         # regenerate src/web/sample-*.json + sample assets from the real CLI on both fixtures
npm test               # build + unit + seo + license tests
npm run test:cli       # real CLI runs against the fixtures (Chromium)
npm run e2e            # Playwright site checks (desktop + mobile 360/390/412)
npm run sample --help  # (npm run sample takes no args)
```

Layout: `src/core/` pure analysis engine (browser-safe), `src/cli/` CLI + in-page probe, `src/web/` landing / studio / pro bundles, `src/content.mjs` all site copy (EN/KO), `tests/` unit + CLI + e2e, `tools/make-og.py` OG images and favicon.

## License

MIT — see `LICENSE`.
