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
            { id: 'tcar_far',  name: 'Дальняя прорисовка | ' + _gangState(_tcar.far) },
            { id: 'tcar_nums', name: 'Номера над машинами | ' + _gangState(_tcar.nums) },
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
        items.push({ id: 'page_tcar', name: 'Тест машина (угон) | ' + (_tcar.plate === null ? '{FF0000}Выкл' : '{00FF00}' + _tcar.plate) });
    }
    return items;
}

// Состояние теста машины. Значения по умолчанию совпадают с дефолтами Lua-мода TestCar.
var _tcar = { plate: null, mode: 'real', line: true, far: false, nums: false };
var GANG_CAR_ID = 678;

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
    } else if (kind === 'tcar_nums') {
        _tcar.nums = !_tcar.nums;
        _tcarSend(['nums ' + (_tcar.nums ? 'on' : 'off')]);
    } else if (kind === 'tcar_far') {
        _tcar.far = !_tcar.far;
        _tcarSend(['far ' + (_tcar.far ? 'on' : 'off')]);
    } else if (kind === 'tcar_off') {
        // Полный сброс: убираем машину, возвращаем материалы и дефолтные настройки мода
        _tcar = { plate: null, mode: 'real', line: true, far: false, nums: false };
        _tcarSend(['off', 'car real', 'line on', 'far off', 'nums off']);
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
            if (cmd === '/int') {
                if (window.__intPanelCmd) window.__intPanelCmd(('/int ' + text.trim().split(/\s+/).slice(1).join(' ')).trim());
                else _gangToggleInt();
                return;
            }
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

// ==================== ЗИМА ИВЕНТ — START ====================
// Самостоятельный блок: к меню и игре подключается только перехватами.
// Убрать зимние игры: удалить всё от START до END, больше нигде ничего нет.
// 30.12.2026 15:31 Проверено полностью и переделано на клиент моде
// ============================================================
(function () {
var WT_GAMES = [
    { id: 'FloorPuzzle',   name: 'Настил' },
    { id: 'CassetteGame',  name: 'Кассета' },
    { id: 'PipesGame',     name: 'Трубы' },
    { id: 'RelayGame',     name: 'Реле' },
    { id: 'PrecisionGame', name: 'Точность' }
];
// mode: 0 выкл, 1 обычный, 2 моментальный
var wt = { mode: {}, sel: 0, token: 0, mark: {} };

function _wtWait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function _wtRand(a, b) { return a + Math.random() * (b - a); }
// пауза между действиями: не меньше анимации игры, разная, иногда «задумался»
function _wtPause(min) { return _wtWait(min + _wtRand(450, 1300) + (Math.random() < 0.12 ? _wtRand(900, 2200) : 0)); }
function _wtOpen(id) { try { return !!window.getInterfaceStatus(id); } catch (e) { return false; } }
function _wtParams(id) { try { return window.component(id).open.params || []; } catch (e) { return []; } }

// Интерфейс в UE-клиенте рисует Coherent Gameface: el.click() и new MouseEvent там ненадёжны.
// Поэтому события не создаём, а вызываем обработчики самой игры напрямую.
var _wtDocList = [], _wtSeq = 0, _wtNative = { add: document.addEventListener, remove: document.removeEventListener };
(function () {   // запоминаем подписки игры на document: до открытия интерфейса
    var add = _wtNative.add, remove = _wtNative.remove;
    document.addEventListener = function (type, fn, opt) {
        if (typeof fn === 'function' && /^(mouse|key)/.test(type) &&
            !_wtDocList.some(function (l) { return l.type === type && l.fn === fn; })) {
            _wtDocList.push({ type: type, fn: fn, opt: opt, seq: ++_wtSeq });
        }
        return add.apply(this, arguments);
    };
    document.removeEventListener = function (type, fn) {
        _wtDocList = _wtDocList.filter(function (l) { return l.type !== type || l.fn !== fn; });
        return remove.apply(this, arguments);
    };
})();
function _wtEvent(type, target, props) {
    var e = { type: type, target: target, currentTarget: target, button: 0, clientX: 0, clientY: 0, keyCode: 0, repeat: false,
        preventDefault: function () {}, stopPropagation: function () {}, stopImmediatePropagation: function () {} };
    for (var k in props) e[k] = props[k];
    return e;
}
// обработчик, который Vue повесил на элемент (@click, @mousedown)
function _wtOn(el, type, props) {
    var vei = el && el._vei;
    if (el && !vei) Object.getOwnPropertySymbols(el).forEach(function (s) { if (String(s).indexOf('vei') > 0) vei = el[s]; });
    var h = vei && vei['on' + type.charAt(0).toUpperCase() + type.slice(1)];
    if (!h) throw new Error('нет обработчика ' + type);
    var ev = _wtEvent(type, el, props);
    [].concat(h.value || h).forEach(function (fn) { fn(ev); });
}
// подписки на document, появившиеся после отметки since
function _wtDoc(type, props, since) {
    var list = _wtDocList.filter(function (l) { return l.type === type && l.seq > (since || 0); });
    list.forEach(function (l) { l.fn.call(document, _wtEvent(type, document.body, props)); });
    return list.length;
}
function _wtKey(type, keyCode, since) { _wtDoc(type, { keyCode: keyCode, which: keyCode }, since); }
function _wtCenter(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

var WT_SOLVERS = {};

// обработчик может отсутствовать (не на всех клетках есть наведение) — тогда просто пропускаем
function _wtTry(el, type, props) { try { _wtOn(el, type, props); } catch (e) {} }
// нажатие как рукой: навёл, нажал, отпустил, убрал курсор
async function _wtTap(el, alive) {
    _wtTry(el, 'mouseenter');
    await _wtWait(_wtRand(180, 450));
    if (!alive()) return;
    _wtTry(el, 'mousedown');
    await _wtWait(_wtRand(60, 140));
    _wtTry(el, 'mouseup');
    _wtOn(el, 'click');
    _wtTry(el, 'mouseleave');
}
// на время переноса отключаем игру от настоящей мыши, чтобы она не сбивала деталь
function _wtMute(since) {
    var list = _wtDocList.filter(function (l) { return /^mouse/.test(l.type) && l.seq > (since || 0); });
    list.forEach(function (l) { _wtNative.remove.call(document, l.type, l.fn, l.opt); });
    return function () {
        list.forEach(function (l) { if (_wtDocList.indexOf(l) >= 0) _wtNative.add.call(document, l.type, l.fn, l.opt); });
    };
}
// плавное ведение: разгон и торможение, лёгкая дуга
async function _wtSlide(from, to, bend, since, alive) {
    var dx = to.x - from.x, dy = to.y - from.y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var time = _wtRand(320, 480) + dist * _wtRand(0.6, 1), start = Date.now(), t = 0;
    while (t < 1 && alive()) {
        t = Math.min(1, (Date.now() - start) / time);
        var k = t < 0.5 ? 2 * t * t : 1 - Math.pow(2 - 2 * t, 2) / 2, arc = Math.sin(Math.PI * t) * bend;
        var p = { clientX: from.x + dx * k - dy / dist * arc, clientY: from.y + dy * k + dx / dist * arc };
        if (!_wtDoc('mousemove', p, since)) throw new Error('не поймал перетаскивание');
        await _wtWait(16);
    }
}

// Реле: «выключи свет» 4×4 — перебираем все 65536 наборов нажатий, берём самый короткий
WT_SOLVERS.RelayGame = async function (alive) {
    var cells = document.querySelectorAll('.relay-game .relay-cell');
    if (cells.length !== 16) throw new Error('не нашёл контакты');
    var need = 0, masks = [], best = -1, bestN = 99, i, m;
    for (i = 0; i < 16; i++) {
        var r = i >> 2, c = i & 3, k = 1 << i;
        if (!cells[i].classList.contains('relay-cell_lit')) need |= 1 << i;
        if (r > 0) k |= 1 << (i - 4);
        if (r < 3) k |= 1 << (i + 4);
        if (c > 0) k |= 1 << (i - 1);
        if (c < 3) k |= 1 << (i + 1);
        masks.push(k);
    }
    for (m = 1; m < 65536; m++) {
        var x = 0, n = 0;
        for (i = 0; i < 16; i++) if (m & (1 << i)) { x ^= masks[i]; n++; }
        if (x === need && n < bestN) { best = m; bestN = n; }
    }
    for (i = 0; i < 16 && best > 0; i++) {
        if (!(best & (1 << i))) continue;
        if (!alive()) return;
        await _wtTap(cells[i], alive);
        await _wtPause(330);
    }
};

// начальные повороты труб по уровням (по 2 символа на клетку, второй — число четвертей)
var WT_PIPES = ['..x1x1x3x0x1x2x0x1x1x3x0x0x1x0..',
    '..x3x3x0x1x0x1x1x1x0x0x1x2x1x1..',
    '..x1x0x1x2x0x3x0x1x0x3x1x2x1x1..',
    '..x2x1x1x1x1x1x3x0x3x1x1x0x1x0..',
    '..x1x1x2x1x3x1x1x2x0x3x2x1x2x1..'];
// Трубы: ищем путь от входа (клетка 0) к выходу (15) и крутим только трубы на пути
WT_SOLVERS.PipesGame = async function (alive) {
    var board = document.querySelector('.pipes-game__board');
    if (!board || board.children.length !== 16) throw new Error('не нашёл трубы');
    var level = WT_PIPES[Number(_wtParams('PipesGame')[0]) - 1] || WT_PIPES[0];
    var cells = Array.prototype.map.call(board.children, function (el, i) {
        var face = el.querySelector('.pipe-cell__face');
        if (!face) return null;
        // поворот берём из стиля, а если движок отдаёт его иначе — из раскладки уровня
        var deg = /rotate\((-?\d+)deg/.exec(face.style.transform || face.getAttribute('style') || '');
        return { el: el, open: el.querySelector('.pipe-cell__image_curved') ? [3, 2] : [3, 1], turns: deg ? deg[1] / 90 : Number(level[i * 2 + 1]) };
    });
    var step = [[-1, 0], [0, 1], [1, 0], [0, -1]], used = {};   // 0 вверх, 1 вправо, 2 вниз, 3 влево
    function path(from, dir) {
        var row = (from >> 2) + step[dir][0], col = (from & 3) + step[dir][1], a = row * 4 + col, back = (dir + 2) % 4;
        if (row < 0 || col < 0 || row > 3 || col > 3 || used[a]) return null;
        if (a === 15) return back === 3 ? [] : null;
        var p = cells[a];
        if (!p) return null;
        used[a] = true;
        for (var t = 0; t < 4; t++) {
            var o = p.open.map(function (s) { return (s + p.turns + t) % 4; });
            if (o.indexOf(back) < 0) continue;
            var rest = path(a, o[0] === back ? o[1] : o[0]);
            if (rest) { used[a] = false; return [{ el: p.el, t: t }].concat(rest); }
        }
        used[a] = false;
        return null;
    }
    var list = path(0, 1) || [];
    for (var i = 0; i < list.length; i++) {
        for (var n = 0; n < list[i].t; n++) {
            if (!alive()) return;
            await _wtTap(list[i].el, alive);
            // повторный поворот той же трубы быстрее, чем переход к следующей
            await (n + 1 < list[i].t ? _wtWait(_wtRand(430, 700)) : _wtPause(430));
        }
    }
};

// Кассета: раскладки и готовые решения взяты из CassetteGame.js (5 уровней)
var WT_CASSETTE = [
    ['..AAA..M/.NG....M/.NG.O..D/XXGIOLKD/BBBI.LKD/..JJ.H.D/FFFCQH../PP.CQHEE', 'A3 G0 O4 I1 L1 K4 H4 E5 D4 X6'],
    ['KG...FFF/KG..Q.../.G.IQBBB/XX.IDMH./....DMHC/PP.LD.HC/O..LDEEN/OAAAJJ.N', 'Q0 I1 D2 M4 L4 E2 H4 J5 D4 X6'],
    ['.BBB..../FFFEEAAA/.JJDKL../XXODKL.C/.HODM..C/GHQDM.PP/GHQ..IN./G....IN.', 'D4 M6 K4 Q6 O4 P5 C6 P6 L4 X6'],
    ['EED...../..D..BBB/..DNQOCI/XXDNQOCI/KMJJ..H./KM.FFFHG/...L..HG/.PPLAAAG', 'J3 P0 D4 B0 N1 Q1 O1 C1 I1 X6'],
    ['FFF..EE./KMG.AAA./KMGJJD.N/XXGICD.N/H..ICDQ./HBBBODQ./HLPPO.../.L......', 'E6 F3 G0 A5 D4 J5 N4 I1 C1 X6']
];
WT_SOLVERS.CassetteGame = async function (alive) {
    var level = Number(String(_wtParams('CassetteGame')[0]).replace(/^LED_FILTER_LAYOUT_/, '')) - 1;
    var data = WT_CASSETTE[level] || WT_CASSETTE[0];
    var rows = data[0].split('/'), pieces = [];
    rows.forEach(function (line, r) {
        for (var c = 0; c < 8; c++) {
            var ch = line[c];
            if (ch === '.' || line[c - 1] === ch || (rows[r - 1] && rows[r - 1][c] === ch)) continue;
            var vert = !!rows[r + 1] && rows[r + 1][c] === ch;
            pieces.push({ id: ch, vert: vert, pos: vert ? r : c });
        }
    });
    window.interface('CassetteGame').reset();   // решение считается от начальной расстановки
    await _wtWait(300);
    var moves = data[1].split(' ');
    for (var i = 0; i < moves.length; i++) {
        if (!alive()) return;
        var id = moves[i][0], to = Number(moves[i].slice(1));
        var idx = -1;
        for (var k = 0; k < pieces.length; k++) if (pieces[k].id === id) { idx = k; break; }
        var board = document.querySelector('.cassette-game__board');
        var el = document.querySelectorAll('.cassette-game__board .cassette-piece')[idx];
        if (!board || !el) throw new Error('не нашёл зажимы');
        var p = pieces[idx], shift = (to - p.pos) * board.getBoundingClientRect().width / 8;
        if (!shift) continue;
        var a = _wtCenter(el), bx = a.x + (p.vert ? 0 : shift), by = a.y + (p.vert ? shift : 0);
        var since = wt.mark.CassetteGame;
        _wtTry(el, 'mouseenter');
        await _wtWait(_wtRand(150, 400));
        _wtOn(el, 'mousedown', { clientX: a.x, clientY: a.y });
        var restore = _wtMute(since);
        try {
            await _wtWait(_wtRand(80, 180));
            await _wtSlide(a, { x: bx, y: by }, 0, since, alive);
            await _wtWait(_wtRand(100, 260));
            if (alive()) _wtDoc('mouseup', { clientX: bx, clientY: by }, since);
        } finally { restore(); }
        p.pos = to;
        await _wtPause(80);
    }
};

// Настил: подбираем поворот и место для каждой из 4 деталей, потом крутим и переносим мышью
var WT_SHAPES = {
    s: ['##', '##'], l: ['####'], cl: ['.#', '.#', '##'], cr: ['#.', '#.', '##'],
    t: ['###', '.#.'], sl: ['##.', '.##'], sr: ['.##', '##.']
};
var WT_FLOOR = ('l cl cr s,l cl sr cr,l cr cl sl,l cl s cl,l cl sl cl,l t t cl,l cr cr s,l cr t t,cl sr t t,l l cl cl,' +
    'l cr cr l,l l s s,cl cl cr cr,cl cl s s,cl sr cl sr,l l l l,cl cl cl cl,cr cr cr cr,s s s s,t t t t').split(',');
function _wtShape(name, turns) {
    var cells = [];
    WT_SHAPES[name].forEach(function (line, r) { for (var c = 0; c < line.length; c++) if (line[c] === '#') cells.push([c, r]); });
    for (var i = 0; i < turns; i++) {
        cells = cells.map(function (p) { return [-p[1], p[0]]; });
        var mx = Math.min.apply(null, cells.map(function (p) { return p[0]; }));
        var my = Math.min.apply(null, cells.map(function (p) { return p[1]; }));
        cells = cells.map(function (p) { return [p[0] - mx, p[1] - my]; });
    }
    return cells;
}
function _wtFloorSolve(names) {
    var used = {}, res = [];
    function put(k) {
        if (k === names.length) return true;
        for (var t = 0; t < 4; t++) {
            var cells = _wtShape(names[k], t);
            for (var dr = 0; dr < 4; dr++) for (var dc = 0; dc < 4; dc++) {
                var keys = cells.map(function (p) { return (p[0] + dc < 4 && p[1] + dr < 4) ? (p[1] + dr) * 4 + p[0] + dc : -1; });
                if (keys.some(function (x) { return x < 0 || used[x]; })) continue;
                keys.forEach(function (x) { used[x] = true; });
                res[k] = { turns: t, col: dc, row: dr, w: 1 + Math.max.apply(null, cells.map(function (p) { return p[0]; })), h: 1 + Math.max.apply(null, cells.map(function (p) { return p[1]; })) };
                if (put(k + 1)) return true;
                keys.forEach(function (x) { delete used[x]; });
            }
        }
        return false;
    }
    return put(0) ? res : null;
}
function _wtFloorLevel(v) { return WT_FLOOR[Number(v)] ? Number(v) : 0; }
WT_SOLVERS.FloorPuzzle = async function (alive) {
    var sol = _wtFloorSolve(WT_FLOOR[_wtFloorLevel(_wtParams('FloorPuzzle')[0])].split(' '));
    var els = document.querySelectorAll('.floor-puzzle .puzzle-piece');
    if (!sol || els.length !== 4) throw new Error('не нашёл детали');
    if (document.querySelector('.floor-puzzle .puzzle-piece_placed')) { _gangNote('~r~Настил: уберите детали~n~или откройте заново'); return; }
    // координаты из разметки самой игры (высота сцены 1080): поле и лоток с деталями
    var cfg = _isMobileClient()
        ? { x: 431, y: 251, size: 154, gap: 6, tx: 1263, ty: 239, tsize: 658 }
        : { x: 388, y: 324, size: 120, gap: 4, tx: 1028, ty: 312, tsize: 516 };
    var order = [0, 1, 2, 3].sort(function () { return Math.random() - 0.5; });
    for (var q = 0; q < 4; q++) {
        var i = order[q], el = els[i], s = sol[i], a;
        for (var n = 0; n < s.turns; n++) {
            if (!alive()) return;
            a = _wtCenter(el);
            _wtOn(el, 'mousedown', { clientX: a.x, clientY: a.y, button: 2 });   // правая кнопка — поворот
            await _wtWait(_wtRand(380, 800));
        }
        if (!alive()) return;
        var stage = document.querySelector('.floor-puzzle__stage').getBoundingClientRect(), scale = stage.height / 1080, step = cfg.size + cfg.gap;
        var sx = stage.left + (cfg.tx + (i % 2 + 0.5) * cfg.tsize / 2) * scale;
        var sy = stage.top + (cfg.ty + (Math.floor(i / 2) + 0.5) * cfg.tsize / 2) * scale;
        var tx = stage.left + (cfg.x + s.col * step + (s.w * step - cfg.gap) / 2) * scale;
        var ty = stage.top + (cfg.y + s.row * step + (s.h * step - cfg.gap) / 2) * scale;
        var since = _wtSeq;   // игра подпишется на движение и отпускание внутри mousedown
        _wtOn(el, 'mousedown', { clientX: sx, clientY: sy });
        var restore = _wtMute(since);
        try {
            await _wtWait(_wtRand(100, 250));
            await _wtSlide({ x: sx, y: sy }, { x: tx, y: ty }, _wtRand(-50, 50) * scale, since, alive);
            await _wtWait(_wtRand(150, 350));
            if (alive()) _wtDoc('mouseup', { clientX: tx, clientY: ty }, since);
        } finally { restore(); }
        await _wtPause(450);
        if (alive() && !el.classList.contains('puzzle-piece_placed')) {
            _gangNote('~r~Настил: деталь не встала');
            console.warn('[WINTER] деталь ' + (i + 1) + ' не встала, окно ' + window.innerWidth + 'x' + window.innerHeight +
                ', сцена ' + JSON.stringify([stage.left, stage.top, stage.width, stage.height]));
            return;
        }
    }
};

// Точность: лёд/гвоздь — SPACE, когда метка в центре; баланс — держим метку клавишами Q / E
WT_SOLVERS.PrecisionGame = function (alive) {
    var balance = Number(_wtParams('PrecisionGame')[0]) === 2;
    return new Promise(function (done) {
        var armed = false, aim = 0, last = 0, held = 0, changed = 0;
        function hold(k) {
            if (k === held) return;
            if (held) _wtKey('keyup', held, wt.mark.PrecisionGame);
            held = k;
            if (held) _wtKey('keydown', held, wt.mark.PrecisionGame);
        }
        (function frame() {
            if (!alive()) { hold(0); done(); return; }
            var bar = document.querySelector('.precision-game__bar'), mark = document.querySelector('.precision-game__marker');
            if (bar && mark) {
                var d = _wtCenter(mark).x - _wtCenter(bar).x, zone = bar.getBoundingClientRect().width * 43 / 472;
                if (balance) {
                    var next = d + (d - last) * 8;
                    // рука переключает клавиши не каждый кадр
                    var want = next > zone * 0.25 ? 81 : next < -zone * 0.25 ? 69 : 0;
                    if (Date.now() - changed > 90 && want !== held) { changed = Date.now(); hold(want); }
                } else if (Math.abs(d) > zone) {
                    armed = true;
                    aim = zone * _wtRand(0.15, 0.65);   // каждый раз бьём в чуть другую точку
                } else if (armed && Math.abs(d) < aim) {
                    armed = false;
                    if (Math.random() < 0.7) {   // иногда пропускает проход
                        _wtKey('keydown', 32, wt.mark.PrecisionGame);
                        setTimeout(function () { _wtKey('keyup', 32, wt.mark.PrecisionGame); }, _wtRand(60, 140));
                    }
                }
                last = d;
            }
            requestAnimationFrame(frame);
        })();
    });
};

async function _wtSolve(id) {
    var token = ++wt.token;
    var alive = function () { return token === wt.token && _wtOpen(id); };
    // осмотреться перед первым ходом; в «Точности» метка уже движется, там реагируем сразу
    await _wtWait(id === 'PrecisionGame' ? _wtRand(0, 300) : _wtRand(1800, 3800));
    if (!alive()) return;
    return WT_SOLVERS[id](alive).catch(function (e) {
        console.warn('[WINTER] ' + id + ': ' + e.message);
        _gangNote('~r~Зима: ' + id + '~n~' + String(e.message).replace(/[\x27"]/g, ''));
    });
}

// Моментальный режим для игры, открытой сервером: окно не открываем, сразу шлём «пройдено»
function _wtInstant(id, params) {
    var p;
    try { p = typeof params === 'object' ? params : JSON.parse(params); } catch (e) { return false; }
    if (!p || !p.length) return false;
    var event = id + '_OnSuccess', extra = [];
    if (id === 'FloorPuzzle') extra = [_wtFloorLevel(p[0])];
    if (id === 'PrecisionGame') {
        if (Number(p[0]) === 2) return false;   // баланс длится по таймеру сервера — только обычный
        event = 'PrecisionGame_OnComplete';
    }
    setTimeout(function () {
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send.apply(window, [window.gm.EVENT_EXECUTE_PUBLIC, event].concat(extra));
        console.log('[WINTER] ' + event + ' отправлен');
        _gangNote('~w~' + id + '~n~~g~пройдено моментально');
    }, 0);
    return true;
}

_waitFor(function () {
    return typeof window.openInterface === 'function' && typeof window.sendClientEvent === 'function';
}, function () {
    var open = window.openInterface;
    window.openInterface = function (name, params) {
        var mode = wt.mode[name];
        if (mode === 2 && _wtInstant(name, params)) return Promise.resolve();
        if (WT_SOLVERS[name]) wt.mark[name] = _wtSeq;
        var result = open.apply(this, arguments);
        if (mode) _wtSolve(name);
        return result;
    };
});

// ── пункты меню ──
function _wtModeText(m) { return m === 2 ? '{00FF00}Моментальный' : m === 1 ? '{00FF00}Обычный' : '{FF0000}Выкл'; }

function _wtMenuItems(page) {
    if (page === 'wtg') {
        var g = WT_GAMES[wt.sel], m = wt.mode[g.id] || 0;
        var items = [
            { id: 'wt_set_1', name: 'Обычный | ' + _gangState(m === 1) },
            { id: 'wt_set_2', name: 'Моментальный | ' + _gangState(m === 2) }
        ];
        return items;
    }
    return WT_GAMES.map(function (g, i) { return { id: 'wt_game_' + i, name: g.name + ' | ' + _wtModeText(wt.mode[g.id]) }; }).concat([
        { id: 'wt_all_1', name: 'Все: обычный' },
        { id: 'wt_all_2', name: 'Все: моментальный' },
        { id: 'wt_all_0', name: 'Все: выключить' }
    ]);
}

function _wtSelect(id) {
    var parts = id.split('_'), kind = parts[1], v = Number(parts[2]);
    var show = function (page) { setTimeout(function () { _gangShowPage(page); }, 50); };
    if (id === 'page_wt') return show('wt');
    if (kind === 'game') { wt.sel = v; return show('wtg'); }
    if (kind === 'set') {
        var g = WT_GAMES[wt.sel];
        wt.mode[g.id] = wt.mode[g.id] === v ? 0 : v;
        return show('wtg');
    }
    if (kind === 'all') { WT_GAMES.forEach(function (x) { wt.mode[x.id] = v; }); return show('wt'); }
}

// ── подключение к меню банды: перехватываем функции, остальной код не трогаем ──
var origItems = _gangMenuItems, origSelect = _gangMenuSelect, origShow = _gangShowPage, origDialog = _gangDialogIntercept;

_gangMenuItems = function () {
    if (_gangPage === 'wt' || _gangPage === 'wtg') return _wtMenuItems(_gangPage);
    var items = origItems.apply(this, arguments);
    if (_gangPage === 'main') items.push({ id: 'page_wt', name: '{00CCFF}ЗИМА ИВЕНТ ТЕСТ' });
    return items;
};
_gangMenuSelect = function (index) {
    var it = _shownGangItems[index];
    if (it && (it.id === 'page_wt' || it.id.indexOf('wt_') === 0)) return _wtSelect(it.id);
    return origSelect.apply(this, arguments);
};
_gangShowPage = function (page) {
    if (page !== 'wt' && page !== 'wtg') return origShow.apply(this, arguments);
    // подменяем только заголовок наших страниц
    var add = window.addDialogInQueue, title = page === 'wt' ? 'ЗИМА ИВЕНТ ТЕСТ' : WT_GAMES[wt.sel].name;
    window.addDialogInQueue = function (info, list, n) { return add.call(this, info.replace('"Банда"', '"' + title + '"'), list, n); };
    try { origShow.apply(this, arguments); } finally { window.addDialogInQueue = add; }
};
_gangDialogIntercept = function (args) {
    // «Назад» из страницы игры ведёт в список игр, а не в главное меню
    if (args && args[0] === 'OnDialogResponse' && _gangMenuOpen && _gangPage === 'wtg' &&
        parseInt(args[1], 10) === GANG_MENU_ID && parseInt(args[2], 10) !== 1) {
        _gangMenuOpen = false;
        setTimeout(function () { _gangShowPage('wt'); }, 50);
        return true;
    }
    return origDialog.apply(this, arguments);
};
})();
// ==================== ЗИМА ИВЕНТ — END ====================

// ==================== ТЕСТ БАНКОМАТ — BEGIN ====================
// Два режима (меню АХК, видны и работают только у ATM_NICK):
//   • перевод 1 руб на счёт ATM_ACCOUNT с замером задержек сервера;
//   • перевод всего: наличные кладутся на банковский счёт, затем весь счёт уходит на ATM_ACCOUNT
//     (сначала окно подтверждения с суммой и комиссией).
// Вкл в меню → открыть банкомат → всё проходит само, после одного перевода режим выключается,
// и банкомат открывается снова сам (OnInteractionsClick — то же, что клик по «Использовать банкомат»).
// Балансы пишутся в консоль: наличные из HUD, банковский счёт из клиента (player/bankMoney).
// 01.01.2027 1:01 — перевод х2 проверен и исправлен, диалог переделан на нашем клиенте.
// 01.01.2027 — двойной перевод убран: в конечном итоге осталось починить один.
// Перевод всего добавлен после этих отметок, в игре ещё не проверен.
// Третья кнопка «АВТО-ALT»: перевод 1 руб, банкомат открывается сам, как только у него появляется подсказка ALT.
// Четвёртая кнопка — то же самое, но «перевод всего» (сначала окно подтверждения).
// Пятый пункт меню — «Повторное открытие банкомата»: если выключить, после перевода банкомат не открывается ни в одном режиме.
// Настройка запоминается (localStorage), по умолчанию включено.
// GameText от проверок банкомата выключены по умолчанию (шестой пункт меню включает их обратно, выбор запоминается).
// Всё то же самое пишется в консоль строками [ATM-TEST]. Ошибки теста тоже только в консоли, пока GameText выключен.
// 01.01.2027 — найден баг с повторной отправкой в клиенте, уже исправлено by konst.
// Шестой режим — «ДВОЙНОЙ ПЕРЕВОД 1р»: после первого перевода итоговое окно закрывается, банкомат открывается снова и идёт второй перевод 1 руб.
// По старому моду клик по подсказке разрешён не чаще раза в секунду (INTERACTIONS_COLDDOWN_CLICK +1 с), поэтому между
// кликами выдерживаем ATM_CLICK_GAP. Если подсказка после первого использования пропала, второй перевод стартует, когда она вернётся.
// Подсказку ловим по событию (Vue-наблюдатель за Interactions + хук openInterface), без опроса по таймеру.
// Автооткрытие банкомата после перевода: команда OnInteractionsClick 413 проверена вручную в консоли
// (sendClientKeyEvent('Alt') на этом клиенте не работает — нет обработчика), в самом тесте ещё не проверено.
(function () {
var ATM_NICK = 'Deni_Unreal', ATM_ACCOUNT = '247975', ATM_SUM = '1', ATM_TIMEOUT = 10000, ATM_ASK_ID = 697;
var ATM_ACTION = 'Использовать банкомат', ATM_ACTION_TYPE = 413, ATM_OPEN_DELAY = 500, ATM_AUTO_WAIT = 60000, ATM_REOPEN = 3000, ATM_CLICK_GAP = 1100;
// mode: 'one' 1 руб | 'all' всё
// step: '' ждём банкомат | 'put' список сумм | 'putsum' ввод суммы | 'dep' меню после пополнения |
//       'menu' окно счёта | 'acc' окно суммы | 'sum' итог
var atm = { runs: 1, count: 0, results: [], clickAt: 0, holdUntil: 0, notes: loadFlag('gangAtmNotes', false), reopen: loadReopen(), enabled: false, auto: false, unwatch: null, openedAt: 0, asking: false, askAuto: false, mode: 'one', step: '', sentAt: 0, startAt: 0, timer: null, times: null };

// Повторное открытие банкомата после перевода: вкл по умолчанию, выбор запоминается
function loadFlag(key, def) {
    try {
        var v = window.localStorage.getItem(key);
        return v === null ? def : v === '1';
    } catch (e) { return def; }
}
function saveFlag(key, on) {
    try { window.localStorage.setItem(key, on ? '1' : '0'); } catch (e) {}
}
function loadReopen() { return loadFlag('gangAtmReopen', true); }
function saveReopen(on) { saveFlag('gangAtmReopen', on); }
// GameText от тестов банкомата: показываем, только если включён пункт меню
function atmNote(text) { if (atm.notes) _gangNote(text); }
function isMe() {
    try { return window.App.$store.getters['player/nickName'] === ATM_NICK; } catch (e) { return false; }
}
function clean(t) { return String(t || '').replace(/\{[A-Fa-f0-9]{6}\}/g, '').trim(); }
function log(t) { console.log('[ATM-TEST] ' + t); }
// Наличные — то, что сейчас показывает HUD
function cash() {
    try { return window.getInterface('Hud').info.money; } catch (e) { return null; }
}
// Банковский счёт: сервер сам присылает его клиенту при входе и при каждом изменении
function bank() {
    try { return window.App.$store.getters['player/bankMoney']; } catch (e) { return null; }
}
// Сумма в рублях после подписи: «… счету: 1.234.567 руб» → 1234567
function rub(text, label) {
    var m = String(text || '').replace(/\{[A-Fa-f0-9]{6}\}|<t>|<n>/g, ' ')
        .match(new RegExp(label + '[\\s:]*(-?\\d[\\d\\s.,]*)руб', 'i'));
    return m ? Number(m[1].replace(/[\s.,]/g, '')) : null;
}
function money(v) { return v === null || v === undefined ? 'не прочитано' : v + ' руб'; }
function balances() { return 'наличные: ' + money(cash()) + ' | банковский счёт: ' + money(bank()); }
// Комиссия безнала, как считает мод: 1% до 100.000, 2% до 1.000.000, дальше 5%
function fee(sum) {
    var h = Math.floor(sum / 100);
    return sum < 100000 ? h : sum < 1000000 ? h * 2 : h * 5;
}
// Номер пункта в списке (мод нумерует пункты меню: «7. Безналичный перевод»)
function itemIndex(list, name) {
    return String(list || '').split(/<n>|\n/)
        .map(function (row) { return clean(row).replace(/^\d+\.\s*/, ''); })
        .indexOf(name);
}

function off() {
    clearTimeout(atm.timer);
    if (atm.unwatch) { try { atm.unwatch(); } catch (e) {} atm.unwatch = null; }
    atm.enabled = false;
    atm.auto = false;
    atm.runs = 1;
    atm.count = 0;
    atm.results = [];
    atm.step = '';
}
function fail(why) {
    off();
    log('СТОП: ' + why + ' | ' + balances());
    atmNote('~r~Тест банкомат остановлен~n~~w~' + why);
}
// Ответ на диалог мода и запуск таймера следующего шага
function answer(step, id, listitem, text) {
    atm.step = step;
    clearTimeout(atm.timer);
    atm.timer = setTimeout(function () { fail('нет ответа на шаге ' + step + ', смотри чат'); }, ATM_TIMEOUT);
    setTimeout(function () {
        atm.sentAt = Date.now();
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send(window.gm.EVENT_EXECUTE_PUBLIC, 'OnDialogResponse', id, 1, listitem, text);
    }, 0);
    return true;
}
function lap(name) {
    var ms = Date.now() - atm.sentAt;
    atm.times[name] = ms;
    log(name + ': ' + ms + ' мс');
}
// Молча жмём «Ок» на диалоге — окно игроку не показываем и не ждём его клика
function ack(id) {
    setTimeout(function () {
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send(window.gm.EVENT_EXECUTE_PUBLIC, 'OnDialogResponse', id, 1, -1, '');
    }, 0);
    return true;
}
// То же действие, что клик по подсказке у банкомата; номер берём из самой подсказки
function openAtm() {
    var type = ATM_ACTION_TYPE;
    try {
        window.App.components.Interactions.open.params.forEach(function (row) {
            if (row[1] === ATM_ACTION) type = row[0];
        });
    } catch (e) {}
    log('открываю банкомат (действие ' + type + ')');
    if (!atmPrompt()) log('подсказки у банкомата сейчас нет — сервер, скорее всего, клик не примет (подсказка вернётся, если отойти и подойти)');
    atm.clickAt = Date.now();
    atm.holdUntil = atm.clickAt + ATM_CLICK_GAP;   // сервер не принимает клики чаще раза в секунду
    try {
        var send = window.sendClientEventHandle || window.sendClientEvent;
        send(window.gm.EVENT_EXECUTE_PUBLIC, 'OnInteractionsClick', type);
    } catch (e) {
        log('не удалось открыть банкомат: ' + e.message);
    }
}
// Подсказка «ALT — Использовать банкомат» сейчас на экране?
function atmPrompt() {
    try {
        var o = window.App.components.Interactions.open;
        var params = typeof o.params === 'string' ? JSON.parse(o.params) : o.params;
        return !!(o.status && params && params.some(function (row) { return row[1] === ATM_ACTION; }));
    } catch (e) { return false; }
}
// Авто-ALT: ждём подсказку и открываем банкомат; дальше диалоги ведёт handle()
function autoWatch() {
    if (!atm.enabled || !atm.auto || atm.step || !isMe()) return;
    if (Date.now() < atm.holdUntil) return;
    if (!atmPrompt() || Date.now() - atm.openedAt < ATM_REOPEN) return;
    atm.openedAt = Date.now();
    log('подсказка у банкомата появилась');
    openAtm();
    // Не открылся — одна повторная проверка через ATM_REOPEN (цепочка кончается, когда банкомат открылся или режим выключен)
    setTimeout(autoWatch, ATM_REOPEN + 50);
}
// Событие появления подсказки: Vue сам вызывает функцию, когда меняются статус или список Interactions
function watchPrompt() {
    try {
        atm.unwatch = window.App.$watch(function () {
            var o = window.App.components.Interactions;
            return o && o.open.status ? JSON.stringify(o.open.params) : '';
        }, autoWatch);
        log('авто-ALT: слежу за подсказкой через Vue');
    } catch (e) {
        log('авто-ALT: Vue-наблюдатель недоступен (' + e.message + '), жду через openInterface');
    }
}
// Запасной путь: клиент открывает подсказку через openInterface('Interactions', …)
_waitFor(function () { return typeof window.openInterface === 'function'; }, function () {
    var open = window.openInterface;
    window.openInterface = function (name) {
        var result = open.apply(this, arguments);
        if (name === 'Interactions' && atm.enabled && atm.auto) setTimeout(autoWatch, 30);
        return result;
    };
});
// Ждём банкомат не дольше минуты, иначе выключаемся, чтобы не висеть включённым
function waitAtm() {
    clearTimeout(atm.timer);
    atm.timer = setTimeout(function () {
        if (!atm.step) { off(); log('авто-ALT: банкомат не появился за ' + ATM_AUTO_WAIT / 1000 + ' с, выключено'); atmNote('~r~Авто-ALT выключен~n~~w~Банкомат не найден'); }
    }, ATM_AUTO_WAIT);
}
// Пауза после последнего клика, чтобы повторное открытие не упёрлось в запрет «слишком часто»
function reopenDelay() { return Math.max(ATM_OPEN_DELAY, atm.holdUntil - Date.now()); }
// Двойной режим: между переводами открываем банкомат заново
function nextTransfer() {
    atm.step = '';
    var first = atm.results[0];
    var wait = Math.max(0, atm.holdUntil - Date.now(), first.startAt + ATM_CLICK_GAP - Date.now());
    waitAtm();
    log('перевод ' + atm.count + ' из ' + atm.runs + ' готов, открою банкомат ещё раз через ' + wait + ' мс');
    setTimeout(function () {
        if (!atm.enabled || atm.step) return;
        atm.openedAt = 0;
        if (atmPrompt()) { autoWatch(); return; }
        log('подсказка у банкомата пропала после первого использования: отойди и подойди снова, второй перевод пойдёт сам');
        atmNote('~w~Двойной перевод~n~~w~Отойди от банкомата и подойди снова');
    }, wait);
}
function finish() {
    lap('проведение');
    atm.times.total = Date.now() - atm.startAt;
    atm.results.push({ total: atm.times.total, times: atm.times, startAt: atm.startAt, endAt: Date.now() });
    atm.count++;
    if (atm.count < atm.runs) { nextTransfer(); return; }
    var all = atm.results.slice();
    off();
    if (all.length > 1) {
        log('ИТОГ: ' + all.map(function (r, i) { return (i + 1) + '-й ' + r.total + ' мс'; }).join(', ') +
            ', между ними ' + (all[1].startAt - all[0].endAt) + ' мс (в паузу входит ожидание клика ' + ATM_CLICK_GAP + ' мс)');
        log('по шагам: ' + all.map(function (r, i) { return (i + 1) + '-й ' + JSON.stringify(r.times); }).join(' | '));
        atmNote('~g~Тест готов~n~~w~1-й: ' + all[0].total + ' мс~n~2-й: ' + all[1].total + ' мс');
    } else {
        log('ИТОГ: перевод за ' + all[0].total + ' мс | ' + JSON.stringify(all[0].times));
        atmNote('~g~Тест готов~n~~w~Перевод: ' + all[0].total + ' мс');
    }
    // Итоговое окно закроется ответом ack() сразу, банкомат открываем чуть позже
    if (atm.reopen) setTimeout(openAtm, reopenDelay());
}
function toTransfer(id, list) {
    var index = itemIndex(list, 'Безналичный перевод');
    if (index === -1) { fail('нет пункта перевода'); return false; }
    atm.startAt = Date.now();
    atm.times = {};
    return answer('menu', id, index, '');
}

// true = диалог обработали сами, окно не показываем
function handle(info, list) {
    if (!atm.enabled || !isMe()) return false;
    var p;
    try { p = JSON.parse(String(info).trim()); } catch (e) { return false; }
    var id = parseInt(p[0], 10), style = parseInt(p[1], 10), title = clean(p[2]), button = clean(p[4]);
    // Свои меню АХК не трогаем
    if (id >= 666 && id <= 698) return false;

    if (title === 'Банкомат' && style === 2) {
        if (atm.step === 'dep') {
            log('после пополнения | ' + balances());
            return toTransfer(id, list);
        }
        if (atm.step) { fail('сервер вернул меню банкомата'); return false; }
        log('перед переводом | ' + balances());
        if (atm.mode === 'all' && Number(cash()) > 0) {
            var put = itemIndex(list, 'Положить на банковский счет');
            if (put === -1) { fail('нет пункта пополнения'); return false; }
            return answer('put', id, put, '');
        }
        return toTransfer(id, list);
    }
    if (atm.step === 'put' && title === 'Выберите сумму' && button === 'Положить') {
        var other = itemIndex(list, 'Другая сумма...');
        if (other === -1) { fail('нет пункта «Другая сумма»'); return false; }
        return answer('putsum', id, other, '');
    }
    if (title === 'Введите сумму' && button === 'Положить') {
        if (atm.step === 'putsum') return answer('dep', id, -1, String(Number(cash())));
        if (atm.step) fail('сервер не принял пополнение, смотри чат');
        return false;
    }
    if (title === 'Безналичный перевод') {
        // Окно счёта и окно суммы называются одинаково — различаем по кнопке
        if (atm.step === 'menu' && button === 'Далее') { lap('окно счёта'); return answer('acc', id, -1, ATM_ACCOUNT); }
        if (atm.step === 'acc' && button === 'Перевести') {
            if (String(list).indexOf('№' + ATM_ACCOUNT) === -1) { fail('в окне суммы другой счёт'); return false; }
            lap('поиск счёта');
            var sum = atm.mode === 'all' ? Number(bank()) : Number(ATM_SUM);
            if (!(sum > 0)) { fail('на банковском счёте нечего переводить'); return false; }
            log('перевожу ' + sum + ' руб на счёт ' + ATM_ACCOUNT + ' (комиссия ' + fee(sum) + ' руб)');
            return answer('sum', id, -1, String(sum));
        }
        if (atm.step) fail('сервер не принял ввод, смотри чат');
        return false;
    }
    // Итоговое окно не показываем и сами жмём «Ок»
    if (title === 'Перевод завершен' && atm.step === 'sum') {
        log('после перевода на банковском счёте: ' + money(bank()) +
            ' | в окне сервера: ' + money(rub(list, 'Остаток на Вашем счету')));
        finish();
        return ack(id);
    }
    return false;
}

_waitFor(function () { return typeof window.addDialogInQueue === 'function'; }, function () {
    var add = window.addDialogInQueue;
    window.addDialogInQueue = function (info, list) {
        if (handle(info, list)) return;
        return add.apply(this, arguments);
    };
});

function arm(mode, auto, runs) {
    off();
    atm.mode = mode;
    atm.enabled = true;
    atm.auto = !!auto;
    atm.runs = runs || 1;
    if (atm.auto) {
        atm.openedAt = 0;
        watchPrompt();
        autoWatch();   // подсказка уже на экране — открываем сразу
        if (!atm.step) waitAtm();   // если autoWatch уже открыл банкомат, таймер ответа на шаге не трогаем
        atmNote('~w~Тест банкомат АВТО-ALT' + (mode === 'all' ? ' (всё)' : atm.runs > 1 ? ' (двойной)' : '') + '~n~~g~Вкл~n~~w~Подойди к банкомату');
        return;
    }
    atmNote('~w~Тест банкомат~n~~g~Вкл~n~~w~Открой банкомат');
}
// Подтверждение перед переводом всех денег
function askAll(auto) {
    var c = Number(cash()) || 0, b = Number(bank()) || 0, total = c + b;
    if (!(total > 0)) { atmNote('~r~Переводить нечего'); return; }
    atm.asking = true;
    atm.askAuto = !!auto;
    window.addDialogInQueue('[' + ATM_ASK_ID + ',0,"Перевод всего","","Перевести всё","Отмена",0,0]',
        'Наличные: ' + c + ' руб<n>На банковском счёте: ' + b + ' руб<n><n>' +
        'Всё (' + total + ' руб) уйдёт на счёт №' + ATM_ACCOUNT + '.<n>' +
        'Комиссия банка: ' + fee(total) + ' руб.<n><n>' +
        (auto ? 'Перевод начнётся сам, как только подойдёшь к банкомату (сумма возьмётся на тот момент).<n><n>' : '') +
        'Отменить перевод будет нельзя.', 0);
}

// ── пункты меню ──
var origItems = _gangMenuItems, origSelect = _gangMenuSelect, origDialog = _gangDialogIntercept;
_gangMenuItems = function () {
    var items = origItems.apply(this, arguments);
    if (_gangPage === 'main' && isMe()) {
        items.push({ id: 'testatm', name: 'ТЕСТ БАНКОМАТТ | ' + _gangState(atm.enabled && atm.mode === 'one' && !atm.auto) });
        items.push({ id: 'testatmauto', name: 'ТЕСТ БАНКОМАТ АВТО-ALT 1р | ' + _gangState(atm.enabled && atm.auto && atm.mode === 'one' && atm.runs === 1) });
        items.push({ id: 'testatmdouble', name: 'ТЕСТ БАНКОМАТ ДВОЙНОЙ ПЕРЕВОД 1р | ' + _gangState(atm.enabled && atm.runs === 2) });
        items.push({ id: 'testatmall', name: 'ТЕСТ БАНКОМАТ ПЕРЕВОД ВСЕГО | ' + _gangState(atm.enabled && atm.mode === 'all' && !atm.auto) });
        items.push({ id: 'testatmallauto', name: 'ТЕСТ БАНКОМАТ АВТО-ALT ПЕРЕВОД ВСЕГО | ' + _gangState(atm.enabled && atm.mode === 'all' && atm.auto) });
        items.push({ id: 'testatmnotes', name: 'ТЕСТ БАНКОМАТ GAMETEXT | ' + _gangState(atm.notes) });
        items.push({ id: 'testatmreopen', name: 'ТЕСТ БАНКОМАТ ПОВТОРНОЕ ОТКРЫТИЕ | ' + _gangState(atm.reopen) });
    }
    return items;
};
_gangMenuSelect = function (index) {
    var it = _shownGangItems[index];
    if (!it || ['testatm', 'testatmall', 'testatmauto', 'testatmallauto', 'testatmdouble', 'testatmreopen', 'testatmnotes'].indexOf(it.id) === -1) return origSelect.apply(this, arguments);
    if (!isMe()) return;
    if (it.id === 'testatmnotes') {
        atm.notes = !atm.notes;
        saveFlag('gangAtmNotes', atm.notes);
        log('GameText тестов банкомата: ' + (atm.notes ? 'вкл' : 'выкл'));
        atmNote('~w~GameText тестов банкомата~n~~g~Вкл');
        setTimeout(function () { _gangShowPage('main'); }, 50);
        return;
    }
    if (it.id === 'testatmreopen') {
        atm.reopen = !atm.reopen;
        saveReopen(atm.reopen);
        log('повторное открытие банкомата: ' + (atm.reopen ? 'вкл' : 'выкл'));
        atmNote('~w~Повторное открытие банкомата~n~' + (atm.reopen ? '~g~Вкл' : '~r~Выкл'));
        setTimeout(function () { _gangShowPage('main'); }, 50);
        return;
    }
    var auto = it.id === 'testatmauto' || it.id === 'testatmallauto' || it.id === 'testatmdouble';
    var mode = it.id === 'testatmall' || it.id === 'testatmallauto' ? 'all' : 'one';
    var runs = it.id === 'testatmdouble' ? 2 : 1;
    if (atm.enabled && atm.mode === mode && atm.auto === auto && atm.runs === runs) {
        off();
        atmNote('~w~Тест банкомат~n~~r~Выкл');
    } else if (mode === 'all') {
        off();
        setTimeout(function () { askAll(auto); }, 50);   // после закрытия меню
        return;
    } else if (auto) {
        // меню не возвращаем: подсказка у банкомата должна остаться без диалога поверх
        arm('one', true, runs);
        return;
    } else {
        arm('one');
    }
    setTimeout(function () { _gangShowPage('main'); }, 50);
};
_gangDialogIntercept = function (args) {
    if (atm.asking && args && args[0] === 'OnDialogResponse' && parseInt(args[1], 10) === ATM_ASK_ID) {
        atm.asking = false;
        if (parseInt(args[2], 10) === 1 && isMe()) arm('all', atm.askAuto);
        else atmNote('~w~Перевод всего~n~~r~Отменён');
        return true;
    }
    return origDialog.apply(this, arguments);
};
})();
// ==================== ТЕСТ БАНКОМАТ — END ====================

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
