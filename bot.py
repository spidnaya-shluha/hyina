#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bot.py — Telegram Mini App «До Нового года».

Кнопка открывает Web App. Токен берётся только из переменной окружения:

    export BOT_TOKEN="123456:AA..."
    export WEBAPP_URL="https://ваш-домен/index.html"
    python3 bot.py

Зависимостей нет — только стандартная библиотека (long polling).
Для продакшена лучше webhook и systemd-юнит; ниже достаточно для запуска.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

TOKEN = os.environ.get("BOT_TOKEN", "").strip()
WEBAPP_URL = os.environ.get("WEBAPP_URL", "").strip()
API = "https://api.telegram.org/bot%s/" % TOKEN

TEXT = (
    "*До Нового года* ❄️\n\n"
    "Шкатулка с карманными часами, камин и живой снег:\n"
    "он падает по своим законам, липнет к дереву и бархату — "
    "и его можно смахнуть рукой.\n\n"
    "Отсчёт идёт до полуночи по UTC+10."
)


def call(method, **params):
    """Вызов Telegram Bot API."""
    data = json.dumps(params, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        API + method,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:  # noqa: F821
        print("[HTTPError]", method, e.read().decode("utf-8", "replace"), file=sys.stderr)
    except Exception as e:  # сеть, таймауты
        print("[error]", method, e, file=sys.stderr)
    return None


def send_greeting(chat_id, message_id=None):
    kb = {
        "inline_keyboard": [[{
            "text": "Открыть шкатулку ⌛️",
            "web_app": {"url": WEBAPP_URL},
        }]]
    }
    kwargs = {"chat_id": chat_id, "text": TEXT, "parse_mode": "Markdown",
              "reply_markup": json.dumps(kb)}
    if message_id:
        return call("editMessageText", message_id=message_id, **kwargs)
    return call("sendMessage", **kwargs)


def handle(update):
    msg = update.get("message") or update.get("edited_message")
    if not msg:
        return
    text = (msg.get("text") or "").strip()
    chat_id = msg["chat"]["id"]

    if text.startswith("/start"):
        if not WEBAPP_URL.startswith("https://"):
            call("sendMessage", chat_id=chat_id,
                 text="Сначала задайте WEBAPP_URL (https) в переменных окружения.")
            return
        send_greeting(chat_id)
    elif text.startswith("/help"):
        call("sendMessage", chat_id=chat_id,
             text="Отправьте /start — появится кнопка с таймером.")


def main():
    if not TOKEN:
        sys.exit("Не задан BOT_TOKEN")
    if not WEBAPP_URL:
        print("! WEBAPP_URL не задан — /start ответит подсказкой", file=sys.stderr)

    me = call("getMe")
    if not me or not me.get("ok"):
        sys.exit("Не удалось получить бота: проверьте BOT_TOKEN")
    print("Бот @%s запущен. Web App: %s" % (me["result"]["username"], WEBAPP_URL or "—"))

    offset = 0
    while True:
        try:
            params = {"timeout": 30, "offset": offset,
                      "allowed_updates": json.dumps(["message", "edited_message"])}
            res = call("getUpdates", **params)
            if not res or not res.get("ok"):
                time.sleep(3)
                continue
            for upd in res["result"]:
                offset = upd["update_id"] + 1
                try:
                    handle(upd)
                except Exception as e:
                    print("[handler]", e, file=sys.stderr)
        except KeyboardInterrupt:
            print("\nвыход")
            break
        except Exception as e:
            print("[loop]", e, file=sys.stderr)
            time.sleep(2)


if __name__ == "__main__":
    main()
