#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bot.py — Telegram Mini App «До Нового года».

Кнопки открывают Web App. Токен берётся только из переменной окружения:

    export BOT_TOKEN="123456:AA..."
    export WEBAPP_URL="https://ваш-домен/index.html"
    python3 bot.py

Как открыть сцену:
  * в личке      — /start, плюс нативная кнопка меню «Открыть отсчёт» в поле ввода;
  * в группе     — /menu (или бот сам предложит меню, когда его добавят в чат).
    Сообщение с кнопкой можно закрепить — тогда «Открыть отсчёт» будет
    всё время на виду у всех участников.

Зависимостей нет — только стандартная библиотека (long polling).
Для продакшена лучше webhook и systemd-юнит; ниже достаточно для запуска.
"""
import json
import os
import socket
import sys
import time
import urllib.parse
import urllib.request

# Часть сетей (например, мобильный интернет) не отдаёт маршруты для IPv6,
# при этом DNS возвращает IPv6-адрес раньше IPv4. Из-за этого Telegram API
# становится недостижимым. Пробуем сначала IPv4, иначе — обычный резолв.
_orig_getaddrinfo = socket.getaddrinfo


def _prefer_ipv4(host, port, family=0, type=0, proto=0, flags=0):
    try:
        return _orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)
    except OSError:
        return _orig_getaddrinfo(host, port, family, type, proto, flags)


socket.getaddrinfo = _prefer_ipv4

TOKEN = os.environ.get("BOT_TOKEN", "").strip()
WEBAPP_URL = os.environ.get("WEBAPP_URL", "").strip()
API = "https://api.telegram.org/bot%s/" % TOKEN
BOT_ID = None  # заполняется в main() из getMe

TEXT = (
    "*До Нового года* ❄️\n\n"
    "Шкатулка с карманными часами, камин и живой снег:\n"
    "он падает по своим законам, липнет к дереву и бархату — "
    "и его можно смахнуть рукой.\n\n"
    "Отсчёт идёт до полуночи по UTC+10."
)

MENU_TEXT = (
    "❄️ *Отсчёт до Нового года*\n\n"
    "Живая сцена: шкатулка с часами у камина и снег, "
    "который можно смахнуть рукой.\n\n"
    "Чтобы кнопка была всегда на виду — закрепите это сообщение в чате."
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


def webapp_button(label):
    """Inline-кнопка, открывающая Web App."""
    return {"text": label, "web_app": {"url": WEBAPP_URL}}


def set_menu_button():
    """Нативная кнопка меню бота «Открыть отсчёт» (у всех пользователей)."""
    if not WEBAPP_URL.startswith("https://"):
        return
    call("setMenuButton", type="web_app", text="Открыть отсчёт ⌛️",
         web_app={"url": WEBAPP_URL})


def send_greeting(chat_id, message_id=None):
    kb = {"inline_keyboard": [[webapp_button("Открыть шкатулку ⌛️")]]}
    kwargs = {"chat_id": chat_id, "text": TEXT, "parse_mode": "Markdown",
              "reply_markup": json.dumps(kb)}
    if message_id:
        return call("editMessageText", message_id=message_id, **kwargs)
    return call("sendMessage", **kwargs)


def send_menu(chat_id, pin=False):
    """Сообщение-«меню» с кнопкой «Открыть отсчёт» (для групп и лички).

    pin=True — попробовать сразу закрепить сообщение (сработает, если бот
    админ группы); если закрепить не вышло, бот просто оставляет сообщение.
    """
    kb = {"inline_keyboard": [[webapp_button("Открыть отсчёт ⌛️")]]}
    res = call("sendMessage", chat_id=chat_id, text=MENU_TEXT,
               parse_mode="Markdown", reply_markup=json.dumps(kb))
    if pin and res and res.get("ok"):
        mid = res["result"]["message_id"]
        call("pinChatMessage", chat_id=chat_id, message_id=mid,
             disable_notification=True)
    return res


def handle(update):
    msg = update.get("message") or update.get("edited_message")
    if not msg:
        return
    text = (msg.get("text") or "").strip()
    chat_id = msg["chat"]["id"]
    chat_type = msg["chat"].get("type", "")
    is_group = chat_type in ("group", "supergroup")

    # Бота добавили в группу — сразу предлагаем закрепляемое «меню».
    new_members = msg.get("new_chat_members") or []
    if BOT_ID and any(m.get("id") == BOT_ID for m in new_members):
        send_menu(chat_id, pin=True)
        return

    if text.startswith("/start"):
        if not WEBAPP_URL.startswith("https://"):
            call("sendMessage", chat_id=chat_id,
                 text="Сначала задайте WEBAPP_URL (https) в переменных окружения.")
            return
        send_greeting(chat_id)
    elif text.startswith("/menu") or (is_group and text.lower().startswith("меню")):
        if not WEBAPP_URL.startswith("https://"):
            call("sendMessage", chat_id=chat_id,
                 text="Сначала задайте WEBAPP_URL (https) в переменных окружения.")
            return
        send_menu(chat_id, pin=is_group)
    elif text.startswith("/help"):
        call("sendMessage", chat_id=chat_id,
             text="/start — приветствие с кнопкой;\n"
                  "/menu — кнопка «Открыть отсчёт» для группы.")


def main():
    global BOT_ID
    if not TOKEN:
        sys.exit("Не задан BOT_TOKEN")
    if not WEBAPP_URL:
        print("! WEBAPP_URL не задан — /start ответит подсказкой", file=sys.stderr)

    me = call("getMe")
    if not me or not me.get("ok"):
        sys.exit("Не удалось получить бота: проверьте BOT_TOKEN")
    BOT_ID = me["result"]["id"]
    print("Бот @%s запущен. Web App: %s" % (me["result"]["username"], WEBAPP_URL or "—"))
    set_menu_button()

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
