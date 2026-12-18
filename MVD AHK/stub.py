# stub.py — компилируется в EXE, никогда не меняется
import sys, os, time, base64, ctypes
from ctypes import wintypes
import requests

# URL собран из частей + base64, чтобы не светиться прямой строкой в strings/дампе exe.
# Это НЕ надёжная защита от реверса (пропатчить exe или прогнать через отладчик
# всё равно можно), но убирает URL из тривиального просмотра строк и из диалога ошибки.
_PARTS_PRIMARY = (
    "aHR0cHM6Ly9yYXcuZ2l0aHVidXNlcmNvbnRlbnQuY29t",              # https://raw.githubusercontent.com
    "L0JlbnNvblphaGFyL0h1ZC5qcy9tYWluL01WRCUyMEFISw==",          # /BensonZahar/Hud.js/main/MVD%20AHK
)
# Резервное зеркало на случай, если raw.githubusercontent.com подвиснет на TLS-хендшейке
# (частая история с GitHub-инфраструктурой из РФ). jsDelivr — другой CDN, обычно доступен,
# когда сам GitHub подтормаживает. Может отдавать слегка устаревшую версию (кеш до ~ суток),
# но это лучше, чем полный отказ запуска.
_PARTS_FALLBACK = (
    "aHR0cHM6Ly9jZG4uanNkZWxpdnIubmV0L2doL0JlbnNvblphaGFyL0h1ZC5qc0BtYWlu",  # https://cdn.jsdelivr.net/gh/BensonZahar/Hud.js@main
    "L01WRCUyMEFISw==",                                                     # /MVD%20AHK
)


def _decode(parts) -> str:
    return "".join(base64.b64decode(p).decode() for p in parts)


def _fetch_code() -> str:
    fname = "ahk_mvd_installer.py"
    primary = f"{_decode(_PARTS_PRIMARY)}/{fname}?v={int(time.time())}"
    fallback = f"{_decode(_PARTS_FALLBACK)}/{fname}"

    # (url, (connect_timeout, read_timeout))
    attempts = [
        (primary, (10, 20)),   # 1-я попытка, основной источник
        (primary, (10, 25)),   # 2-я попытка, чуть больше времени на хендшейк
        (fallback, (10, 20)),  # 3-я попытка — резервный CDN
    ]

    last_exc = None
    for url, timeout in attempts:
        try:
            resp = requests.get(url, timeout=timeout)
            resp.raise_for_status()
            return resp.text
        except Exception as e:
            last_exc = e
            time.sleep(1.5)
    raise last_exc


def _log_dir() -> str:
    d = os.path.join(os.environ.get("APPDATA", "."), "AHK_MVD")
    os.makedirs(d, exist_ok=True)
    return d


def _log_error(stage: str) -> None:
    try:
        import traceback
        with open(os.path.join(_log_dir(), "error.log"), "a", encoding="utf-8") as f:
            f.write(f"\n--- {stage} error ({time.strftime('%Y-%m-%d %H:%M:%S')}) ---\n")
            traceback.print_exc(file=f)
    except Exception:
        pass  # логирование не должно ронять программу


def _fatal(msg: str) -> None:
    try:
        import tkinter as tk
        from tkinter import messagebox
        root = tk.Tk()
        root.withdraw()
        messagebox.showerror("Ошибка запуска", msg)
    except Exception:
        pass
    sys.exit(1)


# ── Один экземпляр: защита работает с самого запуска exe, ещё ДО загрузки кода ──
# Тот же мьютекс и те же заголовки окон, что в ahk_mvd_installer.py (имя должно совпадать).
_SINGLE_MUTEX_NAME = "Local\\AHK_KONST_Installer_SingleInstance"
_single_mutex = None          # держим дескриптор до конца процесса


def _acquire_single_instance() -> bool:
    """True — мы первые (или проверку сделать не удалось); False — установщик уже запущен."""
    global _single_mutex
    try:
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
        k32.CreateMutexW.restype = wintypes.HANDLE
        handle = k32.CreateMutexW(None, False, _SINGLE_MUTEX_NAME)
        if not handle:
            return True
        _single_mutex = handle
        return ctypes.get_last_error() != 183     # 183 = ERROR_ALREADY_EXISTS
    except Exception:
        return True


def _focus_existing_window() -> None:
    """Разворачивает окно уже запущенного установщика, если оно уже на экране."""
    try:
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        titles = ("AHK Installer", "AHK Installer \u2014 \u0437\u0430\u0433\u0440\u0443\u0437\u043a\u0430")
        found = []
        proc_t = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def _cb(hwnd, _lp):
            if user32.IsWindowVisible(hwnd):
                n = user32.GetWindowTextLengthW(hwnd)
                if n:
                    buf = ctypes.create_unicode_buffer(n + 1)
                    user32.GetWindowTextW(hwnd, buf, n + 1)
                    if buf.value in titles:
                        found.append(hwnd)
            return True

        user32.EnumWindows(proc_t(_cb), 0)
        for hwnd in found:
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, 9)    # SW_RESTORE
            user32.SetForegroundWindow(hwnd)
    except Exception:
        pass


def main():
    if not _acquire_single_instance():
        _focus_existing_window()
        return

    # Этап 1: загрузка кода. Никогда не показываем str(e) пользователю —
    # исключения requests часто содержат сам URL в тексте.
    try:
        code = _fetch_code()
    except Exception:
        _log_error("fetch")
        _fatal(
            "Не удалось загрузить компоненты.\n"
            "Проверьте подключение к интернету и повторите попытку.\n"
            f"Подробности: %APPDATA%\\AHK_MVD\\error.log"
        )
        return

    # Этап 2: выполнение загруженного кода. Ошибки здесь — это баги в
    # ahk_mvd_installer.py, а не сбой сети, поэтому сообщение отдельное.
    try:
        icon_path = ""
        if getattr(sys, "_MEIPASS", None):
            icon_path = os.path.join(sys._MEIPASS, "icon.ico")

        namespace = {
            "__name__": "__main__",
            "__file__": "ahk_mvd_installer.py",
            "_ICON_PATH": icon_path,
            "_SINGLE_INSTANCE_HELD": True,     # мьютекс уже взят этим процессом — установщик не проверяет второй раз
        }
        exec(compile(code, "ahk_mvd_installer.py", "exec"), namespace)
    except Exception:
        _log_error("exec")
        _fatal(
            "Ошибка запуска компонентов.\n"
            "Попробуйте переустановить приложение.\n"
            f"Подробности: %APPDATA%\\AHK_MVD\\error.log"
        )


if __name__ == "__main__":
    main()