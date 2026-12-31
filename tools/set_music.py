#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
set_music.py — подключить песню к сцене.

Песня играет петлёй без паузы: движок кроссфейда (5 с) живёт в js/audio.js,
здесь только нужный файл на месте и запись в manifest.json.

    python3 tools/set_music.py ~/Downloads/neffex-christmas.mp3
    python3 tools/set_music.py --off          # выключить музыку

Файл копируется в assets/audio/song.mp3 (без перекодирования).
"""
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
AUDIO = ROOT / "assets" / "audio"
MANIFEST = AUDIO / "manifest.json"
TARGET = AUDIO / "song.mp3"


def read_manifest() -> dict:
    try:
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    except Exception:
        return {}


def write_manifest(data: dict) -> None:
    data.setdefault("_", "Пути к звукам относительно index.html. Пустая строка = канал синтезируется.")
    MANIFEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    args = [a for a in sys.argv[1:] if a.strip()]
    if not args:
        print(__doc__.strip())
        return 2

    data = read_manifest()

    if args[0] in ("--off", "-off", "off"):
        data["music"] = ""
        write_manifest(data)
        print("♪ музыка выключена (music: \"\")")
        return 0

    src = pathlib.Path(args[0]).expanduser()
    if not src.exists():
        print("! нет файла:", src)
        return 1
    if src.suffix.lower() not in (".mp3", ".m4a", ".ogg", ".wav", ".aac", ".flac"):
        print("! не похоже на аудио:", src.name)
        return 1

    shutil.copyfile(src, TARGET)
    data["music"] = "assets/audio/song.mp3"
    write_manifest(data)

    size = TARGET.stat().st_size / 1048576
    print("♪ %s → assets/audio/song.mp3 (%.1f МБ)" % (src.name, size))
    print("  петля без пауз, кроссфейд 5 с; собрать: python3 build.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
