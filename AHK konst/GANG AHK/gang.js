// ═══════════════════════════════════════════════════════════════════════
// gang.js — АХК «Банда» (beta 1.0)
//
// Подгружается загрузчиком LoadGang.js (его вставляет установщик) после fkonst.js.
// Умеет:
//   1) Авто-угон — сам решает головоломку интерфейса «Hacking»
//      (модуль AUTO HACK перенесён сюда из fkonst.js — в fkonst.js его больше нет).
//      Моментальный вариант — окно и курсор не появляются, ответ уходит серверу сразу.
//      Одновременно работает только один из двух режимов авто-угона.
//   2) Авто перебив VIN (только Hassle mobile) — сам тапает по прогресс-бару
//      перебива VIN (ProgressBar) с безопасным интервалом. На ПК пункта нет.
//   3) Меню АХК — открывается хоткеем MENU_KEY или командой /dahk,
//      в нём авто-угон и (на мобилке) авто перебив VIN включаются и выключаются.
//   4) Авто F (для тестового сервера) — обычный: пока открыт «QTE», сам нажимает F;
//      моментальный: окно не открывается, серверу сразу уходит «пройдено».
//      В меню у авто-угона и авто F свои подменю, включается один режим из двух.
//   5) Авто танцы — сам жмёт кнопки урока танца (интерфейс «DanceTrack»).
//      Обычный: нажатие с небольшой случайной паузой; моментальный: нажатие сразу,
//      как только появилась кнопка. Включается один режим из двух.
//   + команды /console (консоль разработчика) и /int (просмотрщик интерфейсов из fkonst.js).
//
// По умолчанию авто-угон, авто перебив VIN и авто танцы ВЫКЛЮЧЕНЫ — включаются из меню.
// ═══════════════════════════════════════════════════════════════════════

// ═══════════ AHK-ACCESS:BEGIN — единый список доступа (файл Dostup.txt) ═══════════
// Ники и HWID живут в ОДНОМ месте — «AHK konst/Dostup/Dostup.txt» (формат описан в шапке файла):
//     Ник : где : HWID        — здесь нужны только «Ник» и «где», HWID читает установщик.
// Этот блок одинаков во всех AHK (mvdF, fsin, pravo, fsb, gang, fkonst): первый запущенный
// скрипт скачивает файл, остальные берут готовый window.AhkAccess и повторно не качают.
// Не удалось скачать список (нет сети / GitHub лёг) → доступ закрыт, в игре покажется уведомление.
if (!window.AhkAccess) {
    (function () {
        var REPO   = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/';
        var FOLDER = 'AHK konst/Dostup', FILE = 'Dostup.txt';
        // Как и в Load*.js: Radmir CRMP (CEF) хочет одно кодирование пути (%20), Unreal-клиент (Gameface) —
        // двойное (%2520). Пробуем по очереди, рабочий вариант запоминается в общем window.__ghEncVariant.
        function urlFor(idx) {
            var e = function (s) { return idx ? encodeURIComponent(encodeURIComponent(s)) : encodeURIComponent(s); };
            return REPO + e(FOLDER) + '/' + e(FILE) + '?_=' + Date.now();
        }
        var ALL   = ['mvd', 'fsin', 'pravo', 'fsb', 'gang', 'fkonst']; // что значит «*» (int сюда НЕ входит)
        var KNOWN = ALL.concat(['int']);
        var table = null, failed = false, waiters = [];

        // Текст списка → { ник: { mvd: true, fsin: true, ... } }.
        // Третье поле (HWID) здесь не нужно; строки с ником «?» (ПК без известного ника) в игре не действуют.
        function parse(text) {
            var t = Object.create(null), nicks = 0;
            String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (raw, i) {
                var line = raw.replace(/(#|\/\/).*$/, '').trim();
                if (!line) return;
                var m = line.match(/^([^\s:=,;]+(?:\s*,\s*[^\s:=,;]+)*)\s*[:=\s]\s*(.+)$/);
                if (!m) {
                    console.warn('[AhkAccess] строка ' + (i + 1) + ' не разобрана (нужно «Ник : где : HWID»): ' + raw);
                    return;
                }
                var names = m[1], rest = m[2], cut = rest.indexOf(':');
                if (cut !== -1) rest = rest.slice(0, cut);            // всё после второго «:» — HWID, игре не нужен
                var list = names.split(/\s*,\s*/).filter(function (n) { return n !== '?' && n !== '-'; });
                if (!list.length) return;             // HWID без ника — только для установщика
                var set = Object.create(null), ok = 0;
                rest.toLowerCase().split(/[\s,;+]+/).filter(Boolean).forEach(function (s) {
                    if (s === '*' || s === 'all' || s === 'все') {
                        ALL.forEach(function (a) { set[a] = true; });
                        ok++;
                    } else if (KNOWN.indexOf(s) !== -1) {
                        set[s] = true;
                        ok++;
                    } else {
                        console.warn('[AhkAccess] строка ' + (i + 1) + ': неизвестный AHK «' + s +
                                     '» (ник ' + names + '). Допустимо: * ' + KNOWN.join(' '));
                    }
                });
                if (!ok) return;
                list.forEach(function (nick) {          // ники одной строки получают одни и те же доступы
                    if (!t[nick]) { t[nick] = Object.create(null); nicks++; }
                    for (var k in set) t[nick][k] = true;   // один ник в нескольких строках — доступы складываются
                });
            });
            return { table: t, nicks: nicks };
        }

        function flush() {
            var w = waiters; waiters = [];
            w.forEach(function (cb) { try { cb(failed); } catch (e) { console.error('[AhkAccess]', e); } });
        }

        function load(left, tried) {
            var idx = (((window.__ghEncVariant | 0) + tried) % 2);
            function retry(why) {
                console.warn('[AhkAccess] не удалось скачать список (' + why + '), осталось попыток: ' + left);
                if (left > 0) { setTimeout(function () { load(left - 1, tried + 1); }, 2000); return; }
                console.error('[AhkAccess] список доступа недоступен — доступ закрыт.');
                failed = true; table = Object.create(null); flush();
            }
            var x;
            try {
                x = new XMLHttpRequest();
                x.open('GET', urlFor(idx), true);
                x.timeout = 10000;
            } catch (e) { retry('XHR: ' + e.message); return; }
            x.onload = function () {
                if (x.status < 200 || x.status >= 300) { retry('HTTP ' + x.status); return; }
                window.__ghEncVariant = idx;
                var r = parse(x.responseText);
                table = r.table; failed = false;
                console.log('[AhkAccess] список доступа загружен, ников: ' + r.nicks);
                flush();
            };
            x.onerror   = function () { retry('сеть'); };
            x.ontimeout = function () { retry('таймаут'); };
            try { x.send(); } catch (e) { retry('XHR: ' + e.message); }
        }

        window.AhkAccess = {
            // cb(failed) — вызовется, когда список скачан (или стало ясно, что не скачать)
            whenReady: function (cb) { if (table) cb(failed); else waiters.push(cb); },
            // есть ли у ника доступ к scope (mvd | fsin | pravo | fsb | gang | fkonst | int)
            has: function (scope, nick) { return !!(table && nick && table[nick] && table[nick][scope]); }
        };
        load(5, 0);
    })();
}
// ═══════════ AHK-ACCESS:END ═══════════

const NICK_CHECK_ENABLED = true; // ← false = проверка выключена, скрипт доступен всем

// Кто допущен — решает единый список «Dostup.txt» (папка «AHK konst/Dostup»), а не этот файл.
// Ключ этого AHK в списке:
const AHK_SCOPE = 'gang';
function _accessCheck(nick, cb) {
    window.AhkAccess.whenReady(function (failed) {
        cb(window.AhkAccess.has(AHK_SCOPE, nick), failed);
    });
}

// Показ уведомления о запрете доступа.
// Приоритет: QuestsProgressInfo (HUD) → родной тост → чат.
function _showAccessDenied(nick, loadFailed) {
    var title = "AHK — Доступ запрещён";
    var text  = loadFailed ? "Не удалось загрузить список доступа AHK. Проверьте интернет." : "Ник " + nick + " не в списке AHK. Обратитесь к создателю.";
    var shown = false;

    function tryShow() {
        if (shown) return;

        // 1) QuestsProgressInfo — HUD-уведомление (правый верхний угол)
        try {
            if (typeof window.openInterface === 'function') {
                // Пропускаем если интерфейс занят активным квестом
                var questBusy = window.getInterfaceStatus && window.getInterfaceStatus("QuestsProgressInfo");
                if (!questBusy) {
                    // Новый QuestsProgressInfo (список заданий): openParams = [категории, задачи].
                    //   категория: [title, id, type (0 main | 1 sub), priority]
                    //   задача:    [categoryId, id, title, text, current, max, mode, completed, pinned, unit]
                    // Лимиты игры: заголовок до 28 символов, текст до 76 (дальше «...»). max = 0 → без шкалы прогресса.
                    // Старый формат [false, 0, 1, title, text, ...] новый интерфейс не понимает: карточка пустая и не рисуется.
                    window.openInterface("QuestsProgressInfo", JSON.stringify([
                        [[title, 990001, 0, 99]],
                        [[990001, 990001, title, text, 0, 0, 0, false, false, ""]]
                    ]));
                    setTimeout(function () {
                        try { window.closeInterface("QuestsProgressInfo"); } catch (e) {}
                    }, 15000);
                    shown = true;
                    console.warn('[gang] 🚫 Доступ запрещён: ник "' + nick + '" не в списке.');
                    return;
                }
            }
        } catch (e) {}

        // 2) Родной тост игры (красный). Позиция — как у остальных АХК: left 0vh, верх тоста на уровне bottom 32.56vh + высота тоста.
        if (typeof window.pushToast === 'function') {
            try {
                try {
                    var _st = document.getElementById('ahk-toast-pos');
                    if (!_st) { _st = document.createElement('style'); _st.id = 'ahk-toast-pos'; (document.head || document.documentElement).appendChild(_st); }
                    // bottom = TIMER_BOTTOM_VH (32.56) + TOAST_H_VH (4.08) − высота .toast-wrapper (1.48)
                    _st.textContent = '.toast-stack_bottom-left{left:calc(0vh + var(--special-offset, 0vw)) !important;bottom:35.16vh !important;right:auto !important;top:auto !important;}';
                    setTimeout(function () { try { if (_st.parentNode) _st.parentNode.removeChild(_st); } catch (e) {} }, 18000);
                } catch (e) {}
                window.pushToast([false, title + ' — ' + text, 2, 15000, 3, [0, 0]]);
                shown = true;
                console.warn('[gang] 🚫 Доступ запрещён (тост): ник "' + nick + '".');
                return;
            } catch (e) {}
        }

        // 3) Fallback — сообщение в чат (работает всегда)
        if (typeof window.onChatMessage === 'function') {
            try {
                window.onChatMessage('{FF3333}[AHK] {FFFFFF}' + title + ': ' + text, [0, 0, 'FF3333']);
                shown = true;
                console.warn('[gang] 🚫 Доступ запрещён (чат): ник "' + nick + '".');
            } catch (e) {}
        }
    }

    // Первая попытка сразу
    tryShow();

    // Если не получилось — повторяем каждые 500мс до 5 секунд
    // (даём время загрузиться интерфейсам)
    if (!shown) {
        var attempts = 0;
        var retryTimer = setInterval(function () {
            attempts++;
            tryShow();
            if (shown || attempts >= 10) {
                clearInterval(retryTimer);
                if (!shown) console.warn('[gang] 🚫 Ник "' + nick + '" — уведомление показать не удалось.');
            }
        }, 500);
    }
}

(function _nickCheck(callback) {
    // Если проверка отключена — сразу запускаем скрипт для всех
    if (!NICK_CHECK_ENABLED) {
        console.log('[gang] ⚠️ Проверка ника ОТКЛЮЧЕНА (NICK_CHECK_ENABLED = false) — скрипт доступен всем.');
        callback();
        return;
    }

    function getNick() {
        try {
            var n = window.App && window.App.$store &&
                    window.App.$store.getters &&
                    window.App.$store.getters['player/nickName'];
            // Игнорируем дефолтное значение стора ("Name_Surname")
            if (n && n !== "Name_Surname" && n !== "Имя_Фамилия") return n;
            return null;
        } catch (e) { return null; }
    }

    var nick = getNick();
    if (nick) {
        _accessCheck(nick, function (ok, failed) { if (ok) callback(); else _showAccessDenied(nick, failed); });
        return;
    }

    // Ник появляется в сторе только когда игрок реально зашёл на сервер (на входе может
    // быть очередь — минуты). Поэтому НЕ опрашиваем в цикле, а подписываемся на стор:
    // store.watch срабатывает в момент появления ника, скрипт стартует сразу.
    // Лимита по времени нет. Страховка — проверка раз в 5 сек (если подписка не удалась —
    // раз в 500мс, пока не появится стор).
    var _done = false, _unwatch = null, _slow = null;
    function _tryStart() {
        if (_done) return true;
        var n = getNick();
        if (!n) return false;
        _done = true;
        try { if (_unwatch) _unwatch(); } catch (e) {}
        _unwatch = null;
        if (_slow) { clearTimeout(_slow); _slow = null; }
        _accessCheck(n, function (ok, failed) { if (ok) callback(); else _showAccessDenied(n, failed); });
        return true;
    }
    (function _arm() {
        if (_done) return;
        var st = window.App && window.App.$store;
        if (!_unwatch && st && typeof st.watch === 'function') {
            try {
                _unwatch = st.watch(
                    function (s, g) { return g['player/nickName']; },
                    function () { _tryStart(); }
                );
                console.log('[gang] ⏳ Жду ник (вход на сервер/очередь) — подписка на стор активна.');
            } catch (e) { _unwatch = null; }
        }
        if (_tryStart()) return;
        _slow = setTimeout(_arm, _unwatch ? 5000 : 500);
    })();
})(function () {
// ── КОНЕЦ ПРОВЕРКИ НИКА — всё ниже выполняется только если ник прошёл проверку ──

// Хоткей открытия меню АХК — подставляется установщиком (через LoadGang.js).
// Примеры: "Alt+0", "F6", "Numpad1", "WheelUp", "Alt+MouseMiddle". Пусто = только /dahk.
var MENU_KEY = "Alt+0";

// ── Универсальный матчер хоткеев (по физической клавише e.code, не зависит от раскладки) ──
var _HK_ALIAS = {up:'arrowup',down:'arrowdown',left:'arrowleft',right:'arrowright',esc:'escape'};
var _HK_PUNCT = {'-':'minus','=':'equal','[':'bracketleft',']':'bracketright',';':'semicolon',"'":'quote',',':'comma','.':'period','/':'slash','\\':'backslash','`':'backquote'};
var _HK_BTN = {0:'mouseleft',1:'mousemiddle',2:'mouseright',3:'mouseback',4:'mouseforward'};
var _hkCache = {};
function _hkParse(combo) {
    if (!combo) return null;
    if (_hkCache[combo]) return _hkCache[combo];
    var s = String(combo).trim(), parts = s.toLowerCase().split('+').map(function (x) { return x.trim(); }), main = '';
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
    return code === m || key === m;   // F1-F24, Numpad*, Space, Tab, Home, ...
}
function _hkMatch(e, combo) {
    var h = _hkParse(combo);
    if (!h || !h.main) return false;
    if (h.alt !== !!e.altKey || h.ctrl !== !!e.ctrlKey || h.shift !== !!e.shiftKey) return false;
    return _hkMainMatch(e, h.main);
}
// Печатаем в чате/поле ввода — «голые» клавиши не должны срабатывать как хоткей
function _hkTyping(e) {
    var t = e.target; if (!t || !t.tagName) return false;
    var editable = t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
    return editable && !e.altKey && !e.ctrlKey;
}

// Ждём, пока игра создаст нужные функции, и только потом вешаем хуки
// (иначе обёртка над ещё не существующей функцией сломала бы её).
function _waitFor(cond, cb, maxTries) {
    var tries = 0;
    (function tick() {
        var ok = false;
        try { ok = cond(); } catch (e) {}
        if (ok) { cb(); return; }
        if (++tries < (maxTries || 120)) setTimeout(tick, 500);
        else console.warn('[GANG] Не дождались функций игры — модуль не запущен');
    })();
}

// Короткое экранное уведомление (тот же GameText, что у остальных АХК)
function _gangNote(text) {
    try {
        var gt = window.interface && window.interface('GameText');
        if (gt && typeof gt.add === 'function') gt.add(JSON.stringify([3, text, 2500, 0, 0, true, false, 2]));
    } catch (e) {}
}

// ════════════════════════════════════════════════════════════════════════
// АВТО-УГОН  (AUTO HACK, раньше жил в fkonst.js)
// При открытии интерфейса «Hacking» сам решает головоломку
// с человекоподобными задержками между свапами.
// ════════════════════════════════════════════════════════════════════════
var autoHack = {
    enabled: false,   // вкл/выкл из меню АХК
    solving: false,
    solveTimer: null
};

function _hackStopSolving() {
    autoHack.solving = false;
    if (autoHack.solveTimer) {
        clearTimeout(autoHack.solveTimer);
        autoHack.solveTimer = null;
    }
}

function _hackStartSolving() {
    if (!autoHack.enabled || autoHack.solving) return;

    try {
        if (typeof window.getInterfaceStatus === 'function' &&
            !window.getInterfaceStatus('Hacking')) {
            return;
        }
    } catch (e) { return; }

    var hacking = window.interface('Hacking');
    if (!hacking) {
        setTimeout(_hackStartSolving, 200);
        return;
    }

    autoHack.solving = true;
    console.log('[AUTO-HACK] Начинаю решение головоломки');
    _hackSolveStep(hacking);
}

// Один шаг решения (рекурсивный через setTimeout)
function _hackSolveStep(hacking) {
    if (!autoHack.solving || !autoHack.enabled) {
        _hackStopSolving();
        return;
    }

    // Защита: интерфейс закрыт или уничтожен
    try {
        if (typeof window.getInterfaceStatus === 'function' &&
            !window.getInterfaceStatus('Hacking')) {
            _hackStopSolving();
            return;
        }
    } catch (e) {
        _hackStopSolving();
        return;
    }

    if (!hacking || !hacking.computerMatrix || !hacking.correctMatrix) {
        _hackStopSolving();
        return;
    }

    var correct = hacking.correctSequence;
    var current = hacking.computerSequence;

    if (!correct || !current || correct.length === 0) {
        _hackStopSolving();
        return;
    }

    // Ищем первую несовпадающую позицию
    var mismatchIdx = -1;
    for (var i = 0; i < correct.length; i++) {
        if (current[i] !== correct[i]) {
            mismatchIdx = i;
            break;
        }
    }

    if (mismatchIdx === -1) {
        // Всё совпадает — головоломка решена
        autoHack.solving = false;
        console.log('[AUTO-HACK] ✅ Головоломка решена!');
        return;
    }

    // Находим, где сейчас находится нужное значение.
    // ВАЖНО: если в матрице есть дубли (одно значение на нескольких позициях),
    // нельзя брать экземпляр, который уже стоит на правильном месте —
    // это создаёт бесконечный цикл свапов.
    var targetValue = correct[mismatchIdx];
    var sourceIdx = -1;

    // Проход 1: ищем targetValue там, где он стоит НЕ на своём правильном месте
    for (var a = 0; a < current.length; a++) {
        if (current[a] === targetValue && correct[a] !== targetValue) {
            sourceIdx = a;
            break;
        }
    }

    // Проход 2 (запасной): берём любой экземпляр, кроме самой несовпавшей позиции
    if (sourceIdx === -1) {
        for (var b = 0; b < current.length; b++) {
            if (current[b] === targetValue && b !== mismatchIdx) {
                sourceIdx = b;
                break;
            }
        }
    }

    if (sourceIdx === -1) {
        console.log('[AUTO-HACK] Не удалось найти значение: ' + targetValue + ', прерываю');
        _hackStopSolving();
        return;
    }

    // Выполняем свап через метод компонента
    try {
        hacking.swapItems(mismatchIdx, sourceIdx);
    } catch (e) {
        console.log('[AUTO-HACK] Ошибка свапа: ' + e.message);
        _hackStopSolving();
        return;
    }

    // Человекоподобная задержка (350–750 мс)
    var delay = 350 + Math.floor(Math.random() * 400);
    autoHack.solveTimer = setTimeout(function () {
        _hackSolveStep(hacking);
    }, delay);
}

// ════════════════════════════════════════════════════════════════════════
// АВТО-УГОН МОМЕНТАЛЬНЫЙ
// Окно «Hacking» вообще не открывается (ни интерфейса, ни курсора): правильная
// строка приходит от сервера в параметрах открытия, и мы сразу отправляем её
// обратно тем же событием, что и само окно после решения (HackGame_OnPlayerChange).
// ════════════════════════════════════════════════════════════════════════
var autoHackFast = {
    enabled: false    // вкл/выкл из меню АХК
};

// Ответ из параметров открытия [сложность, "строка"] — разбор как в Hacking.js:
// ячейки по 2 символа, квадратная матрица.
function _hackAnswerFromParams(params) {
    try {
        var p = typeof params === 'object' ? params : JSON.parse(params.replace(/\n/, '\\n'));
        var str = p[1], cells = [];
        if (typeof str !== 'string') return null;
        for (var i = 0; i < str.length; i += 2) cells.push(str.slice(i, i + 2));
        var size = Math.floor(Math.sqrt(cells.length));
        return size ? cells.slice(0, size * size).join('') : null;
    } catch (e) { return null; }
}

// Напрямую через sendClientEventHandle: sendClientEvent молча глотает
// событие, если открыт чат, а окна у нас нет — игрок может в это время печатать.
function _hackSendAnswer(answer) {
    try {
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send(window.gm.EVENT_EXECUTE_PUBLIC, 'HackGame_OnPlayerChange', answer);
        console.log('[AUTO-HACK FAST] ✅ Ответ отправлен');
    } catch (e) {
        console.log('[AUTO-HACK FAST] Ошибка отправки: ' + e.message);
    }
}

function setAutoHackFast(on) {
    autoHackFast.enabled = !!on;
    if (autoHackFast.enabled) {
        // Два режима сразу не нужны — выключаем обычный
        autoHack.enabled = false;
        _hackStopSolving();
        // Если окно «Hacking» уже открыто — сразу отправляем ответ
        try {
            if (window.getInterfaceStatus('Hacking')) {
                _hackSendAnswer(window.interface('Hacking').correctSequence.join(''));
            }
        } catch (e) {}
    }
    _gangNote('~w~Авто-угон моментальный~n~' + (autoHackFast.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-HACK FAST] ' + (autoHackFast.enabled ? 'включён' : 'выключен'));
}

// Включить/выключить авто-угон (вызывается из меню)
function setAutoHack(on) {
    autoHack.enabled = !!on;
    if (autoHack.enabled) autoHackFast.enabled = false;
    if (!autoHack.enabled) {
        _hackStopSolving();
    } else {
        // Если окно «Hacking» уже открыто — сразу начинаем решать
        try {
            if (typeof window.getInterfaceStatus === 'function' && window.getInterfaceStatus('Hacking')) {
                setTimeout(_hackStartSolving, 300);
            }
        } catch (e) {}
    }
    _gangNote('~w~Авто-угон~n~' + (autoHack.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-HACK] ' + (autoHack.enabled ? 'включён' : 'выключен'));
}

// Хук openInterface — ловим открытие «Hacking»
_waitFor(function () { return typeof window.openInterface === 'function'; }, function () {
    var _origOpen = window.openInterface;
    window.openInterface = function (name, params) {
        // Моментальный угон: отвечаем серверу и НЕ открываем окно
        if (autoHackFast.enabled && name === 'Hacking') {
            var answer = _hackAnswerFromParams(params);
            if (answer) {
                setTimeout(function () { _hackSendAnswer(answer); }, 0);
                return Promise.resolve();
            }
            // Параметры не разобрались — открываем окно как обычно, чтобы не застрять
            console.warn('[AUTO-HACK FAST] Не удалось прочитать ответ, открываю окно');
        }
        // Моментальное Авто F: окно не открываем
        if (autoFFast.enabled && name === 'QTE') {
            setTimeout(_qteSendFinish, 0);
            return Promise.resolve();
        }
        var result = _origOpen.apply(this, arguments);
        if (autoHack.enabled && name === 'Hacking') {
            // Новое окно — сбрасываем цикл от предыдущего, иначе оно останется нерешённым
            _hackStopSolving();
            setTimeout(_hackStartSolving, 600);
        }
        if (autoVin.enabled && name === 'ProgressBar' && !autoVin.running) {
            setTimeout(_vinStart, 500);
        }
        if (autoF.enabled && name === 'QTE') {
            setTimeout(_qteStart, 500);
        }
        if ((autoDance.enabled || autoDanceFast.enabled) && name === 'DanceTrack') {
            _danceWatchStart();
        }
        return result;
    };
    console.log('[AUTO-HACK] Модуль загружен');
});

// ════════════════════════════════════════════════════════════════════════
// АВТО ПЕРЕБИВ VIN — только Hassle mobile
// В моде (auto.pwn) перебив VIN = прогресс-бар «Нажимайте Y», 20 нажатий
// (add_progress = 5 из 100). Сервер считает нажатие ошибкой, если оно пришло
// раньше чем через 700 мс после предыдущего; 5 ошибок = провал.
// На мобилке «нажатие» — тап по бару: интерфейс ProgressBar шлёт серверу
// OnProgressBarClick(index). Делаем тот же тап (pb.onBarClick).
// На ПК сервер принимает только настоящую клавишу Y, поэтому функция там
// недоступна: пункта нет в меню, включить её нельзя.
// Интервал между нажатиями 800–1100 мс (запас над 700 мс).
// Прогресс-бар у перебива VIN общий с другими (взлом дверей, рем.комплект…),
// поэтому режим включай только на время перебива.
// ════════════════════════════════════════════════════════════════════════
var autoVin = {
    enabled: false,   // вкл/выкл из меню АХК
    running: false,
    timer: null
};

// Клиент — мобильный Hassle? (App.isMobile = platform Android/iOS)
function _isMobileClient() {
    try {
        if (!window.App) return false;
        if (typeof window.App.isMobile === 'boolean') return window.App.isMobile;
        return window.App.platform === 'Android' || window.App.platform === 'iOS';
    } catch (e) { return false; }
}

function _vinStop() {
    autoVin.running = false;
    if (autoVin.timer) {
        clearTimeout(autoVin.timer);
        autoVin.timer = null;
    }
}

function _vinBarOpen() {
    try {
        return typeof window.getInterfaceStatus === 'function' && !!window.getInterfaceStatus('ProgressBar');
    } catch (e) { return false; }
}

function _vinStart() {
    if (!autoVin.enabled || autoVin.running || !_vinBarOpen()) return;

    var pb = window.interface && window.interface('ProgressBar');
    if (!pb) {
        setTimeout(_vinStart, 200);
        return;
    }

    autoVin.running = true;
    console.log('[AUTO-VIN] Начинаю перебив VIN');
    // Первая пауза чуть длиннее — как у человека, который только что увидел бар
    autoVin.timer = setTimeout(_vinTick, 700 + Math.floor(Math.random() * 400));
}

function _vinTick() {
    autoVin.timer = null;
    if (!autoVin.running || !autoVin.enabled || !_vinBarOpen()) {
        _vinStop();
        return;
    }

    var pb = window.interface && window.interface('ProgressBar');
    if (!pb || !pb.list || !pb.list.length) {
        _vinStop();
        return;
    }

    // Первый бар, который ещё не заполнен
    var idx = -1;
    for (var i = 0; i < pb.list.length; i++) {
        if (pb.list[i] && pb.list[i].fill < 100) { idx = i; break; }
    }
    if (idx === -1) {
        _vinStop();
        return;
    }

    try {
        pb.onBarClick(idx);   // тот же тап, что и у игрока → OnProgressBarClick(idx)
    } catch (e) {
        console.log('[AUTO-VIN] Ошибка нажатия: ' + e.message);
        _vinStop();
        return;
    }

    // Интервал 800–1100 мс: сервер требует > 700 мс между нажатиями
    autoVin.timer = setTimeout(_vinTick, 800 + Math.floor(Math.random() * 300));
}

// Включить/выключить авто перебив VIN (вызывается из меню)
function setAutoVin(on) {
    if (on && !_isMobileClient()) {
        autoVin.enabled = false;
        _vinStop();
        console.warn('[AUTO-VIN] Доступно только в Hassle mobile');
        return;
    }
    autoVin.enabled = !!on;
    if (!autoVin.enabled) {
        _vinStop();
    } else if (_vinBarOpen()) {
        // Прогресс-бар уже открыт — сразу начинаем
        setTimeout(_vinStart, 300);
    }
    _gangNote('~w~Авто перебив VIN~n~' + (autoVin.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-VIN] ' + (autoVin.enabled ? 'включён' : 'выключен'));
}

// ════════════════════════════════════════════════════════════════════════
// АВТО F — для проверки систем с QTE на тестовом сервере
// Пока открыт интерфейс «QTE» (первая помощь, нападение акулы), нажимает F
// каждые QTE_PRESS_MS. В моде на ПК нажатие даёт +5%, а каждые 500 мс
// отнимается 7%, поэтому при 120 мс шкала заполняется примерно за 4 секунды.
// ════════════════════════════════════════════════════════════════════════
var QTE_PRESS_MS = 120;   // пауза между нажатиями: меньше = быстрее

var autoF = {
    enabled: false,   // вкл/выкл из меню АХК
    timer: null
};

function _qteOpen() {
    try {
        return typeof window.getInterfaceStatus === 'function' && !!window.getInterfaceStatus('QTE');
    } catch (e) { return false; }
}

function _qteStop() {
    if (autoF.timer) {
        clearInterval(autoF.timer);
        autoF.timer = null;
    }
}

// keydown + keyup, как обычное нажатие. keyCode/which в конструкторе
// не задаются, поэтому дописываем их вручную.
function _qteKey(type) {
    var e = new KeyboardEvent(type, { key: 'f', code: 'KeyF', bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: function () { return 70; } });
    Object.defineProperty(e, 'which', { get: function () { return 70; } });
    (document.body || document).dispatchEvent(e);
}

function _qteStart() {
    if (!autoF.enabled || autoF.timer || !_qteOpen()) return;

    // Для отладки: если шкала не растёт, по этому списку видно, что вызывать напрямую
    try {
        var q = window.interface('QTE');
        console.log('[AUTO-F] Методы QTE: ' + Object.keys((q && q.$options && q.$options.methods) || {}).join(', '));
    } catch (e) {}

    autoF.timer = setInterval(function () {
        if (!autoF.enabled || !_qteOpen()) {
            _qteStop();
            return;
        }
        _qteKey('keydown');
        _qteKey('keyup');
    }, QTE_PRESS_MS);
}

// Включить/выключить Авто F (вызывается из меню)
function setAutoF(on) {
    autoF.enabled = !!on;
    if (autoF.enabled) autoFFast.enabled = false;
    if (!autoF.enabled) _qteStop();
    else _qteStart();   // QTE уже открыт — начинаем сразу
    _gangNote('~w~Авто F~n~' + (autoF.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-F] ' + (autoF.enabled ? 'включён' : 'выключен'));
}

// ── Моментальный режим: окно «QTE» не открывается, серверу сразу уходит
//    QTE_OnPlayerFinish (тем же способом, что и ответ моментального угона).
var autoFFast = {
    enabled: false    // вкл/выкл из меню АХК
};

function _qteSendFinish() {
    try {
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send(window.gm.EVENT_EXECUTE_PUBLIC, 'QTE_OnPlayerFinish');
        console.log('[AUTO-F FAST] QTE_OnPlayerFinish отправлен');
    } catch (e) {
        console.log('[AUTO-F FAST] Ошибка отправки: ' + e.message);
    }
}

function setAutoFFast(on) {
    autoFFast.enabled = !!on;
    if (autoFFast.enabled) {
        autoF.enabled = false;
        _qteStop();
        if (_qteOpen()) _qteSendFinish();   // QTE уже открыт — завершаем сразу
    }
    _gangNote('~w~Авто F моментальный~n~' + (autoFFast.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-F FAST] ' + (autoFFast.enabled ? 'включён' : 'выключен'));
}

// ════════════════════════════════════════════════════════════════════════
// АВТО ТАНЦЫ — интерфейс «DanceTrack» (урок танца: «Танцы и эмоции» → НАЧАТЬ)
// Сервер по очереди показывает кнопку (W/A/S/D/SHIFT/SPACE/CTRL) через
// DanceTrack.showButton и ждёт нажатия; результат приходит в pressButton.
// Нажимаем тем же способом, что и мобильная кнопка самого интерфейса —
// window.sendKeyEvent(KEY_CODE_<кнопка>), поэтому ПК и мобилка работают одинаково.
//   • Обычный      — пауза DANCE_DELAY_MIN…DANCE_DELAY_MAX мс перед нажатием.
//   • Моментальный — нажатие сразу в момент появления кнопки (0 мс).
// Окно DanceTrack — это HUD без курсора, поэтому его не скрываем: через него
// же сервер присылает кнопки. Результат каждого нажатия пишется в консоль.
// ════════════════════════════════════════════════════════════════════════
var DANCE_DELAY_MIN = 120;   // обычный режим: минимум паузы перед нажатием, мс
var DANCE_DELAY_MAX = 260;   // обычный режим: максимум паузы перед нажатием, мс

var autoDance = {
    enabled: false,   // обычный режим, вкл/выкл из меню АХК
    handled: false,   // на текущую кнопку нажатие уже запланировано
    timer: null,
    poll: null,
    since: 0,
    wasOpen: false,
    attached: null,   // компонент, в который уже встроены наши обёртки
    shownAt: 0,
    ok: 0,
    bad: 0
};
var autoDanceFast = {
    enabled: false    // моментальный режим, вкл/выкл из меню АХК
};

function _danceOn() {
    return autoDance.enabled || autoDanceFast.enabled;
}

function _danceOpen() {
    try {
        return typeof window.getInterfaceStatus === 'function' && !!window.getInterfaceStatus('DanceTrack');
    } catch (e) { return false; }
}

function _danceComp() {
    try {
        var c = typeof window.getInterface === 'function' && window.getInterface('DanceTrack');
        return c && c.button ? c : null;
    } catch (e) { return null; }
}

function _dancePress(comp) {
    var code;
    try { code = window['KEY_CODE_' + comp.getButtonName()]; } catch (e) { return; }
    if (typeof code !== 'number') return;
    try {
        if (typeof window.sendKeyEvent === 'function') {
            window.sendKeyEvent(code);
        } else {
            (window.sendClientEventHandle || window.sendClientEvent)(window.gm.EVENT_EXECUTE_PUBLIC, 'OnPlayerClientSideKey', code);
        }
    } catch (e) {
        console.log('[AUTO-DANCE] Ошибка нажатия: ' + e.message);
    }
}

function _danceCancel() {
    if (autoDance.timer) {
        clearTimeout(autoDance.timer);
        autoDance.timer = null;
    }
}

// Запланировать нажатие на текущую кнопку (в моментальном режиме — нажать сразу)
function _danceSchedule(comp) {
    if (!_danceOn()) return;
    _danceCancel();
    autoDance.handled = true;
    function fire() {
        autoDance.timer = null;
        // Кнопку уже убрали / урок закрыли / режим выключили — не жмём
        if (!_danceOn() || !_danceOpen() || !comp.button || comp.button.state !== 1) return;
        _dancePress(comp);
    }
    if (autoDanceFast.enabled) { fire(); return; }
    var span = Math.max(0, DANCE_DELAY_MAX - DANCE_DELAY_MIN);
    autoDance.timer = setTimeout(fire, DANCE_DELAY_MIN + Math.random() * span);
}

// Встраиваемся в компонент DanceTrack: showButton даёт нажать мгновенно,
// pressButton/showDanceText нужны для сброса состояния и записи результата в консоль.
function _danceAttach(comp) {
    if (autoDance.attached === comp) return;
    try {
        var origShow  = comp.showButton;
        var origPress = comp.pressButton;
        var origText  = comp.showDanceText;
        comp.showButton = function () {
            var r = origShow.apply(this, arguments);
            autoDance.shownAt = Date.now();
            autoDance.handled = false;           // это новая кнопка
            _danceSchedule(comp);
            return r;
        };
        comp.pressButton = function (t) {
            _danceCancel();
            autoDance.handled = false;
            try {
                var ms = autoDance.shownAt ? (Date.now() - autoDance.shownAt) : 0;
                if (t >= 1 && t <= 5) autoDance.ok++;
                else if (t >= 6 && t <= 10) autoDance.bad++;
                console.log('[AUTO-DANCE] ' + comp.getDanceText(t) + ' (ответ сервера через ' + ms + ' мс после кнопки)');
            } catch (e) {}
            return origPress.apply(this, arguments);
        };
        comp.showDanceText = function (t, e, a) {
            if (t === 11) {
                console.log('[AUTO-DANCE] Урок окончен: ' + a + ' очков, удачных ' + autoDance.ok + ', неудачных ' + autoDance.bad);
                autoDance.ok = 0; autoDance.bad = 0;
            }
            return origText.apply(this, arguments);
        };
        autoDance.attached = comp;
        console.log('[AUTO-DANCE] Подключился к DanceTrack');
    } catch (e) {
        console.warn('[AUTO-DANCE] Не удалось встроиться в DanceTrack: ' + e.message);
    }
}

// Пока урок открыт — следим за интерфейсом (он грузится не мгновенно, а первая кнопка
// может прийти раньше, чем мы успели встроиться, — её подхватит этот опрос).
function _danceTick() {
    if (!_danceOn()) { _danceWatchStop(); return; }
    if (!_danceOpen()) {
        autoDance.handled = false;
        if (autoDance.wasOpen) _danceWatchStop();                    // урок закончился
        else if (Date.now() - autoDance.since > 20000) _danceWatchStop(); // так и не открылся
        return;
    }
    autoDance.wasOpen = true;
    var comp = _danceComp();
    if (!comp) return;
    _danceAttach(comp);
    if (comp.button.state === 1) {
        if (!autoDance.handled) _danceSchedule(comp);
    } else {
        autoDance.handled = false;
    }
}

function _danceWatchStart() {
    if (autoDance.poll) return;
    autoDance.since = Date.now();
    autoDance.wasOpen = false;
    autoDance.handled = false;
    autoDance.poll = setInterval(_danceTick, 30);
}

function _danceWatchStop() {
    if (autoDance.poll) {
        clearInterval(autoDance.poll);
        autoDance.poll = null;
    }
    _danceCancel();
    autoDance.handled = false;
    autoDance.wasOpen = false;
}

function _danceAfterToggle() {
    if (_danceOn()) {
        if (_danceOpen()) _danceWatchStart();   // урок уже идёт — подключаемся сразу
    } else {
        _danceWatchStop();
    }
}

function setAutoDance(on) {
    autoDance.enabled = !!on;
    if (autoDance.enabled) autoDanceFast.enabled = false;   // два режима сразу не нужны
    _danceAfterToggle();
    _gangNote('~w~Авто танцы~n~' + (autoDance.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-DANCE] ' + (autoDance.enabled ? 'включён' : 'выключен'));
}

function setAutoDanceFast(on) {
    autoDanceFast.enabled = !!on;
    if (autoDanceFast.enabled) autoDance.enabled = false;
    _danceAfterToggle();
    _gangNote('~w~Авто танцы моментальные~n~' + (autoDanceFast.enabled ? '~g~Вкл' : '~r~Выкл'));
    console.log('[AUTO-DANCE FAST] ' + (autoDanceFast.enabled ? 'включён' : 'выключен'));
}

// ════════════════════════════════════════════════════════════════════════
// МЕНЮ АХК «БАНДА»
// Диалог в том же формате, что главное меню остальных АХК (id 677, TABLIST):
// первая строка — шапка, дальше пункты. Выбор пункта переключает его и
// заново открывает меню, чтобы статус Вкл/Выкл сразу обновился.
// ════════════════════════════════════════════════════════════════════════
var GANG_MENU_ID = 677;
var _shownGangItems = [];
var _gangMenuOpen = false;   // перехватываем ответ диалога только пока наше меню открыто
var _gangPage = 'main';      // 'main' | 'hack' | 'f' | 'dance' | 'tcar'

function _gangState(on) {
    return on ? '{00FF00}Вкл' : '{FF0000}Выкл';
}

function _gangModeName(normal, fast) {
    return fast ? '{00FF00}Моментальный' : normal ? '{00FF00}Обычный' : '{FF0000}Выкл';
}

function _gangMenuItems() {
    if (_gangPage === 'hack') {
        return [
            { id: 'autohack', name: 'Обычный | ' + _gangState(autoHack.enabled) },
            { id: 'autohackfast', name: 'Моментальный | ' + _gangState(autoHackFast.enabled) }
        ];
    }
    if (_gangPage === 'f') {
        return [
            { id: 'autof', name: 'Обычный | ' + _gangState(autoF.enabled) },
            { id: 'autoffast', name: 'Моментальный | ' + _gangState(autoFFast.enabled) }
        ];
    }
    if (_gangPage === 'dance') {
        return [
            { id: 'autodance', name: 'Обычный | ' + _gangState(autoDance.enabled) },
            { id: 'autodancefast', name: 'Моментальный | ' + _gangState(autoDanceFast.enabled) }
        ];
    }
    if (_gangPage === 'tcar') {
        return [
            { id: 'tcar_plate', name: 'Машина по номеру | ' + (_tcar.plate === null ? '{FF0000}Выкл' : '{00FF00}' + _tcar.plate) },
            { id: 'tcar_mode', name: 'Вид машины | {FFFFFF}' + ({ real: 'Призрак', box: 'Каркас', off: 'Без машины' })[_tcar.mode] },
            { id: 'tcar_line', name: 'Полоска к машине | ' + _gangState(_tcar.line) },
            { id: 'tcar_occ',  name: 'Не прятать за стеной | ' + _gangState(_tcar.occ) },
            { id: 'tcar_far',  name: 'Дальняя прорисовка | ' + _gangState(_tcar.far) },
            { id: 'tcar_off',  name: '{FF0000}Выключить и сбросить всё' }
        ];
    }
    var items = [
        { id: 'page_hack', name: 'Авто-угон | ' + _gangModeName(autoHack.enabled, autoHackFast.enabled) },
        { id: 'page_f', name: 'Авто F | ' + _gangModeName(autoF.enabled, autoFFast.enabled) },
        { id: 'page_dance', name: 'Авто танцы | ' + _gangModeName(autoDance.enabled, autoDanceFast.enabled) }
    ];
    // Авто перебив VIN — только Hassle mobile
    if (_isMobileClient()) {
        items.push({ id: 'autovin', name: 'Авто перебив VIN | ' + _gangState(autoVin.enabled) });
    }
    // Тест машины по номеру — только ПК (UE4SS-мод TestCar). Управляется ТОЛЬКО отсюда, в чат ничего вводить не надо.
    if (!_isMobileClient()) {
        items.push({ id: 'nums', name: 'Номера над машинами | ' + _gangState(_gangNums) });
        items.push({ id: 'page_tcar', name: 'Тест машина (угон) | ' + (_tcar.plate === null ? '{FF0000}Выкл' : '{00FF00}' + _tcar.plate) });
    }
    return items;
}

// Состояние теста машины. Значения по умолчанию совпадают с дефолтами Lua-мода TestCar.
var _tcar = { plate: null, mode: 'real', line: true, occ: false, far: false };
var GANG_CAR_ID = 678;
var _gangNums = false;   // номера над всеми машинами

// Команды уходят в AHK.dll по локальному HTTP (127.0.0.1:17781-17790). Чат игры и version.dll не нужны,
// на сервер ничего не отправляется. Порт ищем один раз по /ping.
var TCAR_PORTS = [17781, 17782, 17783, 17784, 17785, 17786, 17787, 17788, 17789, 17790];
var _tcarPort = 0;

// XMLHttpRequest — так же, как в Near.js (на телефоне этот способ проверен)
function _tcarXhr(url, ok, fail, timeout) {
    try {
        var r = new XMLHttpRequest();
        r.open('GET', url, true);
        r.timeout = timeout || 1500;
        r.onload = function () { if (r.status === 200) ok(r.responseText); else fail(); };
        r.onerror = r.ontimeout = fail;
        r.send();
    } catch (e) { fail(); }
}

function _tcarProbe(cb) {
    if (_tcarPort > 0) { cb(_tcarPort); return; }
    var i = 0;
    (function next() {
        if (i >= TCAR_PORTS.length) { cb(0); return; }
        var p = TCAR_PORTS[i++];
        _tcarXhr('http://127.0.0.1:' + p + '/ping', function (t) {
            if (String(t).indexOf('ahk') === 0) { _tcarPort = p; cb(p); } else next();
        }, next, 800);
    })();
}

function _tcarSend(cmds) {
    _tcarProbe(function (port) {
        if (!port) { _gangNote('~r~AHK.dll не отвечает~n~Перезапустите игру'); return; }
        cmds.forEach(function (c, i) {
            setTimeout(function () {
                _tcarXhr('http://127.0.0.1:' + port + '/tcar?c=' + encodeURIComponent(c), function () {}, function () { _tcarPort = 0; _gangNote('~r~Команда не принята~n~Обновите AHK.dll'); }, 1500);
            }, i * 80);
        });
    });
}

function _gangAskCar() {
    _gangMenuOpen = true;
    window.addDialogInQueue('[' + GANG_CAR_ID + ',1,"Тест машина рядом","","Показать","Отмена",0,0]',
        'Введите номер машины (регион можно слитно).<n>0 — убрать полоску.', 0);
}

function _gangSetCar(text) {
    var s = String(text || '').replace(/[\s-]/g, '').toUpperCase();
    if (!/^[0-9A-ZА-ЯЁІ]{1,16}$/.test(s)) {
        _gangNote('~r~Нужен номер: буквы и цифры');
        setTimeout(function () { _gangShowPage('tcar'); }, 50);
        return;
    }
    _tcar.plate = s === '0' ? null : s;
    _tcarSend([s === '0' ? 'off' : 'plate ' + s]);
    setTimeout(function () { _gangShowPage('tcar'); }, 80);
}

function _tcarToggle(kind) {
    if (kind === 'tcar_mode') {
        _tcar.mode = _tcar.mode === 'real' ? 'box' : _tcar.mode === 'box' ? 'off' : 'real';
        _tcarSend(['car ' + _tcar.mode]);
    } else if (kind === 'tcar_line') {
        _tcar.line = !_tcar.line;
        _tcarSend(['line ' + (_tcar.line ? 'on' : 'off')]);
    } else if (kind === 'tcar_occ') {
        _tcar.occ = !_tcar.occ;
        _tcarSend(['occ ' + (_tcar.occ ? 'off' : 'on')]);   // «не прятать» = occlusion culling выключен
    } else if (kind === 'tcar_far') {
        _tcar.far = !_tcar.far;
        _tcarSend(['far ' + (_tcar.far ? 'on' : 'off')]);
    } else if (kind === 'tcar_off') {
        // Полный сброс: убираем машину, возвращаем материалы и дефолтные настройки мода
        _tcar = { plate: null, mode: 'real', line: true, occ: false, far: false };
        _tcarSend(['off', 'car real', 'line on', 'occ on', 'far off']);
        _gangNote('~w~Тест машина~n~~r~Выкл');
    }
}

function _gangShowPage(page) {
    if (page === 'tcar' && _tcarPort === 0) _tcarProbe(function (p) { if (!p) _gangNote('~r~AHK.dll не отвечает~n~Перезапустите игру'); });
    _gangPage = page;
    _shownGangItems = _gangMenuItems();
    _gangMenuOpen = true;
    var title = page === 'hack' ? 'Авто-угон' : page === 'f' ? 'Авто F' : page === 'dance' ? 'Авто танцы' : page === 'tcar' ? 'Тест машина' : 'Банда';
    var back = page === 'main' ? 'Отмена' : 'Назад';
    var list = 'AHK by konstt<n>';
    _shownGangItems.forEach(function (it, i) { list += (i + 1) + '. ' + it.name + '<n>'; });
    window.addDialogInQueue('[' + GANG_MENU_ID + ',4,"' + title + '","","Выбрать","' + back + '",0,0]', list, 0);
}

function showGangMenu() {
    _gangShowPage('main');
}
window.showGangMenu = showGangMenu;

function _gangMenuSelect(index) {
    var it = _shownGangItems[index];
    if (!it) return;
    if (it.id === 'autohack') setAutoHack(!autoHack.enabled);
    else if (it.id === 'autohackfast') setAutoHackFast(!autoHackFast.enabled);
    else if (it.id === 'autof') setAutoF(!autoF.enabled);
    else if (it.id === 'autoffast') setAutoFFast(!autoFFast.enabled);
    else if (it.id === 'autodance') setAutoDance(!autoDance.enabled);
    else if (it.id === 'autodancefast') setAutoDanceFast(!autoDanceFast.enabled);
    else if (it.id === 'autovin') setAutoVin(!autoVin.enabled);
    else if (it.id === 'nums') { _gangNums = !_gangNums; _tcarSend(['nums ' + (_gangNums ? 'on' : 'off')]); }
    else if (it.id === 'tcar_plate') { setTimeout(_gangAskCar, 50); return; }
    else if (it.id.indexOf('tcar_') === 0) _tcarToggle(it.id);

    var next = it.id === 'page_hack' ? 'hack' : it.id === 'page_f' ? 'f' : it.id === 'page_dance' ? 'dance' : it.id === 'page_tcar' ? 'tcar' : _gangPage;
    setTimeout(function () { _gangShowPage(next); }, 50);
}

// Перехват ответа диалога — серверу он не нужен (диалог наш)
function _gangDialogIntercept(args) {
    if (!args || args[0] !== 'OnDialogResponse') return false;
    if (!_gangMenuOpen) return false;
    if (parseInt(args[1], 10) === GANG_CAR_ID) {
        _gangMenuOpen = false;
        if (parseInt(args[2], 10) === 1) _gangSetCar(args[4]);
        else setTimeout(function () { _gangShowPage('tcar'); }, 50);
        return true;
    }
    if (parseInt(args[1], 10) !== GANG_MENU_ID) return false;
    _gangMenuOpen = false;
    var button = parseInt(args[2], 10);
    if (button === 1) _gangMenuSelect(parseInt(args[3], 10));
    else if (_gangPage !== 'main') setTimeout(showGangMenu, 50);   // «Назад»
    return true;
}

_waitFor(function () { return typeof window.addDialogInQueue === 'function'; }, function () {
    // UI-события игры идут через sendClientEvent, события движка — через sendClientEventHandle:
    // ловим оба пути, как это делают остальные АХК.
    ['sendClientEvent', 'sendClientEventHandle'].forEach(function (fn) {
        var prev = window[fn];
        if (typeof prev !== 'function') return;
        window[fn] = function (event) {
            var args = Array.prototype.slice.call(arguments, 1);
            if (_gangDialogIntercept(args)) return;
            return prev.apply(this, arguments);
        };
    });
});

// ── /console — переключатель консоли разработчика (логика та же, что в fsin.js) ──
function _gangToggleConsole() {
    try {
        var consoleRef = window.App && window.App.$refs && window.App.$refs.console;
        var willOpen = !consoleRef || !consoleRef.isOpened;
        if (willOpen && window.App) {
            if (!window.App.isDevelopment) {
                window.App.isDevelopment = true;
                if (window.App.engine != "legacy" && typeof engine !== "undefined") {
                    engine.trigger("ActivateDevelopmentMode");
                }
            }
            if (typeof window.App.setConsoleActive === "function") {
                window.App.setConsoleActive(true);
            }
        }
        if (consoleRef && typeof consoleRef.toggle === 'function') {
            consoleRef.toggle();
        } else {
            console.log('[CONSOLE] Интерфейс console не найден');
        }
        if (!willOpen && window.App && typeof window.App.setConsoleActive === "function") {
            // Было открыто — теперь полностью прячем виджет
            window.App.setConsoleActive(false);
        }
        if (!willOpen && typeof window.setCursorStatus === "function") {
            // Курсор мог быть включён через Alt пока консоль была открыта — гасим при закрытии
            window.cursorStatus = false;
            window.setCursorStatus('Console', false);
        }
    } catch (e) {
        console.log('[CONSOLE] Ошибка переключения консоли:', e.message);
    }
}

// ── /int — просмотрщик интерфейсов. Сам модуль (window.zkInterfaceViewer) приходит из fkonst.js,
//    здесь только команда. Доступ к просмотрщику ограничен ником внутри самого модуля. ──
function _gangToggleInt() {
    try {
        if (window.zkInterfaceViewer && typeof window.zkInterfaceViewer.toggle === 'function') {
            window.zkInterfaceViewer.toggle();
        } else {
            console.warn('[ZK-VIEW] window.zkInterfaceViewer не готов — fkonst.js не загружен?');
        }
    } catch (err) {
        console.warn('[ZK-VIEW] /int toggle error:', err);
    }
}

// Команды чата: /dahk (меню), /console, /int. Остальные идут как обычно.
_waitFor(function () { return typeof window.sendChatInput === 'function'; }, function () {
    var prevChat = window.sendChatInput;
    window.sendChatInput = function (text) {
        if (typeof text === 'string') {
            var cmd = text.trim().split(/\s+/)[0].toLowerCase();
            if (cmd === '/dahk')    { showGangMenu();       return; }
            if (cmd === '/console') { _gangToggleConsole(); return; }
            if (cmd === '/int')     { _gangToggleInt();     return; }
        }
        return prevChat.apply(this, arguments);
    };
});

// ════════════════════════════════════════════════════════════════════════
// ХОТКЕЙ МЕНЮ: клавиатура, колёсико мыши, средняя/боковые кнопки мыши
// ════════════════════════════════════════════════════════════════════════
(function () {
    // Клавиатура
    window.addEventListener('keydown', function (e) {
        if (MENU_KEY && !e.repeat && !_hkTyping(e) && _hkMatch(e, MENU_KEY)) {
            e.preventDefault && e.preventDefault();
            showGangMenu();
        }
    }, true);

    // Колёсико
    window.addEventListener('wheel', function (e) {
        if (MENU_KEY && _hkMatch(e, MENU_KEY)) {
            e.preventDefault && e.preventDefault();
            showGangMenu();
        }
    }, { passive: false, capture: true });

    // Кнопки мыши — только короткий клик (≤ 400 мс): удержание средней кнопки
    // в игре включает режим осмотра камерой, его не трогаем.
    var CLICK_MAX_MS = 400, downAt = {}, downOk = {};
    window.addEventListener('mousedown', function (e) {
        downAt[e.button] = Date.now();
        downOk[e.button] = !!MENU_KEY && _hkMatch(e, MENU_KEY);
    }, true);
    window.addEventListener('mouseup', function (e) {
        var t0 = downAt[e.button], ok = downOk[e.button];
        downAt[e.button] = 0; downOk[e.button] = false;
        if (ok && t0 && Date.now() - t0 <= CLICK_MAX_MS) {
            e.preventDefault && e.preventDefault();
            showGangMenu();
        }
    }, true);
})();

console.log('[GANG] АХК «Банда» загружен | меню: ' + (MENU_KEY || '/dahk'));

// ── Перетаскивание меню «Банда» за шапку (запоминается до перезахода) ──
(function () {
    if (window.__gangMenuDrag) return;
    window.__gangMenuDrag = true;

    var pos = { x: 0, y: 0 }, drag = null;

    var st = document.createElement('style');
    st.textContent = '.dialog-surface.window .dialog__header{align-self:stretch;cursor:grab;user-select:none;}' +
                     '.dialog-surface.window .dialog__header:active{cursor:grabbing;}';
    document.head.appendChild(st);

    function isMine(el) { return !!el && (el.textContent || '').indexOf('AHK by konstt') !== -1; }
    function apply(el) { el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px'; }

    // Меню переоткрывается после каждого выбора — возвращаем его туда, куда перетащили
    setInterval(function () {
        var list = document.querySelectorAll('.dialog-surface.window');
        for (var i = 0; i < list.length; i++) {
            if (!list[i].__gangPlaced && isMine(list[i])) { list[i].__gangPlaced = true; apply(list[i]); }
        }
    }, 100);

    function start(target, x, y) {
        var head = target && target.closest && target.closest('.dialog__header');
        if (!head) return false;
        var el = head.closest('.dialog-surface.window');
        if (!isMine(el) || el.closest('.dialog-window-leave-active')) return false;
        var r = el.getBoundingClientRect();
        drag = { el: el, x: x, y: y, px: pos.x, py: pos.y,
                 minX: -r.left, maxX: window.innerWidth - r.right,
                 minY: -r.top,  maxY: window.innerHeight - r.bottom };
        return true;
    }
    function move(x, y) {
        if (!drag) return;
        pos.x = drag.px + Math.max(drag.minX, Math.min(x - drag.x, drag.maxX));
        pos.y = drag.py + Math.max(drag.minY, Math.min(y - drag.y, drag.maxY));
        apply(drag.el);
    }
    function end() { drag = null; }

    document.addEventListener('mousedown', function (e) {
        if (e.button === 0 && start(e.target, e.clientX, e.clientY)) e.preventDefault();
    }, true);
    document.addEventListener('mousemove', function (e) { move(e.clientX, e.clientY); }, true);
    document.addEventListener('mouseup', end, true);
    document.addEventListener('touchstart', function (e) {
        var t = e.touches && e.touches[0];
        if (t) start(e.target, t.clientX, t.clientY);
    }, true);
    document.addEventListener('touchmove', function (e) {
        var t = e.touches && e.touches[0];
        if (t) move(t.clientX, t.clientY);
    }, true);
    document.addEventListener('touchend', end, true);
    document.addEventListener('touchcancel', end, true);
})();

}); // ← конец обёртки проверки ника

// ==================== НИКИ ПОВЕРХ МЕНЮ АХК (Hassle Unreal) ====================
// На Unreal ники — это HTML (.hud-player-info) внутри слоя HUD, а каждое меню
// лежит в своём слое выше. z-index на самих никах наружу из HUD не выходит,
// поэтому пока открыто наше меню, переносим слой ников наверх, потом возвращаем.
(function () {
    if (window.__ahkNickTopTimer) window.clearInterval(window.__ahkNickTopTimer);
    if (window.__ahkNickTopRestore) window.__ahkNickTopRestore();

    var MENUS   = ['Zkm', 'Dokladi', 'MvdMenu', 'SideMenu', 'LawsHelper'];
    var DIALOGS = [666, 667, 668, 669, 670, 671, 672, 673, 674, 675, 676, 677, 678, 679,
                   680, 681, 682, 683, 684, 695, 696, 698, 7710];

    var layer = null, moved = null, mark = null, ticks = 0;

    function menuOpen() {
        // pravo: в круговом меню раскрыт выбор лицензии (флаг ставит сам pravo.js)
        if (window.__pravoLicPick === true && window.PRAVO_MOBLIC_LABELS !== false &&
            window.getInterfaceStatus('PlayerInteraction')) return true;
        for (var i = 0; i < MENUS.length; i++) {
            if (window.getInterfaceStatus(MENUS[i])) return true;
        }
        var q = window.App.dialogsQueue || [];
        for (var j = 0; j < q.length; j++) {
            var c = window.App.components['Window' + q[j][0]];
            var p = c && c.open && c.open.params;
            if (p && DIALOGS.indexOf(Number(p[0])) !== -1) return true;
        }
        return false;
    }

    function restore() {
        if (moved && moved.parentNode === layer) {
            if (mark.parentNode) mark.parentNode.insertBefore(moved, mark);
            else layer.removeChild(moved); // HUD успели пересоздать
        }
        if (mark && mark.parentNode) mark.parentNode.removeChild(mark);
        moved = mark = null;
    }

    function lift() {
        var el = document.querySelector('.hud-player-info');
        if (!el || el.parentNode === layer) return;
        restore();
        if (!layer) {
            layer = document.createElement('div');
            layer.id = 'ahk-nick-layer';
            layer.style.cssText = 'position:absolute;left:0;top:0;width:100vw;height:100vh;' +
                                  'pointer-events:none;z-index:9999';
        }
        var root = document.querySelector('.app') || document.body;
        if (layer.parentNode !== root) root.appendChild(layer);
        mark = document.createComment('ahk-nicks');
        el.parentNode.insertBefore(mark, el);
        layer.appendChild(el);
        moved = el;
    }

    window.__ahkNickTopRestore = restore;
    window.__ahkNickTopTimer = window.setInterval(function () {
        try {
            if (!window.App || !window.getInterfaceStatus) return;
            var hud = window.App.components.Hud;
            var open = menuOpen() && !(hud && hud.show === false);
            if (open) {
                // диалоги гасят ники, в том числе при переходе между пунктами —
                // поэтому включаем обратно раз в 300 мс, пока меню открыто
                if (ticks++ % 3 === 0 && window.setDrawLabelStatus) window.setDrawLabelStatus(true);
                lift();
            } else {
                ticks = 0;
                if (moved) restore();
            }
        } catch (e) {
            console.warn('[NickTop]', e.message);
        }
    }, 100);
    console.log('[NickTop] готов');
})();
// ==================== END НИКИ ПОВЕРХ МЕНЮ ====================
