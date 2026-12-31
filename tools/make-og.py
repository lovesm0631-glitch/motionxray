"""Generates src/og.png (KO, 1200x630), src/og-en.png (EN), @2x variants and src/favicon.ico
in the Motion X-Ray palette. Needs Pillow + a CJK font.
"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
def _font_roots():
    roots = []
    env_dir = os.environ.get("MOTIONXRAY_FONT_DIR")
    if env_dir:
        roots.append(env_dir)
    roots += [
        "/usr/share/fonts",
        "/usr/local/share/fonts",
        os.path.expanduser("~/.local/share/fonts"),
        os.path.expanduser("~/.fonts"),
        "/Library/Fonts",
        "/System/Library/Fonts",
        os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts"),
    ]
    return [r for r in roots if r and os.path.isdir(r)]


def _find_cjk_font(names):
    """Return the first existing font file whose basename is in `names`, searching system font folders."""
    roots = _font_roots()
    for name in names:
        for root in roots:
            for base, dirs, files in os.walk(root):
                if len(os.path.relpath(base, root).split(os.sep)) > 4:
                    dirs[:] = []
                    continue
                if name in files:
                    return os.path.join(base, name)
    return None


FONT = _find_cjk_font([
    "NotoSansCJKkr-Regular.ttf",
    "NotoSansCJK-Regular.ttc",
    "NotoSansCJKkr-Regular.otf",
    "NanumGothic.ttf",
    "AppleSDGothicNeo.ttc",
    "AppleGothic.ttf",
    "malgun.ttf",
])
FONT_B = _find_cjk_font([
    "NotoSansCJKkr-Bold.ttf",
    "NotoSansCJK-Bold.ttc",
    "NotoSansCJKkr-Bold.otf",
    "NanumGothicBold.ttf",
    "AppleSDGothicNeo.ttc",
    "malgunbd.ttf",
]) or FONT
if not FONT:
    raise SystemExit(
        "No CJK font found. Install Noto Sans CJK / NanumGothic, or set MOTIONXRAY_FONT_DIR to a folder containing NotoSansCJKkr-Regular.ttf."
    )

BG = "#F5F6F8"
SURFACE = "#FFFFFF"
SURFACE2 = "#F2F1F7"
LINE = "#E2E0E8"
INK = "#17161A"
INK2 = "#4B4A52"
MUTED = "#6C6B75"
BRAND = "#0F766E"
BRAND_SOFT = "#E6F4F2"
BRAND_SOFT2 = "#99F6E4"
BAD = "#B42318"
WARN = "#8A5300"
OK = "#0E700E"
MAGENTA = "#E600C8"

TEXT = {
    "ko": {
        "kicker": "배포 전에 모션을 엑스레이하세요.",
        "title1": "정적 CSS 검사는 통과했다.",
        "title2": "그런데 페이지는 아직 움직인다.",
        "sub1": "실제 Chromium에 prefers-reduced-motion: reduce를 켜고 스크롤·호버·클릭을",
        "sub2": "유발해 JS rAF·GSAP·WAAPI·패럴랙스·자동재생을 전/차이/후 증거로 잡습니다.",
        "chips": ["실제 reduced-motion 실측", "전/픽셀차이/후 증거", "무료 MIT CLI"],
        "proof": "내장 샘플 · Aurora Studio",
        "score": "16",
        "score_l": "모션 점수 · 정적 CSS는 통과",
        "kpis": [("11", "모션 트레이스"), ("22", "위반"), ("3", "루프·자동재생"), ("100", "고친 뒤")],
        "rows": [("reduced-motion 설정 준수", "11 fail"), ("2.3.3 상호작용 애니메이션", "8 fail"), ("2.2.2 일시정지·중지·숨기기", "3 fail")],
        "bottom": "motionxray.vercel.app · GitHub: lovesm0631-glitch/motionxray",
        "colophon": "실제 Chromium · reduced-motion 켠 채 실측 · 실제 픽셀",
    },
    "en": {
        "kicker": "Before you ship, X-ray motion.",
        "title1": "Static CSS checks pass.",
        "title2": "Your page still moves.",
        "sub1": "Real Chromium with prefers-reduced-motion: reduce scrolls, hovers and clicks,",
        "sub2": "catching JS rAF, GSAP, WAAPI, parallax and autoplay with before/diff/after evidence.",
        "chips": ["Real reduced-motion run", "Before/diff/after evidence", "Free MIT CLI"],
        "proof": "Built-in sample · Aurora Studio",
        "score": "16",
        "score_l": "Motion score · static CSS view PASS",
        "kpis": [("11", "Motion traces"), ("22", "Violations"), ("3", "Loops / autoplay"), ("100", "After fix")],
        "rows": [("reduced-motion honoured", "11 fail"), ("2.3.3 Animation from Interactions", "8 fail"), ("2.2.2 Pause, Stop, Hide", "3 fail")],
        "bottom": "motionxray.vercel.app · GitHub: lovesm0631-glitch/motionxray",
        "colophon": "Real Chromium · measured with reduced motion on · real pixels",
    },
}


def font(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT, size)


def rounded(draw, box, r, fill=None, outline=None, width=1):
    draw.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def make(lang, scale=1):
    W, H = 1200 * scale, 630 * scale
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    t = TEXT[lang]

    d.rectangle([0, 0, W, 190 * scale], fill="#E9F5F3")
    d.ellipse([-160 * scale, -220 * scale, 520 * scale, 260 * scale], fill="#DBF0EC")
    d.ellipse([900 * scale, -260 * scale, 1400 * scale, 220 * scale], fill="#E3F3F6")

    x = 70 * scale
    y = 58 * scale
    kicker = t["kicker"]
    kw = d.textlength(kicker, font=font(15 * scale, True)) + 26 * scale
    rounded(d, [x, y, x + kw, y + 32 * scale], 16 * scale, fill=BRAND_SOFT, outline=BRAND_SOFT2, width=max(1, scale))
    d.text((x + 13 * scale, y + 7 * scale), kicker, font=font(15 * scale, True), fill=BRAND)

    y = 112 * scale
    d.text((x, y), t["title1"], font=font(44 * scale, True), fill=INK)
    y += 54 * scale
    d.text((x, y), t["title2"], font=font(44 * scale, True), fill=BRAND)
    y += 70 * scale
    d.text((x, y), t["sub1"], font=font(17 * scale), fill=INK2)
    y += 26 * scale
    d.text((x, y), t["sub2"], font=font(17 * scale), fill=INK2)

    y += 44 * scale
    cx = x
    for c in t["chips"]:
        w = d.textlength(c, font=font(14 * scale, True)) + 26 * scale
        rounded(d, [cx, y, cx + w, y + 34 * scale], 17 * scale, fill=SURFACE, outline=LINE, width=max(1, scale))
        d.text((cx + 13 * scale, y + 8 * scale), c, font=font(14 * scale, True), fill=INK2)
        cx += w + 10 * scale

    # mini before | diff | after strip
    y = 410 * scale
    panels = ["before", "diff", "after"]
    px = x
    pw, ph = 128 * scale, 72 * scale
    for name in panels:
        rounded(d, [px, y, px + pw, y + ph], 10 * scale, fill=SURFACE, outline=LINE, width=max(1, scale))
        if name == "diff":
            for (a, b, c2, d2) in [(22, 16, pw - 22, 24), (22, 16, 30, ph - 16), (pw - 30, 16, pw - 22, ph - 16), (22, ph - 24, pw - 22, ph - 16)]:
                d.rectangle([px + a * scale, y + b * scale, px + c2 * scale, y + d2 * scale], fill=MAGENTA)
        else:
            off = 0 if name == "before" else 8 * scale
            d.ellipse([px + 44 * scale + off, y + 14 * scale, px + 84 * scale + off, y + 54 * scale], fill="#FDE68A" if name == "after" else "#FEF3C7")
            d.ellipse([px + 58 * scale + off, y + 28 * scale, px + 70 * scale + off, y + 40 * scale], fill=BRAND)
        px += pw + 10 * scale
    d.text((x, y + ph + 14 * scale), t["bottom"], font=font(13 * scale), fill=MUTED)

    cx1, cy1, cx2, cy2 = 700 * scale, 64 * scale, 1140 * scale, 566 * scale
    rounded(d, [cx1, cy1, cx2, cy2], 22 * scale, fill=SURFACE, outline=LINE, width=max(1, 2 * scale))
    d.text((cx1 + 24 * scale, cy1 + 20 * scale), t["proof"], font=font(14 * scale, True), fill=INK2)
    d.text((cx1 + 24 * scale, cy1 + 44 * scale), t["score"], font=font(76 * scale, True), fill=BAD)
    sw = d.textlength(t["score"], font=font(76 * scale, True))
    d.text((cx1 + 32 * scale + sw, cy1 + 88 * scale), "/ 100 · " + t["score_l"], font=font(13 * scale, True), fill=MUTED)

    ky = cy1 + 148 * scale
    kw = (cx2 - cx1 - 48 * scale - 24 * scale) / 4
    for i, (num, lab) in enumerate(t["kpis"]):
        bx = cx1 + 24 * scale + i * (kw + 8 * scale)
        rounded(d, [bx, ky, bx + kw, ky + 62 * scale], 10 * scale, fill=SURFACE2, outline=LINE, width=max(1, scale))
        color = BAD if i == 1 else WARN if i == 2 else OK if i == 3 else INK
        d.text((bx + kw / 2 - d.textlength(num, font=font(24 * scale, True)) / 2, ky + 6 * scale), num, font=font(24 * scale, True), fill=color)
        d.text((bx + kw / 2 - d.textlength(lab, font=font(11 * scale)) / 2, ky + 38 * scale), lab, font=font(11 * scale), fill=MUTED)

    ry = ky + 82 * scale
    for i, (name, val) in enumerate(t["rows"]):
        yy = ry + i * 48 * scale
        rounded(d, [cx1 + 24 * scale, yy, cx2 - 24 * scale, yy + 38 * scale], 9 * scale, fill="#FAF9FD", outline=LINE, width=max(1, scale))
        d.text((cx1 + 38 * scale, yy + 9 * scale), name, font=font(13 * scale, True), fill=INK)
        vw = d.textlength(val, font=font(12 * scale, True))
        d.text((cx2 - 38 * scale - vw, yy + 11 * scale), val, font=font(12 * scale, True), fill=BAD if "fail" in val else MUTED)

    d.text((cx1 + 24 * scale, cy2 - 40 * scale), t["colophon"], font=font(12 * scale), fill=MUTED)
    return img


def main():
    for lang, name in (("ko", "og.png"), ("en", "og-en.png")):
        img = make(lang, 1)
        img.save(os.path.join(SRC, name))
        img2 = make(lang, 2)
        img2.save(os.path.join(SRC, name.replace(".png", "@2x.png")))
    icon = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    dd = ImageDraw.Draw(icon)
    rounded(dd, [10, 10, 246, 246], 56, fill=BRAND)
    dd.ellipse([70, 70, 186, 186], outline="#FFFFFF", width=16)
    dd.ellipse([104, 104, 152, 152], fill="#FFFFFF")
    dd.arc([92, 92, 164, 164], 200, 60, fill="#FFFFFF", width=14)
    icon.save(os.path.join(SRC, "favicon.ico"), sizes=[(48, 48), (32, 32), (16, 16)])
    print("wrote og.png, og-en.png, @2x variants and favicon.ico")


if __name__ == "__main__":
    main()
