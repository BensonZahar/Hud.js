import os, re, random, string, threading, tempfile, requests, json
import sys, base64, hashlib, time, io, winreg
import subprocess, zipfile, shutil
from pathlib import Path
import webview
from PIL import Image

# Счётчик скачанных байт для скорости/времени в полоске установки (как в лаунчере)
_NET_BYTES = [0]
_PAUSE = [False]   # пауза установки (кнопка в окне, как в лаунчере): ждём на ближайшей границе этапа/файла
_orig_requests_get = requests.get
def _counting_get(*args, **kwargs):
    r = _orig_requests_get(*args, **kwargs)
    try:
        _NET_BYTES[0] += len(r.content)
    except Exception:
        pass
    return r
requests.get = _counting_get

# ═══════════════════════════════════════════════════════════════════════
# ⚠️ ЧТО ЭТО ЗА ПРОГРАММА
# ═══════════════════════════════════════════════════════════════════════
# Это установщик AHK MVD — ПОМОЩНИКА ДЛЯ ТЕСТИРОВАНИЯ МВД И ФУНКЦИЙ
# ДЛЯ РАЗРАБОТЧИКОВ ИГРЫ. Версия: beta 0.1.
#
# Это НЕ обычная пользовательская программа/мод для рядовых игроков.
# Установщик ставит кастомные интерфейсы и хуки (mvdF.js и связанные
# файлы), которые готовятся для тестирования интерфейса МВД (полиции)
# и функций для разработчиков игры.
#
# Доступ ограничен: установщик проверяет HWID по списку авторизованных
# ключей (см. is_authorized/ACCESS_URL → AHK konst/Dostup/Dostup.txt — единый список: ник + AHK + HWID) —
# без HWID в этом списке программа не пустит дальше. Если вы обычный игрок и не участвуете
# в тестировании — вам этот установщик не нужен, ключа у вас всё равно
# не будет.
#
# Этот код есть только у разработчиков и никакого преимущества
# не даёт: он доступен, работает и используется исключительно
# на закрытых тестовых серверах — на обычных (боевых) серверах
# игры этот функционал недоступен и никак не влияет на игровой
# процесс других игроков. Это beta-версия (0.1) — возможны баги
# и незавершённые функции.
# ═══════════════════════════════════════════════════════════════════════

# ═══════════════════════════════════════════════════════
#  НАСТРОЙКИ
# ═══════════════════════════════════════════════════════
GITHUB_RAW    = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/MVD%20AHK"
# Оригинальные CSS игры (актуальный дизайн диалогов: dialog-surface / main-button) — на них построены окна «Бинды» и «Авто-снаряжение» в index.html:
#   Window.css (dialog, window-table), DialogTitle.css (dialog-surface, dialog-title), Button.css (widget-wrapper),
#   Button2.css (main-button — кнопки диалога), ScrollableContainer.css, Modal.css
GAME_UI_RAW   = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/AHK%20konst/%D0%A3%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D1%89%D0%B8%D0%BA"
GAME_UI_FILES = ("Modal.css", "Window.css", "DialogTitle.css", "Button.css", "Button2.css", "ScrollableContainer.css")
# Узор диалога (url(./...) в DialogTitle.css) и шрифты игры (@font-face в index.html). Необязательные: без них — без узора и с системным шрифтом.
GAME_UI_ASSETS = ("dialog-pattern.png", "HassleOpenSans-SemiBold.ttf", "HassleOpenSans_Condensed-BoldItalic.ttf")
# Единый список доступа лежит на GitHub: AHK konst/Dostup/Dostup.txt (строка «Ник : где : HWID» — формат в шапке файла).
# Его же читают сами AHK в игре (по нику), поэтому отдельного hwid.json больше нет.
ACCESS_URL    = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/AHK%20konst/Dostup/Dostup.txt"
HWID_URL      = ACCESS_URL          # прежнее имя — на случай внешних ссылок
AHK_URL       = f"{GITHUB_RAW}/LoadAhk.js"

FSB_RAW       = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/FSB%20AHK"
FSB_AHK_URL   = f"{FSB_RAW}/LoadFsb.js"

# ── Кастом-интерфейсы МВД (остаются в MVD AHK) ──
MVD_INTLOAD_URL   = f"{GITHUB_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B/IntLoad.js"
MVD_CUSTOM_UI_URL = f"{GITHUB_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B"
MVD_LOADERS_URL   = f"{MVD_CUSTOM_UI_URL}/%D0%97%D0%B0%D0%B3%D1%80%D1%83%D0%B7%D1%87%D0%B8%D0%BA%D0%B8"

# ── Кастом-интерфейсы ФСБ (теперь в FSB AHK) ──
FSB_INTLOAD_URL   = f"{FSB_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B/IntLoad.js"
FSB_CUSTOM_UI_URL = f"{FSB_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B"
FSB_LOADERS_URL   = f"{FSB_CUSTOM_UI_URL}/%D0%97%D0%B0%D0%B3%D1%80%D1%83%D0%B7%D1%87%D0%B8%D0%BA%D0%B8"

# ── Кастом-интерфейсы ФСИН (в FSIN AHK) ──
FSIN_RAW          = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/FSIN%20AHK"
FSIN_AHK_URL      = f"{FSIN_RAW}/LoadFsin.js"
FSIN_INTLOAD_URL  = f"{FSIN_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B/IntLoad.js"
FSIN_CUSTOM_UI_URL= f"{FSIN_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B"
FSIN_LOADERS_URL  = f"{FSIN_CUSTOM_UI_URL}/%D0%97%D0%B0%D0%B3%D1%80%D1%83%D0%B7%D1%87%D0%B8%D0%BA%D0%B8"

# ── Правительство (в PRAVO AHK) ──
PRAVO_RAW          = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/PRAVO%20AHK"
PRAVO_AHK_URL      = f"{PRAVO_RAW}/LoadPravo.js"
PRAVO_INTLOAD_URL  = f"{PRAVO_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B/IntLoad.js"
PRAVO_CUSTOM_UI_URL= f"{PRAVO_RAW}/%D0%9A%D0%B0%D1%81%D1%82%D0%BE%D0%BC%20%D0%98%D0%BD%D1%82%D0%B5%D1%80%D1%84%D0%B5%D0%B9%D1%81%D1%8B"
PRAVO_LOADERS_URL  = f"{PRAVO_CUSTOM_UI_URL}/%D0%97%D0%B0%D0%B3%D1%80%D1%83%D0%B7%D1%87%D0%B8%D0%BA%D0%B8"

# ── АХК другое: Банда (в AHK konst/GANG AHK) — своих кастом-интерфейсов нет ──
GANG_RAW           = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/AHK%20konst/GANG%20AHK"
GANG_AHK_URL       = f"{GANG_RAW}/LoadGang.js"

RETRY_COUNT = 5
RETRY_DELAY = 4

USE_LOADERS   = True

# ═══════════════════════════════════════════════════════════════════════
# HASSLE / ТЕЛЕФОН
# ═══════════════════════════════════════════════════════════════════════

HASSLE_STORAGE = "/sdcard/Android/data"

HASSLE_ADB_DIR = Path(tempfile.gettempdir()) / "adb_ahk_temp"
HASSLE_ADB_EXE = HASSLE_ADB_DIR / "adb" / "adb.exe"

HASSLE_ADB_ZIP_URL = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/installerEXE/adb.zip"

# Если None — используется текущий AHK-лоадер (МВД/ФСБ/ФСИН).
# Раскомментируй ниже, если нужен именно код из HassleB/Load.js:
# HASSLE_LOADER_URL = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/HassleB/Load.js"
HASSLE_LOADER_URL = None

# Фоллбэк-имена переменных в Index.js (меняются при каждой сборке игры).
# Автодетект ищет по паттернам {Preloader: и {FirstPersonConfig:{open:
# Если паттерн не найден — используются значения ниже.
PC_DD_VAR_FALLBACK     = 'Dd'   # ПК      — словарь импортов (lazy-loaders), сборка 2026-10-04
PC_FD_VAR_FALLBACK     = 'Rd'   # ПК      — словарь конфигов (open/show/options), сборка 2026-10-04
# Буквы хелперов в Index.js (тоже меняются между сборками):
#   f = defineAsyncComponent (обёртка ленивого компонента), d = preload-хелпер (подгрузка css + import)
LOADER_F_FALLBACK      = 'f'
LOADER_D_FALLBACK      = 'd'
HASSLE_DD_VAR_FALLBACK = 'Dd'   # Телефон — словарь импортов (lazy-loaders)
HASSLE_FD_VAR_FALLBACK = 'Rd'   # Телефон — словарь конфигов (open/show/options)

HASSLE_CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# ═══════════════════════════════════════════════════════════════════════
# HASSLE 2 (ПК, Unreal Engine 5)
# ═══════════════════════════════════════════════════════════════════════
# Интерфейс HASSLE 2 лежит ВНУТРИ pak игры (pakchunk172-Windows.pak, mount point
# HassleOnline/Content/UserInterface/Main/), обычной папки uiresources там нет.
# Поэтому игровые файлы не трогаем: рядом кладём свой патч-pak (так же, как build.bat
# в HassleUI), а в нём:
#     index.html       — оригинальный index.html игры + тег <script ahk.js>
#     assets/ahk.js    — наш модуль (+ файлы кастом-интерфейсов)
# Пользователь указывает корень игры, например  D:\HASSLE GAMES\Hassle Online
HASSLE2_PAK_NAME     = "pakchunk998-Windows_P"   # 999 занят под HassleUI (модифицированный index.js)
HASSLE2_ORIG_PAK     = "pakchunk172-Windows.pak" # родной pak с интерфейсом (из него берём оригинальные index.html / index.js)
HASSLE2_MOD_PAK_UI   = "pakchunk999-Windows_P.pak"  # мод HassleUI (запасной источник index.js для букв Vue-хелперов)
HASSLE2_STUB         = "pakchunk172-Windows"     # от его .utoc берётся заголовок для пустого IoStore-контейнера
HASSLE2_CONTAINER_ID = b"HSLMOD98"               # ContainerId нашего пустого .utoc (у HassleUI — HSLMOD99)
HASSLE2_PAK_VERSION  = "V11"
HASSLE2_MOUNT        = "../../../HassleOnline/Content/UserInterface/Main/"
HASSLE2_MOUNT_REL    = "HassleOnline/Content/UserInterface/Main/"
# repak.exe ищется: настройка hassle2_repak -> рядом с установщиком / внутри exe -> AppData\AHK_KONST\tools -> скачивается отсюда
HASSLE2_REPAK_URLS   = [
    "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/installerEXE/repak.exe",
    "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/installerEXE/repak.zip",
]
# Запасной вариант, если не удалось достать index.html из pak (экспорт FModel, 2026-11-13)
# AHK.dll — один файл: прокси DirectSound со встроенным UE4SS и модом TestCar (репозиторий AHK-dll).
# В Hud.js он лежит как AHK.dll, а на диск ставится как dsound.dll — именно эту библиотеку грузит игра сама,
# поэтому version.dll не нужен. Нужен только для Банды (меню «Тест машина»).
HASSLE2_DLL_NAME  = "AHK.dll"            # имя в репозитории
HASSLE2_DLL_AS    = "dsound.dll"         # имя на диске в Binaries\\Win64
HASSLE2_DLL_MARK  = b"AHK-PROXY-v1"      # метка нашей сборки внутри файла
HASSLE2_DLL_URL   = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/AHK%20konst/GANG%20AHK/AHK.dll"
HASSLE2_DLL_DEPTS = ("gang",)

HASSLE2_INDEX_FALLBACK = r'''<!DOCTYPE html>
<html lang="">
  <head>
    <meta charset="utf-8">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, height=device-height, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <meta name="transparent" content="true">
    <title>Hassle interfaces</title>
    <script type="module" crossorigin src="./assets/index.js"></script>
    <link rel="stylesheet" href="./assets/index.css">
  </head>
  <body>
    <noscript>
      <strong>We're sorry but Hassle interfaces doesn't work properly without JavaScript enabled. Please enable it to continue.</strong>
    </noscript>
    <div id="app"></div>
    <!-- built files will be auto injected -->

    <!-- this new script is for vite -->
    
  </body>
</html>
'''

# ═══════════════════════════════════════════════════════════════════════
#  ahk.js — ОТДЕЛЬНЫЙ МОДУЛЬ (вместо вставки в конец Index.js)
# ═══════════════════════════════════════════════════════════════════════
# Установщик пишет assets/ahk.js и прописывает его <script type="module"> в
# uiresources/index.html (между маркерами HASSLE LOAD BOT). Index.js НЕ меняется.
# Внутренние переменные Index.js (Rt/$t/w/f, Oe/Ao/sr) в отдельном модуле недоступны,
# поэтому регистрация интерфейсов идёт через window.App, а нужные функции Vue
# ищутся в неймспейсе ./index.js по исходнику (не зависят от сборки игры).
AHK_MODULE_CORE = r'''// ═══════════════════════════════════════════════════════════════════════
// ahk.js — ОТДЕЛЬНЫЙ МОДУЛЬ (подключается в index.html после index.js)
// ═══════════════════════════════════════════════════════════════════════
// Раньше этот код вставлялся В КОНЕЦ index.js и пользовался его внутренними
// (минифицированными) переменными: Rt, $t, w, f (регистрация интерфейсов) и
// Oe, Ao, sr (хелперы Vue для патча Hud). В отдельном модуле их НЕТ — вот
// почему интерфейсы не открывались (ReferenceError глотался try/catch).
//
// Теперь всё берётся из публичных мест, имена которых не зависят от сборки:
//   • window.App.$.type.components  — это и есть Rt (локальные компоненты root)
//   • window.App.components         — это и есть $t (конфиги интерфейсов)
//   • import("./index.js")          — неймспейс; нужные Vue-функции ищутся по
//                                     исходнику (defineAsyncComponent, openBlock …)
//
// ВАЖНО: из index.js код AHK нужно УДАЛИТЬ (оставить оригинал), иначе всё
// выполнится дважды.
// ═══════════════════════════════════════════════════════════════════════

// ── 0. Вспомогательное ────────────────────────────────────────────────
const __ahkSleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function __ahkWaitFor(fn, timeoutMs, stepMs) {
    const t0 = Date.now();
    for (;;) {
        try { const v = fn(); if (v) return v; } catch (e) {}
        if (Date.now() - t0 > timeoutMs) return null;
        await __ahkSleep(stepMs || 50);
    }
}

// Vue-функции, найденные в неймспейсе index.js (заполняется асинхронно)
const __vue = {};
let __vueP = null;
const __RE_OPEN_BLOCK   = /^function\s*[\w$]*\s*\(\s*[\w$]+\s*=\s*(?:!1|false)\s*\)\s*\{\s*[\w$]+\.push\(\s*[\w$]+\s*=\s*[\w$]+\s*\?\s*null\s*:\s*\[\s*\]\s*\)\s*;?\s*\}$/;
const __RE_CREATE_BLOCK = /^function\s*[\w$]*\s*\(\s*([\w$]+)\s*,\s*([\w$]+)\s*,\s*([\w$]+)\s*,\s*([\w$]+)\s*,\s*([\w$]+)\s*\)\s*\{\s*return\s+[\w$]+\(\s*[\w$]+\(\s*\1\s*,\s*\2\s*,\s*\3\s*,\s*\4\s*,\s*\5\s*,\s*(?:!0|true)\s*\)\s*\)\s*;?\s*\}$/;
const __RE_COMMENT_VN   = /^function\s*[\w$]*\s*\(\s*[\w$]+\s*=\s*(?:""|'')\s*,\s*[\w$]+\s*=\s*(?:!1|false)\s*\)\s*\{\s*return\s+[\w$]+\s*\?\s*\(\s*[\w$]+\(\s*\)\s*,\s*[\w$]+\(/;

function __ahkVueHelpers() {
    if (__vueP) return __vueP;
    __vueP = import("./index.js").then(function (ns) {
        const list = [];
        Object.keys(ns).forEach(function (k) {
            try { if (typeof ns[k] === "function") list.push(ns[k]); } catch (e) {}
        });
        const src = function (fn) {
            try { return Function.prototype.toString.call(fn); } catch (e) { return ""; }
        };
        const find = function (test, maxLen) {
            for (let i = 0; i < list.length; i++) {
                const s = src(list[i]);
                if (s.length <= maxLen && test(s, list[i])) return list[i];
            }
            return null;
        };
        const found = {
            defineAsyncComponent: find(function (s) { return s.indexOf("AsyncComponentWrapper") !== -1; }, 8000),
            openBlock:            find(function (s) { return __RE_OPEN_BLOCK.test(s); }, 250),
            createBlock:          find(function (s) { return __RE_CREATE_BLOCK.test(s); }, 250),
            createCommentVNode:   find(function (s, fn) {
                if (!__RE_COMMENT_VN.test(s)) return false;
                try { const v = fn("", false); return !!v && typeof v.type === "symbol"; } catch (e) { return false; }
            }, 300)
        };
        Object.keys(found).forEach(function (k) { if (found[k]) __vue[k] = found[k]; });
        console.log("[AHK] Vue-хелперы из index.js:", Object.keys(__vue).join(", ") || "не найдены");
        return __vue;
    }).catch(function (e) {
        console.warn("[AHK] не удалось импортировать ./index.js:", e);
        return __vue;
    });
    return __vueP;
}

// ── 1. Регистрация кастомных интерфейсов (список сформирован установщиком) ──
// files — файлы интерфейса и его зависимости; .css подключаются <link> при первом открытии.
const __AHK_IFACES = [
%%IFACES%%
];
const __AHK_SIDE_EFFECTS = [
%%SIDE_EFFECTS%%
];

function __ahkCssOf(def) {
    return (def.files || []).filter(function (f) { return /\.css(\?|$)/i.test(f); });
}
function __ahkAddCss(file) {
    try {
        const href = new URL(file, import.meta.url).href;
        const links = document.getElementsByTagName("link");
        for (let i = 0; i < links.length; i++) if (links[i].href === href) return;
        const l = document.createElement("link");
        l.rel = "stylesheet";
        l.href = href;
        l.onerror = function () { console.warn("[AHK] css не загрузился:", href); };
        document.head.appendChild(l);
    } catch (e) { console.warn("[AHK] addCss:", file, e); }
}

// Все реестры, из которых Vue ищет компонент по имени (Rt и его копии)
function __ahkRegistries(root) {
    const regs = [];
    const push = function (r) { if (r && typeof r === "object" && regs.indexOf(r) === -1) regs.push(r); };
    push(root.type && root.type.components);                 // = Rt
    push(root.components);                                   // merged-копия (если есть)
    push(root.appContext && root.appContext.components);     // глобальные
    return regs;
}

// Запасной путь (если defineAsyncComponent не нашёлся): подгружаем модуль
// прямо перед openInterface(name).
function __ahkEnsure(def, root) {
    if (!def.__p) {
        __ahkCssOf(def).forEach(__ahkAddCss);
        def.__p = def.load().then(function (mod) {
            const comp = (mod && mod.default) || mod;
            __ahkRegistries(root).forEach(function (r) { r[def.name] = comp; });
            def.__ready = true;
        });
    }
    return def.__p;
}
function __ahkInstallOpenGuard(root) {
    const orig = window.openInterface;
    if (typeof orig !== "function" || orig.__ahkGuard) return;
    const byName = {};
    __AHK_IFACES.forEach(function (d) { byName[d.name] = d; });
    const guard = function (name) {
        const def = byName[name], args = arguments, self = this;
        if (!def || def.__ready) return orig.apply(self, args);
        return __ahkEnsure(def, root).then(
            function () { return orig.apply(self, args); },
            function (e) { console.error("[AHK] не загрузился интерфейс " + name + ":", e); }
        );
    };
    guard.__ahkGuard = true;
    window.openInterface = guard;
}

async function __ahkRegisterInterfaces() {
    const app = await __ahkWaitFor(function () {
        return window.App && window.App.$ && window.App.components ? window.App : null;
    }, 60000, 50);
    if (!app) { console.error("[AHK] window.App не появился — интерфейсы не зарегистрированы"); return; }
    const root = app.$;
    const H = await __ahkVueHelpers();
    const lazy = typeof H.defineAsyncComponent === "function";

    __AHK_IFACES.forEach(function (def) {
        try {
            if (lazy) {
                const comp = H.defineAsyncComponent(function () {
                    __ahkCssOf(def).forEach(__ahkAddCss);
                    return def.load();
                });
                __ahkRegistries(root).forEach(function (r) { r[def.name] = comp; });
            }
            // конфиг ($t): app.components — реактивная обёртка над $t
            if (!app.components[def.name]) {
                app.components[def.name] = { open: { status: false }, show: true, options: Object.assign({}, def.options) };
            }
        } catch (e) { console.error("[AHK] регистрация интерфейса " + def.name + ":", e); }
    });
    if (!lazy) {
        console.warn("[AHK] defineAsyncComponent не найден — режим «грузить перед открытием»");
        __ahkInstallOpenGuard(root);
    }
    console.log("[AHK] ✅ интерфейсы зарегистрированы:", __AHK_IFACES.map(function (d) { return d.name; }).join(", "));
}

// side-effect модули (например ZkmScreenNotification — вешает window.*)
__AHK_SIDE_EFFECTS.forEach(function (se) {
    try {
        __ahkCssOf(se).forEach(__ahkAddCss);
        se.load().catch(function (e) { console.error("[AHK] side-effect импорт:", e); });
    } catch (e) { console.error("[AHK] side-effect импорт:", e); }
});

// Запускаем регистрацию интерфейсов (ждёт window.App)
__ahkRegisterInterfaces().catch(function (e) { console.error("[AHK] регистрация интерфейсов:", e); });
'''

# Патч компонента Hud (VoiceChat и пр.). Включается только если в загрузчике (LoadAhk.js)
# найден старый блок «HASSLE HUD COMPONENT PATCH» — его установщик вырезает и заменяет этим.
AHK_MODULE_HUD = r'''// ── 2. Патч компонента Hud (раньше использовал Oe/Ao/sr из index.js) ────
// ВАЖНО: запускается синхронно при загрузке модуля, чтобы успеть до создания Hud.
__ahkVueHelpers();
(function __hasComponentPatch() {
    console.log("[HAS-COMP] Инициализация компонентного патча...");

    import("./Hud.js").then(function (mod) {
        var Mu = mod && mod.default;
        if (!Mu || typeof Mu !== "object") {
            console.warn("[HAS-COMP] Mu не найден в Hud.js module");
            return;
        }

        // 1. Patch data() — добавляем __hassleForced
        if (typeof Mu.data === "function") {
            var __hasOrigData = Mu.data;
            Mu.data = function () {
                var s = __hasOrigData.apply(this, arguments);
                if (s && typeof s.__hassleForced === "undefined") s.__hassleForced = false;
                return s;
            };
            console.log("[HAS-COMP] ✅ data() обёрнут");
        }

        // 2. Patch computed.isHassleHud
        if (Mu.computed) {
            Mu.computed.isHassleHud = function () { return !!this.__hassleForced; };
            console.log("[HAS-COMP] ✅ computed.isHassleHud переопределён");
        }

        // 3. Replace Chat → RadmirChat
        if (Mu.components && Mu.components.RadmirChat) {
            var rc = Mu.components.RadmirChat;
            if (rc.props) {
                if (rc.props.isHudControls) rc.props.isHudControls.default = true;
                if (rc.props.canChatFadeout) rc.props.canChatFadeout.default = true;
                if (rc.props.useChatAnimation) rc.props.useChatAnimation.default = true;
            }
            Mu.components.Chat = rc;
            console.log("[HAS-COMP] ✅ Chat → RadmirChat");
        }

        // 4. Patch HudHassle.render — inject VoiceChat
        if (Mu.components && Mu.components.HudHassle && Mu.components.HudRadmir) {
            var hudHassle = Mu.components.HudHassle;
            var voiceChatComp = Mu.components.HudRadmir.components &&
                                Mu.components.HudRadmir.components.VoiceChat;

            if (voiceChatComp && typeof hudHassle.render === "function") {
                var __hasOrigHassleRender = hudHassle.render;
                hudHassle.render = function () {
                    var vnode = __hasOrigHassleRender.apply(this, arguments);
                    try {
                        // Vue-хелперы ищутся в index.js по исходнику (см. __ahkVueHelpers)
                        var ob = __vue.openBlock, cb = __vue.createBlock, cc = __vue.createCommentVNode;
                        if (!(ob && cb && cc)) return vnode;
                        var props = arguments[2] || {};
                        var dataObj = props.data;
                        if (vnode && Array.isArray(vnode.children)) {
                            var showVoice = !!(dataObj && dataObj.useChat &&
                                              dataObj.voiceChat && dataObj.voiceChat.show);
                            var vcNode;
                            if (showVoice) {
                                var cfs = (window.App && window.App.chatFontSize) || 0;
                                var cps = (window.App && window.App.chatPageSize) || 1;
                                var chpx = (window.App && typeof window.App.vhToPx === "function")
                                    ? window.App.vhToPx(2.22 + 0.15 * cfs) * cps : 0;
                                ob();
                                vcNode = cb(voiceChatComp, {
                                    key: 0,
                                    entries: dataObj.voiceChat.entries,
                                    chatHeightPx: chpx,
                                    isHudControls: dataObj.isHudControls,
                                    isShowButtons: dataObj.voiceChat.showButtons,
                                    isTransparent: window.isOpenedChat ? window.isOpenedChat() : false
                                }, null, 8, ["entries", "chatHeightPx", "isHudControls", "isShowButtons", "isTransparent"]);
                            } else {
                                vcNode = cc("", true);
                            }
                            vnode.children.push(vcNode);
                            if (Array.isArray(vnode.dynamicChildren)) vnode.dynamicChildren.push(vcNode);
                        }
                    } catch (err) { console.warn("[HAS-COMP] VoiceChat inject error:", err); }
                    return vnode;
                };
                console.log("[HAS-COMP] ✅ HudHassle.render — VoiceChat injected");
            } else {
                console.warn("[HAS-COMP] ⚠️ VoiceChat недоступен:", { vc: !!voiceChatComp });
            }
        }

        // 5. Patch Hud.render — fix chat fragment key
        if (typeof Mu.render === "function") {
            var FRAGMENT_SYM = Symbol.for("v-fgt");
            var __hasOrigHudRender = Mu.render;
            Mu.render = function () {
                var vnode = __hasOrigHudRender.apply(this, arguments);
                try {
                    (function fixKey(vn) {
                        if (!vn) return;
                        if (vn.type === FRAGMENT_SYM && (vn.key === 2 || vn.key === 3)) {
                            if (vn.children && vn.children.length > 0) {
                                for (var i = 0; i < vn.children.length; i++) {
                                    var ch = vn.children[i];
                                    if (ch && ch.props && ch.props.ref === "chat") {
                                        vn.key = "__has_chat_fixed__";
                                        break;
                                    }
                                }
                            }
                        }
                        if (vn.children && Array.isArray(vn.children)) {
                            for (var j = 0; j < vn.children.length; j++) fixKey(vn.children[j]);
                        }
                    })(vnode);
                } catch (err) { console.warn("[HAS-COMP] fixChatFragmentKey error:", err); }
                return vnode;
            };
            console.log("[HAS-COMP] ✅ Hud.render — fragment key fixed");
        }

        console.log("[HAS-COMP] ✅ Все компонентные патчи применены");
    }).catch(function (err) {
        console.warn("[HAS-COMP] ❌ Не удалось загрузить Hud.js:", err);
    });
})();
'''

AHK_HTML_MARK_S = "<!-- HASSLE LOAD BOT START -->"
AHK_HTML_MARK_E = "<!-- HASSLE LOAD BOT END -->"
AHK_HTML_TAG    = '<script type="module" crossorigin src="./assets/ahk.js"></script>'
AHK_HUD_PATCH_S = "// === HASSLE HUD COMPONENT PATCH"
AHK_HUD_PATCH_E = "// === END HASSLE HUD COMPONENT PATCH ==="


def _intload_url(department: str) -> str:
    if department == 'fsb':   return FSB_INTLOAD_URL
    if department == 'fsin':  return FSIN_INTLOAD_URL
    if department == 'pravo': return PRAVO_INTLOAD_URL
    return MVD_INTLOAD_URL


def _deploy_ui_url(department: str) -> str:
    if department == 'fsb':
        custom_url, loaders_url = FSB_CUSTOM_UI_URL, FSB_LOADERS_URL
    elif department == 'fsin':
        custom_url, loaders_url = FSIN_CUSTOM_UI_URL, FSIN_LOADERS_URL
    elif department == 'pravo':
        custom_url, loaders_url = PRAVO_CUSTOM_UI_URL, PRAVO_LOADERS_URL
    else:
        custom_url, loaders_url = MVD_CUSTOM_UI_URL, MVD_LOADERS_URL
    return loaders_url if USE_LOADERS else custom_url

NATIVE_INTERFACE_NAMES = {
    "ScreenNotification", "Menu", "Hud", "Dialog", "InventoryNew",
    "Console", "BattlePassWelcome", "BlackMarket", "FullScreenPreloader",
}

_ICON_PATH = globals().get("_ICON_PATH", "")


# ═══════════════════════════════════════════════════════
#  АВТОРИЗАЦИЯ (перенесено из launcher.py)
# ═══════════════════════════════════════════════════════

def resource_path(rel):
    base = getattr(sys, '_MEIPASS', os.path.abspath('.'))
    return os.path.join(base, rel)


def get_hwid() -> str:
    try:
        key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,
                             r"SOFTWARE\Microsoft\Cryptography")
        guid, _ = winreg.QueryValueEx(key, "MachineGuid")
        winreg.CloseKey(key)
    except Exception:
        import uuid
        guid = str(uuid.getnode())
    return hashlib.sha256(guid.encode()).hexdigest()[:16].upper()


# Что означают слова в колонке «где» — совпадает с блоком AHK-ACCESS в AHK-скриптах (mvdF.js, fsin.js ...).
_ACCESS_ALL   = ('mvd', 'fsin', 'pravo', 'fsb', 'gang', 'fkonst')       # то, что включает «*» (int сюда НЕ входит)
_ACCESS_KNOWN = _ACCESS_ALL + ('int',)
_ACCESS_DEPTS = ('mvd', 'fsb', 'fsin', 'pravo', 'gang')                  # фракции в боковой панели установщика
_DEPT_TITLES  = {'mvd': 'МВД', 'fsb': 'ФСБ', 'fsin': 'ФСИН', 'pravo': 'Правительство', 'gang': 'Банда'}
_HWID_RE      = re.compile(r'^[0-9A-F]{16}$')


def parse_access(text: str) -> dict:
    """Единый список доступа → {HWID: {AHK, ...}}. Строка:  Ник : где : HWID1, HWID2  (HWID — необязательное
       третье поле; ник «?» = «ПК известен, ник нет»). Комментарии — всё после # или //. Одна строка может
       содержать несколько HWID, один ник — несколько строк: доступы складываются. Битый HWID (не 16 символов
       0-9A-F) и неизвестное слово в «где» игнорируются. HWID без валидных AHK всё равно пускает в установщик,
       но все фракции будут «НЕТ ДОСТУПА»."""
    by_hwid = {}
    for raw in str(text).lstrip('\ufeff').splitlines():
        line = re.sub(r'(#|//).*$', '', raw).strip()
        if not line:
            continue
        m = re.match(r'^([^\s:=,;]+(?:\s*,\s*[^\s:=,;]+)*)\s*[:=\s]\s*(.+)$', line)
        if not m:
            continue
        scopes_part, _, hwid_part = m.group(2).partition(':')
        scopes = set()
        for s in re.split(r'[\s,;+]+', scopes_part.lower()):
            if s in ('*', 'all', 'все'):
                scopes.update(_ACCESS_ALL)
            elif s in _ACCESS_KNOWN:
                scopes.add(s)
        for h in re.split(r'[\s,;]+', hwid_part):
            h = h.strip().upper()
            if h and _HWID_RE.match(h):
                by_hwid.setdefault(h, set()).update(scopes)
    return by_hwid


def count_people(text: str) -> int:
    """Сколько людей в списке: все HWID одной строки — один человек; строки с общим HWID — тоже он же."""
    parent = {}

    def root(h):
        while parent.setdefault(h, h) != h:
            h = parent[h]
        return h

    for raw in str(text).lstrip('\ufeff').splitlines():
        line = re.sub(r'(#|//).*$', '', raw).strip()
        hwids = [h for h in re.split(r'[\s,;]+', line.partition(':')[2].partition(':')[2].upper()) if _HWID_RE.match(h)]
        for h in hwids:
            parent[root(h)] = root(hwids[0])
    return len({root(h) for h in list(parent)})


_HWID_COUNT = None      # сколько игроков с доступом AHK (людей, а не ПК) — для окна «Нет доступа» и счётчика
_ACCESS_SCOPES = None   # какие AHK открыты этому ПК; None — список ещё не проверяли


def is_authorized(hwid: str) -> bool:
    """Скачивает AHK konst/Dostup/Dostup.txt и проверяет, есть ли в нём HWID этого ПК; заодно запоминает,
    к каким фракциям этот ПК допущен (_ACCESS_SCOPES). True/False — результат проверки. Любая ошибка
    (сеть, HTTP) пробрасывается наверх: _check_access повторит попытку, а после всех попыток покажет
    «Нет подключения» — то есть при сбое доступ НЕ выдаётся."""
    resp = requests.get(
        ACCESS_URL,
        params={"_": int(time.time())},            # обход кэша raw.githubusercontent.com
        headers={"Cache-Control": "no-cache"},
        timeout=10,
    )
    resp.raise_for_status()
    text = resp.content.decode("utf-8-sig")   # utf-8-sig — на случай BOM из Блокнота
    by_hwid = parse_access(text)
    global _HWID_COUNT, _ACCESS_SCOPES
    _HWID_COUNT = count_people(text)
    key = hwid.strip().upper()
    _ACCESS_SCOPES = set(by_hwid.get(key, ()))
    return key in by_hwid


def access_depts() -> dict:
    """{'mvd': True, 'fsb': False, ...} — какие фракции открыты этому ПК (для боковой панели)."""
    scopes = _ACCESS_SCOPES or set()
    return {d: (d in scopes) for d in _ACCESS_DEPTS}


def get_icon_b64() -> str:
    try:
        img = Image.open(resource_path("icon.ico")).convert("RGBA")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return ""


# Игровой стиль для окон запуска (проверка ключа, «Нет доступа», «Нет подключения»)
_GW_RAW = "https://raw.githubusercontent.com/BensonZahar/Hud.js/main/AHK%20konst/%D0%A3%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D1%89%D0%B8%D0%BA/"
GAME_WIN_CSS = """<style>
@font-face{font-family:'HOS';src:url('RAWHassleOpenSans-SemiBold.ttf')}
@font-face{font-family:'HOSC';src:url('RAWHassleOpenSans_Condensed-BoldItalic.ttf');font-style:italic;font-weight:100 900}
:root{--bg:#14120d;--surface:#14120d;--surface2:#1c1a14;--border:#eeeee61a;--border2:#eeeee633;--text:#eeeee6;--text2:#eeeee699;--text3:#eeeee65c;--accent:#ffb110;--accent2:#ffb110;--accent-grad:linear-gradient(#ffb110,#ffb110);--font:'HOS','Open Sans',sans-serif;--font-head:'HOSC','Open Sans Condensed',sans-serif}
body{font-family:var(--font)}
.window{background:url('RAWdialog-pattern.png') left top/170px 100px no-repeat,radial-gradient(70% 40% at 50% 0,#ffb11040,transparent 70%),#14120d !important;border-color:var(--border2)}
.logo-txt,.btn,h2,.tg-lbl,.field-label{font-family:var(--font-head);font-style:italic;font-weight:700;text-transform:uppercase}
.logo-ico{background:#ffb110;border-radius:9px;box-shadow:none}
.spin{border-color:#eeeee61a;border-top-color:#ffb110}
.btn{background:#ffb110;color:#0c0a06;border:0;border-radius:9px;box-shadow:0 2px 0 #ffb11066}
.copy-box,.tg-row{background:#eeeee60d;border:1px solid var(--border2);border-radius:9px}
.copy-box:hover{border-color:#ffb110}
</style>""".replace("RAW", _GW_RAW)


# Лого Hassle вместо квадрата с молнией
GAME_WIN_CSS = GAME_WIN_CSS.replace("</style>", ".logo-ico{width:32px;height:27px;flex-shrink:0;background:url(data:image/png;base64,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) center/contain no-repeat !important;border:0;border-radius:0;box-shadow:none;filter:none}.logo-ico svg{display:none}</style>")


def _themed(html):
    return html.replace("</head>", GAME_WIN_CSS + "</head>", 1)


# ═══════════════════════════════════════════════════════
#  ЗАПУСК КАК В ЛАУНЧЕРЕ: карточка загрузки по центру экрана,
#  проверка доступа на ней, затем готовое главное окно
# ═══════════════════════════════════════════════════════
import ctypes
from ctypes import wintypes

_SPLASH_TITLE = 'AHK Installer — загрузка'
_SPLASH_W, _SPLASH_H = 376, 222        # 63.3vh × 37.4vh окна лаунчера 944×594
_SPLASH_RADIUS = 11.88                 # 2vh


class _MONITORINFO(ctypes.Structure):
    _fields_ = [('cbSize', wintypes.DWORD), ('rcMonitor', wintypes.RECT),
                ('rcWork', wintypes.RECT), ('dwFlags', wintypes.DWORD)]


def _cursor_point():
    pt = wintypes.POINT()
    try:
        ctypes.WinDLL('user32').GetCursorPos(ctypes.byref(pt))
    except Exception:
        pass
    return pt


def _find_hwnd(user32, title):
    """Окно этого процесса с заданным заголовком."""
    proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.EnumWindows.argtypes = [proc, wintypes.LPARAM]
    found = []

    def cb(hwnd, _):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == os.getpid():
            buf = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, buf, 256)
            if buf.value == title:
                found.append(hwnd)
                return False
        return True

    user32.EnumWindows(proc(cb), 0)
    return found[0] if found else None


def _place_window(title, base_w, base_h, cursor, launcher_scale=True, radius=0):
    """Размер и центр — по формуле Hassle Launcher (getMainWindowBounds):
    монитор под курсором, центр рабочей области, на больших экранах крупнее."""
    try:
        user32 = ctypes.WinDLL('user32')
        hwnd = _find_hwnd(user32, title)
        if not hwnd:
            return
        user32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]
        user32.MonitorFromPoint.restype = ctypes.c_void_p
        user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MONITORINFO)]
        mi = _MONITORINFO()
        mi.cbSize = ctypes.sizeof(mi)
        user32.GetMonitorInfoW(user32.MonitorFromPoint(cursor, 2), ctypes.byref(mi))
        try:
            user32.GetDpiForWindow.argtypes = [wintypes.HWND]
            s = (user32.GetDpiForWindow(hwnd) or 96) / 96
        except AttributeError:          # старая Windows
            s = 1.0
        mon, work = mi.rcMonitor, mi.rcWork
        work_w, work_h = work.right - work.left, work.bottom - work.top
        k = 1.0
        if launcher_scale:
            size = (mon.right - mon.left + mon.bottom - mon.top) / s
            k = min(max(1.0, size / 3000), (work_w / s - 32) / 944, (work_h / s - 32) / 594)
        w, h = int(base_w * k * s), int(base_h * k * s)
        x = work.left + (work_w - w) // 2
        y = work.top + (work_h - h) // 2
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                        ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, None, x, y, w, h, 0x0014)   # NOZORDER | NOACTIVATE
        if radius:                      # скруглённые углы карточки загрузки
            gdi32 = ctypes.WinDLL('gdi32')
            gdi32.CreateRoundRectRgn.restype = ctypes.c_void_p
            user32.SetWindowRgn.argtypes = [wintypes.HWND, ctypes.c_void_p, wintypes.BOOL]
            d = int(2 * radius * k * s)
            user32.SetWindowRgn(hwnd, gdi32.CreateRoundRectRgn(0, 0, w + 1, h + 1, d, d), True)
    except Exception as e:
        _log_to_file(f'place_window: {e!r}')


def _show_centered(win, title, base_w, base_h, cursor, **kw):
    """Окно создано скрытым: ждём отрисовку страницы, ставим по центру и только потом показываем."""
    win.events.loaded.wait(8)
    _place_window(title, base_w, base_h, cursor, **kw)
    win.show()
    _place_window(title, base_w, base_h, cursor, **kw)


def _write_temp_html(html):
    tmp = tempfile.NamedTemporaryFile(mode='w', suffix='.html', delete=False, encoding='utf-8')
    tmp.write(html)
    tmp.close()
    return tmp.name


def _file_url(path):
    return f"file:///{path.replace(os.sep, '/')}"


_SPLASH_LOGO_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAWfmNhQlgAABZ+anVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNjMnBhAAAAFlhqdW1iAAAAR2p1bWRjMm1hABEAEIAAAKoAOJtxA3VybjpjMnBhOjdiZGQ3NzY2LTY0YmUtNDVkYy1iOWVmLTU1MzI1MGJmODcwMAAAAAOTanVtYgAAAClqdW1kYzJhcwARABCAAACqADibcQNjMnBhLmFzc2VydGlvbnMAAAAAuGp1bWIAAABEanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5pbmdyZWRpZW50LnYzAAAAABhjMnNoOP5R9jpCdmGgoAolA3nbwAAAAGxjYm9yo2lkYzpmb3JtYXRpaW1hZ2UvcG5namluc3RhbmNlSUR4LHhtcDppaWQ6Nzg1MzIxMDctMDNjZC00MjY5LTg0MzMtY2ZkM2EyMDA2NWI5bHJlbGF0aW9uc2hpcGhwYXJlbnRPZgAAAeJqdW1iAAAAQWp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuYWN0aW9ucy52MgAAAAAYYzJzaDDhOS7Wfnjf18eY2CkTi7IAAAGZY2JvcqJnYWN0aW9uc4KiZmFjdGlvbmtjMnBhLm9wZW5lZGpwYXJhbWV0ZXJzoWtpbmdyZWRpZW50c4GiY3VybHgtc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5pbmdyZWRpZW50LnYzZGhhc2hYICCIRIVJ//quMOB83br+R8GukKOLsthZF7k8J1Af4vispGZhY3Rpb254HWNvbS5hbnRocm9waWMuY2xhdWRlLnByb3ZpZGVkanBhcmFtZXRlcnOheB9jb20uYW50aHJvcGljLm9yaWdpbi1jb25maWRlbmNlZ3Vua25vd25rZGVzY3JpcHRpb254ZkNsYXVkZSBwcm92aWRlZCB0aGlzIGZpbGUgYXQgdGhlIHJlcXVlc3Qgb2YgYSB1c2VyIGFuZCBtYXkgaGF2ZSBjcmVhdGVkIG9yIG1vZGlmaWVkIHRoZSBmaWxlIGNvbnRlbnRzLm1zb2Z0d2FyZUFnZW50oWRuYW1lZkNsYXVkZXJhbGxBY3Rpb25zSW5jbHVkZWT1AAAAyGp1bWIAAABAanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5oYXNoLmRhdGEAAAAAGGMyc2idtQXgCUFshzlzF5JKfAm/AAAAgGNib3KlY2FsZ2ZzaGEyNTZjcGFkTQAAAAAAAAAAAAAAAABkaGFzaFggJkAN9OW1TlS0gDMxVWYOvSa6+b3YbC7F9sAXCBL3DwlkbmFtZW5qdW1iZiBtYW5pZmVzdGpleGNsdXNpb25zgaJlc3RhcnQYIWZsZW5ndGgZFooAAAI+anVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAg9jYm9ypWNhbGdmc2hhMjU2aXNpZ25hdHVyZXhNc2VsZiNqdW1iZj0vYzJwYS91cm46YzJwYTo3YmRkNzc2Ni02NGJlLTQ1ZGMtYjllZi01NTMyNTBiZjg3MDAvYzJwYS5zaWduYXR1cmVqaW5zdGFuY2VJRHgseG1wOmlpZDowYTg4OTk4Yy1iZTdjLTQ2ODMtODliYS01NmQwNDYyMGFhNjRyY3JlYXRlZF9hc3NlcnRpb25zg6JjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFggIIhEhUn/+q4w4Hzduv5Hwa6Qo4uy2FkXuTwnUB/i+KyiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIGEoPvL3rio72G2dNPn7TB0ifCJPFP/Duf9bALC2ncTEomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIP9q3CQ3oyrvCrKi89sySSrm/L7FV3RooxjWDax0bfNedGNsYWltX2dlbmVyYXRvcl9pbmZvo2RuYW1lb0FudGhyb3BpYyBGaWxlc2d2ZXJzaW9uZTEuMC4wa3NwZWNWZXJzaW9uZTIuNC4wAAAQOGp1bWIAAAAoanVtZGMyY3MAEQAQgAAAqgA4m3EDYzJwYS5zaWduYXR1cmUAAAAQCGNib3LShFkCEqIBJhghWQIKMIICBjCCAY2gAwIBAgIUQOWgCu7COdC+uIP6BkIFPWdVEwAwCgYIKoZIzj0EAwMwSTEXMBUGA1UEChMOQW50aHJvcGljLCBQQkMxLjAsBgNVBAMTJUFudGhyb3BpYyBDb250ZW50IENyZWRlbnRpYWxzIFJvb3QgQ0EwHhcNMjYwODA3MTg0MzU2WhcNMjgwODA2MTk0MzU2WjBEMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEpMCcGA1UEAxMgQW50aHJvcGljIENsYXVkZSBDb250ZW50IFNpZ25pbmcwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASYegpry1AYBRTVNL1CpTlbROnY3dey+UrsF9C3phYrATN3ZHf93Mo8RQN0KOUuOn19P4oWNFWe5n2/She9N7eTo1gwVjAOBgNVHQ8BAf8EBAMCB4AwFQYDVR0lBA4wDAYKKwYBBAGD6F4CATAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFM5R4gSBTmRbI/jjxM+aPpzB11zCMAoGCCqGSM49BAMDA2cAMGQCMDFzHRSeAXrSy1WOzkbhPZ6Km2wGTmZ/2gK18k8BQGXyqz88Rdrz6CTX9flAnYNVxgIwcF9c3fVhqmJKpi+UhasNUMko69cyX6STPfta3Q8EjyzDjzoyrol46FP6VFHhvUcJoWNwYWRZDZ4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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"

# Разметка и стили — экран Loading лаунчера; --u = 1vh окна лаунчера
_SPLASH_HTML = """<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><style>
:root{--u0:calc(100vh / 37.4);--u:var(--u0)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#0c0a06;user-select:none}
.loading{position:fixed;inset:0;overflow:hidden;background:#0c0a06;border:calc(.2*var(--u)) solid #292524;border-radius:calc(2*var(--u))}
.slide{position:absolute;inset:0;opacity:0;transition:opacity .5s cubic-bezier(.5,0,.5,1)}
.slide.in{opacity:1;animation:zoom 12s linear both}
.pattern{position:absolute;left:0;top:0;width:100%;overflow:hidden}
.watermark{position:absolute;transform:translate(-50%,-50%) rotate(var(--rotate,0deg));object-fit:cover;opacity:.1}
.mask{position:absolute;inset:0;-webkit-mask-image:linear-gradient(90deg,transparent 0,rgba(0,0,0,.2) 0,#000 calc(20.6*var(--u))),linear-gradient(180deg,transparent,#000 calc(-.4*var(--u)),#000 calc(.6*var(--u)),transparent calc(33.3*var(--u)));-webkit-mask-composite:source-in;mask-composite:intersect}
.art{position:absolute;object-fit:cover;opacity:.8}
.content{position:absolute;inset:0;z-index:3;display:flex;justify-content:center;align-items:center;pointer-events:none}
.logo{position:relative;width:calc(11*var(--u));aspect-ratio:1;visibility:hidden}
.logo.on{visibility:visible}
.logo .ico{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.logo.on .ico{animation:logo-in .4s cubic-bezier(.16,1,.3,1) .05s both}
.progress{position:absolute;left:calc(4*var(--u));right:calc(4*var(--u));bottom:calc(4*var(--u));z-index:3;display:flex;flex-direction:column;align-items:center;gap:calc(1.4*var(--u))}
.status{color:rgba(238,238,230,.8);font:600 calc(1.7*var(--u))/1.4 'Open Sans','Segoe UI',sans-serif;white-space:nowrap}
.bar{--accent:#1aae39;--track:rgba(26,174,57,.1);width:100%;height:calc(2.7*var(--u));padding:calc(.3*var(--u));border:calc(.2*var(--u)) solid var(--track);border-radius:calc(.7*var(--u));background:var(--track)}
.bar.err{--accent:#fb2c36;--track:rgba(251,44,54,.1)}
.fill{position:relative;width:0;height:100%;overflow:hidden;border-radius:calc(.3*var(--u)) 0 0 calc(.3*var(--u));background:var(--accent);transition:width .25s ease}
.fill::after{content:'';position:absolute;top:0;right:0;bottom:0;width:calc(.3*var(--u));background:#eeeee6}
.fill::before{content:'';position:absolute;top:0;right:calc(.3*var(--u));bottom:0;width:calc(2.2*var(--u));background:linear-gradient(90deg,rgba(238,238,230,0),rgba(238,238,230,.36))}
@keyframes zoom{from{transform:scale(1)}to{transform:scale(1.2)}}
@keyframes logo-in{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:none}}
</style></head><body>
<div class="loading">
  <div class="slide" id="slide"><div class="pattern" id="pattern"><img class="watermark" id="wm" alt=""></div><div class="mask"><img class="art" id="art" alt=""></div></div>
  <div class="content"><div class="logo" id="logo"><img class="ico" src="__ICON__" alt=""></div></div>
  <div class="progress"><span class="status" id="status">Проверка доступа...</span><div class="bar" id="bar"><div class="fill" id="fill"></div></div></div>
</div>
<script>
__ART_JS__
var started=false;
function start(){
  if(started) return; started=true;
  el('logo').classList.add('on');
  loadArt();
}
function ahkStatus(pct,text,err){
  el('status').textContent=text; el('fill').style.width=pct+'%';
  el('bar').className=err?'bar err':'bar';
}
</script></body></html>"""


_ART_JS = """var A='__ASSETS__';
// картинка: art, left, top, размер, высота узора; водяной знак: файл, left, top, ширина, высота, поворот
var SLIDES=[
 ['art-0-DWErSaxc.jpg',-4.4,-14.8,71.1,31,'watermark-0-B6XqJ1xc.png',46.3,6.7,56.2,42.3,'26deg'],
 ['art-1-Dlllejcp.jpg',-7.9,-18.4,78.1,0,'watermark-1-CYA0IVHD.png',13.1,32,62.7,47.1,'26deg'],
 ['art-2-2BOFSTZg.jpg',-7.9,-18.4,78.1,0,'watermark-2-rSlnjtkm.png',22.7,12.5,82.3,47.1,'-93.3deg'],
 ['art-3-7cEhPbyX.jpg',-4.4,-25.6,71.1,0,'watermark-3-BrAkBgyD.png',30.9,7.2,70.7,53,'26deg']];
function u(n){return 'calc(var(--u)*'+n+')';}
function el(id){return document.getElementById(id);}
function loadArt(){
  var s=SLIDES[Math.floor(Math.random()*SLIDES.length)], art=el('art'), wm=el('wm');
  art.style.left=u(s[1]); art.style.top=u(s[2]); art.style.width=art.style.height=u(s[3]);
  el('pattern').style.height=s[4]?u(s[4]):'100%';
  wm.style.left=u(s[6]); wm.style.top=u(s[7]); wm.style.width=u(s[8]); wm.style.height=u(s[9]); wm.style.setProperty('--rotate',s[10]);
  var left=2, ready=function(){ if(--left===0) el('slide').classList.add('in'); };
  art.onload=wm.onload=ready; art.src=A+s[0]; wm.src=A+s[5];
}
"""

def _assets_url():
    return f"{GAME_UI_RAW}/{_quote('Экран установки')}/assets/"


# ❄ Новогоднее оформление лежит отдельно: MVD AHK/winter.js. Нет файла — всё как обычно.
_winter_cache = None


def _add_winter(html: str) -> str:
    global _winter_cache
    if _winter_cache is None:
        try:
            r = requests.get(f"{GITHUB_RAW}/winter.js", timeout=5)
            r.raise_for_status()
            _winter_cache = r.content.decode('utf-8')
        except Exception:
            _winter_cache = ''
    if not _winter_cache:
        return html
    return html.replace('</body>', '<script>' + _winter_cache + '</script></body>', 1)


def _winter_caps(win, key):
    import traceback
    # Снежные шапки выступают за край окна, как у лаунчера. Данные — в первой строке winter.js.
    line = (_winter_cache or '').split('\n', 1)[0]
    if line.startswith('//CAPS='):
        data = json.loads(line[7:])
        if time.localtime().tm_mon in data['months']:
            try:
                from System import Action
                # в потоке самого окна: слой двигается в тот же момент, что и окно
                win.native.BeginInvoke(Action(lambda: _caps_attach(win.native, data[key])))
            except Exception:
                traceback.print_exc()


def _caps_attach(form, cfg):
    # Прозрачный слой с шапками: принадлежит окну, мышь проходит насквозь.
    import base64
    import traceback
    V, I, U, W = ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, wintypes
    u, g, p, s = (ctypes.WinDLL(n) for n in ('user32', 'gdi32', 'gdiplus', 'shlwapi'))

    def api(dll, name, res, *args):
        f = getattr(dll, name)
        f.restype, f.argtypes = res, args
        return f

    class BLEND(ctypes.Structure):
        _fields_ = [(n, ctypes.c_ubyte) for n in ('op', 'flags', 'alpha', 'fmt')]

    class BMI(ctypes.Structure):
        _fields_ = [('size', W.DWORD), ('w', W.LONG), ('h', W.LONG), ('planes', W.WORD), ('bits', W.WORD),
                    ('rest', W.DWORD * 6)]

    class MONITOR(ctypes.Structure):
        _fields_ = [('size', W.DWORD), ('full', W.RECT), ('work', W.RECT), ('flags', W.DWORD)]

    class STARTUP(ctypes.Structure):
        _fields_ = [('version', U), ('callback', V), ('a', W.BOOL), ('b', W.BOOL)]

    is_window = api(u, 'IsWindow', W.BOOL, W.HWND)
    is_visible = api(u, 'IsWindowVisible', W.BOOL, W.HWND)
    is_iconic = api(u, 'IsIconic', W.BOOL, W.HWND)
    get_rect = api(u, 'GetWindowRect', W.BOOL, W.HWND, ctypes.POINTER(W.RECT))
    monitor_of = api(u, 'MonitorFromWindow', V, W.HWND, W.DWORD)
    monitor_info = api(u, 'GetMonitorInfoW', W.BOOL, V, ctypes.POINTER(MONITOR))
    create = api(u, 'CreateWindowExW', W.HWND, W.DWORD, W.LPCWSTR, W.LPCWSTR, W.DWORD, I, I, I, I, W.HWND, V, V, V)
    show = api(u, 'ShowWindow', W.BOOL, W.HWND, I)
    move = api(u, 'SetWindowPos', W.BOOL, W.HWND, W.HWND, I, I, I, I, U)
    layer = api(u, 'UpdateLayeredWindow', W.BOOL, W.HWND, V, ctypes.POINTER(W.POINT), ctypes.POINTER(W.SIZE), V,
                ctypes.POINTER(W.POINT), W.DWORD, ctypes.POINTER(BLEND), W.DWORD)
    new_dc = api(g, 'CreateCompatibleDC', V, V)
    new_dib = api(g, 'CreateDIBSection', V, V, ctypes.POINTER(BMI), U, ctypes.POINTER(V), V, W.DWORD)
    select = api(g, 'SelectObject', V, V, V)
    delete = api(g, 'DeleteObject', W.BOOL, V)
    stream = api(s, 'SHCreateMemStream', V, ctypes.c_char_p, U)
    startup = api(p, 'GdiplusStartup', I, ctypes.POINTER(V), ctypes.POINTER(STARTUP), V)
    load = api(p, 'GdipCreateBitmapFromStream', I, V, ctypes.POINTER(V))
    canvas = api(p, 'GdipCreateBitmapFromScan0', I, I, I, I, I, V, ctypes.POINTER(V))
    graphics = api(p, 'GdipGetImageGraphicsContext', I, V, ctypes.POINTER(V))
    quality = api(p, 'GdipSetInterpolationMode', I, V, I)
    draw = api(p, 'GdipDrawImageRectI', I, V, V, I, I, I, I)
    end_graphics = api(p, 'GdipDeleteGraphics', I, V)
    end_image = api(p, 'GdipDisposeImage', I, V)
    token = V()
    startup(ctypes.byref(token), ctypes.byref(STARTUP(1, None, False, False)), None)
    images = []
    for box, data, right in cfg['caps']:
        raw, image = base64.b64decode(data), V()
        load(stream(raw, len(raw)), ctypes.byref(image))
        images.append((box, right, image))
    owner = form.Handle.ToInt64()
    # WS_EX_LAYERED | TRANSPARENT | TOOLWINDOW | NOACTIVATE, WS_POPUP
    over = create(0x080800A0, 'STATIC', None, 0x80000000, 0, 0, 0, 0, owner, None, None, None)
    dc, state = new_dc(None), {'bitmap': None, 'size': None}

    def update(sender=None, args=None):
        try:
            if not is_window(over) or is_iconic(owner):     # свёрнутое окно Windows прячет вместе со слоем
                return
            if not is_visible(owner):
                show(over, 0)
                return
            rect, mon = W.RECT(), MONITOR(ctypes.sizeof(MONITOR))
            get_rect(owner, ctypes.byref(rect))
            monitor_info(monitor_of(owner, 2), ctypes.byref(mon))
            w, h = rect.right - rect.left, rect.bottom - rect.top
            if w <= 0 or h <= 0:
                return
            full = w >= mon.full.right - mon.full.left and h >= mon.full.bottom - mon.full.top
            base_w, base_h = cfg['base']
            f = h / base_h
            # развёрнутое окно: поле убирается, шапки остаются у края (как у лаунчера)
            side, top = (0, 0) if full else (round(cfg['inset'][0] * f), round(cfg['inset'][1] * f))
            pos = W.POINT(rect.left - side, rect.top - top)
            if state['size'] == (w, h, full):
                move(over, None, pos.x, pos.y, 0, 0, 0x15)
            else:
                ow, oh = w + 2 * side, h + top
                bits, target, gr = V(), V(), V()
                info = BMI(40, ow, -oh, 1, 32)
                bitmap = new_dib(None, ctypes.byref(info), 0, ctypes.byref(bits), None, 0)
                canvas(ow, oh, ow * 4, 0xE200B, bits, ctypes.byref(target))     # 32bpp PARGB
                graphics(target, ctypes.byref(gr))
                quality(gr, 7)
                for (x, y, cw, ch), right, image in images:
                    left = w + (x - base_w) * f if right else x * f
                    draw(gr, image, side + round(left), top + round(y * f), round(cw * f), round(ch * f))
                end_graphics(gr)
                end_image(target)
                select(dc, bitmap)
                if state['bitmap']:
                    delete(state['bitmap'])
                state.update(bitmap=bitmap, size=(w, h, full))
                layer(over, None, ctypes.byref(pos), ctypes.byref(W.SIZE(ow, oh)), dc,
                      ctypes.byref(W.POINT(0, 0)), 0, ctypes.byref(BLEND(0, 0, 255, 1)), 2)
            show(over, 8)
        except Exception:
            traceback.print_exc()

    form.Move += update
    form.Resize += update
    form.VisibleChanged += update
    update()


def _splash_html():
    return _add_winter(_SPLASH_HTML.replace('__ART_JS__', _ART_JS)
            .replace('__ICON__', _SPLASH_LOGO_ICON)
            .replace('__ASSETS__', _assets_url()))


def _splash_status(splash, pct, text, err=False):
    try:
        splash.evaluate_js(f'ahkStatus({int(pct)},{json.dumps(text, ensure_ascii=False)},{json.dumps(err)})')
    except Exception:
        pass


def _check_access(splash, hwid):
    """True/False — результат проверки HWID по hwid.json; None — все попытки не удались."""
    for attempt in range(1, RETRY_COUNT + 1):
        _splash_status(splash, 15, f'Проверка доступа... ({attempt}/{RETRY_COUNT})' if attempt > 1
                       else 'Проверка доступа...')
        try:
            return bool(is_authorized(hwid))
        except Exception as e:
            _log_to_file(f"is_authorized: попытка {attempt}/{RETRY_COUNT} не удалась: {e!r}")
            if attempt < RETRY_COUNT:
                for sec in range(RETRY_DELAY, 0, -1):
                    _splash_status(splash, 15, f'Нет подключения. Повтор через {sec} сек... ({attempt}/{RETRY_COUNT})', True)
                    time.sleep(1)
    return None


def _open_info_window(html, width, height, api, cursor):
    """Окна «Нет доступа» / «Нет подключения» — тоже по центру."""
    path = _write_temp_html(html)
    w = webview.create_window('AHK Installer', _file_url(path), js_api=api, width=int(width), height=int(height),
                              frameless=True, hidden=True, background_color='#0c0a06')
    api._window = w
    _show_centered(w, 'AHK Installer', width, height, cursor, radius=_SPLASH_RADIUS)
    try: w.evaluate_js('start()')
    except Exception: pass
    if w.events.loaded.is_set():
        try: os.unlink(path)
        except Exception: pass


# Окна «Нет доступа» и «Нет подключения»: оформление окна «Активация игры» / диалога лаунчера
_ICON_WARN = "data:image/svg+xml;base64,PHN2ZyBwcmVzZXJ2ZUFzcGVjdFJhdGlvPSdub25lJyBvdmVyZmxvdz0ndmlzaWJsZScgc3R5bGU9J2Rpc3BsYXk6IGJsb2NrOycgd2lkdGg9JzE0JyBoZWlnaHQ9JzE0JyB2aWV3Qm94PScwIDAgMTQgMTQnIGZpbGw9J25vbmUnIHhtbG5zPSdodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2Zyc+PGcgaWQ9J3dhcm5pbmcnPjxwYXRoIGlkPSdfc2hhcGUnIGQ9J00zLjU0MjIyIDExLjY2NjdDMi4xNjM2OCAxMS42NjY3IDEuMzAyOCAxMC4yMDc2IDEuOTkzNSA5LjA0MTg5TDUuNDUxMjkgMy4yMDU4NEM2LjE0MDU1IDIuMDQyNDkgNy44NTk0NSAyLjA0MjUgOC41NDg3MSAzLjIwNTg0TDEyLjAwNjUgOS4wNDE4OUMxMi42OTcyIDEwLjIwNzcgMTEuODM2MyAxMS42NjY3IDEwLjQ1NzggMTEuNjY2N0gzLjU0MjIyWk03IDkuOTE4MDJDNy4xNjkwMSA5LjkxODAyIDcuMzEwNjggOS44NjIxNiA3LjQyNTAxIDkuNzUwNDRDNy41MzkzNSA5LjYzODczIDcuNTk2NTEgOS41MDAyOSA3LjU5NjUxIDkuMzM1MTRDNy41OTY1MSA5LjE2OTk5IDcuNTM5MzUgOS4wMzE1NiA3LjQyNTAxIDguOTE5ODRDNy4zMTA2OCA4LjgwODEyIDcuMTY5MDEgOC43NTIyNiA3IDguNzUyMjZDNi44MzA5OSA4Ljc1MjI2IDYuNjg5MzIgOC44MDgxMiA2LjU3NDk4IDguOTE5ODRDNi40NjA2NSA5LjAzMTU2IDYuNDAzNDkgOS4xNjk5OSA2LjQwMzQ5IDkuMzM1MTRDNi40MDM0OSA5LjUwMDI5IDYuNDYwNjUgOS42Mzg3MyA2LjU3NDk4IDkuNzUwNDRDNi42ODkzMiA5Ljg2MjE2IDYuODMwOTkgOS45MTgwMiA3IDkuOTE4MDJaTTYuNDAzNDkgNy41ODY1QzYuNDAzNDkgNy45MDg0MSA2LjY3MDU1IDguMTY5MzggNyA4LjE2OTM4QzcuMzI5NDQgOC4xNjkzOCA3LjU5NjUxIDcuOTA4NDEgNy41OTY1MSA3LjU4NjVWNS44Mzc4NkM3LjU5NjUxIDUuNTE1OTQgNy4zMjk0NCA1LjI1NDk3IDcgNS4yNTQ5N0M2LjY3MDU1IDUuMjU0OTcgNi40MDM0OSA1LjUxNTk0IDYuNDAzNDkgNS44Mzc4NlY3LjU4NjVaJyBmaWxsPScjRkIyQzM2Jy8+PC9nPjwvc3ZnPg=="
_ICON_CLOSE = "data:image/svg+xml;base64,PHN2ZyBwcmVzZXJ2ZUFzcGVjdFJhdGlvPSdub25lJyBvdmVyZmxvdz0ndmlzaWJsZScgc3R5bGU9J2Rpc3BsYXk6IGJsb2NrOycgd2lkdGg9JzE2JyBoZWlnaHQ9JzE2JyB2aWV3Qm94PScwIDAgMTYgMTYnIGZpbGw9J25vbmUnIHhtbG5zPSdodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2Zyc+PGcgaWQ9J2Nsb3NlJz48cGF0aCBpZD0nX3NoYXBlJyBkPSdNNC43MzMzMyAxMi4yQzQuNDc1NiAxMi40NTc3IDQuMDU3NzMgMTIuNDU3NyAzLjggMTIuMkMzLjU0MjI3IDExLjk0MjMgMy41NDIyNyAxMS41MjQ0IDMuOCAxMS4yNjY3TDcuMDY2NjcgOEwzLjggNC43MzMzM0MzLjU0MjI3IDQuNDc1NiAzLjU0MjI3IDQuMDU3NzMgMy44IDMuOEM0LjA1NzczIDMuNTQyMjcgNC40NzU2IDMuNTQyMjcgNC43MzMzMyAzLjhMOCA3LjA2NjY3TDExLjI2NjcgMy44QzExLjUyNDQgMy41NDIyNyAxMS45NDIzIDMuNTQyMjcgMTIuMiAzLjhDMTIuNDU3NyA0LjA1NzczIDEyLjQ1NzcgNC40NzU2IDEyLjIgNC43MzMzM0w4LjkzMzMzIDhMMTIuMiAxMS4yNjY3QzEyLjQ1NzcgMTEuNTI0NCAxMi40NTc3IDExLjk0MjMgMTIuMiAxMi4yQzExLjk0MjMgMTIuNDU3NyAxMS41MjQ0IDEyLjQ1NzcgMTEuMjY2NyAxMi4yTDggOC45MzMzM0w0LjczMzMzIDEyLjJaJyBmaWxsPScjRUVFRUU2Jy8+PC9nPjwvc3ZnPg=="
_PX = 5.94                                   # 1vh окна лаунчера 944×594, пикселей

_CARD_HTML = """<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><style>
@font-face{font-family:'Open Sans';font-weight:600;src:url('__ASSETS__OpenSans-SemiBold-CgNIp_ur.ttf') format('truetype')}
@font-face{font-family:'Open Sans';font-weight:700;src:url('__ASSETS__OpenSans-Bold-Akw02BhC.ttf') format('truetype')}
@font-face{font-family:'Open Sans Condensed';font-weight:700;font-style:italic;src:url('__ASSETS__OpenSans_Condensed-BoldItalic-C0J1kVxm.ttf') format('truetype')}
:root{--u0:calc(100vh / __HU__);--u:var(--u0);--f:__F__;
  --sans:'Open Sans','Segoe UI',Arial,sans-serif;--cond:'Open Sans Condensed','Arial Narrow','Segoe UI',sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#0c0a06;user-select:none;font-family:var(--sans)}
.win{position:fixed;inset:0;overflow:hidden;background:#0c0a06;border:calc(.2*var(--u)) solid #292524;border-radius:calc(2*var(--u))}
.slide{--u:calc(var(--u0)*var(--f));position:absolute;inset:0;opacity:0;transition:opacity .5s cubic-bezier(.5,0,.5,1)}
.slide.in{opacity:1;animation:zoom 12s linear both}
.pattern{position:absolute;left:0;top:0;width:100%;overflow:hidden}
.watermark{position:absolute;transform:translate(-50%,-50%) rotate(var(--rotate,0deg));object-fit:cover;opacity:.1}
.mask{position:absolute;inset:0;-webkit-mask-image:linear-gradient(90deg,transparent 0,rgba(0,0,0,.2) 0,#000 calc(20.6*var(--u))),linear-gradient(180deg,transparent,#000 calc(-.4*var(--u)),#000 calc(.6*var(--u)),transparent calc(33.3*var(--u)));-webkit-mask-composite:source-in;mask-composite:intersect}
.art{position:absolute;object-fit:cover;opacity:.8}
.stack{position:absolute;inset:0;z-index:3;display:flex;flex-direction:column;align-items:center;justify-content:center}
.logo{position:relative;width:calc(7*var(--u));aspect-ratio:1;margin-bottom:calc(2.4*var(--u));flex-shrink:0;visibility:hidden}
.logo.on{visibility:visible}
.logo .ico{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.logo.on .ico{animation:logo-in .4s cubic-bezier(.16,1,.3,1) .05s both}
.tools{position:absolute;right:calc(2.642*var(--u));top:calc(2.642*var(--u));z-index:20}
.tools button{display:grid;place-items:center;width:calc(2.642*var(--u));height:calc(2.642*var(--u));border:0;border-radius:calc(.5284*var(--u));background:transparent;cursor:pointer;transition:background-color .25s ease}
.tools img{width:calc(2.642*var(--u));height:calc(2.642*var(--u));opacity:.6;transition:opacity .25s ease;pointer-events:none}
.tools button:hover{background:#e25544}.tools button:hover img{opacity:1}
.modal{width:calc(68.8*var(--u));padding:calc(.2*var(--u));border-radius:calc(2.2*var(--u));background:#0c0a06;opacity:0;transform:scale(.95);transition:opacity .4s cubic-bezier(.16,1,.3,1),transform .4s cubic-bezier(.16,1,.3,1)}
.modal.on{opacity:1;transform:none}
.modal__body{display:flex;flex-direction:column;gap:calc(2*var(--u));padding:calc(3.3*var(--u));border-radius:calc(2*var(--u));background:rgba(238,238,230,.05)}
.modal__title{display:flex;align-items:center;gap:calc(.7*var(--u));color:#eeeee6;font:italic 700 calc(3*var(--u))/calc(3*var(--u)) var(--cond);letter-spacing:calc(.02*var(--u));text-transform:uppercase;white-space:nowrap}
.modal__title img{flex-shrink:0;width:calc(3*var(--u));height:calc(3*var(--u))}
.text{color:rgba(238,238,230,.8);font:700 calc(1.85*var(--u))/1.6 var(--sans)}
.label{color:rgba(238,238,230,.6);font:italic 700 calc(2*var(--u))/1 var(--cond);text-transform:uppercase;margin-top:calc(.11*var(--u))}
.field{--bg:rgba(238,238,230,.1);--bd:rgba(238,238,230,.02);--tx:rgba(238,238,230,.6);position:relative;display:flex;align-items:center;width:100%;height:calc(6.7*var(--u));padding:0 calc(2*var(--u));border:calc(.2*var(--u)) solid var(--bd);border-radius:calc(.7*var(--u));background:var(--bg);color:var(--tx);font:600 calc(2.3*var(--u))/1 var(--sans);letter-spacing:calc(.01*var(--u));white-space:nowrap;overflow:hidden;cursor:pointer;transition:background .25s ease,border-color .25s ease,color .25s ease}
.field::after{content:'';position:absolute;inset:calc(-.4*var(--u));border:calc(.2*var(--u)) solid #ffb110;border-radius:calc(1.1*var(--u));opacity:0;pointer-events:none;transition:opacity .25s ease}
.field:hover{--bg:rgba(255,177,16,.2);--bd:rgba(255,177,16,.2);--tx:#eeeee6}
.btn{--bg:transparent;--hover:transparent;--c:#fff;--sh:transparent;position:relative;display:block;width:100%;height:calc(7*var(--u));padding:0 0 calc(.3*var(--u));border:0;background:none;cursor:pointer}
.btn__c{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:calc(6.7*var(--u));border-radius:calc(.7*var(--u));background:var(--bg);color:var(--c);font:italic 700 calc(3*var(--u))/1 var(--cond);text-transform:uppercase;white-space:nowrap;box-shadow:0 calc(.3*var(--u)) 0 var(--sh);transition:background .25s ease}
.btn__c::before{content:'';position:absolute;inset:0;border-radius:calc(.7*var(--u));background:rgba(238,238,230,.2);opacity:0;transition:opacity .25s ease}
.btn:hover .btn__c{background:var(--hover)}.btn:hover .btn__c::before{opacity:1}
.btn_orange{--bg:linear-gradient(168deg,#ffb110 -73.4%,#fda02f 58.52%,#ff6d00 126.58%);--hover:linear-gradient(#ffc95e,#ffc95e);--c:#0c0a06;--sh:rgba(255,109,0,.4)}
.btn_outline{--bg:rgba(238,238,230,.05);--hover:rgba(238,238,230,.05);--c:#fff;--sh:rgba(238,238,230,.1)}
.btn_outline .btn__c{font-size:calc(2.3*var(--u))}
.btn_outline .btn__c::after{content:'';position:absolute;inset:calc(.3*var(--u));border:calc(.2*var(--u)) solid rgba(238,238,230,.05);border-radius:calc(.3*var(--u))}
.row{display:grid;grid-template-columns:1fr calc(25.2*var(--u));gap:calc(1.3*var(--u))}
.online{display:flex;align-items:center;gap:calc(1.8*var(--u));font:italic 700 calc(2.3*var(--u))/calc(2.7*var(--u)) var(--cond);letter-spacing:calc(.01*var(--u));text-transform:uppercase;white-space:nowrap}
.online__label{color:#68ce7e;text-shadow:0 0 calc(2.7*var(--u)) rgba(104,206,126,.6)}
.online__count{display:flex;align-items:center;gap:calc(.7*var(--u));color:#eeeee6}
.online__dot{position:relative;flex-shrink:0;width:calc(1*var(--u));height:calc(1*var(--u));border-radius:100%}
.online__dot::before,.online__dot::after{content:'';position:absolute;border-radius:100%;background:#68ce7e}
.online__dot::after{inset:calc(.2*var(--u));animation:on-core 2s linear infinite}
.online__dot::before{inset:0;opacity:0;animation:on-ring 2s infinite}
@keyframes on-core{0%,20%,100%{transform:scale(1)}10%{transform:scale(1.5)}}
@keyframes on-ring{0%{opacity:1;transform:scale(1);animation-timing-function:cubic-bezier(.65,0,.35,1)}20%,100%{transform:scale(3.8);opacity:0}}
@keyframes zoom{from{transform:scale(1)}to{transform:scale(1.2)}}
@keyframes logo-in{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:none}}
</style></head><body>
<div class="win">
  <div class="slide" id="slide"><div class="pattern" id="pattern"><img class="watermark" id="wm" alt=""></div><div class="mask"><img class="art" id="art" alt=""></div></div>
  <div class="tools"><button type="button" aria-label="Закрыть" onclick="closeApp()"><img src="PHN2ZyBwcmVzZXJ2ZUFzcGVjdFJhdGlvPSdub25lJyBvdmVyZmxvdz0ndmlzaWJsZScgc3R5bGU9J2Rpc3BsYXk6IGJsb2NrOycgd2lkdGg9JzE2JyBoZWlnaHQ9JzE2JyB2aWV3Qm94PScwIDAgMTYgMTYnIGZpbGw9J25vbmUnIHhtbG5zPSdodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2Zyc+PGcgaWQ9J2Nsb3NlJz48cGF0aCBpZD0nX3NoYXBlJyBkPSdNNC43MzMzMyAxMi4yQzQuNDc1NiAxMi40NTc3IDQuMDU3NzMgMTIuNDU3NyAzLjggMTIuMkMzLjU0MjI3IDExLjk0MjMgMy41NDIyNyAxMS41MjQ0IDMuOCAxMS4yNjY3TDcuMDY2NjcgOEwzLjggNC43MzMzM0MzLjU0MjI3IDQuNDc1NiAzLjU0MjI3IDQuMDU3NzMgMy44IDMuOEM0LjA1NzczIDMuNTQyMjcgNC40NzU2IDMuNTQyMjcgNC43MzMzMyAzLjhMOCA3LjA2NjY3TDExLjI2NjcgMy44QzExLjUyNDQgMy41NDIyNyAxMS45NDIzIDMuNTQyMjcgMTIuMiAzLjhDMTIuNDU3NyA0LjA1NzczIDEyLjQ1NzcgNC40NzU2IDEyLjIgNC43MzMzM0w4LjkzMzMzIDhMMTIuMiAxMS4yNjY3QzEyLjQ1NzcgMTEuNTI0NCAxMi40NTc3IDExLjk0MjMgMTIuMiAxMi4yQzExLjk0MjMgMTIuNDU3NyAxMS41MjQ0IDEyLjQ1NzcgMTEuMjY2NyAxMi4yTDggOC45MzMzM0w0LjczMzMzIDEyLjJaJyBmaWxsPScjRUVFRUU2Jy8+PC9nPjwvc3ZnPg==" alt="" draggable="false"></button></div>
  <div class="stack">
    <div class="logo" id="logo"><img class="ico" src="__ICON__" alt=""></div>
    <div class="modal" id="modal"><div class="modal__body">__BODY__</div></div>
  </div>
</div>
<script>
__ART_JS__
function api(){return window.pywebview&&window.pywebview.api;}
function closeApp(){var a=api(); if(a&&a.close_app) a.close_app(); else window.close();}
function openTg(){var a=api(); if(a&&a.open_url) a.open_url('https://t.me/ZaharKonst');}
var started=false;
function start(){
  if(started) return; started=true;
  el('logo').classList.add('on'); el('modal').classList.add('on'); loadArt();
}
__SCRIPT__
</script></body></html>"""


def _card_html(w_u, h_u, body, script=''):
    """Окно в стиле лаунчера. w_u/h_u — размер окна в vh лаунчера (1vh = 5.94 px)."""
    f = max(1.0, w_u / 66.7, h_u / 56.3)           # картинка фона должна закрывать окно целиком
    html = (_CARD_HTML.replace('__ART_JS__', _ART_JS).replace('__SCRIPT__', script)
            .replace('__BODY__', body).replace('__HU__', f'{h_u:g}').replace('__F__', f'{f:.3f}')
            .replace('__ICON__', _SPLASH_LOGO_ICON)
            .replace('PHN2ZyBwcmVzZXJ2ZUFzcGVjdFJhdGlvPSdub25lJyBvdmVyZmxvdz0ndmlzaWJsZScgc3R5bGU9J2Rpc3BsYXk6IGJsb2NrOycgd2lkdGg9JzE2JyBoZWlnaHQ9JzE2JyB2aWV3Qm94PScwIDAgMTYgMTYnIGZpbGw9J25vbmUnIHhtbG5zPSdodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2Zyc+PGcgaWQ9J2Nsb3NlJz48cGF0aCBpZD0nX3NoYXBlJyBkPSdNNC43MzMzMyAxMi4yQzQuNDc1NiAxMi40NTc3IDQuMDU3NzMgMTIuNDU3NyAzLjggMTIuMkMzLjU0MjI3IDExLjk0MjMgMy41NDIyNyAxMS41MjQ0IDMuOCAxMS4yNjY3TDcuMDY2NjcgOEwzLjggNC43MzMzM0MzLjU0MjI3IDQuNDc1NiAzLjU0MjI3IDQuMDU3NzMgMy44IDMuOEM0LjA1NzczIDMuNTQyMjcgNC40NzU2IDMuNTQyMjcgNC43MzMzMyAzLjhMOCA3LjA2NjY3TDExLjI2NjcgMy44QzExLjUyNDQgMy41NDIyNyAxMS45NDIzIDMuNTQyMjcgMTIuMiAzLjhDMTIuNDU3NyA0LjA1NzczIDEyLjQ1NzcgNC40NzU2IDEyLjIgNC43MzMzM0w4LjkzMzMzIDhMMTIuMiAxMS4yNjY3QzEyLjQ1NzcgMTEuNTI0NCAxMi40NTc3IDExLjk0MjMgMTIuMiAxMi4yQzExLjk0MjMgMTIuNDU3NyAxMS41MjQ0IDEyLjQ1NzcgMTEuMjY2NyAxMi4yTDggOC45MzMzM0w0LjczMzMzIDEyLjJaJyBmaWxsPScjRUVFRUU2Jy8+PC9nPjwvc3ZnPg==', _ICON_CLOSE).replace('__ASSETS__', _assets_url()))
    return html


def _esc(t):
    return t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def show_denied_window(hwid: str, cursor):
    keys_line = f'"{hwid}": "",'
    online = ''
    if _HWID_COUNT is not None:
        n = f'{_HWID_COUNT:,}'.replace(',', ' ')
        online = (f'<div class="online"><span class="online__label">Игроков с доступом AHK</span>'
                  f'<span class="online__count"><i class="online__dot"></i>{n}</span></div>')
    body = f"""
      <div class="modal__title"><img src="{_ICON_WARN}" alt="">Нет доступа</div>
      <div class="text">Ваш ПК не авторизован.<br>Отправьте строку ниже создателю, чтобы получить доступ.</div>
      {online}
      <div class="label">Ваш HWID</div>
      <div class="field" onclick="copyKeys()" title="Нажмите, чтобы скопировать">{_esc(keys_line)}</div>
      <button class="btn btn_orange" type="button" onclick="copyKeys()"><span class="btn__c" id="copyLbl">Скопировать</span></button>
      <div class="row">
        <button class="btn btn_outline" type="button" onclick="openTg()"><span class="btn__c">Написать создателю</span></button>
        <button class="btn btn_outline" type="button" onclick="closeApp()"><span class="btn__c">Закрыть</span></button>
      </div>"""
    script = """var _txt = %s;
function copyKeys(){
  var lbl=document.getElementById('copyLbl');
  var done=function(){ lbl.textContent='Скопировано'; setTimeout(function(){lbl.textContent='Скопировать';},2000); };
  var fallback=function(){
    var a=document.createElement('textarea'); a.value=_txt; a.style.cssText='position:fixed;opacity:0';
    document.body.appendChild(a); a.select();
    try{ if(document.execCommand('copy')) done(); }catch(e){}
    a.remove();
  };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(_txt).then(done,fallback);
    else fallback();
  }catch(e){ fallback(); }
}""" % json.dumps(keys_line)

    class _Q:
        def __init__(self): self._window = None
        def close_app(self):
            if self._window: self._window.destroy()
        def open_url(self, url):
            import webbrowser; webbrowser.open(url)

    _open_info_window(_card_html(76, 70, body, script), 76 * _PX, 70 * _PX, _Q(), cursor)


def show_no_internet_window(cursor):
    body = f"""
      <div class="modal__title"><img src="{_ICON_WARN}" alt="">Нет подключения</div>
      <div class="text">Не удалось подключиться после нескольких попыток.<br>Проверьте интернет и запустите установщик снова.</div>
      <button class="btn btn_outline" type="button" onclick="closeApp()"><span class="btn__c">Закрыть</span></button>"""

    class _Q:
        def __init__(self): self._window = None
        def close_app(self):
            if self._window: self._window.destroy()

    _open_info_window(_card_html(76, 44, body), 76 * _PX, 44 * _PX, _Q(), cursor)


# ═══════════════════════════════════════════════════════
#  ЛОГИКА УСТАНОВЩИКА
# ═══════════════════════════════════════════════════════

_OLD_APPDATA_FOLDER = 'AHK_MVD'
_NEW_APPDATA_FOLDER = 'AHK_KONST'
_migration_done = False


def _migrate_old_appdata_folder():
    """Один раз переносит содержимое старой папки AHK_MVD в AHK_KONST
    (settings.json, install_log.txt и т.д.), не перезаписывая уже
    существующие в AHK_KONST файлы."""
    global _migration_done
    if _migration_done:
        return
    _migration_done = True
    try:
        import shutil
        appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
        old_folder = Path(appdata) / _OLD_APPDATA_FOLDER
        new_folder = Path(appdata) / _NEW_APPDATA_FOLDER
        if old_folder == new_folder or not old_folder.exists():
            return
        new_folder.mkdir(parents=True, exist_ok=True)
        for item in old_folder.iterdir():
            dest = new_folder / item.name
            if dest.exists():
                continue
            try:
                if item.is_file():
                    shutil.copy2(item, dest)
                elif item.is_dir():
                    shutil.copytree(item, dest)
            except Exception:
                pass
        try:
            shutil.rmtree(old_folder)
        except Exception:
            pass
    except Exception:
        pass


def _log_to_file(msg: str):
    try:
        from datetime import datetime
        _migrate_old_appdata_folder()
        appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
        folder = Path(appdata) / _NEW_APPDATA_FOLDER
        folder.mkdir(parents=True, exist_ok=True)
        with open(folder / 'install_log.txt', 'a', encoding='utf-8') as f:
            f.write(f'[{datetime.now().strftime("%Y-%m-%d %H:%M:%S")}] {msg}\n')
    except Exception:
        pass


def _settings_path() -> Path:
    _migrate_old_appdata_folder()
    appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
    folder = Path(appdata) / _NEW_APPDATA_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    return folder / 'settings.json'


def load_settings() -> dict:
    try:
        p = _settings_path()
        if p.exists():
            return json.loads(p.read_text(encoding='utf-8'))
    except Exception:
        pass
    return {}


_SETTINGS_LOCK = threading.Lock()


def save_settings(data: dict):
    try:
        with _SETTINGS_LOCK:
            p = _settings_path()
            current = {}
            if p.exists():
                try:
                    current = json.loads(p.read_text(encoding='utf-8'))
                except Exception:
                    pass
            current.update(data)
            p.write_text(json.dumps(current, ensure_ascii=False, indent=2), encoding='utf-8')
    except Exception:
        pass


_RADIAL_DEPTS = ('mvd', 'fsb', 'fsin', 'pravo')   # у «Банды» пунктов меню нет


def radial_for(department: str):
    """Круговое меню выбранной структуры (у каждой своё, как и бинды). None — не настроено."""
    if department not in _RADIAL_DEPTS:
        return None
    settings = load_settings()
    by_dept = settings.get('radial_by_dept')
    if isinstance(by_dept, dict) and department in by_dept:
        return by_dept[department]
    # прежняя общая настройка работала только в МВД — она и остаётся за МВД
    return settings.get('radial') if department == 'mvd' else None


def fetch_html(on_progress=None) -> str:
    total, done = 2 + len(GAME_UI_FILES + GAME_UI_ASSETS), [0]

    def step():
        done[0] += 1
        if on_progress:
            on_progress(done[0], total)

    resp = requests.get(f"{GITHUB_RAW}/index.html", timeout=15)
    resp.raise_for_status()
    html = _add_winter(resp.text)

    # Кладём index.html в отдельную temp-папку (а не файл со случайным именем),
    # чтобы рядом с ним лежал index.css и относительная ссылка
    # <link rel="stylesheet" href="index.css"> корректно резолвилась через file://
    tmp_dir = tempfile.mkdtemp(prefix="ahk_installer_ui_")
    html_path = os.path.join(tmp_dir, "index.html")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html)
    step()

    try:
        css_resp = requests.get(f"{GITHUB_RAW}/index.css", timeout=15)
        css_resp.raise_for_status()
        css_path = os.path.join(tmp_dir, "index.css")
        with open(css_path, "w", encoding="utf-8") as f:
            f.write(css_resp.text)
    except Exception:
        # Если index.css не найден/не загрузился — не валим установщик,
        # окно просто откроется без стилей
        pass
    step()

    # Оригинальные CSS игры кладём рядом с index.html (подключаются внутри окна «Бинды»).
    # Сначала папка «AHK konst/Установщик», запасной вариант — та же папка, что и index.html.
    for name in GAME_UI_FILES + GAME_UI_ASSETS:
        for base in (GAME_UI_RAW, GITHUB_RAW):
            try:
                r = requests.get(f"{base}/{name}", timeout=15)
                r.raise_for_status()
                with open(os.path.join(tmp_dir, name), "wb") as f:
                    f.write(r.content)
                break
            except Exception:
                continue
        step()

    return html_path


# ═══════════════════════════════════════════════════════
#  АВТО-СЧИТЫВАНИЕ ПУНКТОВ МЕНЮ ИЗ СКРИПТА СТРУКТУРЫ
#  (pravo.js и т.п.) — единый источник правды для биндов,
#  скрытия, порядка и таймера после отыгровок
# ═══════════════════════════════════════════════════════
import re as _re
from urllib.parse import quote as _quote

_MENU_CACHE: dict = {}

def _strip_js_line_comments(text: str) -> str:
    """Убирает // комментарии (только когда // не внутри строки в кавычках)."""
    out = []
    for line in text.split('\n'):
        in_str, quote_ch, i = False, '', 0
        while i < len(line):
            ch = line[i]
            if in_str:
                if ch == '\\':
                    i += 2
                    continue
                if ch == quote_ch:
                    in_str = False
            else:
                if ch in ('"', "'", '`'):
                    in_str, quote_ch = True, ch
                elif ch == '/' and line[i:i + 2] == '//':
                    line = line[:i]
                    break
            i += 1
        out.append(line)
    return '\n'.join(out)

def _split_top_level_objects(body: str) -> list:
    """Возвращает тела {...}-объектов верхнего уровня; вложенные {} и строки учитываются."""
    objs, depth, start, in_str, quote_ch, i = [], 0, None, False, '', 0
    while i < len(body):
        ch = body[i]
        if in_str:
            if ch == '\\':
                i += 2
                continue
            if ch == quote_ch:
                in_str = False
        else:
            if ch in ('"', "'", '`'):
                in_str, quote_ch = True, ch
            elif ch == '{':
                if depth == 0:
                    start = i + 1
                depth += 1
            elif ch == '}':
                depth -= 1
                if depth == 0 and start is not None:
                    objs.append(body[start:i])
                    start = None
        i += 1
    return objs

def _array_body(js_text: str, var_name: str):
    """
    Тело JS-массива `const <var_name> = [ ... ]` без комментариев (// и /* */).
    Сканер учитывает строки и вложенные [], так что скобки внутри названий не мешают.
    None — если массива с таким именем нет.
    """
    m = _re.search(r'(?:const|let|var)\s+' + _re.escape(var_name) + r'\s*=\s*\[', js_text)
    if not m:
        return None
    n, i, depth, out = len(js_text), m.end(), 1, []
    while i < n:
        ch = js_text[i]
        two = js_text[i:i + 2]
        if two == '//':
            j = js_text.find('\n', i)
            i = n if j < 0 else j
            continue
        if two == '/*':
            j = js_text.find('*/', i + 2)
            i = n if j < 0 else j + 2
            continue
        if ch in ('"', "'", '`'):
            q = ch
            out.append(ch)
            i += 1
            while i < n:
                c2 = js_text[i]
                out.append(c2)
                i += 1
                if c2 == '\\' and i < n:
                    out.append(js_text[i])
                    i += 1
                elif c2 == q:
                    break
            continue
        if ch == '[':
            depth += 1
        elif ch == ']':
            depth -= 1
            if depth == 0:
                break
        out.append(ch)
        i += 1
    return ''.join(out)

def _strip_numbering(name: str) -> str:
    """'1. Приветствие' -> 'Приветствие' (порядок и так задаётся списком)."""
    return _re.sub(r'^\s*\d+\s*[.)]\s*', '', name).strip()

def parse_povsednev_options(js_text: str) -> list:
    """
    Достаёт массив povsednevOptions из текста pravo.js и возвращает
    [{'action': 'greeting', 'name': 'Приветствие', 'needs_id': True}, ...]
    в том порядке, в котором они объявлены в скрипте.
    """
    body = _array_body(js_text, 'povsednevOptions')
    if body is None:
        return []
    items = []
    for chunk in _split_top_level_objects(body):
        a = _re.search(r'action\s*:\s*(["\'])(.+?)\1', chunk)
        if not a:
            continue
        n = _re.search(r'name\s*:\s*(["\'])(.+?)\1', chunk)
        nid = _re.search(r'needsId\s*:\s*(true|false)', chunk)
        items.append({
            'action': a.group(2),
            'name': _strip_numbering(n.group(2) if n else a.group(2)),
            'needs_id': bool(nid and nid.group(1) == 'true'),
        })
    return items

def parse_main_menu_options(js_text: str) -> list:
    """Пункты главного меню из реестра mainMenuOptions: [{'action','name'}, ...]."""
    body = _array_body(js_text, 'mainMenuOptions')
    if body is None:
        return []
    items = []
    for chunk in _split_top_level_objects(body):
        a = _re.search(r'action\s*:\s*(["\'])(.+?)\1', chunk)
        if not a:
            continue
        n = _re.search(r'name\s*:\s*(["\'])(.+?)\1', chunk)
        items.append({'action': a.group(2), 'name': _strip_numbering(n.group(2) if n else a.group(2))})
    return items

def parse_license_types(js_text: str) -> list:
    """Типы лицензий из _GIVE_LIC_TYPES: [{'type': 1, 'name': 'Права'}, ...]."""
    body = _array_body(js_text, '_GIVE_LIC_TYPES')
    if body is None:
        return []
    items = []
    for chunk in _split_top_level_objects(body):
        t = _re.search(r'\btype\s*:\s*(\d+)', chunk)
        n = _re.search(r'name\s*:\s*(["\'])(.+?)\1', chunk)
        if t and n:
            items.append({'type': int(t.group(1)), 'name': n.group(2).strip()})
    return items

def parse_menu_groups(js_text: str) -> list:
    """
    Всё меню скрипта по разделам (пустые разделы пропускаются):
      main      — главное меню «ПРАВИТЕЛЬСТВО»  (mainMenuOptions)
      povsednev — меню «Повседневная»           (povsednevOptions; только у него работает таймер /c 60)
      lic       — выдача конкретной лицензии    (_GIVE_LIC_TYPES; action = 'lic_<тип>')
    Каждый пункт: {'action', 'name', 'needs_id', 'timer'}.
    """
    groups = []
    main = [{'action': it['action'], 'name': it['name'], 'needs_id': False, 'timer': False}
            for it in parse_main_menu_options(js_text)]
    if main:
        groups.append({'id': 'main', 'title': 'Главное меню', 'items': main})
    pov = [{'action': it['action'], 'name': it['name'], 'needs_id': it['needs_id'], 'timer': True}
           for it in parse_povsednev_options(js_text)]
    if pov:
        groups.append({'id': 'povsednev', 'title': 'Повседневная', 'items': pov})
    lic = [{'action': 'lic_%d' % it['type'], 'name': 'Выдать: ' + it['name'], 'needs_id': True, 'timer': False}
           for it in parse_license_types(js_text)]
    if lic:
        groups.append({'id': 'lic', 'title': 'Выдача лицензии', 'items': lic})
    return groups

def parse_loader_target(loader_text: str):
    """Из LoadXxx.js берёт папку и имя основного скрипта (const folder / const filename)."""
    f = _re.search(r"const\s+folder\s*=\s*['\"]([^'\"]+)['\"]", loader_text)
    n = _re.search(r"const\s+filename\s*=\s*['\"]([^'\"]+)['\"]", loader_text)
    return (f.group(1) if f else '', n.group(1) if n else '')


class InstallerAPI:
    def __init__(self):
        self._saved = load_settings()
        saved_path = self._saved.get('radmir_path', '')
        if saved_path and Path(saved_path).exists():
            p = Path(saved_path)
            if (p / 'uiresources').exists() and (p / 'models').exists():
                self.radmir_path = p
            else:
                self.radmir_path = None
        else:
            self.radmir_path = None
        self._window = None

    def _set_status(self, eid, text, cls):
        if self._window:
            self._window.evaluate_js(
                f'document.getElementById("{eid}").textContent="{text}";'
                f'document.getElementById("{eid}").className="{cls}";'
            )

    def _notify(self, ok: bool):
        if self._window:
            self._window.evaluate_js(f'setGlobalStatus("{"ok" if ok else "err"}")')

    def set_pause(self, paused):
        """Вызывается из UI (кнопка паузы). Установка встаёт на паузу при следующем этапе/файле."""
        _PAUSE[0] = bool(paused)
        return _PAUSE[0]

    def _progress(self, pct, text=''):
        """Реальный прогресс для полоски в UI (0-100). Сбой отрисовки не должен ломать установку."""
        _t_pause = time.time()
        while _PAUSE[0] and time.time() - _t_pause < 1800:   # защита: через 30 мин пауза снимается сама
            time.sleep(0.1)
        try:
            if self._window:
                self._window.evaluate_js(f'progSet({int(pct)},{json.dumps(text, ensure_ascii=False)},{_NET_BYTES[0]})')
        except Exception:
            pass

    def _check_dirs(self):
        if not self.radmir_path: return False
        return ((self.radmir_path / "uiresources").exists() and
                (self.radmir_path / "models").exists())

    @staticmethod
    def _obfuscate(code):
        nl = chr(10)
        code = '(function(){' + nl + code + nl + '})();'
        codes = [ord(c) for c in code]
        n = len(codes)
        p1, p2, p3 = codes[:n//3], codes[n//3:(n*2)//3], codes[(n*2)//3:]
        def rnd(): return '_0x'+''.join(random.choices(string.ascii_letters+string.digits, k=6))
        v1,v2,v3,v4,v6 = rnd(),rnd(),rnd(),rnd(),rnd()
        # Direct eval — видит переменные модуля index.js (Oe, Ao, sr, Mu и т.д.)
        return (f"(function(){{const {v1}=[{','.join(map(str,p1))}];"
                f"const {v2}=[{','.join(map(str,p2))}];"
                f"const {v3}=[{','.join(map(str,p3))}];"
                f"const {v4}=[...{v1},...{v2},...{v3}];"
                f"return eval("
                f"{v4}.map(function({v6}){{return String.fromCharCode({v6})}}).join(''))}})();")
                
    _MARK_S = "//\u200b\u200c\u200b"
    _MARK_E = "//\u200c\u200b\u200c"
    _LEGACY_S = "// === HASSLE LOAD BOT CODE START ==="
    _LEGACY_E = "// === HASSLE LOAD BOT CODE END ==="

    @classmethod
    def _has_code(cls, content: str) -> bool:
        return (cls._MARK_S in content) or (cls._LEGACY_S in content)

    @classmethod
    def _remove_markers(cls, content: str) -> str:
        for S, E in [(cls._MARK_S, cls._MARK_E), (cls._LEGACY_S, cls._LEGACY_E)]:
            si = content.find(S)
            if si != -1:
                ei = content.find(E, si + len(S))
                if ei != -1:
                    content = content[:si] + content[ei + len(E):]
                    break
        return content.rstrip() + '\n'

    def _index_js(self):
        if not self.radmir_path:
            return None
        p = self.radmir_path / "uiresources" / "assets" / "Index.js"
        return p if p.exists() else None

    # ── ahk.js + index.html ─────────────────────────────────────────────────
    def _index_html(self):
        if not self.radmir_path:
            return None
        p = self.radmir_path / "uiresources" / "index.html"
        return p if p.exists() else None

    @staticmethod
    def _read_keep_nl(p):
        with open(p, 'r', encoding='utf-8', newline='') as f:
            return f.read()

    def _ahk_js_path(self):
        if not self.radmir_path:
            return None
        return self.radmir_path / "uiresources" / "assets" / "ahk.js"

    @staticmethod
    def _html_remove_block(html: str) -> str:
        pat = re.compile(r'[ \t]*' + re.escape(AHK_HTML_MARK_S) + r'.*?' + re.escape(AHK_HTML_MARK_E) + r'[ \t]*(?:\r?\n)?', re.S)
        return pat.sub('', html)

    @staticmethod
    def _html_has_block(html: str) -> bool:
        return AHK_HTML_MARK_S in html and 'assets/ahk.js' in html

    @classmethod
    def _html_add_block(cls, html: str) -> str:
        """Прописывает ahk.js в index.html ПОСЛЕ скрипта index.js (иначе модуль выполнится раньше игры)."""
        html = cls._html_remove_block(html)
        nl = '\r\n' if '\r\n' in html else '\n'
        block = f'    {AHK_HTML_MARK_S}{nl}    {AHK_HTML_TAG}{nl}    {AHK_HTML_MARK_E}{nl}'
        m_head = re.search(r'</head\s*>', html, re.I)
        if not m_head:
            raise ValueError("В index.html не найден тег </head>")
        pos = m_head.start()
        m_idx = re.search(r'<script[^>]*\bsrc\s*=\s*["\'][^"\']*index\.js[^"\']*["\'][^>]*>\s*</script\s*>', html, re.I)
        if m_idx and m_idx.start() > pos:
            # скрипт игры стоит ниже </head> — ставим ahk.js сразу после него
            end = m_idx.end()
            nl_end = html.find('\n', end)
            end = len(html) if nl_end == -1 else nl_end + 1
            return html[:end] + block + html[end:]
        line_start = html.rfind('\n', 0, pos) + 1
        if html[line_start:pos].strip() == '':
            pos = line_start
        else:
            block = nl + block
        return html[:pos] + block + html[pos:]

    @staticmethod
    def _split_hud_patch(code: str):
        """Вырезает старый блок HUD-патча из загрузчика. Возвращает (был_ли_блок, код_без_него)."""
        si = code.find(AHK_HUD_PATCH_S)
        if si == -1:
            return False, code
        ei = code.find(AHK_HUD_PATCH_E, si)
        if ei == -1:
            _log_to_file('_split_hud_patch: найден старт блока HUD-патча, но нет конца — оставляю как есть')
            return False, code
        nl = code.find('\n', ei)
        tail = code[nl + 1:] if nl != -1 else ''
        return True, code[:si] + '// (патч компонента Hud вынесен в начало ahk.js)\n' + tail

    @staticmethod
    def _build_module_interfaces(ifaces: list):
        """Возвращает (js_список_интерфейсов, js_список_side-effect) для ahk.js.
        import() пишем литералами — путь резолвится относительно ahk.js (assets/)."""
        entries, side = [], []
        for iface in ifaces or []:
            name  = iface["name"]
            files = list(iface.get("files", []))
            deps  = list(iface.get("deps", []))  # нативные зависимости (css и т.п.): подключаются, но не скачиваются
            itype = iface.get("type", "interface")
            js_file = next((f for f in files if f.endswith(".js")), files[0] if files else None)
            if not js_file:
                continue
            all_files = files + deps
            imp = json.dumps("./" + js_file)
            if itype == "sideEffect":
                side.append(f'  {{ load: () => import({imp}), files: {json.dumps(all_files)} }},')
                print(f'[Installer] "{name}" -> side-effect импорт')
                continue
            if name in NATIVE_INTERFACE_NAMES:
                print(f'[Installer] [!] Пропускаю "{name}" — совпадает с нативным интерфейсом игры')
                continue
            opts = {"hideHud": bool(iface.get("hideHud")), "hideChat": bool(iface.get("hideChat"))}
            if iface.get("hud"):
                opts["hud"] = True
            if iface.get("style"):
                opts["style"] = str(iface["style"])
            entries.append(f'  {{ name: {json.dumps(name)}, load: () => import({imp}), files: {json.dumps(all_files)}, options: {json.dumps(opts)} }},')
        return "\n".join(entries), "\n".join(side)

    def _build_ahk_module(self, ifaces: list, obf: str, with_hud: bool) -> str:
        entries, side = self._build_module_interfaces(ifaces)
        core = AHK_MODULE_CORE.replace('%%IFACES%%', entries).replace('%%SIDE_EFFECTS%%', side)
        parts = [self._MARK_S, core]
        if with_hud:
            parts.append(AHK_MODULE_HUD)
        parts += ['// ── AHK loader ──', obf, self._MARK_E]
        return ("\n".join(parts)).replace('\r\n', '\n').replace('\r', '\n').rstrip() + '\n'

    def _remove_legacy_from_index_js(self) -> bool:
        """Убирает старый блок AHK из конца Index.js (прошлые версии установщика). True — файл изменён."""
        idx = self._index_js()
        if not idx:
            return False
        content = idx.read_text(encoding='utf-8')
        if not self._has_code(content):
            return False
        with open(idx, 'w', encoding='utf-8', newline='\n') as f:
            f.write(self._remove_markers(content).replace('\r\n', '\n'))
        return True

    def _migrate_legacy(self):
        idx = self._index_js()
        if not idx:
            return
        try:
            content = idx.read_text(encoding='utf-8')
            if self._LEGACY_S not in content:
                return
            si = content.find(self._LEGACY_S)
            ei = content.find(self._LEGACY_E, si + len(self._LEGACY_S))
            if si == -1 or ei == -1:
                return
            inner = content[si + len(self._LEGACY_S): ei]
            clean = content[:si] + content[ei + len(self._LEGACY_E):]
            new_content = (
                clean.rstrip() + '\n'
                + self._MARK_S + '\n'
                + inner.strip('\n') + '\n'
                + self._MARK_E + '\n'
            )
            new_content = new_content.replace('\r\n', '\n').replace('\r', '\n').rstrip() + '\n'
            with open(idx, 'w', encoding='utf-8', newline='\n') as f:
                f.write(new_content)
        except Exception:
            pass

    def _is_installed(self) -> bool:
        installed = False
        try:
            html_p, ahk_p = self._index_html(), self._ahk_js_path()
            if html_p and ahk_p and ahk_p.exists():
                installed = self._html_has_block(html_p.read_text(encoding='utf-8'))
            if not installed:
                idx = self._index_js()   # старая установка (код в конце Index.js) — тоже «установлен»
                if idx:
                    installed = self._has_code(idx.read_text(encoding='utf-8'))
        except Exception:
            installed = False
        return installed

    def get_access(self) -> dict:
        """Для боковой панели: какие фракции открыты этому ПК. Закрытые рисуются красными с плашкой «НЕТ ДОСТУПА»."""
        return {"hwid": get_hwid(), "checked": _ACCESS_SCOPES is not None, "depts": access_depts()}

    def _dept_denied(self, department):
        """None — можно; иначе готовый ответ {ok: False, message} (и окно с причиной). Страховка на случай
        обхода интерфейса: закрытую фракцию нельзя вставить, даже вызвав метод напрямую."""
        if _ACCESS_SCOPES is None:          # проверки не было (запуск не через main) — не блокируем
            return None
        dept = department or load_settings().get('department', 'mvd')
        if dept not in _ACCESS_DEPTS or dept in _ACCESS_SCOPES:
            return None
        msg = f"Нет доступа к AHK «{_DEPT_TITLES.get(dept, dept)}». Напишите создателю, чтобы его выдали."
        try:
            ctypes.windll.user32.MessageBoxW(0, msg, "AHK Installer - Нет доступа", 0x10 | 0x40000)
        except Exception:
            pass
        return {"ok": False, "message": msg}

    def check_files(self) -> dict:
        files = bool(self._check_dirs() and self._index_html())
        return {"files": files, "installed": bool(files and self._is_installed())}

    def get_saved_settings(self) -> dict:
        self._migrate_legacy()
        result = dict(self._saved)
        result['path_valid'] = self.radmir_path is not None
        result['radmir_path'] = str(self.radmir_path) if self.radmir_path else ''
        try:
            _h2 = self._hassle2_normalize_root(load_settings().get('hassle2_path', ''))
            result['hassle2_path'] = str(_h2) if _h2 else ''
            result['hassle2_installed'] = bool(_h2 and (_h2 / 'HassleOnline' / 'Content' / 'Paks' / (HASSLE2_PAK_NAME + '.pak')).exists())
        except Exception:
            result['hassle2_path'] = ''
            result['hassle2_installed'] = False
        installed = self._is_installed()
        result['code_installed'] = installed
        return result


    def get_radial_assets(self):
        out = {}
        try:
            import base64
            folder = self._ahk_js_path().parent
            for n in ('radial', 'wide_radial', 'option_active', 'option_hover', 'layer_option_hover', 'favorite_disable'):
                found = list(folder.glob(n + '.svg')) or list(folder.glob(n + '-*.svg'))
                if found:
                    out[n + '.svg'] = 'data:image/svg+xml;base64,' + base64.b64encode(found[0].read_bytes()).decode()
        except Exception:
            pass
        return out

    def get_radial(self, department: str = 'mvd'):
        return radial_for(department)

    def save_radial(self, cfg, department: str = 'mvd'):
        if department not in _RADIAL_DEPTS:
            return False
        by_dept = load_settings().get('radial_by_dept')
        by_dept = dict(by_dept) if isinstance(by_dept, dict) else {}
        by_dept[department] = cfg
        save_settings({'radial_by_dept': by_dept})
        return True

    def get_menu_items(self, department: str = 'pravo') -> dict:
        """
        Пункты меню «Повседневная» для выбранной структуры — читаются прямо из
        её основного скрипта на GitHub (povsednevOptions), поэтому список биндов
        в установщике всегда совпадает с тем, что реально есть в pravo.js.
        Возвращает {'ok': bool, 'items': [...плоский список...], 'groups': [{'id','title','items'}], 'error': str}.
        """
        if department == 'gang':
            # У Банды пункты меню не биндятся (меню открывается одной кнопкой)
            return {'ok': True, 'items': [], 'groups': [], 'error': ''}
        loaders = {
            'fsb': FSB_AHK_URL, 'fsin': FSIN_AHK_URL,
            'pravo': PRAVO_AHK_URL, 'mvd': AHK_URL,
        }
        dept = department if department in loaders else 'mvd'
        if dept in _MENU_CACHE:
            return _MENU_CACHE[dept]
        try:
            loader_url = loaders[dept]
            ts = int(time.time())
            lt = requests.get(f"{loader_url}?_={ts}", timeout=15)
            lt.raise_for_status()
            _folder, filename = parse_loader_target(lt.text)
            if not filename:
                return {'ok': False, 'items': [], 'error': 'В загрузчике не найден filename'}
            script_url = loader_url.rsplit('/', 1)[0] + '/' + _quote(filename)
            st = requests.get(f"{script_url}?_={ts}", timeout=20)
            st.raise_for_status()
            groups = parse_menu_groups(st.text)
            if not groups:
                return {'ok': False, 'items': [], 'groups': [], 'error': 'пункты меню не найдены в ' + filename}
            # items — плоский список всех пунктов (для старого index.html), groups — по разделам
            flat = [it for g in groups for it in g['items']]
            result = {'ok': True, 'items': flat, 'groups': groups, 'error': ''}
            _MENU_CACHE[dept] = result
            return result
        except Exception as e:
            return {'ok': False, 'items': [], 'error': str(e)}

    @staticmethod
    def _fetch_custom_interfaces(department: str = 'mvd') -> list:
        import re, json, traceback
        if department == 'gang':
            return []   # у Банды своих кастом-интерфейсов нет — только gang.js
        intload_url = _intload_url(department)
        try:
            print(f'[Installer] Загружаю IntLoad.js: {intload_url}')
            resp = requests.get(intload_url, timeout=15)
            resp.raise_for_status()
            print(f'[Installer] HTTP {resp.status_code}, длина {len(resp.text)} байт')
            text = resp.text
            m = re.search(r'window\._duranCustomInterfaces\s*=\s*(\[)', text)
            if not m:
                print('[Installer] _duranCustomInterfaces не найден в IntLoad.js')
                _log_to_file('_fetch_custom_interfaces: _duranCustomInterfaces НЕ НАЙДЕН')
                return []
            start = m.start(1)
            depth, i = 0, start
            while i < len(text):
                if text[i] == '[':   depth += 1
                elif text[i] == ']':
                    depth -= 1
                    if depth == 0: break
                i += 1
            raw = text[start:i + 1]
            print(f'[Installer] Найден массив: {raw[:120]}')
            raw = re.sub(r',\s*([}\]])', r'\1', raw)
            raw = re.sub(r'([{,]\s*)([a-zA-Z_\$][a-zA-Z0-9_\$]*)\s*:', r'\1"\2":', raw)
            result = json.loads(raw)
            print(f'[Installer] Распарсено интерфейсов: '
                  f'{[r["name"] + ":" + r.get("type", "interface") for r in result]}')
            _log_to_file(f'_fetch_custom_interfaces OK: {[r["name"] + ":" + r.get("type", "interface") for r in result]}')
            return result
        except Exception as e:
            print(f'[Installer] Не удалось загрузить IntLoad.js: {e}')
            _log_to_file(f'_fetch_custom_interfaces ИСКЛЮЧЕНИЕ: {e}\n{traceback.format_exc()}')
            return []

    @staticmethod
    def _detect_var_names(content: str) -> tuple:
        """
        Определяет актуальные имена переменных словарей компонентов в Index.js.

        dd_var — словарь ленивых импортов:  VAR={Preloader:bd,FirstPersonConfig:f(()=>d(()=>import(...)))...}
        fd_var — словарь конфигов:          VAR={FirstPersonConfig:{open:{status:!1},show:!0,options:{}}...}

        Способы поиска (по очереди, берём первый сработавший):
          1) прямой паттерн  VAR={Preloader:  /  VAR={FirstPersonConfig:{open:
          2) по ключу FirstPersonConfig: берём ближайшее VAR={ слева от него
             (работает, даже если первым ключом стал не Preloader)
          3) по использованию в App: components:VAR,data(){return{TOAST_LAYER_ID  (dd)
                                     components:VAR,developmentMode               (fd)
        Возвращает (dd_var, fd_var). Фоллбэк: PC_DD_VAR_FALLBACK / PC_FD_VAR_FALLBACK.
        """
        import re
        ident = r'[A-Za-z_$][A-Za-z0-9_$]*'

        def _walk_back(pos):
            # ближайшее "VAR={" левее позиции pos (не дальше 400 символов)
            seg = content[max(0, pos - 400):pos]
            hits = list(re.finditer(r'(' + ident + r')\s*=\s*\{', seg))
            return hits[-1].group(1) if hits else None

        def _components_used(var):
            return bool(var) and bool(re.search(r'components\s*:\s*' + re.escape(var) + r'\s*[,}]', content))

        # ── dd_var ──
        dd_var, how = None, ''
        m = re.search(r'(' + ident + r')\s*=\s*\{Preloader\s*:', content)
        if m:
            dd_var, how = m.group(1), 'Preloader:'
        if not dd_var:
            m = re.search(r'FirstPersonConfig\s*:\s*' + ident + r'\(\(\)\s*=>\s*' + ident + r'\(\(\)\s*=>\s*import\(', content)
            if m:
                dd_var, how = _walk_back(m.start()), 'FirstPersonConfig:f(()=>d(()=>import'
        if not dd_var:
            m = re.search(r'components\s*:\s*(' + ident + r')\s*,\s*data\(\)\s*\{\s*return\s*\{\s*TOAST_LAYER_ID', content)
            if m:
                dd_var, how = m.group(1), 'components:VAR,data(){return{TOAST_LAYER_ID'
        if dd_var:
            _log_to_file(f'_detect_var_names: dd_var="{dd_var}" (найден по {how}; components:{dd_var} в App: {_components_used(dd_var)})')
        else:
            dd_var = PC_DD_VAR_FALLBACK
            _log_to_file(f'_detect_var_names: dd_var не найден, используем fallback "{dd_var}"')

        # ── fd_var ──
        fd_var, how = None, ''
        m = re.search(r'(' + ident + r')\s*=\s*\{FirstPersonConfig\s*:\s*\{open\s*:', content)
        if m:
            fd_var, how = m.group(1), 'FirstPersonConfig:{open:'
        if not fd_var:
            m = re.search(r'FirstPersonConfig\s*:\s*\{\s*open\s*:\s*\{\s*status\s*:', content)
            if m:
                fd_var, how = _walk_back(m.start()), 'walk-back от FirstPersonConfig:{open:'
        if not fd_var:
            m = re.search(r'components\s*:\s*(' + ident + r')\s*,\s*developmentMode', content)
            if m:
                fd_var, how = m.group(1), 'components:VAR,developmentMode'
        if fd_var:
            _log_to_file(f'_detect_var_names: fd_var="{fd_var}" (найден по {how}; components:{fd_var} в App: {_components_used(fd_var)})')
        else:
            fd_var = PC_FD_VAR_FALLBACK
            _log_to_file(f'_detect_var_names: fd_var не найден, используем fallback "{fd_var}"')

        if dd_var == fd_var:
            _log_to_file(f'_detect_var_names: ВНИМАНИЕ dd_var == fd_var == "{dd_var}" — детект неверный, берём фоллбэки')
            dd_var, fd_var = PC_DD_VAR_FALLBACK, PC_FD_VAR_FALLBACK
        return dd_var, fd_var

    @staticmethod
    def _detect_loader_names(content: str) -> tuple:
        """
        Определяет буквы хелперов, которыми Index.js оборачивает ленивые компоненты:
            FirstPersonConfig:f(()=>d(()=>import("./FirstPersonConfig.js"),[...],import.meta.url))
        f = defineAsyncComponent, d = preload-хелпер. Эти буквы тоже меняются между сборками,
        а сгенерированный блок вставляется в конец Index.js (тот же модуль), где они видны по имени.
        Возвращает (f_name, d_name). Фоллбэк: LOADER_F_FALLBACK / LOADER_D_FALLBACK.
        """
        import re
        ident = r'[A-Za-z_$][A-Za-z0-9_$]*'
        pat_key = r'FirstPersonConfig\s*:\s*(' + ident + r')\(\(\)\s*=>\s*(' + ident + r')\(\(\)\s*=>\s*import\('
        pat_any = r'[:,]\s*(' + ident + r')\(\(\)\s*=>\s*(' + ident + r')\(\(\)\s*=>\s*import\(\s*["\']\./'
        for pat, how in ((pat_key, 'FirstPersonConfig'), (pat_any, 'первый ленивый компонент')):
            m = re.search(pat, content)
            if m:
                f_name, d_name = m.group(1), m.group(2)
                _log_to_file(f'_detect_loader_names: f="{f_name}", d="{d_name}" (по {how})')
                return f_name, d_name
        _log_to_file(f'_detect_loader_names: не найдено, фоллбэк f="{LOADER_F_FALLBACK}", d="{LOADER_D_FALLBACK}"')
        return LOADER_F_FALLBACK, LOADER_D_FALLBACK

    @staticmethod
    def _names_look_valid(content: str, dd_var: str, fd_var: str, f_name: str, d_name: str) -> bool:
        """
        Проверяет, что найденные буквы реально существуют в Index.js и играют свои роли:
          • components:dd_var и components:fd_var используются в App (это и есть реестр движка);
          • dd_var != fd_var;
          • f и d определены в модуле (function f( / const f= / ,f= ).
        Если проверка не прошла — буквы использовать нельзя.
        """
        import re
        if not (dd_var and fd_var and f_name and d_name) or dd_var == fd_var:
            return False
        def used_in_app(v):
            return bool(re.search(r'components\s*:\s*' + re.escape(v) + r'\s*[,}]', content))
        def defined(n):
            e = re.escape(n)
            return bool(re.search(
                r'(?<![\w$.])(?:function\s+' + e + r'\s*\(|(?:const|let|var)\s+' + e + r'\s*=|[,;{}]\s*' + e + r'\s*=(?!=))',
                content))
        return used_in_app(dd_var) and used_in_app(fd_var) and defined(f_name) and defined(d_name)

    @classmethod
    def _resolve_loader_names(cls, content: str, fb_dd: str, fb_fd: str) -> tuple:
        """
        Итог: (dd_var, fd_var, f_name, d_name, ok, note).
        Сначала автодетект по Index.js; если буквы не проходят проверку — пробуем фоллбэки;
        если не проходят и они — ok=False (блок регистрации НЕ вставляем, чтобы не гадать вслепую).
        """
        dd, fd = cls._detect_var_names(content)
        f_name, d_name = cls._detect_loader_names(content)
        if cls._names_look_valid(content, dd, fd, f_name, d_name):
            return dd, fd, f_name, d_name, True, 'автодетект'
        _log_to_file(f'_resolve_loader_names: автодетект не прошёл проверку ({dd}/{fd}/{f_name}/{d_name}), пробую фоллбэки')
        if cls._names_look_valid(content, fb_dd, fb_fd, LOADER_F_FALLBACK, LOADER_D_FALLBACK):
            return fb_dd, fb_fd, LOADER_F_FALLBACK, LOADER_D_FALLBACK, True, 'фоллбэк'
        _log_to_file('_resolve_loader_names: ни автодетект, ни фоллбэк не прошли проверку — интерфейсы не регистрируем')
        return dd, fd, f_name, d_name, False, 'не удалось определить буквы'

    # ── Буквы Vue-helper-ов в экспортах Index.js ────────────────────────────────
    # Загрузчики интерфейсов импортируют helper-ы Vue из ./index.js по минифицированным
    # именам экспорта (o as openBlock, i as renderList ...). Эти буквы меняются при каждой
    # сборке игры — после обновления игры загрузчики молча ломались. Находим helper-ы по
    # сигнатурам их кода (внутренности Vue не меняются), а букву берём из export{...}.
    _VUE_HELPER_PATTERNS = {
        'Fragment':           r'([\w$]+)\s*=\s*Symbol\.for\("v-fgt"\)',
        'openBlock':          r'function\s+([\w$]+)\(e=!1\)\{[\w$]+\.push\([\w$]+=e\?null:\[\]\)\}',
        'createElementBlock': (r'function\s+([\w$]+)\(e,t,n,o,r,i\)\{return [\w$]+\([\w$]+\(e,t,n,o,r,i,!0\)\)\}function\s+[\w$]+\(e,t,n,o,r\)\{return [\w$]+\([\w$]+\(e,t,n,o,r,!0\)\)\}',
                                        r'function\s+(?P<n>[\w$]+)\((?P<a1>[\w$]+),(?P<a2>[\w$]+),(?P<a3>[\w$]+),(?P<a4>[\w$]+),(?P<a5>[\w$]+),(?P<a6>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=a1),(?P=a2),(?P=a3),(?P=a4),(?P=a5),(?P=a6),!0\)\)\}function\s+[\w$]+\((?P<b1>[\w$]+),(?P<b2>[\w$]+),(?P<b3>[\w$]+),(?P<b4>[\w$]+),(?P<b5>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=b1),(?P=b2),(?P=b3),(?P=b4),(?P=b5),!0\)\)\}'),
        'createBlock':        (r'function\s+[\w$]+\(e,t,n,o,r,i\)\{return [\w$]+\([\w$]+\(e,t,n,o,r,i,!0\)\)\}function\s+([\w$]+)\(e,t,n,o,r\)\{return [\w$]+\([\w$]+\(e,t,n,o,r,!0\)\)\}',
                                        r'function\s+[\w$]+\((?P<a1>[\w$]+),(?P<a2>[\w$]+),(?P<a3>[\w$]+),(?P<a4>[\w$]+),(?P<a5>[\w$]+),(?P<a6>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=a1),(?P=a2),(?P=a3),(?P=a4),(?P=a5),(?P=a6),!0\)\)\}function\s+(?P<n>[\w$]+)\((?P<b1>[\w$]+),(?P<b2>[\w$]+),(?P<b3>[\w$]+),(?P<b4>[\w$]+),(?P<b5>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=b1),(?P=b2),(?P=b3),(?P=b4),(?P=b5),!0\)\)\}'),
        'createBaseVNode':    (r'function\s+[\w$]+\(e,t,n,o,r,i\)\{return [\w$]+\(([\w$]+)\(e,t,n,o,r,i,!0\)\)\}function\s+[\w$]+\(e,t,n,o,r\)',
                                        r'function\s+[\w$]+\((?P<a1>[\w$]+),(?P<a2>[\w$]+),(?P<a3>[\w$]+),(?P<a4>[\w$]+),(?P<a5>[\w$]+),(?P<a6>[\w$]+)\)\{return [\w$]+\((?P<n>[\w$]+)\((?P=a1),(?P=a2),(?P=a3),(?P=a4),(?P=a5),(?P=a6),!0\)\)\}function\s+[\w$]+\((?P<b1>[\w$]+),(?P<b2>[\w$]+),(?P<b3>[\w$]+),(?P<b4>[\w$]+),(?P<b5>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=b1),(?P=b2),(?P=b3),(?P=b4),(?P=b5),!0\)\)\}'),
        'createVNode':        (r'function\s+[\w$]+\(e,t,n,o,r,i\)\{return [\w$]+\([\w$]+\(e,t,n,o,r,i,!0\)\)\}function\s+[\w$]+\(e,t,n,o,r\)\{return [\w$]+\(([\w$]+)\(e,t,n,o,r,!0\)\)\}',
                                        r'function\s+[\w$]+\((?P<a1>[\w$]+),(?P<a2>[\w$]+),(?P<a3>[\w$]+),(?P<a4>[\w$]+),(?P<a5>[\w$]+),(?P<a6>[\w$]+)\)\{return [\w$]+\([\w$]+\((?P=a1),(?P=a2),(?P=a3),(?P=a4),(?P=a5),(?P=a6),!0\)\)\}function\s+[\w$]+\((?P<b1>[\w$]+),(?P<b2>[\w$]+),(?P<b3>[\w$]+),(?P<b4>[\w$]+),(?P<b5>[\w$]+)\)\{return [\w$]+\((?P<n>[\w$]+)\((?P=b1),(?P=b2),(?P=b3),(?P=b4),(?P=b5),!0\)\)\}'),
        'createTextVNode':    r'function\s+([\w$]+)\(e=" ",t=0\)\{return [\w$]+\([\w$]+,null,e,t\)\}',
        'createCommentVNode': r'function\s+([\w$]+)\(e="",t=!1\)\{return t\?\([\w$]+\(\),[\w$]+\([\w$]+,null,e\)\):[\w$]+\([\w$]+,null,e\)\}',
        'toDisplayString':    r'([\w$]+)\s*=\s*e=>[\w$]+\(e\)\?e:e==null\?"":',
        'normalizeClass':     r'function\s+([\w$]+)\(e\)\{let t="";if\([\w$]+\(e\)\)t=e;else if',
        'normalizeStyle':     r'function\s+([\w$]+)\(e\)\{if\([\w$]+\(e\)\)\{const t=\{\};for\(let n=0;n<e\.length;n\+\+\)',
        '_export_sfc':        (r'([\w$]+)\s*=\s*\(e,t\)=>\{const n=e\.__vccOpts\|\|e;for\(const\[o,r\]of t\)n\[o\]=r;return n\}',
                                        r'(?P<n>[\w$]+)\s*=\s*\((?P<a>[\w$]+),(?P<b>[\w$]+)\)=>\{const (?P<c>[\w$]+)=(?P=a)\.__vccOpts\|\|(?P=a);for\(const\[(?P<k>[\w$]+),(?P<v>[\w$]+)\]of (?P=b)\)(?P=c)\[(?P=k)\]=(?P=v);return (?P=c)\}'),
        'resolveComponent':   r'function\s+([\w$]+)\(e,t\)\{return [\w$]+\([\w$]+,e,!0,t\)\|\|e\}',
        'withCtx':            r'function\s+([\w$]+)\(e,t=[\w$]+,n\)\{if\(!t\|\|e\._n\)return e;',
        'renderList':         (r'function\s+([\w$]+)\(e,t,n,o\)\{let r;const i=n&&n\[o\];',
                                        r'function\s+(?P<n>[\w$]+)\((?P<a>[\w$]+),(?P<b>[\w$]+),(?P<c>[\w$]+),(?P<d>[\w$]+)\)\{let [\w$]+;const [\w$]+=(?P=c)&&(?P=c)\[(?P=d)\];'),
        'renderSlot':         (r'function\s+([\w$]+)\(e,t,n=\{\},o,r\)\{',
                                        r'function\s+(?P<n>[\w$]+)\([\w$]+,[\w$]+,[\w$]+=\{\},[\w$]+,[\w$]+\)\{'),
        'withDirectives':     r'function\s+([\w$]+)\(e,t\)\{(?:const|let) n=[\w$]+;if\(n===null\)return e;',
        'vModelText':         r'([\w$]+)\s*=\s*\{created\(e,\{modifiers:\{lazy:t,trim:n,number:o\}\}',
        'vShow':              r'([\w$]+)\s*=\s*\{beforeMount\(e,\{value:t\},\{transition:n\}\)',
        'Transition':         r'([\w$]+)\.displayName="Transition"',
    }

    @classmethod
    def _detect_vue_aliases(cls, content: str) -> dict:
        """
        Возвращает {имя_helper'а: буква_экспорта} для текущей сборки Index.js,
        например {'renderList': 'q', 'openBlock': 'o', ...}. Что не нашлось — в словаре нет
        (такой импорт в загрузчике остаётся как есть).
        """
        import re
        m = re.search(r'export\s*\{([^{}]*)\}\s*;?\s*$', content.rstrip(), re.S)
        if not m:
            _log_to_file('_detect_vue_aliases: блок export{...} в конце Index.js не найден')
            return {}
        local_to_alias = {}
        for it in m.group(1).split(','):
            it = it.strip()
            if not it:
                continue
            loc, _, alias = it.partition(' as ')
            local_to_alias[loc.strip()] = (alias or loc).strip()
        res = {}
        for name, pat in cls._VUE_HELPER_PATTERNS.items():
            # pat — один шаблон или кортеж шаблонов (по порядку): сначала точный (как в сборке Radmir),
            # потом общий — в другой сборке (HASSLE 2) минификатор называет аргументы функций иначе.
            alias = None
            for p in (pat if isinstance(pat, (tuple, list)) else (pat,)):
                mm = re.search(p, content)
                if not mm:
                    continue
                gi = mm.re.groupindex
                alias = local_to_alias.get(mm.group('n') if 'n' in gi else mm.group(1))
                if alias:
                    break
            if alias:
                res[name] = alias
        # createElementVNode — синоним createBaseVNode
        if 'createBaseVNode' in res:
            res['createElementVNode'] = res['createBaseVNode']
        _log_to_file(f'_detect_vue_aliases: найдено {len(res)} helper-ов: {res}')
        return res

    @staticmethod
    def _patch_loader_imports(text: str, aliases: dict) -> tuple:
        """
        Переписывает  import{o as openBlock,i as renderList,...}from"./index.js"  в тексте загрузчика,
        подставляя актуальные буквы экспорта. Возвращает (новый_текст, [список_замен]).
        """
        import re
        changes = []
        def repl(m):
            parts = []
            for it in m.group(1).split(','):
                it = it.strip()
                if not it:
                    continue
                if ' as ' in it:
                    a, n = [x.strip() for x in it.split(' as ', 1)]
                    cur = aliases.get(n)
                    if cur and cur != a:
                        changes.append(f'{n}: {a} -> {cur}')
                        a = cur
                    parts.append(f'{a} as {n}')
                else:
                    parts.append(it)
            return 'import{' + ','.join(parts) + '}from"./index.js"'
        new = re.sub(r'import\s*\{([^{}]*)\}\s*from\s*["\']\./index\.js["\']', repl, text)
        return new, changes

    @staticmethod
    def _build_interfaces_block(ifaces: list, dd_var: str = PC_DD_VAR_FALLBACK, fd_var: str = PC_FD_VAR_FALLBACK,
                                f_name: str = LOADER_F_FALLBACK, d_name: str = LOADER_D_FALLBACK) -> str:
        if not ifaces:
            return ""
        native_names = {
            "ScreenNotification", "Menu", "Hud", "Dialog", "InventoryNew",
            "Console", "BattlePassWelcome", "BlackMarket", "FullScreenPreloader",
        }
        dd_parts, fd_parts, side_effects = [], [], []
        for iface in ifaces:
            name      = iface["name"]
            files     = iface["files"]
            deps      = iface.get("deps", [])  # нативные зависимости: включаются в d(), но НЕ скачиваются
            itype     = iface.get("type", "interface")
            js_file   = next((f for f in files if f.endswith(".js")), files[0])
            files_js  = "[" + ",".join(f'"{f}"' for f in list(files) + list(deps)) + "]"
            if itype == "sideEffect":
                side_effects.append(
                    f'{d_name}(()=>import("./{js_file}"),{files_js},import.meta.url);'
                )
                print(f'[Installer] "{name}" -> side-effect импорт')
                continue
            if name in native_names:
                print(f'[Installer] [!] Пропускаю "{name}" — совпадает с нативным интерфейсом игры')
                continue
            hide_hud  = "!0" if iface.get("hideHud")  else "!1"
            hide_chat = "!0" if iface.get("hideChat") else "!1"
            hud_flag  = iface.get("hud", False)
            style_val = iface.get("style", "")
            dd_parts.append(
                f'{name}:{f_name}(()=>{d_name}(()=>import("./{js_file}"),{files_js},import.meta.url))'
            )
            opts_list = [f"hideHud:{hide_hud}", f"hideChat:{hide_chat}"]
            if hud_flag:
                opts_list.append("hud:!0")
            if style_val:
                opts_list.append(f'style:"{style_val}"')
            opts_str = ",".join(opts_list)
            fd_parts.append(
                f'{name}:{{open:{{status:!1}},show:!0,options:{{{opts_str}}}}}'
            )
        # Каждый кусок обёрнут в try/catch: если буквы вдруг неверные, ошибка уйдёт в консоль,
        # а код АХК ниже по файлу всё равно выполнится (раньше ReferenceError ронял весь хвост Index.js).
        def _safe(code, label):
            return 'try{' + code + '}catch(_e){console.error("[AHK] ' + label + ':",_e)}'
        parts = []
        if dd_parts:
            parts.append(_safe(f'Object.assign({dd_var},{{{",".join(dd_parts)}}});', 'регистрация интерфейсов (импорты)'))
        if fd_parts:
            parts.append(_safe(f'Object.assign({fd_var},{{{",".join(fd_parts)}}});', 'регистрация интерфейсов (конфиги)'))
        for se in side_effects:
            parts.append(_safe(se, 'side-effect импорт'))
        return "".join(parts)

    def _deploy_custom_ui_files(self, ifaces: list, department: str = 'mvd', assets_dir=None, index_text=None, prog=(12, 70)):
        # assets_dir / index_text нужны для HASSLE 2: там нет папки uiresources, файлы
        # складываются во временную папку, а буквы Vue-хелперов берутся из index.js из pak.
        if assets_dir is None:
            if not self.radmir_path:
                return
            assets_dir = self.radmir_path / "uiresources" / "assets"
        if not assets_dir.exists():
            return
        deploy_ui_url = _deploy_ui_url(department)
        all_files = [f for iface in ifaces for f in iface.get("files", [])]
        kind = "загрузчик" if USE_LOADERS else "файл"
        # Буквы Vue-helper-ов (openBlock, renderList ...) в экспортах Index.js меняются при каждой
        # сборке игры. Определяем их один раз и подставляем в import{...}from"./index.js" загрузчиков.
        vue_aliases = {}
        try:
            if index_text is not None:
                vue_aliases = self._detect_vue_aliases(self._remove_markers(index_text))
                print(f'[Installer] Vue-helper-ы index.js (из pak): найдено {len(vue_aliases)}')
            _idx = assets_dir / "Index.js"
            if index_text is None and _idx.exists():
                _idx_clean = self._remove_markers(_idx.read_text(encoding='utf-8'))
                vue_aliases = self._detect_vue_aliases(_idx_clean)
                print(f'[Installer] Vue-helper-ы Index.js: найдено {len(vue_aliases)}')
        except Exception as _e:
            _log_to_file(f'_deploy_custom_ui_files: не удалось определить буквы helper-ов ({_e!r})')
        _n_files = max(1, len(all_files))
        for _i, filename in enumerate(all_files):
            self._progress(prog[0] + (prog[1] - prog[0]) * _i / _n_files, f'Загрузка: {filename}')
            url = f"{deploy_ui_url}/{filename}"
            try:
                resp = requests.get(url, timeout=20)
                resp.raise_for_status()
                dest = assets_dir / filename
                content = resp.content
                if vue_aliases and filename.endswith(".js"):
                    try:
                        _txt, _chg = self._patch_loader_imports(content.decode('utf-8'), vue_aliases)
                        if _chg:
                            content = _txt.encode('utf-8')
                            print(f'[Installer] {filename}: исправлены буквы импорта ({"; ".join(_chg)})')
                            _log_to_file(f'{filename}: patched imports: {_chg}')
                    except Exception as _e:
                        _log_to_file(f'{filename}: не удалось поправить импорты ({_e!r})')
                dest.write_bytes(content)
                print(f'[Installer] Скопирован {kind} {filename} -> assets/')
            except Exception as e:
                print(f'[Installer] Не удалось скачать {kind} {filename}: {e}')

    def select_folder(self):
        r = self._window.create_file_dialog(webview.FOLDER_DIALOG, directory='/', allow_multiple=False)
        if not r or not len(r):
            return None
        chosen = Path(r[0])
        if chosen.name.upper() != "RADMIR CRMP":
            return {"error": "not_radmir"}
        self.radmir_path = chosen
        current = load_settings()
        current['radmir_path'] = str(self.radmir_path)
        save_settings(current)
        # сразу показываем, стоит ли AHK в выбранной папке
        if self._is_installed():
            self._set_status("st-code", "Установлен", "cr-val ok")
        else:
            self._set_status("st-code", "Не установлен", "cr-val muted")
        return {"ok": True, "path": str(self.radmir_path)}

    def save_profiles(self, profiles) -> bool:
        """Отдельные настройки каждой структуры (клавиши, снаряжение, бинды, позывной)."""
        if not isinstance(profiles, dict):
            return False
        save_settings({'profiles': profiles})
        return True

    def save_target(self, target: str) -> bool:
        """Запоминает выбранную цель вставки (pc/phone/hassle2) в settings.json."""
        if target not in ('pc', 'phone', 'hassle2'):
            return False
        self._saved['insert_target'] = target
        save_settings({'insert_target': target})
        return True

    def save_department(self, department: str) -> bool:
        """Сохраняет выбранную структуру (mvd/fsb/fsin/pravo/gang) в settings.json."""
        if department == 'fsb':    dept = 'fsb'
        elif department == 'fsin': dept = 'fsin'
        elif department == 'pravo':dept = 'pravo'
        elif department == 'gang': dept = 'gang'
        else:                      dept = 'mvd'
        save_settings({'department': dept})
        return True

    def insert_code(self, callsign, use_callsign, auto_password='', auto_grab=None, swap_enabled=True, swap_key='Alt+Q', eject_enabled=False, eject_key='Alt+U', menu_key='Alt+0', menu_hidden=None, menu_binds=None, menu_order=None, menu_timer=None, department='mvd', auto_reissue_lic=False, reissue_key='Alt+R', givelic_key=''):
        _deny = self._dept_denied(department)
        if _deny:
            return _deny
        result_event = threading.Event()
        result_data = {"ok": False, "message": "Неизвестная ошибка"}

        def run():
            import traceback, sys
            try:
                if not self._check_dirs():
                    result_data["message"] = "Папка RADMIR CRMP не выбрана или некорректна."
                    result_event.set()
                    self._notify(False)
                    return
                self._progress(4, 'Проверяю папку игры')
                ifaces = self._fetch_custom_interfaces(department)
                self._progress(12, 'Загружаю интерфейсы')
                self._deploy_custom_ui_files(ifaces, department, prog=(12, 68))
                self._progress(70, 'Загружаю AHK')
                
                if department == 'fsb':     loader_url = FSB_AHK_URL
                elif department == 'fsin':  loader_url = FSIN_AHK_URL
                elif department == 'pravo': loader_url = PRAVO_AHK_URL
                elif department == 'gang':  loader_url = GANG_AHK_URL
                else:                       loader_url = AHK_URL
                code = None
                for attempt in range(3):
                    try:
                        resp = requests.get(loader_url, timeout=15)
                        resp.raise_for_status()
                        code = resp.text.strip()
                        break
                    except Exception as e:
                        if attempt == 2:
                            raise Exception("Не удалось загрузить данные. Проверьте интернет-соединение.")
                        time.sleep(2)
                        
                if not code:
                    result_data["message"] = "Загруженные данные пусты."
                    result_event.set()
                    self._notify(False)
                    return
                code = code.replace('\r\n','\n').replace('\r','\n').strip()+'\n'
                self._progress(78, 'Собираю код')
            except Exception as e:
                result_data["message"] = str(e)
                traceback.print_exc(file=sys.stdout)
                result_event.set()
                self._notify(False)
                return

            # Для Правительства авто-тазер и авто-выброс не используются
            # (не переприсваиваем swap_enabled/eject_enabled — внутри вложенной run() это делает их локальными)
            _swap_on  = bool(swap_enabled)  and department != 'pravo'
            _eject_on = bool(eject_enabled) and department != 'pravo'
            # ── Авто-перевыдача лицензии (только для Правительства) ────────────────
            safe_reissue_key = str(reissue_key).replace('"', '').replace("'", '')[:30] if reissue_key else ''
            if auto_reissue_lic and department == 'pravo':
                code = code.replace('const AUTO_REISSUE_LIC = false;', 'const AUTO_REISSUE_LIC = true;')
            if department == 'pravo' and safe_reissue_key:
                code = code.replace('const REISSUE_KEY = "Alt+R";', f'const REISSUE_KEY = "{safe_reissue_key}";')
            # ── Хоткей быстрой выдачи лицензии (только для Правительства) ────────────
            safe_givelic_key = str(givelic_key).replace('"', '').replace("'", '')[:30] if givelic_key else ''
            if department == 'pravo' and safe_givelic_key:
                code = code.replace('const GIVELIC_KEY = "";', f'const GIVELIC_KEY = "{safe_givelic_key}";')
            # ── Флаг помощника лицензёра (только для Правительства) ──────────────────
            # true если хотя бы одна из функций помощника включена: авто-перевыдача или быстрая выдача
            _licensor_helper = (bool(auto_reissue_lic) or bool(safe_givelic_key)) and department == 'pravo'
            # LICENSOR_HELPER_ENABLED управляет только кнопкой «Выдать лицензию» (Быстрая выдача).
            # Авто-перевыдача живёт в отдельном флаге AUTO_REISSUE_LIC — не трогаем здесь.
            if bool(safe_givelic_key) and department == 'pravo':
                code = code.replace('const LICENSOR_HELPER_ENABLED = false;', 'const LICENSOR_HELPER_ENABLED = true;')

            code = code.replace('const HWID = "";',       f'const HWID = "{get_hwid()}";')
            safe_swap_key = str(swap_key).replace('"', '').replace("'", '')[:30] if swap_key else ''
            if not _swap_on or not safe_swap_key:
                code = code.replace('const SWAP_ENABLED = true;', 'const SWAP_ENABLED = false;')
                code = code.replace('const SWAP_KEY = "Alt+Q";', 'const SWAP_KEY = "";')
            else:
                code = code.replace('const SWAP_ENABLED = true;', 'const SWAP_ENABLED = true;')
                code = code.replace('const SWAP_KEY = "Alt+Q";', f'const SWAP_KEY = "{safe_swap_key}";')
            safe_eject_key = str(eject_key).replace('"', '').replace("'", '')[:30] if eject_key else ''
            if not _eject_on or not safe_eject_key:
                # дефолт уже false — ничего не меняем, просто очищаем ключ
                code = code.replace('const EJECT_KEY = "Alt+U";', 'const EJECT_KEY = "";')
            else:
                code = code.replace('const EJECT_ENABLED = false;', 'const EJECT_ENABLED = true;')
                code = code.replace('const EJECT_KEY = "Alt+U";', f'const EJECT_KEY = "{safe_eject_key}";')
            safe_menu_key = str(menu_key).replace('"', '').replace("'", '')[:30] if menu_key else ''
            code = code.replace('const MENU_KEY = "Alt+0";', f'const MENU_KEY = "{safe_menu_key}";')
            hidden_list = menu_hidden if isinstance(menu_hidden, list) else []
            hidden_json = json.dumps(hidden_list)
            code = code.replace('const MENU_HIDDEN_ITEMS = [];', f'const MENU_HIDDEN_ITEMS = {hidden_json};')
            binds_dict = {k: v for k, v in (menu_binds or {}).items() if v}
            binds_json = json.dumps(binds_dict, ensure_ascii=False)
            code = code.replace('const RADIAL_MENU = null;', 'const RADIAL_MENU = %s;' % json.dumps(radial_for(department), ensure_ascii=False))
            code = code.replace('const MENU_BINDS = {};', f'const MENU_BINDS = {binds_json};')
            order_list = menu_order if isinstance(menu_order, list) and menu_order else []
            order_json = json.dumps(order_list)
            code = code.replace('const MENU_ORDER = [];', f'const MENU_ORDER = {order_json};')
            timer_list = menu_timer if isinstance(menu_timer, list) and menu_timer else []
            timer_json = json.dumps(timer_list)
            code = code.replace('const MENU_TIMER_ITEMS = [];', f'const MENU_TIMER_ITEMS = {timer_json};')
            if use_callsign and callsign:
                code = code.replace('const CALLSIGN = "";', f'const CALLSIGN = "{callsign}";')
            if auto_password:
                code = code.replace('const AUTO_PASSWORD = "";', f'const AUTO_PASSWORD = "{auto_password}";')
            items_dict = auto_grab.get('items', {}) if auto_grab else {}
            any_item = any(v for v in items_dict.values()) if items_dict else False
            if auto_grab and isinstance(auto_grab, dict) and auto_grab.get('enabled') and any_item:
                thr  = auto_grab.get('thresholds', {})
                menu = auto_grab.get('menu', {})
                items = auto_grab.get('items', {})
                code = code.replace('const AUTO_GRAB = false;', 'const AUTO_GRAB = true;')
                code = code.replace('var AUTO_GRAB = false;', 'var AUTO_GRAB = true;')
                if thr.get('magnum')  is not None:
                    code = code.replace('const AUTO_GRAB_THR_MAGNUM = 30;', f'const AUTO_GRAB_THR_MAGNUM = {int(thr["magnum"])};')
                if thr.get('ammo762') is not None:
                    code = code.replace('const AUTO_GRAB_THR_762 = 60;',    f'const AUTO_GRAB_THR_762 = {int(thr["ammo762"])};')
                if thr.get('ammo545') is not None:
                    code = code.replace('const AUTO_GRAB_THR_545 = 60;',    f'const AUTO_GRAB_THR_545 = {int(thr["ammo545"])};')
                if thr.get('ammo556') is not None:
                    code = code.replace('const AUTO_GRAB_THR_556 = 60;',    f'const AUTO_GRAB_THR_556 = {int(thr["ammo556"])};')
                if thr.get('ammo12x70') is not None:
                    code = code.replace('const AUTO_GRAB_THR_1270 = 20;',   f'const AUTO_GRAB_THR_1270 = {int(thr["ammo12x70"])};')
                for key, mkey in [
                    ('medkit',     'MEDKIT'),   ('baton',      'BATON'),   ('bat',        'BAT'),
                    ('shield',     'SHIELD'),   ('vest',       'VEST'),    ('deagle',     'DEAGLE'),
                    ('ammo_magnum','AMMO_MAGNUM'),('akm',      'AKM'),  ('ammo_762',  'AMMO_762'),
                    ('painkiller', 'PAINKILLERS'),('baton2',   'WAND'),
                    ('taumeter',   'RADAR_GUN'),('diag',       'DIAGNOSTICS'),
                    ('taser',      'TASER'),    ('aks74u',     'AKS74U'),
                    ('hk416',      'HK416'),    ('ammo_556',   'AMMO_556'),
                    ('remington',  'REMINGTON'),('ammo_545',   'AMMO_545'), ('ammo_12x70','AMMO_1270'),
                    ('flashbang',  'FLASHBANG'),('mask',       'MASK'),    ('repairkit',  'REPAIRKIT'),
                ]:
                    val = menu.get(key)
                    if val is not None:
                        code = code.replace(f'const AUTO_GRAB_MENU_{mkey} = -1;', f'const AUTO_GRAB_MENU_{mkey} = {int(val)};')
                skip = [k for k,v in items.items() if not v]
                skip_js = json.dumps(skip)
                code = code.replace('const AUTO_GRAB_SKIP = [];', f'const AUTO_GRAB_SKIP = {skip_js};')
                code = code.replace('var AUTO_GRAB_SKIP = [];', f'var AUTO_GRAB_SKIP = {skip_js};')
            try:
                # ── Собираем assets/ahk.js (интерфейсы + защищённый загрузчик) ──
                # Старый блок HUD-патча вырезаем из загрузчика — он использовал переменные Index.js,
                # в отдельном модуле их нет. Взамен вставляется AHK_MODULE_HUD.
                with_hud, code_clean = self._split_hud_patch(code)
                _log_to_file(f'ahk.js: ifaces={len(ifaces)}, hud_patch={with_hud}')
                obf = self._obfuscate(code_clean)
                module_text = self._build_ahk_module(ifaces, obf, with_hud)

                html_p = self._index_html()
                if not html_p:
                    result_data["message"] = "Файл index.html не найден в папке uiresources."
                    result_event.set()
                    self._notify(False)
                    return
                ahk_p = self._ahk_js_path()
                if not ahk_p.parent.exists():
                    result_data["message"] = "Папка uiresources/assets не найдена."
                    result_event.set()
                    self._notify(False)
                    return

                self._progress(88, 'Записываю файлы')
                try:
                    # 1) ahk.js
                    with open(ahk_p, 'w', encoding='utf-8', newline='\n') as f:
                        f.write(module_text)
                    # 2) тег в index.html (после скрипта index.js)
                    html_old = self._read_keep_nl(html_p)
                    html_new = self._html_add_block(html_old)
                    if html_new != html_old:
                        with open(html_p, 'w', encoding='utf-8', newline='') as f:
                            f.write(html_new)
                    # 3) убираем код прошлых версий из конца Index.js (иначе выполнится дважды)
                    self._remove_legacy_from_index_js()
                except PermissionError:
                    result_data["message"] = "Файл заблокирован! Закройте игру (RADMIR CRMP) и повторите попытку."
                    result_event.set()
                    self._notify(False)
                    return
                _iface_warn = ""

                self._set_status("st-code","Установлен","cr-val ok")
                current = load_settings()
                if department == 'gang':
                    # Банда: сохраняем структуру, свою кнопку меню и автопароль —
                    # настройки фракций (позывной, снаряжение, бинды и т.д.) не трогаем
                    save_settings({
                        'department': 'gang',
                        'gang_menu_key': safe_menu_key,
                        'auto_password': auto_password,
                        'use_auto_password': bool(auto_password),
                        'radmir_path': str(self.radmir_path) if self.radmir_path else current.get('radmir_path', ''),
                    })
                else:
                    save_settings({
                        'callsign': callsign if use_callsign else '',
                        'use_callsign': bool(use_callsign),
                        'auto_password': auto_password,
                        'use_auto_password': bool(auto_password),
                        'radmir_path': str(self.radmir_path) if self.radmir_path else current.get('radmir_path', ''),
                        'auto_grab': (lambda ag: {**ag, 'enabled': ag.get('enabled', False) and any_item})(auto_grab) if auto_grab and isinstance(auto_grab, dict) else {},
                        'swap_enabled': _swap_on,
                        'swap_key': safe_swap_key if _swap_on else '',
                        'eject_enabled': _eject_on,
                        'eject_key': safe_eject_key if _eject_on else '',
                        'menu_key': safe_menu_key,
                        'menu_hidden': hidden_list,
                        'menu_binds': binds_dict,
                        'menu_order': order_list,
                        'menu_timer_items': timer_list,
                        'department': 'fsb' if department == 'fsb' else ('fsin' if department == 'fsin' else ('pravo' if department == 'pravo' else 'mvd')),
                        'auto_reissue_lic': bool(auto_reissue_lic) if department == 'pravo' else False,
                        'reissue_key': safe_reissue_key if (auto_reissue_lic and department == 'pravo') else '',
                        'givelic_key': safe_givelic_key if department == 'pravo' else '',
                        'givelic_on': bool(safe_givelic_key) and department == 'pravo',
                        'licensor_helper': (bool(auto_reissue_lic) or bool(safe_givelic_key)) and department == 'pravo',  # гейт: любая функция помощника включена
                    })
                result_data["ok"] = True
                result_data["message"] = "Код успешно установлен!" + _iface_warn
                self._notify(True)
            except Exception as e:
                result_data["message"] = f"Ошибка записи: {e}"
                traceback.print_exc(file=sys.stdout)
                self._notify(False)
            finally:
                result_event.set()

        threading.Thread(target=run, daemon=True).start()
        result_event.wait(timeout=60)
        
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - Ошибка", 0x10 | 0x40000)
            except Exception:
                pass
                
        return result_data

    def remove_code(self):
        result_event = threading.Event()
        result_data = {"ok": False, "message": "Ошибка удаления"}

        def run():
            try:
                if not self._check_dirs():
                    result_data["message"] = "Папка не выбрана"
                    return
                try:
                    # 1) тег ahk.js из index.html
                    html_p = self._index_html()
                    if html_p:
                        html_old = self._read_keep_nl(html_p)
                        html_new = self._html_remove_block(html_old)
                        if html_new != html_old:
                            with open(html_p, 'w', encoding='utf-8', newline='') as f:
                                f.write(html_new)
                    # 2) сам ahk.js (только если это наш файл — по маркеру)
                    ahk_p = self._ahk_js_path()
                    if ahk_p and ahk_p.exists():
                        try:
                            ours = self._MARK_S in ahk_p.read_text(encoding='utf-8')
                        except Exception:
                            ours = False
                        if ours:
                            ahk_p.unlink()
                    # 3) код старых версий в конце Index.js
                    self._remove_legacy_from_index_js()
                except PermissionError:
                    result_data["message"] = "Файл заблокирован игрой! Закройте игру."
                    return
                self._set_status("st-code","Не установлен","cr-val muted")
                result_data["ok"] = True
                result_data["message"] = "Код успешно удален"
                self._notify(True)
            except Exception as e:
                result_data["message"] = str(e)
            finally:
                result_event.set()

        threading.Thread(target=run, daemon=True).start()
        result_event.wait(timeout=30)
        
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - Ошибка", 0x10 | 0x40000)
            except Exception:
                pass
                
        return result_data

    # ═══════════════════════════════════════════════════════════════════════
    # HASSLE / ТЕЛЕФОН
    # ═══════════════════════════════════════════════════════════════════════

    def _hassle_adb_ready(self):
        """Проверяет и при необходимости скачивает/распаковывает ADB."""
        try:
            if HASSLE_ADB_EXE.exists():
                return True
            HASSLE_ADB_DIR.mkdir(parents=True, exist_ok=True)
            zip_path = Path(tempfile.gettempdir()) / "adb_ahk_installer.zip"
            resp = requests.get(HASSLE_ADB_ZIP_URL, timeout=60)
            resp.raise_for_status()
            zip_path.write_bytes(resp.content)
            with zipfile.ZipFile(zip_path, "r") as z:
                z.extractall(HASSLE_ADB_DIR)
            return HASSLE_ADB_EXE.exists()
        except Exception as e:
            _log_to_file(f"_hassle_adb_ready: {e}")
            return False

    def _hassle_adb(self, args, timeout=30):
        """Запуск adb."""
        cmd = [str(HASSLE_ADB_EXE)] + args
        kwargs = dict(
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
            timeout=timeout
        )
        if os.name == "nt":
            kwargs["creationflags"] = HASSLE_CREATE_NO_WINDOW
        return subprocess.run(cmd, **kwargs)

    def _hassle_device_param(self):
        """Ищет подключённое устройство и возвращает ['-s', device_id]."""
        try:
            self._hassle_adb(["start-server"], timeout=15)
        except Exception:
            pass
        try:
            r = self._hassle_adb(["devices"], timeout=15)
            for line in r.stdout.splitlines():
                line = line.strip()
                if not line or line.lower().startswith("list of devices"):
                    continue
                if line.endswith("device"):
                    dev = line.split()[0]
                    return ["-s", dev]
        except Exception as e:
            _log_to_file(f"_hassle_device_param: {e}")
        return []

    def hassle_detect_apps(self):
        """Ищет папки com.hassle.online* в /sdcard/Android/data."""
        if not self._hassle_adb_ready():
            return {"ok": False, "message": "ADB не готов"}
        param = self._hassle_device_param()
        try:
            r = self._hassle_adb(
                param + ["shell", "ls", "-1", HASSLE_STORAGE],
                timeout=25
            )
            if r.returncode != 0:
                return {
                    "ok": False,
                    "message": "Не удалось прочитать папку телефона. Проверьте ADB и доступ."
                }
            folders = [
                x.strip() for x in r.stdout.splitlines()
                if x.strip().startswith("com.hassle.online")
                and not x.strip().startswith("1com.hassle.online")
            ]
            return {"ok": True, "folders": folders}
        except Exception as e:
            return {"ok": False, "message": str(e)}

    def _hassle_remote_index_name(self, param, remote_dir):
        """Ищет Index.js или index.js в папке игры. Возвращает реальное имя файла."""
        try:
            r = self._hassle_adb(
                param + ["shell", "ls", "-1", remote_dir],
                timeout=25
            )
            if r.returncode != 0:
                return None
            names = [x.strip() for x in r.stdout.splitlines() if x.strip()]
            for exact in ("Index.js", "index.js"):
                if exact in names:
                    return exact
            lower_map = {x.lower(): x for x in names}
            return lower_map.get("index.js")
        except Exception:
            return None

    def _remove_all_hassle_markers(self, content: str) -> str:
        """Удаляет маркеры AHK installer и legacy (невидимые и старый текстовый формат)."""
        pairs = [
            (self._MARK_S, self._MARK_E),      # текущий формат — невидимые символы
            (self._LEGACY_S, self._LEGACY_E),   # старый формат — текстовые маркеры
        ]
        changed = True
        while changed:
            changed = False
            for s, e in pairs:
                si = content.find(s)
                if si != -1:
                    ei = content.find(e, si + len(s))
                    if ei != -1:
                        content = content[:si] + content[ei + len(e):]
                    else:
                        content = content[:si]
                    changed = True
        return content.rstrip() + "\n"

    def _hassle_build_code(self, department: str = "mvd"):
        """Готовит код для вставки в телефонный Index.js.
        Все настройки берёт из settings.json (сохраняются при вставке ПК-кода через insert_code),
        поэтому JS для телефона не обязан передавать auto_grab, swap, eject и т.д. явно —
        достаточно того, что пользователь уже вставил код для ПК с нужными настройками."""
        if department == "fsb":
            loader_url = FSB_AHK_URL
        elif department == "fsin":
            loader_url = FSIN_AHK_URL
        elif department == "pravo":
            loader_url = PRAVO_AHK_URL
        elif department == "gang":
            loader_url = GANG_AHK_URL
        else:
            loader_url = AHK_URL
        url = HASSLE_LOADER_URL or loader_url
        resp = requests.get(url, timeout=25)
        resp.raise_for_status()
        code = resp.text.replace("\r\n", "\n").replace("\r", "\n").strip() + "\n"
        saved = load_settings()
        profile = (saved.get('profiles') or {}).get(department)
        if isinstance(profile, dict):
            saved = {**saved, **profile}
        if "HassleB/Load.js" in url:
            user = saved.get("hassle_user", "")
            acc  = saved.get("hassle_account", "")
            code = code.replace("const currentUser = '';", f"const currentUser = '{user}';")
            code = code.replace("const accountNumber = '';", f"const accountNumber = '{acc}';")
        else:
            # HWID
            code = code.replace('const HWID = "";', f'const HWID = "{get_hwid()}";')
            # Позывной
            if saved.get("use_callsign") and saved.get("callsign"):
                code = code.replace('const CALLSIGN = "";', f'const CALLSIGN = "{saved["callsign"]}";')
            # Автопароль
            if saved.get("auto_password"):
                code = code.replace('const AUTO_PASSWORD = "";', f'const AUTO_PASSWORD = "{saved["auto_password"]}";')
            # Смена места (swap)
            swap_enabled = saved.get("swap_enabled", True)
            swap_key     = saved.get("swap_key", "Alt+Q")
            safe_swap_key = str(swap_key).replace('"', '').replace("'", '')[:30] if swap_key else ''
            if not swap_enabled or not safe_swap_key:
                code = code.replace('const SWAP_ENABLED = true;', 'const SWAP_ENABLED = false;')
                code = code.replace('const SWAP_KEY = "Alt+Q";', 'const SWAP_KEY = "";')
            else:
                code = code.replace('const SWAP_ENABLED = true;', 'const SWAP_ENABLED = true;')
                code = code.replace('const SWAP_KEY = "Alt+Q";', f'const SWAP_KEY = "{safe_swap_key}";')
            # Выход (eject)
            eject_enabled = saved.get("eject_enabled", False)
            eject_key     = saved.get("eject_key", "Alt+U")
            safe_eject_key = str(eject_key).replace('"', '').replace("'", '')[:30] if eject_key else ''
            if not eject_enabled or not safe_eject_key:
                code = code.replace('const EJECT_KEY = "Alt+U";', 'const EJECT_KEY = "";')
            else:
                code = code.replace('const EJECT_ENABLED = false;', 'const EJECT_ENABLED = true;')
                code = code.replace('const EJECT_KEY = "Alt+U";', f'const EJECT_KEY = "{safe_eject_key}";')
            # Клавиша меню
            menu_key = saved.get("gang_menu_key", "Alt+0") if department == "gang" else saved.get("menu_key", "Alt+0")
            safe_menu_key = str(menu_key).replace('"', '').replace("'", '')[:30] if menu_key else ''
            code = code.replace('const MENU_KEY = "Alt+0";', f'const MENU_KEY = "{safe_menu_key}";')
            # Скрытые пункты меню
            hidden_list = saved.get("menu_hidden", [])
            if not isinstance(hidden_list, list): hidden_list = []
            code = code.replace('const MENU_HIDDEN_ITEMS = [];', f'const MENU_HIDDEN_ITEMS = {json.dumps(hidden_list)};')
            # Привязки меню
            binds_dict = saved.get("menu_binds", {})
            if not isinstance(binds_dict, dict): binds_dict = {}
            code = code.replace('const RADIAL_MENU = null;', 'const RADIAL_MENU = %s;' % json.dumps(radial_for(department), ensure_ascii=False))
            code = code.replace('const MENU_BINDS = {};', f'const MENU_BINDS = {json.dumps(binds_dict, ensure_ascii=False)};')
            # Порядок меню
            order_list = saved.get("menu_order", [])
            if not isinstance(order_list, list): order_list = []
            code = code.replace('const MENU_ORDER = [];', f'const MENU_ORDER = {json.dumps(order_list)};')
            # Таймер меню
            timer_list = saved.get("menu_timer_items", [])
            if not isinstance(timer_list, list): timer_list = []
            code = code.replace('const MENU_TIMER_ITEMS = [];', f'const MENU_TIMER_ITEMS = {json.dumps(timer_list)};')
            # Автоснаряжение (AUTO_GRAB) — читаем из сохранённых настроек ПК
            auto_grab = saved.get("auto_grab", {})
            if isinstance(auto_grab, dict):
                items_dict = auto_grab.get('items', {})
                any_item = any(v for v in items_dict.values()) if items_dict else False
                if auto_grab.get('enabled') and any_item:
                    thr  = auto_grab.get('thresholds', {})
                    menu = auto_grab.get('menu', {})
                    items = auto_grab.get('items', {})
                    code = code.replace('const AUTO_GRAB = false;', 'const AUTO_GRAB = true;')
                    code = code.replace('var AUTO_GRAB = false;', 'var AUTO_GRAB = true;')
                    if thr.get('magnum')   is not None:
                        code = code.replace('const AUTO_GRAB_THR_MAGNUM = 30;', f'const AUTO_GRAB_THR_MAGNUM = {int(thr["magnum"])};')
                    if thr.get('ammo762')  is not None:
                        code = code.replace('const AUTO_GRAB_THR_762 = 60;',    f'const AUTO_GRAB_THR_762 = {int(thr["ammo762"])};')
                    if thr.get('ammo545')  is not None:
                        code = code.replace('const AUTO_GRAB_THR_545 = 60;',    f'const AUTO_GRAB_THR_545 = {int(thr["ammo545"])};')
                    if thr.get('ammo556')  is not None:
                        code = code.replace('const AUTO_GRAB_THR_556 = 60;',    f'const AUTO_GRAB_THR_556 = {int(thr["ammo556"])};')
                    if thr.get('ammo12x70') is not None:
                        code = code.replace('const AUTO_GRAB_THR_1270 = 20;',   f'const AUTO_GRAB_THR_1270 = {int(thr["ammo12x70"])};')
                    for key, mkey in [
                        ('medkit',      'MEDKIT'),    ('baton',      'BATON'),    ('bat',        'BAT'),
                        ('vest',        'VEST'),      ('deagle',     'DEAGLE'),
                        ('ammo_magnum', 'AMMO_MAGNUM'),('akm',       'AKM'),      ('ammo_762',   'AMMO_762'),
                        ('painkiller',  'PAINKILLERS'),('baton2',    'WAND'),
                        ('taumeter',    'RADAR_GUN'), ('diag',       'DIAGNOSTICS'),
                        ('shield',      'SHIELD'),    ('taser',      'TASER'),     ('aks74u',     'AKS74U'),
                        ('hk416',       'HK416'),     ('ammo_556',   'AMMO_556'),
                        ('remington',   'REMINGTON'), ('ammo_545',   'AMMO_545'), ('ammo_12x70', 'AMMO_1270'),
                        ('flashbang',   'FLASHBANG'), ('mask',       'MASK'),     ('repairkit',  'REPAIRKIT'),
                    ]:
                        val = menu.get(key)
                        if val is not None:
                            code = code.replace(f'const AUTO_GRAB_MENU_{mkey} = -1;', f'const AUTO_GRAB_MENU_{mkey} = {int(val)};')
                    skip = [k for k, v in items.items() if not v]
                    skip_js = json.dumps(skip)
                    code = code.replace('const AUTO_GRAB_SKIP = [];', f'const AUTO_GRAB_SKIP = {skip_js};')
                    code = code.replace('var AUTO_GRAB_SKIP = [];', f'var AUTO_GRAB_SKIP = {skip_js};')
            # ── Помощник лицензёра (только для Правительства) ─────────────────────
            # Если licensor_helper не был включён при вставке ПК-кода —
            # авто-перевыдача и /givelic не активируются и для Hastle тоже.
            dept_saved = saved.get('department', 'mvd')
            licensor_helper_saved = saved.get('licensor_helper', False)
            auto_reissue_lic_saved = saved.get('auto_reissue_lic', False) if licensor_helper_saved else False
            givelic_on_saved      = saved.get('givelic_on', False)         if licensor_helper_saved else False
            givelic_key_saved     = str(saved.get('givelic_key', '')).replace('"', '').replace("'", '')[:30] if givelic_on_saved else ''
            reissue_key_saved     = str(saved.get('reissue_key', 'Alt+R')).replace('"', '').replace("'", '')[:30]
            if auto_reissue_lic_saved and dept_saved == 'pravo':
                code = code.replace('const AUTO_REISSUE_LIC = false;', 'const AUTO_REISSUE_LIC = true;')
            if dept_saved == 'pravo' and reissue_key_saved:
                code = code.replace('const REISSUE_KEY = "Alt+R";', f'const REISSUE_KEY = "{reissue_key_saved}";')
            # ── Быстрая выдача лицензии для Hastle ──────────────────────────────────
            if dept_saved == 'pravo' and givelic_key_saved:
                code = code.replace('const GIVELIC_KEY = "";', f'const GIVELIC_KEY = "{givelic_key_saved}";')
            # ── Флаг помощника лицензёра для Hastle ──────────────────────────────────
            # LICENSOR_HELPER_ENABLED управляет только кнопкой «Выдать лицензию» (Быстрая выдача).
            # Авто-перевыдача уже обработана выше через AUTO_REISSUE_LIC — отдельный флаг.
            # Поэтому включаем только если givelic_on сохранён (галочка «Быстрая выдача» стояла).
            if licensor_helper_saved and givelic_on_saved and dept_saved == 'pravo':
                code = code.replace('const LICENSOR_HELPER_ENABLED = false;', 'const LICENSOR_HELPER_ENABLED = true;')
        return code

    def get_hassle_status(self):
        """Статус для UI: готов ли ADB, виден ли телефон, найдены ли папки."""
        try:
            adb_ok = self._hassle_adb_ready()
            if not adb_ok:
                return {"adb": False, "device": False, "folders": [], "saved_folder": ""}
            param = self._hassle_device_param()
            if not param:
                return {
                    "adb": True,
                    "device": False,
                    "folders": [],
                    "saved_folder": load_settings().get("hassle_app_folder", "")
                }
            apps = self.hassle_detect_apps()
            return {
                "adb": True,
                "device": True,
                "folders": apps.get("folders", []),
                "saved_folder": load_settings().get("hassle_app_folder", "")
            }
        except Exception as e:
            return {"adb": False, "device": False, "folders": [], "saved_folder": "", "error": str(e)}

    def insert_hassle_code(self, callsign='', use_callsign=False, auto_password='',
                           menu_key='Alt+0', department=None, app_folder=None,
                           auto_reissue_lic=False, reissue_key='Alt+R',
                           givelic_key='', licensor_helper=False, givelic_button_on=False, **_kwargs):
        """Вставляет AHK код в Index.js на телефоне.
        Настройки licensor (auto_reissue_lic, givelic_key и др.) передаются явно
        и сохраняются в settings.json, чтобы _hassle_build_code мог их применить —
        независимо от того, была ли ПК-вставка с этими же настройками.
        Остальные настройки (auto_grab, swap, eject) _hassle_build_code
        читает напрямую из settings.json, куда их сохраняет insert_code при вставке ПК."""
        _deny = self._dept_denied(department)
        if _deny:
            return _deny
        _dept = department or load_settings().get('department', 'mvd')
        _is_pravo = _dept == 'pravo'
        _safe_reissue_key = str(reissue_key).replace('"', '').replace("'", '')[:30] if reissue_key else ''
        _safe_givelic_key = str(givelic_key).replace('"', '').replace("'", '')[:30] if givelic_key else ''
        _lh = bool(licensor_helper) and _is_pravo
        # save_settings делает merge, поэтому auto_grab и остальные ПК-настройки не затираются.
        if _dept == 'gang':
            # Банда: своя кнопка меню и автопароль — настройки фракций не трогаем
            save_settings({
                'gang_menu_key':     menu_key or 'Alt+0',
                'auto_password':     auto_password,
                'use_auto_password': bool(auto_password),
            })
        else:
            save_settings({
                'callsign':         callsign if use_callsign else '',
                'use_callsign':     bool(use_callsign),
                'auto_password':    auto_password,
                'menu_key':         menu_key or 'Alt+0',
                'licensor_helper':  _lh,
                'auto_reissue_lic': bool(auto_reissue_lic) and _is_pravo,
                'reissue_key':      _safe_reissue_key if (auto_reissue_lic and _is_pravo) else '',
                'givelic_key':      _safe_givelic_key if _is_pravo else '',
                # На Hassle клавиш нет — кнопка «Выдать лицензию» заменяет хоткей.
                # Поэтому givelic_on = True если галочка стоит (givelic_button_on),
                # даже когда givelic_key пуст (ключ не нужен на телефоне).
                'givelic_on':       (bool(_safe_givelic_key) or bool(givelic_button_on)) and _is_pravo,
            })
        result_event = threading.Event()
        result_data = {"ok": False, "message": "Неизвестная ошибка"}

        def run():
            nonlocal app_folder
            tmp_dir = None
            try:
                self._progress(3, 'Проверяю ADB')
                if not self._hassle_adb_ready():
                    result_data["message"] = "ADB не готов. Проверьте интернет и повторите."
                    return
                self._progress(10, 'Ищу телефон')
                param = self._hassle_device_param()
                if not param:
                    result_data["message"] = "Телефон не найден. Включите отладку по USB и подтвердите доступ."
                    return
                self._progress(18, 'Ищу папку игры')
                if not app_folder:
                    saved_folder = load_settings().get("hassle_app_folder", "")
                    apps = self.hassle_detect_apps()
                    if not apps.get("ok") or not apps.get("folders"):
                        result_data["message"] = apps.get("message", "Папка игры не найдена")
                        return
                    folders = apps["folders"]
                    app_folder = saved_folder if saved_folder in folders else folders[0]
                remote_dir = f"{HASSLE_STORAGE}/{app_folder}/files/Assets/webview/assets"
                index_name = self._hassle_remote_index_name(param, remote_dir)
                if not index_name:
                    result_data["message"] = "Index.js не найден в папке игры на телефоне."
                    return
                remote_index = f"{remote_dir}/{index_name}"
                tmp_dir = tempfile.mkdtemp(prefix="ahk_hassle_")
                local_index = Path(tmp_dir) / index_name
                self._progress(26, 'Скачиваю Index.js с телефона')
                r = self._hassle_adb(param + ["pull", remote_index, str(local_index)], timeout=90)
                if r.returncode != 0 or not local_index.exists():
                    result_data["message"] = "Не удалось скачать Index.js с телефона."
                    return
                content = local_index.read_text(encoding="utf-8", errors="ignore")
                content = self._remove_all_hassle_markers(content)
                dept = department or load_settings().get("department", "mvd")
                code = self._hassle_build_code(dept)

                # Определяем буквы переменных из телефонного Index.js.
                # Телефон — отдельная сборка игры, буквы могут отличаться от ПК.
                # Автодетект ищет по паттернам {Preloader: и {FirstPersonConfig:{open:
                # Фоллбэк — HASSLE_DD_VAR_FALLBACK / HASSLE_FD_VAR_FALLBACK (не ПК-шные Id/bd!)
                _iface_warn_h = ""
                try:
                    dd_var_h, fd_var_h, f_name_h, d_name_h, names_ok_h, names_how_h = self._resolve_loader_names(
                        content, HASSLE_DD_VAR_FALLBACK, HASSLE_FD_VAR_FALLBACK)
                    _log_to_file(f'insert_hassle_code: dd_var="{dd_var_h}", fd_var="{fd_var_h}", f="{f_name_h}", d="{d_name_h}", ok={names_ok_h} ({names_how_h}, телефон)')
                except Exception as _e:
                    dd_var_h, fd_var_h = HASSLE_DD_VAR_FALLBACK, HASSLE_FD_VAR_FALLBACK
                    f_name_h, d_name_h, names_ok_h = LOADER_F_FALLBACK, LOADER_D_FALLBACK, False
                    _log_to_file(f'insert_hassle_code: не удалось определить буквы ({_e!r})')
                if not names_ok_h:
                    _iface_warn_h = (" Но кастом-интерфейсы НЕ зарегистрированы: не удалось определить буквы "
                                     "в Index.js телефона (смотрите лог установщика).")

                # Загружаем кастом-интерфейсы и собираем блок регистрации
                # с правильными переменными телефонного Index.js
                try:
                    ifaces_h = self._fetch_custom_interfaces(dept)
                    interfaces_block_h = (self._build_interfaces_block(ifaces_h, dd_var_h, fd_var_h, f_name_h, d_name_h)
                                          if names_ok_h else "")
                    _log_to_file(f'insert_hassle_code: interfaces_block len={len(interfaces_block_h)}, ifaces={len(ifaces_h)}')
                except Exception:
                    interfaces_block_h = ""
                    _log_to_file('insert_hassle_code: _build_interfaces_block failed, пропускаем')

                self._progress(48, 'Собираю код')
                obf = self._obfuscate(code)
                new_content = (
                    content.rstrip() + "\n"
                    + self._MARK_S + "\n"
                    + interfaces_block_h + "\n"
                    + obf + "\n"
                    + self._MARK_E + "\n"
                )
                new_content = new_content.replace("\r\n", "\n").replace("\r", "\n")
                local_index.write_text(new_content, encoding="utf-8", newline="\n")

                # === ДЕПЛОЙ ЗАГРУЗЧИКОВ НА ТЕЛЕФОН ===
                # На ПК файлы загрузчиков копируются в assets/ через _deploy_custom_ui_files.
                # На Hassle делаем то же самое, но через ADB push.
                deploy_ui_url = _deploy_ui_url(dept)
                all_loader_files = [f for iface in ifaces_h for f in iface.get("files", [])]
                _n_ld = max(1, len(all_loader_files))
                for _i, filename in enumerate(all_loader_files):
                    self._progress(55 + 25 * _i / _n_ld, f'Загрузка: {filename}')
                    url = f"{deploy_ui_url}/{filename}"
                    try:
                        resp = requests.get(url, timeout=20)
                        resp.raise_for_status()
                        tmp_loader = Path(tmp_dir) / filename
                        tmp_loader.write_bytes(resp.content)
                        remote_dest = f"{remote_dir}/{filename}"
                        r2 = self._hassle_adb(param + ["push", str(tmp_loader), remote_dest], timeout=60)
                        if r2.returncode == 0:
                            _log_to_file(f"insert_hassle_code: запушен {filename} -> {remote_dest}")
                        else:
                            _log_to_file(f"insert_hassle_code: не удалось запушить {filename}: {r2.stderr}")
                    except Exception as e:
                        _log_to_file(f"insert_hassle_code: ошибка деплоя {filename}: {e}")
                # ======================================

                self._progress(86, 'Записываю Index.js на телефон')
                r = self._hassle_adb(param + ["push", str(local_index), remote_index], timeout=90)
                if r.returncode != 0:
                    result_data["message"] = "Не удалось записать Index.js на телефон."
                    return
                save_settings({"hassle_app_folder": app_folder})
                result_data["ok"] = True
                result_data["message"] = "Код успешно установлен!" + _iface_warn_h
                self._notify(True)
            except Exception as e:
                _log_to_file(f"insert_hassle_code: {e}")
                result_data["message"] = str(e)
            finally:
                if tmp_dir:
                    try:
                        shutil.rmtree(tmp_dir, ignore_errors=True)
                    except Exception:
                        pass
                result_event.set()

        threading.Thread(target=run, daemon=True).start()
        result_event.wait(timeout=120)
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - Hassle", 0x10 | 0x40000)
            except Exception:
                pass
        return result_data

    def remove_hassle_code(self, app_folder=None):
        """Удаляет код из Index.js на телефоне."""
        result_event = threading.Event()
        result_data = {"ok": False, "message": "Неизвестная ошибка"}

        def run():
            nonlocal app_folder
            tmp_dir = None
            try:
                self._progress(5, 'Проверяю ADB')
                if not self._hassle_adb_ready():
                    result_data["message"] = "ADB не готов."
                    return
                self._progress(15, 'Ищу телефон')
                param = self._hassle_device_param()
                if not param:
                    result_data["message"] = "Телефон не найден."
                    return
                if not app_folder:
                    saved_folder = load_settings().get("hassle_app_folder", "")
                    apps = self.hassle_detect_apps()
                    if not apps.get("ok") or not apps.get("folders"):
                        result_data["message"] = apps.get("message", "Папка игры не найдена")
                        return
                    folders = apps["folders"]
                    app_folder = saved_folder if saved_folder in folders else folders[0]
                remote_dir = f"{HASSLE_STORAGE}/{app_folder}/files/Assets/webview/assets"
                index_name = self._hassle_remote_index_name(param, remote_dir)
                if not index_name:
                    result_data["message"] = "Index.js не найден."
                    return
                remote_index = f"{remote_dir}/{index_name}"
                tmp_dir = tempfile.mkdtemp(prefix="ahk_hassle_remove_")
                local_index = Path(tmp_dir) / index_name
                self._progress(35, 'Скачиваю Index.js')
                r = self._hassle_adb(param + ["pull", remote_index, str(local_index)], timeout=90)
                if r.returncode != 0 or not local_index.exists():
                    result_data["message"] = "Не удалось скачать Index.js."
                    return
                content = local_index.read_text(encoding="utf-8", errors="ignore")
                content = self._remove_all_hassle_markers(content)
                local_index.write_text(content, encoding="utf-8", newline="\n")
                self._progress(70, 'Возвращаю Index.js на телефон')
                r = self._hassle_adb(param + ["push", str(local_index), remote_index], timeout=90)
                if r.returncode != 0:
                    result_data["message"] = "Не удалось записать Index.js."
                    return
                result_data["ok"] = True
                result_data["message"] = "Код успешно удалён!"
                self._notify(True)
            except Exception as e:
                result_data["message"] = str(e)
            finally:
                if tmp_dir:
                    try:
                        shutil.rmtree(tmp_dir, ignore_errors=True)
                    except Exception:
                        pass
                result_event.set()

        threading.Thread(target=run, daemon=True).start()
        result_event.wait(timeout=90)
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - Hassle", 0x10 | 0x40000)
            except Exception:
                pass
        return result_data

    # ═══════════════════════════════════════════════════════════════════════
    # HASSLE 2 (ПК, UE5) — патч-pak с index.html + assets/ahk.js
    # ═══════════════════════════════════════════════════════════════════════

    @staticmethod
    def _hassle2_normalize_root(path):
        """Корень игры = папка, в которой лежит HassleOnline\\Content\\Paks
        (D:\\HASSLE GAMES\\Hassle Online). Если выбрали папку глубже
        (Binaries\\Win64, HassleOnline, Content\\Paks) — поднимаемся вверх до корня."""
        if not path:
            return None
        try:
            p = Path(path)
            for cand in [p] + list(p.parents)[:6]:
                if (cand / "HassleOnline" / "Content" / "Paks").is_dir():
                    return cand
        except Exception:
            pass
        return None

    @staticmethod
    def _hassle2_paks(root) -> Path:
        return Path(root) / "HassleOnline" / "Content" / "Paks"

    def select_hassle2_folder(self):
        r = self._window.create_file_dialog(webview.FOLDER_DIALOG, directory='/', allow_multiple=False)
        if not r or not len(r):
            return None
        root = self._hassle2_normalize_root(r[0])
        if not root:
            return {"error": "not_hassle2"}
        save_settings({'hassle2_path': str(root)})
        installed = (self._hassle2_paks(root) / (HASSLE2_PAK_NAME + '.pak')).exists()
        return {"ok": True, "path": str(root), "installed": installed}

    def _hassle2_repak(self):
        """Находит repak.exe (или скачивает его). None — если не получилось."""
        cands = []
        saved = load_settings().get('hassle2_repak', '')
        if saved:
            cands.append(Path(saved))
        cands.append(Path(resource_path('repak.exe')))
        try:
            exe_dir = Path(sys.executable).parent if getattr(sys, 'frozen', False) else Path(__file__).resolve().parent
            cands.append(exe_dir / 'repak.exe')
        except Exception:
            pass
        appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
        tools_dir = Path(appdata) / _NEW_APPDATA_FOLDER / 'tools'
        dest = tools_dir / 'repak.exe'
        cands.append(dest)
        for c in cands:
            try:
                if c.is_file():
                    return c
            except Exception:
                pass
        for url in HASSLE2_REPAK_URLS:
            try:
                resp = requests.get(url, timeout=90)
                resp.raise_for_status()
                data = resp.content
                if data[:2] == b'PK':
                    with zipfile.ZipFile(io.BytesIO(data)) as z:
                        member = next((n for n in z.namelist() if n.lower().endswith('repak.exe')), None)
                        if not member:
                            continue
                        data = z.read(member)
                if data[:2] != b'MZ':
                    continue
                tools_dir.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
                _log_to_file(f'_hassle2_repak: скачан {url} -> {dest}')
                return dest
            except Exception as e:
                _log_to_file(f'_hassle2_repak: не удалось скачать {url}: {e}')
        return None

    @staticmethod
    def _hassle2_run(repak, args, timeout=60):
        kw = dict(capture_output=True, timeout=timeout)
        if os.name == 'nt':
            kw['creationflags'] = HASSLE_CREATE_NO_WINDOW
        return subprocess.run([str(repak)] + list(args), **kw)

    def _hassle2_pak_get(self, repak, pak, inner):
        """Достаёт файл из .pak через `repak get`. inner — путь внутри Main/ (index.html, assets/index.js).
        Точный вид пути repak зависит от версии, поэтому берём путь из `repak list` и пробуем варианты."""
        pak = Path(pak)
        if not pak.is_file():
            return None
        low_inner = inner.lower()
        cands = []
        try:
            r = self._hassle2_run(repak, ['list', str(pak)], timeout=90)
            for line in r.stdout.decode('utf-8', 'ignore').splitlines():
                l = line.strip().replace('\\', '/')
                ll = l.lower()
                if ll == low_inner or ll.endswith('userinterface/main/' + low_inner):
                    cands.append(l)
        except Exception as e:
            _log_to_file(f'_hassle2_pak_get: list {pak.name}: {e!r}')
        for extra in (inner, HASSLE2_MOUNT_REL + inner, HASSLE2_MOUNT + inner):
            if extra not in cands:
                cands.append(extra)
        for c in cands:
            try:
                r = self._hassle2_run(repak, ['get', str(pak), c], timeout=120)
                if r.returncode == 0 and r.stdout:
                    _log_to_file(f'_hassle2_pak_get: {pak.name}:{c} -> {len(r.stdout)} байт')
                    return r.stdout
            except Exception as e:
                _log_to_file(f'_hassle2_pak_get: get {pak.name}:{c}: {e!r}')
        _log_to_file(f'_hassle2_pak_get: {inner} не удалось достать из {pak.name}')
        return None

    @staticmethod
    def _hassle2_make_stub(paks, name, stub):
        """Пустой IoStore-контейнер (.utoc 144 байта + пустой .ucas) для патч-pak.
        Порт make_utoc.ps1 из HassleUI: заголовок берётся от родного .utoc, счётчики/флаги обнуляются."""
        import struct
        src_toc = Path(paks) / (stub + '.utoc')
        if not src_toc.is_file():
            raise Exception(f'Не найден {stub}.utoc в папке Paks — проверьте, что выбрана папка HASSLE 2.')
        src = src_toc.read_bytes()
        if len(src) < 144 or src[:16] != b'-==--==--==--==-':
            raise Exception(f'{stub}.utoc имеет неожиданный формат.')
        if struct.unpack_from('<I', src, 20)[0] != 144:
            raise Exception(f'{stub}.utoc: неожиданный размер заголовка TOC.')
        b = bytearray(src[:144])
        for off, ln in ((24, 4), (28, 4), (36, 4), (48, 4), (64, 16), (80, 1), (84, 4), (96, 4)):
            b[off:off + ln] = bytes(ln)
        b[56:64] = HASSLE2_CONTAINER_ID
        (Path(paks) / (name + '.utoc')).write_bytes(bytes(b))
        (Path(paks) / (name + '.ucas')).write_bytes(b'')

    def _hassle2_save_form(self, callsign, use_callsign, auto_password, menu_key, department,
                           auto_reissue_lic, reissue_key, givelic_key, licensor_helper, givelic_button_on):
        """Те же настройки, что сохраняет insert_hassle_code: _hassle_build_code читает их из settings.json."""
        _dept = department or load_settings().get('department', 'mvd')
        _is_pravo = _dept == 'pravo'
        _safe_reissue_key = str(reissue_key).replace('"', '').replace("'", '')[:30] if reissue_key else ''
        _safe_givelic_key = str(givelic_key).replace('"', '').replace("'", '')[:30] if givelic_key else ''
        _lh = bool(licensor_helper) and _is_pravo
        if _dept == 'gang':
            save_settings({
                'gang_menu_key':     menu_key or 'Alt+0',
                'auto_password':     auto_password,
                'use_auto_password': bool(auto_password),
            })
        else:
            save_settings({
                'callsign':         callsign if use_callsign else '',
                'use_callsign':     bool(use_callsign),
                'auto_password':    auto_password,
                'menu_key':         menu_key or 'Alt+0',
                'licensor_helper':  _lh,
                'auto_reissue_lic': bool(auto_reissue_lic) and _is_pravo,
                'reissue_key':      _safe_reissue_key if (auto_reissue_lic and _is_pravo) else '',
                'givelic_key':      _safe_givelic_key if _is_pravo else '',
                'givelic_on':       (bool(_safe_givelic_key) or bool(givelic_button_on)) and _is_pravo,
            })
        return _dept

    def _hassle2_save_pc_opts(self, dept, opts):
        """HASSLE 2 — это ПК: сохраняем снаряжение, клавиши и бинды так же, как при вставке в RADMIR.
        Без этого _hassle_build_code берёт значения по умолчанию (AUTO_GRAB=false, SWAP_KEY=Alt+Q)."""
        if dept == 'gang' or not isinstance(opts, dict):
            return

        def key(v):
            return str(v or '').replace('"', '').replace("'", '')[:30]

        grab = opts.get('auto_grab')
        grab = dict(grab) if isinstance(grab, dict) else {}
        if grab:
            grab['enabled'] = bool(grab.get('enabled')) and any((grab.get('items') or {}).values())
        swap_on = bool(opts.get('swap_enabled')) and dept != 'pravo'
        eject_on = bool(opts.get('eject_enabled')) and dept != 'pravo'
        binds = opts.get('menu_binds') or {}
        save_settings({
            'department':       dept,
            'auto_grab':        grab,
            'swap_enabled':     swap_on,
            'swap_key':         key(opts.get('swap_key')) if swap_on else '',
            'eject_enabled':    eject_on,
            'eject_key':        key(opts.get('eject_key')) if eject_on else '',
            'menu_hidden':      [],
            'menu_binds':       {k: v for k, v in binds.items() if v},
            'menu_order':       [],
            'menu_timer_items': opts.get('menu_timer') or [],
        })

    @staticmethod
    def _hassle2_win64(root) -> Path:
        return Path(root) / "HassleOnline" / "Binaries" / "Win64"

    def _hassle2_install_dll(self, root) -> str:
        """Скачивает AHK.dll и ставит его как dsound.dll в Binaries\\Win64. Возвращает '' при успехе или текст предупреждения.
        Ошибка здесь НЕ ломает установку AHK — pak уже собран."""
        try:
            win64 = self._hassle2_win64(root)
            if not win64.is_dir():
                return f"Папка {win64} не найдена — AHK.dll не установлен."
            resp = requests.get(HASSLE2_DLL_URL, params={"_": int(time.time())}, timeout=(15, 240))
            resp.raise_for_status()
            data = resp.content
            if data[:2] != b'MZ' or len(data) < 4096 or HASSLE2_DLL_MARK not in data:
                _log_to_file(f'_hassle2_install_dll: ответ не похож на нашу DLL ({len(data)} байт)')
                return "AHK.dll на GitHub ещё не опубликован (или повреждён) — модуль не установлен."
            dest = win64 / HASSLE2_DLL_AS
            if dest.exists():
                try:
                    old = dest.read_bytes()
                except Exception:
                    old = b""
                if HASSLE2_DLL_MARK not in old:
                    return f"В {win64} уже лежит чужой {HASSLE2_DLL_AS} — не трогаю, AHK.dll не установлен."
            tmp = win64 / (HASSLE2_DLL_AS + ".tmp")
            tmp.write_bytes(data)
            try:
                os.replace(tmp, dest)
            except PermissionError:
                try: tmp.unlink()
                except Exception: pass
                return "AHK.dll занят игрой — закройте HASSLE 2 и повторите установку."
            _log_to_file(f'_hassle2_install_dll: {dest} ({len(data)} байт)')
            return ""
        except Exception as e:
            _log_to_file(f'_hassle2_install_dll: {e!r}')
            return f"Не удалось скачать AHK.dll: {e}"

    def _hassle2_remove_dll(self, root) -> bool:
        """Удаляет AHK.dll и мод TestCar, который эта DLL раскладывала (только если есть наша метка)."""
        removed = False
        win64 = self._hassle2_win64(root)
        dll = win64 / HASSLE2_DLL_AS
        if dll.exists():
            try:
                ours = HASSLE2_DLL_MARK in dll.read_bytes()
            except Exception:
                ours = False
            if ours:                              # чужую dsound.dll не удаляем
                dll.unlink()
                removed = True
        own = win64 / "AHK"                       # встроенный UE4SS + TestCar (режим A)
        if (own / "ahk_managed.txt").exists():
            shutil.rmtree(own, ignore_errors=True)
            removed = True
        return removed

    def _hassle2_delete_pak(self, paks):
        """Удаляет наш патч-pak (.pak/.utoc/.ucas). Возвращает список удалённых файлов."""
        removed = []
        for ext in ('.pak', '.utoc', '.ucas'):
            f = Path(paks) / (HASSLE2_PAK_NAME + ext)
            if f.exists():
                f.unlink()
                removed.append(f.name)
        return removed

    def insert_hassle2_code(self, callsign='', use_callsign=False, auto_password='',
                            menu_key='Alt+0', department=None, app_folder=None,
                            auto_reissue_lic=False, reissue_key='Alt+R',
                            givelic_key='', licensor_helper=False, givelic_button_on=False,
                            pc_opts=None, **_kwargs):
        """HASSLE 2 (ПК): собирает патч-pak с index.html (+<script ahk.js>) и assets/ahk.js
        и кладёт его в <игра>\\HassleOnline\\Content\\Paks. Игровые pak не изменяются."""
        _deny = self._dept_denied(department)
        if _deny:
            return _deny
        result_data = {"ok": False, "message": "Неизвестная ошибка"}
        tmp_dir = None
        try:
            root = self._hassle2_normalize_root(load_settings().get('hassle2_path', ''))
            if not root:
                result_data["message"] = "Папка HASSLE 2 не выбрана. Укажите папку игры, например D:\\HASSLE GAMES\\Hassle Online"
                return result_data
            paks = self._hassle2_paks(root)
            self._progress(4, 'Проверяю папку HASSLE 2')
            dept = self._hassle2_save_form(callsign, use_callsign, auto_password, menu_key, department,
                                           auto_reissue_lic, reissue_key, givelic_key, licensor_helper, givelic_button_on)
            self._hassle2_save_pc_opts(dept, pc_opts)

            repak = self._hassle2_repak()
            if not repak:
                result_data["message"] = ("Не найден repak.exe. Положите repak.exe рядом с установщиком "
                                          "(или загрузите в installerEXE/ на GitHub) и повторите.")
                return result_data

            self._progress(10, 'Загружаю AHK')
            code = self._hassle_build_code(dept)
            if not code:
                result_data["message"] = "Загруженные данные пусты."
                return result_data
            self._progress(22, 'Читаю файлы игры')

            tmp_dir = tempfile.mkdtemp(prefix="ahk_hassle2_")
            main = Path(tmp_dir) / "Main"
            assets = main / "assets"
            assets.mkdir(parents=True)
            orig_pak = paks / HASSLE2_ORIG_PAK

            # 1) оригинальный index.html игры (из pak; если не вышло — копия из FModel-экспорта)
            html_old, html_src = None, 'встроенная копия'
            raw = self._hassle2_pak_get(repak, orig_pak, 'index.html')
            if raw:
                try:
                    txt = raw.decode('utf-8-sig')
                    if '<html' in txt.lower() and '</head' in txt.lower():
                        html_old, html_src = txt, 'из pak игры'
                except Exception:
                    pass
            if html_old is None:
                html_old = HASSLE2_INDEX_FALLBACK
            html_new = self._html_add_block(html_old)
            with open(main / "index.html", 'w', encoding='utf-8', newline='') as f:
                f.write(html_new)

            # 2) index.js игры — только чтобы определить буквы Vue-хелперов для загрузчиков интерфейсов
            index_text = None
            for p in (orig_pak, paks / HASSLE2_MOD_PAK_UI):
                rawjs = self._hassle2_pak_get(repak, p, 'assets/index.js')
                if rawjs and len(rawjs) > 100000:
                    index_text = rawjs.decode('utf-8', 'ignore')
                    break

            # 3) кастом-интерфейсы + assets/ahk.js
            self._progress(36, 'Загружаю интерфейсы')
            ifaces = self._fetch_custom_interfaces(dept)
            self._deploy_custom_ui_files(ifaces, dept, assets_dir=assets, index_text=index_text, prog=(38, 70))
            self._progress(72, 'Собираю код')
            _, code_clean = self._split_hud_patch(code)   # HUD-патч Radmir для Hassle 2 не нужен
            obf = self._obfuscate(code_clean)
            module_text = self._build_ahk_module(ifaces, obf, False)
            with open(assets / "ahk.js", 'w', encoding='utf-8', newline='\n') as f:
                f.write(module_text)
            _log_to_file(f'insert_hassle2_code: index.html {html_src}, ifaces={len(ifaces)}, index.js из pak={index_text is not None}')

            # 4) pack -> Paks
            self._progress(80, 'Упаковываю pak')
            try:
                self._hassle2_delete_pak(paks)
            except PermissionError:
                result_data["message"] = "Файл заблокирован! Закройте игру (HASSLE 2) и повторите попытку."
                return result_data
            pak_out = paks / (HASSLE2_PAK_NAME + '.pak')
            kw = dict(capture_output=True, text=True, encoding='utf-8', errors='ignore', timeout=180)
            if os.name == 'nt':
                kw['creationflags'] = HASSLE_CREATE_NO_WINDOW
            r = subprocess.run([str(repak), 'pack', '--version', HASSLE2_PAK_VERSION,
                                '--mount-point', HASSLE2_MOUNT, str(main), str(pak_out)], **kw)
            if r.returncode != 0 or not pak_out.exists():
                tail = ((r.stderr or r.stdout or '').strip().splitlines() or [''])[-1]
                _log_to_file(f'insert_hassle2_code: repak pack code={r.returncode}\n{r.stdout}\n{r.stderr}')
                result_data["message"] = f"repak не смог собрать pak: {tail}"
                return result_data
            self._progress(94, 'Завершаю установку')
            try:
                self._hassle2_make_stub(paks, HASSLE2_PAK_NAME, HASSLE2_STUB)
            except Exception:
                try:
                    self._hassle2_delete_pak(paks)
                except Exception:
                    pass
                raise

            dll_warn = ""
            if dept in HASSLE2_DLL_DEPTS:
                self._progress(97, 'Скачиваю AHK.dll')
                dll_warn = self._hassle2_install_dll(root)

            save_settings({'hassle2_path': str(root)})
            result_data["ok"] = True
            result_data["message"] = "Код установлен! Перезапустите HASSLE 2."
            if dll_warn:
                result_data["message"] += " (" + dll_warn + ")"
            if index_text is None:
                result_data["message"] += (" (Не удалось прочитать index.js из pak — кастом-интерфейсы "
                                           "могут не открыться, см. лог установщика.)")
        except PermissionError:
            result_data["message"] = "Файл заблокирован! Закройте игру (HASSLE 2) и повторите попытку."
        except Exception as e:
            import traceback
            _log_to_file(f'insert_hassle2_code: {e!r}\n{traceback.format_exc()}')
            result_data["message"] = str(e)
        finally:
            if tmp_dir:
                shutil.rmtree(tmp_dir, ignore_errors=True)
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - HASSLE 2", 0x10 | 0x40000)
            except Exception:
                pass
        return result_data

    def remove_hassle2_code(self):
        """Удаляет патч-pak HASSLE 2 (игра возвращается к родному index.html)."""
        result_data = {"ok": False, "message": "Неизвестная ошибка"}
        try:
            root = self._hassle2_normalize_root(load_settings().get('hassle2_path', ''))
            if not root:
                result_data["message"] = "Папка HASSLE 2 не выбрана."
            else:
                removed = self._hassle2_delete_pak(self._hassle2_paks(root))
                try:
                    removed = self._hassle2_remove_dll(root) or removed
                except PermissionError:
                    result_data["message"] = "Файл заблокирован игрой! Закройте HASSLE 2."
                    raise
                result_data["ok"] = True
                result_data["message"] = "Код удалён" if removed else "Код не был установлен"
        except PermissionError:
            result_data["message"] = "Файл заблокирован игрой! Закройте HASSLE 2."
        except Exception as e:
            result_data["message"] = str(e)
        if not result_data["ok"]:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, result_data["message"], "AHK Installer - HASSLE 2", 0x10 | 0x40000)
            except Exception:
                pass
        return result_data

    def close_app(self):
        if self._window: self._window.destroy()

    def minimize_app(self):
        if self._window: self._window.minimize()

    def toggle_fullscreen_app(self):
        if self._window: self._window.toggle_fullscreen()

    def open_url(self, url):
        import webbrowser
        webbrowser.open(url)


# ═══════════════════════════════════════════════════════
#  MAIN — сначала авторизация, потом установщик
# ═══════════════════════════════════════════════════════

def _open_installer(splash, cursor, state):
    _splash_status(splash, 30, 'Загрузка...')
    html_tmp = fetch_html(lambda done, total: _splash_status(splash, 30 + 65 * done // total, 'Загрузка...'))
    state['tmp_ui'] = html_tmp
    if state['closed']:
        return
    api = InstallerAPI()
    # размер и позиция окна — как у Hassle Launcher: 944x594, на больших экранах крупнее, по центру
    w = webview.create_window(
        title="AHK Installer", url=_file_url(html_tmp), js_api=api,
        width=944, height=594, resizable=False,
        frameless=True, easy_drag=True, hidden=True,
        background_color="#111114", confirm_close=False,
    )
    api._window = w
    _splash_status(splash, 100, 'Запуск...')
    _show_centered(w, 'AHK Installer', 944, 594, cursor)
    _winter_caps(w, 'main')


def _boot(splash, hwid, state):
    """Выполняется после запуска GUI: карточка загрузки → проверка доступа → нужное окно."""
    try:
        cursor = _cursor_point()
        _show_centered(splash, _SPLASH_TITLE, _SPLASH_W, _SPLASH_H, cursor, radius=_SPLASH_RADIUS)
        _winter_caps(splash, 'splash')
        splash.evaluate_js('start()')
        authorized = _check_access(splash, hwid)
        if state['closed']:
            return
        if authorized is None:
            show_no_internet_window(cursor)
        elif not authorized:
            show_denied_window(hwid, cursor)
        else:
            _open_installer(splash, cursor, state)
    except Exception as e:
        state['error'] = e
    finally:
        if not state['closed']:
            state['handoff'] = True      # новое окно уже на экране — карточку убираем
            splash.destroy()


# ── Один экземпляр: как requestSingleInstanceLock у Hassle Launcher ──
# Второй запуск тихо закрывается, а окно первого разворачивается и выходит на передний план.
_SINGLE_MUTEX_NAME = 'Local\\AHK_KONST_Installer_SingleInstance'
_single_mutex = None            # держим дескриптор до конца процесса — ОС освободит мьютекс сама


def _acquire_single_instance() -> bool:
    """True — мы первые (или проверку сделать не удалось); False — установщик уже запущен."""
    global _single_mutex
    if globals().get('_SINGLE_INSTANCE_HELD'):
        return True                           # новый stub.exe уже взял мьютекс в этом же процессе
    try:
        k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        k32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
        k32.CreateMutexW.restype = wintypes.HANDLE
        handle = k32.CreateMutexW(None, False, _SINGLE_MUTEX_NAME)
        if not handle:
            return True                       # не получилось создать мьютекс — не мешаем запуску
        _single_mutex = handle
        return ctypes.get_last_error() != 183     # 183 = ERROR_ALREADY_EXISTS
    except Exception:
        return True


def _focus_existing_window():
    """Разворачивает окно уже запущенного установщика (карточка загрузки / «Нет доступа» / основное)."""
    try:
        user32 = ctypes.WinDLL('user32', use_last_error=True)
        titles = ('AHK Installer', _SPLASH_TITLE)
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
    hwid = get_hwid()
    state = {'handoff': False, 'closed': False, 'tmp_ui': None, 'error': None}
    splash_path = _write_temp_html(_splash_html())
    splash = webview.create_window(
        _SPLASH_TITLE, _file_url(splash_path),
        width=_SPLASH_W, height=_SPLASH_H, resizable=False,
        frameless=True, easy_drag=True, hidden=True, background_color='#0c0a06',
    )

    def on_splash_closed():
        if not state['handoff']:         # пользователь сам закрыл карточку — выходим совсем
            state['closed'] = True
            for other in list(webview.windows):
                if other is not splash:
                    other.destroy()

    splash.events.closed += on_splash_closed

    ico = resource_path("icon.ico")
    try:
        webview.start(_boot, (splash, hwid, state), icon=ico if os.path.exists(ico) else None, debug=False)
    except TypeError:
        webview.start(_boot, (splash, hwid, state), debug=False)

    try: os.unlink(splash_path)
    except Exception: pass
    if state['tmp_ui']:
        shutil.rmtree(os.path.dirname(state['tmp_ui']), ignore_errors=True)
    if state['error']:
        raise state['error']             # stub.py покажет окно ошибки и запишет error.log


if __name__ == '__main__':
    main()
