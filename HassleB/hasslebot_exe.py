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


def _side_logo_pil():
    """Золотая «H» из AHK-установщика (вшита в код) как PIL-картинка, либо None."""
    try:
        import base64, io
        from PIL import Image
        return Image.open(io.BytesIO(base64.b64decode(_SIDE_LOGO_B64))).convert("RGBA")
    except Exception:
        return None


class MEmuHudManager:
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
        self.nox_active_devices = []
        self.nox_target = "1"
        self.device_param = []
        self.storage_path = ""
        self.adb_path = ""
        self.full_logging = False
        self.debug_allowed = False
        self.launch_allowed = False
        self.bot_token = os.getenv("BOT_TOKEN", "8512909288:AAEoTnIgdkvmrZ6DIVEgVFnG97tOzQQK3KU")
        self.chat_id = os.getenv("CHAT_ID", "1046461621")
        self.telegram_message_id = None
        self.waiting_message_id = None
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

        W, H = 1000, 620
        self.SIDE_W = 232
        self.root = ctk.CTk()
        self.root.title("HassleBot")
        self.root.resizable(False, False)
        self.root.configure(fg_color=self.C["border"])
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

        ensure_assets()
        self._init_fonts()
        self._chrome_borderless()
        self._build_shell(W, H)
        self._show_loading()
        self.root.update()
        self._fix_taskbar()

        self.activate_launch_permission()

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
                token = self.get_local_account_token(self.selected_code_name, acc) or ""
                if not re.fullmatch(self.TOKEN_RE, token):
                    self.log(f"[!] {f}: нет токена для аккаунта #{acc} — пропуск")
                    continue
                plan.append((f, acc))
            if not plan:
                self.log("[X] Нечего вставлять: ни для одной папки нет запомненного номера с токеном")
                return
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

    def get_local_account_token(self, user, account_number):
        cfg = self.get_local_user_config(user)
        tokens = cfg.get("BOT_TOKENS", {})
        return tokens.get(str(account_number))

    def add_local_account(self, user, account_number, token, note=""):
        if not user:
            return False
        users = self.local_accounts.setdefault("users", {})
        user_cfg = users.setdefault(user, {})
        tokens = user_cfg.setdefault("BOT_TOKENS", {})
        notes = user_cfg.setdefault("NOTES", {})
        acc = str(account_number).strip()
        token = token.strip()
        tokens[acc] = token
        if note:
            notes[acc] = note
        else:
            notes.pop(acc, None)
        self.save_local_accounts()
        self._update_local_account_count(user)
        return True

    def delete_local_account(self, user, account_number):
        cfg = self.get_local_user_config(user)
        if not cfg:
            return False
        acc = str(account_number)
        tokens = cfg.get("BOT_TOKENS", {})
        notes = cfg.get("NOTES", {})
        if acc in tokens:
            del tokens[acc]
        if acc in notes:
            del notes[acc]
        self.save_local_accounts()
        self._update_local_account_count(user)
        return True

    def _update_local_account_count(self, user):
        cfg = self.get_local_user_config(user)
        tokens = cfg.get("BOT_TOKENS", {})
        nums = [int(k) for k in tokens.keys() if str(k).isdigit()]
        if nums:
            self.user_token_counts[user] = max(nums)
        elif tokens:
            self.user_token_counts[user] = len(tokens)

    def get_local_account_numbers(self, user):
        """Отсортированный список номеров аккаунтов, для которых сохранён токен."""
        tokens = self.get_local_user_config(user).get("BOT_TOKENS", {})
        return sorted((str(k) for k in tokens if str(k).isdigit()), key=int)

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

    TOKEN_RE = r"(?:\d{8,10}:[A-Za-z0-9_-]{30,70}|vk1\.a\.[A-Za-z0-9_-]{50,300}(?:@\d{1,12})?)"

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
        if e.widget is self.root and self._minimized:
            self._minimized = False
            self.root.after(20, self._restore_borderless)

    def _restore_borderless(self):
        try:
            self.root.overrideredirect(True)
            self._fix_taskbar()
        except Exception:
            pass

    def _fix_taskbar(self):
        # Без рамки окно пропадает с панели задач — возвращаем; заодно скругление на Windows 11
        if platform.system() != "Windows":
            return
        try:
            import ctypes
            hwnd = ctypes.windll.user32.GetParent(self.root.winfo_id())
            style = ctypes.windll.user32.GetWindowLongW(hwnd, -20)
            style = (style & ~0x00000080) | 0x00040000
            ctypes.windll.user32.SetWindowLongW(hwnd, -20, style)
            try:
                pref = ctypes.c_int(2)
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 33, ctypes.byref(pref), ctypes.sizeof(pref))
            except Exception:
                pass
            self.root.withdraw()
            self.root.after(20, self.root.deiconify)
        except Exception:
            pass

    def _minimize(self):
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
            target.geometry(f"+{e.x_root - self._dx}+{e.y_root - self._dy}")
        widget.bind("<ButtonPress-1>", _start, add="+")
        widget.bind("<B1-Motion>", _move, add="+")

    # ── Картинки ───────────────────────────────────────────────────────────────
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
            return None

    # ── Каркас окна ────────────────────────────────────────────────────────────
    def _build_shell(self, W, H):
        C = self.C
        self.window = ctk.CTkFrame(self.root, fg_color=C["bg"], corner_radius=0)
        self.window.pack(fill="both", expand=True, padx=1, pady=1)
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
        if self._logo_img is not None:
            ctk.CTkLabel(head, text="", image=self._logo_img).pack(anchor="w")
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
        if hero_img is not None:
            self._hero_ctk = ctk.CTkImage(light_image=hero_img, dark_image=hero_img, size=(hw, hh))
            self.hero = ctk.CTkLabel(self.main, text="", image=self._hero_ctk, fg_color=C["bg"],
                                     width=hw, height=hh)
        else:
            self.hero = ctk.CTkLabel(self.main, text="УСТАНОВКА КОДА", font=self.F("condb", 34),
                                     text_color=C["text"], fg_color=C["bg"], anchor="w", height=hh)
        self.hero.grid(row=0, column=0, sticky="ew")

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

        # Всплывающие уведомления — поверх контента, справа снизу
        self._notif_strip = ctk.CTkFrame(self.main, fg_color="transparent", width=380, height=1)
        self._notif_strip.place(relx=1.0, rely=1.0, x=-20, y=-100, anchor="se")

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
                parts.append(f"УСТРОЙСТВО: {self.conn_var.get()}")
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
    def _dialog(self, title, w, h, sub=None):
        C = self.C
        dlg = ctk.CTkToplevel(self.root)
        dlg.withdraw()
        dlg.title(title or "HassleBot")
        dlg.resizable(False, False)
        dlg.configure(fg_color=C["border2"])
        try:
            dlg.overrideredirect(True)
        except Exception:
            pass
        dlg.transient(self.root)
        self.root.update_idletasks()
        rx = self.root.winfo_rootx() + (self.root.winfo_width() - w) // 2
        ry = self.root.winfo_rooty() + (self.root.winfo_height() - h) // 2
        dlg.geometry(f"{w}x{h}+{max(rx, 0)}+{max(ry, 0)}")

        body = ctk.CTkFrame(dlg, fg_color=C["bg"], corner_radius=0)
        body.pack(fill="both", expand=True, padx=1, pady=1)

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
        self._bind_drag(hdr, dlg)
        self._bind_drag(tl, dlg)

        dlg.deiconify()
        dlg.lift()
        try:
            dlg.wait_visibility()
            dlg.grab_set()
            dlg.focus_force()
        except Exception:
            pass
        return dlg, body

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
        dialog, body = self._dialog("Пароли входа", 640, 640, sub=f"игрок: {user}")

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
        dialog, body = self._dialog("Локальные токены", 640, 590, sub=f"игрок: {user}")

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
            if ":" in token:
                return token.split(":")[0] + ":***"
            return "***"

        def refresh():
            for w in list_frame.winfo_children():
                w.destroy()
            cfg = self.get_local_user_config(user)
            tokens = cfg.get("BOT_TOKENS", {})
            notes = cfg.get("NOTES", {})
            if not tokens:
                ctk.CTkLabel(
                    list_frame, text="ЛОКАЛЬНЫЕ ТОКЕНЫ ЕЩЁ НЕ ДОБАВЛЕНЫ",
                    font=self.F("cond", 14), text_color=C["muted"],
                ).pack(pady=18)
                return
            for acc in sorted(tokens.keys(), key=lambda x: int(x) if str(x).isdigit() else x):
                token = tokens.get(acc, "")
                note = notes.get(acc, "")
                row = ctk.CTkFrame(list_frame, fg_color=C["card2"], corner_radius=8,
                                   border_width=1, border_color=C["border"])
                row.pack(fill="x", pady=3, padx=2)
                row.grid_columnconfigure(1, weight=1)
                ctk.CTkLabel(
                    row, text=f"#{acc}", font=self.F("condb", 16),
                    text_color=C["accent2"], width=46,
                ).grid(row=0, column=0, padx=(10, 6), pady=8)
                txt = mask_token(token)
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
                    command=lambda a=acc: (self.delete_local_account(user, a), refresh()),
                ).grid(row=0, column=2, padx=(6, 10), pady=8)

        form = ctk.CTkFrame(body, fg_color="transparent")
        form.pack(fill="x", padx=16, pady=(6, 14))
        form.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(form, text="№", font=self.F("cond", 13), text_color=C["muted"]).grid(
            row=0, column=0, padx=(0, 8), pady=4)
        acc_entry = self._entry(form, "Например: 9", height=34, width=90)
        acc_entry.grid(row=0, column=1, sticky="w", pady=4)
        token_entry = self._entry(form, "Токен бота от @BotFather", height=34)
        token_entry.grid(row=1, column=0, columnspan=3, sticky="ew", pady=4)
        note_entry = self._entry(form, "Комментарий, например @hb_z09_bot", height=34)
        note_entry.grid(row=2, column=0, columnspan=3, sticky="ew", pady=4)

        def add_account():
            acc = acc_entry.get().strip()
            token = token_entry.get().strip()
            note = note_entry.get().strip()
            if not re.match(r"^\d{1,3}$", acc):
                self._msgbox("error", "Ошибка", "Номер аккаунта должен быть числом, например 9")
                return
            if not re.match(r"^\d{8,10}:[A-Za-z0-9_-]{30,70}$", token):
                self._msgbox(
                    "error", "Ошибка",
                    "Токен бота похож на неверный.\n\nПример формата:\n1234567890:AAE..."
                )
                return
            self.add_local_account(user, acc, token, note)
            acc_entry.delete(0, "end")
            token_entry.delete(0, "end")
            note_entry.delete(0, "end")
            refresh()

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
        btns.grid(row=3, column=0, columnspan=3, sticky="ew", pady=(8, 0))
        btns.grid_columnconfigure(0, weight=1)
        btns.grid_columnconfigure(1, weight=1)
        self._btn_ghost(btns, "ИМПОРТ ИЗ БУФЕРА", import_clipboard, height=44).grid(
            row=0, column=0, sticky="ew", padx=(0, 6))
        self._btn_primary(btns, "ДОБАВИТЬ ТОКЕН", add_account, height=41, size=15).grid(
            row=0, column=1, sticky="ew", padx=(6, 0))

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

    def _update_nox_selector(self):
        if not hasattr(self, 'nox_sect'):
            return
        C = self.C

        for w in self.nox_sect.winfo_children():
            w.destroy()

        if self.conn_var.get() == "NOX" and len(self.nox_active_devices) >= 2:
            self.nox_sect.grid(row=1, column=0, columnspan=2, pady=(6, 6), sticky="ew")
            self._card_title(self.nox_sect, "NOX — ВЫБОР ЭКЗЕМПЛЯРА")

            if not hasattr(self, 'nox_target_var') or self.nox_target_var is None:
                self.nox_target_var = ctk.StringVar(value="Оба сразу")

            labels = [d["label"] for d in self.nox_active_devices] + ["Оба сразу"]

            def _on_nox_target(val):
                idx_map = {d["label"]: d for d in self.nox_active_devices}
                if val in idx_map:
                    self.device_param = idx_map[val]["param"]
                    self.log(f"[√] NOX цель: {val}")
                else:
                    self.device_param = self.nox_active_devices[0]["param"]
                    self.log("[√] NOX цель: оба экземпляра")

            self._field_label(self.nox_sect, "ЦЕЛЬ", row=1)
            self._combo(self.nox_sect, labels, self.nox_target_var, row=2,
                        command=_on_nox_target, pad_bottom=6)

            ports_text = "   ".join(
                f"{d['label']}: порт {d['port']}" for d in self.nox_active_devices
            )
            ctk.CTkLabel(
                self.nox_sect, text=ports_text,
                font=self.F("mono", 10), text_color=C["muted"],
                anchor="w",
            ).grid(row=3, column=0, padx=16, pady=(0, 14), sticky="w")

            _on_nox_target(self.nox_target_var.get())
        else:
            self.nox_sect.grid_remove()
            self.nox_target_var = None

    def detect_app_folders(self, *args):
        # Всё блокирующее (ADB + select_connection) — в фоновый поток.
        # GUI обновляем только через root.after, чтобы не было гонки с потоком установки.
        def _run():
            if self.select_connection():
                self.root.after(0, self._update_nox_selector)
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
                    self._update_nox_selector()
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

    # ──────────────────────────────────────────────────────────────────────────
    # Telegram
    # ──────────────────────────────────────────────────────────────────────────
    def send_telegram_message(self, stage="launch", message_id=None, verdict=None):
        current_time = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        device_name = platform.node()
        hwid_str = self.hwid or "UNKNOWN"
        if stage == "launch":
            message_text = (
                f"[{current_time}] Запрос на запуск HASSLE BOT by konst "
                f"с устройства {device_name} (HWID: {hwid_str}) 🎮🔧"
            )
            buttons = [
                {"text": "Разрешить ✅", "callback_data": "allow_launch"},
                {"text": "Запретить 🚫", "callback_data": "deny_launch"},
            ]
        elif stage == "unknown_hwid":
            message_text = (
                f"[{current_time}] ⚠️ НЕИЗВЕСТНЫЙ HWID!\n"
                f"Устройство: {device_name}\n"
                f"HWID: {hwid_str}\n"
                f"Этот HWID отсутствует в keys.json. Добавьте его для выдачи доступа."
            )
            buttons = []
        elif stage == "debug_choice":
            message_text = (
                f"[{current_time}] Выберите режим отладки для HASSLE BOT "
                f"с устройства {device_name} (IP: {device_ip}) 🎮🔧"
            )
            buttons = [
                {"text": "С отладкой 🛠️", "callback_data": "with_debug"},
                {"text": "Без отладки 🚫", "callback_data": "without_debug"},
            ]
        elif stage == "final":
            message_text = (
                f"[{current_time}] HASSLE BOT запущен {verdict} "
                f"с устройства {device_name} (HWID: {hwid_str}) 🎮🔧"
            )
            buttons = []
        url = f"https://api.telegram.org/bot{self.bot_token}/" + (
            "editMessageText" if message_id else "sendMessage"
        )
        payload = {"chat_id": self.chat_id, "text": message_text}
        if message_id:
            payload["message_id"] = message_id
        if buttons:
            payload["reply_markup"] = {"inline_keyboard": [buttons]}
        try:
            response = requests.post(url, json=payload, timeout=10)
            response.raise_for_status()
            new_message_id = (
                response.json().get("result", {}).get("message_id") or message_id
            )
            self.log("[√] Сообщение отправлено/обновлено в Telegram")
            self.telegram_message_id = new_message_id
            return new_message_id
        except Exception:
            self.log("[X] Ошибка: Не удалось отправить сообщение в Telegram")
            return None

    def send_code_choice_message(self, message_id):
        if not self.code_files:
            self.log("[X] Ошибка: Конфигурации не загружены")
            return None
        message_text = "Выберите пользователя для HASSLE BOT:"
        buttons = []
        for i, f in enumerate(self.code_files):
            user_name = f.get('user', f['name'].replace('.js', ''))
            buttons.append({"text": f"{i+1} - {user_name}", "callback_data": f"code_{i}"})
        keyboard = [buttons[i:i+3] for i in range(0, len(buttons), 3)]
        url = f"https://api.telegram.org/bot{self.bot_token}/editMessageText"
        payload = {
            "chat_id": self.chat_id,
            "message_id": message_id,
            "text": message_text,
            "reply_markup": {"inline_keyboard": keyboard},
        }
        try:
            response = requests.post(url, json=payload, timeout=10)
            response.raise_for_status()
            self.log("[√] Сообщение с выбором пользователя отправлено в Telegram")
            return message_id
        except Exception:
            self.log("[X] Ошибка: Не удалось отправить сообщение с выбором пользователя")
            return None

    def send_account_choice_message(self, message_id):
        message_text = (
            f"Выберите номер аккаунта для пользователя {self.selected_code_name}:\n"
            f"(каждый аккаунт = отдельный Telegram-бот)"
        )
        acc_nums = self.get_local_account_numbers(self.selected_code_name)
        buttons = [{"text": f"#{n}", "callback_data": f"account_{n}"} for n in acc_nums]
        keyboard = [buttons[i:i + 4] for i in range(0, len(buttons), 4)] or [[]]
        url = f"https://api.telegram.org/bot{self.bot_token}/editMessageText"
        payload = {
            "chat_id": self.chat_id,
            "message_id": message_id,
            "text": message_text,
            "reply_markup": {"inline_keyboard": keyboard},
        }
        try:
            response = requests.post(url, json=payload, timeout=10)
            response.raise_for_status()
            self.log("[√] Сообщение с выбором аккаунта отправлено в Telegram")
        except Exception:
            self.log("[X] Ошибка: Не удалось отправить сообщение с выбором аккаунта")

    def wait_for_account_choice(self):
        url = f"https://api.telegram.org/bot{self.bot_token}/getUpdates"
        timeout = 60
        start_time = time.time()
        last_offset = self._get_fresh_offset()
        while time.time() - start_time < timeout:
            try:
                params = {"offset": last_offset, "timeout": 5}
                response = requests.get(url, params=params, timeout=8)
                response.raise_for_status()
                updates = response.json().get("result", [])
                for update in updates:
                    last_offset = update.get("update_id", last_offset) + 1
                    callback_query = update.get("callback_query")
                    if not callback_query:
                        continue
                    if callback_query.get("message", {}).get("message_id") != self.telegram_message_id:
                        continue
                    callback_data = callback_query.get("data", "")
                    self.answer_callback_query(callback_query["id"])
                    if callback_data and callback_data.startswith("account_"):
                        acc_num = callback_data.split("_")[1]
                        self.selected_account_number = acc_num
                        if not self.full_logging:
                            self.root.after(0, lambda n=acc_num: self.update_waiting_message(
                                f"Аккаунт #{n} выбран. Ожидание выбора режима отладки..."))
                        else:
                            self.root.after(0, lambda n=acc_num: self.update_waiting_message(
                                f"Выбран аккаунт #{n}. Ожидание выбора режима отладки..."))
                        self.send_telegram_message(stage="debug_choice", message_id=self.telegram_message_id)
                        threading.Thread(target=self.wait_for_debug_choice, daemon=True).start()
                        return
            except Exception:
                self.root.after(0, lambda: self.log("[X] Ошибка: Не удалось получить ответ от Telegram"))
        self.root.after(0, lambda: self.update_waiting_message("Таймаут выбора аккаунта. Запрещено 🚫"))
        self.root.after(0, self.delete_telegram_message)
        self.root.after(2000, self.on_close)

    def delete_telegram_message(self):
        if self.telegram_message_id:
            url = f"https://api.telegram.org/bot{self.bot_token}/deleteMessage"
            payload = {"chat_id": self.chat_id, "message_id": self.telegram_message_id}
            try:
                response = requests.post(url, json=payload, timeout=10)
                response.raise_for_status()
                self.log("[√] Сообщение в Telegram удалено")
            except Exception:
                self.log("[X] Ошибка: Не удалось удалить сообщение в Telegram")
            self.telegram_message_id = None

    def update_waiting_message(self, text):
        self.root.after(0, lambda: self.log(text))

    def answer_callback_query(self, callback_query_id):
        try:
            url = f"https://api.telegram.org/bot{self.bot_token}/answerCallbackQuery"
            payload = {"callback_query_id": callback_query_id}
            response = requests.post(url, json=payload, timeout=10)
            response.raise_for_status()
            self.log("[√] Callback подтвержден")
        except Exception as e:
            self.log(f"[X] Ошибка подтверждения callback: {e}")

    def _get_fresh_offset(self):
        try:
            url = f"https://api.telegram.org/bot{self.bot_token}/getUpdates"
            r = requests.get(url, params={"offset": -1, "timeout": 0}, timeout=5)
            updates = r.json().get("result", [])
            if updates:
                return updates[-1]["update_id"] + 1
        except Exception:
            pass
        return 0

    def wait_for_telegram_response(self):
        url = f"https://api.telegram.org/bot{self.bot_token}/getUpdates"
        timeout = 30
        start_time = time.time()
        last_offset = self._get_fresh_offset()
        while time.time() - start_time < timeout:
            try:
                params = {"offset": last_offset, "timeout": 5}
                response = requests.get(url, params=params, timeout=8)
                response.raise_for_status()
                updates = response.json().get("result", [])
                for update in updates:
                    last_offset = update.get("update_id", last_offset) + 1
                    callback_query = update.get("callback_query")
                    if not callback_query:
                        continue
                    if callback_query.get("message", {}).get("message_id") != self.telegram_message_id:
                        continue
                    callback_data = callback_query.get("data")
                    self.answer_callback_query(callback_query["id"])
                    if callback_data == "allow_launch":
                        self.launch_allowed = True
                        self.root.after(0, lambda: self.update_waiting_message(
                            "Разрешение получено. Загрузка файлов кода..."))
                        if self.fetch_code_files():
                            self.root.after(0, lambda: self.send_code_choice_message(
                                self.telegram_message_id))
                            threading.Thread(target=self.wait_for_code_choice, daemon=True).start()
                        else:
                            self.root.after(0, lambda: self.update_waiting_message(
                                "Ошибка загрузки файлов. Запрещено 🚫"))
                            self.root.after(0, self.delete_telegram_message)
                            self.root.after(2000, self.on_close)
                        return
                    elif callback_data == "deny_launch":
                        self.root.after(0, lambda: self.update_waiting_message("Запрещено 🚫"))
                        self.root.after(0, self.delete_telegram_message)
                        self.root.after(2000, self.on_close)
                        return
            except Exception:
                pass
        self.root.after(0, lambda: self.update_waiting_message("Запрещено 🚫"))
        self.root.after(0, self.delete_telegram_message)
        self.root.after(2000, self.on_close)

    def wait_for_code_choice(self):
        url = f"https://api.telegram.org/bot{self.bot_token}/getUpdates"
        timeout = 60
        start_time = time.time()
        last_offset = self._get_fresh_offset()
        while time.time() - start_time < timeout:
            try:
                params = {"offset": last_offset, "timeout": 5}
                response = requests.get(url, params=params, timeout=8)
                response.raise_for_status()
                updates = response.json().get("result", [])
                for update in updates:
                    last_offset = update.get("update_id", last_offset) + 1
                    callback_query = update.get("callback_query")
                    if not callback_query:
                        continue
                    if callback_query.get("message", {}).get("message_id") != self.telegram_message_id:
                        continue
                    callback_data = callback_query.get("data", "")
                    self.answer_callback_query(callback_query["id"])
                    if callback_data.startswith("code_"):
                        try:
                            index = int(callback_data.split("_")[1])
                            if 0 <= index < len(self.code_files):
                                selected_file = self.code_files[index]
                                selected_user = selected_file.get(
                                    'user', selected_file['name'].replace('.js', ''))
                                self.selected_code_name = selected_user
                                self.selected_code_url = None
                                if self.full_logging:
                                    self.log(f"[DEBUG] Выбран индекс: {index}, пользователь: {selected_user}")
                                self.last_commit_info = self.fetch_last_commit("Load.js", "HassleB")
                                msg = f"Пользователь {selected_user} выбран. Ожидание выбора режима отладки..."
                                self.root.after(0, lambda m=msg: self.update_waiting_message(m))
                                self.send_telegram_message(stage="debug_choice", message_id=self.telegram_message_id)
                                threading.Thread(target=self.wait_for_debug_choice, daemon=True).start()
                                return
                            else:
                                self.log("[X] Ошибка: Неверный выбор пользователя")
                        except ValueError as e:
                            self.log(f"[X] Ошибка обработки выбора пользователя: {e}")
            except Exception:
                pass
        self.root.after(0, lambda: self.update_waiting_message(
            "Таймаут выбора пользователя. Запрещено 🚫"))
        self.root.after(0, self.delete_telegram_message)
        self.root.after(2000, self.on_close)

    def wait_for_debug_choice(self):
        url = f"https://api.telegram.org/bot{self.bot_token}/getUpdates"
        timeout = 30
        start_time = time.time()
        last_offset = self._get_fresh_offset()
        while time.time() - start_time < timeout:
            try:
                params = {"offset": last_offset, "timeout": 5}
                response = requests.get(url, params=params, timeout=8)
                response.raise_for_status()
                updates = response.json().get("result", [])
                for update in updates:
                    last_offset = update.get("update_id", last_offset) + 1
                    callback_query = update.get("callback_query")
                    if not callback_query:
                        continue
                    if callback_query.get("message", {}).get("message_id") != self.telegram_message_id:
                        continue
                    callback_data = callback_query.get("data", "")
                    self.answer_callback_query(callback_query["id"])
                    if callback_data == "with_debug":
                        self.full_logging = True
                        self.debug_allowed = True
                        self.root.after(0, lambda: self.update_waiting_message("Разрешено с отладкой 🛠️"))
                        self.root.after(0, lambda: self.log("Режим отладки включен"))
                        self.send_telegram_message(stage="final",
                                                   message_id=self.telegram_message_id,
                                                   verdict="с отладкой 🛠️")
                        self.root.after(2000, self.finalize_launch)
                        return
                    elif callback_data == "without_debug":
                        self.debug_allowed = False
                        self.root.after(0, lambda: self.update_waiting_message("Разрешено без отладки 🚫"))
                        self.root.after(0, lambda: self.log("Запуск без отладки"))
                        self.send_telegram_message(stage="final",
                                                   message_id=self.telegram_message_id,
                                                   verdict="без отладки 🚫")
                        self.root.after(2000, self.finalize_launch)
                        return
            except Exception:
                pass
        self.root.after(0, lambda: self.update_waiting_message("Запрещено 🚫"))
        self.root.after(0, self.delete_telegram_message)
        self.root.after(2000, self.on_close)

    def finalize_launch(self):
        if self.full_logging:
            self.load_commit_info = self.fetch_last_commit("Load.js", "HassleB")
            self.script_commit_info = self.fetch_last_commit("hasslebot_exe.py", "installerEXE")
        else:
            self.load_commit_info = ""
            self.script_commit_info = ""
        self.root.after(0, self.setup_gui)
        self.root.after(0, self.initialize_checks)

    def initialize_checks(self):
        memu_found = self.check_memu_installation()
        nox_found = self.check_nox_installation()
        if memu_found or nox_found:
            if not self.download_and_extract_adb():
                self._msgbox("error", "Ошибка", "ADB не готов. Перезапустите программу.")
                return
        else:
            if not self.download_and_extract_adb():
                self._msgbox("error", "Ошибка", "ADB не готов. Перезапустите программу.")
                return
        if not self.check_adb_exists():
            self._msgbox("error", "Ошибка", "ADB не найден. Перезапустите программу.")
            return
        try:
            subprocess.run(
                [str(self.local_adb), "start-server"],
                capture_output=True, timeout=10,
                creationflags=subprocess.CREATE_NO_WINDOW
                if platform.system() == "Windows" else 0,
            )
        except Exception:
            pass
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
            threading.Thread(
                target=lambda: self.send_telegram_message(stage="unknown_hwid"),
                daemon=True,
            ).start()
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
        DW, DH = 420, 268 + 48 * (acc_rows - 1)
        dialog, body = self._dialog(
            "Выбор аккаунта", DW, DH,
            sub=f"игрок: {self.selected_code_name or '—'} · {app_folder}"
        )

        ctk.CTkLabel(
            body, text="ВЫБЕРИТЕ НОМЕР АККАУНТА", font=self.F("cond", 14),
            text_color=C["subtext"],
        ).pack(pady=(20, 10))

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

        def on_start():
            chosen = acc_var.get()
            if not chosen:
                self.log("[X] Ошибка: Номер аккаунта не выбран")
                return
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
        dialog, body = self._dialog("Скачать .js файлы", 480, 560)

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
                dialog.after(0, lambda: status_lbl.configure(text=f"ОШИБКА: {e}"))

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

    def download_and_extract_adb(self):
        if (self.temp_adb_dir / "adb").exists():
            self.log("[√] Успешно: ADB готов" if not self.full_logging
                     else "[√] Выполнено: ADB готов")
            return True
        try:
            self.log("Загрузка ADB..." if not self.full_logging
                     else "Скачиваем adb.zip во временную папку...")
            response = requests.get(
                "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/installerEXE/adb.zip",
                timeout=30,
            )
            response.raise_for_status()
            with open(self.adb_zip_path, 'wb') as f:
                f.write(response.content)
            self.log("Распаковка ADB..." if not self.full_logging
                     else "Распаковка adb.zip во временную папку...")
            with zipfile.ZipFile(self.adb_zip_path, 'r') as zip_ref:
                zip_ref.extractall(self.temp_adb_dir)
            if not (self.temp_adb_dir / "adb").exists():
                self.log("[X] Ошибка: Не удалось распаковать ADB")
                return False
            self.log("[√] Успешно: ADB готов" if not self.full_logging
                     else "[√] Выполнено: ADB готов")
            return True
        except Exception as e:
            self.log("[X] Ошибка: Не удалось загрузить ADB" if not self.full_logging
                     else f"[X] Не выполнено: Ошибка загрузки ADB: {e}")
            return False

    def check_adb_exists(self):
        if not self.local_adb.exists():
            self.log("[X] Ошибка: ADB не найден")
            return False
        return True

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

    def check_memu_device(self):
        self.log("Проверка подключения..." if not self.full_logging
                 else "Проверка подключения к MEmu...")
        memu_ports = ["21503", "21513", "21523"]
        for port in memu_ports:
            try:
                subprocess.run(
                    [self.adb_path, "connect", f"127.0.0.1:{port}"],
                    capture_output=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                result = subprocess.run(
                    [self.adb_path, "-s", f"127.0.0.1:{port}", "get-state"],
                    capture_output=True, text=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW if platform.system() == "Windows" else 0,
                )
                if result.returncode == 0:
                    self.device_param = ["-s", f"127.0.0.1:{port}"]
                    self.log("[√] Успешно: Подключено к эмулятору MEmu" if not self.full_logging
                             else "[√] Выполнено: Подключено к эмулятору MEmu")
                    return True
            except Exception:
                continue
        self.log("[X] Ошибка: Эмулятор MEmu не отвечает")
        return False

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
        self.device_param = self.nox_active_devices[0]["param"]
        self.log(f"[√] Подключено к NOX: найдено экземпляров — {len(found)}")
        return True

    def select_app_folder(self):
        return self.app_var.get()

    def _get_nox_targets(self):
        if (self.conn_var.get() == "NOX"
                and len(self.nox_active_devices) >= 2
                and hasattr(self, 'nox_target_var')
                and self.nox_target_var
                and self.nox_target_var.get() == "Оба сразу"):
            return self.nox_active_devices
        return None

    def _run_on_targets(self, func, app_folder):
        targets = self._get_nox_targets()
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
            acc_token = self.get_local_account_token(user_name, acc_num) or ''
            if not re.fullmatch(self.TOKEN_RE, acc_token):
                acc_token = ''
            if acc_token:
                self.log(f"[√] Токен аккаунта #{acc_num} взят из локального хранилища")
            else:
                self.log(f"[!] Локальный токен для аккаунта #{acc_num} не найден — добавьте его в «Токены аккаунтов»")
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
    # Уведомления (toast)
    # ──────────────────────────────────────────────────────────────────────────
    def log(self, message):
        """Потокобезопасный лог: вывод в консоль сразу, GUI — только через main-thread."""
        print(f"{datetime.now().strftime('%H:%M:%S')}: {message}")
        if not hasattr(self, '_notif_strip'):
            return
        # Никогда не трогаем tkinter-виджеты напрямую из фонового потока —
        # только через root.after(), иначе рушится весь widget-tree.
        self.root.after(0, lambda msg=message: self._log_gui(msg))

    def _log_gui(self, message):
        # Исполняется только на главном потоке (через root.after)
        try:
            if not self._notif_strip.winfo_exists():
                return
        except Exception:
            return

        C = self.C
        if message.startswith('[√]'):
            bar, level, clean = C["green"], "ok", message[4:].strip()
        elif message.startswith('[X]'):
            bar, level, clean = C["red"], "err", message[4:].strip()
            self._run_errors = True
        elif message.startswith('[!]'):
            bar, level, clean = C["accent"], "warn", message[4:].strip()
        else:
            bar, level, clean = C["muted"], "info", message.strip()

        # Статус в нижней панели (как строка состояния в лаунчере)
        self._set_status(clean, level)

        # Не больше 4 уведомлений одновременно
        try:
            kids = self._notif_strip.winfo_children()
            while len(kids) >= 4:
                kids[0].destroy()
                kids = self._notif_strip.winfo_children()
        except Exception:
            pass

        shown = clean if len(clean) <= 54 else clean[:53] + "…"
        card = ctk.CTkFrame(
            self._notif_strip, fg_color=C["card2"], corner_radius=8,
            border_width=1, border_color=C["border2"], height=34,
        )
        card.pack(fill="x", pady=(0, 4))
        card.pack_propagate(False)

        ctk.CTkFrame(card, width=3, corner_radius=2, fg_color=bar).pack(
            side="left", fill="y", padx=(7, 0), pady=7)
        ctk.CTkLabel(
            card, text=datetime.now().strftime('%H:%M:%S'),
            font=self.F("mono", 9), text_color=C["muted"], width=54, anchor="w",
        ).pack(side="left", padx=(8, 0))
        ctk.CTkLabel(
            card, text=shown, font=self.F("body", 10),
            text_color=C["text"] if level != "info" else C["subtext"], anchor="w",
        ).pack(side="left", fill="x", expand=True, padx=(4, 10))

        try:
            self._notif_strip.lift()
        except Exception:
            pass

        def _dismiss():
            try:
                if card.winfo_exists():
                    card.destroy()
            except Exception:
                pass
        self.root.after(3500, _dismiss)

    # ──────────────────────────────────────────────────────────────────────────
    # Завершение
    # ──────────────────────────────────────────────────────────────────────────
    def on_close(self):
        self.delete_telegram_message()
        self.root.destroy()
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
                shutil.rmtree(self.temp_adb_dir)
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
    manager = MEmuHudManager()
    manager.run()


if __name__ == "__main__":
    main()
