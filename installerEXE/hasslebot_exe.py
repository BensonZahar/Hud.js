import os
import sys
import subprocess
import tempfile
import shutil
import zipfile
import requests
from pathlib import Path
import time
import customtkinter as ctk
from datetime import datetime
import json
import threading
import socket
import platform
import base64
import re
from tkinter import messagebox, filedialog

# ──────────────────────────────────────────────────────────────────────────────
# VK: страница → числовой peer_id (ник / id / ссылка), проверка ключа сообщества
# ──────────────────────────────────────────────────────────────────────────────
VK_API_VERSION = "5.199"
_WS_RE = r"[\s\u200b\u200c\u200d\ufeff\u00a0]+"

def vk_normalize_page(text):
    """'pelsak' / '@pelsak' / 'vk.com/pelsak' / 'https://vk.com/id123' / '123' / 'id123'
    → ('id', 123) | ('name', 'pelsak') | ('group', 'club1') | (None, текст)"""
    s = re.sub(_WS_RE, "", text or "")
    s = re.sub(r"^(?:https?://)?(?:m\.)?(?:vk\.com|vk\.ru)/", "", s, flags=re.I)
    s = s.split("?")[0].split("#")[0].strip("/").lstrip("@")
    if re.fullmatch(r"\d{1,12}", s):
        return ("id", int(s))
    m = re.fullmatch(r"id(\d{1,12})", s, re.I)
    if m:
        return ("id", int(m.group(1)))
    if re.fullmatch(r"(?:club|public|event)\d+", s, re.I):
        return ("group", s)
    if re.fullmatch(r"[A-Za-z0-9_.]{2,64}", s):
        return ("name", s)
    return (None, s)

def vk_resolve_peer(key, page):
    """Возвращает (peer_id, None) или (None, текст_ошибки).
    Числовой id берём как есть; ник переводим через utils.resolveScreenName (запасной путь — users.get).
    Заодно проверяется, что ключ сообщества принят VK (ошибка 5)."""
    kind, val = vk_normalize_page(page)
    if kind == "id":
        return val, None
    if kind == "group":
        return None, "Это адрес сообщества. Нужна ваша личная страница (ник, id или ссылка)."
    if kind is None:
        return None, "Не понял адрес страницы. Пример: pelsak, id123456 или https://vk.com/pelsak"

    def call(method, **params):
        params.update(access_token=key, v=VK_API_VERSION)
        return requests.get("https://api.vk.com/method/" + method, params=params, timeout=8).json()

    bad_key = "VK не принял ключ сообщества (удалён или скопирован не полностью)."
    try:
        d = call("utils.resolveScreenName", screen_name=val)
        if "error" in d:
            if d["error"].get("error_code") == 5:
                return None, bad_key
            # другая ошибка: метод может быть недоступен для ключа сообщества — пробуем users.get ниже
        else:
            resp = d.get("response")
            if isinstance(resp, dict) and resp.get("object_id"):
                if resp.get("type") == "user":
                    return int(resp["object_id"]), None
                return None, "«%s» — это не страница человека (тип: %s)." % (val, resp.get("type"))
            if resp in ([], None, {}):
                return None, "Страница «%s» не найдена." % val
        d = call("users.get", user_ids=val)
        if "error" in d:
            if d["error"].get("error_code") == 5:
                return None, bad_key
            return None, "VK ответил ошибкой: %s. Укажите числовой id страницы." % d["error"].get("error_msg", "?")
        resp = d.get("response") or []
        if resp:
            return int(resp[0]["id"]), None
        return None, "Страница «%s» не найдена." % val
    except requests.RequestException:
        return None, "Нет связи с VK. Проверьте интернет или укажите числовой id страницы."
    except (ValueError, KeyError, TypeError):
        return None, "Неожиданный ответ VK. Укажите числовой id страницы."


# ──────────────────────────────────────────────────────────────────────────────
# Буфер обмена в любой раскладке.
# Tk привязывает Ctrl+C / Ctrl+V / Ctrl+X / Ctrl+A к ЛАТИНСКИМ клавишам (keysym), поэтому при русской
# раскладке (Ctrl+м, Ctrl+с, Ctrl+ч, Ctrl+ф) вставка и копирование молча не работают.
# Здесь добавляем обработку по физической клавише (виртуальный код Windows) + контекстное меню по ПКМ,
# и принудительно отдаём окну фокус клавиатуры при клике в поле (окна без рамки иначе его не получают).
# ──────────────────────────────────────────────────────────────────────────────
_CLIP_CLASSES = ("Entry", "Text", "TEntry", "TCombobox", "Spinbox")
_CLIP_VK = {86: "paste", 67: "copy", 88: "cut", 65: "all"}     # V, C, X, A


def _clip_do(widget, action):
    try:
        if action == "paste":
            widget.event_generate("<<Paste>>")
        elif action == "copy":
            widget.event_generate("<<Copy>>")
        elif action == "cut":
            widget.event_generate("<<Cut>>")
        elif action == "all":
            if widget.winfo_class() == "Text":
                widget.tag_add("sel", "1.0", "end-1c")
                widget.mark_set("insert", "end-1c")
            else:
                widget.select_range(0, "end")
                widget.icursor("end")
    except Exception:
        pass


def install_clipboard_hotkeys(root):
    """Вызывать один раз после создания главного окна: работает во всех окнах и диалогах приложения."""
    import tkinter as _tk

    def _on_ctrl_key(event):
        try:
            if event.widget.winfo_class() not in _CLIP_CLASSES:
                return None
        except Exception:
            return None
        # Латиница: Tk уже обработал сам, повторять нельзя (будет двойная вставка)
        if str(event.keysym).lower() in ("v", "c", "x", "a"):
            return None
        if event.state & 0x20000:            # Alt / AltGr — это не копирование
            return None
        action = _CLIP_VK.get(event.keycode)
        if not action:
            return None
        _clip_do(event.widget, action)
        return "break"

    def _on_click(event):
        # Окно без рамки (overrideredirect) не получает фокус клавиатуры само — забираем его при клике в поле
        try:
            w = event.widget
            if w.winfo_class() not in _CLIP_CLASSES:
                return
            if w.focus_displayof() is None:
                w.winfo_toplevel().focus_force()
            w.after(1, w.focus_set)
        except Exception:
            pass

    def _on_right_click(event):
        w = event.widget
        try:
            if w.winfo_class() not in _CLIP_CLASSES:
                return None
            w.focus_set()
            menu = _tk.Menu(
                w, tearoff=0, bg="#1a1a1a", fg="#e5e5e5", activebackground="#3a3a3a",
                activeforeground="#ffffff", bd=0, relief="flat",
            )
            menu.add_command(label="Вырезать", command=lambda: _clip_do(w, "cut"))
            menu.add_command(label="Копировать", command=lambda: _clip_do(w, "copy"))
            menu.add_command(label="Вставить", command=lambda: _clip_do(w, "paste"))
            menu.add_separator()
            menu.add_command(label="Выделить всё", command=lambda: _clip_do(w, "all"))
            try:
                menu.tk_popup(event.x_root, event.y_root)
            finally:
                menu.grab_release()
        except Exception:
            pass
        return "break"

    root.bind_all("<Control-KeyPress>", _on_ctrl_key, add="+")
    root.bind_all("<Button-1>", _on_click, add="+")
    root.bind_all("<Button-3>", _on_right_click, add="+")

# ──────────────────────────────────────────────────────────────────────────────
# Один экземпляр: как в AHK-установщике и в Hassle Launcher (requestSingleInstanceLock).
# Сколько раз ни запускай, работает одна копия: лишние запуски тихо закрываются,
# а окно уже запущенной разворачивается и выходит на передний план.
# ──────────────────────────────────────────────────────────────────────────────
_SINGLE_MUTEX_NAME = "Local\\HassleBot_SingleInstance"
_SINGLE_WINDOW_TITLES = ("HassleBot",)
_single_mutex = None            # держим дескриптор до конца процесса: ОС сама освободит мьютекс


def _acquire_single_instance() -> bool:
    """True - мы первые (или проверку сделать не удалось); False - программа уже запущена."""
    global _single_mutex
    if platform.system() != "Windows":
        return True
    try:
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
        k32.CreateMutexW.restype = wintypes.HANDLE
        handle = k32.CreateMutexW(None, False, _SINGLE_MUTEX_NAME)
        if not handle:
            return True                          # мьютекс не создался - не мешаем запуску
        _single_mutex = handle
        return ctypes.get_last_error() != 183    # 183 = ERROR_ALREADY_EXISTS
    except Exception:
        return True


def _focus_existing_window():
    """Разворачивает окно уже запущенной программы (если оно на экране или свёрнуто)."""
    try:
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        found = []
        proc_t = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def _cb(hwnd, _lp):
            if user32.IsWindowVisible(hwnd):
                n = user32.GetWindowTextLengthW(hwnd)
                if n:
                    buf = ctypes.create_unicode_buffer(n + 1)
                    user32.GetWindowTextW(hwnd, buf, n + 1)
                    if buf.value in _SINGLE_WINDOW_TITLES:
                        found.append(hwnd)
            return True

        user32.EnumWindows(proc_t(_cb), 0)
        for hwnd in found:
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, 9)       # SW_RESTORE
            user32.SetForegroundWindow(hwnd)
    except Exception:
        pass


# ──────────────────────────────────────────────────────────────────────────────
# DPAPI — шифрование локальных данных (только текущий пользователь Windows)
# ──────────────────────────────────────────────────────────────────────────────

def _win_dpapi_encrypt(data: bytes) -> bytes:
    import ctypes
    import ctypes.wintypes

    class DATA_BLOB(ctypes.Structure):
        _fields_ = [
            ("cbData", ctypes.wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_char))
        ]

    buf = ctypes.create_string_buffer(data, len(data))
    blob_in = DATA_BLOB(
        len(data),
        ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))
    )
    blob_out = DATA_BLOB()

    ok = ctypes.windll.crypt32.CryptProtectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)
    )
    if not ok:
        raise OSError("CryptProtectData failed")

    encrypted = ctypes.string_at(blob_out.pbData, blob_out.cbData)
    ctypes.windll.kernel32.LocalFree(blob_out.pbData)
    return encrypted


def _win_dpapi_decrypt(data: bytes) -> bytes:
    import ctypes
    import ctypes.wintypes

    class DATA_BLOB(ctypes.Structure):
        _fields_ = [
            ("cbData", ctypes.wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_char))
        ]

    buf = ctypes.create_string_buffer(data, len(data))
    blob_in = DATA_BLOB(
        len(data),
        ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))
    )
    blob_out = DATA_BLOB()

    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)
    )
    if not ok:
        raise OSError("CryptUnprotectData failed")

    decrypted = ctypes.string_at(blob_out.pbData, blob_out.cbData)
    ctypes.windll.kernel32.LocalFree(blob_out.pbData)
    return decrypted



def resource_path(relative_path):
    """Получение абсолютного пути к ресурсу, работает как в разработке, так и в .exe"""
    try:
        base_path = sys._MEIPASS
    except AttributeError:
        base_path = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base_path, relative_path)


# ── Логотип и шрифты с GitHub ────────────────────────────────────────────────
# Файлы лежат прямо в репозитории в папке HassleB: logo.png и шрифты .ttf
# (можно и в подпапке fonts - пробуются оба варианта).
# При первом запуске скачиваются в %LOCALAPPDATA%\HassleBot\assets и дальше берутся
# из кэша. Нет сети / файла на GitHub -> используются локальные (рядом со скриптом / из exe).
ASSETS_BASE = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/HassleB/"
ASSET_FILES = [
    "logo.png",
    "fonts/OpenSans-Regular.ttf",
    "fonts/OpenSans-SemiBold.ttf",
    "fonts/OpenSansCondensed-SemiBoldItalic.ttf",
    "fonts/OpenSansCondensed-BoldItalic.ttf",
]


def _assets_cache_dir():
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "HassleBot", "assets")


def ensure_assets():
    """Докачивает недостающие файлы в кэш. Любые сетевые ошибки не критичны."""
    cache = _assets_cache_dir()
    for rel in ASSET_FILES:
        dst = os.path.join(cache, *rel.split("/"))
        if os.path.exists(dst):
            continue
        data = None
        # сначала HassleB/fonts/имя.ttf, затем HassleB/имя.ttf
        for name in dict.fromkeys((rel, os.path.basename(rel))):
            try:
                r = requests.get(ASSETS_BASE + name, timeout=5)
            except Exception:
                return  # нет сети - не ждём таймауты по каждому файлу
            if r.status_code == 200 and r.content:
                data = r.content
                break
        if data is None:
            continue
        try:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            tmp = dst + ".tmp"
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, dst)
        except Exception:
            continue


def asset_path(rel):
    """Сначала кэш с GitHub, иначе локальный файл (resource_path)."""
    cached = os.path.join(_assets_cache_dir(), *rel.split("/"))
    return cached if os.path.exists(cached) else resource_path(rel)


# Значок для сайдбара (золотая «H» из AHK-установщика), вшит в код:
# не зависит ни от logo.png, ни от сети, ни от того, что упаковал exe
_SIDE_LOGO_B64 = (
    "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"
    "psMTQisAAAAASUVORK5CYII="
)


# Те же значки готовыми PNG разных размеров (высота в пикселях): для случая, когда Pillow
# в сборке нет и картинку через него не нарисовать. Показываются через tk.PhotoImage.
_SIDE_LOGO_TK = {
    58: (
        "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"
    ),
    73: (
        "iVBORw0KGgoAAAANSUhEUgAAAFsAAABJCAYAAABSKFoJAAAnw0lEQVR42u28eZidV3Xm+1t7f8MZa5JKVaqSPEsYybZsK8TYEGzG"
        "MFwDbiIzhFxyoXGeQAYgCTfpm+6yCFMn3Z0LlzTYQOhghkblALHBGBssCUuWZVuzSrKGklQqlVRVUs1n+oa99/3jOyU7xBi5MVid"
        "J+d56nk0nPrO97177Xe9611rHzgPXwKMPHFP4dSpnUXnXOCck5/5XhFcX59y7mhubGx96fgj6/L82+vcXg7k+PF1eedGCoNbvvq2"
        "J+//xOUAzvWpZ3y/c9o5J/s2/I9bDj72nZude6IwMnJP4Xx8NnVeAe2cnHzinvxSnZNje/a9ozEx/NXK0PbWZ/udbXf+nhIRN/7E"
        "dy8OXPTl8cH4mp7qjOdGnij8G9jPAvTorrsKPavh+Ci/5xPdOXfqUFhrJHMA3P7Mv7e6fcqCMHdo8xk1eahTlRZ+7ehpczXhuHdq"
        "5w+L/wb2M0X0tnvz3ate7Ya2mQ8Y+JsDO7foeHYi8Z2XPAvWbBgYF3AExU51bN9WN3Fs90Wlpdd87eiRqWu6VxXV+QS4Oh+AHh7e"
        "kutZ/RI5+uiGP7TY/7z1R99Vex75sVOCTtK6PBvY869iziepR7L+yx+L62MHlua7rvz6kU17XtrdW1SnTp0fgL+gYLs+p05uuze/"
        "dOn1cnj9tz/kTO3T29ffKzvW/9CJMaLTeiKJSs8FbA3EqWX/sRl96O5Pmsrood7S0uu+dnTf7hu6uwM5HyJcvaDUcfO9uZ7VN8vg"
        "Q3/3EaX4+PZHNtl9WzcxMpnIXD1FC4g2ci7XM4CnFYcnDGcm63r8+582U6cOLypddP1XDz185KbuVb0vOODqhQG6T+3adVfhLNDi"
        "/mrnY4/Zga2b5dFjddkxUkdjcQ5R2j83sA3kPEeSpvx/G8/w5NC03v3NT9rx4YOLWi645msDD299/QsNuHohInrbtp7cqlW/I4ce"
        "/Ns/FczHdu3caXc/9ogMnIpl33RIazEkH2jAJd7kdJT95tqf/zBKyPvC8armc1sjDg1NqMfv+qQdHTrY2rF4+Zf2bXz0Dd2rruKF"
        "AvxXCrbr61PDW/pzq1ffJk9+/1P/0dNy++6dO+32zZtk14lI9s/k6WhrJww8XPPuIs+eU2RbA1qEBUVNWzGHLS7gf+6zHD4+oR75"
        "ysft6NCR1taui7+0b+N9b5oH3GXF6r8+sDOOXp1bev0ave/eT6zN5fMf3blrrx14fIvsH6nKwdkcxVIRa1MEARzKoXyvoLMr9J0D"
        "4IbA0whQzod4pQXc/WTK4IkJtemuvzbjw4Mt5Y7FX967/nv/R/eqqxjd+cPCrxJv9asCenhLf65n9c1q3/c+sbZQLP7Jjl177b7H"
        "HpHdwzV5slKmVCohgCgPLVmUimCjRiN9LjTiKQCLsY7WUgGVb+Weg4ZDxyf0hrs+a0dHjpdaFiz+0u6H7n1zFuH3F+VfC9iur0+d"
        "3HZnfun1a/S+ez7xsUKh8JGduwbMwKObZOdQRfbNFCgUCuAcIkJLISDwNb4neJ5QP9cP0qA9Rc5TOGupVueoxwmlQojkS9x32HJ4"
        "eEJt+Mbf2dGR4VLbwp47Bzbc9+buVb2yZ/260v/2YLs+p4Z/c2XYs/o2ve/ej/9VoVj48M6de83urZvUruGaPDlXpFgskqYJSWpw"
        "CG0FoZzXhL4GT0P93OD2w5zvaUVHS4AScE4waUIjSvDFIX7I9w/GHDwypn7yjb+zJ4eHSqW2ri8ObNzy5pU3rfiVcLj65VFHnxq9"
        "5a780uvX6P33fPyvCoXCh3bu2mv2bt2sth+dkz1TIYVCnnojolzM8+7XrUSZmMOjNUxqac0prEMXy23nBEA+54VBIBQCTeAprHME"
        "LuI3Vy0gjiJ8LXi5Ag8cMTx5ZFxt/Obn7ckTx4qF1s4vDqx/9C3dq3plYP264i8Tb/XL4uiT23py3at+R+39zl9+Igzkjx9/fLvZ"
        "tmmj2ny4KvunQ0qFkMpchYIvfPxDb+WKBRFJHKG1xtNCqeDjaWta8ok9J53tcDhwzqEEtOdTr1b5jUtC3vuKTqr1mMBTBPk8Pzpm"
        "GBw6rTZ96w47Ony8UGrvvGPPhq1vXXnTCsb2fqv0vw3YzjnFcH+uZ/Vtevfdf/nJQhj80ZbtT5qtm7aorUcbcnDGp1TIUW8kLCgH"
        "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"
    ),
    87: (
        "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"
        "0pYAAAAASUVORK5CYII="
    ),
    102: (
        "iVBORw0KGgoAAAANSUhEUgAAAH4AAABmCAYAAAANpiV+AABDN0lEQVR42u29eZxdV3Xn+11773POneremjWWLNsS2BZgg5jB2GYm"
        "hHSnE7lDEwghNCHJy0AmXndCJKVfp4fX/bpJpzOYBEhIAlhkgIBtwGDZluRBki3bGqypNKtKpVKNdzzn7L3fH+fcKpkQsAU2tjv3"
        "87kfTVe37j1rr7V+67d+ax3hefbw3guHbw9ngk6xXSglS88MxKxfn4Iggv/O/xdhkxfedYs+u2xZEDWMGZgbbrF+fSoi/vl0ndTz"
        "yugbNyrYEsyVgkpQWl4I64V+CqPCJgSejN08rNsic0uvqJbq0QvCCtHZZWdr7NsSZO/9z4Z/tj3Eb9yoDr+nPzh6VPdWV1yRnj1y"
        "5P1n9t31YfWim2Nu3PrkvueWLYoNGzhw26eLp0+d+l/1afOKnnkYL+jefRvWmeeT8dXzxNPl8Hv6gwrLqleG5fT43tH3FP38f2pP"
        "PD7gEWDrk7N7/naTD/9VY/bQfZdLWP6TejNdt3R4yA8M1Hp5Hhn/Of8lvPfq+PtXh0tK11SW9dTk2JnZXxeX/H5j/KBvt1ptAM6v"
        "808mR2/YcLNTSrtXve2/pK0Tu6ZVc3ylr6361OmDJ9YtLQ/58cLzx/jqOe7pisO3B2E4UKnqkh49PvNrptL375qz52lPjwsSNsGz"
        "pevL3zVhgPeeEw8ftUmamLP7t/liT9/lUrv8k6f3HVy3dHjIjxd0Znzv5Z8N/4My+nteFZwptSvL1YAaPXbqV3Wx8ptnjh/yj973"
        "Tae8xXfq7uIY/iTfmd27dxNFRabPnZaH7/hUUqkNXq76Rz55/ODBdUuH17nxgu5l35bguWx89Zw1+qteFZxJ25UVtTVm9NipX1Vh"
        "9NEL46f8jq98jgvjp0W8xVzi+58FQoFOnLL367fqw3d/xka9Sy8PayN/dvKR7deVS5nn73sOG18994zu1fEbV4dnVp+vrLj6LfrQ"
        "fXd9VPnWR8+dGfX3feVzTJ45I5E4fNLBpen3dnHiJofHUy7s+Ft98Jt/7qLqkivMwOWfPnfw0fVLhy9zA4Xac9b46rln9K1h/9pa"
        "uXb128zhr3/qo0GoP3J+ctLtuvMfmDpzUubrHdrtjqikg7Zx49JBo6NlNSdnEsZnHe6xL6nHt37WRv0jK4rD1/zpkV0Prl86NGIH"
        "CrVe2P2cA3zPmQ/rvRfec3vQv3a6XF3xGn3uzs//htHuVydnm+7BO2+TuclxmW5Yzs3FWC+IUog2EU89yTMGIAqjhWY7Yd9Yi6IO"
        "ae/eog9u/YwrDq5aUVjywj8b3bPj1UuHRuz82EQv73qXfi4ZXz1XPJ3Dt4dn0vOV6orX6MN3fuE3BftrU/W22/nNO+T8mVNyZjrh"
        "6wfmmGuleGs9RkhE67xQu4QfCgXjKBcUWx+f5rbHphA0Yzv+Rj1651+78uDICjNwxacff+TBm3qWrXbz1YnnFMmjnguefupntkRn"
        "0nZlxdU/qo5+429+QxP/2mwrdQ9svVMujJ2RCy3PNw/WudCGvpIBvBCnBGncvhSP7z6cB++gmcAf7pji7x++QLPhOPrNv1IP3/l5"
        "V+5fPlioDv/xwft2vbFnyWo38Bxi+NSz3egc/v2QOYq9q14aHL7zzz7q4/lfn2tbt3vbVhk/dUqm6pbtR5tIZZCBWplACyYI8Mbg"
        "0k47Z2ae+g8XCI1QCrOQ3zc0zO1HHVsPziJWOHjnZ9WerX/rin1LB3RQ/pN9jzx409LBZWl/f6W27zlQ56tnt9FvD08VlpX7V18T"
        "nrzrs5tU2v61+US5B7d+Q46PHpMLdcu20QZpoY9KqYg2BlGC9w5RDi/6kjpqywDvQRAGKgFGCVpp+gaHufOE5+4j87hOwt4vf0rt"
        "vfc2WxlY2RcVKn986MDojcuWrXarwkrt2V7nq2ep0RWHbw9PxfXyyMgbgpNbv7gxNPzsXKLdQ/dvk4kzJ6Reb3P/sSadsJ9iIcJa"
        "ixaVfSEP3nq0CUpZpL+EUO8czqYEWihHGo8QhQFDw0N881jKtqN10sSy5yt/ofduvyPpGVgyAOZPH9++68aeJavdfEht35Znb1dP"
        "PRs9/fjWT4ezBVUeWXe92fvFT/xupOXD89bYh3bcI+PHj8pMPWHHiQ6doEqpWMA5l+Ox3MFFMCLgbXLJoR7wzgOCUgI4vIdyscTA"
        "QD93n0h54EQTl6Ts+cpfB49u/7qr9g/3gb7l6P6dN/SsfZHrv65SY9O7tN/o1T8b/rsY/fDh20M9VC7VRq41e7/4if9QjPSH5mxg"
        "H9p+rxo/eUxm6jH3jLbpRIP0VMpYazEmwGiNEghzHO+VgE2T7+XzBEYwCpRkIE8pBSIUCkX6+nu590TCjtEGSZyw67Yt6tEHtrrq"
        "wJL+JDWfOHT/zhuWrV3txsZGe9m0+1lnfPVsCu+HD98eFgr18si6683+L33id0uh+VDdBnbXtnvU2dEjMj3X5u4jLTpBH4VAY61D"
        "K4UAyoRopdFK0MoTGg9iLi3HLgdlNNoYAg1ahCSJaTTqWJvivKMQhvT39bLjdMqDJ5q4dosHbtuiHtu53fUMLun3Nrjl0LadNywr"
        "v8iNHZ7o5V279bMp5z8rDL9xo1fHt346LKXnKyMj15t9X/rTzVGgfnbOGbtr2z1q4sQRmZnvcM/RFu2gl0IU4rzPSy6PR1jVr+nr"
        "CRGEYqgRE1zy51nOMrzPEkc5yg6T8w6bJrTaHRAFAlorentKPHAmC/vSbrHzts+rfTu3u3Lf0IATc8uhfbvfsGztajdWHc3o3WeJ"
        "56tng6e/5z23B3qoXFpx9Vv13i/96eZCqD88bwP70PZ71NnjozIxm3DvsTbtcIBiIcQ7BwKdTkxgDElqcdYTBYooUBit8aJQPn1q"
        "qD5/9fDVA2EYmlApRX8lohgqPGCCAAFc3CRJHWkSYxRUSkV2nIzZdrSOazbZedvn1N6d212lb3jAWfnEoft2v2HZ2he5/pDavg1b"
        "zLPB+OoHbfRTp7ZEw4V6eWTd2/W+f/izTcVAfbjuQvvwfdvV+IljMjXT5J4jdRq6SjHUOOfxAo1mzE++46WsWVIgThKOnGty9kKT"
        "vrIhUs5rsVAqBZfC2xWdUUFgAqMdgRIKgQKfJfr5eoOXrq7y0tVVGs02IqCNYqBWYdfZlB3HGqTNJg/c/nm1d9cOV+4dHLDW3XJw"
        "x8PXL1vy7DH+D+yH+40b1alTW6J6vVWqjbxd7/vixzeFvvNz87G3O+++S50+/LicvdDiriMtWqZKqIU47pBaS6fZ4mdvfgM/cdMa"
        "4plxtAlQucCmGGqKxRDrPT6D5Zd8KrtBQLwnDAOCICRNU1xzjg+9ZSXXroiYb8Qo71BaM9hbYffZhAePN1HtFrvuuFXte/hBV+ld"
        "MuidveXIgYde3zU+G7b8QBk+9QPydDn8qv6AOYpXX/0+9djf/NdNxs7/fN0a+8C27frk4cfl9IzlG4ebtE2FYqjx3uG8kLYbfODH"
        "Xs/7fvwmzh7YhbcJShmM1oCnYBRakEh7ekLX+b5cJIE07mRcQRDim3M0G21+410jXLeqSKPjUAKIor9WYefZhAePN5B2g923f14d"
        "2POAK/cODyWJ+8TB3PhjITXe9a4fGOB7Zg0vXfT++2Fh1bLyyLoN+rG/+52NgcQ/31YVu237g+rw44c5O2u592gTZ0oUQo13Hica"
        "n7T58Ibred+/fjtjJ49TnzwLKiBJOiCgRBB811kRUZd0UXUYy+IhBRHBpilJuwV4SgXN/IXzRIUiv/GWIa4dKdKMHUoJSmv6az3c"
        "fybhvtEGutPk4Ts+rx7f84Cr9A4P+U58y5H9u1+3bO2L3Jga7WX37h8IvfuMGt67jJwZLiwrj6x7u37k7z62MfDtX2hL2d677QE1"
        "evCgTM7FbD/WxpoiodEIYEWjXMpHP/Am3v3jb6PeiqmfeAS8wymD1ookScGlIE/AaZf0GJ90iQfHxeYQhZPs53gU0m4x0YBaRfML"
        "19d48fKIZjvB6IzwGertYefZlHuP1EmaLXbf/nm1f8+DrjKwfDjpdD5xZPvu1y176YvcWPUHY3z1TIZ39m0J9JXlUm1kg3roLz76"
        "24V46hfmYuO2bt2mRh9/XM5PtdhxrEmqC4RG470nSR06bfKr772Jd779DXSsJ5mfpDVxDPLwLsgCb+c8BIEi0IIob59qRAIYPzph"
        "wVsQbM4KPvF1QqAcc3MdkkKFvqLng6/v5UUritSbMQqPMYq+apkHz8RsPzxPZ77Bg7fdqvY9vMtV+pYMp2nzlsM7H37tsrU/GOOr"
        "Z9Los1UqIyMb1K5Pvv+3Syb+pYav2vvuf0hOHjkqF+ZiHjgV48ISoc5mnSyCuIRf/6k388M/dCOzzRStFfOnDmA7TTwK7z3WpllI"
        "9pmTighGKzziLuXzFqu90mzHqbUK66FLCEueTrQWCsUAW5+l5QxRT0RvCX7mtb2sv6xEo5NiHWitGeitsmssQ/uuMc+u2z+n9j3y"
        "kKsMjCxJm41PHN626wdifPVMGr02skE9+MkP/HaloH+5LRV773271IkjR2VsusO2o3V8kId3lbFyysb85vtv4l3veA1zjZhiZIjb"
        "LdoTR1FBSKAFl3RwziEiC94oXTSusJfymc+fHHW4xWzhPBhjUEqhjUYpwQSagrZMzliiYpGCQI9x/MT6Ci9eUaDRjhFvCYzQVyvz"
        "0FjCvaMt7Pw8D92xRe175GFXGRhZYm3nlsMPPvSaZWtf5M5WztaeKeOrp9voh2///XC2Ws2M/qkP/lZvwf5yGvS4rfcfUMePjMq5"
        "qSYPnmiiSjUCIyCCBSKj+NjP/hD/4m0vY66ZEGpHUCjQmTwOnSlECYpsTiZNYpK4jQMCDVFk+F6vXPfSKyU5YpeMq8/BnjKKqKBp"
        "zszRIqJSMYShJsLxr6/r4aUrI+ZaKc45jMBArcKesZh7jjWx9Xl23vZZdeCRh1y5f9nStNH4xOEdD71m+QvX+MPPkOc/vR6/dZNe"
        "u2ZtVBt5m9r5qff/+5pp/UoS9Lq7d47KySNHZHKmxY4TLVJdIFCC0gbnIBD4dz99A++8aS2NdoJRjiAQ0tQxe+oAqKwhoy4Ccmlq"
        "cc5TCDWVokEJOHfpH936zPipzTFet1JQCmsdLrWI0hC3mJxzhOWQStlQroRUQrj5umoe9l32eRUM1MrsGUu4Z7SJa9R56PbPqoOP"
        "PuzKtYGlNm7cMvrAnlevHV5pJ8unC4uI4zlmeO+9sPpGw9rVwd6//rl/XyvIR1xxwN2985gc2/uoXJhpsv14C6sLREFWp9vUEmnH"
        "b73/dbzj9ZdRb7RQpoBSAcoUaJw/iZ0/BTrEOY+1HiUepRQigvcQBpogp1i/l2/nvcOlKV4ErZ44X+2zbi1KQWhgcqJJRxUpVzR9"
        "1YBSNaQUwE9cV+Glqys04ywVaYHBWoU9Ywk7RuvYRoOdd9yqDuzbZ8t9S5elnfYtp8/OvkYvebHi8O1Pq5DjaTP8lptvVqy+sbPt"
        "v3z0ZdOnjnwkdtpv331cju97TM7Pdrh7tEWqSxSMRhuN9Z6igd/+6dfy9tesoJGALlRRJkKHEZiQ1tj+DLwpj/eZp3u/CMi79TuA"
        "E0GpS6vqlpNFi0xz5zNuIO/NQ84peME7T6Q8SX2W2ToEpZAgUlRLhmJPSE9R8Z71VV52RY1mkqcL8Qz0Vnh4PGXHsTq+2eDAN76g"
        "D+591BZ6+pZP7L3nv8/s+MNezrzDsmmTPCdDvYjyR4+eLo6fHPMnj4xy+uhROT3Z4t7jbZwpUTQKYzLrFYzmt97/Kt726hEaqUJH"
        "texZqKBLfcRzk7i5U5ggQOEXc68Hay1KKwKd6eM8oLTGp5c8TLNwqpzzWJ9hjzRNsj+bwkIcdtoQSsrEVAevCuhAUSlq+nsMpUpI"
        "b9Hy3vVFXrm6RCMBMQbRGcP3wKmYB483mDx3gce2fVWN7fwbP/fYV4dmTp0N5SadbnruonoP2ic2dVIqBPzoa5fgtGIuMVTLEdoo"
        "rINQK37rp17Jm16xgnoimPIQutiPisqooIIKKsTnDwEKExgEj1ZgtICAtY7UWozK2qihEZz3OO/DS+zL5mWiw3pIrUXh0drgvSdy"
        "7W4BgXhPoIX56XnaLqJYDJBQUy4HDFSznN9Xhve/qsJNLyhTb7scIGoGeivsONkhiEKuGwlJm1PinE/ThmtnReTm56Lht3TZOpUk"
        "lkKpwJprVnLZkiKl0IBL8UBfT4nf/eAreeurV9KgTNCzFBX1ooICEpTQhR58ZwbqJ3O0brOSTUBfpLNwzmOdpxgpggBcavH+0teX"
        "pM6D0nkKAesscdzBpQneWTw+F2R6lNbopM2F6ZigUCaKAnRkCAqGasVQ64vo7wv40I29/IuXD4LorCrRinKpyLLBEtWyQURjvVfQ"
        "ftrreMMz8BABdEjqBJ+HTVGKTsfx4uUhr3zly7HVXiIHKiwjQREJSpiwiApC2mMnCQIhVgbn1AIhm6H6jLETwFpP23q8KoIk6Ev8"
        "vF2V7YX5JJN2KUF8Jr50Lishnc3SgAhoJZQCmJqcZ9WqlUSVANtp4wJLai2hc6haEafLvMPWefjwBS50dFYWqixieTTGKLQI0Hru"
        "EzihEV+MNFrAtRsZABPB58aXxjSPfvlWzoyeJei7nKAyhCnUMEGIKVTw1uJa57BeYdMU5yxdsGs9OC9IDuosMFtPsEnWJ7fi4ktg"
        "bPnMo+e8UuJDI6SOrOXrfcbX5ynMu64EG0RDUDD4uMFMXQh6+lGVXoJyjWKlSmVgmE60jANH55k4foYgv+qB1mgRQiUUJKWgPaFS"
        "tJ5+uz+dht/QJUB6RATRzhPHuNjinUOcw3uP0gbf6TD6zc9z+K4vkKSeoFBCBUWC8hJ80sDWz5O02jjr8N51OdQskoggSnA2Rbyj"
        "1ba0WinGe5Sop1TJd/PCypGVeO+lVtAUCwFKScYM5oDP+4t+fpfkMYpQUmYnpyCqoos1guoAUl3JifOKfbsO0Z4YJwp1Jt3yWbQQ"
        "EQoGjMnwgpZnwt+fCcrWEjgP4trgbSZfUgqfCyNFCToyVHpKJEd3MH7vJ0ka0xT7r0AHJdLWNILD5GWf93moF0E8iLfY1GYX0yZ0"
        "Ykf7W/186Bp5MjVx9wWnT50G7731HgUYpfJS0S+kqcxomdHzBgEmMCT1WdquQnFoDS1b4sjeUcYOHqBAizAKcbm8o4sdcC57LyVo"
        "IyiNFJ8Bwz/tOV6JeKMEMEiljA4gMCbzFu9z4sUj3lGu9VDqnKZx5A4KfZcRVlfg0naGsJ0ndYIxCusEbJbTvQObxGg0aENsIUn9"
        "Ewmc8yjALfbpvz3o62KFlSMrgZYIPhNzOreATbz3eGUWPV0rlAIliiBUKN9herpJs604tetBXGuWUqRJrSZNPF2JgBONx13csgYj"
        "GKO1DSvqOe/xNjM+UeCRqMhQf5le3SbUCuc8zjms9TTalqmpNvMzlvj0o8wfvp36uf2ksyfBpnjn8T4LuZI7mcpjbXZ4HA5F6jyJ"
        "fWKEP7Wyqtm6VXW/7z/l/U/weDKZrfP+IhZo8XfaCKIV2ijCUFMoCKERiqWQ+OwjjO38CqGvExQKIJkEPFCgA0OXWZI8X7gcK3jn"
        "vzchwbPJ8FGoFM65C/UQM3IDb9nwXl64sg9JO/kFyEJ2oAUdKOLEcWEqoXX2EZpH7sC1Z/CdBs5mIgsvOu/EyUUNlYy08eSEi3X5"
        "hRWFGIp9NcNqzO5bbvmOxu9e8ze/ZImIiDiXM4R+8QUChGHWpQsDTWAErRabOTrQ1KoFarWQQiHAqIxSVlrQGgLlCAKDziOe9Z6O"
        "F5L0e+stPItCfVbH11ud1pEzTTV7cLctrn4FL3/lNfybH7ue3/mjb+BcQqg1HjgzFXPs4CztxPHql4xQ7T+PNgFog5MAZzu5d2vw"
        "HqUFReb6zrpMLuPJpNe5kZz3Re8SPbvvT4OJ0nm/bP0yxe7dyW52q9HRPrdx48Yn+NeW/ftl4zXX+L7zWxUys3C2nPeLBy0nbKJQ"
        "YWOHVqB1xueLCMaAV3kLN9CE4jIxhyi8CIF1eWWj8N5iXZbxnXV465/7hr95Cw6Qf/elydtetsR+uqrT93/xs5/3PY310jq8i8Ra"
        "RISjEy0+OdXksdN1BmpF3v26JawstpmdSDE9/WgT4NI0R9UeEYvWQmpBecnzf9YEkSzxZu1TrdFIArja8tWWvhdahkcSEZU+iXja"
        "+uqvXuuUaEKt0FrnCD4HdyIEgaAt+eSOoETyqVqF1h6jySRaWqGUpdN2xHhEqyxtiV4II4t63ixiFYrPaY/Pou342Fjzgl758/0r"
        "1eplFW5snjpiJyfmdasdEwUBu0+3mJprs/7yGh95x3IGy5pm7Ol4S0+c6dpxFiTj59MEnJOuDQijiDAQrE0IxFIINVEoaO1IdGH5"
        "yZ1/dHkyM9UvsruT+jg9fMfvJG2X+nJEahNcJ06FYiGLJp1UUmXs7MR0vz66rUfpDlqLhEYyIibPDkpkoSXcNbxWggkEE4VobdA6"
        "a+HGiSP1WRryLn+SzXN2k41Ym3Ua8c+HUJ8Z/3duwGy++3TrAze8YPdgf+HG/uEegqLO6nUDXgwvX9PPr7x5CZUA5tuWIFAkHUtq"
        "IcTjxOAFlEpBByiJyaK8YNOEJE2z1qkoCgYCE+jW4CsYunzFL4aq+UE3UFW4BDIVnfc+FO8sEnnvCSQbqvVIkKA0bsXASDTV95bK"
        "5KmDGM5LYBTep4i3ZCStXyRgFBitUIFgogAd9aADk83e5SVbmmTya5+f1iAMEWXxtpOBO5cBCXHtp7sN/8yVc/uHM8/vpLaYWkcU"
        "CsWiyZk3zwuXFvmF63upRRBbj9GCcy73jhxri0LlwsrABNgwwvsW3gqBMUSBoxPHaBGW9wbUO8LofB+VpF3yzpe0S7Bpgo07GYLK"
        "N1ji0xy5ZeE2teBcB895rC5zYrqMtTFBPiWblY+Z8bUoRDkwCjFCUAgJojJBoYjKR61EBG0UWmdPEZ/P3Gmq1TLN+SmklWu8cuGI"
        "df6SqeZnk+FlS5brfRgEw1qBsh0aVmdhMLVctyxisGxopD6TXi0kCVk8/MogLkVUkG260BFBkJC4GG00I0v6OHZ2kmrk0EHIgw/u"
        "w+94hEDjU5cZ2TlPmmTdNpWTL6kTXJd399lFd12ixjvxoljRX6JaNAidhf6/zysMVMYrhJEhKlaQsIQuFDMy6SJeQLJzg9FCLEKz"
        "2SQwAYO9ZWbn6plK2AtJqvD2+RHqF2O+t7UwCrAeWu0E5z1aaRKb1foi364fngdWUYgKUKQZ46c9SRoSqIQ4dUzMtalVezgzP8P/"
        "+vpp0tRhAo0ovaDBdB68dThn0SLdUbiuggMHOcJeAO9473n0TIvECxAsIHzls6ihA0Ux0phyL7pQQochOqrgXZofnuw9ujJxl/P7"
        "SmByrkmlGKCVyjgIl+k7Pc8rw2d3h3A6Ik2hHXusBw1YZVB5WLd4tJb8wmdhURmDSRKcCfBOYeiAh1RnRIhLEpoNy9KBCufrhjsP"
        "TuYbLLrE6MWfIsul1vpvm0oX6nV54j+XSgX6a+FFDFtAITLgPCoqEZR6MIUCYopIWMXFzYX3sS7TZ8vC4ctShbMpnZYlww/Z65QW"
        "2mmapu26e04bPg913nun/uR9V5eLvoX4ImmSLpAh3qakzuNtZih70ZlXAlp5vAkwZHnfSgEtQgTgQ0QrrLM0Gk0KgaZajkjSlEWR"
        "9QJ1vMDCqS7h47+7f2kRSqXConw7p71MCIYiUd9SgmIZJAQdIkEB38kl30pnhzTN6/U8UgAo79A5myS5pu+ZHKV5Rjx+35abjfW+"
        "ZLUBm1LvLFKhiRUSm0UA1W11qiwUI4Jok0mttAEfoK3FBxplNEpnYE9LTKPRxhiNUhrnbG4odREXmzWEBI9c1B17om4gF1X6Reyu"
        "TdY69dbi0ChtCExIodqPLg4RFGt4NIigTYDoCAnC7FBZh09spt9zXZcXlLdI3uK1PpOJPfGYPk8Mv3/rRKiVlLTW2NRKM84SeAam"
        "MmM7n6F88YLyfkFeIVoQNJgiogxKLN6mKAdqsIcP/fQV/NhsJ+uZO5sDOZslcG8RsguvVDbTZozJk/u3eLzP/k/34DlvcnWNWmgo"
        "eUCrkGXLhlArhgnjOXwaZ906WMQiKgCfVSmx9SgPJnXYLgXcNfNFqUWJYKXLoBef44bvxq9OJ8RT9qJxNpVW6jPqlTz8kXXaBEFk"
        "EWHb1CFiEKVRJsrWm6gApQt4UwY8115TQ5OXZS7ODOTs4u99rpB1HbwEmezJxznw6n5Qd5HhHYIn9QajHOjCEw6HKE0qjsR5KCxH"
        "xRfAtbLo0q0IMr4Yn3q087jUk7iMl89YO4XLx726gtF89+4zFu6fEY+vDESlmXFvlCiSxBHHKdZZtNIL3tctsXIz5BdAMnmLjhAT"
        "ImEFXejFR31459GuSRxrXJpkNblVGaL2KhdrqEXrqlLGADoPEmYRxbvs9bYDXuFR+QHIAEgHhUi68MFEmezgBCHazuMQXDSEuA7K"
        "zuMxC1SsF4gUtHKA532uGHJZfu/250SESHuCQDK0K4pnQorxtBp+06Yspp2emi45pAyeOHXMJ5lRn9D8uAhVL0zJiIAKUaYAQRld"
        "XoouDWR/7wFfJIgs3qdgcxGkS/FJC7zNhQ5J7oMqf38FpNmFd+1MtuUSfNLIB2SzKd0MFnThVz6bpzReDKID0FE2wuXqWN2L1wWU"
        "byHa4PLFSHifiUUkxzQOxHmcqHw0r2t8UMrgRQHu+ePxReUrHa1C8Y40cTRjm4045aG4W+rgfK5okbwDF6CLVXw4QFBdDlEfSslF"
        "bdLMhaSrhPMgvpPNyUN2CNLOYmm30InNhJP4FMmf+MEFlY2nq7DR+O4YdtfrtQFl8oI8zI+UwakIXIpyDdAFRGt8kj6h2e9tFu4X"
        "M2GmR5AF8R5glCqbUJ7Thl+XDb7gnBsygYpMYHxcd5IkdrEr5buhMFOnLCJtj0QVpPdKlKlBWAIxxE5hVFcR43AqyECYz8advAVl"
        "onz8SeFM1GVp8quf5upI8GmctXtzAWhebWdenrd/FwJS7ukZ367zUhMcuVpWhJQiSnlozKAQ7EXskeTkT+rI5dl6QVRiybqMOjvv"
        "rjEf++eFxyex9WEpwouhYx2NNJMrZyDnIvHiwlX2KKM5dfQ4d+84SJIkeb7PRY86QClFmsRZL95anEszCtbZLFfnqPlb1x8J0KVx"
        "PR5nbe7RmTZ/Mfn4hdo9ChRGCYUw0wkanS1Lzu5ZmlOAJiRQghfDC1YVWKFikthl3TmbkUZxmh/w/P85T+bxeS2P5/kC7jYAWzBa"
        "VUVrRJxPEitp6jKPd24h3Ltc5qQRFGDRVNU84fwYJ043cfhFqRWexHpacVYiZfy7YHMONtuD05VlfWutflGWyA9dlnZYAGAC6FwA"
        "CRnHHigh1Nnqs0ALSktehbCgG7QOXriqzNKetXTmQ1rtOu1OVtK1YrdYZfhsuUJYKJGmLh8JAxHPM5Xln1bD75uYEIDE2oFQZ7Vu"
        "M3a0rUdJVrfHLtOuXwzwvGRadhNFrBnppdnWTMzHdJJMkRpbT9s6rGS8bx4iEb+oXpU8uiv1BOJ4Ibfic9Ysf73qgss8/HhZ1PQ5"
        "gRSwTkitwnghJNu6YSQrQUUUL17Tw0uu7kMVy8xNztFJs5K0k1i6m9eyLmCKtUKaJHilsSqfOxDBPS88/kbgbkCkz2iFTWPfSlKS"
        "NGfGcu9KL0L0Wd0teJ39W7nHsLQvpBWntBNLvW1J8ykW/60cO//Yu7uDDx4WhA4u93L/bbj6BVLHQ9Jl9/KCW6tsXt45wVoIdIbN"
        "S0bxkjU9vPCKCtpoUutothLSJBN+WusXyZs8OmXLtWParQ6pL+Il25uDfh7049ftvzsroJSvBkE2zNi20Lb5Jmjr8ho8u9LOZ9y4"
        "wyN53zwwilotYKAZkDhPaj2JTTPPuFiU6v3CHPtCCEcW+IHu67o537EY4rsyb61AfFZmalkEmiLd95HuQA1aZVRzb8mw/gU1RlaU"
        "c7CWPa11JKklSTxpsmh0t9D6BZEMOzgRvMpSnMgzQ90+M7NzMCh5Y9omFpumiAmy6VNROS8uC9StFki9yjZYiadUNAzWQpptSyfJ"
        "8noztjgPkcm0bvKtq0u+pdESGLXg5VryjRe5hyd20RjdnK9ECHO6VuXvb3N0nlhPJ3Es7Y146doaS5cUM039Rd7qEVzq8dYv8P/W"
        "edI8z3dbtrpbKXqPPIPL557eHL8lw6lapCg6Q71tlzVexDusBYdZ4Ol1XtZ4l8XornbeKCiWDAPVkFbi6CRZiG11LKemOgv9fOee"
        "qN+42P5KZ8LHLqHyBCrA2kVvvGgQssspKK0x4kidYFNLf0nz6rW9XLW6h77eICMXdb4YSQTB4a3DphnY9Pn3S232lPx7JtYTu8XP"
        "qjQEWikXGQWwbt0G8f5WeTI3RH42GV425wA1Tt2Qy2tfn1isy9Q23rt856zHOsGrxdwr35Krg1DRUzH0dwJi60lcgjXCvvMpszEY"
        "JQsAqnvHiu7ky3fCARf/DCVdubZfaDVoJSijs+ijFc2O5drlip+9sodCJUAHme6Oi2hmQ5LJtLIGHd1Vaf6iDtxFPBUuxwAKsM5Z"
        "X1ceFFdM93UngL7vxn/aQ733Tm5579pQ6QxaxXlYlbxNuoC8yMgN3R0x8h7SFKsycCQuW1xYChXVKANQ1jqqpRBrNCYfN47jBIxe"
        "COPdMvG7RdGuUbL9eA5BFn5vtCYKTSauNI7hmqHSE4DJjK6NRptsI4c2miCAUgQSK1KB2aZjsp7SThy1okG8J7UOZTKQK/mtUDNq"
        "Fx8sLSvvrTq+9dOaTVs9bHV5/e+f9Ybveu2+LZsCbVQVpbEeaabuIuS82Lwg/zVxEKgsHlvvadn8763HWY8xQhAoakWTqVOJMz2d"
        "c1R7SowM9JM053HoBb16BhcXdezZJguXkS95YpVc7HZxnS94ioWQNgEHT8/mWzKy/rnWmWbAGJ1NySiN1QUmGwUeOjLD7feMceZ8"
        "A+sc7dTjrcNo6C8HzLsIJSqr59UiW+utR4sKeiqlEqDCFwwohs4rzt8IYL+fnv+0e/yRnV+POomvap0tAm4nLh800Itq14uCu/uW"
        "EWSsxaaZh3jviQKNkUxOXS1kTFqXdStKyofesZar+tooF2N0VmPjUrwKLmLkAO9Q2mQAE7/Q2nV57e+9IFozF67gM18+wIHjFzBR"
        "hMdRDLLIkFwEX1Ob4pIGutNmeU2zblWNciHg4Nk5xqcaNDqW1AtRYFkyWCKKsiWOXUIKL4gK0D4RpBgCYdSYNaeqV/qR869xbNmi"
        "2LDh+xb2nz7Db9wobN7sr77qhUNJZ37IpgneeGnFPi+hXPYU0x13Quc6vKwQA+sccaJJfCaQ1EZhrSUKFB3rM2+TLhJXzM7Mcve2"
        "vei3vp7AtxAb58WCLAgpsvaqQlDei0KJQ/IKX+UDjIgTEaWsKbLnrn0cOXSMwOgF9B0GmUoY67Koo7rpyhGpNiPVCnZlwMsGizRe"
        "UGSynjI+3WLPeMLecy6r18mmbmLnskpGKYJSgb7Va1Xp6pscPCJBWg6mpo7YkRUzGoZs1/jPWo/vdjX5XYWOGv/ppje/uPfoVI+r"
        "H92jUrK2J915Mu9J3EUevjCqpIgpYEJFZJv5btt8kUCoaCdZju8iZGstJtC4NOb+Bx7j0OgEgfKiELEXkTI+b/l2a2ajM718F9xZ"
        "5wkDxfhMh9WXDTOgO5ggxHU1+JL3GZwlSTOqVTlIcxVtEAR0YphvWWxsiS1UArhmRZl1K2Db8Q73nEhJ04QwyFS2QWhI200Jlr7c"
        "XXn1ddXxQw/9+vGt9Q/1r61Rag7qs+XUL+/pcXmvW74f+f5pMfzWTTfomzZvTh/74x/6veGav7lRXOJ2f3Of6oxP0km7oV3lihe9"
        "0LhYRNgZQi8XFD10mG17Yi2IzTpioiTbY2uyBBmFAS4B52JEFJFKfUGnMtVIJ0MjB63P9iR1qVzrfMchaaBElHjrPa5Lknu8JVZL"
        "zs211l9XVChnsiZRl/ixNh/lciRJPtZls0pFiaBSi0Uv4gTJkH0nzjz91SsM+8fajHUCrLOEgaHe8dz38Fn0+XvkbUNrXLVo3zvZ"
        "PrGvumLjf+fAX9Tq9KUUCsL8vGfdunyl3/cW8r/vhr9r4w3mps13p3v+5Ec+0Fd1H20WlttvfPOAOvzII7S9YcfJmFpPGZfGiHg6"
        "uRYNhNAs8uMA2qcopYhCjSNTxqhuba+FxJLzAY5KtQrzXWGFtcVQm4r1n9yyc+Kjv/j2NdGjdxyxw+C3sNHD77p/3LlZrC5edmVt"
        "fa1g7l9SC83EZMdbL/KtEy5xbLEpdJxfYAG1UdjU4yTbzKVVxu+b7qnD00w9rSQbnfY+I6Ru3zPJ66/swe7fLdu/WOGt77zeVcLG"
        "fzj49Y+PvvAtv/w3yeG/rJyq7vdzwLobN1jYJLDpe/L47ytX5G/doG/afHe68xM/9br+qvr9Yu9S2b5rXO3ZtU8kiLjvWJ3TM9lW"
        "Z2MMOMe6KwYZHihloMvLIo+dh2OtQJmsM6bzadRud90oIQoUSZIwPztHFOhMs6ejLv3bAeh/1ZHkbki3gIXNbrF4W5iaAe/ZiFce"
        "ZH4usS9YUkz7SpoksTjJFi502bV2x1Jve5LE0enYjI1MHEnH4mJLK3bENpdw5IueXL4cYaAa0l8JiDtJ9l2VsONYgz1nWgQm4PGd"
        "22TX/Y9Q7OkNiun4/9r395teMrD2J+vt9liwrjyk2L1bsfXG77jg4Rk1vN+4UcnNW+yDf/ivruiVsb/uqfWUHz3W8bu2PShKwYMn"
        "GpyYg2q5iHcpqQS8+ppl3Ly+wsrBiLWX9dDfHxEE2RChS12+1Yo8FWTUaZfiNPk8euq6sug853sIsVQKhrwhyNatC42473ih1m3I"
        "ztwPr19eWLO0FFgW9e4imYjT2WzqxSaWOM3CuLVZj7+7a8/mTSTnIMBjBKpFxeBAgeGBAu99XT+DZU1iPUay5c1fOzDLockEI7Dj"
        "zm+oPQcm7NKR4SWVcnzLYydP1tauXdaeKJ03FAr5d9jyPRlffX8A/EbF5s1+160fqpV1/a8Gh2qrDp717ptfvU8lScq+sTb7z8WU"
        "iwHeWxqxZ2nZ8XNv6KFSEsQIA70Bq5cVuWJVhZGRCgODFUwUknjV1WMutk5ZPAQeSJIk88w8aocallRDhquRAviF4Se4+Hd9XLuq"
        "J+wpZCxQ15hd2VaXZ3epI+6kxImjk3jasaMde1JLNk8nUCoo+vojRpYVWbmsyEBviAkVa5aG/PQbhgmU4Mh6AtbB7fumOVf30G6y"
        "7fY79KGz1i5f2veKngO33HKYDZKm0+5se9QwdF7t3j2t+B50G+r7geA3rdsvgvLhzNgf9pfsq09OqfT2b+xTs/MNjk0n3H+qQxRl"
        "dXScWGqR8ItvHGBZFawXCoGgJePGK5Fw5aoeRtYu48DoLM3EUwhlUUkji78YJZh8WKK7IKn7KGQkj4Lubo4n/7gw35I076Kl1tHd"
        "X7yglk0tzaYlbqcknZSkkxC3E5LY0m5bDp2cozZQ5MrLKwz1hQzUQmolQzFUlCOF1sJrVyt+/JWDxDbDBmGgmGkm/MOj0zSspjF1"
        "nnv/4ctqYt6kg1X94+5L//fHVqz8cDO8zOlTVfR61pPv9bkkr/+eDb/l5g1Kbt5iH/nfb9k0VE7+zbl21d5x1yFzYXycCy3P9tEG"
        "Kl8NmqSWxCk+cMNSrlsZEqcQ6axzFhpFFEKpUuDoBcNX7jrG3gOn2f7IBcbnLVGUjUl3Fbg+R/9GFnvoXdFmkmaNnMjoS/p+M/Ox"
        "ycK1y6hhd9FunfyAtRNLO/Z0Oo5Ox+MTaDVT7j8wy30Pn2Db3gucrQcM9haIIgGjUJEhChTlMCOvfuQlBd724l7aqRBoTTHQnJlp"
        "c8e+WRwBp44ela99Zauej70tu/Hf3HfrRzYMDf/YfPvsWHC4OqEutuFTNb76XsHczVu22Ic/8S9/slJIPpYWh+29j0yp0eNjtK3i"
        "3qMNYq8J8uvfSeHmVw3wtquKNJIsJAc6a6OGkaDCIruOp3zt3uM0Z2eplkNmZlrc/dAkj59poSNDFGSAaFERuzhV7RYMn5Baz8kL"
        "rbArAHtShzj/NRWvnPd02gmJddmIV976896Tpo44hY51dGJH6uD8fMy9B2Y4dK5JMdScv1Dn7+46wVf3tknDCqVySBAqTGSQSBMU"
        "DIEk/NRrq7zyhYOkXmOMpmAUj59rcM+RWRDD/ocekm07Dkqlrz8oxcf/YPct73nJ2lf9Ut3asyFD5zOwt2WLesY8/tZbN2i5eYt9"
        "9M8/8PKim/2jqFKVu3eNq0cfOSiiNPePzjHdckQm67c3Op43Xl3jfeurOOcx5K1MBZGBmY7hq7umuH/3SYxto40hSbPaV+HZc2SG"
        "Bw7OkjgoBeoJkuduzZw4yRYQuEzTVyqoS2a5rIOOEzqpo2Mzgshbu3Cz4fQiZc3xcw22H5pluplQCjKhZxQotE+4/+ETfO5rpxmd"
        "KlAsFjBBt+uX8fy1IOWX39jH6qUVvDKEQUBkhF0nG+w500SLYsfW+9W2PfN2cOmS4ZI/95mHt/zewFVXvSHex0Q2wjs0JIA8Fa9X"
        "l4rgb755i73zP75riZ8+/JlqrVLZc8y6bfftE0Sx+2SDYzOWYmRw3tFMHGuWlfm3rx/KlwKB0lndHoSGg5Oav793nKPHJjFa6Dih"
        "nVisyxSqCBSNcPJck637ZphoWgqhWii9u/NyPq+pTRCglZCmTi4lxxuyxpAlu1VKmmZJvrs0wbrs3zuxY++ZBo+daSD47B60LKqG"
        "tVZUSwEXJqf5uzv287Vdc7RsgXLRQN7vT50wUvF85C1LqBYNyhiiMLvR0vajcxw6H5Omlq/d/k29+2hsV4wMvURN3/dxWBsPpFV/"
        "Kh41T+A8n6Tx1aWAOdjMrl27gr5K/VODA8WrDowF9rZv7NM2tRyd7LDvXIdiaNBKYZ2nv6T5lRv76Ys8ToQwUvSUNR0J2fZ4i28+"
        "cIb2fINi9MQlIImDxC7C8WKkaHZSdh+Z5dj5NkZnyL7b7LDO026ntOOEduKox+6SUK/LM0lqHa0ky/NdqVRXxdtopzx6ep6zMx0K"
        "gcKYrlonX32i1EKLOQgM3iXs2HWMv7zjJHvPgA4LudcLMcLLlmt+7s0rEaUzrw8DrPfcdXCGyYYlaTX48m3364PnS3ZJb/DuR//4"
        "hzcuW/8zjag6oRkaUuy+5Smh/Kds+E2bbtCyWZy+/2O/t7SHd4w3C+k/fH2vrs/XOTtreehkg9Bk40OptSgd8ME3LOWq4ZBO6gmV"
        "J4oMRy8IX7hnnIf2jqF8gmiV5VLbHXL0BEowmnyfrFA0Ql/Z0BMqTky2eODYPLPtFK1YVLFmoE+UEryjB+Caa56ajM3atJQP9vg0"
        "X5PinMU5i9HC2HzCruPztBJPtaAph4pKpCkEmkBn26gjk+nppCsMEaFSCpiZnuOLXz/MbfdPMZOElIuGIBCa1vPmNSH/+hX9tFNH"
        "FIYUwoBW4rj78BxNa5iamODvv/qYmmbQVQud39nzyQ3vXfKSj9Qnzm8NeYoo3zxVMCc3b0m3/7e3fqDo679+wfbbv/vGqB6fmKZl"
        "hfuOz+OUylaU5WDuJ1/Zxw1XlIido69maPqA7fta7D1yHnEphcDQTsGTubYSoRQqKkVFYAztxJJax2zTMj4XMzEbc24+YaplqXcc"
        "ogMCBXHqspEn79HGoLzFZsvtn/RjQ54W4kR6fBFSaz2gvPfoXKdtBA6dTzgy0aanaKiFMFAJGKyE9BWzAxAahdEZqROnDusWdfvG"
        "ZKtP9h48w9HTM7zmml6uu6xEFKS0minvXl/l9FSHbx6YoxSGWOuYrCfcd3SW69dUOXX0iHzlroL/0euHMbNn/mDnX/zs6PCNv7Dj"
        "ka/9t9K14cs7bN2qufHG79q7f9KGv3VDBua+tPHNr6+o5v+gUPNf2X5W7T90VrzSPHCiTttCMVQooN6xvOVFA9x8XQ9ae6JixKFp"
        "uOexc0xOzhMFGbjppA6tM8FkJpvyTDdTTs9kX3hsNmaqaZltpbSSrFmucx48zG9T4vKcG6eLyDtOPYOVsB9g8+an5vFaxOl8tk+p"
        "TBCSWEcYBChRRAFYp5jreKZbjtGZDlo6FAxUC5qBomKgbBioGHqLJgO4Ap3U5Xt3FFGoaNYbfO3+BgeO13jtNb2M1AxxO+GDrxvm"
        "1EzK4bE6hSjEOcfxqQ7lUw2uW1Fiz8P7VDkS9/prKlV76uFPnfz6H9yYDtx0nontmuJLLHz3PQvmyYI52bzZPvLxD65szD726Z5K"
        "ufr1R2fczkdGldeGPafqTDct5YJBEJqx5cUjPXzo9YNUS5qpGL6xZ4qDp+ZQ3lIp6IU7Qsapo95wTDYSpuopk01Lo5M9LVl9GxiN"
        "CUJqUZZhnc8uYneSJlBQKWguG8jWrHibrREyOt9Y9BTLOS9eJw4CbakFjmoxYGmqacWWOLWkebtGK0WQ31XC51qfqbZnbD4BUjSW"
        "Uij0Fgz9RUV/JaC3ZOgJM+5CFwK8d4xNzPI3kw2uXt3DdZf1sLwKv3TTAL/z923m244wNDjv2T/eIjSKq4Yjdux8XBV7XmrftDpa"
        "O77vi7e84lf+rx9ly6jffeqQrAf13bz+yRhe2LzZ/+Kat0cT5/f8+apl5SvvP27t1+87qi2ao+dajM0lFAKdh3fLQE/AL795KYP9"
        "ZXaebrD36AXmGwlGQzMWztVjLjRSLjRS5juWRseR5EPxodEUooiKtgu7ahKbdfG6vH0pVCyvGlZWFauHirxwScjVKyssHSpxbFo4"
        "Pe2ZPDv2lG9UsHBRxARpkjI4PMybr1jJh4ccOmlw9Eydx8802TuWMHquycRcQr1jSVy2vtyoTJDZUwxzvZ+mYz1n645TcxbGOwQq"
        "q1CqxSwy1EqGakFTNJbHjsxweqLNNauqvHR5wP/1pmX8x6+cRSmD0Q7nUh4926BS0CwtCXffu1cPldbZF5bm3rnjv73j/3ndR+/8"
        "6KEv//eoK134Tu3b72Z4ufVWlPoJZb/0YzP/33Bv+MbDkyr98l2HTCdJGZ+3HD7fIgrMAqouRwG/8NZVhKHmL7ef49jZGertlOmW"
        "40IzodWxNJOsc2XyxX9RpCnlClfrIE7SbFrGe4wS+kqGpRXNqv6AFwxHXDlcZNVAgf6+ArXeHlIVMpMKp2e9n/DKn5o+a1v1mEYq"
        "EfCkFwt1c7xXFMRjHz3VtC8Meky1J5Dh2iDrr+uXN71a8EmbCzMdjp2a4/CZOgfHOxyf7HBmznKu4WnFGS6RvH0cGp0vbsy+U8t6"
        "5uccJ2dSlMQE4igEir6iphI0efTEHA8OF7jpmn7e97oh/uq+8wTGZGLV2LLr+ByvuaJKOa3zhbtG1fvefLkdsBd+8xubr9/7gh/6"
        "lc8c+vj/jNYC3Hij/Q6zDt85r9+8ZYv9+r9//c8PVtL/fYGS/fRXj6vJyWmpJ/Dw6QbeC0Hu7dbBi1f3cVmv4r5D09SbMYkX4vz8"
        "BblI0SiV69qyuz2l1pPmwwrFIEPuy3sMawZD1i4pMtJfYEV/gd7eEi4IaPoCc7EwNp/4c1OxP3521k9MztFstnTaaaIEeooh1nPP"
        "P+w5f8OTyXnZ90XfvAX7K29d9etnpuP/d/9YA+UsQRBQ6an4oR7jVgyVWT7cI5cvKcmKfk3VOClrsGnK1GyLk+eaHDxb5+hkwuiF"
        "mLHZhOmWo+Myfb1W5NWKLEjB03z7dpKkC6/xztFT1Lzi8ipHLjgm5mK8TYnTlCR1VAqaV63uQXvH5auXuJ947ZBIs1EPRl76xvUf"
        "vGXXoY9/PFr7S7+UdL/3t3q9fDej/91vvOqHhqPkbymVg7/YdkEOHTkraMWeUw1aqSfQCqXVExYcNNoJYaCyoUKVrR3tSqatI5sn"
        "cxllW440gyXNqv6QNQMhVwxFrBwo0FstEhUjUhUy3VZMdfCTc7E/M9nws3MdZufqErdbijQhzvfTOy9ORJ0WxT4P94vI7d/Yd2Hn"
        "kzV893VvvLZ/xfRM+q6eglpvUdfGibvcOzuocqmY5LcnKRYj31cru5GBiFUr++WywYIs6S1KSXvqExMYHFNzbU5NdTh2vs3ohZiT"
        "MwnjcynzHUfiM7Wf0YrQyMJamEyVJiSpI049tUohLzMtSZKQppmAY7ga8PLLKsSJZf26FfZfvqiiZ+c7+y57zVvedMVD4XnWYdiw"
        "KXnSht+4EbV5M+6zP/eqqyul1t3D/T1Df//wtNu254xSRnNgvMV0M8nvCcvizXpydUzXm63PEXe+kz1Q2azZsh7D5YMhLxgqsKo/"
        "Yll/RLVawpuQhgs534QLDecnZlv+/FTdT8/UJel0lO3EOO8uGiVW0w4/ap08JkoeUYE8GGpz6Mu7xya/f/rBjeqdL/v4SLOt1ySO"
        "6wLFVVbkRZ2OWyviBwyZ4DJQCjGaQqnkly/pc4GkrBkuyMhwjwyWRfqCTOxRn28wdqHF6Pk2xybbHJ1KODOb4Z1WupjeTC4vM1ov"
        "LG2wLtMCxEmCc1k7+PL+kBevLNNKLDesX23fdrnWxyban/vRP3js3Xs//7Hw/BDuxhs32W81vnxbZk5g2396Z+/U+OmvDw0W1m8/"
        "bt2Xtx1ViDB6IebsdItCaLrr4xaW9Gd3ZczboyKUA6G3HLKyqlk7FLF2uMDlgxH9tRJRsUCqA6ZtmXOzDT81n/jxCw0/Ndtkfr6p"
        "fBqLdw7vXD6zLlaUnHTeP6pEPybI7lh49Mpw4tQtuy9SOuffawOoa8BvvrRxc9kAKkf59ttdo3de07vKGrU2tbwCkRc766523l+B"
        "81UlHmMMHiGMAsrFghvsK/m+/qos64tkWUXRXxDpCSwujpmdb3Jqss3hiRZHJtocvxAzVnfMtlJSl0m5A6PRkg2GWptVF9452rFl"
        "3fIyVw5FWAw//JpV9sXVRJ+p83v/6uMP/9beWz8Wrvs2Xv+PDL9hA3rLFrF//m/X/fVlg+G7H58P7Za7j+m4HTM+n3DiQiu/e1R2"
        "WxGbr/HSIhRDzVDFMFIzXD5U5MrBiFWDEf3VEmEhIlWGC3HgJ2bafnym5c/PtP3cfEu1Wm1lkxSxNl9UJYhS8x4/CuyKnd8eaXMg"
        "DZMDd+6env12DOSG/LtsyQz9/Rw3kvwgdN/f820O09vfviaSszOXOcdah7zEp+5a0X49+FXiCV3e1A9Cgw5DyqWCXTJUY0l/WVb2"
        "Glle0/RFXkKXMj/fZGyywdHzbQ5PtDl6vs3Zume67Wl20nwLh0Vw+VSO5xWXVVjda9Clsn/XK5a5AWmqWV/8mR/5r/d96q6NG82N"
        "m57o9fItId5s3kz6yQ+++KNDJfnP816lf3nvmJmYaTEXw+hEY2HyJdBCpWgYLAeM9AZcNlBgzXAGwqqVIqI1dWt8vZP649MJ803r"
        "JmcaqtHoqDTuIM5m+jgHSqmWiIw7/L7U+p0i8rBSHKraC8e27Cf+dt4IkHu055ldCvmkD8N7XtlfHZtTawT3Im3keo+/ViFXiPcD"
        "3WUO2Yi0plgq+r5ayS0bLLG8vyIre7UMlJQUXELS6TA1XedcI+XYVMz+U3UeP9dmfD5lvp2SpJ5Iw9uu6WWorClWe9xbrx1QSb3e"
        "bJnKW3/yf96/fePGG8ymTVvtPzJ8F9F++sMv/RHjOn8bFiL5wq4Lsv/ElDQSGJ+LUXj6KgGX9UVcORixeiBi+UAp07eFmoY1/lzd"
        "+8n52F+YbTE129A2sYstzezqtJVS41rJXkT24mSnhHKEoHr8jgePzP0jvAFq/9Pnzd/Xw7ARZP93OAwbN6Lu+0LfCkFdKUpeKo71"
        "FncNnivA1xYEJcqgg5CenqIb6iv55QMlWd5XlJW9WmphgnfC3Gyd0+fqHMmjwqOnG8x1PNev6eEFwxH9fT3u6qWBmp5PTrZ8+c0f"
        "+JMHDvtbb9Vy8812wfBdMPfXP3/tuvl6567+aji080TDPXhoSnlgtmXpKWjWLCmyZkmZ4WpIItrPNVMm6qmbmO0w00xUs5VImjrE"
        "WZTyeMQpxbhR6igiD1nnH9ai97hCevyfCNnPBm9+Wg7DP4U31q8nGGoPrUp8ulZE1iuRl3nv1wss9c5F3a2XKE2hXHZDtdD11Yqy"
        "rFaUF62IpGyQgkppNGJOTtRJnCdOPCcnmwwPVezqWqDHZ5L73/jWl73tBe/9q/mNG5HNm3HSNfqtP/+KpWPTc9/sq5irD4y33O6j"
        "M6q3EjJUDYkC5ZXWiIifaVl3diZWc81YNVop1jm8tWitKYRqPlSMGiX7U8d9odEPBZ6jt+0/P/5/gJGfdEd0Awgb4Jot3/4wbFh/"
        "RW3Wzq+2sb1OK7neWf8K8GsFX+yKThyKUimit1ZxQ70Ft7Sm5fL+UAZqRZG0LccmWhw+22RVn7FDZaNPTcWf/cjn3v2TmzZtZvNm"
        "vNy6Ab3hVu8//u6rtvSV1L+6kOr0kVN1HQo+dd43Opapeqxn6jHNOLtPe6iFQCsbGRkzRvZ3En9fraQfjQL12MvXDp/YvGV//E+F"
        "7P/DjHwpeOEfpbMN11wTzqvJq9D2xd7JS/H+GuCaJLHLnPehSCZadSgKkWG4VnArhnuc1ZEkzYasqVrXUwhM6tT/+NCf7/vVDd1N"
        "O/91w5qPefzvHhpvxUcvxEFivTQ7Kc2Ow1mXr+KSiWpBH0lSvy8w7oH+Srivv1Y5+NltJ6f9M4uy/484DN0U8U8Bx39x7WW91jSu"
        "SFN/dZrySvF+XTPxVzQ66apQi05Sl49zKyINVwwW0hcsLZpVfeV/+94/e+xP5UM3jvzU+Gz7k6PnO2q2lRJqQYmvh5rRIAz3i3P7"
        "ekvmwd6yeuxvd50f/ye6PXrDIqD5Z29+ug7CBoQtsOXbcAtZiuirzTTlqtjZa5qJeplR/qr5dnqV87IstV73FBQj/RH9PcX3yZvW"
        "9f/nsZn4TbFlpidU+/rKwa5Q20evGAhG/+ju8/V/9uZn92HYegNq+G78tzsMArz1qsFlXvur5prJunrs1osw1Fs0B/9/vPWUgzq7"
        "XzkAAAAASUVORK5CYII="
    ),
    116: (
        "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"
    ),
}


def _ui_diag(where):
    """Пишет причину, почему не нарисовался значок/баннер, в %LOCALAPPDATA%\\HassleBot\\ui_diag.log"""
    try:
        import traceback
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        d = os.path.join(base, "HassleBot")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "ui_diag.log"), "a", encoding="utf-8") as f:
            f.write("[%s] %s\n%s\n" % (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), where, traceback.format_exc()))
    except Exception:
        pass


def _side_logo_pil():
    """Золотая «H» из AHK-установщика (вшита в код) как PIL-картинка, либо None."""
    try:
        import base64, io
        from PIL import Image
        return Image.open(io.BytesIO(base64.b64decode(_SIDE_LOGO_B64))).convert("RGBA")
    except Exception:
        _ui_diag("значок: нет Pillow или он не открыл картинку")
        return None


class MEmuHudManager:
    EMU_ALL = "Все сразу"          # пункт «ставить во все запущенные экземпляры»
    MEMU_BASE_PORT = 21503         # ADB-порт экземпляра MEmu #0; у каждого следующего +10
    MEMU_PORT_STEP = 10
    MEMU_MAX_INSTANCES = 10

    def __init__(self):
        ctk.set_appearance_mode("dark")
        ctk.set_default_color_theme("blue")
        self.memu_paths = [
            r"D:\Program Files\Microvirt\MEmu\MEmu.exe",
            r"C:\Program Files\Microvirt\MEmu\MEmu.exe"
        ]
        self.nox_paths = [
            r"C:\Program Files\Nox\bin\Nox.exe",
            r"D:\Program Files\Nox\bin\Nox.exe"
        ]
        self.memu_path = None
        self.memu_adb = None
        self.nox_path = None
        self.nox_adb = None
        self.temp_adb_dir = Path(tempfile.gettempdir()) / "adb_temp"
        self.local_adb = self.temp_adb_dir / "adb" / "adb.exe"
        self.script_dir = Path(__file__).parent
        self.hud_file = self.script_dir / "Hud.js"
        self.hud_nocode_file = self.script_dir / "Hud_nocode.js"
        self.temp_file = self.script_dir / "temp_hud.tmp"
        self.github_repo = "https://api.github.com/repos/BensonZahar/Hud.js/contents/HassleB"
        self.code_files = []
        self.selected_code_url = None
        self.selected_code_name = None
        self.selected_account_number = None
        self.user_token_counts = {}
        self.local_accounts_file = Path(os.getenv("LOCALAPPDATA", str(self.script_dir))) / "HassleBot" / "accounts.sec"
        self.local_accounts_file.parent.mkdir(parents=True, exist_ok=True)
        self.local_accounts = self.load_local_accounts()
        self._migrate_vk_tokens()
        self.nox_active_devices = []
        self.nox_target = "1"
        self.memu_active_devices = []   # [{"port", "index", "label", "param"}]
        self.emu_target_label = None    # выбор в селекторе: имя экземпляра или EMU_ALL
        self._emu_sel_sig = None
        self.device_param = []
        self.storage_path = ""
        self.adb_path = ""
        self.full_logging = False
        self.debug_allowed = False
        self.launch_allowed = False
        self.adb_zip_path = Path(tempfile.gettempdir()) / "adb.zip"
        self.cache_file = self.script_dir / "code_files_cache.json"
        self.cache_time = 0
        self.last_commit_info = ""
        self.load_commit_info = ""
        self.script_commit_info = ""
        self.skip_warning_file = self.script_dir / "skip_warning.json"
        # какой номер аккаунта выбран для какой папки: {игрок: {тип подключения: {папка: "N"}}}
        self.folder_accounts_file = self.local_accounts_file.parent / "folder_accounts.json"
        self.folder_accounts = self._load_folder_accounts()
        self.skip_warning = self.load_skip_warning()
        self.hwid = None

        # ── Палитра: как у лаунчера RADMIR 3.2.1 ─────────────────
        # (полупрозрачные белые слои лаунчера заранее «запечены» поверх #010106,
        #  потому что tkinter не умеет прозрачность)
        self.C = {
            "bg":          "#010106",   # --background-color лаунчера
            "panel":       "#05050A",   # сайдбар / шапка / нижняя панель
            "surface":     "#09090E",
            "card":        "#0C0C11",   # rgba(255,255,255,.04)
            "card2":       "#111116",   # rgba(255,255,255,.06)
            "hover":       "#17171C",   # rgba(255,255,255,.08)
            "border":      "#1A1A1E",   # --window-border-color
            "border2":     "#2A2A30",
            "accent":      "#F9B701",   # янтарь (начало градиента кнопки)
            "accent2":     "#FDA02F",   # середина градиента
            "accent3":     "#FF9446",   # конец градиента
            "accent_dark": "#794E2F",   # нижняя кромка оранжевой кнопки
            "green":       "#0A9947",   # --green-color
            "green_dark":  "#065C2B",
            "red":         "#E25544",
            "red_dark":    "#883329",
            "text":        "#FFFFFF",
            "subtext":     "#9A9AA0",   # белый 60%
            "muted":       "#66666D",   # белый 40%
            "btntext":     "#010106",
            "chrome":      "#555555",
        }
        self._busy = False
        self._prog = 0.0
        self._run_errors = False
        self._minimized = False
        self._was_minimized = False

        W, H = 1000, 620
        self.SIDE_W = 232
        self.root = ctk.CTk()
        install_clipboard_hotkeys(self.root)  # Ctrl+C/V/X/A в любой раскладке + меню ПКМ
        self.root.withdraw()  # окно скрыто, пока интерфейс не построен: иначе оно «собирается» на глазах
        self.root.title("HassleBot")
        self.root.resizable(False, False)
        self.root.configure(fg_color=self.C["bg"])
        self.root.update_idletasks()
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        self.root.geometry(f"{W}x{H}+{(sw-W)//2}+{(sh-H)//2}")
        try:
            icon_path = resource_path("icon.ico")
            if os.path.exists(icon_path):
                self.root.iconbitmap(icon_path)
        except Exception:
            pass
        self.root.protocol("WM_DELETE_WINDOW", self.on_close)
        self.root.report_callback_exception = self._on_ui_error

        self._open_dialogs = []      # открытые диалоги (возвращаем их после разворачивания окна)
        self._dialog_by_key = {}
        self._closing = False

        ensure_assets()
        self._init_fonts()
        self._chrome_borderless()
        self._build_shell(W, H)
        self._show_loading()
        # при скрытом окне update() только считает раскладку (и помечает окно CTk как «существующее»)
        self.root.update()
        self._reveal_window()

        # проверка доступа — в фоне и уже при работающем mainloop, чтобы окно не «зависало»
        self.root.after(30, self.activate_launch_permission)

    # ──────────────────────────────────────────────────────────────────────────
    # Вспомогательные утилиты
    # ──────────────────────────────────────────────────────────────────────────
    def load_skip_warning(self):
        if self.skip_warning_file.exists():
            try:
                with open(self.skip_warning_file, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                    return data.get('skip', False)
            except Exception:
                return False
        return False

    def save_skip_warning(self, skip):
        try:
            with open(self.skip_warning_file, 'w', encoding='utf-8') as f:
                json.dump({'skip': skip}, f)
        except Exception:
            pass

    # ──────────────────────────────────────────────────────────────────────────
    # Запомненные номера аккаунтов по папкам + автовставка
    # ──────────────────────────────────────────────────────────────────────────
    def _load_folder_accounts(self):
        try:
            if self.folder_accounts_file.exists():
                data = json.loads(self.folder_accounts_file.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    return data
        except Exception:
            pass
        return {}

    def get_folder_account(self, folder):
        """Номер аккаунта, который раньше выбирали для этой папки (или None)."""
        user = self.selected_code_name
        if not user:
            return None
        acc = self.folder_accounts.get(user, {}).get(self.conn_var.get(), {}).get(folder)
        return str(acc) if acc else None

    def remember_folder_account(self, folder, acc):
        user = self.selected_code_name
        if not user or not folder or not acc:
            return
        self.folder_accounts.setdefault(user, {}).setdefault(self.conn_var.get(), {})[folder] = str(acc)
        try:
            self.folder_accounts_file.write_text(
                json.dumps(self.folder_accounts, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception as e:
            self.log(f"[!] Не удалось сохранить номера папок: {e}")

    def auto_insert_all(self):
        """АВТОВСТАВКА: ставит код во все папки, для которых запомнен номер аккаунта."""
        def run():
            if not self.launch_allowed:
                self.log("[X] Ошибка: Нет разрешения на запуск")
                return
            if not self.selected_code_name:
                self.log("[X] Ошибка: Пользователь не выбран")
                return
            if not self.select_connection():
                self.log("[X] Ошибка: Устройство не подключено")
                return
            folders = self.get_hassle_folders()
            if not folders:
                self.log("[X] Папки com.hassle.online* не найдены")
                return
            plan = []
            for f in folders:
                acc = self.get_folder_account(f)
                if not acc:
                    self.log(f"[!] {f}: номер не запомнен — пропуск (установите код вручную один раз)")
                    continue
                token = self.get_local_account_token(self.selected_code_name, acc, self.get_transport()) or ""
                if not re.fullmatch(self.TOKEN_RE, token):
                    self.log(f"[!] {f}: нет {self.TRANSPORTS[self.get_transport()][1]} "
                             f"для аккаунта #{acc} — пропуск")
                    continue
                plan.append((f, acc))
            if not plan:
                self.log("[X] Нечего вставлять: ни для одной папки нет запомненного номера с токеном")
                return
            self.log(f"[i] Уведомления: {self.TRANSPORTS[self.get_transport()][0]} "
                     f"(меняется в окне выбора аккаунта)")
            prev = self.selected_account_number
            try:
                for i, (f, acc) in enumerate(plan, 1):
                    self.log(f"[→] {i}/{len(plan)}: {f} → аккаунт #{acc}")
                    self.selected_account_number = acc
                    self._run_on_targets(self.replace_with_code, f)
            finally:
                self.selected_account_number = prev
            self.log(f"[√] Автовставка завершена: {len(plan)} из {len(folders)} папок")

        threading.Thread(target=lambda: self._with_progress(run), daemon=True).start()

    # ──────────────────────────────────────────────────────────────────────────
    # Локальное хранилище токенов
    # ──────────────────────────────────────────────────────────────────────────

    def _encrypt_bytes(self, data: bytes) -> bytes:
        if platform.system() == "Windows":
            try:
                return _win_dpapi_encrypt(data)
            except Exception as e:
                print(f"DPAPI encrypt error: {e}")
        return base64.b64encode(data)

    def _decrypt_bytes(self, data: bytes) -> bytes:
        if platform.system() == "Windows":
            try:
                return _win_dpapi_decrypt(data)
            except Exception as e:
                print(f"DPAPI decrypt error: {e}")
        return base64.b64decode(data)

    def load_local_accounts(self):
        try:
            if not self.local_accounts_file.exists():
                return {}
            raw = self.local_accounts_file.read_bytes()
            if not raw:
                return {}
            decrypted = self._decrypt_bytes(raw)
            return json.loads(decrypted.decode("utf-8"))
        except Exception as e:
            print(f"Не удалось загрузить локальные аккаунты: {e}")
            return {}

    def save_local_accounts(self):
        try:
            data = json.dumps(self.local_accounts, ensure_ascii=False, indent=2).encode("utf-8")
            encrypted = self._encrypt_bytes(data)
            self.local_accounts_file.write_bytes(encrypted)
            self.log("[√] Локальные аккаунты сохранены")
        except Exception as e:
            self.log(f"[X] Ошибка сохранения локальных аккаунтов: {e}")

    def get_local_user_config(self, user):
        if not user:
            return {}
        return self.local_accounts.get("users", {}).get(user, {})

    # куда приходят уведомления: код → (название, что хранится, ключ в файле)
    TRANSPORTS = {
        "tg": ("Telegram", "токена Telegram", "BOT_TOKENS"),
        "vk": ("ВКонтакте", "ключа ВК", "VK_TOKENS"),
        "ds": ("Discord", "токена Discord", "DS_TOKENS"),
    }
    DS_RE = r"[A-Za-z0-9_-]{23,30}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,45}"

    def _transport_of(self, token):
        return "vk" if self._is_vk_token(token) else "ds" if str(token or "").startswith("ds.") else "tg"

    @staticmethod
    def _is_vk_token(token):
        return str(token or "").startswith("vk1.")

    def _migrate_vk_tokens(self):
        """Старые записи: ВК-ключ лежал вместе с токенами Telegram (BOT_TOKENS) — переносим в VK_TOKENS."""
        try:
            for cfg in (self.local_accounts.get("users", {}) or {}).values():
                bots = cfg.get("BOT_TOKENS", {})
                for acc in [a for a, t in bots.items() if self._is_vk_token(t)]:
                    cfg.setdefault("VK_TOKENS", {}).setdefault(acc, bots[acc])
                    del bots[acc]
        except Exception as e:
            print(f"Миграция ВК-ключей не удалась: {e}")

    def get_transport(self):
        """'tg', 'vk' или 'ds' — куда приходят уведомления у вставляемого кода (запоминается)."""
        value = self.local_accounts.get("TRANSPORT")
        return value if value in self.TRANSPORTS else "tg"

    def set_transport(self, value):
        value = value if value in self.TRANSPORTS else "tg"
        if self.local_accounts.get("TRANSPORT") != value:
            self.local_accounts["TRANSPORT"] = value
            self.save_local_accounts()

    def get_local_account_token(self, user, account_number, transport=None):
        """transport: 'tg' | 'vk' | 'ds' | None (любой: Telegram, ВК, Discord)."""
        cfg = self.get_local_user_config(user)
        acc = str(account_number)
        for kind in ((transport,) if transport else self.TRANSPORTS):
            token = (cfg.get(self.TRANSPORTS[kind][2], {}) or {}).get(acc)
            if token:
                return token
        return None

    def add_local_account(self, user, account_number, token, note=""):
        if not user:
            return False
        users = self.local_accounts.setdefault("users", {})
        user_cfg = users.setdefault(user, {})
        notes = user_cfg.setdefault("NOTES", {})
        acc = str(account_number).strip()
        token = token.strip()
        # ключ ВК и токен Telegram хранятся отдельно: добавление одного не затирает другой
        user_cfg.setdefault(self.TRANSPORTS[self._transport_of(token)][2], {})[acc] = token
        if note:
            notes[acc] = note
        else:
            notes.pop(acc, None)
        self.save_local_accounts()
        self._update_local_account_count(user)
        return True

    def delete_local_account(self, user, account_number, kind=None):
        """kind: 'tg' | 'vk' | 'ds' | None (удалить всё по номеру)."""
        cfg = self.get_local_user_config(user)
        if not cfg:
            return False
        acc = str(account_number)
        for k, (_, _, key) in self.TRANSPORTS.items():
            if kind in (None, k):
                (cfg.get(key, {}) or {}).pop(acc, None)
        if not self.get_local_account_token(user, acc):
            (cfg.get("NOTES", {}) or {}).pop(acc, None)
        self.save_local_accounts()
        self._update_local_account_count(user)
        return True

    def _update_local_account_count(self, user):
        nums = [int(k) for k in self.get_local_account_numbers(user)]
        if nums:
            self.user_token_counts[user] = max(nums)
        else:
            self.user_token_counts[user] = 0

    def get_local_account_numbers(self, user):
        """Отсортированный список номеров аккаунтов, у которых есть хотя бы один токен (Telegram или ВК)."""
        cfg = self.get_local_user_config(user)
        keys = set()
        for _, _, key in self.TRANSPORTS.values():
            keys |= set((cfg.get(key, {}) or {}).keys())
        return sorted((str(k) for k in keys if str(k).isdigit()), key=int)

    # ── Пароли автовхода: общий + персональные по нику (хранятся там же, в accounts.sec) ──
    @staticmethod
    def _norm_nick(nick):
        return re.sub(r"\s+", "_", (nick or "").strip())

    def get_local_password(self, user):
        """Общий пароль автовхода для игрока."""
        return self.get_local_user_config(user).get("PASSWORD", "") or ""

    def set_local_password(self, user, password):
        if not user:
            return False
        user_cfg = self.local_accounts.setdefault("users", {}).setdefault(user, {})
        if password:
            user_cfg["PASSWORD"] = password
        else:
            user_cfg.pop("PASSWORD", None)
        self.save_local_accounts()
        return True

    def get_local_nick_passwords(self, user):
        """{ник: пароль} — пароли для отдельных ников (приоритетнее общего)."""
        return dict(self.get_local_user_config(user).get("NICK_PASSWORDS", {}) or {})

    def set_local_nick_password(self, user, nick, password):
        nick = self._norm_nick(nick)
        if not user or not nick or not password:
            return False
        user_cfg = self.local_accounts.setdefault("users", {}).setdefault(user, {})
        mp = user_cfg.setdefault("NICK_PASSWORDS", {})
        for k in [k for k in mp if k.lower() == nick.lower()]:  # ник без учёта регистра
            del mp[k]
        mp[nick] = password
        self.save_local_accounts()
        return True

    def delete_local_nick_password(self, user, nick):
        mp = self.get_local_user_config(user).get("NICK_PASSWORDS", {})
        if nick in mp:
            del mp[nick]
            self.save_local_accounts()
            return True
        return False

    TOKEN_RE = r"(?:\d{8,10}:[A-Za-z0-9_-]{30,70}|vk1\.a\.[A-Za-z0-9_-]{50,300}(?:@\d{1,12})?|ds\.[A-Za-z0-9_-]{23,30}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,45}(?:@\d{15,22})?)"

    def import_accounts_from_text(self, user, text):
        """Разбирает текст вида  1: 123456789:AAE...  /  '1': '123456789:AAE...'  /  1 123456789:AAE...
        Возвращает количество добавленных/обновлённых токенов."""
        pairs = re.findall(
            r"(?<![\w:])['\"]?(\d{1,3})['\"]?\s*[:=\s]\s*['\"]?(" + self.TOKEN_RE + r")",
            text or ""
        )
        count = 0
        for acc, token in pairs:
            self.add_local_account(user, acc, token)
            count += 1
        return count

    def _init_fonts(self):
        # Open Sans / Open Sans Condensed — шрифты лаунчера (лежат в папке fonts рядом со скриптом)
        self.FAM = {
            "body": "Segoe UI",
            "semi": "Segoe UI Semibold",
            "cond": "Segoe UI Semibold",
            "condb": "Segoe UI",
            "mono": "Consolas",
        }
        if platform.system() != "Windows":
            return
        try:
            import ctypes
            import tkinter.font as tkfont
            font_files = {}
            for d in (resource_path("fonts"), os.path.join(_assets_cache_dir(), "fonts")):
                if os.path.isdir(d):
                    for fn in sorted(os.listdir(d)):
                        if fn.lower().endswith((".ttf", ".otf")):
                            font_files[fn] = os.path.join(d, fn)  # кэш с GitHub перекрывает локальные
            if not font_files:
                return
            for path in font_files.values():
                ctypes.windll.gdi32.AddFontResourceExW(path, 0x10, 0)
            fams = {f.lower() for f in tkfont.families(self.root)}
            if "open sans" in fams:
                self.FAM["body"] = "Open Sans"
            if "open sans semibold" in fams:
                self.FAM["semi"] = "Open Sans SemiBold"
            if "open sans condensed semibold" in fams:
                self.FAM["cond"] = "Open Sans Condensed SemiBold"
            if "open sans condensed" in fams:
                self.FAM["condb"] = "Open Sans Condensed"
        except Exception:
            pass

    def F(self, kind="body", size=11):
        # body / semi / bold / cond (курсив, как заголовки лаунчера) / condb / mono
        fam = self.FAM.get(kind, self.FAM["body"])
        if kind == "bold":
            return (self.FAM["body"], size, "bold")
        if kind == "cond":
            return (fam, size, "italic")
        if kind == "condb":
            # Tk не принимает "bold italic" одной строкой в кортеже -> используем CTkFont
            key = (fam, size)
            cache = self.__dict__.setdefault("_condb_cache", {})
            if key not in cache:
                cache[key] = ctk.CTkFont(family=fam, size=size, weight="bold", slant="italic")
            return cache[key]
        return (fam, size)

    # ── Окно без рамки ─────────────────────────────────────────────────────────
    def _chrome_borderless(self):
        try:
            self.root.overrideredirect(True)
        except Exception:
            pass
        self.root.bind("<Map>", self._on_map, add="+")

    def _on_map(self, e):
        if e.widget is not self.root:
            return
        if self._minimized:                      # запасной путь сворачивания (не Windows)
            self._minimized = False
            self.root.after(20, self._restore_borderless)
        if self._was_minimized:
            # окно развернули: пока Tk перерисовывает виджеты — держим его прозрачным, потом плавно показываем
            self._was_minimized = False
            try:
                self.root.attributes("-alpha", 0.0)
            except Exception:
                pass
            self.root.after(90, self._fade_root)
        # после разворачивания окна возвращаем открытые диалоги
        self.root.after(30, self._restore_dialogs)

    def _restore_borderless(self):
        try:
            self.root.overrideredirect(True)
        except Exception:
            pass

    def _restore_dialogs(self):
        for d in list(self._open_dialogs):
            try:
                if d.winfo_exists():
                    d.deiconify()
                    d.lift()
                else:
                    self._open_dialogs.remove(d)
            except Exception:
                pass

    def _hwnd(self):
        import ctypes
        return ctypes.windll.user32.GetParent(self.root.winfo_id())

    def _fix_taskbar(self, then=None):
        # Без рамки окно пропадает с панели задач — возвращаем (WS_EX_APPWINDOW); заодно скругление на Windows 11.
        # Стиль вступает в силу после скрытия/показа окна. Это делается, пока окно полностью прозрачное
        # (alpha=0), поэтому никакого мигания нет. После показа вызывается then().
        if platform.system() == "Windows":
            try:
                import ctypes
                hwnd = self._hwnd()
                style = ctypes.windll.user32.GetWindowLongW(hwnd, -20)
                style = (style & ~0x00000080) | 0x00040000
                ctypes.windll.user32.SetWindowLongW(hwnd, -20, style)
                try:
                    pref = ctypes.c_int(2)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 33, ctypes.byref(pref), ctypes.sizeof(pref))
                except Exception:
                    pass

                def _back():
                    try:
                        self.root.deiconify()
                    except Exception:
                        pass
                    if then:
                        then()

                self.root.withdraw()
                self.root.after(20, _back)
                return
            except Exception:
                pass
        if then:
            then()

    def _reveal_window(self):
        # Единственное появление окна: готовый интерфейс + плавное проявление
        r = self.root
        try:
            r.attributes("-alpha", 0.0)
        except Exception:
            pass
        r.deiconify()
        r.update_idletasks()

        # CTk сверяет DPI-масштаб окна уже после показа — делаем это сейчас, пока окно невидимо,
        # иначе размер «подпрыгивает» при первом перетаскивании
        try:
            from customtkinter.windows.widgets.scaling.scaling_tracker import ScalingTracker
            ScalingTracker.check_dpi_scaling()
            r.update_idletasks()
        except Exception:
            pass

        self._fix_taskbar(then=self._fade_root)

    def _fade_root(self, a=0.0):
        a = min(a + 0.16, 1.0)
        try:
            self.root.attributes("-alpha", a)
        except Exception:
            return
        if a < 1.0:
            self.root.after(10, lambda: self._fade_root(a))

    def _minimize(self):
        # Windows: сворачиваем напрямую через ShowWindow — окно остаётся без рамки и нормально
        # разворачивается из панели задач (старый способ с overrideredirect(False)+iconify терял окна)
        if platform.system() == "Windows":
            try:
                import ctypes
                self._was_minimized = True
                ctypes.windll.user32.ShowWindow(self._hwnd(), 6)  # SW_MINIMIZE
                return
            except Exception:
                self._was_minimized = False
        try:
            self._minimized = True
            self.root.overrideredirect(False)
            self.root.iconify()
        except Exception:
            self._minimized = False

    def _bind_drag(self, widget, target=None):
        target = target or self.root
        def _start(e):
            self._dx = e.x_root - target.winfo_x()
            self._dy = e.y_root - target.winfo_y()
        def _move(e):
            import tkinter as _tk
            _tk.Wm.geometry(target, f"+{e.x_root - self._dx}+{e.y_root - self._dy}")
        widget.bind("<ButtonPress-1>", _start, add="+")
        widget.bind("<B1-Motion>", _move, add="+")

    # ── Картинки ───────────────────────────────────────────────────────────────
    def _tk_logo(self, logical_h):
        """Значок без Pillow: готовый PNG ближайшего размера в tk.PhotoImage."""
        try:
            import tkinter as tk
            try:
                sc = float(ctk.ScalingTracker.get_window_scaling(self.root))
            except Exception:
                sc = 1.0
            h = min(_SIDE_LOGO_TK, key=lambda k: abs(k - logical_h * sc))
            return tk.PhotoImage(data=_SIDE_LOGO_TK[h])
        except Exception:
            _ui_diag("значок: не удалось создать tk.PhotoImage")
            return None

    def _load_logo(self, height):
        # Значок как в AHK-установщике (вшит в код). Если не получилось - вернётся None
        # и в сайдбаре останется текст "HB".
        try:
            im = _side_logo_pil()
            if im is None:
                return None
            w = int(im.width * height / im.height)
            return ctk.CTkImage(light_image=im, dark_image=im, size=(w, height))
        except Exception:
            return None

    def _make_hero(self, w, h, kicker, title):
        # Баннер в духе лаунчера: тёмный фон, тёплое свечение справа, логотип, заголовок Open Sans Condensed
        try:
            from PIL import Image, ImageDraw, ImageFont, ImageChops
        except Exception:
            _ui_diag("баннер: нет Pillow")
            return None
        try:
            S = 2
            W, H = w * S, h * S
            bg = (1, 1, 6)
            img = Image.new("RGB", (W, H), bg)

            def glow(cx, cy, rx, ry, color, strength):
                g = Image.radial_gradient("L").resize((int(rx * 2), int(ry * 2)))
                g = ImageChops.invert(g).point(lambda v: int(((v / 255.0) ** 2) * 255 * strength))
                img.paste(Image.new("RGB", g.size, color), (int(cx - rx), int(cy - ry)), g)

            glow(W * 0.86, H * 0.30, W * 0.42, H * 1.05, (255, 148, 70), 0.34)
            glow(W * 0.48, -H * 0.10, W * 0.40, H * 0.95, (22, 44, 96), 0.40)
            glow(0, H * 0.25, W * 0.30, H * 0.90, (110, 52, 24), 0.30)

            logo = _side_logo_pil()
            if logo is not None:
                lh = int(H * 1.05)
                lw = int(logo.width * lh / logo.height)
                big = logo.resize((lw, lh), Image.LANCZOS)
                big.putalpha(big.split()[3].point(lambda v: int(v * 0.10)))
                img.paste(big, (int(W - lw * 0.92), int(H * 0.02)), big)
                sh_ = int(H * 0.50)
                sw_ = int(logo.width * sh_ / logo.height)
                sm = logo.resize((sw_, sh_), Image.LANCZOS)
                img.paste(sm, (int(W - sw_ - 40 * S), int(H * 0.16)), sm)

            fade = Image.linear_gradient("L").resize((W, H)).point(lambda v: int(((v / 255.0) ** 2.2) * 255))
            img.paste(Image.new("RGB", (W, H), bg), (0, 0), fade)

            d = ImageDraw.Draw(img)

            def font(name, size):
                try:
                    return ImageFont.truetype(asset_path("fonts/" + name), size * S)
                except Exception:
                    return ImageFont.load_default()

            d.rectangle([28 * S, 34 * S, 31 * S, 50 * S], fill=(249, 183, 1))
            d.text((40 * S, 32 * S), kicker, font=font("OpenSansCondensed-SemiBoldItalic.ttf", 15), fill=(253, 160, 47))
            d.text((28 * S, 54 * S), title, font=font("OpenSansCondensed-BoldItalic.ttf", 40), fill=(255, 255, 255))
            return img.resize((w, h), Image.LANCZOS)
        except Exception:
            _ui_diag("баннер: ошибка отрисовки")
            return None

    # ── Каркас окна ────────────────────────────────────────────────────────────
    def _build_shell(self, W, H):
        C = self.C
        self.window = ctk.CTkFrame(self.root, fg_color=C["bg"], corner_radius=0,
                                   border_width=1, border_color=C["border"])
        self.window.pack(fill="both", expand=True)
        self.main_frame = self.window
        self.window.grid_columnconfigure(0, weight=1)
        self.window.grid_rowconfigure(1, weight=1)

        # Шапка (перетаскивание, свернуть, закрыть)
        tb = ctk.CTkFrame(self.window, fg_color=C["panel"], corner_radius=0, height=40)
        tb.grid(row=0, column=0, sticky="ew")
        tb.pack_propagate(False)
        self._bind_drag(tb)

        ctk.CTkFrame(tb, width=3, height=16, corner_radius=2, fg_color=C["accent"]).pack(side="left", padx=(16, 10))
        t1 = ctk.CTkLabel(tb, text="HASSLE BOT", font=self.F("condb", 15), text_color=C["text"])
        t1.pack(side="left")
        t2 = ctk.CTkLabel(tb, text="by konst2", font=self.F("body", 10), text_color=C["muted"])
        t2.pack(side="left", padx=(10, 0), pady=(3, 0))
        self._bind_drag(t1)
        self._bind_drag(t2)

        ctk.CTkButton(
            tb, text="✕", width=44, height=40, corner_radius=0, font=self.F("body", 12),
            fg_color="transparent", hover_color=C["red"], text_color=C["subtext"],
            command=self.on_close,
        ).pack(side="right")
        ctk.CTkButton(
            tb, text="—", width=44, height=40, corner_radius=0, font=self.F("body", 12),
            fg_color="transparent", hover_color=C["hover"], text_color=C["subtext"],
            command=self._minimize,
        ).pack(side="right")

        self._status_txt = ctk.CTkLabel(tb, text="ЗАГРУЗКА", font=self.F("cond", 12), text_color=C["muted"])
        self._status_txt.pack(side="right", padx=(0, 14))
        self._status_dot = ctk.CTkFrame(tb, width=8, height=8, corner_radius=4, fg_color=C["muted"])
        self._status_dot.pack(side="right", padx=(0, 8))
        self._status_dot.pack_propagate(False)

        # Тело: сайдбар | линия | контент
        body = ctk.CTkFrame(self.window, fg_color=C["bg"], corner_radius=0)
        body.grid(row=1, column=0, sticky="nsew")
        body.grid_columnconfigure(0, weight=0, minsize=self.SIDE_W)
        body.grid_columnconfigure(1, weight=0, minsize=1)
        body.grid_columnconfigure(2, weight=1)
        body.grid_rowconfigure(0, weight=1)

        # ── Сайдбар ───────────────────────────────────────────
        self.sidebar = ctk.CTkFrame(body, fg_color=C["panel"], corner_radius=0, width=self.SIDE_W)
        self.sidebar.grid(row=0, column=0, sticky="nsew")
        self.sidebar.grid_propagate(False)
        self.sidebar.pack_propagate(False)

        self.side_bottom = ctk.CTkFrame(self.sidebar, fg_color="transparent")
        self.side_bottom.pack(side="bottom", fill="x", padx=10, pady=(0, 12))

        head = ctk.CTkFrame(self.sidebar, fg_color="transparent")
        head.pack(fill="x", padx=18, pady=(22, 0))
        self._logo_img = self._load_logo(58)
        self._logo_tk = None
        if self._logo_img is not None:
            ctk.CTkLabel(head, text="", image=self._logo_img).pack(anchor="w")
        elif self._tk_logo(58) is not None:
            import tkinter as tk
            self._logo_tk = self._tk_logo(58)
            tk.Label(head, image=self._logo_tk, bg=C["panel"], bd=0, highlightthickness=0).pack(anchor="w")
        else:
            ctk.CTkLabel(head, text="HB", font=self.F("condb", 30), text_color=C["accent"]).pack(anchor="w")

        ctk.CTkLabel(head, text="ПРОФИЛЬ", font=self.F("cond", 12), text_color=C["muted"],
                     anchor="w").pack(fill="x", pady=(16, 0))
        self._side_name = ctk.CTkLabel(head, text="—", font=self.F("condb", 22), text_color=C["accent2"], anchor="w")
        self._side_name.pack(fill="x")
        self._side_role = ctk.CTkLabel(head, text="ПРОВЕРКА ДОСТУПА", font=self.F("cond", 13),
                                       text_color=C["muted"], anchor="w")
        self._side_role.pack(fill="x", pady=(0, 0))

        ctk.CTkFrame(self.sidebar, height=1, fg_color=C["border"], corner_radius=0).pack(
            fill="x", padx=18, pady=(16, 10))

        self.nav = ctk.CTkFrame(self.sidebar, fg_color="transparent")
        self.nav.pack(fill="x", padx=10)

        ctk.CTkFrame(body, width=1, corner_radius=0, fg_color=C["border"]).grid(row=0, column=1, sticky="nsew")

        # ── Контент ───────────────────────────────────────────
        self.main = ctk.CTkFrame(body, fg_color=C["bg"], corner_radius=0)
        self.main.grid(row=0, column=2, sticky="nsew")
        self.main.grid_columnconfigure(0, weight=1)
        self.main.grid_rowconfigure(2, weight=1)

        hw = W - 2 - self.SIDE_W - 1
        hh = 150
        hero_img = self._make_hero(hw, hh, "HASSLE BOT  ·  ПАНЕЛЬ УСТАНОВКИ", "УСТАНОВКА КОДА")
        hero_plain = False
        if hero_img is not None:
            self._hero_ctk = ctk.CTkImage(light_image=hero_img, dark_image=hero_img, size=(hw, hh))
            self.hero = ctk.CTkLabel(self.main, text="", image=self._hero_ctk, fg_color=C["bg"],
                                     width=hw, height=hh)
        else:
            self.hero = ctk.CTkLabel(self.main, text="УСТАНОВКА КОДА", font=self.F("condb", 34),
                                     text_color=C["text"], fg_color=C["bg"], anchor="w", height=hh)
            hero_plain = True
        self.hero.grid(row=0, column=0, sticky="ew", padx=(28, 0) if hero_plain else 0)
        if hero_plain:
            # Pillow нет - баннер не нарисовать; ставим значок справа готовой картинкой
            self._hero_logo_tk = self._tk_logo(70)
            if self._hero_logo_tk is not None:
                import tkinter as tk
                tk.Label(self.main, image=self._hero_logo_tk, bg=C["bg"], bd=0,
                         highlightthickness=0).place(in_=self.hero, relx=1.0, x=-40, rely=0.5, anchor="e")

        self.hero_sub = ctk.CTkLabel(self.main, text="", font=self.F("cond", 14),
                                     text_color=C["subtext"], anchor="w")
        self.hero_sub.grid(row=1, column=0, sticky="ew", padx=28, pady=(0, 6))

        self.left_col = ctk.CTkScrollableFrame(
            self.main, fg_color=C["bg"], corner_radius=0,
            scrollbar_button_color=C["border2"],
            scrollbar_button_hover_color=C["accent"],
        )
        self.left_col.grid(row=2, column=0, sticky="nsew", padx=(18, 8))
        self.left_col.grid_columnconfigure(0, weight=1)

        self.bottom_bar = ctk.CTkFrame(self.main, fg_color=C["panel"], corner_radius=0, height=88)
        self.bottom_bar.grid(row=3, column=0, sticky="ew")
        self.bottom_bar.grid_propagate(False)


    def _show_loading(self):
        C = self.C
        self._set_state("ПРОВЕРКА ДОСТУПА", C["accent"])
        box = ctk.CTkFrame(self.left_col, fg_color="transparent")
        box.grid(row=0, column=0, pady=(30, 0))
        ctk.CTkLabel(box, text="ПРОВЕРКА ДОСТУПА", font=self.F("condb", 24), text_color=C["text"]).pack()
        ctk.CTkLabel(box, text="Подключение к серверу…", font=self.F("body", 11),
                     text_color=C["subtext"]).pack(pady=(4, 12))
        bar = ctk.CTkProgressBar(box, width=320, height=14, corner_radius=3, border_width=1,
                                 border_color=C["border"], fg_color=C["card2"], progress_color=C["green"])
        bar.set(0.35)
        bar.pack()
        self.bottom_bar.grid_remove()

    # ── Состояния ──────────────────────────────────────────────────────────────
    def _set_state(self, text, color):
        try:
            self._status_dot.configure(fg_color=color)
            self._status_txt.configure(text=text, text_color=color)
        except Exception:
            pass

    def _set_ready(self):
        self._set_state("ГОТОВ", self.C["green"])

    def _update_side_head(self):
        C = self.C
        try:
            self._side_name.configure(text=self.selected_code_name or "—")
            if self.launch_allowed:
                if self.debug_allowed:
                    self._side_role.configure(text="ОТЛАДКА", text_color=C["accent"])
                else:
                    self._side_role.configure(text="ДОСТУП РАЗРЕШЁН", text_color=C["green"])
            else:
                self._side_role.configure(text="НЕТ ДОСТУПА", text_color=C["red"])
        except Exception:
            pass

    def _refresh_hero_sub(self, *_):
        try:
            parts = []
            if self.selected_code_name:
                parts.append(f"ИГРОК: {self.selected_code_name}")
            if hasattr(self, "conn_var"):
                dev = f"УСТРОЙСТВО: {self.conn_var.get()}"
                if self.emu_target_label and len(self._emu_list()) >= 2:
                    dev += f" ({self.emu_target_label})"
                parts.append(dev)
            if hasattr(self, "app_var") and self.app_var.get():
                parts.append(self.app_var.get())
            self.hero_sub.configure(text="   ·   ".join(parts))
        except Exception:
            pass

    # ── Прогресс и статус в нижней панели ──────────────────────────────────────
    def _set_status(self, text, level="info"):
        lbl = getattr(self, "_status_lbl", None)
        if lbl is None:
            return
        C = self.C
        col = {"ok": C["green"], "err": C["red"], "warn": C["accent"]}.get(level, C["subtext"])
        text = text.upper()
        if len(text) > 62:
            text = text[:61] + "…"
        try:
            lbl.configure(text=text, text_color=col)
        except Exception:
            pass

    def _progress_start(self):
        self._busy = True
        self._prog = 0.04
        self._run_errors = False
        try:
            self._progress.configure(progress_color=self.C["green"])
            self._progress.set(self._prog)
        except Exception:
            pass
        self._progress_tick()

    def _progress_tick(self):
        if not self._busy:
            return
        self._prog += (0.93 - self._prog) * 0.04
        try:
            self._progress.set(self._prog)
        except Exception:
            return
        self.root.after(80, self._progress_tick)

    def _progress_done(self):
        self._busy = False
        try:
            self._progress.configure(progress_color=self.C["red"] if self._run_errors else self.C["green"])
            self._progress.set(1.0)
            self.root.after(2500, self._progress_reset)
        except Exception:
            pass

    def _progress_reset(self):
        if self._busy:
            return
        try:
            self._progress.set(0)
            self._progress.configure(progress_color=self.C["green"])
        except Exception:
            pass

    def _with_progress(self, fn):
        self.root.after(0, self._progress_start)
        try:
            fn()
        finally:
            self.root.after(0, self._progress_done)

    # ── Кнопки, пункты меню, поля ──────────────────────────────────────────────
    def _btn_primary(self, parent, text, command, height=44, width=None, size=15):
        # Оранжевая кнопка лаунчера: янтарная заливка + тёмная нижняя кромка
        C = self.C
        outer = ctk.CTkFrame(parent, fg_color=C["accent_dark"], corner_radius=7)
        btn = ctk.CTkButton(
            outer, text=text, command=command, font=self.F("condb", size),
            fg_color=C["accent"], hover_color=C["accent2"],
            text_color=C["btntext"], text_color_disabled="#7A6A2A",
            height=height, corner_radius=6,
        )
        if width:
            outer.configure(width=width, height=height + 3)
            outer.pack_propagate(False)
        btn.pack(fill="x", pady=(0, 3))
        outer.btn = btn
        return outer

    def _btn_ghost(self, parent, text, command, height=36, width=None, danger=False, green=False):
        C = self.C
        base = C["red"] if danger else (C["green"] if green else C["subtext"])
        kw = {"width": width} if width else {}
        return ctk.CTkButton(
            parent, text=text, command=command, font=self.F("cond", 14),
            fg_color=C["card2"], hover_color=C["red_dark"] if danger else C["hover"],
            text_color=base, height=height, corner_radius=6,
            border_width=1, border_color=C["border2"], **kw,
        )

    def _nav_item(self, parent, text, command, active=False, danger=False, green=False):
        # Пункт бокового меню: слева появляется янтарная полоска (как .navbar-item в лаунчере)
        C = self.C
        row = ctk.CTkFrame(parent, fg_color="transparent", height=40, corner_radius=0)
        row.pack(fill="x", pady=1)
        row.pack_propagate(False)
        idle = C["red"] if danger else (C["green"] if green else (C["text"] if active else C["subtext"]))
        hov = C["red"] if danger else (C["green"] if green else C["text"])
        btn = ctk.CTkButton(
            row, text=text.upper(), anchor="w", font=self.F("cond", 15),
            fg_color=C["hover"] if active else "transparent",
            hover_color=C["card2"], text_color=idle,
            corner_radius=6, height=36, command=command,
        )
        btn.pack(fill="x", padx=10, pady=2)
        ind = ctk.CTkFrame(row, width=3, height=18, corner_radius=2,
                           fg_color=C["red"] if danger else C["accent"])
        if active:
            ind.place(x=0, rely=0.5, anchor="w")

        def _enter(_e=None):
            ind.place(x=0, rely=0.5, anchor="w")
            btn.configure(text_color=hov)

        def _leave(_e=None):
            if not active:
                ind.place_forget()
            btn.configure(text_color=idle)

        btn.bind("<Enter>", _enter, add="+")
        btn.bind("<Leave>", _leave, add="+")
        return row

    def _entry(self, parent, placeholder="", height=36, **kw):
        C = self.C
        e = ctk.CTkEntry(
            parent, placeholder_text=placeholder,
            fg_color=C["card2"], border_color=C["border2"], border_width=1,
            text_color=C["text"], placeholder_text_color=C["muted"],
            font=self.F("body", 11), height=height, corner_radius=6, **kw,
        )
        e.bind("<FocusIn>", lambda ev: e.configure(border_color=C["accent"]), add="+")
        e.bind("<FocusOut>", lambda ev: e.configure(border_color=C["border2"]), add="+")
        return e

    def _card(self, parent, row=0, col=0, title=None, colspan=1, pad_top=6, pad_bot=6, padx=(0, 0)):
        C = self.C
        f = ctk.CTkFrame(parent, fg_color=C["card"], corner_radius=10,
                         border_width=1, border_color=C["border"])
        f.grid(row=row, column=col, columnspan=colspan, padx=padx, pady=(pad_top, pad_bot), sticky="nsew")
        f.grid_columnconfigure(0, weight=1)
        if title:
            self._card_title(f, title)
        return f

    def _card_title(self, parent, text, row=0):
        C = self.C
        wrap = ctk.CTkFrame(parent, fg_color="transparent")
        wrap.grid(row=row, column=0, sticky="ew", padx=16, pady=(12, 2))
        ctk.CTkFrame(wrap, width=3, height=16, corner_radius=2, fg_color=C["accent"]).pack(side="left", padx=(0, 10))
        ctk.CTkLabel(wrap, text=text, font=self.F("condb", 15), text_color=C["text"]).pack(side="left")

    def _section_label(self, parent, text, row=0):
        self._card_title(parent, text, row=row)

    def _field_label(self, parent, text, row):
        ctk.CTkLabel(
            parent, text=text, font=self.F("cond", 12),
            text_color=self.C["muted"], anchor="w",
        ).grid(row=row, column=0, padx=16, pady=(8, 3), sticky="w")

    def _info_row(self, parent, label, value, row, color=None, mono=False):
        self._field_label(parent, label, row)
        ctk.CTkLabel(
            parent, text=value,
            font=self.F("mono", 11) if mono else self.F("semi", 12),
            text_color=color or self.C["text"], anchor="w",
        ).grid(row=row + 1, column=0, padx=16, pady=(0, 2), sticky="w")

    def _combo(self, parent, values, variable, row, command=None, pad_bottom=12):
        C = self.C
        kw = dict(
            values=values, variable=variable,
            fg_color=C["card2"], border_color=C["border2"], border_width=1,
            button_color=C["hover"], button_hover_color=C["accent"],
            dropdown_fg_color=C["card"], dropdown_hover_color=C["hover"],
            dropdown_text_color=C["text"], text_color=C["text"],
            font=self.F("body", 11), dropdown_font=self.F("body", 11),
            height=36, corner_radius=6,
        )
        if command:
            kw["command"] = command
        w = ctk.CTkComboBox(parent, **kw)
        w.grid(row=row, column=0, padx=16, pady=(0, pad_bottom), sticky="ew")
        return w

    # ── Диалоги в стиле лаунчера ───────────────────────────────────────────────
    def _dialog(self, title, w, h, sub=None, key=None):
        C = self.C
        # повторное открытие того же окна — заменяем старое, а не плодим копии
        if key:
            old = self._dialog_by_key.get(key)
            try:
                if old is not None and old.winfo_exists():
                    old.destroy()
            except Exception:
                pass
        dlg = ctk.CTkToplevel(self.root)
        dlg.withdraw()
        dlg.title(title or "HassleBot")
        dlg.resizable(False, False)
        dlg.configure(fg_color=C["bg"])
        try:
            dlg.overrideredirect(True)
        except Exception:
            pass
        dlg.transient(self.root)
        self.root.update_idletasks()
        rx = self.root.winfo_rootx() + (self.root.winfo_width() - w) // 2
        ry = self.root.winfo_rooty() + (self.root.winfo_height() - h) // 2
        dlg.geometry(f"{w}x{h}+{max(rx, 0)}+{max(ry, 0)}")

        self._open_dialogs.append(dlg)
        if key:
            self._dialog_by_key[key] = dlg

        def _forget(e=None):
            if e is not None and e.widget is not dlg:
                return
            try:
                self._open_dialogs.remove(dlg)
            except ValueError:
                pass
        dlg.bind("<Destroy>", _forget, add="+")

        body = ctk.CTkFrame(dlg, fg_color=C["bg"], corner_radius=0,
                            border_width=1, border_color=C["border2"])
        body.pack(fill="both", expand=True)

        hdr = ctk.CTkFrame(body, fg_color=C["panel"], corner_radius=0, height=42)
        hdr.pack(fill="x")
        hdr.pack_propagate(False)
        ctk.CTkFrame(hdr, width=3, height=16, corner_radius=2, fg_color=C["accent"]).pack(side="left", padx=(16, 10))
        tl = ctk.CTkLabel(hdr, text=(title or "").upper(), font=self.F("condb", 15), text_color=C["text"])
        tl.pack(side="left")
        if sub:
            sl = ctk.CTkLabel(hdr, text=sub, font=self.F("body", 10), text_color=C["muted"])
            sl.pack(side="left", padx=(10, 0), pady=(3, 0))
            self._bind_drag(sl, dlg)
        ctk.CTkButton(
            hdr, text="✕", width=42, height=42, corner_radius=0, font=self.F("body", 12),
            fg_color="transparent", hover_color=C["red"], text_color=C["subtext"],
            command=dlg.destroy,
        ).pack(side="right")
        ctk.CTkButton(
            hdr, text="—", width=42, height=42, corner_radius=0, font=self.F("body", 12),
            fg_color="transparent", hover_color=C["hover"], text_color=C["subtext"],
            command=self._minimize,
        ).pack(side="right")
        self._bind_drag(hdr, dlg)
        self._bind_drag(tl, dlg)

        # Окно показываем невидимым, а проявляем после того, как вызывающий код наполнил его содержимым
        try:
            dlg.attributes("-alpha", 0.0)
        except Exception:
            pass
        dlg.deiconify()
        dlg.lift()

        def _fade(a=0.0):
            try:
                if not dlg.winfo_exists():
                    return
                if a == 0.0:
                    dlg.update_idletasks()
                    try:
                        dlg.focus_force()
                    except Exception:
                        pass
                a = min(a + 0.2, 1.0)
                dlg.attributes("-alpha", a)
                if a < 1.0:
                    dlg.after(10, lambda: _fade(a))
            except Exception:
                pass
        dlg.after(25, _fade)
        return dlg, body

    def _on_ui_error(self, exc, value, tb):
        """Ошибка в обработчике кнопки: в exe без консоли её не видно — показываем и пишем в ui_diag.log."""
        import traceback
        try:
            base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
            folder = os.path.join(base, "HassleBot")
            os.makedirs(folder, exist_ok=True)
            with open(os.path.join(folder, "ui_diag.log"), "a", encoding="utf-8") as f:
                f.write("".join(traceback.format_exception(exc, value, tb)) + "\n")
        except Exception:
            pass
        try:
            self.log(f"[X] Ошибка интерфейса: {exc.__name__}: {value}")
            self._msgbox("error", "Ошибка", f"{exc.__name__}: {str(value)[:300]}")
        except Exception:
            pass

    def _msgbox(self, kind, title, text):
        C = self.C
        color = {"error": C["red"], "warning": C["accent"], "info": C["green"]}.get(kind, C["accent"])
        lines = sum(max(1, len(s) // 46 + 1) for s in str(text).split("\n"))
        h = min(170 + 19 * lines, 460)
        dlg, body = self._dialog(title, 440, h)
        ctk.CTkFrame(body, height=3, corner_radius=0, fg_color=color).pack(fill="x")
        ctk.CTkLabel(
            body, text=str(text), font=self.F("body", 11), text_color=C["text"],
            wraplength=390, justify="left", anchor="w",
        ).pack(fill="x", padx=24, pady=(20, 12))
        ok = self._btn_primary(body, "ОК", dlg.destroy, height=38, width=140, size=15)
        ok.pack(side="bottom", anchor="e", padx=24, pady=(0, 18))
        try:
            self.root.wait_window(dlg)
        except Exception:
            pass

    def open_password_manager(self):
        """Пароли автовхода: один общий + при необходимости отдельный пароль для конкретного ника."""
        user = self.selected_code_name
        if not user:
            self.log("[X] Ошибка: пользователь не выбран")
            return

        C = self.C
        dialog, body = self._dialog("Пароли входа", 640, 640, sub=f"игрок: {user}", key="passwords")

        # ── Общий пароль ───────────────────────────────────────
        ctk.CTkLabel(
            body, text="ОБЩИЙ ПАРОЛЬ  (для всех ников без своего пароля)",
            font=self.F("cond", 13), text_color=C["muted"], anchor="w",
        ).pack(fill="x", padx=16, pady=(14, 4))

        common_row = ctk.CTkFrame(body, fg_color="transparent")
        common_row.pack(fill="x", padx=16)
        common_row.grid_columnconfigure(0, weight=1)
        common_entry = self._entry(common_row, "Пароль от игровых аккаунтов", height=34, show="•")
        common_entry.grid(row=0, column=0, sticky="ew", pady=2)
        cur = self.get_local_password(user)
        if cur:
            common_entry.insert(0, cur)

        def toggle_common():
            common_entry.configure(show="" if common_entry.cget("show") else "•")

        def save_common():
            pwd = common_entry.get()
            self.set_local_password(user, pwd)
            self._msgbox("info", "Готово",
                         "Общий пароль сохранён." if pwd else "Общий пароль удалён.")

        self._btn_ghost(common_row, "ПОКАЗАТЬ", toggle_common, height=34, width=96).grid(
            row=0, column=1, padx=(6, 0))
        self._btn_primary(common_row, "СОХРАНИТЬ", save_common, height=34, width=120, size=14).grid(
            row=0, column=2, padx=(6, 0))

        # ── Пароли для отдельных ников ─────────────────────────
        ctk.CTkLabel(
            body, text="ПАРОЛИ ДЛЯ ОТДЕЛЬНЫХ НИКОВ  (приоритетнее общего)",
            font=self.F("cond", 13), text_color=C["muted"], anchor="w",
        ).pack(fill="x", padx=16, pady=(16, 4))

        list_frame = ctk.CTkScrollableFrame(
            body, fg_color=C["card"], corner_radius=10,
            border_width=1, border_color=C["border"],
            scrollbar_button_color=C["border2"],
            scrollbar_button_hover_color=C["accent"],
        )
        list_frame.pack(fill="both", expand=True, padx=16, pady=(0, 6))

        def refresh():
            for w in list_frame.winfo_children():
                w.destroy()
            mp = self.get_local_nick_passwords(user)
            if not mp:
                ctk.CTkLabel(
                    list_frame, text="ПЕРСОНАЛЬНЫХ ПАРОЛЕЙ НЕТ — ДЛЯ ВСЕХ ОБЩИЙ",
                    font=self.F("cond", 14), text_color=C["muted"],
                ).pack(pady=18)
                return
            for nick in sorted(mp.keys(), key=str.lower):
                row = ctk.CTkFrame(list_frame, fg_color=C["card2"], corner_radius=8,
                                   border_width=1, border_color=C["border"])
                row.pack(fill="x", pady=3, padx=2)
                row.grid_columnconfigure(0, weight=1)
                ctk.CTkLabel(
                    row, text=f"{nick}   ·   {'•' * 8}", font=self.F("mono", 12),
                    text_color=C["text"], anchor="w",
                ).grid(row=0, column=0, padx=(12, 6), pady=8, sticky="ew")
                ctk.CTkButton(
                    row, text="✕", width=32, height=28, font=self.F("body", 11),
                    fg_color="transparent", hover_color=C["red"],
                    text_color=C["subtext"], corner_radius=6,
                    command=lambda n=nick: (self.delete_local_nick_password(user, n), refresh()),
                ).grid(row=0, column=1, padx=(6, 10), pady=8)

        form = ctk.CTkFrame(body, fg_color="transparent")
        form.pack(fill="x", padx=16, pady=(6, 6))
        form.grid_columnconfigure(0, weight=1)
        form.grid_columnconfigure(1, weight=1)
        nick_entry = self._entry(form, "Ник, например Ivan_Petrov", height=34)
        nick_entry.grid(row=0, column=0, sticky="ew", padx=(0, 4), pady=4)
        nick_pass_entry = self._entry(form, "Пароль для этого ника", height=34, show="•")
        nick_pass_entry.grid(row=0, column=1, sticky="ew", padx=(4, 0), pady=4)

        def add_nick():
            nick = self._norm_nick(nick_entry.get())
            pwd = nick_pass_entry.get()
            if not re.fullmatch(r"[A-Za-z0-9_.\[\]()$@=-]{3,32}", nick):
                self._msgbox("error", "Ошибка", "Укажите ник как в игре, например Ivan_Petrov")
                return
            if not pwd:
                self._msgbox("error", "Ошибка", "Введите пароль для этого ника")
                return
            self.set_local_nick_password(user, nick, pwd)
            nick_entry.delete(0, "end")
            nick_pass_entry.delete(0, "end")
            refresh()

        self._btn_primary(form, "ДОБАВИТЬ ПАРОЛЬ ДЛЯ НИКА", add_nick, height=41, size=15).grid(
            row=1, column=0, columnspan=2, sticky="ew", pady=(6, 0))

        ctk.CTkLabel(
            body,
            text="Пароли хранятся только на этом ПК (зашифрованно). Чтобы изменения заработали, "
                 "переустановите код (Установить код / Автовставка).",
            font=self.F("body", 10), text_color=C["muted"], wraplength=590, justify="left", anchor="w",
        ).pack(fill="x", padx=16, pady=(4, 12))

        refresh()

    def open_local_account_manager(self):
        user = self.selected_code_name
        if not user:
            self.log("[X] Ошибка: пользователь не выбран")
            return

        C = self.C
        dialog, body = self._dialog("Локальные токены", 640, 660, sub=f"игрок: {user}", key="tokens")

        list_frame = ctk.CTkScrollableFrame(
            body, fg_color=C["card"], corner_radius=10,
            border_width=1, border_color=C["border"],
            scrollbar_button_color=C["border2"],
            scrollbar_button_hover_color=C["accent"],
        )
        list_frame.pack(fill="both", expand=True, padx=16, pady=(14, 6))

        def mask_token(token: str) -> str:
            if not token:
                return "***"
            if token.startswith("vk1."):
                return ("VK · id" + token.split("@")[1]) if "@" in token else "VK · страница не указана"
            if token.startswith("ds."):
                return "канал " + token.split("@")[1] if "@" in token else "личные сообщения"
            if ":" in token:
                return token.split(":")[0] + ":***"
            return "***"

        def refresh():
            for w in list_frame.winfo_children():
                w.destroy()
            notes = self.get_local_user_config(user).get("NOTES", {})
            kind = {"ВКонтакте": "vk", "Discord": "ds"}.get(mode["v"], "tg")
            tag = {"tg": "TG", "vk": "ВК", "ds": "DS"}[kind]
            accs = [a for a in self.get_local_account_numbers(user)
                    if self.get_local_account_token(user, a, kind)]
            if not accs:
                ctk.CTkLabel(
                    list_frame,
                    text={"tg": "ТОКЕНЫ TELEGRAM ЕЩЁ НЕ ДОБАВЛЕНЫ", "vk": "КЛЮЧИ ВК ЕЩЁ НЕ ДОБАВЛЕНЫ",
                          "ds": "ТОКЕНЫ DISCORD ЕЩЁ НЕ ДОБАВЛЕНЫ"}[kind],
                    font=self.F("cond", 14), text_color=C["muted"],
                ).pack(pady=18)
                return
            for acc in accs:
                note = notes.get(acc, "")
                token = self.get_local_account_token(user, acc, kind)
                row = ctk.CTkFrame(list_frame, fg_color=C["card2"], corner_radius=8,
                                   border_width=1, border_color=C["border"])
                row.pack(fill="x", pady=3, padx=2)
                row.grid_columnconfigure(1, weight=1)
                ctk.CTkLabel(
                    row, text=f"#{acc}", font=self.F("condb", 16),
                    text_color=C["accent2"], width=46,
                ).grid(row=0, column=0, padx=(10, 6), pady=8)
                txt = f"{tag} · " + mask_token(token)
                if note:
                    txt += f"   ·   {note}"
                ctk.CTkLabel(
                    row, text=txt, font=self.F("mono", 11),
                    text_color=C["text"], anchor="w",
                ).grid(row=0, column=1, padx=6, pady=8, sticky="ew")
                ctk.CTkButton(
                    row, text="✕", width=32, height=28, font=self.F("body", 11),
                    fg_color="transparent", hover_color=C["red"],
                    text_color=C["subtext"], corner_radius=6,
                    command=lambda a=acc, k=kind: (self.delete_local_account(user, a, k), refresh()),
                ).grid(row=0, column=2, padx=(6, 10), pady=8)

        form = ctk.CTkFrame(body, fg_color="transparent")
        form.pack(fill="x", padx=16, pady=(6, 14))
        form.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(form, text="№", font=self.F("cond", 13), text_color=C["muted"]).grid(
            row=1, column=0, padx=(0, 8), pady=4)
        acc_entry = self._entry(form, "Например: 9", height=34, width=90)
        acc_entry.grid(row=1, column=1, sticky="w", pady=4)
        TG_HINT, VK_HINT = "Токен бота от @BotFather", "Ключ доступа сообщества (vk1.a.…)"
        TG_NOTE, VK_NOTE = "Комментарий, например @hb_z09_bot", "Комментарий, например название сообщества"
        mode = {"v": "Telegram"}
        token_entry = self._entry(form, TG_HINT, height=34)
        token_entry.grid(row=2, column=0, columnspan=3, sticky="ew", pady=4)
        page_entry = self._entry(form, "Ваша страница ВК: ник (pelsak), id или ссылка vk.com/…", height=34)
        page_entry.grid(row=3, column=0, columnspan=3, sticky="ew", pady=4)
        page_entry.grid_remove()          # показывается только в режиме ВКонтакте
        note_entry = self._entry(form, TG_NOTE, height=34)
        note_entry.grid(row=4, column=0, columnspan=3, sticky="ew", pady=4)

        def btn_text():
            return {"ВКонтакте": "ДОБАВИТЬ КЛЮЧ ВК", "Discord": "ДОБАВИТЬ БОТА DISCORD"}.get(
                mode["v"], "ДОБАВИТЬ ТОКЕН TELEGRAM")

        def on_mode(value):
            mode["v"] = value
            token_hint, extra_hint, note_hint = {
                "ВКонтакте": (VK_HINT, "Ваша страница ВК: ник (pelsak), id или ссылка vk.com/…", VK_NOTE),
                "Discord": ("Токен бота Discord (раздел Bot на discord.com/developers)",
                            "ID канала для этого аккаунта (пусто — личные сообщения)",
                            "Комментарий, например название канала"),
            }.get(value, (TG_HINT, "", TG_NOTE))
            add_btn.configure(text=btn_text())
            token_entry.configure(placeholder_text=token_hint)
            note_entry.configure(placeholder_text=note_hint)
            page_entry.delete(0, "end")          # страница ВК и ID канала — разные вещи
            if extra_hint:
                page_entry.configure(placeholder_text=extra_hint)
                page_entry.grid()
            else:
                page_entry.grid_remove()
            refresh()

        ctk.CTkLabel(form, text="ДОБАВИТЬ В:", font=self.F("cond", 13), text_color=C["subtext"]).grid(
            row=0, column=0, padx=(0, 8), pady=(0, 6), sticky="w")
        seg = ctk.CTkSegmentedButton(
            form, values=["Telegram", "ВКонтакте", "Discord"], command=on_mode, height=34,
            fg_color=C["card2"], selected_color=C["accent"], selected_hover_color=C["accent"],
            unselected_color=C["card2"], unselected_hover_color=C["hover"],
            text_color=C["text"], font=self.F("cond", 13),
        )
        seg.set("Telegram")
        seg.grid(row=0, column=1, columnspan=2, sticky="ew", pady=(0, 6))

        def clear_form():
            acc_entry.delete(0, "end")
            token_entry.delete(0, "end")
            page_entry.delete(0, "end")
            note_entry.delete(0, "end")
            refresh()

        def add_account():
            acc = acc_entry.get().strip()
            # убираем пробелы, переносы строк и невидимые символы, которые тянутся при копировании
            token = re.sub(_WS_RE, "", token_entry.get())
            note = note_entry.get().strip()
            if not re.match(r"^\d{1,3}$", acc):
                self._msgbox("error", "Ошибка", "Номер аккаунта должен быть числом, например 9")
                return
            if mode["v"] == "ВКонтакте":
                m = re.fullmatch(r"(vk1\.a\.[A-Za-z0-9_-]{50,300})(?:@(\d{1,12}))?", token)
                if not m:
                    self._msgbox("error", "Ошибка",
                                 "Ключ сообщества похож на неверный.\n\nФормат: vk1.a.XXXX…\n"
                                 "Берётся в сообществе: Управление → Работа с API → Ключи доступа.")
                    return
                key, peer_in = m.groups()
                page = page_entry.get().strip()
                if not page and not peer_in:
                    self._msgbox("error", "Ошибка", "Укажите вашу страницу ВК: ник, id или ссылку.")
                    return
                if not page:                        # ключ уже вставлен вместе с @id
                    self.add_local_account(user, acc, key + "@" + peer_in, note)
                    clear_form()
                    return
                add_btn.configure(state="disabled", text="ПРОВЕРЯЮ…")

                def work():
                    peer, err = vk_resolve_peer(key, page)

                    def done():
                        try:
                            add_btn.configure(state="normal", text=btn_text())
                        except Exception:
                            return                   # окно уже закрыли
                        if err:
                            self._msgbox("error", "ВКонтакте", err)
                            return
                        self.add_local_account(user, acc, "%s@%d" % (key, peer), note)
                        clear_form()
                    try:
                        self.root.after(0, done)
                    except Exception:
                        pass
                threading.Thread(target=work, daemon=True).start()
                return
            if mode["v"] == "Discord":
                channel = re.sub(_WS_RE, "", page_entry.get())
                if not re.fullmatch(self.DS_RE, token):
                    self._msgbox("error", "Discord",
                                 "Токен бота Discord похож на неверный.\n\n"
                                 "discord.com/developers → ваше приложение → Bot → Reset Token.")
                    return
                if channel and not re.fullmatch(r"\d{15,22}", channel):
                    self._msgbox("error", "Discord",
                                 "ID канала — это длинное число.\n\n"
                                 "Включите «Режим разработчика», затем правой кнопкой по каналу → «Копировать ID».")
                    return
                self.add_local_account(user, acc, "ds." + token + ("@" + channel if channel else ""), note)
                clear_form()
                return
            if not re.fullmatch(self.TOKEN_RE, token) or self._transport_of(token) != "tg":
                self._msgbox(
                    "error", "Ошибка",
                    "Токен бота похож на неверный.\n\nПример формата:\n1234567890:AAE..."
                )
                return
            self.add_local_account(user, acc, token, note)
            clear_form()

        def import_clipboard():
            try:
                text = self.root.clipboard_get()
            except Exception:
                text = ""
            n = self.import_accounts_from_text(user, text)
            if n:
                self._msgbox("info", "Готово", f"Импортировано токенов: {n}")
            else:
                self._msgbox(
                    "warning", "Ничего не найдено",
                    "В буфере обмена не найдено пар «номер + токен».\n\n"
                    "Скопируйте текст вида:\n1: 1234567890:AAE...\n2: 1234567891:AAF..."
                )
            refresh()

        btns = ctk.CTkFrame(form, fg_color="transparent")
        btns.grid(row=5, column=0, columnspan=3, sticky="ew", pady=(8, 0))
        btns.grid_columnconfigure(0, weight=1)
        btns.grid_columnconfigure(1, weight=1)
        self._btn_ghost(btns, "ИМПОРТ ИЗ БУФЕРА", import_clipboard, height=44).grid(
            row=0, column=0, sticky="ew", padx=(0, 6))
        add_holder = self._btn_primary(btns, "ДОБАВИТЬ ТОКЕН TELEGRAM", add_account, height=41, size=14)
        add_holder.grid(row=0, column=1, sticky="ew", padx=(6, 0))
        add_btn = add_holder.btn          # сама кнопка: только у неё есть text= и state=

        refresh()

    # ──────────────────────────────────────────────────────────────────────────
    # Загрузка конфигураций
    # ──────────────────────────────────────────────────────────────────────────
    def fetch_code_files(self):
        try:
            self.log("Загрузка конфигураций...")

            list_url = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/HassleB/List.js"
            response = requests.get(list_url, timeout=10)
            response.raise_for_status()
            list_content = response.text

            import re
            user_pattern = r"['\"](\w+)['\"]:\s*\{"
            users = re.findall(user_pattern, list_content)

            if not users:
                self.log("[X] Ошибка: Пользователи не найдены в List.js")
                return False

            # Токены больше не хранятся в List.js — берём количество из локального хранилища
            self.user_token_counts = {
                user: len(self.get_local_account_numbers(user)) for user in users
            }

            self.code_files = []
            for idx, user in enumerate(users):
                self.code_files.append({
                    'name': f'{user}.js',
                    'url': None,
                    'html_url': None,
                    'user': user,
                })


            self.log(f"[√] Конфигурации загружены: {', '.join(users)}")

            return True

        except Exception as e:
            self.log(f"[X] Не удалось загрузить конфигурации: {e}")
            return False

    def fetch_last_commit(self, file_name, subdir=".js%2BLoad.js"):
        commit_cache_file = self.script_dir / f"commit_cache_{subdir}_{file_name}.json"
        current_time = time.time()
        if current_time - self.cache_time < 3600 and commit_cache_file.exists():
            try:
                with open(commit_cache_file, 'r', encoding='utf-8') as f:
                    last_commit = json.load(f)
                return self.format_commit_info(last_commit)
            except Exception:
                pass
        try:
            commits_url = f"https://api.github.com/repos/BensonZahar/Hud.js/commits?path={subdir}/{file_name}"
            response = requests.get(commits_url, timeout=10)
            response.raise_for_status()
            commits = response.json()
            if not commits:
                return "Нет информации о коммите"
            last_commit = commits[0]['commit']
            with open(commit_cache_file, 'w', encoding='utf-8') as f:
                json.dump(last_commit, f)
            self.cache_time = current_time
            return self.format_commit_info(last_commit)
        except Exception:
            return "Ошибка загрузки коммита"

    def format_commit_info(self, commit):
        date_str = commit['author']['date']
        dt = datetime.fromisoformat(date_str.rstrip('Z'))
        formatted_date = dt.strftime("%Y-%m-%d %H:%M:%S")
        message = commit['message']
        return f"{formatted_date}: {message}"

    # ──────────────────────────────────────────────────────────────────────────
    # GUI — основной экран
    # ──────────────────────────────────────────────────────────────────────────
    def setup_gui(self):
        C = self.C
        for w in list(self.left_col.winfo_children()):
            w.destroy()
        self.left_col.grid_columnconfigure((0, 1), weight=1, uniform="cols")

        # ── Карточка: Устройство ───────────────────────────────
        dev = self._card(self.left_col, 0, 0, title="УСТРОЙСТВО", pad_top=4, padx=(0, 6))

        self._field_label(dev, "ТИП ПОДКЛЮЧЕНИЯ", row=1)
        self.conn_var = ctk.StringVar(value="Физическое")
        self.conn_menu = self._combo(
            dev,
            values=["Физическое", "Клон (999)", "MEmu", "NOX"],
            variable=self.conn_var,
            row=2,
        )
        self.conn_var.trace_add("write", self.detect_app_folders)
        self.conn_var.trace_add("write", self._refresh_hero_sub)

        self._field_label(dev, "ПАПКА ПРИЛОЖЕНИЯ", row=3)
        self.app_var = ctk.StringVar(value="")
        self.app_menu = self._combo(dev, values=[], variable=self.app_var, row=4, pad_bottom=8)
        self.app_var.trace_add("write", self._refresh_hero_sub)
        self.auto_btn = self._btn_ghost(dev, "АВТОВСТАВКА ВО ВСЕ ПАПКИ", self.auto_insert_all, height=36)
        self.auto_btn.grid(row=5, column=0, padx=16, pady=(0, 16), sticky="ew")

        # ── Карточка: Профиль ──────────────────────────────────
        prof = self._card(self.left_col, 0, 1, title="ПРОФИЛЬ", pad_top=4, padx=(6, 0))
        if self.debug_allowed and self.code_files:
            user_names = [f.get('user', f['name'].replace('.js', '')) for f in self.code_files]
            self._field_label(prof, "ИГРОК", row=1)
            self.owner_user_var = ctk.StringVar(
                value=self.selected_code_name or user_names[0]
            )
            self._combo(
                prof,
                values=user_names,
                variable=self.owner_user_var,
                row=2,
                command=self._on_owner_user_change,
                pad_bottom=4,
            )
            self._on_owner_user_change(self.owner_user_var.get())
            nxt = 3
        else:
            self._info_row(prof, "ИГРОК", self.selected_code_name or "—", row=1, color=C["accent2"])
            nxt = 3
        self._info_row(
            prof, "ДОСТУП",
            "Отладка" if self.debug_allowed else "Обычный",
            row=nxt, color=C["green"],
        )
        self._info_row(prof, "HWID", self.hwid or "UNKNOWN", row=nxt + 2, mono=True)
        ctk.CTkFrame(prof, height=10, fg_color="transparent").grid(row=nxt + 4, column=0)

        # ── NOX-секция (показывается только при 2+ экземплярах) ─
        self.nox_sect = ctk.CTkFrame(
            self.left_col, fg_color=C["card"], corner_radius=10,
            border_width=1, border_color=C["border"],
        )
        self.nox_sect.grid_columnconfigure(0, weight=1)
        self._emu_sel_sig = None

        # ── Инфо о коммите ─────────────────────────────────────
        if self.full_logging and self.last_commit_info:
            ctk.CTkLabel(
                self.left_col,
                text=f"↑ {self.last_commit_info}",
                font=self.F("body", 9),
                text_color=C["muted"],
                wraplength=680, justify="left", anchor="w",
            ).grid(row=2, column=0, columnspan=2, padx=4, pady=(2, 8), sticky="w")

        self._update_side_head()
        self._refresh_hero_sub()
        self.update_gui()

    def _on_owner_user_change(self, value):
        self.selected_code_name = value
        self._update_side_head()
        self._refresh_hero_sub()

    # ── Выбор экземпляра эмулятора (MEmu / NOX, если запущено 2+) ──────────────
    def _emu_list(self):
        conn = self.conn_var.get() if hasattr(self, "conn_var") else ""
        if conn == "MEmu":
            return self.memu_active_devices
        if conn == "NOX":
            return self.nox_active_devices
        return []

    def _apply_emu_target(self, devices):
        """Ставит device_param по выбору в селекторе (если выбора нет — первый экземпляр).
        Вызывается из select_connection, поэтому выбор не сбрасывается при каждой операции."""
        if not devices:
            return
        for d in devices:
            if d["label"] == self.emu_target_label:
                self.device_param = d["param"]
                return
        self.device_param = devices[0]["param"]

    def _on_emu_target(self, val):
        self.emu_target_label = val
        self._apply_emu_target(self._emu_list())
        self.log(f"[√] Цель: {'все экземпляры' if val == self.EMU_ALL else val}")
        self._refresh_hero_sub()
        # у разных экземпляров могут быть разные папки приложения
        self.detect_app_folders()

    def _update_emu_selector(self):
        if not hasattr(self, 'nox_sect'):
            return
        C = self.C
        conn = self.conn_var.get()
        devices = self._emu_list()

        if conn not in ("MEmu", "NOX") or len(devices) < 2:
            self.nox_sect.grid_remove()
            self.emu_target_label = None
            self._emu_sel_sig = None
            self._refresh_hero_sub()
            return

        labels = [d["label"] for d in devices] + [self.EMU_ALL]
        if self.emu_target_label not in labels:
            self.emu_target_label = self.EMU_ALL
        self._apply_emu_target(devices)

        sig = (conn, tuple(labels))
        if sig == self._emu_sel_sig:
            self._refresh_hero_sub()
            return                      # список экземпляров не менялся — не перестраиваем
        self._emu_sel_sig = sig

        for w in self.nox_sect.winfo_children():
            w.destroy()
        self.nox_sect.grid(row=1, column=0, columnspan=2, pady=(6, 6), sticky="ew")
        self._card_title(self.nox_sect, f"{conn} — ВЫБОР ЭКЗЕМПЛЯРА")

        self.emu_target_var = ctk.StringVar(value=self.emu_target_label)
        self._field_label(self.nox_sect, "ЦЕЛЬ", row=1)
        self._combo(self.nox_sect, labels, self.emu_target_var, row=2,
                    command=self._on_emu_target, pad_bottom=6)

        ports_text = "   ".join(f"{d['label']}: порт {d['port']}" for d in devices)
        ctk.CTkLabel(
            self.nox_sect, text=ports_text,
            font=self.F("mono", 10), text_color=C["muted"],
            anchor="w", justify="left", wraplength=620,
        ).grid(row=3, column=0, padx=16, pady=(0, 14), sticky="w")
        self._refresh_hero_sub()

    def detect_app_folders(self, *args):
        # Всё блокирующее (ADB + select_connection) — в фоновый поток.
        # GUI обновляем только через root.after, чтобы не было гонки с потоком установки.
        def _run():
            if self.select_connection():
                self.root.after(0, self._update_emu_selector)
                # Снимаем снапшот сразу после select_connection
                adb_path = self.adb_path
                device_param = list(self.device_param)
                storage_path = self.storage_path
                try:
                    cmd = [adb_path] + device_param + [
                        "shell", "ls", "-1", storage_path
                    ]
                    result = subprocess.run(
                        cmd, capture_output=True, text=True,
                        creationflags=subprocess.CREATE_NO_WINDOW
                        if platform.system() == "Windows" else 0,
                    )
                    if result.returncode == 0:
                        folders = [
                            f.strip() for f in result.stdout.splitlines()
                            if f.strip().startswith("com.hassle.online")
                        ]
                        def _update(folders=folders):
                            self.app_menu.configure(values=folders)
                            if folders:
                                self.app_var.set(folders[0])
                                self.log(f"[√] Обнаружено папок: {len(folders)}")
                            else:
                                self.app_var.set("")
                                self.log("[X] Папки com.hassle.online* не найдены")
                        self.root.after(0, _update)
                    else:
                        self.root.after(0, lambda: self.log("[X] Ошибка при получении списка папок"))
                except Exception as e:
                    self.root.after(0, lambda e=e: self.log(f"[X] Ошибка обнаружения папок: {e}"))
            else:
                def _clear():
                    self.app_menu.configure(values=[])
                    self.app_var.set("")
                    self._update_emu_selector()
                self.root.after(0, _clear)
        threading.Thread(target=_run, daemon=True).start()

    # ──────────────────────────────────────────────────────────────────────────
    # GUI — блок действий
    # ──────────────────────────────────────────────────────────────────────────
    def update_gui(self):
        C = self.C

        # ── Боковое меню ────────────────────────────────────────
        for w in list(self.nav.winfo_children()):
            w.destroy()
        for w in list(self.side_bottom.winfo_children()):
            w.destroy()

        self._nav_item(self.nav, "Установить код", lambda: self.execute_action("1"), active=True)
        self._nav_item(self.nav, "Автовставка", self.auto_insert_all)
        self._nav_item(self.nav, "Убрать код", lambda: self.execute_action("2"))
        self._nav_item(self.nav, "Проверить файлы", lambda: self.execute_action("3"))
        self._nav_item(self.nav, "Токены аккаунтов", self.open_local_account_manager)
        self._nav_item(self.nav, "Пароли входа", self.open_password_manager)
        if self.full_logging:
            self._nav_item(self.nav, "Скачать Hud.js", lambda: self.execute_action("4"))
            self._nav_item(self.nav, "Скачать .js файлы", self.open_js_downloader)
        if self.debug_allowed:
            self._nav_item(self.nav, "Включить отладку", self.activate_debug_mode, green=True)

        self._nav_item(self.side_bottom, "Выход", self.on_close, danger=True)

        # ── Нижняя панель: статус + прогресс + главная кнопка ──
        bb = self.bottom_bar
        for w in list(bb.winfo_children()):
            w.destroy()
        bb.grid()
        bb.grid_columnconfigure(0, weight=1)
        bb.grid_columnconfigure(1, weight=0)
        bb.grid_rowconfigure(0, weight=1)

        left = ctk.CTkFrame(bb, fg_color="transparent")
        left.grid(row=0, column=0, sticky="ew", padx=(28, 20))
        self._status_lbl = ctk.CTkLabel(
            left, text="ГОТОВ К УСТАНОВКЕ", font=self.F("cond", 16),
            text_color=C["subtext"], anchor="w",
        )
        self._status_lbl.pack(fill="x", pady=(0, 7))
        self._progress = ctk.CTkProgressBar(
            left, height=14, corner_radius=3, border_width=1,
            border_color=C["border"], fg_color=C["card2"],
            progress_color=C["green"],
        )
        self._progress.set(0)
        self._progress.pack(fill="x")

        self.install_btn = self._btn_primary(
            bb, "УСТАНОВИТЬ КОД", lambda: self.execute_action("1"),
            height=50, width=240, size=18,
        )
        self.install_btn.grid(row=0, column=1, padx=(0, 28), pady=16)

    def finalize_launch(self):
        # Сетевые запросы — в фоне, интерфейс не замирает
        def _worker():
            if self.full_logging:
                self.load_commit_info = self.fetch_last_commit("Load.js", "HassleB")
                self.script_commit_info = self.fetch_last_commit("hasslebot_exe.py", "installerEXE")
            else:
                self.load_commit_info = ""
                self.script_commit_info = ""
            self.root.after(0, self.setup_gui)
            self.root.after(0, self.initialize_checks)
        threading.Thread(target=_worker, daemon=True).start()

    def initialize_checks(self):
        # Скачивание/запуск ADB — в фоне; диалоги ошибок показываем уже в главном потоке
        threading.Thread(target=self._init_checks_worker, daemon=True).start()

    def _init_checks_worker(self):
        err = None
        self.check_memu_installation()
        self.check_nox_installation()
        if not self.download_and_extract_adb() and not self._adb_fallback():
            err = "Не удалось подготовить ADB. Проверьте интернет и антивирус (он мог удалить adb.exe) и запустите программу снова."
        elif not self.check_adb_exists():
            err = "Не удалось подготовить ADB. Проверьте интернет и антивирус (он мог удалить adb.exe) и запустите программу снова."
        else:
            try:
                subprocess.run(
                    [str(self.local_adb), "start-server"],
                    capture_output=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW
                    if platform.system() == "Windows" else 0,
                )
            except Exception:
                pass
        self.root.after(0, lambda: self._init_checks_done(err))

    def _init_checks_done(self, err):
        if err:
            self._msgbox("error", "Ошибка", err)
            return
        self.log("[√] Система готова")
        self._set_ready()
        # Авто-определение папок при запуске
        self.root.after(200, self.detect_app_folders)

    # ──────────────────────────────────────────────────────────────────────────
    # HWID / авторизация
    # ──────────────────────────────────────────────────────────────────────────
    def get_hwid(self):
        """Получить уникальный аппаратный идентификатор машины."""
        import hashlib
        parts = []
        if platform.system() == "Windows":
            for cmd, header in [
                (['wmic', 'cpu', 'get', 'ProcessorId'], 'ProcessorId'),
                (['wmic', 'baseboard', 'get', 'SerialNumber'], 'SerialNumber'),
                (['wmic', 'diskdrive', 'get', 'SerialNumber'], 'SerialNumber'),
            ]:
                try:
                    r = subprocess.run(
                        cmd, capture_output=True, text=True,
                        creationflags=subprocess.CREATE_NO_WINDOW,
                    )
                    lines = [l.strip() for l in r.stdout.splitlines()
                             if l.strip() and l.strip() != header]
                    if lines:
                        parts.append(lines[0])
                except Exception:
                    pass
        if not parts:
            parts.append(platform.node())
        combined = '-'.join(parts)
        return hashlib.sha256(combined.encode()).hexdigest()[:16].upper()

    def check_hwid_in_list(self):
        """Проверить HWID в List.js. Возвращает (имя, debug) или (None, None) или ('error', причина)."""
        import re
        url = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/HassleB/List.js"
        try:
            r = requests.get(url, timeout=10)
            r.raise_for_status()
            content = r.text
        except Exception as e:
            return "error", str(e)

        # Ищем все блоки пользователей
        user_pattern = re.compile(r"['\"](\w+)['\"]:\s*\{")
        for m in user_pattern.finditer(content):
            user = m.group(1)
            # Берём кусок текста блока этого пользователя
            chunk = content[m.start(): m.start() + 2000]
            # Ищем HWID в блоке
            hwid_m = re.search(r"HWID\s*:\s*['\"]([^'\"]*)['\"]", chunk)
            if not hwid_m:
                continue
            # несколько HWID через запятую / пробел / точку с запятой: 'AAAA..., BBBB...'
            hwids = {h.upper() for h in re.split(r"[\s,;]+", hwid_m.group(1)) if h}
            if self.hwid not in hwids:
                continue
            # Совпадение — извлекаем DEBUG
            debug_m = re.search(r"DEBUG\s*:\s*(true|false)", chunk)
            debug = (debug_m.group(1) == "true") if debug_m else False
            return user, debug

        return None, None

    def show_no_access_screen(self, extra_msg=None):
        # Экран 'нет доступа' с возможностью скопировать HWID
        for w in list(self.left_col.winfo_children()):
            w.destroy()
        for w in list(self.nav.winfo_children()):
            w.destroy()
        for w in list(self.side_bottom.winfo_children()):
            w.destroy()
        try:
            self.bottom_bar.grid_remove()
        except Exception:
            pass

        C = self.C
        self._set_state("НЕТ ДОСТУПА", C["red"])
        self._update_side_head()
        try:
            self.hero_sub.configure(text="ДОСТУП ОГРАНИЧЕН")
        except Exception:
            pass

        self.left_col.grid_columnconfigure((0, 1), weight=1, uniform="cols")
        card = ctk.CTkFrame(
            self.left_col, fg_color=C["card"], corner_radius=10,
            border_width=1, border_color=C["red_dark"],
        )
        card.grid(row=0, column=0, columnspan=2, padx=70, pady=(6, 10), sticky="ew")
        card.grid_columnconfigure(0, weight=1)

        ctk.CTkFrame(card, height=3, corner_radius=0, fg_color=C["red"]).grid(
            row=0, column=0, sticky="ew", padx=1, pady=(1, 0))

        ctk.CTkLabel(
            card, text="НЕТ ДОСТУПА", font=self.F("condb", 30), text_color=C["red"],
        ).grid(row=1, column=0, pady=(18, 4))

        if extra_msg:
            ctk.CTkLabel(
                card, text=extra_msg, font=self.F("body", 11), text_color=C["subtext"],
            ).grid(row=2, column=0, pady=(0, 8))

        ctk.CTkLabel(
            card, text="ВАШ HWID ДЛЯ ПОЛУЧЕНИЯ ДОСТУПА", font=self.F("cond", 13),
            text_color=C["muted"],
        ).grid(row=3, column=0, pady=(6, 6))

        hwid_box = ctk.CTkFrame(card, fg_color=C["card2"], corner_radius=8,
                                border_width=1, border_color=C["border2"])
        hwid_box.grid(row=4, column=0, padx=60, pady=(0, 14), sticky="ew")
        hwid_box.grid_columnconfigure(0, weight=1)
        ctk.CTkLabel(
            hwid_box, text=self.hwid or "UNKNOWN",
            font=self.F("mono", 18), text_color=C["accent2"],
        ).grid(row=0, column=0, padx=14, pady=14)

        copy_holder = {}

        def _copy():
            self.root.clipboard_clear()
            self.root.clipboard_append(self.hwid or "")
            b = copy_holder["b"].btn
            b.configure(text="СКОПИРОВАНО ✓")
            self.root.after(2000, lambda: b.configure(text="СКОПИРОВАТЬ HWID"))

        copy_btn = self._btn_primary(card, "СКОПИРОВАТЬ HWID", _copy, height=44, size=16)
        copy_holder["b"] = copy_btn
        copy_btn.grid(row=5, column=0, padx=60, pady=(0, 10), sticky="ew")

        ctk.CTkLabel(
            card,
            text="Скопируйте HWID и отправьте его владельцу для получения доступа",
            font=self.F("body", 10), text_color=C["muted"], wraplength=420,
        ).grid(row=6, column=0, pady=(0, 20))

        self._nav_item(self.side_bottom, "Выход", self.on_close, danger=True)

    def activate_launch_permission(self):
        # HWID (wmic) и запросы к GitHub выполняются в фоне: окно остаётся живым —
        # кнопки, перетаскивание, сворачивание работают с первой секунды
        threading.Thread(target=self._access_worker, daemon=True).start()

    def _access_worker(self):
        self.hwid = self.get_hwid()
        self.log(f"HWID: {self.hwid}")
        self.log("Проверка доступа в List.js...")

        name, debug = self.check_hwid_in_list()

        if name == "error":
            self.log(f"[X] Ошибка: Не удалось загрузить List.js ({debug})")
            self.root.after(0, lambda: self.show_no_access_screen("Ошибка подключения к серверу"))
            return

        if name is None:
            self.log("[!] HWID не найден — доступ запрещён")
            self.root.after(0, self.show_no_access_screen)
            return

        # HWID найден — авторизация
        self.launch_allowed     = True
        self.full_logging       = debug
        self.debug_allowed      = debug
        self.selected_code_name = name

        self.log(f"[√] Доступ разрешён: {name}" + (" (с отладкой)" if debug else ""))

        if self.fetch_code_files():
            self.root.after(0, self.finalize_launch)
        else:
            self.log("[X] Ошибка: Не удалось загрузить конфигурации")
            self.root.after(2000, self.on_close)

    def activate_debug_mode(self):
        if self.debug_allowed:
            self.full_logging = True
            self.log("Режим отладки активирован")
            self.update_gui()
        else:
            self.log("[X] Ошибка: Отладка не разрешена")

    # ──────────────────────────────────────────────────────────────────────────
    # Диалог выбора аккаунта (переработан в стиле сайта)
    # ──────────────────────────────────────────────────────────────────────────
    def show_replace_warning(self, app_folder):
        C = self.C
        acc_nums = self.get_local_account_numbers(self.selected_code_name)
        acc_rows = max(1, (len(acc_nums) + 7) // 8)
        DW, DH = 420, 360 + 48 * (acc_rows - 1)
        dialog, body = self._dialog(
            "Выбор аккаунта", DW, DH,
            sub=f"игрок: {self.selected_code_name or '—'} · {app_folder}",
            key="pick_account",
        )

        transport = {"v": self.get_transport()}
        status_lbl = ctk.CTkLabel(body, text="", font=self.F("body", 11), text_color=C["muted"])

        def refresh_status():
            tr = transport["v"]
            what = {"tg": "токен Telegram", "vk": "ключ ВК", "ds": "токен Discord"}[tr]
            have = [n for n in acc_buttons
                    if self.get_local_account_token(self.selected_code_name, n, tr)]
            # показываем только номера, у которых есть ключ выбранного мессенджера
            for btn in acc_buttons.values():
                btn.grid_forget()
            for i, n in enumerate(have):
                acc_buttons[n].grid(row=i // 8, column=i % 8, padx=3, pady=3)
            if acc_buttons and not have:
                grid.configure(height=1)              # пустая рамка сама не сжимается
            chosen = acc_var.get()
            if chosen and chosen not in have:         # у выбранного номера нет ключа этого вида
                acc_var.set("")
                for btn in acc_buttons.values():
                    btn.configure(fg_color=C["card2"], text_color=C["subtext"], border_color=C["border2"])
                chosen = ""
            if chosen:
                status_lbl.configure(text=f"✓ {what} для #{chosen} есть",
                                     text_color=C["green"])
            elif have:
                status_lbl.configure(text="Выберите аккаунт", text_color=C["muted"])
            else:
                status_lbl.configure(
                    text=f"Нет {self.TRANSPORTS[tr][1]} — добавьте в «Токены аккаунтов»",
                    text_color=C["red"])

        def on_transport(value):
            transport["v"] = {"ВКонтакте": "vk", "Discord": "ds"}.get(value, "tg")
            refresh_status()

        ctk.CTkLabel(
            body, text="КУДА ПРИХОДЯТ УВЕДОМЛЕНИЯ", font=self.F("cond", 14),
            text_color=C["subtext"],
        ).pack(pady=(18, 8))
        tseg = ctk.CTkSegmentedButton(
            body, values=["Telegram", "ВКонтакте", "Discord"], command=on_transport, height=32,
            fg_color=C["card2"], selected_color=C["accent"], selected_hover_color=C["accent"],
            unselected_color=C["card2"], unselected_hover_color=C["hover"],
            text_color=C["text"], font=self.F("cond", 14),
        )
        tseg.set(self.TRANSPORTS[transport["v"]][0])
        tseg.pack()

        ctk.CTkLabel(
            body, text="ВЫБЕРИТЕ НОМЕР АККАУНТА", font=self.F("cond", 14),
            text_color=C["subtext"],
        ).pack(pady=(18, 10))

        remembered = self.get_folder_account(app_folder)
        if remembered in acc_nums:
            default_acc = remembered          # для этой папки номер уже выбирали
        elif self.selected_account_number in acc_nums:
            default_acc = self.selected_account_number
        else:
            default_acc = ''
        acc_var = ctk.StringVar(value=default_acc)
        grid = ctk.CTkFrame(body, fg_color="transparent")
        grid.pack()
        acc_buttons = {}

        def select_acc(n):
            acc_var.set(n)
            refresh_status()
            for num, btn in acc_buttons.items():
                sel = (num == n)
                btn.configure(
                    fg_color=C["accent"] if sel else C["card2"],
                    text_color=C["btntext"] if sel else C["subtext"],
                    border_color=C["accent"] if sel else C["border2"],
                )

        if not acc_nums:
            ctk.CTkLabel(
                grid, text="Токены аккаунтов ещё не добавлены",
                font=self.F("body", 11), text_color=C["muted"],
            ).grid(row=0, column=0, pady=(0, 10))
            self._btn_primary(
                grid, "ДОБАВИТЬ ТОКЕНЫ",
                lambda: (dialog.destroy(), self.open_local_account_manager()),
                height=38, size=15,
            ).grid(row=1, column=0)

        for idx, n in enumerate(acc_nums):
            is_sel = (n == acc_var.get())
            btn = ctk.CTkButton(
                grid, text=f"#{n}",
                width=40, height=40,
                font=self.F("condb", 15),
                fg_color=C["accent"] if is_sel else C["card2"],
                hover_color=C["accent2"],
                text_color=C["btntext"] if is_sel else C["subtext"],
                border_width=1,
                border_color=C["accent"] if is_sel else C["border2"],
                corner_radius=6,
                command=lambda x=n: select_acc(x),
            )
            btn.grid(row=idx // 8, column=idx % 8, padx=3, pady=3)
            acc_buttons[n] = btn

        status_lbl.pack(pady=(10, 0))
        refresh_status()

        def on_start():
            chosen = acc_var.get()
            if not chosen:
                self.log("[X] Ошибка: Номер аккаунта не выбран")
                return
            tr = transport["v"]
            if not self.get_local_account_token(self.selected_code_name, chosen, tr):
                self.log(f"[X] Для аккаунта #{chosen} нет {self.TRANSPORTS[tr][1]} — "
                         f"добавьте его в «Токены аккаунтов» или переключите вариант")
                return
            self.set_transport(tr)
            self.selected_account_number = chosen
            self.remember_folder_account(app_folder, chosen)
            dialog.destroy()
            threading.Thread(
                target=lambda: self._with_progress(
                    lambda: self._run_on_targets(self.replace_with_code, app_folder)),
                daemon=True,
            ).start()

        bot = ctk.CTkFrame(body, fg_color="transparent")
        bot.pack(side="bottom", fill="x", padx=24, pady=(0, 20))
        bot.grid_columnconfigure(0, weight=1)
        bot.grid_columnconfigure(1, weight=1)
        self._btn_ghost(bot, "ОТМЕНА", dialog.destroy, height=44).grid(
            row=0, column=0, sticky="ew", padx=(0, 6))
        self._btn_primary(bot, "УСТАНОВИТЬ", on_start, height=41, size=16).grid(
            row=0, column=1, sticky="ew", padx=(6, 0))

    # ──────────────────────────────────────────────────────────────────────────
    # Диалог скачивания .js (переработан)
    # ──────────────────────────────────────────────────────────────────────────
    def open_js_downloader(self):
        app_folder = self.app_var.get()
        if not app_folder:
            self.log("[X] Ошибка: Папка приложения не выбрана")
            return
        if not self.select_connection():
            self.log("[X] Ошибка: Устройство не подключено")
            return

        C = self.C
        import tkinter as tk
        dialog, body = self._dialog("Скачать .js файлы", 480, 560, key="js_dl")

        # Поиск
        search_var = tk.StringVar()
        sf = ctk.CTkFrame(body, fg_color="transparent")
        sf.pack(fill="x", padx=16, pady=(14, 0))
        self._entry(sf, "Поиск файла…", height=36, textvariable=search_var).pack(fill="x")

        # Список файлов
        list_frame = ctk.CTkScrollableFrame(
            body, fg_color=C["card"], corner_radius=10,
            border_width=1, border_color=C["border"],
            scrollbar_button_color=C["border2"],
            scrollbar_button_hover_color=C["accent"],
        )
        list_frame.pack(fill="both", expand=True, padx=16, pady=(10, 4))

        status_lbl = ctk.CTkLabel(
            body, text="Загрузка списка файлов…",
            font=self.F("cond", 13), text_color=C["subtext"],
        )
        status_lbl.pack(pady=(4, 2))

        dl_holder = self._btn_primary(body, "СКАЧАТЬ ВЫБРАННЫЕ", None, height=46, size=17)
        dl_holder.pack(fill="x", padx=16, pady=(4, 16))
        dl_btn = dl_holder.btn
        dl_btn.configure(state="disabled")

        check_vars = {}
        all_files = []

        def render_list(filter_text=""):
            for w in list_frame.winfo_children():
                w.destroy()
            query = filter_text.strip().lower()
            visible = [f for f in all_files if query in f.lower()] if query else all_files
            if not visible:
                ctk.CTkLabel(
                    list_frame,
                    text="НИЧЕГО НЕ НАЙДЕНО" if query else "ФАЙЛЫ .JS НЕ НАЙДЕНЫ",
                    font=self.F("cond", 14), text_color=C["muted"],
                ).pack(pady=14)
                return
            for fname in visible:
                if fname not in check_vars:
                    check_vars[fname] = tk.BooleanVar(value=False)
                row_f = ctk.CTkFrame(list_frame, fg_color="transparent")
                row_f.pack(fill="x", pady=2)
                ctk.CTkCheckBox(
                    row_f, text=fname, variable=check_vars[fname],
                    font=self.F("mono", 11), text_color=C["text"],
                    fg_color=C["accent"], hover_color=C["accent2"],
                    checkmark_color=C["btntext"], border_color=C["border2"],
                    corner_radius=4, checkbox_width=20, checkbox_height=20,
                ).pack(side="left", padx=6)

        def on_search(*_):
            render_list(search_var.get())

        search_var.trace_add("write", on_search)

        def populate(files):
            all_files.clear()
            all_files.extend(files)
            check_vars.clear()
            if not files:
                status_lbl.configure(text="ФАЙЛЫ НЕ НАЙДЕНЫ")
                render_list()
                return
            status_lbl.configure(text=f"НАЙДЕНО ФАЙЛОВ: {len(files)}")
            render_list(search_var.get())
            dl_btn.configure(state="normal")

        def fetch_files():
            remote_path = f"{self.storage_path}/{app_folder}/files/Assets/webview/assets"
            try:
                cmd = [self.adb_path] + self.device_param + ["shell", "ls", remote_path]
                result = subprocess.run(
                    cmd, capture_output=True, text=True,
                    creationflags=subprocess.CREATE_NO_WINDOW
                    if platform.system() == "Windows" else 0,
                )
                if result.returncode != 0:
                    dialog.after(0, lambda: status_lbl.configure(
                        text="ОШИБКА: НЕ УДАЛОСЬ ПОЛУЧИТЬ СПИСОК ФАЙЛОВ"))
                    return
                files = sorted([
                    f.strip() for f in result.stdout.splitlines()
                    if f.strip().endswith(".js")
                ])
                dialog.after(0, lambda: populate(files))
            except Exception as e:
                dialog.after(0, lambda err=e: status_lbl.configure(text=f"ОШИБКА: {err}"))

        def do_download():
            selected = [fname for fname, var in check_vars.items() if var.get()]
            if not selected:
                status_lbl.configure(text="ВЫБЕРИТЕ ХОТЯ БЫ ОДИН ФАЙЛ")
                return
            dl_btn.configure(state="disabled", text="СКАЧИВАНИЕ…")
            threading.Thread(
                target=lambda: self.download_js_files(
                    app_folder, selected, status_lbl, dl_btn, dialog),
                daemon=True,
            ).start()

        dl_btn.configure(command=do_download)
        threading.Thread(target=fetch_files, daemon=True).start()

    def download_js_files(self, app_folder, files, status_lbl, dl_btn, dialog):
        remote_base = f"{self.storage_path}/{app_folder}/files/Assets/webview/assets"
        desktop = self._get_desktop_path()
        save_dir = desktop / "HassleBot" / self._get_device_folder_name() / "JsDownload"
        save_dir.mkdir(parents=True, exist_ok=True)
        total = len(files)
        ok = 0
        for i, fname in enumerate(files, 1):
            dialog.after(0, lambda i=i, f=fname: status_lbl.configure(
                text=f"СКАЧИВАНИЕ {i}/{total}: {f}"))
            remote_file = f"{remote_base}/{fname}"
            local_file = save_dir / fname
            try:
                cmd = [self.adb_path] + self.device_param + ["pull", remote_file, str(local_file)]
                result = subprocess.run(
                    cmd, capture_output=True, text=True,
                    creationflags=subprocess.CREATE_NO_WINDOW
                    if platform.system() == "Windows" else 0,
                )
                if result.returncode == 0:
                    ok += 1
                    self.log(f"[√] Скачан: {fname}")
                else:
                    self.log(f"[X] Ошибка: {fname}")
            except Exception as e:
                self.log(f"[X] Ошибка {fname}: {e}")

        def finish():
            status_lbl.configure(text=f"ГОТОВО: {ok}/{total} ФАЙЛОВ")
            dl_btn.configure(state="normal", text="СКАЧАТЬ ВЫБРАННЫЕ")
            self.log(f"[√] JsDownload: скачано {ok}/{total} файлов в {save_dir}")

        dialog.after(0, finish)

    def _get_device_folder_name(self):
        mapping = {
            "Физическое": "Физическое",
            "Клон (999)": "Клон",
            "MEmu": "MEmu",
            "NOX": "NOX",
        }
        return mapping.get(self.conn_var.get(), "Устройство")

    def _get_desktop_path(self):
        if platform.system() == "Windows":
            try:
                import winreg
                key = winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders")
                desktop, _ = winreg.QueryValueEx(key, "Desktop")
                winreg.CloseKey(key)
                return Path(desktop)
            except Exception:
                pass
        for candidate in [Path.home() / "Desktop", Path.home() / "Рабочий стол"]:
            if candidate.exists():
                return candidate
        return Path.home()

    # ──────────────────────────────────────────────────────────────────────────
    # ADB / устройства
    # ──────────────────────────────────────────────────────────────────────────
    def check_memu_installation(self):
        for path in self.memu_paths:
            if Path(path).exists():
                self.memu_path = path
                self.memu_adb = path.replace("MEmu.exe", "adb.exe")
                self.log("[√] Успешно: Эмулятор MEmu найден" if not self.full_logging
                         else "[√] Выполнено: Эмулятор MEmu найден")
                return True
        self.log("[X] Ошибка: Эмулятор MEmu не найден")
        return False

    def check_nox_installation(self):
        for path in self.nox_paths:
            if Path(path).exists():
                self.nox_path = path
                self.nox_adb = path.replace("Nox.exe", "nox_adb.exe")
                self.log("[√] Успешно: Эмулятор NOX найден" if not self.full_logging
                         else "[√] Выполнено: Эмулятор NOX найден")
                return True
        self.log("[X] Ошибка: Эмулятор NOX не найден")
        return False

    # ── ADB: надёжная подготовка (сам лечит битую папку в TEMP) ─────────────────
    # Раньше ADB считался готовым, если существует папка %TEMP%\adb_temp\adb, даже пустая.
    # Если распаковка прервалась (закрыли программу, антивирус, сбой диска) или очистка
    # удалила часть файлов, папка оставалась неполной и дальше всегда было
    # «ADB не найден» - лечилось только ручным удалением adb_temp. Теперь проверяются
    # сами файлы, а битая копия удаляется и ставится заново автоматически.
    ADB_URL = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/installerEXE/adb.zip"
    ADB_REQUIRED = ("adb.exe", "AdbWinApi.dll", "AdbWinUsbApi.dll")

    def _adb_dir_ok(self, folder):
        """В папке есть все нужные файлы и они не пустые."""
        try:
            folder = Path(folder)
            return all((folder / n).is_file() and (folder / n).stat().st_size > 0
                       for n in self.ADB_REQUIRED)
        except Exception:
            return False

    def _adb_runs(self, exe):
        """adb.exe реально запускается (только Windows). Таймаут не считаем поломкой."""
        if platform.system() != "Windows":
            return True
        try:
            subprocess.run([str(exe), "version"], capture_output=True, timeout=10,
                           creationflags=subprocess.CREATE_NO_WINDOW)
            return True
        except subprocess.TimeoutExpired:
            return True
        except Exception:
            return False

    def _adb_zip_valid(self, path):
        try:
            with zipfile.ZipFile(path, "r") as z:
                if z.testzip() is not None:
                    return False
                names = {n.replace("\\", "/") for n in z.namelist()}
            return all("adb/" + n in names for n in self.ADB_REQUIRED)
        except Exception:
            return False

    def _adb_cache_zip(self):
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return Path(base) / "HassleBot" / "adb.zip"

    def _kill_temp_adb(self):
        """Сервер adb остаётся жить после start-server и держит adb.exe из TEMP открытым:
        из-за этого папку нельзя было удалить. Гасим только тот adb, что лежит в adb_temp."""
        if platform.system() != "Windows":
            return
        flags = subprocess.CREATE_NO_WINDOW
        try:
            if self.local_adb.exists():
                subprocess.run([str(self.local_adb), "kill-server"],
                               capture_output=True, timeout=8, creationflags=flags)
        except Exception:
            pass
        try:
            ps = ("Get-Process adb -ErrorAction SilentlyContinue | "
                  "Where-Object { $_.Path -like '*adb_temp*' } | Stop-Process -Force")
            subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                           capture_output=True, timeout=10, creationflags=flags)
        except Exception:
            pass

    def _wipe_dir(self, path):
        """Удаляет папку целиком, с повторами. True, если её больше нет."""
        path = Path(path)
        for attempt in range(4):
            if not path.exists():
                return True
            shutil.rmtree(path, ignore_errors=True)
            if not path.exists():
                return True
            if attempt == 1:
                self._kill_temp_adb()
            time.sleep(0.4)
        return not path.exists()

    def _fetch_adb_zip(self):
        """Путь к рабочему adb.zip: свежий с GitHub, иначе сохранённая копия. Иначе None."""
        cache = self._adb_cache_zip()
        for attempt in range(2):
            fd, tmp = tempfile.mkstemp(suffix=".zip", prefix="adb_dl_")
            os.close(fd)
            try:
                r = requests.get(self.ADB_URL, timeout=20)
                r.raise_for_status()
                with open(tmp, "wb") as f:
                    f.write(r.content)
                if self._adb_zip_valid(tmp):
                    try:
                        cache.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(tmp, str(cache) + ".tmp")
                        os.replace(str(cache) + ".tmp", cache)
                    except Exception:
                        pass
                    return Path(tmp)
                if self.full_logging:
                    self.log("[!] Предупреждение: скачанный adb.zip повреждён, пробую ещё раз")
            except Exception as e:
                if self.full_logging:
                    self.log(f"[!] Предупреждение: загрузка ADB не удалась: {e}")
            try:
                os.remove(tmp)
            except Exception:
                pass
            time.sleep(1)
        if cache.exists() and self._adb_zip_valid(cache):
            self.log("[!] Нет доступа к GitHub, беру сохранённую копию ADB")
            fd, tmp = tempfile.mkstemp(suffix=".zip", prefix="adb_cache_")
            os.close(fd)
            shutil.copyfile(cache, tmp)
            return Path(tmp)
        return None

    def download_and_extract_adb(self):
        ok_msg = "[√] Успешно: ADB готов" if not self.full_logging else "[√] Выполнено: ADB готов"
        # 1. Целая рабочая копия уже есть - ничего не делаем
        if self._adb_dir_ok(self.local_adb.parent) and self._adb_runs(self.local_adb):
            self.log(ok_msg)
            return True
        # 2. Папка есть, но она битая/неполная - убираем и ставим заново
        if self.temp_adb_dir.exists():
            self.log("Найден повреждённый ADB, восстанавливаю...")
            if not self._wipe_dir(self.temp_adb_dir):
                self._kill_temp_adb()
                if not self._wipe_dir(self.temp_adb_dir):
                    # папка чем-то занята - ставим рядом в новую
                    alt = Path(tempfile.gettempdir()) / f"adb_temp_{int(time.time())}"
                    self.temp_adb_dir = alt
                    self.local_adb = alt / "adb" / "adb.exe"
        zip_path = None
        stage = self.temp_adb_dir.with_name(self.temp_adb_dir.name + "_new")
        try:
            self.log("Загрузка ADB..." if not self.full_logging
                     else "Скачиваем adb.zip во временную папку...")
            zip_path = self._fetch_adb_zip()
            if zip_path is None:
                self.log("[X] Ошибка: Не удалось загрузить ADB" if not self.full_logging
                         else "[X] Не выполнено: ADB не скачался и сохранённой копии нет")
                return False
            self.log("Распаковка ADB..." if not self.full_logging
                     else "Распаковка adb.zip во временную папку...")
            # Распаковываем в соседнюю папку и только целую подменяем на место:
            # прерванная распаковка больше не оставляет «полу-папку» на месте рабочей
            self._wipe_dir(stage)
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(stage)
            if not self._adb_dir_ok(stage / "adb"):
                self.log("[X] Ошибка: Не удалось распаковать ADB")
                self._wipe_dir(stage)
                return False
            moved = False
            for _ in range(5):
                try:
                    os.replace(stage, self.temp_adb_dir)
                    moved = True
                    break
                except Exception:
                    time.sleep(0.5)  # антивирус проверяет свежие файлы
            if not moved:
                # переименовать не дали - работаем прямо из папки распаковки
                self.temp_adb_dir = stage
                self.local_adb = stage / "adb" / "adb.exe"
            if not self._adb_dir_ok(self.local_adb.parent):
                self.log("[X] Ошибка: ADB распакован не полностью")
                return False
            if not self._adb_runs(self.local_adb):
                self.log("[X] Ошибка: ADB не запускается (возможно, его блокирует антивирус)")
                return False
            self.log(ok_msg)
            return True
        except Exception as e:
            self.log("[X] Ошибка: Не удалось загрузить ADB" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка загрузки ADB: {e}")
            self._wipe_dir(stage)
            return False
        finally:
            if zip_path is not None:
                try:
                    os.remove(zip_path)
                except Exception:
                    pass

    def _adb_fallback(self):
        """Не вышло поставить свой ADB - берём чужой рабочий: MEmu, NOX или из PATH."""
        for cand in (self.memu_adb, self.nox_adb, shutil.which("adb")):
            try:
                if cand and Path(cand).is_file() and self._adb_runs(cand):
                    self.local_adb = Path(cand)
                    self.log(f"[!] Использую найденный ADB: {cand}")
                    return True
            except Exception:
                continue
        return False

    def check_adb_exists(self):
        if not self.local_adb.is_file():
            self.log("[X] Ошибка: ADB не найден")
            return False
        return True
    # ── /ADB ───────────────────────────────────────────────────────────────────

    def download_code(self, url):
        try:
            response = requests.get(url, timeout=30)
            response.raise_for_status()
            code = response.text.strip()
            if not code:
                self.log("[X] Ошибка: Код пуст")
                return None
            code = code.replace('\r\n', '\n').replace('\r', '\n').strip() + '\n'
            self.log("[√] Успешно: Код загружен" if not self.full_logging
                     else "[√] Выполнено: Код загружен")
            return code
        except Exception as e:
            self.log("[X] Ошибка: Не удалось загрузить код" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка загрузки кода: {e}")
            return None

    def remove_old_code(self, content, new_code):
        if not content:
            return content
        START_MARKER = "// === HASSLE LOAD BOT CODE START ==="
        END_MARKER = "// === HASSLE LOAD BOT CODE END ==="
        start_idx = content.find(START_MARKER)
        if start_idx != -1:
            end_idx = content.find(END_MARKER, start_idx + len(START_MARKER))
            if end_idx != -1:
                removed_content = content[:start_idx] + content[end_idx + len(END_MARKER):]
                if self.full_logging:
                    self.log("[√] Выполнено: Удалён старый код по маркерам")
                return removed_content.rstrip() + '\n'
        if self.full_logging:
            self.log("[!] Предупреждение: Маркеры не найдены, вставка в конец без удаления")
        return content.rstrip() + '\n'

    def select_connection(self):
        if not self.local_adb.exists() and not self.memu_adb and not self.nox_adb:
            self.log("[X] Ошибка: ADB не готов")
            return False
        conn_choice = self.conn_var.get()
        if conn_choice == "Физическое":
            if not self.local_adb.exists():
                self.log("[X] Ошибка: ADB не готов")
                return False
            self.adb_path = str(self.local_adb)
            self.storage_path = "/sdcard/Android/data"
            return self.check_physical_device()
        elif conn_choice == "Клон (999)":
            if not self.local_adb.exists():
                self.log("[X] Ошибка: ADB не готов")
                return False
            self.adb_path = str(self.local_adb)
            self.storage_path = "/storage/emulated/999/Android/data"
            return self.check_physical_device()
        elif conn_choice == "MEmu":
            if self.memu_adb and Path(self.memu_adb).exists():
                self.adb_path = self.memu_adb
            else:
                if not self.local_adb.exists():
                    self.log("[X] Ошибка: ADB не готов")
                    return False
                self.adb_path = str(self.local_adb)
            self.storage_path = "/sdcard/Android/data"
            return self.check_memu_device()
        elif conn_choice == "NOX":
            if self.nox_adb and Path(self.nox_adb).exists():
                self.adb_path = self.nox_adb
            else:
                if not self.local_adb.exists():
                    self.log("[X] Ошибка: ADB не готов")
                    return False
                self.adb_path = str(self.local_adb)
            self.storage_path = "/sdcard/Android/data"
            return self.check_nox_device()
        return False

    def check_physical_device(self):
        try:
            self.log("Проверка подключения...")
            result = subprocess.run(
                [self.adb_path, "devices"], capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if "device" not in result.stdout:
                self.log("[X] Ошибка: Устройство не найдено")
                return False
            lines = result.stdout.strip().split('\n')
            device_found = False
            for line in lines:
                if "\tdevice" in line and "127.0.0.1:" not in line:
                    device_id = line.split('\t')[0].strip()
                    self.device_param = ["-s", device_id]
                    self.log("[√] Успешно: Устройство подключено" if not self.full_logging
                             else "[√] Выполнено: Устройство подключено")
                    device_found = True
                    break
            if not device_found:
                self.device_param = []
                self.log("[√] Успешно: Устройство подключено" if not self.full_logging
                         else "[√] Выполнено: Устройство подключено")
            return True
        except Exception as e:
            self.log("[X] Ошибка: Не удалось проверить устройство" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка проверки устройства: {e}")
            return False

    def _memu_vm_names(self):
        """{индекс экземпляра: имя} из memuc.exe listvms — те же имена, что в окне Multi-MEmu.
        Если memuc не найден или упал — пустой словарь (тогда будет «MEmu #индекс»)."""
        if not self.memu_path:
            return {}
        memuc = Path(self.memu_path).with_name("memuc.exe")
        if not memuc.exists():
            return {}
        try:
            r = subprocess.run(
                [str(memuc), "listvms"], capture_output=True, timeout=10,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
        except Exception:
            return {}
        text = None
        for enc in ("utf-8", "mbcs", "cp866"):
            try:
                text = r.stdout.decode(enc)
                break
            except (UnicodeDecodeError, LookupError):
                continue
        if text is None:
            text = r.stdout.decode("utf-8", errors="replace")
        names = {}
        for line in text.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 2 and parts[0].isdigit() and parts[1]:
                names[int(parts[0])] = parts[1]
        return names

    def check_memu_device(self):
        self.log("Проверка подключения...")
        found = []   # [(индекс экземпляра, порт)]
        for idx in range(self.MEMU_MAX_INSTANCES):
            port = self.MEMU_BASE_PORT + idx * self.MEMU_PORT_STEP
            if not self._is_port_open(port):
                continue
            addr = f"127.0.0.1:{port}"
            try:
                subprocess.run(
                    [self.adb_path, "connect", addr],
                    capture_output=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                result = subprocess.run(
                    [self.adb_path, "-s", addr, "get-state"],
                    capture_output=True, text=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                if result.returncode == 0 and "device" in result.stdout:
                    found.append((idx, port))
            except Exception:
                continue

        if not found:
            self.memu_active_devices = []
            self.log("[X] Ошибка: Эмулятор MEmu не отвечает")
            return False

        names = self._memu_vm_names()
        devices, used = [], set()
        for idx, port in found:
            label = names.get(idx) or f"MEmu #{idx}"
            if label in used:                       # одинаковые имена — различаем по индексу
                label = f"{label} #{idx}"
            used.add(label)
            devices.append({
                "port": str(port), "index": idx, "label": label,
                "param": ["-s", f"127.0.0.1:{port}"],
            })
        self.memu_active_devices = devices
        self._apply_emu_target(devices)

        if len(devices) == 1:
            self.log(f"[√] Подключено к эмулятору MEmu: {devices[0]['label']}")
        else:
            self.log(f"[√] Подключено к MEmu: найдено экземпляров — {len(devices)}")
        return True

    def _is_port_open(self, port, host="127.0.0.1", timeout=0.5):
        try:
            with socket.create_connection((host, int(port)), timeout=timeout):
                return True
        except OSError:
            return False

    def check_nox_device(self):
        self.log("Проверка подключения к NOX...")
        nox_ports = ["62001", "62025", "62026", "62027", "62031", "5555", "7555"]
        found = []
        for port in nox_ports:
            if not self._is_port_open(port):
                if self.full_logging:
                    self.log(f"[DEBUG] Порт {port} закрыт, пропуск")
                continue
            if self.full_logging:
                self.log(f"[√] NOX найден на порту {port}")
            try:
                subprocess.run(
                    [self.adb_path, "connect", f"127.0.0.1:{port}"],
                    capture_output=True, text=True, timeout=5,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                result = subprocess.run(
                    [self.adb_path, "-s", f"127.0.0.1:{port}", "get-state"],
                    capture_output=True, text=True, timeout=5,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                if result.returncode == 0 and "device" in result.stdout:
                    found.append(port)
            except Exception as e:
                if self.full_logging:
                    self.log(f"[DEBUG] Порт {port} — ошибка ADB: {e}")
                continue
        if not found:
            self.log("[X] Ошибка: Эмулятор NOX не отвечает")
            self.log("[!] Проверьте: 1) NOX запущен? 2) Включён ADB (Настройки > Рабочий стол > Открыть ADB)?")
            self.nox_active_devices = []
            return False
        self.nox_active_devices = [
            {"port": p, "label": f"NOX {i+1}", "param": ["-s", f"127.0.0.1:{p}"]}
            for i, p in enumerate(found)
        ]
        self._apply_emu_target(self.nox_active_devices)
        self.log(f"[√] Подключено к NOX: найдено экземпляров — {len(found)}")
        return True

    def select_app_folder(self):
        return self.app_var.get()

    def _get_emu_targets(self):
        """Список экземпляров, если выбрано «Все сразу» (MEmu/NOX, 2+ запущено), иначе None."""
        devices = self._emu_list()
        if len(devices) >= 2 and self.emu_target_label in (None, self.EMU_ALL):
            return devices
        return None

    def _run_on_targets(self, func, app_folder):
        targets = self._get_emu_targets()
        if targets:
            orig_param = self.device_param[:]
            for inst in targets:
                self.log(f"[→] Выполняется на {inst['label']} (порт {inst['port']})")
                self.device_param = inst["param"]
                func(app_folder)
            self.device_param = orig_param
        else:
            func(app_folder)

    def execute_action(self, action):
        def run_action():
            if not self.launch_allowed:
                self.log("[X] Ошибка: Нет разрешения на запуск")
                return
            if action not in ["3"] and not self.selected_code_name:
                self.log("[X] Ошибка: Пользователь не выбран")
                return
            if not self.select_connection():
                self.log("[X] Ошибка: Устройство не подключено")
                return
            app_folder = self.select_app_folder()
            if action not in [] and not app_folder:
                self.log("[X] Ошибка: Папка приложения не выбрана")
                return
            if self.full_logging and self.selected_code_name:
                self.log(f"Используется конфигурация пользователя: {self.selected_code_name}, "
                         f"аккаунт: #{self.selected_account_number or '?'}")
            if action == "1":
                # Диалог tkinter нельзя создавать из фонового потока
                self.root.after(0, lambda: self.show_replace_warning(app_folder))
            elif action == "2":
                self._run_on_targets(self.download_without_code, app_folder)
            elif action == "3":
                self._run_on_targets(self.check_files, app_folder)
            elif action == "4":
                self.simple_download(app_folder)

        def _wrapped():
            if action == "1":
                run_action()          # для установки прогресс запускается после выбора аккаунта
            else:
                self._with_progress(run_action)

        threading.Thread(target=_wrapped, daemon=True).start()

    def get_hassle_folders(self, param=None, storage=None):
        param = param or self.device_param
        storage = storage or self.storage_path
        cmd = [self.adb_path] + param + ["shell", "ls", "-1", storage]
        result = subprocess.run(
            cmd, capture_output=True, text=True,
            creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
        )
        if result.returncode == 0:
            return [
                f.strip() for f in result.stdout.splitlines()
                if f.strip().startswith("com.hassle.online")
                and not f.strip().startswith("1com.hassle.online")
            ]
        return []

    def simple_obfuscate(self, code):
        codes = [ord(c) for c in code]
        return (
            f"eval([{','.join(map(str, codes))}]"
            f".map(function(c){{return String.fromCharCode(c)}}).join(''));"
        )

    def replace_with_code(self, app_folder):
        # Снимаем снапшот ADB-состояния до старта операции —
        # защита от гонки: detect_app_folders в фоне может изменить self.device_param
        adb_path     = self.adb_path
        device_param = list(self.device_param)
        target_path  = f"{self.storage_path}/{app_folder}/files/Assets/webview/assets"
        source_file  = f"{target_path}/Hud.js"
        try:
            self.log("Скачивание файла..." if not self.full_logging
                     else f"Скачивание файла {source_file} для обработки...")
            cmd = [adb_path] + device_param + ["pull", source_file, str(self.temp_file)]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode != 0:
                self.log("[X] Ошибка: Не удалось получить файл" if not self.full_logging
                         else f"[X] Не выполнено: Не удалось получить файл: {result.stderr}")
                return
            try:
                with open(self.temp_file, 'r', encoding='utf-8') as f:
                    content = f.read()
            except UnicodeDecodeError:
                self.log("[X] Ошибка: Не удалось декодировать файл Hud.js")
                return
            if not content:
                self.log("[X] Ошибка: Файл Hud.js пуст")
                return
            load_url = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/HassleB/Load.js"
            load_code = self.download_code(load_url)
            if not load_code:
                return
            user_name = self.selected_code_name
            acc_num = self.selected_account_number or ''
            load_code = load_code.replace("const currentUser = '';", f"const currentUser = '{user_name}';")
            load_code = load_code.replace("const accountNumber = '';", f"const accountNumber = '{acc_num}';")
            transport = self.get_transport()
            tr_name = self.TRANSPORTS[transport][0]
            acc_token = self.get_local_account_token(user_name, acc_num, transport) or ''
            if not re.fullmatch(self.TOKEN_RE, acc_token):
                acc_token = ''
            if acc_token:
                self.log(f"[√] {tr_name}: ключ аккаунта #{acc_num} взят из локального хранилища")
            else:
                self.log(f"[!] {tr_name}: для аккаунта #{acc_num} нет ключа — добавьте его в «Токены аккаунтов»")
            load_code = load_code.replace("const accountToken = '';", f"const accountToken = '{acc_token}';")
            # Пароли автовхода: общий + персональные по нику. json.dumps даёт корректный JS-литерал
            # (экранирует кавычки, слэши и не-ASCII), поэтому любой пароль безопасен.
            acc_password = self.get_local_password(user_name)
            nick_passwords = self.get_local_nick_passwords(user_name)
            load_code = load_code.replace("const accountPassword = '';",
                                          f"const accountPassword = {json.dumps(acc_password)};")
            load_code = load_code.replace("const nickPasswords = {};",
                                          f"const nickPasswords = {json.dumps(nick_passwords)};")
            if acc_password or nick_passwords:
                self.log(f"[√] Пароли входа взяты из локального хранилища "
                         f"(общий: {'да' if acc_password else 'нет'}, по нику: {len(nick_passwords)})")
            else:
                self.log("[!] Пароль автовхода не задан — добавьте его в «Пароли входа», иначе вход будет ручной")
            if self.full_logging:
                self.log(f"Используется конфигурация пользователя: {user_name}, аккаунт: #{acc_num}")
                self.log("Поиск и удаление старого кода по маркерам...")
            content = self.remove_old_code(content, load_code)
            start_marker = "// === HASSLE LOAD BOT CODE START ===\n"
            end_marker = "\n// === HASSLE LOAD BOT CODE END ===\n"
            obfuscated_code = self.simple_obfuscate(load_code)
            new_content = content + start_marker + obfuscated_code + end_marker
            new_content = new_content.replace('\r\n', '\n').replace('\r', '\n').rstrip() + '\n'
            target_file = self.hud_file if self.full_logging else self.temp_file
            with open(target_file, 'w', encoding='utf-8', newline='\n') as f:
                f.write(new_content)
            if self.full_logging:
                self.log(f"Размер нового файла: {os.path.getsize(target_file)} байт")
                self.log("[√] Выполнено: Новый код добавлен с маркерами и simple обфускацией")
            self.log("Копирование файла..." if not self.full_logging
                     else f"Копирование файла {target_file} на устройство в {target_path}/Hud.js...")
            cmd = [adb_path] + device_param + ["push", str(target_file), f"{target_path}/Hud.js"]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode == 0:
                self.log("[√] Успешно: Файл заменен" if not self.full_logging
                         else f"[√] Выполнено: Файл заменен с конфигурацией пользователя {user_name}")
                self.replace_loader_files(target_path, adb_path, device_param)
            else:
                self.log("[X] Ошибка: Не удалось заменить файл" if not self.full_logging
                         else f"[X] Не выполнено: Ошибка замены файла: {result.stderr}")
        except Exception as e:
            self.log("[X] Ошибка: Не удалось обработать файл" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка обработки: {e}")
        finally:
            if self.temp_file.exists():
                self.temp_file.unlink()

    def replace_loader_files(self, target_path, adb_path, device_param):
        """Параллельно скачивает все файлы из Загрузчики и заливает одной командой adb push."""
        from urllib.parse import quote
        from concurrent.futures import ThreadPoolExecutor, as_completed
        api_url = (
            "https://api.github.com/repos/BensonZahar/Hud.js/contents/HassleB/"
            + quote("Загрузчики")
        )
        self.log("Обновление файлов из Загрузчики..." if not self.full_logging
                 else f"Запрос списка файлов: {api_url}...")
        try:
            resp = requests.get(api_url, timeout=10)
            resp.raise_for_status()
            entries = resp.json()
        except Exception as e:
            self.log("[X] Ошибка: Не удалось получить список файлов" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка запроса GitHub API Загрузчики: {e}")
            return

        file_entries = [e for e in entries if e.get("type") == "file"]
        if not file_entries:
            self.log("[!] Загрузчики: файлы не найдены на GitHub")
            return

        if self.full_logging:
            self.log(f"Найдено файлов в Загрузчики ({len(file_entries)}): "
                     + ", ".join(e["name"] for e in file_entries))

        # ── Параллельное скачивание ──────────────────────────────────────────
        def download_one(entry):
            filename = entry["name"]
            url = entry.get("download_url")
            if not url:
                return filename, None, "Нет ссылки"
            temp_path = self.script_dir / f"temp_loader_{filename}.tmp"
            try:
                r = requests.get(url, timeout=15)
                r.raise_for_status()
                temp_path.write_bytes(r.content)
                return filename, temp_path, None
            except Exception as exc:
                return filename, None, str(exc)

        downloaded = {}   # filename → temp_path
        workers = min(4, len(file_entries))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {pool.submit(download_one, e): e["name"] for e in file_entries}
            for future in as_completed(futures):
                filename, temp_path, err = future.result()
                if err:
                    self.log(f"[X] Ошибка: {filename} — {err}" if not self.full_logging
                             else f"[X] Не выполнено: Скачивание {filename}: {err}")
                else:
                    downloaded[filename] = temp_path
                    if self.full_logging:
                        self.log(f"Скачан: {filename} ({temp_path.stat().st_size} байт)")

        if not downloaded:
            self.log("[X] Ошибка: Ни один файл из Загрузчики не скачан")
            return

        # ── Пушим каждый файл отдельно (совместимо с любой версией ADB) ──────
        try:
            ok_count = 0
            for filename, temp_path in downloaded.items():
                cmd = [adb_path] + device_param + [
                    "push", str(temp_path), f"{target_path}/{filename}"
                ]
                push_result = subprocess.run(
                    cmd, capture_output=True, text=True,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                if push_result.returncode == 0:
                    ok_count += 1
                    self.log(f"[√] Успешно: {filename} заменён" if not self.full_logging
                             else f"[√] Выполнено: {filename} → {target_path}")
                else:
                    self.log(f"[X] Ошибка: Не удалось залить {filename}" if not self.full_logging
                             else f"[X] Не выполнено: push {filename}: {push_result.stderr.strip()}")
            if self.full_logging and ok_count == len(downloaded):
                self.log(f"[√] Выполнено: все {ok_count} файлов из Загрузчики обновлены")
        finally:
            for temp_path in downloaded.values():
                try:
                    if temp_path.exists():
                        temp_path.unlink()
                except Exception:
                    pass

    def download_without_code(self, app_folder):
        adb_path     = self.adb_path
        device_param = list(self.device_param)
        target_path  = f"{self.storage_path}/{app_folder}/files/Assets/webview/assets"
        source_file  = f"{target_path}/Hud.js"
        try:
            self.log("Скачивание файла..." if not self.full_logging
                     else f"Скачивание файла {source_file}...")
            cmd = [adb_path] + device_param + ["pull", source_file, str(self.temp_file)]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode != 0:
                self.log("[X] Ошибка: Не удалось получить файл" if not self.full_logging
                         else f"[X] Не выполнено: Не удалось получить файл: {result.stderr}")
                return
            try:
                with open(self.temp_file, 'r', encoding='utf-8') as f:
                    content = f.read()
            except UnicodeDecodeError:
                self.log("[X] Ошибка: Не удалось декодировать файл Hud.js")
                return
            if not content:
                self.log("[X] Ошибка: Файл Hud.js пуст")
                return
            if self.full_logging:
                self.log("Удаление кода из файла...")
            content = self.remove_old_code(content, "")
            target_file = self.hud_nocode_file if self.full_logging else self.temp_file
            with open(target_file, 'w', encoding='utf-8', newline='\n') as f:
                f.write(content)
            if self.full_logging:
                self.log(f"Размер нового файла: {os.path.getsize(target_file)} байт")
                self.log("[√] Выполнено: Код удален из файла")
            self.log("Копирование файла..." if not self.full_logging
                     else f"Копирование файла {target_file} на устройство в {target_path}/Hud.js...")
            cmd = [adb_path] + device_param + ["push", str(target_file), f"{target_path}/Hud.js"]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode == 0:
                self.log("[√] Успешно: Файл заменен" if not self.full_logging
                         else "[√] Выполнено: Файл заменен без кода")
            else:
                self.log("[X] Ошибка: Не удалось заменить файл" if not self.full_logging
                         else f"[X] Не выполнено: Ошибка замены файла: {result.stderr}")
        except Exception as e:
            self.log("[X] Ошибка: Не удалось обработать файл" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка обработки: {e}")
        finally:
            if self.temp_file.exists():
                self.temp_file.unlink()

    def check_files(self, app_folder):
        adb_path     = self.adb_path
        device_param = list(self.device_param)
        target_path = f"{self.storage_path}/{app_folder}/files/Assets"
        files_to_check = [
            f"{target_path}/resources_version.txt",
            f"{target_path}/webview/assets/Hud.js",
        ]
        try:
            self.log("Проверка файлов...")
            cmd = [adb_path] + device_param + ["shell", "ls", files_to_check[1]]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode == 0:
                self.log("[√] Успешно: Файл найден" if not self.full_logging else "[√] Файл найден")
                if self.full_logging:
                    cmd_size = [adb_path] + device_param + [
                        "shell", "stat", "-c", "%s", files_to_check[1]]
                    size_result = subprocess.run(
                        cmd_size, capture_output=True, text=True,
                        creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                    )
                    if size_result.returncode == 0:
                        self.log(f"Размер файла: {size_result.stdout.strip()} байт")
            cmd = [adb_path] + device_param + ["shell", "ls", files_to_check[0]]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode == 0:
                self.log("[√] Успешно: Файл найден, удаление..." if not self.full_logging
                         else f"[√] Файл найден: {files_to_check[0]}, удаление...")
                cmd_rm = [adb_path] + device_param + [
                    "shell", "rm", "-f", files_to_check[0]]
                rm_result = subprocess.run(
                    cmd_rm, capture_output=True, text=True,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                if rm_result.returncode == 0:
                    self.log("[√] Успешно: Файл удален" if not self.full_logging else "[√] Файл удален")
                else:
                    self.log("[X] Ошибка: Не удалось удалить файл")
            else:
                self.log("[X] Ошибка: Файл не найден" if not self.full_logging
                         else f"[X] Файл не найден: {files_to_check[0]}")
        except Exception as e:
            self.log("[X] Ошибка: Не удалось проверить файлы" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка проверки: {e}")

    def simple_download(self, app_folder):
        adb_path     = self.adb_path
        device_param = list(self.device_param)
        if not self.full_logging:
            self.log("[X] Ошибка: Скачивание отключено")
            return
        target_path = f"{self.storage_path}/{app_folder}/files/Assets/webview/assets"
        source_file = f"{target_path}/Hud.js"
        try:
            desktop = self._get_desktop_path()
            hassle_folder = desktop / "HassleBot" / self._get_device_folder_name()
            hassle_folder.mkdir(parents=True, exist_ok=True)
            save_path = hassle_folder / "Hud.js"
            self.log(f"Скачивание файла {source_file}...")
            cmd = [adb_path] + device_param + ["pull", source_file, str(save_path)]
            result = subprocess.run(
                cmd, capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
            )
            if result.returncode == 0:
                self.log(f"[√] Успешно! Файл скачан: {save_path}")
            else:
                self.log("[X] Ошибка скачивания файла")
        except Exception as e:
            self.log(f"[X] Ошибка: {e}")

    # ──────────────────────────────────────────────────────────────────────────
    # Лог
    # ──────────────────────────────────────────────────────────────────────────
    def log(self, message):
        """Потокобезопасный лог: вывод в консоль сразу, GUI — только через main-thread."""
        print(f"{datetime.now().strftime('%H:%M:%S')}: {message}")
        if not hasattr(self, 'bottom_bar'):
            return
        # Никогда не трогаем tkinter-виджеты напрямую из фонового потока —
        # только через root.after(), иначе рушится весь widget-tree.
        self.root.after(0, lambda msg=message: self._log_gui(msg))

    def _log_gui(self, message):
        # Исполняется только на главном потоке (через root.after). Всплывающих уведомлений нет —
        # сообщение показывается только в строке состояния нижней панели.
        if message.startswith('[√]'):
            level, clean = "ok", message[4:].strip()
        elif message.startswith('[X]'):
            level, clean = "err", message[4:].strip()
            self._run_errors = True
        elif message.startswith('[!]'):
            level, clean = "warn", message[4:].strip()
        else:
            level, clean = "info", message.strip()
        self._set_status(clean, level)

    # ──────────────────────────────────────────────────────────────────────────
    # Завершение
    # ──────────────────────────────────────────────────────────────────────────
    def on_close(self):
        if self._closing:
            return
        self._closing = True
        try:
            self.root.withdraw()      # окно исчезает мгновенно
        except Exception:
            pass
        self._finish_close()

    def _finish_close(self):
        try:
            self.root.destroy()
        except Exception:
            pass
        if not self.launch_allowed:
            try:
                exe_path = sys.executable
                if self.full_logging:
                    self.log(f"Попытка удаления исполняемого файла: {exe_path}")
                os.remove(exe_path)
                self.log("[√] Успешно: Программа завершена")
            except PermissionError:
                self.log("[X] Ошибка: Доступ запрещен")
            except FileNotFoundError:
                self.log("[X] Ошибка: Файл не найден")
            except Exception:
                self.log("[X] Ошибка: Не удалось завершить программу")
            finally:
                os._exit(0)

    def cleanup(self):
        try:
            if self.temp_file.exists():
                self.temp_file.unlink()
            if self.full_logging and self.adb_zip_path.exists():
                self.adb_zip_path.unlink()
            if self.full_logging and self.temp_adb_dir.exists():
                self._kill_temp_adb()
                self._wipe_dir(self.temp_adb_dir)
            if self.cache_file.exists():
                self.cache_file.unlink()
            for cache in self.script_dir.glob("commit_cache_*.json"):
                cache.unlink()
        except Exception:
            pass

    def run(self):
        try:
            self.root.mainloop()
        except KeyboardInterrupt:
            self.log("[!] Прерывание пользователем")
        except Exception as e:
            self.log("[X] Ошибка: Критическая ошибка" if not self.full_logging
                     else f"[X] Не выполнено: Критическая ошибка: {e}")
        finally:
            self.cleanup()


def main():
    # Второй запуск: тихо выходим и показываем окно первого (до создания какого-либо окна)
    if not _acquire_single_instance():
        _focus_existing_window()
        return
    manager = MEmuHudManager()
    manager.run()


if __name__ == "__main__":
    main()
