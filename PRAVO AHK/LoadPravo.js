// ═══════════════════════════════════════════════════════════════════════
// ⚠️ ЧТО ЭТО ЗА ФАЙЛ
// ═══════════════════════════════════════════════════════════════════════
// LoadPravo.js — ЗАГРУЗЧИК ПОМОЩНИКА ДЛЯ ТЕСТИРОВАНИЯ ПРАВО И ФУНКЦИЙ
// ДЛЯ РАЗРАБОТЧИКОВ ИГРЫ. Версия: beta 1.0.
//
// Это НЕ обычный пользовательский скрипт/мод для рядовых игроков.
// Файл встраивается установщиком AHK ПРАВО в Index.js игры. При запуске
// он подтягивает основной скрипт pravo.js с GitHub, подставляет в него
// настройки, выбранные в установщике (хоткеи, биндинги меню, таймеры
// после отыгровок, авто-снаряжение и т.д.), и выполняет его.
//
// Этот код используется исключительно на закрытых тестовых серверах
// для тестирования интерфейса ПРАВО (тюрьмы) и функций разработчиков
// игры — на обычных (боевых) серверах игры этот функционал недоступен
// и никак не влияет на игровой процесс других игроков. Это beta-версия
// (1.0) — возможны баги и незавершённые функции.
// ═══════════════════════════════════════════════════════════════════════

(function() {
// ═══════════ AHK DIAG — поиск причины вылета с ScriptLoader (extreme) ═══════════
// Меняйте флаги по одному и проверяйте: открыть серверный диалог (например /c 60).
//   muteConsole : true  → глушит ВСЕ console.* (в т.ч. из fkonst.js и pravo.js)  — тест №1
//   skipFkonst  : true  → fkonst.js не грузится ([DLG]/[TS]/[GT] хуки на диалоги) — тест №2
//   skipPravo   : true  → pravo.js не грузится (остаётся только LoadPravo)        — тест №3
// Когда причина найдена — верните всё в false (или удалите этот блок).
var AHK_DIAG = { muteConsole: false, skipFkonst: true, skipPravo: false };
if (AHK_DIAG.muteConsole) {
    ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'].forEach(function(k) {
        try { console[k] = function() {}; } catch (e) {}
    });
}
// ═══════════ END AHK DIAG ═══════════
// ── Универсальный матчер хоткеев (по физической клавише e.code, не зависит от раскладки) ──
var _HK_ALIAS = {up:'arrowup',down:'arrowdown',left:'arrowleft',right:'arrowright',esc:'escape'};
var _HK_PUNCT = {'-':'minus','=':'equal','[':'bracketleft',']':'bracketright',';':'semicolon',"'":'quote',',':'comma','.':'period','/':'slash','\\':'backslash','`':'backquote'};
var _HK_BTN = {0:'mouseleft',1:'mousemiddle',2:'mouseright',3:'mouseback',4:'mouseforward'};
var _hkCache = {};
function _hkParse(combo) {
    if (!combo) return null;
    if (_hkCache[combo]) return _hkCache[combo];
    var s = String(combo).trim(), parts = s.toLowerCase().split('+').map(function(x){ return x.trim(); }), main = '';
    if (s.charAt(s.length - 1) === '+') { main = '+'; parts = parts.filter(Boolean); }
    var h = { alt: parts.indexOf('alt') !== -1, ctrl: parts.indexOf('ctrl') !== -1, shift: parts.indexOf('shift') !== -1, main: main };
    if (!h.main) { for (var i = 0; i < parts.length; i++) { if (parts[i] !== 'alt' && parts[i] !== 'ctrl' && parts[i] !== 'shift') { h.main = parts[i]; break; } } }
    return (_hkCache[combo] = h);
}
function _hkMainMatch(e, m) {
    var t = e.type;
    if (t === 'wheel') return m === (e.deltaY < 0 ? 'wheelup' : 'wheeldown');
    if (t === 'mousedown' || t === 'mouseup') return m === _HK_BTN[e.button];
    var code = String(e.code || '').toLowerCase(), key = String(e.key || '').toLowerCase();
    if (!code || code === 'unidentified') return key === m || key === (_HK_ALIAS[m] || m);
    if (/^[a-z]$/.test(m))  return code === 'key' + m;
    if (/^[0-9]$/.test(m))  return code === 'digit' + m;
    if (m === 'enter')      return code === 'enter' || code === 'numpadenter';
    if (_HK_ALIAS[m])       return code === _HK_ALIAS[m];
    if (_HK_PUNCT[m])       return code === _HK_PUNCT[m];
    return code === m || key === m;   // F1-F24, Numpad*, Space, Tab, Home, Minus, Comma ... (+ старые сохранённые значения)
}
function _hkMatch(e, combo) {
    var h = _hkParse(combo);
    if (!h || !h.main) return false;
    if (h.alt !== !!e.altKey || h.ctrl !== !!e.ctrlKey || h.shift !== !!e.shiftKey) return false;
    return _hkMainMatch(e, h.main);
}
// Печатаем в чате/поле ввода — «голые» клавиши не должны срабатывать как бинд
function _hkTyping(e) {
    var t = e.target; if (!t || !t.tagName) return false;
    var editable = t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
    return editable && !e.altKey && !e.ctrlKey;
}
function _matchesCombo(e, combo) { return _hkMatch(e, combo); }


// ==================== УВЕДОМЛЕНИЕ О СТАТУСЕ ЗАГРУЗКИ AHK ====================
// Раньше «Запущен» показывался сразу при старте — даже если GitHub был недоступен
// и сам скрипт не загрузился. Теперь уведомление показывается только по факту:
//   • основной скрипт скачан и выполнен (eval без ошибок) → «Запущен»;
//   • все попытки загрузки исчерпаны / скрипт упал при выполнении → «Не загрузился».
// Показывается один раз. Автовход (AUTO_PASSWORD) от этого не зависит и работает как раньше.
var _ahkNotified = false;
function _ahkNotify(ok) {
    if (_ahkNotified) return;
    _ahkNotified = true;
    // Тип 3 = нижний GameText; ~n~ = перенос строки, ~g~ = зелёный, ~r~ = красный
    var _msg = ok ? '~g~Запущен' : '~r~Не загрузился';
    var _dur = ok ? 5000 : 8000;
    function _tryShow() {
        try {
            var gt = window.interface && window.interface('GameText');
            if (gt && typeof gt.add === 'function') {
                gt.add('[3, "АНК <span style=\\"color:#CCFF00\\">ПРАВИТЕЛЬСТВО</span>&nbsp;by konstt~n~' + _msg + '", ' + _dur + ', 0, 0, false, false, 2.0]');
                console.log('[AHK] ' + (ok ? '✅ Скрипт запущен' : '❌ Скрипт не загрузился') + ' — уведомление показано');
                return true;
            }
        } catch (e) {}
        return false;
    }
    // Интерфейс GameText может быть ещё не готов — опрашиваем каждые 500 мс, до 30 сек
    if (!_tryShow()) {
        var _att = 0;
        var _tmr = setInterval(function () {
            _att++;
            if (_tryShow() || _att >= 60) clearInterval(_tmr);
        }, 500);
    }
}
// ==================== КОНЕЦ УВЕДОМЛЕНИЯ О СТАТУСЕ ====================

const CALLSIGN = "";
const AUTO_PASSWORD = ""; // Авто-ввод пароля при входе (пусто = отключено)
const MENU_KEY = "Alt+0"; // Хоткей открытия меню АХК (пусто = отключено)
const MENU_HIDDEN_ITEMS = []; // Пункты меню «Повседневная» которые скрыты: ["greeting","checkDocuments",...]
const RADIAL_MENU = null; // Круговое меню (ставит установщик)
const MENU_BINDS = {}; // Прямые биндинги: {"greeting":"Alt+G","cuffing":"Alt+C",...}
const MENU_ORDER = []; // Порядок пунктов меню: ["greeting","cuffing",...] (пусто = по умолчанию)
const MENU_TIMER_ITEMS = []; // Пункты после которых шлётся "/c 60" + автозакрытие диалога через 1.5с: ["greeting","fine","wantedFine",...]

// ── Авто-снаряжение (авто при открытии службы) ─────────────────
const AUTO_GRAB = false;              // Включить авто-снаряжение
const AUTO_GRAB_THR_MAGNUM = 30;     // Добирать .44 Magnum если меньше N штук
const AUTO_GRAB_THR_762    = 60;     // Добирать 7.62x39 если меньше N штук
const AUTO_GRAB_THR_545    = 60;     // Добирать 5.45x39 если меньше N штук
const AUTO_GRAB_MENU_MEDKIT      = -1; // Позиция Аптечки в меню (-1 = без изменений)
const AUTO_GRAB_MENU_PAINKILLERS = -1; // Обезболивающее
const AUTO_GRAB_MENU_BATON       = -1; // Дубинка
const AUTO_GRAB_MENU_VEST        = -1; // Бронежилет
const AUTO_GRAB_MENU_TASER       = -1; // Тазер
const AUTO_GRAB_MENU_DEAGLE      = -1; // Desert Eagle
const AUTO_GRAB_MENU_AKM         = -1; // АКМ
const AUTO_GRAB_MENU_AKS74U      = -1; // АКС-74У
const AUTO_GRAB_MENU_AMMO_MAGNUM = -1; // Патроны .44
const AUTO_GRAB_MENU_AMMO_762    = -1; // Патроны 7.62
const AUTO_GRAB_MENU_AMMO_545    = -1; // Патроны 5.45
const AUTO_GRAB_MENU_SHIELD      = -1; // Щит
const AUTO_GRAB_SKIP = []; // Предметы которые НЕ брать: ["medkit","painkiller","baton","vest","taser","deagle","magnum","akm","ammo762","aks74u","ammo545"]
// ── END Авто-снаряжение ─────────────────────────────────────────

// ── Авто-перевыдача лицензии (только для Лицензёра / Правительство) ────────
const AUTO_REISSUE_LIC = false;  // Включить: установщик меняет на true
const REISSUE_KEY = "Alt+R";    // Хоткей авто-перевыдачи: установщик заменяет значение
// ── END Авто-перевыдача ──────────────────────────────────────────

// ── Быстрая выдача лицензии (только для Лицензёра / Правительство) ──────────
const GIVELIC_KEY = "";  // Хоткей прямого открытия диалога /givelic: установщик заменяет значение
// ── END Быстрая выдача ───────────────────────────────────────────

// ── Помощник лицензёра (флаг — патчится установщиком) ──────────
const LICENSOR_HELPER_ENABLED = false;  // установщик меняет на true если помощник включён
// ── END Помощник лицензёра ───────────────────────────────────────

// Параметры загрузки скрипта
const username = 'BensonZahar';
const repo = 'Hud.js';
const folder = 'PRAVO AHK';
const filename = 'pravo.js';
const fkonstFilename = 'fkonst.js'; // общий хелпер: /are, /are_s, замена стиля одежды
const fkonstFolder = 'MVD AHK';   // fkonst.js хранится в MVD AHK (общий для всех структур)

// Функция загрузчика с retry. onSuccess — опциональный колбэк после успешного eval
function loadScriptFromGitHub(username, repo, folder, filename, retries = 5, onSuccess, tried = 0) {
    // Клиенты по-разному обрабатывают пробел в пути ("PRAVO AHK"):
    //   Radmir CRMP (CEF)   -> нужен %20 (одно кодирование), при %2520 GitHub отдаёт 404;
    //   Unreal-клиент (Gameface) -> раскодирует путь один раз, нужен %2520 (двойное кодирование).
    // Пробуем оба варианта по очереди; рабочий запоминаем в window.__ghEncVariant.
    const variants = folder ? [encodeURIComponent(folder), encodeURIComponent(encodeURIComponent(folder))] : [''];
    const idx = (((window.__ghEncVariant | 0) + tried) % variants.length);
    const path = folder ? `${variants[idx]}/` : '';
    const url = `https://raw.githubusercontent.com/${username}/${repo}/main/${path}${filename}`;
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url + '?_=' + Date.now(), true);
    xhr.onload = function() {
        if (xhr.status >= 200 && xhr.status < 300) {
            window.__ghEncVariant = idx;
            let scriptText = xhr.responseText;
            // ── Патчим AUTO_GRAB и AUTO_GRAB_SKIP (var, не const) ──
            if (AUTO_GRAB) {
                scriptText = scriptText.replace(/var AUTO_GRAB = false;/, 'var AUTO_GRAB = true;');
                scriptText = scriptText.replace(
                    'window.AUTO_GRAB = AUTO_GRAB;',
                    'window.AUTO_GRAB = true;'
                );
                scriptText = scriptText.replace(/const AMMO_THRESHOLD = \{[^}]+\}/,
                    `const AMMO_THRESHOLD = { MAGNUM: ${AUTO_GRAB_THR_MAGNUM}, AK762: ${AUTO_GRAB_THR_762}, AKS545: ${AUTO_GRAB_THR_545} }`);
                const menuPatch = {
                    PAINKILLERS: AUTO_GRAB_MENU_PAINKILLERS, MEDKIT: AUTO_GRAB_MENU_MEDKIT,
                    BATON: AUTO_GRAB_MENU_BATON, VEST: AUTO_GRAB_MENU_VEST,
                    TASER: AUTO_GRAB_MENU_TASER, DEAGLE: AUTO_GRAB_MENU_DEAGLE,
                    AKM: AUTO_GRAB_MENU_AKM, AKS74U: AUTO_GRAB_MENU_AKS74U,
                    AMMO_MAGNUM: AUTO_GRAB_MENU_AMMO_MAGNUM, AMMO_762: AUTO_GRAB_MENU_AMMO_762, AMMO_545: AUTO_GRAB_MENU_AMMO_545,
                    SHIELD: AUTO_GRAB_MENU_SHIELD
                };
                // Патчим позиции ТОЛЬКО внутри блока const MENU = { ... }
                // чтобы не задеть одноимённые ключи в const ITEM = { ... }
                scriptText = scriptText.replace(
                    /(const MENU\s*=\s*\{[^}]+\})/,
                    (menuBlock) => {
                        let result = menuBlock;
                        for (const [key, val] of Object.entries(menuPatch)) {
                            if (val >= 0) result = result.replace(new RegExp(`(${key}:\\s*)\\d+`), `$1${val}`);
                        }
                        return result;
                    }
                );
                if (AUTO_GRAB_SKIP.length > 0) {
                    const skipJson = JSON.stringify(AUTO_GRAB_SKIP);
                    scriptText = scriptText.replace(/var AUTO_GRAB_SKIP = \[\];/, `var AUTO_GRAB_SKIP = ${skipJson};`);
                }
            }
            // ── Патчим MENU_KEY (var, не const) ──
            scriptText = scriptText.replace(/var MENU_KEY = "Alt\+0";/, `var MENU_KEY = "${MENU_KEY}";`);
            // ── Патчим MENU_HIDDEN_ITEMS (var, не const) ──
            if (MENU_HIDDEN_ITEMS.length > 0) {
                const hiddenJson = JSON.stringify(MENU_HIDDEN_ITEMS);
                scriptText = scriptText.replace(/var MENU_HIDDEN_ITEMS = \[\];/, `var MENU_HIDDEN_ITEMS = ${hiddenJson};`);
            }
            // ── Патчим круговое меню ──
            if (RADIAL_MENU) scriptText = scriptText.replace(/var RADIAL_MENU = null;/, () => `var RADIAL_MENU = ${JSON.stringify(RADIAL_MENU)};`);
            // ── Патчим MENU_BINDS (var, не const) ──
            if (Object.keys(MENU_BINDS).length > 0) {
                const bindsJson = JSON.stringify(MENU_BINDS);
                scriptText = scriptText.replace(/var MENU_BINDS = \{\};/, `var MENU_BINDS = ${bindsJson};`);
            }
            // ── Патчим MENU_ORDER (var, не const) ──
            if (MENU_ORDER && MENU_ORDER.length > 0) {
                const orderJson = JSON.stringify(MENU_ORDER);
                scriptText = scriptText.replace(/var MENU_ORDER = \[\];/, `var MENU_ORDER = ${orderJson};`);
            }
            // ── Патчим MENU_TIMER_ITEMS (var, не const) ──
            if (MENU_TIMER_ITEMS && MENU_TIMER_ITEMS.length > 0) {
                const timerJson = JSON.stringify(MENU_TIMER_ITEMS);
                scriptText = scriptText.replace(/var MENU_TIMER_ITEMS = \[\];/, `var MENU_TIMER_ITEMS = ${timerJson};`);
            }
            // ── Патчим AUTO_REISSUE_LIC (авто-перевыдача лицензии) ──────────────────
            if (AUTO_REISSUE_LIC) {
                scriptText = scriptText.replace(/var AUTO_REISSUE_LIC = false;/, 'var AUTO_REISSUE_LIC = true;');
                scriptText = scriptText.replace(
                    'window.AUTO_REISSUE_LIC = AUTO_REISSUE_LIC;',
                    'window.AUTO_REISSUE_LIC = true;'
                );
            }
            // ── Патчим REISSUE_KEY (хоткей авто-перевыдачи) ─────────────────────────
            if (REISSUE_KEY) {
                scriptText = scriptText.replace(/var REISSUE_KEY = "Alt\+R";/, `var REISSUE_KEY = "${REISSUE_KEY}";`);
                scriptText = scriptText.replace(
                    'window.REISSUE_KEY = REISSUE_KEY;',
                    `window.REISSUE_KEY = "${REISSUE_KEY}";`
                );
            }
            // ── Патчим GIVELIC_KEY (хоткей прямого открытия диалога /givelic) ──────────
            if (GIVELIC_KEY) {
                scriptText = scriptText.replace(/var GIVELIC_KEY = "";/, `var GIVELIC_KEY = "${GIVELIC_KEY}";`);
            }
            // ── Патчим LICENSOR_HELPER_ENABLED (флаг помощника лицензёра) ────────────
            if (LICENSOR_HELPER_ENABLED) {
                scriptText = scriptText.replace(/var LICENSOR_HELPER_ENABLED = false;/, 'var LICENSOR_HELPER_ENABLED = true;');
                scriptText = scriptText.replace(
                    'window.LICENSOR_HELPER_ENABLED = LICENSOR_HELPER_ENABLED;',
                    'window.LICENSOR_HELPER_ENABLED = true;'
                );
            }
            // ── Патчим wantedFine и fine: открываем LawsHelper вместо диалогов 681/678 ──
            // Делаем это ПОСЛЕ eval — mvdF определяет эти функции в window,
            // перезаписываем их сразу после eval.
            try { eval(scriptText); } catch (_e) {
                console.error('Ошибка выполнения ' + filename + ':', _e);
                if (filename !== fkonstFilename) _ahkNotify(false);
                throw _e;
            }
            // Прокидываем LICENSOR_HELPER_ENABLED в window после eval
            window.LICENSOR_HELPER_ENABLED = LICENSOR_HELPER_ENABLED;
            if (typeof onSuccess === 'function') onSuccess();
            // ── Перехват window.showUkInputDialog (РОЗЫСК) ───────────────────
            // Вызывается mvdF при action === 'wantedFine'.
            // Открываем LawsHelper в режиме 'wanted' — только таб РОЗЫСК.
            var _origShowUk = window.showUkInputDialog;
            window.showUkInputDialog = function(targetId) {
                window._duranWantedTargetId = (targetId !== undefined) ? targetId : -1;
                window._duranOpenMode = 'wanted';
                window.openInterface('Zkm');
            };
            window._origShowUkInputDialog = _origShowUk;
            // ── Перехват window.showKoapTypeMenu (ШТРАФ) ─────────────────────
            // Вызывается mvdF при action === 'fine'.
            // Открываем LawsHelper в режиме 'fine' — только таб ШТРАФЫ.
            var _origShowKoap = window.showKoapTypeMenu;
            window.showKoapTypeMenu = function(targetId) {
                window._duranFineTargetId = (targetId !== undefined) ? targetId : -1;
                window._duranOpenMode = 'fine';
                window.openInterface('Zkm');
            };
            window._origShowKoapTypeMenu = _origShowKoap;
            // ── END перехваты ─────────────────────────────────────────────────
            // Явно устанавливаем window.AUTO_GRAB после eval
            if (AUTO_GRAB) window.AUTO_GRAB = true;
            console.log(`[PRAVO] Скрипт ${filename} загружен и выполнен успешно`);
            if (filename !== fkonstFilename) _ahkNotify(true);
        } else {
            if (tried + 1 < variants.length) {
                console.log(`[PRAVO] HTTP ${xhr.status} для ${url} — пробую другой вариант кодирования пути`);
                loadScriptFromGitHub(username, repo, folder, filename, retries, onSuccess, tried + 1);
                return;
            }
            console.error(`[PRAVO] HTTP error! status: ${xhr.status} для ${url}`);
            if (retries > 0) {
                console.log(`[PRAVO] Повторная попытка... Осталось попыток: ${retries - 1}`);
                setTimeout(() => loadScriptFromGitHub(username, repo, folder, filename, retries - 1, onSuccess), 2000);
            } else {
                console.error(`[PRAVO] Не удалось загрузить скрипт AHK ${filename} после всех попыток`);
                _ahkNotify(false);
            }
        }
    };
    xhr.onerror = function() {
        console.error(`[PRAVO] Ошибка сети при загрузке скрипта ${filename} с ${url}`);
        if (retries > 0) {
            console.log(`[PRAVO] Повторная попытка... Осталось попыток: ${retries - 1}`);
            setTimeout(() => loadScriptFromGitHub(username, repo, folder, filename, retries - 1, onSuccess), 2000);
        } else {
            console.error(`[PRAVO] Не удалось загрузить скрипт AHK ${filename} после всех попыток`);
            _ahkNotify(false);
        }
    };
    xhr.send();
}

// ── АВТО-ВВОД ПАРОЛЯ (мгновенный, без показа окна авторизации) ─────────
// Как работает:
//  1. Перехватываем window.openInterface: в момент, когда сервер открывает
//     "Authorization" со страницей "auth", СРАЗУ (синхронно, до отрисовки)
//     прячем окно (visibility:hidden) и шлём на сервер OnAuthorizationStart
//     с паролем — ровно то же, что делает кнопка «Войти» (Login.play()).
//  2. Окно прячется ТОЛЬКО через visibility — анимации появления идут под
//     скрытием и к моменту показа уже закончены, поэтому окно возвращается
//     мгновенно, без повторного fade.
//  3. Ошибка пароля / окно кода 2FA приходят с сервера как вызов методов
//     Login.setError / Login.setStage. Мы оборачиваем их: окно показывается
//     СИНХРОННО ПЕРЕД тем, как Vue отрисует ошибку, и текст ошибки
//     появляется точно так же, как в оригинале.
//  4. Если сервер после нашей отправки просто переоткрыл окно авторизации —
//     оно показывается сразу (без скрытия и без повторной отправки).
//  5. Запасные пути: MutationObserver по ошибке/полю пароля и таймер
//     AUTO_PASSWORD_REVEAL_MS. После ошибки повторов нет (RETRY_BLOCK_MS).
if (AUTO_PASSWORD) {
    (function setupAutoPassword() {
        var AUTO_PASSWORD_REVEAL_MS = 8000;   // не дождались закрытия окна — показать его
        var RETRY_BLOCK_MS          = 60000;  // после ошибки пароля авто-вход отключён на это время
        var MIN_GAP_MS              = 3000;   // защита от спама попытками
        var REOPEN_FAIL_MS          = 20000;  // окно переоткрыто так быстро после отправки — вход не прошёл
        var HIDE_CLASS = 'pravo-autologin';

        var sent = false, blockUntil = 0, lastSend = 0, revealTimer = null, errObs = null, hideToken = 0;
        // ── Курсор ──────────────────────────────────────────────────────────
        // Пока идёт авто-вход, курсор не нужен ни окну авторизации, ни экрану загрузки,
        // который сервер открывает сразу после верного пароля (Authorization:ShowLoading →
        // SHOW_INTERFACE "Loading" "[3000]"). Игра включает курсор в showInterface() через
        // setCursorStatus(<имя интерфейса>, true), поэтому гасим эти вызовы для обоих имён.
        // Возвращаем курсор только если окно авторизации реально показано (ошибка/код/таймаут).
        var CURSOR_HOLD_NAMES = { Authorization: 1, Loading: 1 };
        var CURSOR_HOLD_MAX_MS = 60000;   // страховка: удержание никогда не живёт дольше
        var CURSOR_GRACE_MS    = 5000;    // окно закрыто, а Loading ещё не открылся — ждём его
        var cursorHold = false, holdTimer = null;
        function holdOn()  { cursorHold = true; clearTimeout(holdTimer); holdTimer = setTimeout(holdOff, CURSOR_HOLD_MAX_MS); }
        function holdOff() { cursorHold = false; clearTimeout(holdTimer); holdTimer = null; }
        function holdGrace() { clearTimeout(holdTimer); holdTimer = setTimeout(holdOff, CURSOR_GRACE_MS); }
        function isOpen(n) { try { return !!window.getInterfaceStatus(n); } catch (e) { return false; } }
        // Окно авторизации действительно на экране (не закрыто и не перекрыто экраном Loading)
        function authOnScreen() {
            try {
                if (!isOpen('Authorization') || isOpen('Loading')) return false;
                var c = window.component && window.component('Authorization');
                return !c || c.show !== false;
            } catch (e) { return false; }
        }
        var patched = (typeof WeakSet === 'function') ? new WeakSet() : null;

        // CSS: только visibility. Анимации/переходы НЕ трогаем — иначе при показе
        // они проигрываются заново и окно «возвращается» с задержкой.
        var st = document.createElement('style');
        st.textContent =
            'html.' + HIDE_CLASS + ' .authorization,' +
            'html.' + HIDE_CLASS + ' .authorization *{visibility:hidden!important}';
        (document.head || document.documentElement).appendChild(st);

        function isHidden() { return document.documentElement.classList.contains(HIDE_CLASS); }
        function hideUI() { hideToken++; holdOn(); document.documentElement.classList.add(HIDE_CLASS); }

        function showUI() {
            document.documentElement.classList.remove(HIDE_CLASS);
            if (cursorHold) {
                if (authOnScreen()) {
                    // Окно возвращается (ошибка пароля / код 2FA / таймаут) — включаем курсор так,
                    // как это сделала бы игра при показе окна.
                    holdOff();
                    try { if (typeof window.setCursorStatus === 'function') window.setCursorStatus('Authorization', true, false); }
                    catch (e) { console.error('[PRAVO AHK AUTO-PWD] cursor show error:', e); }
                } else if (isOpen('Loading')) {
                    // идёт загрузка после верного пароля — держим, снимется при закрытии Loading
                } else {
                    holdGrace();   // окно уже закрыто; Loading мог ещё не открыться
                }
            }
            clearTimeout(revealTimer); revealTimer = null;
            if (errObs) { errObs.disconnect(); errObs = null; }
        }

        // Снять скрытие после закрытия окна (успешный вход) — когда его DOM уже исчез
        function releaseWhenGone() {
            var token = hideToken, t0 = Date.now();
            (function chk() {
                if (token !== hideToken) return;
                if (!document.querySelector('.authorization') || Date.now() - t0 > 1500) { showUI(); return; }
                setTimeout(chk, 16);
            })();
        }

        // Сервер сообщил о проблеме (ошибка пароля, код 2FA) — показать окно СРАЗУ
        function onServerProblem(why) {
            if (!isHidden() && !sent) return;
            blockUntil = Date.now() + RETRY_BLOCK_MS;
            showUI();
            console.log('[PRAVO AHK AUTO-PWD] ' + why + ' — окно показано' + (sendAt ? ' (+' + (Date.now() - sendAt) + ' мс после отправки)' : ''));
        }

        // Оборачиваем методы компонента Login: setError / setStage вызывает сервер
        function patchAuth(c) {
            try {
                var inst = c && c.$refs && c.$refs.auth;
                if (!inst) return;
                if (patched) { if (patched.has(inst)) return; patched.add(inst); }
                else { if (inst.__pravoP) return; inst.__pravoP = true; }

                var oe = inst.setError;
                if (typeof oe === 'function') {
                    inst.setError = function() {
                        onServerProblem('Ошибка от сервера');   // ДО отрисовки ошибки
                        return oe.apply(this, arguments);
                    };
                }
                var os = inst.setStage;
                if (typeof os === 'function') {
                    inst.setStage = function(stage) {
                        if (stage > 1) onServerProblem('Требуется код');
                        return os.apply(this, arguments);
                    };
                }
            } catch (e) { console.error('[PRAVO AHK AUTO-PWD] patch error:', e); }
        }
        function tryPatch() {
            try { var c = window.interface && window.interface('Authorization'); if (c) patchAuth(c); } catch (e) {}
        }

        // Запасной наблюдатель: ошибка / код / регистрация появились в DOM → показать окно
        function watchProblems() {
            if (errObs) errObs.disconnect();
            errObs = new MutationObserver(function() {
                tryPatch();
                var hasErr = document.querySelector('.authorization-field__error');
                if (hasErr || document.querySelector('.login-code, .registration')) {
                    if (hasErr) blockUntil = Date.now() + RETRY_BLOCK_MS;
                    showUI();
                    console.log('[PRAVO AHK AUTO-PWD] Нужен ручной ввод — окно показано');
                }
            });
            errObs.observe(document.body || document.documentElement, { childList: true, subtree: true });
        }

        function canAuto() {
            var now = Date.now();
            return !sent && now >= blockUntil && (now - lastSend) >= MIN_GAP_MS &&
                   typeof window.sendClientEvent === 'function' && window.gm;
        }

        // Окно Authorization грузится лениво: пока Login не смонтирован, window.interface('Authorization')
        // возвращает false, а серверный вызов interface("Authorization").$refs.auth.setError(...)
        // падает с TypeError и ошибка ТЕРЯЕТСЯ. Если пароль ушёл раньше монтирования, а ответ сервера
        // (особенно на быстром/локальном сервере) пришёл раньше Login — окно вернулось бы только по таймеру.
        // Поэтому шлём пароль, когда Login уже готов и его setError обёрнут.
        var LOGIN_READY_MAX_MS = 3000;   // не дождались монтирования — шлём как есть (запасной путь)
        var sendAt = 0, openAt = 0, fireToken = 0;

        function loginReady() {
            try {
                var c = window.interface && window.interface('Authorization');
                return !!(c && c.$refs && c.$refs.auth);
            } catch (e) { return false; }
        }

        function doSend() {
            sendAt = Date.now();
            lastSend = sendAt;
            clearTimeout(revealTimer);
            revealTimer = setTimeout(showUI, AUTO_PASSWORD_REVEAL_MS);
            window.sendClientEvent(window.gm.EVENT_EXECUTE_PUBLIC, 'OnAuthorizationStart', AUTO_PASSWORD);
            console.log('[PRAVO AHK AUTO-PWD] Пароль отправлен (Login готов через ' + (sendAt - openAt) + ' мс)');
        }

        function fire() {
            try {
                sent = true; openAt = Date.now();
                var token = ++fireToken;
                watchProblems();
                revealTimer = setTimeout(showUI, AUTO_PASSWORD_REVEAL_MS + LOGIN_READY_MAX_MS);
                (function waitReady() {
                    if (token !== fireToken || !sent) return;          // окно уже закрыто/перезапущено
                    tryPatch();
                    if (loginReady() || Date.now() - openAt >= LOGIN_READY_MAX_MS) {
                        try { doSend(); } catch (e) { showUI(); console.error('[PRAVO AHK AUTO-PWD] Ошибка авто-входа:', e); }
                        return;
                    }
                    setTimeout(waitReady, 8);
                })();
            } catch (e) {
                showUI();
                console.error('[PRAVO AHK AUTO-PWD] Ошибка авто-входа:', e);
            }
        }

        function isLoginParams(params) {
            var p = params;
            if (typeof p === 'string') {
                try { p = JSON.parse(p.replace(/\n/, '\\n')); } catch (e) { return false; }
            }
            return !!p && p[0] === 'auth';
        }

        // Ставим обёртку на window[prop]; если функция ещё не определена — ждём присвоения
        function hook(prop, factory) {
            var cur = window[prop];
            if (typeof cur === 'function') { window[prop] = factory(cur); return; }
            var val;
            Object.defineProperty(window, prop, {
                configurable: true, enumerable: true,
                get: function() { return val; },
                set: function(v) { val = (typeof v === 'function') ? factory(v) : v; }
            });
        }

        // Любое обращение к window.interface('Authorization') (в т.ч. от сервера) — патчим Login
        hook('interface', function(orig) {
            return function(name) {
                var c = orig.apply(this, arguments);
                if (name === 'Authorization' && c) patchAuth(c);
                return c;
            };
        });

        hook('openInterface', function(orig) {
            return function(name, params) {
                var go = false;
                if (name === 'Authorization' && !window.getInterfaceStatus('Authorization') &&
                    isLoginParams(params)) {
                    if (lastSend && (Date.now() - lastSend) < REOPEN_FAIL_MS) {
                        // Сервер переоткрыл окно сразу после отправки → вход не прошёл.
                        // Показываем окно сразу, как в оригинале, без повторов.
                        blockUntil = Date.now() + RETRY_BLOCK_MS;
                        showUI();
                    } else if (canAuto()) {
                        go = true;
                        hideUI(); // ДО открытия — первый кадр уже без окна
                    }
                }
                // Новое окно авторизации БЕЗ автовхода (сервер переоткрыл окно после ошибки) —
                // курсор должен включиться игрой как обычно: остаток подавления сбрасываем.
                if (name === 'Authorization' && !go && !isOpen('Authorization')) holdOff();
                var r = orig.apply(this, arguments);
                if (name === 'Authorization') {
                    tryPatch();
                    setTimeout(tryPatch, 0);
                }
                if (go) fire();
                return r;
            };
        });

        // Курсор: пока окно авторизации спрятано автовходом — игра не должна включать курсор.
        // Игра делает это в showInterface() через window.setCursorStatus('Authorization', true, ...).
        hook('setCursorStatus', function(orig) {
            return function(name, status) {
                if (cursorHold && CURSOR_HOLD_NAMES[name] && (status === true || status === 1)) {
                    return;   // курсор не включаем; вернём его в showUI(), если понадобится ручной ввод
                }
                return orig.apply(this, arguments);
            };
        });

        hook('closeInterface', function(orig) {
            return function(name) {
                if (name === 'Authorization') {
                    sent = false;
                    var r = orig.apply(this, arguments);
                    if (isHidden()) releaseWhenGone(); else showUI();
                    return r;
                }
                if (name === 'Loading') {
                    var r2 = orig.apply(this, arguments);
                    if (cursorHold) {
                        holdOff();   // загрузка закончилась — удержание не нужно
                        // если под ней оказалось окно авторизации — вернуть ему курсор как обычно
                        if (authOnScreen()) { try { window.setCursorStatus('Authorization', true, false); } catch (e) {} }
                    }
                    return r2;
                }
                return orig.apply(this, arguments);
            };
        });

        // Запасной путь (окно появилось не через openInterface)
        function fallbackCheck() {
            if (sent || !canAuto()) return;
            if (document.querySelector('.authorization-field__input[type="password"]')) {
                hideUI();
                fire();
                tryPatch();
            }
        }
        var observer = new MutationObserver(fallbackCheck);
        function startObserver() {
            observer.observe(document.body, { childList: true, subtree: true });
            fallbackCheck();
        }
        if (document.body) startObserver();
        else document.addEventListener('DOMContentLoaded', startObserver);
    })();
}
// ── END АВТО-ВВОД ПАРОЛЯ ──────────────────────────────────────

// Запуск: сначала fkonst.js (из MVD AHK — там он хранится), затем pravo.js
var loadMainAndPanel = function () {
    loadScriptFromGitHub(username, repo, folder, filename, 5, function () {
        loadScriptFromGitHub(username, repo, 'MVD AHK', 'intbrowse.js'); // панель /int, /intbrowse
    });
};
if (!AHK_DIAG.skipFkonst) {
    loadScriptFromGitHub(username, repo, fkonstFolder, fkonstFilename, 5, function() {
        if (!AHK_DIAG.skipPravo) loadMainAndPanel();
    });
} else if (!AHK_DIAG.skipPravo) {
    loadMainAndPanel();
}
// ── Мышь/колесо для MENU_KEY, GIVELIC_KEY, REISSUE_KEY ───────
// Клавиатурные обработчики этих хоткеев живут в mvdF.js / pravo.js (keydown, общий матчер _hkMatch).
// Колесо и кнопки мыши keydown не ловит — регистрируем здесь тем же матчером (строгие модификаторы).
(function() {
    var CLICK_MAX_MS = 400; // удержание дольше = камера GTA, не хоткей
    function pravoOnly(fn) { return function() { if (window._isPravoSkin && window._isPravoSkin()) fn(); }; }
    function register(tag, combo, action) {
        var h = _hkParse(combo);
        if (!h) return;
        if (h.main === 'wheelup' || h.main === 'wheeldown') {
            window.addEventListener('wheel', function(e) {
                if (!_hkMatch(e, combo)) return;
                e.preventDefault && e.preventDefault();
                action();
            }, { passive: false, capture: true });
            console.log('[PRAVO ' + tag + '] Колесо зарегистрировано: ' + combo);
        } else if (h.main === 'mousemiddle' || h.main === 'mouseback' || h.main === 'mouseforward') {
            var downAt = {};
            window.addEventListener('mousedown', function(e) { downAt[e.button] = Date.now(); }, true);
            window.addEventListener('mouseup', function(e) {
                var t0 = downAt[e.button]; downAt[e.button] = 0;
                if (!t0 || Date.now() - t0 > CLICK_MAX_MS) return;
                if (!_hkMatch(e, combo)) return;
                e.preventDefault && e.preventDefault();
                action();
            }, true);
            console.log('[PRAVO ' + tag + '] Кнопка мыши зарегистрирована: ' + combo + ' (клик ≤ ' + CLICK_MAX_MS + ' мс)');
        }
        // обычная клавиша — обрабатывается keydown-обработчиком в mvdF.js / pravo.js
    }
    if (MENU_KEY) register('MENU-KEY', MENU_KEY, pravoOnly(function() {
        // sendChatInput доступен после загрузки mvdF.js
        if (typeof window.sendChatInput === 'function') window.sendChatInput('/dahk');
    }));
    if (GIVELIC_KEY) register('GIVELIC-KEY', GIVELIC_KEY, pravoOnly(function() {
        window.showGiveLicIdInputDialog && window.showGiveLicIdInputDialog();
    }));
    if (AUTO_REISSUE_LIC && REISSUE_KEY) register('REISSUE-KEY', REISSUE_KEY, pravoOnly(function() {
        // вся логика (snAdd, __mvdPrevSendChatInput) живёт в pravo.js
        window._pravoDoReissue && window._pravoDoReissue();
    }));
})();

})()
