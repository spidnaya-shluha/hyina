#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build.py — собирает всё приложение в один файл dist/index.html.

Зачем: Telegram Mini App удобно хостить одной страницей (GitHub Pages,
Cloudflare Pages, любой статичный хостинг). Шрифты, картинки, стили и скрипты
упаковываются в base64/инлайн, поэтому страница работает офлайн и без
дополнительных запросов.

    python3 build.py            → dist/index.html + novy-god.html

Тяжёлые звуки (песня) не инлайнятся: они копируются в dist/assets/audio
и подключаются ссылкой, иначе один файл распухал бы на мегабайты.
"""
import base64
import mimetypes
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).parent
DIST = ROOT / "dist"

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


def build() -> pathlib.Path:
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
    audio_dir = ROOT / "assets" / "audio"
    man = audio_dir / "manifest.json"
    slots = {}
    external = []
    if man.exists():
        try:
            import json
            data = json.loads(man.read_text(encoding="utf-8"))
            for k, v in data.items():
                if not v or k.startswith("_"):
                    continue
                f = (ROOT / v).resolve()
                if not f.exists():
                    print("  ! нет файла звука:", v)
                    continue
                if f.stat().st_size <= INLINE_LIMIT:
                    slots[k] = data_uri(f)
                    print("  ♪ звук %s → %s (внутри файла)" % (k, v))
                else:
                    slots[k] = v
                    external.append(v)
                    print("  ♪ звук %s → %s (рядом, %.1f МБ)" % (k, v, f.stat().st_size / 1048576))
        except Exception as e:
            print("  ! manifest.json:", e)
    if slots:
        import json
        js = "window.NZ_AUDIO_SLOTS=%s;\nwindow.NZ_AUDIO_LOCKED=true;\n" % json.dumps(slots) + js

    # ── сборка ───────────────────────────────────────────────
    html = html.replace('<link rel="stylesheet" href="css/style.css">', "<style>\n%s\n</style>" % css)
    html = re.sub(
        r'<script src="[^"]+" defer></script>\s*',
        "",
        html,
    )
    html = html.replace("</body>", "<script>\n%s\n</script>\n</body>" % js)

    DIST.mkdir(exist_ok=True)

    # тяжёлые звуки кладём рядом со сборкой
    for rel in external:
        src = (ROOT / rel).resolve()
        dst = (DIST / rel).resolve()
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(src.read_bytes())

    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")

    # копия в корне проекта — удобно открыть и приложить одним файлом
    standalone = ROOT / "novy-god.html"
    standalone.write_text(html, encoding="utf-8")

    kb = out.stat().st_size / 1024
    print("✓ dist/index.html и novy-god.html — %.0f КБ" % kb)
    return out


if __name__ == "__main__":
    build()
