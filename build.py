#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build.py — собирает приложение в статичную папку и в один файл.

Зачем: Telegram Mini App удобно хостить одной страницей (GitHub Pages,
Cloudflare Pages, любой статичный хостинг). Шрифты, картинки, стили и скрипты
упаковываются в base64/инлайн, поэтому страница работает офлайн и без
дополнительных запросов.

    python3 build.py

Что получается:

    docs/index.html      лёгкая версия для публикации (1.8 МБ, звуки-мелочи внутри)
    docs/assets/audio/   тяжёлая песня рядом — грузится только по кнопке «звук»
                         (эта папка и есть GitHub Pages: Settings → Pages → /docs)
    novy-god.html        всё в одном файле, включая песню (~5.6 МБ) — приложить
                         одним вложением или открыть двойным щелчком

Порог INLINE_LIMIT решает, что вкладывать в страницу, а что оставить рядом.
"""
import base64
import json
import mimetypes
import pathlib
import re

ROOT = pathlib.Path(__file__).parent
SITE = ROOT / "docs"

# файлы больше этого размера не упаковываем в base64 — копируем рядом
INLINE_LIMIT = 900_000

MIME = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".woff2": "font/woff2",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
}


def data_uri(path: pathlib.Path) -> str:
    mime = MIME.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    raw = path.read_bytes()
    return "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))


def inline_fonts(css: str) -> str:
    """@font-face url('X.woff2') → data URI (файлы лежат рядом с _fonts.css)."""
    base = ROOT / "assets" / "fonts"

    def rep(m):
        name = m.group(1)
        f = base / name
        if not f.exists():
            print("  ! нет шрифта", name)
            return m.group(0)
        return "url('%s')" % data_uri(f)

    return re.sub(r"url\('([^']+\.woff2)'\)", rep, css)


def render(inline_limit: int, label: str):
    """Собирает страницу. Возвращает (html, список файлов «рядом»)."""
    html = (ROOT / "index.html").read_text(encoding="utf-8")

    # ── CSS ──────────────────────────────────────────────────
    css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
    fonts_css = inline_fonts((ROOT / "assets" / "fonts" / "_fonts.css").read_text(encoding="utf-8"))
    css = re.sub(r"@import url\('\.\./assets/fonts/_fonts\.css'\);\s*", "", css)
    css = fonts_css + "\n" + css

    # картинки внутри CSS (если появятся) — тоже в base64
    def css_asset(m):
        rel = m.group(1)
        f = (ROOT / "css" / rel).resolve()
        if not f.exists():
            f = (ROOT / rel).resolve()
        return "url('%s')" % data_uri(f) if f.exists() else m.group(0)

    css = re.sub(r"url\('([^']+\.(?:webp|png|jpg))'\)", css_asset, css)

    # картинку шкатулки храним один раз — в переменной
    box_uri = data_uri(ROOT / "assets" / "box.webp")
    css = css.replace("var(--box-img, url('%s'))" % box_uri, "var(--box-img)")
    css = ":root{--box-img:url('%s')}\n" % box_uri + css

    # ── JS ───────────────────────────────────────────────────
    scripts = re.findall(r'<script src="([^"]+)" defer></script>', html)
    js_parts = []
    for src in scripts:
        code = (ROOT / src).read_text(encoding="utf-8")
        js_parts.append("/* ===== %s ===== */\n%s" % (src, code))
    js = "\n".join(js_parts)

    # ── картинки в разметке ──────────────────────────────────
    html = html.replace('src="assets/fireplace.webp"', 'src="%s"' % data_uri(ROOT / "assets" / "fireplace.webp"))

    # ── звук: файлы из assets/audio/manifest.json ────────────
    man = ROOT / "assets" / "audio" / "manifest.json"
    slots, external = {}, []
    if man.exists():
        try:
            data = json.loads(man.read_text(encoding="utf-8"))
            for k, v in data.items():
                if not v or k.startswith("_"):
                    continue
                f = (ROOT / v).resolve()
                if not f.exists():
                    print("  ! нет файла звука:", v)
                    continue
                mb = f.stat().st_size / 1048576
                if f.stat().st_size <= inline_limit:
                    slots[k] = data_uri(f)
                    print("  ♪ %s %s → %s (внутри)" % (label, k, v))
                else:
                    slots[k] = v
                    external.append(v)
                    print("  ♪ %s %s → %s (рядом, %.1f МБ)" % (label, k, v, mb))
        except Exception as e:
            print("  ! manifest.json:", e)
    if slots:
        js = "window.NZ_AUDIO_SLOTS=%s;\nwindow.NZ_AUDIO_LOCKED=true;\n" % json.dumps(slots) + js

    # ── сборка ───────────────────────────────────────────────
    html = html.replace('<link rel="stylesheet" href="css/style.css">', "<style>\n%s\n</style>" % css)
    html = re.sub(r'<script src="[^"]+" defer></script>\s*', "", html)
    html = html.replace("</body>", "<script>\n%s\n</script>\n</body>" % js)
    return html, external


def build():
    # 1) лёгкая версия для публикации: тяжёлая музыка лежит рядом
    site_html, external = render(INLINE_LIMIT, "docs")

    SITE.mkdir(exist_ok=True)
    for rel in external:
        src = (ROOT / rel).resolve()
        dst = (SITE / rel).resolve()
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(src.read_bytes())

    out = SITE / "index.html"
    out.write_text(site_html, encoding="utf-8")
    # страховка от Jekyll на GitHub Pages
    (SITE / ".nojekyll").write_text("", encoding="utf-8")
    print("✓ docs/index.html — %.0f КБ (рядом: %s)" % (
        out.stat().st_size / 1024, ", ".join(external) or "ничего"))

    # 2) один файл целиком — приложить, открыть двойным щелчком
    solo_html, _ = render(10 ** 9, "solo")
    standalone = ROOT / "novy-god.html"
    standalone.write_text(solo_html, encoding="utf-8")
    print("✓ novy-god.html — %.1f МБ (всё внутри, включая песню)" % (
        standalone.stat().st_size / 1048576))
    return out


if __name__ == "__main__":
    build()
