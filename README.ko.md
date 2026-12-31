# Motion X-Ray

**배포 전에 모션을 엑스레이하세요. — 정적 CSS 검사는 통과했다. 그런데 페이지는 아직 움직인다.**

Motion X-Ray는 실제 헤드리스 Chromium에 **`prefers-reduced-motion: reduce`** 를 켜고 페이지를 연 뒤 직접 움직여 봅니다. 로드 직후를 관찰하고, 페이지를 단계별로 스크롤하고, 상호작용 컨트롤에 호버하고, 토글 버튼을 두 번 클릭하고, `<video>` / `<audio>` / GIF / `<marquee>` / SMIL을 살핍니다. 그 상태에서도 움직이는 요소마다 **모션 트레이스**가 생기고, 전 | 자홍색 픽셀 차이 | 후 이미지·계산 스타일·애니메이션 타이밍과 함께 **prefers-reduced-motion**, **WCAG 2.2.2 (일시정지·중지·숨기기, A)**, **WCAG 2.3.3 (상호작용 애니메이션, AAA)** 판정이 붙습니다. 정적 CSS 뷰를 나란히 보여 주고, JSON·PR 코멘트용 Markdown·자체 완결 HTML 리포트·라벨 붙은 필름스트립·베이스라인 신규/해결/유지 비교를 만듭니다.

- 🌐 **웹 + Report Studio (탭 안에서 100% 로컬):** https://motionxray.vercel.app · 한국어: https://motionxray.vercel.app/ko · Studio: https://motionxray.vercel.app/studio
- 📦 **CLI (GitHub에서 바로 실행 — 아직 npm에 게시하지 않음):** `npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000`
- 🐙 **소스:** https://github.com/lovesm0631-glitch/motionxray
- 🧹 **자매 도구 — 접근성 X-Ray 패밀리:** [Focus X-Ray](https://focusxray.vercel.app) (실제 Tab 이동 + 포커스 전/후 픽셀 비교, WCAG 2.4.7 / 2.4.11 / 2.4.13 / 1.4.11), [CSS X-Ray](https://cssxray.vercel.app) (실제로 지울 수 있는 CSS 찾기).

---

## 정적 CSS 검사만으로는 부족한 이유

정적 검사기는 링크된 스타일시트를 읽고 `@media (prefers-reduced-motion: reduce)` 가드 밖의 `animation:` / 트랜지션을 찾습니다. 유용하고 **MotionSpec**·**wcagkit**·**Lighthouse**가 잘합니다. 하지만 스타일시트가 완벽한 미디어 쿼리를 선언해도 페이지는 JavaScript에서 그것을 무시할 수 있습니다. 이 저장소의 데모 fixture(`tests/fixtures/site-static-pass`)가 그 증거입니다.

| | 정적 CSS 뷰 (CSS 전용 검사기가 보고하는 것) | Motion X-Ray가 런타임에서 측정한 것 |
| --- | --- | --- |
| `@keyframes` / 가드 밖 CSS 애니메이션 | **0 — 통과** | — |
| `requestAnimationFrame` 회전 배지 | 보이지 않음 | 트레이스 #01 · js-transform · 무한 루프 → 2.2.2 |
| 스크립트로 켠 `scroll-behavior: smooth` | 보이지 않음 | 트레이스 #02 · smooth-scroll → 2.3.3 |
| Web Animations API 스크롤 리빌(`element.animate`) | 보이지 않음 | 트레이스 #03, #05 · waapi-animation → 2.3.3 |
| 스크롤 연동 히어로 패럴랙스 transform | 보이지 않음 | 트레이스 #04 · parallax → 2.3.3 |
| 카드 호버 줌(WAAPI) | 보이지 않음 | 트레이스 #06–#08 · hover → 2.3.3 |
| 클릭 시 아코디언 패널 슬라이드(WAAPI) | 보이지 않음 | 트레이스 #09 · click → 2.3.3 |
| `<video autoplay muted loop>` | 보이지 않음 | 트레이스 #10 · autoplay-video → 2.2.2 |
| 움직이는 GIF | 보이지 않음 | 트레이스 #11 · animated-gif → 2.2.2 |
| **점수** | 통과 | **16 / 100 · 트레이스 11 · 위반 22** (고친 뒤: **100**) |

`tests/fixtures/site-reduced-fixed`는 같은 페이지에서 모든 스크립트가 `matchMedia('(prefers-reduced-motion: reduce)')`를 확인하고, 자동재생을 끄고, GIF를 정지 이미지로 바꾼 판입니다 → **트레이스 0, 100/100**. `npm run sample`은 두 fixture에 실제 CLI를 돌려 내장 샘플을 다시 만듭니다.

### 가까운 도구와 비교 (2026-12-31 확인)

| | MotionSpec (정적 CSS) | wcagkit (정적) | [bilalmlkdev/motion-audit](https://github.com/bilalmlkdev/motion-audit) | [npm motion-audit](https://www.npmjs.com/package/motion-audit) | **Motion X-Ray** |
| --- | --- | --- | --- | --- | --- |
| 실제 Chromium 실행 | 아니요 (CSS 다운로드) | 아니요 (브라우저 fetch) | 예, 2-pass | 예 (Playwright) | 예, reduced-motion 에뮬레이션 + `matchMedia` 확인 |
| Web Animations API | 아니요 | 아니요 | 예 | 예 | 예 (`document.getAnimations()`) |
| JS rAF / GSAP transform 기하 측정 | 아니요 | 아니요 | 아니요 | 부분 (프레임별) | **예** — 요소마다 페이지 좌표·transform 행렬·크기·opacity |
| 호버 / 클릭 / 스크롤 유발 모션 | 아니요 | 아니요 | 아니요 (호버·포커스·클릭 범위 밖) | 호버·누름·포커스 피드백 | **예** — 호버 + 클릭 2회 + 스크롤 |
| 패럴랙스 / 스크롤 연동 transform | 아니요 | 아니요 | 부드러운 스크롤만 | 아니요 | **예** (페이지 좌표 비교, fixed/sticky 제외) |
| 자동재생 영상 · 움직이는 GIF · marquee · SMIL | 5초 초과 자동재생(정적) | 정적 HTML 추측 | 영상, marquee | 영상 | **영상, 오디오, GIF 프레임 수, marquee, SMIL** |
| 발견마다 전 \| 픽셀 차이 \| 후 스크린샷 | 아니요 | 아니요 | 아니요 | 프레임 콘택트시트 | **예**, 트레이스마다 합성 이미지 |
| 베이스라인 비교 + PR 코멘트 + GitHub Action | 아니요 | 아니요 | 워크플로 예시만 | `compare` 명령 | **Action, Markdown PR 코멘트, 신규/해결/유지** |
| 한국어 리포트 + 로컬 Report Studio 뷰어 | 아니요 | 아니요 | 아니요 | 아니요 | **예** |
| 가격 | 무료 · $9 리포트 | 무료 | 무료 (MIT, ★1) | 무료 (MIT, 주간 ~83 다운로드) | 무료 MIT CLI · Pro $9 한 번 |

정직한 메모: MotionSpec은 스스로 "정적 CSS를 읽으며 runtime JS/GSAP motion은 범위 밖"이라고 밝힙니다. `bilalmlkdev/motion-audit`(MIT, 2026-10-24 생성)은 진짜 2-pass Chromium 감사기로 가장 가까운 런타임 대안이지만, 호버·포커스·클릭 상태를 범위 밖으로 명시하고 스크린샷과 베이스라인은 제공하지 않습니다. `npm motion-audit`(NahuelMosse, MIT v1.1.0)은 프레임별 모션/잰크 관찰 도구로 reduced-motion 확인은 있지만 WCAG 2.2.2/2.3.3 증거 리포트는 아닙니다. 그중 하나가 이미 워크플로에 맞는다면 그것을 쓰세요 — Motion X-Ray는 유발 상호작용·기하 기반 JS/패럴랙스 감지·트레이스별 픽셀 증거·베이스라인 게이트를 더합니다.

## 빠른 시작

Motion X-Ray는 **아직 npm에 게시하지 않았습니다**(`npx motionxray`는 404). CLI는 GitHub에서 바로 설치해 실행합니다(Node 20+). 첫 실행 시 package `prepare` 스크립트가 `lib/`를 빌드합니다.

```bash
# 로컬 개발 서버
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000

# 로컬 폴더 또는 HTML 파일 (임시 localhost 포트로 서빙)
npx --yes github:lovesm0631-glitch/motionxray ./dist
npx --yes github:lovesm0631-glitch/motionxray ./index.html

# 모바일 뷰포트, 한국어 리포트, 로드+스크롤 단계만
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --viewport 390x844 --lang ko --phases load,scroll

# 베이스라인 저장 후 CI에서 새 모션만 게이트
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --save-baseline motionxray-baseline.json
npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000 --baseline motionxray-baseline.json --fail-on new
```

저장소를 직접 작업할 때: `git clone https://github.com/lovesm0631-glitch/motionxray.git && cd motionxray && npm install` 이 `lib/`를 빌드하므로 그 폴더 안에서 `npx motionxray http://localhost:3000`(또는 `node lib/cli/index.js …`)을 쓸 수 있습니다.

### CLI용 브라우저

`playwright-core`는 브라우저를 스스로 내려받지 않습니다. `npx playwright install chromium`을 실행하거나 `MOTIONXRAY_CHROME`을 Chromium/Chrome 실행 파일 경로로 지정하세요. `~/.cache/ms-playwright` 아래 캐시된 Playwright Chromium은 자동으로 찾습니다.

## 옵션

```
--out <dir>               출력 디렉터리 (기본: ./motionxray-out)
--viewport <WxH>          테스트 뷰포트 (기본 1280x800, 예: 390x844)
--phases <list>           load,scroll,hover,click,media (기본: 전부)
--max-traces <n>          리포트할 최대 모션 트레이스 (기본 40)
--max-scroll-steps <n>    페이지 스크롤 단계 수 (기본 8)
--max-hover <n>           시도할 호버 후보 수 (기본 12)
--max-click <n>           두 번 클릭할 토글 컨트롤 수 (기본 4)
--baseline <file>         이전 motionxray.json과 비교 (신규 / 해결 / 유지)
--save-baseline <file>    이번 실행의 motionxray.json을 베이스라인 파일로도 저장
--fail-on <mode>          CI 게이트: any | critical (2.2.2 / 2.3.3) | new (베이스라인 필요) | none
--lang <en|ko>            리포트 언어 (기본 en)
--json                    전체 리포트 JSON을 stdout으로 출력
--quiet                   콘솔 출력 줄이기
--no-embed                motionxray.json에 증거 이미지를 data URL로 넣지 않음
--timeout <ms>            페이지 이동 타임아웃 (기본 30000)
--wait <ms>               로드 후 관찰 전 추가 대기 (기본 400)
```

종료 코드: `0` 정상 · `1` 오류 · `2` CI 게이트 실패.

## CLI가 만드는 것 (`--out`, 기본 `./motionxray-out`)

| 파일 | 내용 |
| --- | --- |
| `motionxray.json` | 기계 판독용 리포트: 트레이스, 기준, 측정값, 정적 CSS 뷰, 통계, 베이스라인 비교 (`--no-embed`가 아니면 증거 PNG 합성을 data URL로 포함) |
| `motionxray.md` | PR 코멘트 / GitHub Job Summary용 Markdown |
| `motionxray-report.html` | 자체 완결 HTML 리포트 (스크립트 없음, 증거 인라인) — 어느 브라우저에서든 PDF로 인쇄 |
| `filmstrip.png` | 모든 모션 트레이스를 라벨 붙여 이어 붙인 필름스트립 |
| `traces/trace-01.png` | 트레이스별 전 \| 픽셀 차이 \| 후 합성 이미지 |
| `traces/trace-01-before.png` `-after.png` `-diff.png` | 티켓에 붙일 원본 크기 크롭 |

## 동작 방식

1. **모션 줄이기를 켜고 열기.** `browser.newContext({ reducedMotion: 'reduce' })`로 열고, CLI가 페이지 안에서 `matchMedia('(prefers-reduced-motion: reduce)').matches`를 다시 확인해 기록합니다(`reducedMotion.matches`).
2. **로드 단계(약 1초).** 두 번의 샘플 간격마다 기하 스냅샷: 모든 요소의 페이지 좌표(`rect + scroll`), transform 행렬, 크기, opacity. 움직인 요소는 맞는 Web Animations API 항목(CSS 애니메이션 이름·기간·반복·이징) 또는 JS transform 루프로 기록됩니다. DOM 요소가 움직이지 않는데 `requestAnimationFrame`이 뜨겁게 돌면 `js-raf-loop`(캔버스/WebGL)로 보고합니다.
3. **스크롤 단계.** `--max-scroll-steps` 단계로 즉시 스크롤합니다. 스크롤 중 페이지 좌표가 바뀌는 요소(`fixed`/`sticky` 조상 제외)는 **패럴랙스**, 스크롤이 멈춘 뒤 움직이기 시작하는 요소는 **스크롤 유발 애니메이션**(WAAPI/CSS 리빌)입니다. 스크립트로 켠 `scroll-behavior: smooth`도 잡습니다.
4. **호버 단계.** `--max-hover`개의 후보(`a[href]`, `button`, `[role=button]`, `summary`, `[role=tab]`, 카드, `[class*=btn]`…)를 화면에 들이고 실제 포인터로 호버한 뒤 비교합니다.
5. **클릭 단계.** `--max-click`개의 토글류 컨트롤(`button[aria-expanded]`, `[role=tab]`, `[data-toggle]`, `summary`, `button[aria-controls]`)을 두 번 클릭해 상태를 되돌립니다. submit·구매·로그인 같은 문구와 링크는 건너뜁니다.
6. **미디어 단계.** 재생 중인 자동재생 `<video>`(`currentTime`이 실제로 흐르는지 확인), 자동재생 오디오, 움직이는 GIF(바이트에서 GIF 프레임 수 파싱), `<marquee>`, SVG SMIL.
7. **판정.** 모든 트레이스에서 `reduced-motion` 위반. 호버·클릭·스크롤 유발 모션(패럴랙스·부드러운 스크롤 포함)은 `2.3.3` 위반. 5초를 넘기거나 무한 반복하는 자동 시작 모션에 일시정지 수단이 없으면 `2.2.2` 위반(보이는 일시정지/중지 후보 컨트롤이 있으면 주의로 낮춤).
8. **증거.** 각 트리거 전후 스크린샷을 요소 주변으로 크롭해 픽셀 단위로 비교(자홍색)하고 전 | 차이 | 후 합성 이미지로 만듭니다.
9. **점수.** 100 − 0.65 × 벌점(위반: reduced-motion 6, 2.3.3 5, 2.2.2 8; 주의 2), 최소 0. 호버 트레이스 하나면 약 93, 끝나지 않는 루프 하나면 약 91, 모션 줄이기를 전부 무시하는 페이지는 0 근처입니다.

## GitHub Action

`action.yml`(composite)과 `docs/github-action-example.yml`을 참고하세요. Chromium을 설치하고, CLI를 실행하고, Markdown을 `$GITHUB_STEP_SUMMARY`에 쓰고, PR 코멘트를 달고, 리포트 디렉터리를 아티팩트로 올리고, `--fail-on` 게이트를 적용합니다.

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

## Report Studio (웹, 100% 로컬)

https://motionxray.vercel.app/studio (한국어: /ko/studio)에서 내장 샘플이나 내 `motionxray.json`을 불러와 기준별로 트레이스를 거르고, 트레이스별 증거와 계산 스타일을 보고, 베이스라인과 비교(신규 / 해결 / 유지)하며, 워터마크 없는 HTML 리포트나 인쇄용 PDF로 내보냅니다. 파일은 File API로 읽으며 업로드되지 않고, 이 사이트에는 분석·추적 스크립트가 없습니다.

## Pro ($9 한 번, 체크아웃 준비 중)

무료: MIT CLI, GitHub Action, Report Studio. Pro는 내보내기에서 "Generated with Motion X-Ray" 출처 표기를 없애고 이 브라우저에 에이전시 정보를 기억합니다. 라이선스 엔드포인트 `/api/verify-license`는 Gumroad 키를 fail-closed로 확인하고 키당 3대 기기로 제한합니다.

## 한계

- 캔버스/WebGL 픽셀은 측정하지 않습니다(DOM 모션이 없는 뜨거운 rAF 루프는 `js-raf-loop`로 보고).
- iframe, 닫힌 shadow root, 깜빡임(2.3.1), 캔버스 안에 그려진 영상은 범위 밖입니다.
- 캡처한 뷰포트와 유발한 상호작용 경로만 검사합니다. 교차 출처 스타일시트는 정적 CSS 뷰가 읽지 못합니다(건너뜀으로 집계). `--wait` 정착 대기(기본 400ms) 안에 끝나는 1회성 등장 애니메이션은 놓칠 수 있으니 아주 빠른 인트로는 `--wait`를 낮추세요.
- 호버와 클릭은 실제 포인터를 움직이고 실제 컨트롤을 두 번 누릅니다. 과금·되돌릴 수 없는 호버/클릭이 있는 페이지가 아니라 스테이징·임시 환경에 쓰세요. `--phases`로 호버나 클릭 단계를 끌 수 있습니다.
- 보조 자료이지 인증이 아닙니다.

## 개발

```bash
npm install            # lib/도 빌드 (prepare)
npm run build          # lib/ + dist/ (8페이지, 에셋, sitemap, vercel.json, api 함수)
npm run sample         # 두 fixture에 실제 CLI를 돌려 src/web/sample-*.json + 샘플 에셋 재생성
npm test               # build + unit + seo + license 테스트
npm run test:cli       # fixture 대상 실제 CLI 실행 (Chromium)
npm run e2e            # Playwright 사이트 검수 (데스크톱 + 모바일 360/390/412)
```

구성: `src/core/` 순수 분석 엔진(브라우저 안전), `src/cli/` CLI + 페이지 내 probe, `src/web/` 랜딩/스튜디오/pro 번들, `src/content.mjs` 사이트 문구 전체(EN/KO), `tests/` 단위·CLI·e2e, `tools/make-og.py` OG 이미지·파비콘.

## 라이선스

MIT — `LICENSE` 참고.
