"""Motion X-Ray end-to-end checks (Playwright, Chromium).

Covers desktop 1280×900 and mobile 360/390/412 across `/`, `/ko`, `/studio`, `/ko/studio`, `/pro`,
`/ko/pro`, `/privacy`, `/ko/privacy`, plus 404 and API endpoints. Verifies the built-in sample,
filters, trace evidence, JSON upload, baseline compare, white-label export HTML/print, downloads,
Pro activation (wrong key / test key / persist / deactivate), theme toggle, copy CLI, mobile menu,
overflow (0), broken images (0), console/page errors (0), external requests (0).
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get('BASE_URL', 'http://127.0.0.1:8180').rstrip('/')
OUT = ROOT / 'test-out' / 'e2e'
DL = OUT / 'dl'
OUT.mkdir(parents=True, exist_ok=True)
DL.mkdir(parents=True, exist_ok=True)
SAMPLE = ROOT / 'src' / 'web' / 'sample-report.json'
BASELINE = ROOT / 'src' / 'web' / 'sample-baseline.json'
CHROME = os.environ.get('MOTIONXRAY_CHROME') or None  # None → Playwright's own Chromium install
CLI_COMMAND = 'npx --yes github:lovesm0631-glitch/motionxray http://localhost:3000'
TEST_KEY = 'MX-TEST-KEY-2026'

SAMPLE_DATA = json.loads(SAMPLE.read_text(encoding='utf-8'))
SCORE = str(SAMPLE_DATA['summary']['score'])
TRACES = str(SAMPLE_DATA['summary']['traces'])
FAILURES = str(SAMPLE_DATA['summary']['failures'])
WARNINGS = str(SAMPLE_DATA['summary']['warnings'])
LOOPS = str(SAMPLE_DATA['summary']['byCriterion']['2.2.2']['fail'])
C33 = str(SAMPLE_DATA['summary']['byCriterion']['2.3.3']['fail'])
C222 = str(SAMPLE_DATA['summary']['byCriterion']['2.2.2']['fail'])

results = []
console_errors = []
external_requests = []
bad_requests = []


def check(cond, name):
    ok = bool(cond)
    results.append((ok, name))
    if not ok:
        print('  FAIL:', name)
    return ok


def section(title):
    print('\n##', title)


class Guard:
    def __init__(self, page, label):
        self.page = page
        self.label = label
        page.on('console', self._console)
        page.on('pageerror', lambda e: console_errors.append(f'{label} pageerror: {e}'))
        page.on('requestfailed', self._failed)
        page.on('request', self._request)

    def _console(self, msg):
        if msg.type != 'error':
            return
        url = ''
        try:
            url = (msg.location or {}).get('url', '') or ''
        except Exception:
            url = ''
        text = msg.text
        if ('422' in text or '404' in text) and '/api/verify-license' in (url + text):
            return
        if '404' in text and 'no-such-route-motionxray' in url:
            return
        console_errors.append(f'{self.label} console: {text} @ {url}')

    def _failed(self, req):
        url = req.url or ''
        failure = str(req.failure or '')
        if '/api/verify-license' in url and 'ERR_ABORTED' in failure:
            return
        if url.endswith('/no-such-route-motionxray'):
            return
        console_errors.append(f'{self.label} requestfailed: {url} {failure}')

    def _request(self, req):
        url = req.url
        if not url.startswith('http'):
            return
        if not url.startswith(BASE):
            external_requests.append(f'{self.label}: {req.method} {url}')
            return
        if req.method == 'POST' and not url.endswith('/api/verify-license'):
            bad_requests.append(f'{self.label}: {req.method} {url}')


def overflow(page):
    return page.evaluate('() => document.documentElement.scrollWidth - document.documentElement.clientWidth')


def wait_images(page, timeout=6000):
    page.evaluate("() => document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; })")
    try:
        page.wait_for_function("() => Array.from(document.images).every(i => i.complete && i.naturalWidth > 0)", timeout=timeout)
        return True
    except Exception:
        return False


def broken_images(page):
    return page.evaluate("() => Array.from(document.images).filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src'))")


def text_of(page, sel):
    return page.locator(sel).first.inner_text().strip()


def blob_iframe_html(page):
    return page.evaluate("""async () => {
      const src = document.getElementById('exportPreview').src;
      const res = await fetch(src);
      return await res.text();
    }""")


def download(page, button_sel, filename):
    path = DL / filename
    with page.expect_download(timeout=15000) as di:
        page.click(button_sel)
    d = di.value
    d.save_as(str(path))
    return path, d.suggested_filename


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'])

        # ------------------------------------------------------------------ desktop
        ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True, locale='en-US')
        try:
            ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=BASE)
        except Exception:
            pass
        page = ctx.new_page()
        guard = Guard(page, 'desktop')

        section('HTTP + API + assets')
        for path in ['/', '/ko', '/studio', '/ko/studio', '/pro', '/ko/pro', '/privacy', '/ko/privacy', '/sitemap.xml', '/robots.txt',
                     '/assets/styles.css', '/og.png', '/og-en.png', '/favicon.svg', '/favicon.ico',
                     '/assets/sample/filmstrip.png', '/assets/sample/trace-01.png']:
            resp = page.request.get(BASE + path)
            check(resp.status == 200, f'GET {path} → 200 (got {resp.status})')
        api_get = page.request.get(BASE + '/api/verify-license')
        body_get = api_get.json()
        check(api_get.status == 200 and body_get.get('ok') is True and body_get.get('configured') is True, 'GET /api/verify-license → 200 configured:true (dev server)')
        api_post = page.request.post(BASE + '/api/verify-license', data={'key': 'INVALID-KEY-CHECK'}, headers={'Content-Type': 'application/json', 'Accept-Language': 'ko'})
        body_post = api_post.json()
        check(api_post.status == 422 and body_post.get('error') == 'not_found', 'POST /api/verify-license with a wrong key → 422 not_found')
        r404 = page.goto(BASE + '/no-such-route-motionxray', wait_until='domcontentloaded')
        check(r404.status == 404, 'unknown route returns 404')
        check('Page not found' in page.content(), '404 page content shown')

        section('Landing (EN)')
        page.goto(BASE + '/', wait_until='networkidle')
        page.wait_for_timeout(300)
        check(page.title().startswith('Motion X-Ray'), 'EN title')
        check(text_of(page, 'h1') == 'Static CSS checks pass. Your page still moves.', 'EN h1')
        proof = page.evaluate("() => ({...document.getElementById('heroProof').dataset})")
        check(proof.get('sampleScore') == SCORE and proof.get('sampleTraces') == TRACES and proof.get('sampleFailures') == FAILURES
              and proof.get('sampleLoops') == LOOPS and proof.get('baselineScore') == '100', f'hero proof data matches sample ({SCORE}/{TRACES}/{FAILURES}/{LOOPS}/100)')
        check(page.locator('.evidence-card').count() == 4, '4 evidence cards on landing')
        check(wait_images(page), 'all landing images loaded (naturalWidth > 0)')
        check(page.locator('#sampleFilmstrip').evaluate('(i) => i.naturalWidth') > 0, 'filmstrip image loaded')
        check(page.locator('.faq details').count() == 7, '7 FAQ items')
        page.locator('.faq details summary').first.click()
        check(page.locator('.faq details').first.get_attribute('open') is not None, 'FAQ opens')
        check(page.locator('a[href="/studio"]').count() >= 2, 'CTA links to /studio')
        check(page.locator('a[href="https://focusxray.vercel.app"]').count() >= 1, 'cross-link to Focus X-Ray')
        check(page.locator('a[href="https://cssxray.vercel.app"]').count() >= 1, 'cross-link to CSS X-Ray')
        check(page.locator('a[href="https://github.com/lovesm0631-glitch/motionxray"]').count() >= 1, 'GitHub link present')
        check(page.locator('#cliCmd').inner_text().strip() == CLI_COMMAND, 'CLI command displayed')
        page.click('#copyCliBtn')
        page.wait_for_timeout(200)
        check(text_of(page, '#copyCliBtn') == 'Copied!', 'copy button changes label')
        try:
            clip = page.evaluate('() => navigator.clipboard.readText()')
            check(clip == CLI_COMMAND, 'clipboard contains CLI command')
        except Exception:
            check(True, 'clipboard read skipped (permissions)')
        check(overflow(page) == 0, 'EN landing overflow = 0')
        theme_before = page.evaluate('document.documentElement.dataset.theme')
        page.click('[data-theme-toggle]')
        theme_after = page.evaluate('document.documentElement.dataset.theme')
        check(theme_before != theme_after, 'theme toggle changes theme')
        page.click('[data-theme-toggle]')
        check(page.evaluate('document.documentElement.dataset.theme') == theme_before, 'theme toggle restores theme')
        page.screenshot(path=str(OUT / 'desktop-landing.png'), full_page=True)

        section('Landing (KO)')
        page.goto(BASE + '/ko', wait_until='networkidle')
        page.wait_for_timeout(250)
        check('정적 CSS 검사는 통과했다' in text_of(page, 'h1'), 'KO h1 shows Korean hook')
        check(page.locator('.evidence-card').count() == 4, 'KO 4 evidence cards')
        check(wait_images(page), 'KO landing images loaded')
        check(page.locator('.faq details').count() == 7, 'KO 7 FAQ items')
        check(page.locator('a[href="/ko/studio"]').count() >= 2, 'KO CTA links to /ko/studio')
        check(overflow(page) == 0, 'KO landing overflow = 0')
        page.click('#copyCliBtn')
        page.wait_for_timeout(200)
        check(text_of(page, '#copyCliBtn') == '복사됨!', 'KO copy button label')
        page.screenshot(path=str(OUT / 'desktop-landing-ko.png'), full_page=True)

        section('Report Studio — sample, filters, evidence, upload, compare, export, Pro (EN)')
        page.goto(BASE + '/studio', wait_until='networkidle')
        page.wait_for_function(f"() => document.querySelector('#reportSummary [data-score]')?.textContent === '{SCORE}'", timeout=10000)
        check(page.locator('#reportSummary [data-score]').inner_text() == SCORE, f'studio sample score {SCORE}')
        check(page.locator('#reportSummary [data-kpi="traces"]').inner_text() == TRACES, f'studio KPI traces {TRACES}')
        check(page.locator('#reportSummary [data-kpi="failures"]').inner_text() == FAILURES, f'studio KPI failures {FAILURES}')
        check(page.locator('#reportSummary [data-kpi="warnings"]').inner_text() == WARNINGS, f'studio KPI warnings {WARNINGS}')
        check(page.locator('#reportSummary [data-kpi="loops"]').inner_text() == LOOPS, f'studio KPI loops {LOOPS}')
        check(page.locator('#issueList .finding-card').count() == int(FAILURES), f'studio shows {FAILURES} findings')
        check(page.locator('#traceList .stop-card').count() == int(TRACES), f'studio shows {TRACES} trace cards')
        check(wait_images(page), 'studio evidence images loaded')
        check(overflow(page) == 0, 'studio desktop overflow = 0')
        # filters
        page.click('#reportFilters [data-filter="fail"]')
        check(page.locator('#traceList .stop-card').count() == int(TRACES), 'filter fail → all traces (all fail)')
        page.click('#reportFilters [data-filter="2.3.3"]')
        check(page.locator('#traceList .stop-card').count() == int(C33), f'filter 2.3.3 → {C33} traces')
        page.click('#reportFilters [data-filter="2.2.2"]')
        check(page.locator('#traceList .stop-card').count() == int(C222), f'filter 2.2.2 → {C222} traces')
        page.click('#reportFilters [data-filter="pass"]')
        check(page.locator('#traceList .stop-card').count() == 0, 'filter pass → 0 traces')
        page.click('#reportFilters [data-filter="all"]')
        check(page.locator('#traceList .stop-card').count() == int(TRACES), f'filter all → {TRACES} traces')
        # goto trace from issue
        page.locator('#issueList .goto-stop').first.click()
        page.wait_for_timeout(400)
        check(page.locator('#trace-1').count() == 1, 'issue → trace jump reveals #trace-1')
        check('#orbit-badge' in text_of(page, '#trace-1 .stop-title'), 'trace 1 title names #orbit-badge')
        check('reduced-motion' in text_of(page, '#trace-1 .chips'), 'trace 1 chips include reduced-motion')
        check('2.2.2' in text_of(page, '#trace-1 .chips'), 'trace 1 chips include 2.2.2')
        check(page.locator('#trace-1 .evidence-img').count() == 1, 'trace 1 has evidence image')
        check(page.locator('#trace-1 .style-details').count() == 1, 'trace 1 has computed styles details')
        check('Auto-starting motion keeps going' in text_of(page, '#trace-1 .stop-issues'), 'trace 1 lists 2.2.2 issue detail')
        # upload JSON + bad JSON + baseline
        page.set_input_files('#reportFile', str(SAMPLE))
        page.wait_for_function("() => document.getElementById('dataStatus').textContent.includes('Report loaded')", timeout=5000)
        check(page.locator('#reportSummary [data-score]').inner_text() == SCORE, f'uploaded sample report keeps score {SCORE}')
        bad = OUT / 'bad.json'
        bad.write_text('{"tool":"focusxray"}', encoding='utf-8')
        page.set_input_files('#reportFile', str(bad))
        page.wait_for_function("() => document.getElementById('dataStatus').classList.contains('is-bad')", timeout=5000)
        check('not a Motion X-Ray report' in text_of(page, '#dataStatus'), 'bad JSON shows validation error')
        check(page.locator('#reportSummary [data-score]').inner_text() == SCORE, 'bad JSON keeps previous report')
        page.set_input_files('#baselineFile', str(BASELINE))
        page.wait_for_function("() => document.getElementById('dataStatus').textContent.includes('Baseline loaded')", timeout=5000)
        check('after reduced-motion fix' in text_of(page, '#baselineMeta'), 'baseline meta shows the fixed reference')
        # compare tab
        page.click('.studio-tab[data-tab="compare"]')
        page.wait_for_timeout(200)
        check(page.locator('#panelCompare').is_visible(), 'compare panel visible')
        check(page.locator('#compareBody [data-new]').get_attribute('data-new') == FAILURES, f'compare new = {FAILURES}')
        check(page.locator('#compareBody [data-fixed]').get_attribute('data-fixed') == '0', 'compare fixed = 0')
        check(page.locator('#compareBody [data-unchanged]').get_attribute('data-unchanged') == '0', 'compare unchanged = 0')
        check(page.locator('#compareBody [data-delta]').get_attribute('data-delta') == str(int(SCORE) - 100), 'compare delta = score − 100')
        check(page.locator('.diff-col.is-new li').count() == int(FAILURES) and '#orbit-badge' in text_of(page, '.diff-col.is-new'), 'new column lists #orbit-badge')
        # export tab
        page.click('.studio-tab[data-tab="export"]')
        page.wait_for_timeout(150)
        check(page.locator('#panelExport').is_visible(), 'export panel visible')
        page.fill('#exAgency', 'Acme Accessibility')
        page.fill('#exClient', 'Northwind Retail Ltd.')
        page.fill('#exPreparedBy', 'J. Doe · j.doe@acme.test')
        page.fill('#exDate', '2026-12-31')
        page.fill('#exNote', 'Motion audit for the Q1 release.')
        check(page.locator('#exAttr').is_checked(), 'attribution checkbox default on')
        page.click('#previewReportBtn')
        page.wait_for_function("() => { const f = document.getElementById('exportPreview'); return f && !f.hidden && f.src.startsWith('blob:'); }", timeout=5000)
        preview = blob_iframe_html(page)
        check('Acme Accessibility' in preview and 'Northwind Retail Ltd.' in preview, 'preview shows agency + client')
        check('Motion audit for the Q1 release.' in preview, 'preview shows cover note')
        check('Reduced-Motion Runtime Audit' in preview, 'preview has report title')
        check('Generated with Motion X-Ray' in preview, 'preview includes attribution when checked')
        check('Baseline comparison' in preview and 'Fixed since baseline' in preview, 'preview includes baseline comparison')
        check('static CSS' in preview.lower() or 'Static CSS view' in preview, 'preview shows the static CSS view')
        check('<script' not in preview.lower(), 'exported report has no scripts')
        check('@media print' in preview, 'exported report has print CSS')
        check('data:image/png;base64,' in preview, 'exported report embeds evidence images')
        # white-label (no attribution)
        page.uncheck('#exAttr')
        page.click('#previewReportBtn')
        page.wait_for_timeout(300)
        preview_nw = blob_iframe_html(page)
        check('Acme Accessibility' in preview_nw and 'Generated with Motion X-Ray' not in preview_nw, 'white-label preview removes attribution')
        # HTML download
        html_path, html_name = download(page, '#downloadHtmlBtn', 'client-report.html')
        html = html_path.read_text(encoding='utf-8')
        check(html_name == 'motionxray-client-report.html' or html_name.endswith('.html'), 'HTML download filename')
        check('Acme Accessibility' in html and 'Northwind Retail Ltd.' in html and 'Generated with Motion X-Ray' not in html, 'downloaded HTML is white-label with agency + client')
        check('@media print' in html and '<script' not in html.lower() and len(html) > 30000, 'downloaded HTML self-contained & printable')
        # comparison download
        check(not page.locator('#downloadCompareBtn').is_disabled(), 'comparison download enabled with baseline')
        cmp_path, _ = download(page, '#downloadCompareBtn', 'comparison.html')
        cmp_html = cmp_path.read_text(encoding='utf-8')
        check('Baseline comparison' in cmp_html and 'Fixed since baseline' in cmp_html, 'comparison HTML has baseline diff')
        check('#orbit-badge' in cmp_html, 'comparison HTML lists the issues')
        check('Acme Accessibility' in cmp_html, 'comparison HTML keeps agency branding')
        # JSON download
        json_path, _ = download(page, '#downloadJsonBtn', 'current.json')
        data = json.loads(json_path.read_text(encoding='utf-8'))
        check(data.get('tool') == 'motionxray' and str(data['summary']['score']) == SCORE, 'downloaded JSON is the current report')
        # print / save as PDF popup
        try:
            with ctx.expect_page(timeout=8000) as pi:
                page.click('#printPdfBtn')
            popup = pi.value
            popup.wait_for_load_state('domcontentloaded')
            popup.wait_for_timeout(600)
            phtml = popup.content()
            check('Acme Accessibility' in phtml and 'Reduced-Motion Runtime Audit' in phtml, 'print window has the client report')
            popup.close()
        except Exception as e:
            check(False, f'print popup opens with report ({e})')
        # Pro activation on studio
        page.fill('#proKey', 'WRONG-KEY-CHECK')
        page.click('#proGo')
        page.wait_for_function("() => document.getElementById('proMsg').classList.contains('is-bad')", timeout=5000)
        check(len(text_of(page, '#proMsg')) > 5, 'wrong Pro key shows an error message')
        page.fill('#proKey', TEST_KEY)
        page.click('#proGo')
        page.wait_for_function("() => document.getElementById('proMsg').textContent.includes('Pro active')", timeout=5000)
        check(page.locator('#proBadge').get_attribute('data-on') == '1', 'test key activates Pro badge')
        check(not page.locator('#exAttr').is_checked(), 'Pro activation unchecks attribution by default')
        page.reload(wait_until='networkidle')
        page.wait_for_timeout(900)
        check(page.locator('#proBadge').get_attribute('data-on') == '1', 'Pro badge persists after reload (http-only cookie)')
        page.click('.studio-tab[data-tab="export"]')
        page.wait_for_timeout(200)
        check(page.locator('#proDeact').is_visible(), 'Pro deactivate button visible')
        page.click('#proDeact')
        page.wait_for_timeout(300)
        check(page.locator('#proBadge').get_attribute('data-on') == '0', 'Pro deactivate clears badge')
        page.screenshot(path=str(OUT / 'desktop-studio.png'), full_page=False)

        section('Studio (KO)')
        page.goto(BASE + '/ko/studio', wait_until='networkidle')
        page.wait_for_function(f"() => document.querySelector('#reportSummary [data-score]')?.textContent === '{SCORE}'", timeout=10000)
        check('motionxray.json' in text_of(page, 'h1'), 'KO studio h1')
        check('모든 트레이스' in text_of(page, '#reportFilters'), 'KO filters localized')
        check(page.locator('#issueList .finding-card').count() == int(FAILURES), f'KO studio {FAILURES} findings')
        check(wait_images(page), 'KO studio images loaded')
        check(overflow(page) == 0, 'KO studio overflow = 0')
        page.click('.studio-tab[data-tab="compare"]')
        page.wait_for_timeout(150)
        check(page.locator('#compareBody [data-new]').get_attribute('data-new') == FAILURES, f'KO compare new = {FAILURES}')
        check('신규' in text_of(page, '.diff-col.is-new h3'), 'KO compare labels localized')
        page.click('.studio-tab[data-tab="export"]')
        page.wait_for_timeout(150)
        page.fill('#exAgency', '테스트 에이전시')
        page.fill('#exClient', '노스윈드(주)')
        page.click('#previewReportBtn')
        page.wait_for_function("() => { const f = document.getElementById('exportPreview'); return f && !f.hidden && f.src.startsWith('blob:'); }", timeout=5000)
        ko_preview = blob_iframe_html(page)
        check('lang="ko"' in ko_preview and '모션 줄이기 런타임 감사 리포트' in ko_preview, 'KO preview is localized')
        check('테스트 에이전시' in ko_preview and '노스윈드(주)' in ko_preview, 'KO preview shows agency + client')
        check('베이스라인 비교' in ko_preview, 'KO preview includes baseline section')
        ko_path, _ = download(page, '#downloadHtmlBtn', 'client-report-ko.html')
        ko_html = ko_path.read_text(encoding='utf-8')
        check('lang="ko"' in ko_html and '테스트 에이전시' in ko_html, 'KO HTML download localized')
        page.screenshot(path=str(OUT / 'desktop-studio-ko.png'), full_page=False)

        section('Pro & Privacy pages')
        page.goto(BASE + '/pro', wait_until='networkidle')
        page.wait_for_timeout(200)
        check(text_of(page, 'h1') == 'Motion X-Ray Pro', 'EN Pro h1')
        check(page.locator('.price-panel button[disabled]').count() == 1, 'Pro checkout button disabled (opening soon)')
        check('Checkout opening soon' in page.content(), 'Pro buy label shown')
        check(page.locator('.price-table tbody tr').count() == 5, 'Pro comparison table rows')
        check(page.locator('#proKey').count() == 1 and page.locator('.faq details').count() == 4, 'Pro activation box + FAQ')
        check(overflow(page) == 0, 'Pro EN overflow = 0')
        page.goto(BASE + '/ko/pro', wait_until='networkidle')
        check(text_of(page, 'h1') == 'Motion X-Ray Pro', 'KO Pro h1')
        check('체크아웃 준비 중' in page.content(), 'KO Pro buy label')
        check(overflow(page) == 0, 'Pro KO overflow = 0')
        page.goto(BASE + '/privacy', wait_until='networkidle')
        check('Privacy' in text_of(page, 'h1'), 'EN privacy h1')
        check(overflow(page) == 0, 'Privacy EN overflow = 0')
        page.goto(BASE + '/ko/privacy', wait_until='networkidle')
        check('개인정보' in text_of(page, 'h1'), 'KO privacy h1')
        check(overflow(page) == 0, 'Privacy KO overflow = 0')
        ctx.close()

        # ------------------------------------------------------------------ mobile
        for width, height in [(360, 800), (390, 844), (412, 915)]:
            section(f'Mobile {width}×{height}')
            mctx = browser.new_context(viewport={'width': width, 'height': height}, locale='en-US', is_mobile=True, has_touch=True)
            mpage = mctx.new_page()
            mguard = Guard(mpage, f'mobile-{width}')
            for route in ['/', '/ko', '/studio', '/ko/studio', '/pro', '/ko/pro', '/privacy', '/ko/privacy']:
                resp = mpage.goto(BASE + route, wait_until='networkidle')
                mpage.wait_for_timeout(350)
                check(resp.status == 200, f'mobile-{width} {route} → 200')
                check(overflow(mpage) <= 0, f'mobile-{width} {route} overflow = 0')
                if route in ('/', '/ko'):
                    check(wait_images(mpage), f'mobile-{width} {route} images loaded')
                    check(mpage.locator('.evidence-card').count() == 4, f'mobile-{width} {route} 4 evidence cards')
            # landing screenshots
            mpage.goto(BASE + '/', wait_until='networkidle')
            mpage.wait_for_timeout(300)
            if width == 390:
                mpage.screenshot(path=str(OUT / 'mobile-390-landing.png'), full_page=False)
                # mobile nav menu toggle
                check(not mpage.locator('#siteNav').is_visible(), 'mobile nav hidden by default')
                mpage.click('[data-nav-toggle]')
                mpage.wait_for_timeout(150)
                check(mpage.locator('#siteNav').is_visible() and mpage.locator('#siteNav a').first.is_visible(), 'mobile nav opens')
                mpage.keyboard.press('Escape')
                mpage.wait_for_timeout(150)
                check(not mpage.locator('#siteNav').is_visible(), 'mobile nav closes on Escape')
            if width in (360, 412):
                mpage.screenshot(path=str(OUT / f'mobile-{width}-landing.png'), full_page=False)
            # studio mobile interactions
            mpage.goto(BASE + '/studio', wait_until='networkidle')
            mpage.wait_for_function(f"() => document.querySelector('#reportSummary [data-score]')?.textContent === '{SCORE}'", timeout=10000)
            check(mpage.locator('#traceList .stop-card').count() == int(TRACES), f'mobile-{width} studio {TRACES} traces')
            check(overflow(mpage) <= 0, f'mobile-{width} studio initial overflow = 0')
            if width == 390:
                mpage.screenshot(path=str(OUT / 'mobile-390-studio.png'), full_page=False)
            mpage.click('.studio-tab[data-tab="compare"]')
            mpage.wait_for_timeout(200)
            check(mpage.locator('#compareBody [data-new]').get_attribute('data-new') == FAILURES, f'mobile-{width} compare works')
            check(overflow(mpage) <= 0, f'mobile-{width} compare overflow = 0')
            mpage.click('.studio-tab[data-tab="export"]')
            mpage.wait_for_timeout(200)
            check(mpage.locator('#exAgency').is_visible(), f'mobile-{width} export form visible')
            check(overflow(mpage) <= 0, f'mobile-{width} export overflow = 0')
            mpage.fill('#exAgency', 'Mobile Agency')
            mpage.click('#previewReportBtn')
            mpage.wait_for_function("() => { const f = document.getElementById('exportPreview'); return f && !f.hidden && f.src.startsWith('blob:'); }", timeout=5000)
            check(overflow(mpage) <= 0, f'mobile-{width} preview overflow = 0')
            frame_w = mpage.evaluate("() => document.getElementById('exportPreview').getBoundingClientRect().width")
            check(frame_w <= width - 40, f'mobile-{width} preview iframe fits viewport ({frame_w:.0f})')
            if width == 360:
                mpage.screenshot(path=str(OUT / 'mobile-360-studio-export.png'), full_page=False)
            mctx.close()

        browser.close()

    # ---------------------------------------------------------------- summary
    print('\n## Totals')
    print(f'console/page errors: {len(console_errors)}')
    for e in console_errors[:10]:
        print('  ', e)
    print(f'external requests: {len(external_requests)}')
    for e in external_requests[:10]:
        print('  ', e)
    print(f'unexpected POST requests: {len(bad_requests)}')
    for e in bad_requests[:10]:
        print('  ', e)
    check(len(console_errors) == 0, 'console/page errors = 0')
    check(len(external_requests) == 0, 'external requests = 0')
    check(len(bad_requests) == 0, 'unexpected POST requests = 0')
    passed = sum(1 for ok, _ in results if ok)
    print(f'\nE2E: {passed}/{len(results)} checks passed')
    return 0 if passed == len(results) else 1


if __name__ == '__main__':
    sys.exit(main())
