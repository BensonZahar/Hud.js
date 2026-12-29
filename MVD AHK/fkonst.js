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

const NICK_CHECK_ENABLED = true; // ← поменяй на false чтобы выключить проверку

// Кто допущен — решает единый список «Dostup.txt» (папка «AHK konst/Dostup»), а не этот файл.
// Ключ этого AHK в списке:
const AHK_SCOPE = 'fkonst';
function _accessCheck(nick, cb) {
    window.AhkAccess.whenReady(function (failed) {
        cb(window.AhkAccess.has(AHK_SCOPE, nick), failed);
    });
}

(function _nickCheck(callback) {
    if (!NICK_CHECK_ENABLED) { callback(); return; }

    function getNick() {
        try {
            var n = window.App && window.App.$store &&
                    window.App.$store.getters &&
                    window.App.$store.getters['player/nickName'];
            if (n && n !== "Name_Surname" && n !== "Имя_Фамилия") return n;
            return null;
        } catch (e) { return null; }
    }

    var nick = getNick();
    if (nick) {
        _accessCheck(nick, function (ok) { if (ok) callback(); });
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
        _accessCheck(n, function (ok) { if (ok) callback(); });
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
                console.log('[fkonst] ⏳ Жду ник (вход на сервер/очередь) — подписка на стор активна.');
            } catch (e) { _unwatch = null; }
        }
        if (_tryStart()) return;
        _slow = setTimeout(_arm, _unwatch ? 5000 : 500);
    })();
})(function() {
// ── КОНЕЦ ПРОВЕРКИ НИКА — всё ниже выполняется только если ник прошёл проверку ──


// Hud.js by Deni_Pels (tg:denipels)

// ================================================================
// JSK — фракционная история (Мин. внутренних дел) — ровно как на скрине
// Порядок: сверху новые. Ники фиксированные (без подстановки {nick}).
// ================================================================
const jskOptions = [
    { name: "Alpfonse_Devis изменил должность {nick} на Капитан [№6] в Мин. внутренних дел<t>2026-12-22 19:50:27<n>", action: "jsk_view" },
    { name: "Alpfonse_Devis принял {nick} в Мин. внутренних дел должность на Рядовой [№1]<t>2026-12-22 19:50:20<n>", action: "jsk_view" },
    { name: "{nick} покинул организацию Мин. внутренних дел по собственному желанию<t>2026-11-24 23:14:07<n>", action: "jsk_view" },
    { name: "Edward_Bayden изменил должность {nick} на Подполковник [№8] в Мин. внутренних дел<t>2026-10-13 18:52:31<n>", action: "jsk_view" },
    { name: "Murich_Blackwood изменил должность {nick} на Майор [№7] в Мин. внутренних дел<t>2026-10-11 14:37:05<n>", action: "jsk_view" },
    { name: "Murich_Blackwood изменил должность {nick} на Капитан [№6] в Мин. внутренних дел<t>2026-10-09 15:58:56<n>", action: "jsk_view" },
    { name: "Tomy_Lorinser изменил должность {nick} на Лейтенант [№5] в Мин. внутренних дел<t>2026-10-05 16:12:13<n>", action: "jsk_view" },
    { name: "Tomy_Lorinser принял {nick} в Мин. внутренних дел должность на Рядовой [№1]<t>2026-10-05 16:12:05<n>", action: "jsk_view" },
    { name: "{nick} покинул организацию Мин. внутренних дел по собственному желанию<t>2026-09-18 17:08:29<n>", action: "jsk_view" },
    { name: "Edward_Bayden изменил должность {nick} на Майор [№7] в Мин. внутренних дел<t>2026-09-18 15:41:49<n>", action: "jsk_view" },
    { name: "Rose_Raspberry изменил должность {nick} на Капитан [№6] в Мин. внутренних дел<t>2026-09-15 08:53:42<n>", action: "jsk_view" },
    { name: "Edward_Bayden изменил должность {nick} на Лейтенант [№5] в Мин. внутренних дел<t>2026-09-13 13:59:11<n>", action: "jsk_view" },
    { name: "Rose_Raspberry изменил должность {nick} на Прапорщик [№4] в Мин. внутренних дел<t>2026-09-10 16:27:45<n>", action: "jsk_view" },
    { name: "Edward_Bayden изменил должность {nick} на Старшина [№3] в Мин. внутренних дел<t>2026-09-07 17:41:18<n>", action: "jsk_view" },
    { name: "Rose_Raspberry изменил должность {nick} на Сержант [№2] в Мин. внутренних дел<t>2026-09-05 10:05:52<n>", action: "jsk_view" },
    { name: "Edward_Bayden принял {nick} в Мин. внутренних дел должность на Рядовой [№1]<t>2026-09-02 14:19:33<n>", action: "jsk_view" }
];

// ================================================================
// ТРУДОВАЯ v1 — пустая
// ================================================================
const FAKE_WB = {
    personalNumber: 1042290,
    issueDate:      0,
    jobs:           []
};

window.showFakeWorkBook = (playerId, showRoleplay = true) => {
    const EMPLOYMENT_HISTORY = 15;
    const autoNick = window.App?.$store?.getters["player/nickName"] || 'Name_Surname';
    const autoSkin = window.App?.$store?.getters["player/skinId"]  || 206;
    const data = [
        [autoNick, FAKE_WB.personalNumber, autoSkin, FAKE_WB.issueDate],
        FAKE_WB.jobs.map(j => [
            j.title, autoNick, j.post, j.status,
            j.fireStatus, j.inviteDate, j.fireDate,
            j.experience, j.reason, autoNick
        ])
    ];
    try {
        window.openInterface('Docs', JSON.stringify([[EMPLOYMENT_HISTORY, JSON.stringify(data)]]));
        if (showRoleplay) {
            setTimeout(() => {
                const nick = window.App?.$store?.getters["player/nickName"] || autoNick;
                const fakeMsg = `{v:${nick}}${playerId ? `[${playerId}]` : ''} просматривает свою трудовую книгу`;
                if (typeof window.onChatMessage === 'function') window.onChatMessage(fakeMsg, 'FFDD90FF');
            }, 300);
        }
    } catch (e) { console.error('[WBoo] Ошибка:', e); }
};

// ================================================================
// ТРУДОВАЯ v2 — Мин. внутренних дел (две записи, синхронно с jskOptions)
//
// Расчёт дат (Unix UTC):
//   Впервые выдана:                 2026-09-02 00:00:00  →  1788307200
//   МВД принят (1-й раз, Рядовой):  2026-09-02 14:19:33  →  1788358773
//   МВД уволился (последняя: Майор [№7]):       2026-09-18 17:08:29  →  1789751309
//   МВД принят (2-й раз, Рядовой):  2026-10-05 16:12:05  →  1791216725
//   МВД уволился (последняя: Подполковник [№8]): 2026-11-24 23:14:07  →  1795562047
//   status 0 = работает | status 1 = уволен | fireStatus 0 = серый квадрат даты
// Порядок: сверху новые.
// ================================================================
const FAKE_WB2 = {
    personalNumber: 1042290,
    issueDate:      1788307200,   // 2026-09-02 00:00:00 — дата выдачи трудовой книги
    jobs: [
        {
            title:      "Мин. внутренних дел",
            post:       "Подполковник",
            status:     1,            // уволен
            fireStatus: 0,
            inviteDate: 1791216725,   // 2026-10-05 16:12:05 — принят
            fireDate:   1795562047,   // 2026-11-24 23:14:07 — уволился
            experience: "1 мес.",
            reason:     "Не указана"
        },
        {
            title:      "Мин. внутренних дел",
            post:       "Майор",
            status:     1,            // уволен
            fireStatus: 0,
            inviteDate: 1788358773,   // 2026-09-02 14:19:33 — принят
            fireDate:   1789751309,   // 2026-09-18 17:08:29 — уволился
            experience: "16 дн.",
            reason:     "Не указана"
        }
    ]
};

window.showFakeWorkBook2 = (playerId, showRoleplay = true) => {
    const EMPLOYMENT_HISTORY = 15;
    const autoNick = window.App?.$store?.getters["player/nickName"] || 'Name_Surname';
    const autoSkin = window.App?.$store?.getters["player/skinId"]  || 206;
    const data = [
        [autoNick, FAKE_WB2.personalNumber, autoSkin, FAKE_WB2.issueDate],
        FAKE_WB2.jobs.map(j => [
            j.title, autoNick, j.post, j.status,
            j.fireStatus, j.inviteDate, j.fireDate,
            j.experience, j.reason, autoNick
        ])
    ];
    try {
        window.openInterface('Docs', JSON.stringify([[EMPLOYMENT_HISTORY, JSON.stringify(data)]]));
        if (showRoleplay) {
            setTimeout(() => {
                const nick = window.App?.$store?.getters["player/nickName"] || autoNick;
                const fakeMsg = `{v:${nick}}${playerId ? `[${playerId}]` : ''} просматривает свою трудовую книгу`;
                if (typeof window.onChatMessage === 'function') window.onChatMessage(fakeMsg, 'FFDD90FF');
            }, 300);
        }
    } catch (e) { console.error('[WBoo2] Ошибка:', e); }
};

// ================================================================
// ALIS — фейк список наказаний
// ================================================================
const alisOptions = [];

window.showAlisMenu = (playerId) => {
    giveLicenseTo = playerId;
    const title = `{FFCD00}Последние 10 наказаний за 2 месяца`;
    const header = `Тип наказания<t><t>Дата наказания<t>Ник администратора<t>Причина<n><n>`;
    const body = alisOptions.length === 0
        ? `{FFFFFF}Список наказаний пуст`
        : alisOptions.map(item => `{FFFFFF}${item.type}<t><t>${item.date}<t>${item.admin}<t>${item.reason}<n>`).join('');
    // Используем window.addDialogInQueue напрямую — к этому моменту _expectCmd уже null,
    // поэтому рекурсии нет
    window.addDialogInQueue(`[670,0,"${title}","","Закрыть","",0,0]`, header + body, 0);
};

// ================================================================
// ================================================================
// ПЕРЕКЛЮЧАТЕЛЬ — Alt+9 (по умолчанию ВЫКЛЮЧЕН)
// ================================================================
// ================================================================
let jskEnabled = false;

// Флаги ожидания серверного ответа
let _expectCmd   = null;  // 'wbook' | 'team' | 'alist'
let _expectId    = -1;
let _expectTimer = null;
let _teamFallbackTimer = null;

let _teamSuppressUntil = 0;

function _clearExpect() {
    _expectCmd = null;
    _expectId  = -1;
    if (_expectTimer) { clearTimeout(_expectTimer); _expectTimer = null; }
    if (_teamFallbackTimer) { clearTimeout(_teamFallbackTimer); _teamFallbackTimer = null; }
}

// Открыть фейк «Фракционная история» напрямую (флаг ожидания к этому моменту уже сброшен,
// поэтому перехватчик addDialogInQueue пропустит вызов в оригинал — рекурсии нет)
function _openFakeTeamHistory() {
    const autoNick = window.App?.$store?.getters["player/nickName"] || 'Name_Surname';
    let list = '';
    jskOptions.forEach(item => list += item.name.replace(/\{nick\}/g, autoNick) + '<n>');
    window.addDialogInQueue(`[670,2,"Фракционная история","","Далее","Отмена",0,1]`, list, 0);
}

function _setExpect(cmd, id) {
    _clearExpect();
    _expectCmd  = cmd;
    _expectId   = id;
    // Автосброс через 5 сек, если сервер не ответил
    _expectTimer = setTimeout(_clearExpect, 5000);

    // ФИКС: если в оригинале по /team_history ничего не найдено, сервер не открывает
    // диалог (шлёт только сообщение в чат) — перехватывать нечего и фейк не открывался.
    // Если диалог за 1.2 сек не пришёл — открываем фейк сами.
    if (cmd === 'team') {
        // 4 сек после /team_history глушим серверное «информации не найдено» в чате
        _teamSuppressUntil = Date.now() + 4000;
        _teamFallbackTimer = setTimeout(() => {
            _teamFallbackTimer = null;
            if (jskEnabled && _expectCmd === 'team') {
                console.log('[JSK] /team_history: сервер не открыл диалог (нет данных) → фейк');
                _clearExpect();
                _openFakeTeamHistory();
            }
        }, 1200);
    }
}

// Уведомление в чате о состоянии переключателя
function _notifyToggle() {
    if (typeof window.onChatMessage !== 'function') return;
    if (jskEnabled) {
        window.onChatMessage('{999999}FKONST2 — {33DD77}Включён', '999999FF');
    } else {
        window.onChatMessage('{999999}FKONST2 — {EE4444}Выключён', '999999FF');
    }

    // Автоудаление уведомления через 3 секунды
    setTimeout(() => {
        try {
            const hud = window.interface('Hud');
            if (!hud || !hud.$refs || !hud.$refs.chat) return;
            const chat = hud.$refs.chat;
            if (!Array.isArray(chat.messages)) return;
            chat.messages = chat.messages.filter(m => {
                if (!m.content) return true;
                return !m.content.some(c => c.text && c.text.includes('FKONST'));
            });
        } catch (_) { /* тихо */ }
    }, 3000);
}

// Слушатель Alt+9 (без зависимости от engine — вешаем сразу)
document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.code === 'Digit9' || e.key === '9')) {
        jskEnabled = !jskEnabled;
        _notifyToggle();
        console.log(`[JSK] jskEnabled = ${jskEnabled}`);
    }
});

// ================================================================

let giveLicenseTo = -1;

const init = () => {

    // ============================================================
    // ФИКС КОНФЛИКТА С mvdF.js
    // Сохраняем обработчики, которые были ДО нас (это mvdF.js).
    // Всё, что мы не обрабатываем сами, передаём им, а не в engine.
    // Так /dahk и команды mvdF работают в любом порядке загрузки.
    // ============================================================
    const _fkonstPrevSendChatInput   = window.sendChatInput;
    const _fkonstPrevSendClientEvent = window.sendClientEvent;

    const _fkonstForwardChat = (e) => {
        if (typeof _fkonstPrevSendChatInput === "function") {
            _fkonstPrevSendChatInput(e);
        } else {
            window.App.developmentMode || engine.trigger("SendChatInput", e);
        }
    };

    // ============================================================
    // ПЕРЕХВАТ window.openInterface
    // Цель: /wbook (сервер открывает трудовую, тип 15) → /wboo2
    // ============================================================
    const _origOpenInterface = window.openInterface;

    window.openInterface = function(name, data, ...rest) {
        if (jskEnabled && name === 'Docs' && _expectCmd === 'wbook') {
            try {
                const parsed = JSON.parse(data);
                // Трудовая книга = первый элемент массива с type === 15 (EMPLOYMENT_HISTORY)
                if (Array.isArray(parsed) && Array.isArray(parsed[0]) && parsed[0][0] === 15) {
                    const id = (_expectCmd === 'wbook') ? _expectId : -1;
                    _clearExpect();
                    console.log('[JSK] Перехват /wbook → showFakeWorkBook2', id);
                    window.showFakeWorkBook2(id, false); // сервер сам пишет "просматривает" — не дублируем
                    return; // блокируем оригинальный вызов
                }
            } catch (_) { /* не валидный JSON — пропускаем */ }
        }
        // Всё остальное — оригинал
        return _origOpenInterface && _origOpenInterface.call(this, name, data, ...rest);
    };

    // ============================================================
    // ПЕРЕХВАТ window.addDialogInQueue
    // Цель: /team_history → /team_histor | /alist → /alis
    //
    // ВАЖНО: сохраняем ссылку на оригинал ДО замены, чтобы
    // избежать рекурсии при вызове из showAlisMenu и наших
    // фейк-обработчиков.
    // ============================================================
    const _origAddDialog = window.addDialogInQueue;

    window.addDialogInQueue = function(dialogData, body, type) {
        if (jskEnabled && _expectCmd) {
            const cmd = _expectCmd;
            const id  = _expectId;
            _clearExpect(); // сбрасываем ДО любых дальнейших вызовов

            if (cmd === 'team') {
                console.log('[JSK] Перехват /team_history → фейк фракционная история');
                const autoNick = window.App?.$store?.getters["player/nickName"] || 'Name_Surname';
                let list = '';
                jskOptions.forEach(item =>
                    list += item.name.replace(/\{nick\}/g, autoNick) + '<n>');
                // Вызываем ОРИГИНАЛ напрямую, минуя наш перехват
                _origAddDialog && _origAddDialog.call(window,
                    `[670,2,"Фракционная история","","Далее","Отмена",0,1]`,
                    list,
                    0
                );
                return;
            }

            if (cmd === 'alist') {
                console.log('[JSK] Перехват /alist → фейк список наказаний');
                // showAlisMenu вызовет window.addDialogInQueue,
                // но к этому моменту _expectCmd уже null → рекурсии нет
                showAlisMenu(id);
                return;
            }
        }
        // Всё остальное (включая вызовы из наших /team_histor, /alis, showAlisMenu)
        return _origAddDialog && _origAddDialog.call(this, dialogData, body, type);
    };

    // ============================================================
    // sendChatInput — обработка команд
    // ============================================================
    window.sendChatInputCustom = e => {
        const args = e.split(" ");

        // ---------- Наши собственные команды (всегда работают) ----------

        if (args[0] === "/team_histor") {
            giveLicenseTo = args[1];
            const autoNick = window.App?.$store?.getters["player/nickName"] || 'Name_Surname';
            let list = '';
            jskOptions.forEach(item => list += item.name.replace(/\{nick\}/g, autoNick) + '<n>');
            window.addDialogInQueue(`[670,2,"Фракционная история","","Далее","Отмена",0,1]`, list, 0);

        } else if (args[0] === "/alis") {
            showAlisMenu(args[1]);

        } else if (args[0] === "/wboo") {
            showFakeWorkBook(args[1]);

        } else if (args[0] === "/wboo2") {
            showFakeWorkBook2(args[1]);

        // ---------- Перехват серверных команд (только когда включён) ----------

        } else if (jskEnabled && args[0] === "/wbook") {
            // Ставим флаг и отправляем на сервер.
            // Ответ (openInterface 'Docs' тип 15) поймаем выше.
            _setExpect('wbook', args[1]);
            _fkonstForwardChat(e);

        } else if (jskEnabled && (args[0] === "/team_history" || args[0] === "/teamhistory")) {
            // Ставим флаг и отправляем на сервер.
            // Ответ (addDialogInQueue) поймаем выше.
            _setExpect('team', args[1]);
            _fkonstForwardChat(e);

        } else if (jskEnabled && args[0] === "/alist") {
            // Ставим флаг и отправляем на сервер.
            // Ответ (addDialogInQueue) поймаем выше.
            _setExpect('alist', args[1]);
            _fkonstForwardChat(e);

        // ---------- Всё остальное — на сервер (или предыдущий обработчик mvdF) ----------

        } else {
            _fkonstForwardChat(e);
        }
    };

    // ============================================================
    // sendClientEvent — обработка ответов на диалог 670
    // ============================================================
    window.sendClientEventCustom = (event, ...args) => {
        if (args[0] === "OnDialogResponse" && args[1] === 670) {
            if (args[2] === 1) {
                // Нажата кнопка "Далее" (button1) в нашем диалоге фракционной истории
                const idx = args[3] - 1;
                if (idx >= 0 && idx < jskOptions.length) {
                    sendMessagesWithDelay([
                        "/me открыл служебный КПК",
                        "/do На экране отображается фракционная история.",
                        "/me изучает информацию на экране"
                    ], [0, 700, 700]);
                }
            }
            // Диалог 670 — наш, серверу не отправляем
            return;
        }
        if (typeof _fkonstPrevSendClientEvent === "function") {
            _fkonstPrevSendClientEvent(event, ...args);
        } else {
            window.sendClientEventHandle?.(event, ...args);
        }
    };

    window.sendChatInput   = window.sendChatInputCustom;
    window.sendClientEvent = window.sendClientEventCustom;

    console.log("════════════════════════════════════════════════");
    console.log("[JSK]   Alt+9            — включить/выключить перехват");
    console.log("[JSK]   /team_histor     — фракционная история (напрямую)");
    console.log("[JSK]   /wbook  [id]     — трудовая МВД (при вкл. перехватит сервер)");
    console.log("[JSK]   /team_history    — история фракции (при вкл. перехватит сервер)");
    console.log("[JSK]   /alist  [id]     — наказания (при вкл. перехватит сервер)");
    console.log("[ALIS]  /alis   [id]     — фейк наказания (напрямую)");
    console.log("[WBoo]  /wboo   [id]     — пустая трудовая (напрямую)");
    console.log("[WBoo2] /wboo2  [id]     — трудовая МВД (напрямую)");
    console.log("════════════════════════════════════════════════");
};

function sendMessagesWithDelay(messages, delays, index = 0) {
    if (index >= messages.length) return;
    setTimeout(() => {
        sendChatInput(messages[index]);
        sendMessagesWithDelay(messages, delays, index + 1);
    }, delays[index]);
}

if (window.engine) {
    init();
} else {
    const check = setInterval(() => {
        if (window.engine) { clearInterval(check); init(); }
    }, 100);
}

// ================================================================
// ЛОГГЕР — перехватываем onChatMessage, пишем цвет в консоль
// Открой оригинальный /wbook — в консоли появится точный цвет
// ================================================================
const _origOnChatMsg = window.onChatMessage;
window.onChatMessage = function(text, color) {
    // ФИКС /team_history: сервер ответил сообщением «не найдено/нет записей» вместо диалога —
    // открываем фейк сразу, не дожидаясь таймера
    if (jskEnabled && _expectCmd === 'team' &&
        /(не найден|не найдено|отсутству|нет (записей|информации|данных)|пуст|не состоял|ничего не)/i.test(String(text))) {
        console.log('[JSK] /team_history: сервер ответил "не найдено" → фейк');
        _clearExpect();
        setTimeout(_openFakeTeamHistory, 0);
    }

    // Скрываем серверное сообщение «информации не найдено» после /team_history,
    // пока включён Alt+9 (фейк-диалог уже открыт вместо него)
    if (jskEnabled && Date.now() < _teamSuppressUntil) {
        const _plain = String(text).replace(/\{[0-9A-Fa-f]{6,8}\}/g, '');
        if (/(информаци\S*\s+не\s+найден|не\s+найден[оа]?|нет\s+(записей|информации|данных)|ничего\s+не\s+найден)/i.test(_plain)) {
            console.log('[JSK] Скрыто серверное сообщение:', _plain);
            if (_expectCmd === 'team') {
                _clearExpect();
                setTimeout(_openFakeTeamHistory, 0);
            }
            return;
        }
    }

    if (/трудовую книгу/i.test(String(text))) {
        console.log(`[WBOOK COLOR] raw color="${color}" | text="${text}"`);
    }

    // ── Замена уровня стиля одежды (перенесено из mvdF.js) ──────────────────
    // Серверное сообщение вида: "...прокачали новый () стиль одежды {FFFFFF}29{75A3D2} из {FFFFFF}600..."
    if (typeof text === 'string' && text.includes('стиль одежды')) {
        try {
            const _before = text;
            if (window._mvdClothingStyleLevel !== null && window._mvdClothingStyleLevel !== undefined) {
                const _lvl = window._mvdClothingStyleLevel;
                text = text.replace(
                    /(\{FFFFFF\})\d+(\{75A3D2\} из \{FFFFFF\}600)/g,
                    '$1' + _lvl + '$2'
                );
                if (text !== _before) {
                    window._mvdClothingStyleLevel = _lvl + 1;
                    console.log('[STYLE] Уровень стиля: ' + _lvl + ' / 600 → следующий: ' + window._mvdClothingStyleLevel);
                }
            }
        } catch (_e) {
            console.warn('[STYLE-FIX] Ошибка замены стиля:', _e);
        }
    }
    // ────────────────────────────────────────────────────────────────────────

    if (typeof _origOnChatMsg === 'function') _origOnChatMsg.call(this, text, color);
};


// ================================================================
// /are [1-6]   — визуальный тест системы арестов (МВД)
//               — визуальный тест сопровождения (ФСИН, без числа)
// /are_s <N>   — МВД:  вручную выставить уровень стиля одежды (0–600)
//               — ФСИН: вручную выставить счётчик вызовов X/10
// ================================================================
(function() {
    // Локальный snAdd — работает без ZkmScreenNotification из mvdF
    function snAdd(payload) {
        try {
            const sn = window.AhkNotify;
            if (sn && typeof sn.add === 'function') sn.add(payload);
        } catch(e) {}
    }

    const originalSendChatInput = window.sendChatInput;

    // ── Скины ФСИН (из fsin.js — fsinSkins) ──────────────────────────────────
    const FSIN_SKINS = [86, 128, 15398, 15399, 15400, 15401, 15402, 15403, 15404, 15405];

    // ── Скины МВД (переданы пользователем) ───────────────────────────────────
    const MVD_SKINS = [15321, 15323, 15325, 15330, 15332, 15334, 15335,
                       190, 148, 15340, 15341, 15342, 15343, 15344, 15348, 15351];

    // ── Получить текущий ID скина ─────────────────────────────────────────────
    function getCurrentSkinId() {
        // Сначала смотрим на window._fsinSkinId (выставляется трекером в fsin.js)
        if (window._fsinSkinId !== undefined && window._fsinSkinId !== null) {
            return window._fsinSkinId;
        }
        // Фолбэк: читаем из стора напрямую
        try {
            const menuInterface = window.interface && window.interface("Menu");
            if (menuInterface && menuInterface.$store) {
                const sid = menuInterface.$store.getters["player/skinId"];
                if (sid !== undefined) return Number(sid);
            }
        } catch (e) {}
        return null;
    }

    // ── Определить тип формы: 'fsin' | 'mvd' | 'unknown' ────────────────────
    function getSkinType() {
        const skinId = getCurrentSkinId();
        if (skinId === null) return 'unknown';
        if (FSIN_SKINS.includes(skinId)) return 'fsin';
        if (MVD_SKINS.includes(skinId))  return 'mvd';
        return 'unknown'; // не МВД и не ФСИН — по умолчанию МВД-поведение
    }

    // Уровень стиля одежды (МВД): глобальный, живёт пока не перезагрузится страница.
    if (window._mvdClothingStyleLevel === undefined) window._mvdClothingStyleLevel = null;

    // Счётчик вызовов ФСИН: null = ещё не использовался, стартует с 1
    if (window._fsinCallsCount === undefined) window._fsinCallsCount = null;

    // Последний полученный от движка список игроков онлайн
    let latestPlayerList = null;

    const originalOnUpdatePlayersList = window.onUpdatePlayersList;
    window.onUpdatePlayersList = function(e) {
        latestPlayerList = e;
        window._mvdPlayerList = e;
        if (originalOnUpdatePlayersList) {
            originalOnUpdatePlayersList.apply(this, arguments);
        }
    };

    function requestPlayerListUpdate() {
        try { window.updatePlayerList && window.updatePlayerList(); } catch (e) {}
    }

    function getLeadingColor(text) {
        const match = text.match(/^\{([0-9A-Fa-f]{6})\}/);
        return match ? match[1] : 'FFFFFF';
    }

    function getRandomDelay() {
        return Math.floor(Math.random() * 2500) + 500;
    }

    function getRandomCriminal() {
        const criminals = [
            'Dima_Bogrovin', 'Kayto_Kirishima', 'Sergey_Petrov',
            'Alex_Smirnov', 'Ivan_Ivanov', 'Mihail_Sokolov'
        ];
        return criminals[Math.floor(Math.random() * criminals.length)];
    }

    function getRandomOfficer() {
        const officers = ['Zahar_Konstov', 'Maxim_Vortex', 'Ivan_Rorger', 'Van_Rorger'];
        return officers[Math.floor(Math.random() * officers.length)];
    }

    function getOwnNick() {
        try {
            return window.App && window.App.$store &&
                   window.App.$store.getters &&
                   window.App.$store.getters['player/nickName'];
        } catch (e) { return null; }
    }

    function getOwnId() {
        try {
            return latestPlayerList && latestPlayerList.local
                ? latestPlayerList.local.id : null;
        } catch (e) { return null; }
    }

    // ── Фракционный фильтр ────────────────────────────────────────────────────
    const FACTION_COLORS = new Set([
        'ccff00', '996633', 'ff6666', 'ff6600', '170000', '0000ff', '000000',
    ]);

    function playerColorToHex6(color) {
        if (color === null || color === undefined) return null;
        if (typeof color === 'number') {
            const rgb = (color >>> 8) & 0xFFFFFF;
            return rgb.toString(16).padStart(6, '0');
        }
        if (typeof color === 'string') {
            const c = color.replace(/^#/, '').toLowerCase();
            if (c.length === 8) return c.slice(0, 6);
            if (c.length === 6) return c;
        }
        return null;
    }

    function isFactionPlayer(player) {
        if (!player) return false;
        const hex = playerColorToHex6(player.color);
        if (hex === null) return false;
        const isFaction = FACTION_COLORS.has(hex);
        if (isFaction) console.log(`[ARE] 🚫 Пропускаем фракционного игрока: ${player.name} (цвет: #${hex})`);
        return isFaction;
    }

    function getRandomRealPlayer() {
        if (!latestPlayerList || !Array.isArray(latestPlayerList.players) || latestPlayerList.players.length === 0) {
            return null;
        }
        const myId = getOwnId();
        const civils = latestPlayerList.players.filter(p =>
            p.id !== myId &&
            !isFactionPlayer(p) &&
            !(p.name && p.name.startsWith('Mask_'))
        );
        if (civils.length > 0) {
            console.log(`[ARE] ✅ Пул гражданских: ${civils.length} чел.`);
            return civils[Math.floor(Math.random() * civils.length)];
        }
        const others = latestPlayerList.players.filter(p =>
            p.id !== myId && !(p.name && p.name.startsWith('Mask_'))
        );
        const pool = others.length ? others : latestPlayerList.players;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    // ── Хелпер: отправить серию сообщений с задержками ───────────────────────
    function sendDelayedMessages(messages) {
        let totalDelay = 0;
        messages.forEach((msg, index) => {
            totalDelay += msg.delay;
            setTimeout(() => {
                window.onChatMessage(msg.text, [0, 0, getLeadingColor(msg.text)]);
                const cleanText = msg.text
                    .replace(/\{[0-9A-Fa-f]{6}\}/g, '')
                    .replace(/\{v:[^}]+\}/g, '')
                    .trim();
                console.log(`[${index + 1}] ${cleanText}`);
            }, totalDelay);
        });
        return totalDelay;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // ОСНОВНОЙ ПЕРЕХВАТЧИК КОМАНД
    // ═══════════════════════════════════════════════════════════════════════════
    window.sendChatInput = function(text) {

        // ── /are_s <число> ────────────────────────────────────────────────────
        if (text && text.startsWith('/are_s')) {
            const parts = text.split(' ');
            const num = parts.length > 1 ? parseInt(parts[1], 10) : NaN;
            const skinType = getSkinType();

            if (skinType === 'fsin') {
                // ФСИН: выставляем счётчик вызовов X/10
                if (isNaN(num) || num < 1 || num > 600) {
                    console.log('[TEST] ⚠️ ФСИН: /are_s <число от 1 до 600>');
                    return;
                }
                window._fsinCallsCount = num;
                snAdd(`[1, "Вызовы ФСИН", "Счётчик выставлен: ${num}/10. Следующий вызов покажет ${num}/10", "00FF00", 2500]`);
                console.log(`[TEST] 📋 ФСИН: счётчик вызовов → ${num}/10`);
                return;

            } else {
                // МВД: выставляем уровень стиля одежды
                if (isNaN(num) || num < 0 || num > 600) {
                    console.log('[TEST] ⚠️ МВД: /are_s <число от 0 до 600>');
                    return;
                }
                window._mvdClothingStyleLevel = num;
                snAdd(`[1, "Стиль одежды", "Уровень выставлен: ${num} / 600. Следующий арест покажет ${num}", "00FF00", 2500]`);
                console.log(`[TEST] 👕 МВД: уровень стиля одежды → ${num} / 600`);
                return;
            }
        }

        // ── /are ─────────────────────────────────────────────────────────────
        if (text && text.startsWith('/are')) {
            requestPlayerListUpdate();

            const skinType = getSkinType();
            const officer         = getOwnNick()  || getRandomOfficer();
            const officerId       = getOwnId();
            const officerIdDisplay = (officerId !== null && officerId !== undefined) ? officerId : 529;
            const realCriminal    = getRandomRealPlayer();
            const criminal        = realCriminal ? realCriminal.name : getRandomCriminal();

            // ── ФСИН: сопровождение заключённого ─────────────────────────────
            if (skinType === 'fsin') {
                // Инициализируем счётчик если ещё не задан
                if (window._fsinCallsCount === null || window._fsinCallsCount === undefined) {
                    window._fsinCallsCount = 1;
                }

                const currentCount = window._fsinCallsCount;
                window._fsinCallsCount = currentCount + 1; // следующий вызов +1

                console.log(`[TEST] 🔒 ФСИН: сопровождение ${currentCount}/10 | ${officer}[${officerIdDisplay}] → ${criminal}`);

				const messages = [
					{
						delay: 0,    // как в оригинале — мгновенно
						text: `{75A3D2}Вы успешно сопроводили заключенного. {FFFFFF}Вызов завершен.`
					},
					{
						delay: 10,   // 10 мс — как в оригинале
						text: `{75A3D2}Вы сопроводили заключенного и заработали {FFFFFF}1500 руб. {75A3D2}Выполненных вызовов: {FFFFFF}${currentCount}/10.`
					}
				];

                const totalDelay = sendDelayedMessages(messages);
                setTimeout(() => {
                    console.log(`[TEST] ✅ ФСИН: вызов ${currentCount}/10 завершён. Следующий будет ${currentCount + 1}/10`);
                    console.log(`[TEST] 💰 Заработано: 1500 руб.`);
                }, totalDelay + 500);

                return;
            }

            // ── МВД: задержание преступника (текущее поведение) ───────────────
            {
                const parts = text.split(' ');
                let stars = 1;
                if (parts.length > 1) {
                    const num = parseInt(parts[1]);
                    if (!isNaN(num) && num >= 1 && num <= 6) stars = num;
                }

                const settings = {
                    1: { minutes: 20, bonus: 10000, exp: 5 },
                    2: { minutes: 40, bonus: 20000, exp: 10 },
                    3: { minutes: 60, bonus: 30000, exp: 15 },
                    4: { minutes: 80, bonus: 40000, exp: 20 },
                    5: { minutes: 100, bonus: 50000, exp: 25 },
                    6: { minutes: 120, bonus: 60000, exp: 30 }
                };
                const config = settings[stars];

                if (window._mvdClothingStyleLevel === null || window._mvdClothingStyleLevel === undefined) {
                    window._mvdClothingStyleLevel = Math.floor(Math.random() * 20) + 1;
                }
                const newLevel      = window._mvdClothingStyleLevel;
                window._mvdClothingStyleLevel = newLevel + 1;
                const previousLevel = newLevel - 1;
                const maxLevel      = 600;

                console.log(`[TEST] ⭐ ${stars} звезд | ⏱ ${config.minutes} мин | 💰 ${config.bonus} руб | ✨ +${config.exp} опыта`);
                console.log(`[TEST] 👮 ${officer}[${officerIdDisplay}] задерживает ${criminal}${realCriminal ? ` (реальный игрок, ID ${realCriminal.id})` : ' (фолбэк-имя)'}`);

                const destination = stars >= 4 ? 'тюрьму' : 'полицейский участок';
                const messages = [
                    {
                        delay: 500,
                        text: `{DD90FF}{v:${officer}}[${officerIdDisplay}] передаёт преступника ${criminal} в ${destination}`
                    },
                    {
                        delay: getRandomDelay(),
                        text: `{75A3D2}Вы успешно {FFFFFF}провели задержание{75A3D2} и прокачали новый (Артёмчик) стиль одежды {FFFFFF}${newLevel}{75A3D2} из {FFFFFF}${maxLevel}{75A3D2}.`
                    },
                    {
                        delay: getRandomDelay(),
                        text: `{FFFFFF}${criminal} был доставлен в тюрьму для отбывания наказания`
                    },
                    {
                        delay: getRandomDelay(),
                        text: `{66CC00}Время заключения: ${config.minutes}:00`
                    },
                    {
                        delay: getRandomDelay(),
                        text: `{FFDF87}Вы получили премию к зарплате в размере {FFFFFF}${config.bonus} руб {FFDF87}за {FFFFFF}'Задержание преступника'`
                    }
                ];

                const totalDelay = sendDelayedMessages(messages);
                setTimeout(() => {
                    console.log(`[TEST] ✅ Готово! (визуальный тест, реальных изменений в игре не произошло)`);
                    console.log(`[TEST] ⭐${stars} | ⏱${config.minutes} мин | 💰${config.bonus} руб | ✨+${config.exp} опыта`);
                    console.log(`[TEST] 👕 Прокачка: ${previousLevel} → ${newLevel} / ${maxLevel}`);
                }, totalDelay + 500);

                return;
            }
        }

        if (originalSendChatInput) {
            originalSendChatInput.apply(this, arguments);
        }
    };

    // Запрашиваем список игроков сразу при загрузке скрипта
    requestPlayerListUpdate();

    console.log('[TEST] ✅ /are загружен в fkonst.js (МВД + ФСИН режимы)');
    console.log('[TEST] 📋 МВД:  /are [1-6]    — симуляция ареста с прокачкой');
    console.log('[TEST] 📋 МВД:  /are_s <0-600> — вручную выставить уровень стиля одежды');
    console.log('[TEST] 📋 ФСИН: /are          — симуляция сопровождения заключённого (1500 руб.)');
    console.log('[TEST] 📋 ФСИН: /are_s <1-600> — вручную выставить счётчик вызовов X/10');
})();
// ================================================================
// [FKONST GT-LOG BLOCK] — логгер GameText: вставить в самый низ файла
// Каждое появление gametext пишется в консоль в ПОЛНОМ формате:
// RAW JSON + расшифровка всех полей + строки текста с цветами
// ================================================================
(function () {
    if (window.__gtLogLoaded) return;
    window.__gtLogLoaded = true;

    const GT_TYPES = ['center-type', 'top-type', 'right-type', 'bottom-type', 'key-type'];
    const GT_TYPE_NAMES = ['CENTER', 'TOP', 'RIGHT', 'BOTTOM', 'KEY'];
    const GT_COLORS = { r: 'red', y: 'yellow', p: 'purple', w: 'white', b: 'blue', g: 'green', d: 'gray', o: 'orange' };

    // ──_plain text из HTML (без тегов) ──
    function htmlToPlain(html) {
        try {
            const d = document.createElement('div');
            d.innerHTML = String(html).split('_').join(' ');
            return d.textContent || '';
        } catch (_) { return String(html); }
    }

    // ── Полный лог одного gametext ──
    function logGameText(raw, gt) {
        let t = raw;
        try { if (typeof raw === 'string') t = JSON.parse(raw); } catch (_) {}
        if (!Array.isArray(t)) { console.log('[GT] ⚠️ не массив:', raw); return; }
        const [type, text, duration, offset, keyCode, force, sound, fontSize] = t;
        console.log('═══════════════ GAME TEXT ═══════════════');
        console.log(`[GT] RAW: ${typeof raw === 'string' ? raw : JSON.stringify(raw)}`);
        console.log(`[GT] type:     ${type} (${GT_TYPE_NAMES[type] || '?'} / ${GT_TYPES[type] || '?'})`);
        console.log(`[GT] duration: ${duration} мс ${duration > 0 ? '(самоудаление)' : '(без таймера)'}`);
        console.log(`[GT] offset:   ${offset}`);
        console.log(`[GT] keyCode:  ${keyCode}`);
        console.log(`[GT] force:    ${force} ${force ? '(показ поверх интерфейсов/диалогов)' : ''}`);
        console.log(`[GT] sound:    ${sound} ${sound ? '(UI_Notification_01.mp3)' : ''}`);
        console.log(`[GT] fontSize: ${fontSize} vh`);
        console.log(`[GT] text raw: ${text}`);
        // Построчно с расшифровкой цветовых кодов
        String(text).split('~n~').forEach((line, i) => {
            const decoded = line.replace(/~([rypwbgdo])~/g, (m, c) => `{${GT_COLORS[c]}}`);
            console.log(`[GT]   строка ${i}: ${decoded}`);
        });
        // Как это выглядит на экране (plain)
        try {
            if (gt && typeof gt.formatText === 'function') {
                console.log(`[GT] на экране: ${htmlToPlain(gt.formatText(text, fontSize))}`);
            }
        } catch (_) {}
        console.log('═════════════════════════════════════════');
    }

    // ── Патч экземпляра компонента GameText (add — единственная точка входа) ──
    function patchInstance(gt) {
        if (!gt || gt.__gtPatched) return;
        const orig = gt.add;
        if (typeof orig !== 'function') return;
        gt.add = function (e) {
            try { logGameText(e, this); } catch (_) {}
            return orig.apply(this, arguments);
        };
        gt.__gtPatched = true;
        console.log('[GT] ✅ GameText.add перехвачен — логгер активен');
    }

    // ── Перехват openInterface: GameText пересоздаётся при каждом открытии ──
    const _gtOrigOpen = window.openInterface;
    window.openInterface = function (name, data, ...rest) {
        if (name === 'GameText') {
            console.log(`[GT] openInterface('GameText') data: ${data}`);
            setTimeout(() => { try { patchInstance(window.interface('GameText')); } catch (_) {} }, 30);
            setTimeout(() => { try { patchInstance(window.interface('GameText')); } catch (_) {} }, 150);
        }
        return _gtOrigOpen && _gtOrigOpen.call(this, name, data, ...rest);
    };

    // ── Страховка: компонент ленивый, ловим экземпляр поллингом ──
    setInterval(() => {
        try {
            const gt = window.interface && window.interface('GameText');
            if (gt) patchInstance(gt);
        } catch (_) {}
    }, 250);

    console.log('[GT] 📋 Логгер GameText загружен (полный формат в консоли)');
})();
// ================================================================
// [FKONST DIALOG-LOG BLOCK] — вставить в самый низ файла
// Логирует каждое открытие диалога (Window) в консоль в ПОЛНОМ формате:
//   RAW dialogData + расшифровка всех полей openParams (id/type/title/
//   subtitle/buttons/paginate/prefill) + тело по строкам <n> и колонкам
//   <t> с цветами строк {RRGGBB}/{RRGGBBAA} (учитывает перенос цвета,
//   как setRowsColors в Window.js: carry для text/input, без carry для list)
// Последний диалог всегда доступен в window._dlgLogLast
// ================================================================
(function () {
    if (window.__dlgLogLoaded) return;
    window.__dlgLogLoaded = true;

    const TYPE_NAMES = ['TEXT', 'INPUT', 'LIST (normal)', 'INPUT PRIVATE', 'LIST (title)', 'LIST (title)', 'IMAGE'];
    const COLOR_RE = /{([a-zA-Z0-9]{6}|[a-zA-Z0-9]{8})}/g;

    const stripColors = s => String(s).replace(COLOR_RE, '');
    const extractColors = s => {
        const out = [];
        String(s).replace(COLOR_RE, (m, c) => { if (!out.includes(c)) out.push(c); return m; });
        return out;
    };

    // Декодер тела: carry=true → цвет тянется через строки/колонки (text/input/image),
    // carry=false → цвет только от кода, стоящего перед текстом (list)
    function decodeBody(body, carry) {
        const rows = String(body).split('<n>');
        let cur = '';
        return rows.map((raw, ri) => {
            const cols = raw.split('<t>').map(colRaw => {
                if (!carry) cur = '';
                const segs = [];
                let last = 0, prev = null, m;
                const re = new RegExp(COLOR_RE.source, 'g');
                while ((m = re.exec(colRaw))) {
                    const text = colRaw.slice(last, m.index);
                    if (text.length) segs.push({ color: carry ? cur : (prev || ''), text });
                    prev = m[1]; cur = m[1];
                    last = m.index + m[0].length;
                }
                const tail = colRaw.slice(last);
                if (tail.length) segs.push({ color: carry ? cur : (prev || ''), text: tail });
                return segs;
            });
            return { index: ri, raw, cols };
        });
    }

    const fmtSegs = segs => segs.length
        ? segs.map(s => s.color ? `[#${s.color}]${JSON.stringify(s.text)}` : `[без цвета]${JSON.stringify(s.text)}`).join(' + ')
        : '(пусто)';

    function logDialog(dialogData, body, priority) {
        let params = null;
        try { params = dialogData ? JSON.parse(dialogData) : null; } catch (_) {}
        const id       = params ? params[0] : '?';
        const typeIdx  = params ? params[1] : -1;
        const title    = params ? String(params[2] ?? '') : '';
        const subtitle = params ? String(params[3] ?? '') : '';
        const btn1     = params ? String(params[4] ?? '') : '';
        const btn2     = params ? String(params[5] ?? '') : '';
        const pagPrev  = params ? !!params[6] : false;
        const pagNext  = params ? !!params[7] : false;
        const prefill  = params ? String(params[8] ?? '') : '';
        const typeName = TYPE_NAMES[typeIdx] || `UNKNOWN(${typeIdx})`;
        const isList   = typeIdx === 2 || typeIdx === 4 || typeIdx === 5;
        const carry    = !isList;

        console.groupCollapsed(`[DLG] #${id} ${typeName} — ${stripColors(title) || '(без заголовка)'}`);
        console.log(`[DLG] RAW dialogData: ${dialogData}`);
        console.log(`[DLG] id=${id} | type=${typeIdx} (${typeName}) | priority=${priority === undefined ? 0 : priority}`);
        console.log(`[DLG] title:    raw=${JSON.stringify(title)} | цвета=${JSON.stringify(extractColors(title))}`);
        console.log(`[DLG] subtitle: raw=${JSON.stringify(subtitle)} | цвета=${JSON.stringify(extractColors(subtitle))}`);
        console.log(`[DLG] buttons:  [${JSON.stringify(btn1)}, ${JSON.stringify(btn2)}] | paginate: [${pagPrev}, ${pagNext}] | prefill: ${JSON.stringify(prefill)}`);
        console.log(`[DLG] RAW body: ${JSON.stringify(body)}`);
        decodeBody(body ?? '', carry).forEach(r => {
            const rowColors = [];
            r.cols.forEach(segs => segs.forEach(s => { if (s.color && !rowColors.includes(s.color)) rowColors.push(s.color); }));
            console.log(`[DLG] строка ${r.index}: цвет строки=${rowColors[0] ? '#' + rowColors[0] : 'нет'} | все цвета=${JSON.stringify(rowColors)}`);
            console.log(`[DLG]   raw: ${JSON.stringify(r.raw)}`);
            if (isList || r.cols.length > 1) {
                r.cols.forEach((segs, ci) => console.log(`[DLG]   колонка ${ci}: ${fmtSegs(segs)}`));
            } else {
                console.log(`[DLG]   сегменты: ${fmtSegs(r.cols[0] || [])}`);
            }
        });
        console.groupEnd();
        window._dlgLogLast = { dialogData, body, priority, params };
    }

    // Патчим ЕДИНУЮ точку входа всех диалогов — App.addDialogInQueue
    function install() {
        if (!window.App || typeof window.App.addDialogInQueue !== 'function') return false;
        if (window.App.__dlgLogPatched) return true;
        const orig = window.App.addDialogInQueue;
        window.App.addDialogInQueue = function (dialogData, body, priority) {
            try { logDialog(dialogData, body, priority); } catch (e) { console.warn('[DLG] ошибка лога:', e); }
            return orig.apply(this, arguments);
        };
        window.App.__dlgLogPatched = true;
        console.log('[DLG] ✅ перехват App.addDialogInQueue установлен — диалоги логируются');
        return true;
    }
    if (!install()) {
        const p = setInterval(() => { if (install()) clearInterval(p); }, 200);
        setTimeout(() => clearInterval(p), 60000);
    }
    console.log('[DLG] 📋 Логгер диалогов загружен (полный формат + цвета строк)');
})();
// ================================================================
// [FKONST TS BLOCK] — единый блок синхронизации времени
// Активация: открой /c 60, затем зажми заголовок "Точное время" на 5 сек
//            → напишет сообщение в чат, включится режим редактирования
//            → после закрытия диалога режим сбрасывается; для новой правки — снова 5 сек
// В диалоге (когда редактирование активно):
//   клик по "Текущее время:"      → ЧЧ → Enter → ММ → Enter = сохранить
//   клик по "Время в игре ..."    → инлайн-правка цифры → Enter = сохранить
//   клик по "Сегодняшняя дата:"  → ввод даты (ДД.ММ.ГГГГ / "11 сентября 2026")
//   клик по "День недели:"        → +1 день за клик
//   клик по заголовку диалога     → ПОЛНЫЙ СБРОС
// GameText и диалог /c 60 тоже сдвигаются по _tsOffset.
// ================================================================
(function () {
    if (window.__tsMergedLoaded) return;
    window.__tsMergedLoaded = true;

    // ── Константы ──────────────────────────────────────────────────
    const MONTHS   = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
    const MONTHS_RE = MONTHS.join('|');
    const WEEKDAYS  = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];
    const p2 = n => String(n).padStart(2, '0');
    const NB = '\u00A0';
    const LIMITS = { h: 23, m: 59 };

    // ── Состояние ───────────────────────────────────────────────────
    if (window._tsOffset         === undefined) window._tsOffset         = 0;
    if (window._tsPendingTarget  === undefined) window._tsPendingTarget  = null;
    if (!window._tsPlaytime)    window._tsPlaytime    = { hour: null, today: { h: null, m: null }, yesterday: { h: null, m: null } };
    if (!window._tsPtServerOrig) window._tsPtServerOrig = null;

    let stage = null, buf = '', committedH = 0, origH = 0, origM = 0;
    let ptEd = null;
    let pendingSwallow = null;
    let _tsDialogViaTs    = false; // редактирование активировано долгим нажатием
    let _tsLongPressTimer = null;  // таймер долгого нажатия на заголовок
    let _tsLongPressFired = false; // долгое нажатие только что сработало — блокируем click

    // ── CSS ─────────────────────────────────────────────────────────
    (function () {
        if (document.getElementById('fk-ts4-css')) return;
        const st = document.createElement('style');
        st.id = 'fk-ts4-css';
        st.textContent = '.fk-ts-ed,[data-tse],[data-dse]{cursor:pointer;}';
        document.head.appendChild(st);
    })();

    // ── Хелперы диалога ─────────────────────────────────────────────
    function getTimeDialog() {
        try {
            const dlg = window.currentDialog && window.currentDialog();
            if (dlg && typeof dlg.stringParam === 'string' && dlg.stringParam.includes('Текущее время:')) return dlg;
        } catch (_) {}
        return null;
    }
    function findRow(dlg, label) {
        if (!dlg || !dlg.$el) return null;
        for (const row of dlg.$el.querySelectorAll('.window-text__item')) {
            const cols = row.querySelectorAll('.window-text__item-col');
            if (cols.length >= 2 && (cols[0].textContent || '').trim().indexOf(label) === 0) return row;
        }
        return null;
    }
    function valCol(row) { const c = row.querySelectorAll('.window-text__item-col'); return c.length ? c[c.length - 1] : null; }
    function setRowHtml(dlg, label, html) { const r = findRow(dlg, label); if (r) { const v = valCol(r); if (v) v.innerHTML = html; } }
    function fakeNow() { return new Date(Date.now() + (window._tsOffset || 0)); }
    function digitOf(e) {
        if (/^\d$/.test(e.key || '')) return e.key;
        const c = e.keyCode;
        if (c >= 48 && c <= 57) return String(c - 48);
        if (c >= 96 && c <= 105) return String(c - 96);
        return null;
    }
    function spanText(sp, num) { return (sp.dataset.nb ? NB : '') + num + sp.dataset.u; }

    // ── Применение оффсета к чату ────────────────────────────────────
    function reapplyChat(old, newOff) {
        try {
            const hud = window.interface && window.interface('Hud');
            const chat = hud && hud.$refs && hud.$refs.chat;
            if (!chat || !Array.isArray(chat.messages)) return;
            for (const m of chat.messages) {
                if (m && typeof m.time === 'number') {
                    if (m._tsOrig === undefined) m._tsOrig = m.time - old;
                    m.time = m._tsOrig + newOff;
                }
            }
        } catch (_) {}
    }

    // ── Обёртка span-ов "Текущее время:" ────────────────────────────
    function wrapTimeRow(dlg) {
        const row = findRow(dlg, 'Текущее время:');
        if (!row) return;
        const val = valCol(row);
        if (!val || val.querySelector('[data-tse]')) return;
        const m = val.textContent.match(/(\d{1,2}):(\d{2})/);
        if (!m) return;
        const color = (val.innerHTML.match(/#([0-9A-Fa-f]{6,8})/) || [])[1] || '3399FF';
        val.innerHTML = `<p style="color: #${color}"><span data-tse="h">${p2(+m[1])}:</span><span data-tse="m">${p2(+m[2])}</span></p>`;
    }

    // ── Обёртка span-ов "Сегодняшняя дата:" (день / месяц / год) ────
    function wrapDateRow(dlg) {
        const row = findRow(dlg, 'Сегодняшняя дата:');
        if (!row) return;
        const val = valCol(row);
        if (!val || val.querySelector('[data-dse]')) return;
        // \s* вместо \s+ — на случай если рендерер уже схлопнул пробелы
        const m = val.textContent.match(/(\d{1,2})\s*([а-яё]+)\s*(\d{4})/);
        if (!m) return;
        const color = (val.innerHTML.match(/#([0-9A-Fa-f]{6,8})/) || [])[1] || '66CC00';
        // NB внутри span-а — рендерер игры не схлопывает содержимое тега
        val.innerHTML = `<p style="color: #${color}"><span data-dse="d">${m[1]}${NB}</span><span data-dse="mo">${m[2]}${NB}</span><span data-dse="y">${m[3]}</span>${NB}г.</p>`;
    }

    // ── Перерисовка строк даты/времени/дня в открытом диалоге ───────
    function refreshTimeRows(dlg) {
        dlg = dlg || getTimeDialog();
        if (!dlg || !dlg.$el) return;
        const f = fakeNow();
        setRowHtml(dlg, 'Сегодняшняя дата:', `<p style="color: #66CC00">${f.getDate()} ${MONTHS[f.getMonth()]} ${f.getFullYear()} г.</p>`);
        setRowHtml(dlg, 'День недели:',       `<p style="color: #66CC00">${WEEKDAYS[f.getDay()]}</p>`);
        const row = findRow(dlg, 'Текущее время:');
        if (row) { const v = valCol(row); if (v) v.innerHTML = `<p style="color: #3399FF">${p2(f.getHours())}:${p2(f.getMinutes())}</p>`; }
        wrapTimeRow(dlg);
        wrapDateRow(dlg);  // восстанавливаем кликабельные span-ы даты
    }

    // ── Применить новый оффсет (чат + диалог) ───────────────────────
    function applyOffset(newOff) {
        const old = window._tsOffset || 0;
        window._tsOffset = newOff;
        reapplyChat(old, newOff);
        refreshTimeRows();
        console.log(`[TS] оффсет ${newOff} мс → фейк-время ${fakeNow().toLocaleString('ru-RU')}`);
    }

    // ── "Время в игре": обёртка кликабельных токенов ────────────────
    function wrapPlaytimeRows(dlg) {
        const so = window._tsPtServerOrig;
        [['Время в игре за час:', 'hour'], ['Время в игре сегодня:', 'today'], ['Время в игре вчера:', 'yesterday']].forEach(([label, field]) => {
            const row = findRow(dlg, label);
            if (!row) return;
            const val = valCol(row);
            if (!val || val.querySelector('.fk-ts-ed')) return;
            const color = (val.innerHTML.match(/#([0-9A-Fa-f]{6,8})/) || [])[1] || 'FF7000';
            const txt = val.textContent;
            let html = '';
            if (field === 'hour') {
                const m = txt.match(/(\d+)\s*мин/);
                if (!m) return;
                const oh = (so && so.hour !== null && so.hour !== undefined) ? so.hour : m[1];
                html = `<span class="fk-ts-ed" data-f="hour" data-p="m" data-u=" мин" data-orig="${oh} мин">${m[1]} мин</span>`;
            } else {
                const m = txt.match(/(\d+)\s*ч\s*(\d+)\s*мин/);
                if (!m) return;
                const sv = (so && so[field]) ? so[field] : { h: m[1], m: m[2] };
                html =
                    `<span class="fk-ts-ed" data-f="${field}" data-p="h"  data-u=" ч"   data-orig="${sv.h} ч">${m[1]} ч</span>` +
                    `<span class="fk-ts-ed" data-f="${field}" data-p="m"  data-u=" мин" data-nb="1" data-orig="${NB}${sv.m} мин">${NB}${m[2]} мин</span>`;
            }
            val.innerHTML = `<p style="color: #${color}">${html}</p>`;
        });
    }

    // ── "Время в игре": подстановка сохранённых значений в тело диалога ──
    function applyPlaytimeToBody(body) {
        const pt = window._tsPlaytime;
        if (!pt || typeof body !== 'string') return body;
        const COL = '(?:<t>)*(?:\\{[0-9A-Fa-f]{6,8}\\})?';
        let out = body;
        if (pt.hour !== null && pt.hour !== undefined)
            out = out.replace(new RegExp('(Время в игре за час:' + COL + ')\\s*\\d+\\s*мин'),
                (m, p) => p + pt.hour + ' мин');
        [['сегодня', 'today'], ['вчера', 'yesterday']].forEach(([word, field]) => {
            const v = pt[field];
            if (!v) return;
            const hasH = v.h !== null && v.h !== undefined;
            const hasM = v.m !== null && v.m !== undefined;
            if (!hasH && !hasM) return;
            out = out.replace(new RegExp('(Время в игре ' + word + ':' + COL + ')\\s*(\\d+)\\s*ч\\s*(\\d+)\\s*мин'),
                (m, p, ch, cm) => p + (hasH ? v.h : +ch) + ' ч ' + (hasM ? v.m : +cm) + ' мин');
        });
        return out;
    }

    // ── Подмена времени/даты в теле диалога /c 60 ───────────────────
    function shiftTimeBody(body, off) {
        if (!off || typeof body !== 'string') return body;
        const now = new Date(Date.now() + off);
        const hh  = p2(now.getHours()), mm = p2(now.getMinutes());
        const dateStr = `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()} г.`;
        const weekday = WEEKDAYS[now.getDay()];
        let out = body;
        out = out.replace(/(Текущее время:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?)\s*\d{1,2}:\d{2}/,
            (m, p) => p + hh + ':' + mm);
        out = out.replace(/(Сегодняшняя дата:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?)\s*\d{1,2}\s+[а-яё]+\s+\d{4}\s+г\./,
            (m, p) => p + dateStr);
        out = out.replace(/(День недели:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?)\s*[А-Яа-яё]+/,
            (m, p) => p + weekday);
        return out;
    }

    // ── GameText: подмена времени/даты ──────────────────────────────
    function shiftGameTextPayload(raw) {
        const off = window._tsOffset || 0;
        if (!off || typeof raw !== 'string') return raw;
        let t;
        try { t = JSON.parse(raw); } catch (_) { return raw; }
        if (!Array.isArray(t) || typeof t[1] !== 'string') return raw;
        const realMs = Date.now(), real = new Date(realMs), fake = new Date(realMs + off);
        let text = t[1];
        // Время ЧЧ:ММ или ЧЧ:ММ:СС (±2 мин от реального "сейчас")
        text = text.replace(/(\d{1,2}):(\d{2})(?::(\d{2}))?/g, (m, h, mi, s) => {
            const H = +h, M = +mi, S = s ? +s : 0;
            if (H > 23 || M > 59 || S > 59) return m;
            const d = new Date(realMs); d.setHours(H, M, S, 0);
            if (Math.abs(d.getTime() - realMs) > 120000) return m;
            return s
                ? `${p2(fake.getHours())}:${p2(fake.getMinutes())}:${p2(fake.getSeconds())}`
                : `${p2(fake.getHours())}:${p2(fake.getMinutes())}`;
        });
        // Дата ДД.ММ.ГГГГ (только реальное сегодня)
        text = text.replace(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g, (m, d, mo, y) => {
            if (+d !== real.getDate() || +mo !== real.getMonth() + 1 || +y !== real.getFullYear()) return m;
            return `${p2(fake.getDate())}.${p2(fake.getMonth() + 1)}.${fake.getFullYear()}`;
        });
        // Дата "Д месяц ГГГГ" (только реальное сегодня)
        text = text.replace(new RegExp(`(\\d{1,2})\\s+(${MONTHS_RE})\\s+(\\d{4})`, 'g'), (m, d, mo, y) => {
            const idx = MONTHS.indexOf(mo);
            if (idx < 0 || +d !== real.getDate() || idx !== real.getMonth() || +y !== real.getFullYear()) return m;
            return `${fake.getDate()} ${MONTHS[fake.getMonth()]} ${fake.getFullYear()}`;
        });
        if (text === t[1]) return raw;
        t[1] = text;
        console.log(`[TS] время в gametext сдвинуто → ${text}`);
        return JSON.stringify(t);
    }
    function patchGT(gt) {
        if (!gt || gt.__tsMergedGtPatched) return;
        const orig = gt.add;
        if (typeof orig !== 'function') return;
        gt.add = function (e) {
            try { e = shiftGameTextPayload(e); } catch (_) {}
            return orig.call(this, e);
        };
        gt.__tsMergedGtPatched = true;
        console.log('[TS] GameText.add перехвачен для подмены времени');
    }
    setInterval(() => {
        try { const gt = window.interface && window.interface('GameText'); if (gt) patchGT(gt); } catch (_) {}
    }, 250);

    // ── Единый патч App.addDialogInQueue ────────────────────────────
    // Делает за раз:
    //   1. Сохраняет оригинальные значения "Время в игре" (для инлайн-правки)
    //   2. Подставляет сохранённые пользовательские значения "Время в игре"
    //   3. Сдвигает время/дату/день недели по _tsOffset
    function installAppPatch() {
        if (!window.App || typeof window.App.addDialogInQueue !== 'function') return false;
        if (window.App.__tsMergedPatched) return true;
        const orig = window.App.addDialogInQueue;
        window.App.addDialogInQueue = function (dialogData, body, priority) {
            try {
                if (typeof body === 'string' && body.includes('Текущее время:')) {
                    // 1. Сохранить оригиналы с сервера
                    const oh = body.match(/Время в игре за час:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?\s*(\d+)\s*мин/);
                    const ot = body.match(/Время в игре сегодня:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?\s*(\d+)\s*ч\s*(\d+)\s*мин/);
                    const oy = body.match(/Время в игре вчера:(?:<t>)*(?:\{[0-9A-Fa-f]{6,8}\})?\s*(\d+)\s*ч\s*(\d+)\s*мин/);
                    window._tsPtServerOrig = {
                        hour:      oh ? +oh[1] : null,
                        today:     ot ? { h: +ot[1], m: +ot[2] } : null,
                        yesterday: oy ? { h: +oy[1], m: +oy[2] } : null
                    };
                    // 2. Подставить сохранённые пользовательские значения
                    body = applyPlaytimeToBody(body);
                    // 3. Сдвинуть время/дату по оффсету
                    const off = window._tsOffset || 0;
                    if (off) {
                        const shifted = shiftTimeBody(body, off);
                        if (shifted !== body) console.log('[TS] время в диалоге /c 60 сдвинуто по /ts');
                        body = shifted;
                    }
                    window._tsTimeDialogRaw = { dialogData, body, priority };
                    // Каждый раз сбрасываем — активация только долгим нажатием на заголовок
                    _tsDialogViaTs = false;
                }
            } catch (_) {}
            return orig.call(this, dialogData, body, priority);
        };
        window.App.__tsMergedPatched = true;
        console.log('[TS] перехват App.addDialogInQueue установлен');
        return true;
    }
    if (!installAppPatch()) {
        const p = setInterval(() => { if (installAppPatch()) clearInterval(p); }, 200);
        setTimeout(() => clearInterval(p), 60000);
    }

    // ── Двухэтапная правка "Текущее время:" (клик → ЧЧ → Enter → ММ → Enter) ──
    function timeSpans(dlg) {
        const row = findRow(dlg, 'Текущее время:');
        if (!row) return null;
        const val = valCol(row);
        if (!val) return null;
        return { h: val.querySelector('[data-tse="h"]'), m: val.querySelector('[data-tse="m"]') };
    }
    function startH(dlg) {
        const s = timeSpans(dlg); if (!s || !s.h || !s.m) return;
        origH = parseInt(s.h.textContent, 10) || 0;
        origM = parseInt(s.m.textContent, 10) || 0;
        stage = 'h'; buf = '';
        s.h.textContent = ':'; s.h.style.textDecoration = 'underline';
        s.m.style.textDecoration = '';
    }
    function commitH() { const v = parseInt(buf, 10); committedH = (buf.length && !isNaN(v) && v <= 23) ? v : origH; }
    function startM(dlg) {
        const s = timeSpans(dlg); if (!s || !s.h || !s.m) return;
        stage = 'm'; buf = '';
        s.h.textContent = p2(committedH) + ':'; s.h.style.textDecoration = '';
        s.m.textContent = ''; s.m.style.textDecoration = 'underline';
    }
    function renderStage() {
        const s = timeSpans(getTimeDialog()); if (!s) return;
        if (stage === 'h') s.h.textContent = buf + ':';
        else if (stage === 'm') s.m.textContent = buf;
    }
    function cancelStage() {
        const s = timeSpans(getTimeDialog());
        if (s && s.h && s.m) {
            s.h.textContent = p2(origH) + ':'; s.m.textContent = p2(origM);
            s.h.style.textDecoration = ''; s.m.style.textDecoration = '';
        }
        stage = null; buf = '';
    }
    function saveM() {
        const v = parseInt(buf, 10);
        const M = (buf.length && !isNaN(v) && v <= 59) ? v : origM;
        const f = fakeNow(); f.setHours(committedH, M, f.getSeconds(), 0);
        stage = null;
        applyOffset(f.getTime() - Date.now());
    }

    // ── Инлайн-правка токенов "Время в игре" ────────────────────────
    function startPt(span) {
        if (ptEd) cancelPt();
        ptEd = { span, field: span.dataset.f, part: span.dataset.p, buffer: '', orig: span.textContent };
        span.textContent = spanText(span, '');
        span.style.textDecoration = 'underline';
    }
    function renderPt() { if (ptEd) ptEd.span.textContent = spanText(ptEd.span, ptEd.buffer); }
    function cancelPt() {
        if (!ptEd) return;
        ptEd.span.textContent = ptEd.orig;
        ptEd.span.style.textDecoration = '';
        ptEd = null;
    }
    function commitPt() {
        if (!ptEd) return;
        const span = ptEd.span;
        span.style.textDecoration = '';
        const v = parseInt(ptEd.buffer, 10);
        if (!ptEd.buffer.length || isNaN(v)) { span.textContent = ptEd.orig; ptEd = null; return; }
        const max = LIMITS[ptEd.part];
        if (v < 0 || v > max) {
            console.log(`[TS] ⚠️ недопустимо: ${ptEd.part === 'h' ? 'часы 0–23' : 'минуты 0–59'} (введено ${v}) — значение НЕ изменено`);
            span.textContent = ptEd.orig; ptEd = null; return;
        }
        span.textContent = spanText(span, v);
        const pt = window._tsPlaytime;
        if (ptEd.field === 'hour') pt.hour = v;
        else { pt[ptEd.field] = pt[ptEd.field] || { h: null, m: null }; pt[ptEd.field][ptEd.part] = v; }
        console.log(`[TS] Время в игре: ${ptEd.field}/${ptEd.part} = ${v}`);
        ptEd = null;
    }

    // ── Полный сброс ─────────────────────────────────────────────────
    function resetAll() {
        const old = window._tsOffset || 0;
        window._tsOffset = 0;
        reapplyChat(old, 0);
        window._tsPlaytime = { hour: null, today: { h: null, m: null }, yesterday: { h: null, m: null } };
        if (stage) cancelStage();
        if (ptEd) cancelPt();
        const dlg = getTimeDialog();
        if (dlg && dlg.$el) {
            dlg.$el.querySelectorAll('.fk-ts-ed').forEach(sp => { sp.textContent = sp.dataset.orig; sp.style.textDecoration = ''; });
            const f = new Date();
            setRowHtml(dlg, 'Сегодняшняя дата:', `<p style="color: #66CC00">${f.getDate()} ${MONTHS[f.getMonth()]} ${f.getFullYear()} г.</p>`);
            setRowHtml(dlg, 'День недели:',       `<p style="color: #66CC00">${WEEKDAYS[f.getDay()]}</p>`);
            const row = findRow(dlg, 'Текущее время:');
            if (row) { const v = valCol(row); if (v) v.innerHTML = `<p style="color: #3399FF">${p2(f.getHours())}:${p2(f.getMinutes())}</p>`; }
            wrapTimeRow(dlg);
        }
        console.log('[TS] ♻️ ПОЛНЫЙ СБРОС: оффсет=0, время серверное');
    }

    // ── Клики ────────────────────────────────────────────────────────
    document.addEventListener('click', (e) => {
        const tgt = e.target;
        const closest = sel => (tgt && tgt.closest) ? tgt.closest(sel) : null;
        const dlg = getTimeDialog();

        // Заголовок "Точное время":
        //   — только что отпустили долгое нажатие → блокируем click, сбрасываем флаг
        //   — если редактирование активно → полный сброс
        const title = closest('.modal__title');
        if (title && dlg && /Точное время/.test(title.textContent || '')) {
            e.preventDefault(); e.stopPropagation();
            if (_tsLongPressFired) { _tsLongPressFired = false; return; }
            if (_tsDialogViaTs)   { resetAll(); return; }
            return;
        }
        if (!dlg) return;
        // Всё редактирование — только когда активировано долгим нажатием
        if (!_tsDialogViaTs) return;

        // Клик по часам/минутам "Текущее время:"
        const tspan = closest('[data-tse]');
        if (tspan) {
            e.preventDefault(); e.stopPropagation();
            if (ptEd) cancelPt();
            if (!stage) startH(dlg);
            else if (stage === 'h') { commitH(); startM(dlg); }
            return;
        }

        // Клик по токену "Время в игре"
        const pspan = closest('.fk-ts-ed');
        if (pspan) {
            e.preventDefault(); e.stopPropagation();
            if (stage) cancelStage();
            startPt(pspan); return;
        }

        // Клик по спану дня / месяца / года → +1 к соответствующей части
        const dspan = closest('[data-dse]');
        if (dspan) {
            e.preventDefault(); e.stopPropagation();
            if (stage) cancelStage();
            if (ptEd) cancelPt();
            const f = fakeNow();
            const part = dspan.dataset.dse;
            if      (part === 'd')  { f.setDate(f.getDate() + 1); }
            else if (part === 'mo') { f.setMonth(f.getMonth() + 1); }
            else if (part === 'y')  { f.setFullYear(f.getFullYear() + 1); }
            applyOffset(f.getTime() - Date.now());
            return;
        }

        // Клик по строке "День недели:" → +1 день
        const row = closest('.window-text__item');
        if (row) {
            const cols = row.querySelectorAll('.window-text__item-col');
            if (cols.length >= 2) {
                const label = (cols[0].textContent || '').trim();
                if (label.indexOf('День недели:') === 0) {
                    e.preventDefault(); e.stopPropagation();
                    const f = fakeNow(); f.setDate(f.getDate() + 1);
                    applyOffset(f.getTime() - Date.now()); return;
                }
            }
        }

        if (stage) cancelStage();
        if (ptEd) cancelPt();
    }, true);

    // ── Долгое нажатие (5 сек) на заголовок "Точное время" → активация редактирования ──
    document.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const tgt = e.target;
        const title = (tgt && tgt.closest) ? tgt.closest('.modal__title') : null;
        if (!title || !/Точное время/.test(title.textContent || '')) return;
        const dlg = getTimeDialog();
        if (!dlg) return;
        if (_tsLongPressTimer) { clearTimeout(_tsLongPressTimer); _tsLongPressTimer = null; }
        _tsLongPressFired = false;
        _tsLongPressTimer = setTimeout(() => {
            _tsLongPressTimer = null;
            _tsLongPressFired = true;
            _tsDialogViaTs = true;
            const d = getTimeDialog();
            if (d) { wrapTimeRow(d); wrapDateRow(d); wrapPlaytimeRows(d); }
            if (typeof window.onChatMessage === 'function') {
                window.onChatMessage('{999999}Редактирование времени — {33DD77}Включено', '999999FF');
                setTimeout(() => {
                    try {
                        const hud = window.interface('Hud');
                        if (!hud || !hud.$refs || !hud.$refs.chat) return;
                        const chat = hud.$refs.chat;
                        if (!Array.isArray(chat.messages)) return;
                        chat.messages = chat.messages.filter(m => {
                            if (!m.content) return true;
                            return !m.content.some(c => c.text && c.text.includes('Редактирование времени'));
                        });
                    } catch (_) {}
                }, 2500);
            }
            console.log('[TS] редактирование активировано долгим нажатием');
        }, 5000);
    }, true);
    // Отпустили кнопку раньше 5 сек — отменяем таймер
    document.addEventListener('mouseup', () => {
        if (_tsLongPressTimer) { clearTimeout(_tsLongPressTimer); _tsLongPressTimer = null; }
    }, true);

    // ── Правая кнопка мыши: везде делает -1 ─────────────────────────
    // Используем mousedown (button=2) — игра может перехватить contextmenu раньше нас,
    // mousedown срабатывает до любой обработки на стороне движка.
    function handleRMB(e) {
        const tgt = e.target;
        const closest = sel => (tgt && tgt.closest) ? tgt.closest(sel) : null;
        const dlg = getTimeDialog();
        if (!dlg || !_tsDialogViaTs) return;

        // ПКМ по числу / месяцу / году → -1
        const dspan = closest('[data-dse]');
        if (dspan) {
            e.preventDefault(); e.stopPropagation();
            if (stage) cancelStage(); if (ptEd) cancelPt();
            const f = fakeNow(); const part = dspan.dataset.dse;
            if      (part === 'd')  { f.setDate(f.getDate() - 1); }
            else if (part === 'mo') { f.setMonth(f.getMonth() - 1); }
            else if (part === 'y')  { f.setFullYear(f.getFullYear() - 1); }
            applyOffset(f.getTime() - Date.now()); return;
        }

        // ПКМ по часам / минутам → -1 ч или -1 мин
        const tspan = closest('[data-tse]');
        if (tspan) {
            e.preventDefault(); e.stopPropagation();
            if (stage) cancelStage(); if (ptEd) cancelPt();
            const f = fakeNow();
            if (tspan.dataset.tse === 'h') { f.setHours(f.getHours() - 1); }
            else                           { f.setMinutes(f.getMinutes() - 1); }
            applyOffset(f.getTime() - Date.now()); return;
        }

        // ПКМ по токену "Время в игре" → -1 к значению
        const pspan = closest('.fk-ts-ed');
        if (pspan) {
            e.preventDefault(); e.stopPropagation();
            if (stage) cancelStage();
            const cur = parseInt((pspan.textContent.match(/\d+/) || ['0'])[0], 10) || 0;
            const newVal = Math.max(0, cur - 1);
            pspan.textContent = spanText(pspan, newVal);
            const pt = window._tsPlaytime;
            if (pspan.dataset.f === 'hour') pt.hour = newVal;
            else { pt[pspan.dataset.f] = pt[pspan.dataset.f] || { h: null, m: null }; pt[pspan.dataset.f][pspan.dataset.p] = newVal; }
            console.log(`[TS] Время в игре (ПКМ): ${pspan.dataset.f}/${pspan.dataset.p} = ${newVal}`);
            return;
        }

        // ПКМ по строке "День недели:" → -1 день
        const row = closest('.window-text__item');
        if (row) {
            const cols = row.querySelectorAll('.window-text__item-col');
            if (cols.length >= 2 && (cols[0].textContent || '').trim().indexOf('День недели:') === 0) {
                e.preventDefault(); e.stopPropagation();
                const f = fakeNow(); f.setDate(f.getDate() - 1);
                applyOffset(f.getTime() - Date.now()); return;
            }
        }
    }
    document.addEventListener('mousedown',   (e) => { if (e.button === 2) handleRMB(e); }, true);
    // Блокируем всплытие контекстного меню браузера пока редактирование активно
    document.addEventListener('contextmenu', (e) => {
        if (getTimeDialog() && _tsDialogViaTs) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    // ── Клавиатура ───────────────────────────────────────────────────
    document.addEventListener('keydown', (e) => {
        if (!stage && !ptEd) return;
        let handled = true;
        const d = digitOf(e);
        if (stage) {
            if (d !== null) { if (buf.length < 2) { buf += d; renderStage(); } }
            else if (e.key === 'Backspace' || e.keyCode === 8)  { buf = buf.slice(0, -1); renderStage(); }
            else if (e.key === 'Enter'     || e.keyCode === 13) { pendingSwallow = 'Enter';  if (stage === 'h') { commitH(); startM(getTimeDialog()); } else saveM(); }
            else if (e.key === 'Escape'    || e.keyCode === 27) { pendingSwallow = 'Escape'; cancelStage(); }
            else handled = false;
        } else {
            if (d !== null) { if (ptEd.buffer.length < 3) { ptEd.buffer += d; renderPt(); } }
            else if (e.key === 'Backspace' || e.keyCode === 8)  { ptEd.buffer = ptEd.buffer.slice(0, -1); renderPt(); }
            else if (e.key === 'Enter'     || e.keyCode === 13) { pendingSwallow = 'Enter';  commitPt(); }
            else if (e.key === 'Escape'    || e.keyCode === 27) { pendingSwallow = 'Escape'; cancelPt(); }
            else handled = false;
        }
        if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('keyup', (e) => {
        const active = stage !== null || ptEd !== null;
        const sw = pendingSwallow !== null && (pendingSwallow === e.key ||
            (pendingSwallow === 'Enter' && e.keyCode === 13) || (pendingSwallow === 'Escape' && e.keyCode === 27));
        if (sw) pendingSwallow = null;
        if (!active && !sw) return;
        e.preventDefault(); e.stopImmediatePropagation();
    }, true);

    // ── Поллинг: держим span-ы готовыми ─────────────────────────────
    setInterval(() => {
        const dlg = getTimeDialog();
        if (!dlg) { stage = null; ptEd = null; _tsDialogViaTs = false; return; }
        // span-ы для инлайн-правки добавляем ТОЛЬКО когда редактирование активировано
        if (!stage && !ptEd && _tsDialogViaTs) { wrapTimeRow(dlg); wrapDateRow(dlg); wrapPlaytimeRows(dlg); }
    }, 300);

    console.log('════════════════════════════════════════════════');
    console.log('[TS] /c 60                      — открыть диалог "Точное время"');
    console.log('[TS] зажать заголовок 5 сек     — активировать редактирование + сообщение в чат');
    console.log('[TS] клик по времени            — ЧЧ → Enter → ММ → Enter = сохранить');
    console.log('[TS] клик по заголовку (активно) — полный сброс оффсета');
    console.log('════════════════════════════════════════════════');
})();
// ================================================================
// [FKONST BJ-AUTOPLAY BLOCK] — полный авто-плеер блэкджека
// Базовая стратегия: учитывает руку игрока + видимую карту дилера
//
//   Alt+6  — включить/выключить авто-игру
//   /bja   — ручной вкл/выкл
// ================================================================
(function () {
    if (window.__bjAutoPlayLoaded) return;
    window.__bjAutoPlayLoaded = true;

    let enabled = false;
    let watcher = null;
    let lastAction = 0;       // таймштамп последнего действия
    let lastStateHash = '';   // хеш состояния, чтобы не жать повторно
    const ACTION_COOLDOWN = 1200; // мс между действиями

    // ── Настройки стратегии ──────────────────────────────────
    const CFG = {
        autoConfirmBet:    true,   // авто-подтверждение ставки
        confirmTimeLeft:   3,      // подтверждать если осталось <= сек
        autoPlay:          true,   // авто-игра (брать/стоп/удвоить/сплит)
        autoDouble:        true,   // разрешить удвоение
        autoSplit:         true,   // разрешить сплит
        autoClose:         true,   // авто-закрытие после конца
        closeDelay:        3000,   // мс до закрытия
        autoBet:           false,  // авто-ставка если 0
        autoBetAmount:     100,    // сумма авто-ставки
    };

    // ── Утилиты ──────────────────────────────────────────────
    function bj() {
        try { return window.interface('CasinoBlackjack'); } catch (_) { return null; }
    }

    function log(...a) { console.log('[BJ-AUTO]', ...a); }

    function chat(text, color) {
        try {
            if (typeof window.onChatMessage === 'function')
                window.onChatMessage(text, color || '999999FF');
        } catch (_) {}
    }

    function notify(text) {
        chat('{999999}[BJ-AUTO] ' + text);
    }

    // ── Значение карты ───────────────────────────────────────
    function cardValue(name) {
        if (name === 'ace') return 11;
        if (name === 'jack' || name === 'queen' || name === 'king') return 10;
        const n = parseInt(name);
        return isNaN(n) ? 0 : n;
    }

    // ── Карты конкретной руки ────────────────────────────────
    function handCards(b, handIndex) {
        return (b.player.cards || []).filter(c => c.index === handIndex);
    }

    // ── Мягкая ли рука (туз считается как 11) ────────────────
    function isSoft(score, cards) {
        const hasAce = cards.some(c => c.name === 'ace');
        return hasAce && score <= 21 && (score - 10) >= 2;
    }

    // ── Видимая карта дилера ─────────────────────────────────
    // В коде: если opponent.cards не пуст, последняя = открытая
    function dealerUpCard(b) {
        const cards = b.opponent && b.opponent.cards;
        if (!cards || !cards.length) return null;
        return cards[cards.length - 1];
    }

    function dealerUpValue(b) {
        const c = dealerUpCard(b);
        return c ? cardValue(c.name) : 0;
    }

    // ── Пара ли первые две карты (для сплита) ────────────────
    function isPair(cards) {
        if (cards.length !== 2) return false;
        return cardValue(cards[0].name) === cardValue(cards[1].name);
    }

    // ── Хеш состояния для предотвращения повторных нажатий ───
    function stateHash(b) {
        const s = b.player.scores || [];
        const c = (b.player.cards || []).length;
        return `${b.isGameStarted}|${b.selectedHand}|${s.join(',')}|${c}|${b.isDoubled}|${b.enoughStatus}`;
    }

    // ── Базовая стратегия: жёсткие руки ──────────────────────
    function hardDecision(score, dv) {
        // dv = значение видимой карты дилера (2-11, где 11=туз)
        if (score >= 17) return 'stand';
        if (score >= 13 && score <= 16) {
            return (dv >= 2 && dv <= 6) ? 'stand' : 'hit';
        }
        if (score === 12) {
            return (dv >= 4 && dv <= 6) ? 'stand' : 'hit';
        }
        if (score === 11) {
            return (dv >= 2 && dv <= 10) ? 'double' : 'hit';
        }
        if (score === 10) {
            return (dv >= 2 && dv <= 9) ? 'double' : 'hit';
        }
        if (score === 9) {
            return (dv >= 3 && dv <= 6) ? 'double' : 'hit';
        }
        return 'hit'; // <= 8
    }

    // ── Базовая стратегия: мягкие руки ───────────────────────
    function softDecision(score, dv) {
        // score = общее значение руки с тузом=11
        if (score >= 19) return 'stand';
        if (score === 18) {
            if (dv >= 3 && dv <= 6) return 'double';
            if (dv === 2 || dv === 7 || dv === 8) return 'stand';
            return 'hit'; // против 9, 10, A
        }
        if (score === 17) {
            return (dv >= 3 && dv <= 6) ? 'double' : 'hit';
        }
        if (score >= 15 && score <= 16) {
            return (dv >= 4 && dv <= 6) ? 'double' : 'hit';
        }
        if (score >= 13 && score <= 14) {
            return (dv >= 5 && dv <= 6) ? 'double' : 'hit';
        }
        return 'hit';
    }

    // ── Решение по сплиту ────────────────────────────────────
    function shouldSplit(cardVal, dv) {
        // cardVal = значение одной карты пары
        if (cardVal === 11) return true;           // тузы: всегда
        if (cardVal === 8)  return true;           // восьмёрки: всегда
        if (cardVal === 9) {                       // девятки
            if (dv >= 2 && dv <= 6) return true;
            if (dv === 8 || dv === 9) return true;
            return false;                          // 7, 10, A
        }
        if (cardVal === 7)  return dv >= 2 && dv <= 7;
        if (cardVal === 6)  return dv >= 2 && dv <= 6;
        if (cardVal === 4)  return dv === 5 || dv === 6;
        if (cardVal === 2 || cardVal === 3) return dv >= 2 && dv <= 7;
        return false;                              // 10, 5 — никогда
    }

    // ── Главное решение для одной руки ───────────────────────
    function decide(b, handIndex) {
        const cards = handCards(b, handIndex);
        const score = (b.player.scores && b.player.scores[handIndex]) || 0;
        const dv = dealerUpValue(b);

        if (!cards.length || score <= 0) return null;
        if (score > 21) return 'stand'; // перебор — стоп

        // Сплит: только если 2 карты и не удвоены
        if (CFG.autoSplit && !b.isDoubled && cards.length === 2 && isPair(cards)) {
            const cv = cardValue(cards[0].name);
            if (shouldSplit(cv, dv)) {
                return 'split';
            }
        }

        // Мягкая или жёсткая рука
        const soft = isSoft(score, cards);
        let decision = soft ? softDecision(score, dv) : hardDecision(score, dv);

        // Удвоение: только на первых двух картах и если достаточно баланс
        if (decision === 'double') {
            if (!CFG.autoDouble || b.isDoubled || cards.length > 2) {
                decision = 'hit';
            }
            // Проверка: хватает ли баланса на удвоение
            if (b.player.myBet * 2 > b.player.balance) {
                decision = 'hit';
            }
        }

        return decision;
    }

    // ── Выполнение действия ──────────────────────────────────
    function execute(b, action) {
        const now = Date.now();
        if (now - lastAction < ACTION_COOLDOWN) return false;

        const h = stateHash(b);
        if (h === lastStateHash) return false; // не жать повторно в том же состоянии

        switch (action) {
            case 'hit':
                log(`Беру карту (рука ${b.selectedHand}, счёт ${b.player.scores[b.selectedHand]})`);
                b.plusCard();
                break;
            case 'stand':
                log(`Стоп (рука ${b.selectedHand}, счёт ${b.player.scores[b.selectedHand]})`);
                b.stop();
                break;
            case 'double':
                log(`Удвоение (рука ${b.selectedHand}, счёт ${b.player.scores[b.selectedHand]})`);
                b.double();
                break;
            case 'split':
                log(`Сплит (рука ${b.selectedHand})`);
                b.toggleSplice();
                break;
            default:
                return false;
        }

        lastAction = now;
        lastStateHash = h;
        return true;
    }

    // ── Основной тик ─────────────────────────────────────────
    function tick() {
        if (!enabled) return;
        const b = bj();
        if (!b) return;

        // ── Авто-подтверждение ставки ──
        if (CFG.autoConfirmBet && !b.isGameStarted && !b.gameOver) {
            const bet = b.player.myBet || 0;
            const timeLeft = b.betTime || 0;
            if (bet > 0 && timeLeft > 0 && timeLeft <= CFG.confirmTimeLeft) {
                log(`Авто-подтверждение ставки: ${bet}`);
                b.confirm();
                lastAction = Date.now();
                return;
            }
        }

        // ── Авто-ставка если 0 ──
        if (CFG.autoBet && !b.isGameStarted && !b.gameOver && b.player.myBet === 0) {
            const amount = Math.min(CFG.autoBetAmount, b.player.balance);
            if (amount > 0) {
                log(`Авто-ставка: ${amount}`);
                b.increase(amount);
                lastAction = Date.now();
                return;
            }
        }

        // ── Авто-игра ──
        if (CFG.autoPlay && b.isGameStarted && !b.gameOver) {
            const hands = (b.player.scores || []).length;

            // Перебираем все руки (при сплите > 1)
            for (let h = 0; h < hands; h++) {
                // Переключаемся на нужную руку если сплит
                if (hands > 1 && b.selectedHand !== h) {
                    b.selectHand(h);
                    lastAction = Date.now();
                    return; // ждём следующий тик после переключения
                }

                const action = decide(b, h);
                if (action) {
                    if (execute(b, action)) return;
                }
            }
        }

        // ── Авто-закрытие ──
        if (CFG.autoClose && b.gameOver && b.gameOver !== 0) {
            const now = Date.now();
            if (now - lastAction > CFG.closeDelay) {
                log('Конец игры, закрываю');
                b.close();
                lastAction = now;
                return;
            }
        }
    }

    // ── Запуск / остановка ───────────────────────────────────
    function start() {
        if (watcher) clearInterval(watcher);
        watcher = setInterval(tick, 500);
        log('Watcher запущен');
    }

    function stop() {
        if (watcher) { clearInterval(watcher); watcher = null; }
        log('Watcher остановлен');
    }

    function toggle() {
        enabled = !enabled;
        if (enabled) {
            notify('{33DD77}Включён');
            start();
        } else {
            notify('{EE4444}Выключен');
            stop();
        }
        log('enabled =', enabled);
    }

    // ── Переключатель: Alt+6 ─────────────────────────────────
    document.addEventListener('keydown', (e) => {
        if (e.altKey && (e.code === 'Digit6' || e.key === '6')) {
            toggle();
        }
    });

    // ── Команда /bja ─────────────────────────────────────────
    const _prevSend = window.sendChatInput;
    window.sendChatInput = function (text) {
        if (typeof text === 'string') {
            const a = text.split(' ');
            if (a[0] === '/bja') { toggle(); return; }
        }
        return _prevSend ? _prevSend.apply(this, arguments) : undefined;
    };

    // ── Перехват открытия блэкджека для автозапуска ──────────
    const _prevOpen = window.openInterface;
    window.openInterface = function (name, data, ...rest) {
        if (name === 'CasinoBlackjack') {
            setTimeout(() => {
                if (enabled) start();
            }, 500);
        }
        return _prevOpen && _prevOpen.call(this, name, data, ...rest);
    };

    // ── Перехват закрытия ────────────────────────────────────
    const _prevClose = window.closeInterface;
    window.closeInterface = function (name) {
        if (name === 'CasinoBlackjack') {
            stop();
            lastStateHash = '';
            lastAction = 0;
        }
        return _prevClose && _prevClose.call(this, name);
    };

    console.log('════════════════════════════════════════════════');
    console.log('[BJ-AUTO] Alt+6 или /bja — вкл/выкл авто-игру');
    console.log('[BJ-AUTO] Стратегия: базовая (учитывает карту дилера)');
    console.log('[BJ-AUTO] autoConfirmBet:', CFG.autoConfirmBet);
    console.log('[BJ-AUTO] autoPlay:', CFG.autoPlay);
    console.log('[BJ-AUTO] autoDouble:', CFG.autoDouble);
    console.log('[BJ-AUTO] autoSplit:', CFG.autoSplit);
    console.log('════════════════════════════════════════════════');
})();
// ==================== ПРОСМОТРЩИК ИНТЕРФЕЙСОВ (/int, доступ: Deni_Unreal) ====================

/* ============================================================
   [ZK-INTERFACE-VIEWER START]
   Дев-команда: список всех зарегистрированных интерфейсов с
   возможностью пролистывать стрелками ↑ / ↓ или кликать прямо
   по списку. Чат при этом не перекрывается.

   Запуск/выход: команда в чате  /int
   Навигация:    ↑  /  ↓  — переключить на предыдущий/следующий
                 клик по строке в списке — открыть конкретный
                 поле поиска вверху панели — фильтрует список по
                 имени, Enter — открыть первый найденный
   Выход:        Esc  /  /int ещё раз  /  window.zkInterfaceViewer.stop()

   Доступ:       /int работает ТОЛЬКО на аккаунте с ником Deni_Unreal —
                 ник читаем через window.App.$store.getters['player/nickName'],
                 см. ALLOWED_NICK / getOwnNick() ниже. На любом другом
                 аккаунте команда молча ничего не делает.

   Снять блок целиком — удалить всё между START и END.
   ============================================================ */
(function () {
  const STEP_DEBOUNCE_MS = 120;

  // Просмотрщик интерфейсов — дев-инструмент, доступ к нему выдан только одному конкретному аккаунту.
  // Кто допущен к /int — запись «int» в едином списке «Dostup.txt» (в «*» не входит).

  function getOwnNick() {
    try {
      return window.App && window.App.$store && window.App.$store.getters && window.App.$store.getters['player/nickName'];
    } catch (e) {
      return null;
    }
  }

  function isAllowed() {
    return !!(window.AhkAccess && window.AhkAccess.has('int', getOwnNick()));
  }

  let active = false;
  let names = [];
  let idx = -1;
  let openedByUs = null;
  let panelEl = null;
  let listEl = null;
  let counterEl = null;
  let searchInputEl = null;
  let query = "";
  let lastStepAt = 0;
  let wasOpenBefore = {};   // что было открыто игрой до просмотрщика: такое не закрываем
  let openToken = 0;       // защита от гонок при быстром листании
  let openStatus = "";     // статус открытия текущего интерфейса (в счётчике панели)

  function getAllInterfaceNames() {
    try {
      // Порядок как в игре (App.components), без сортировки по названию.
      return Object.keys((window.App && window.App.components) || {});
    } catch (e) {
      return [];
    }
  }

  function getHudChatEl() {
    try {
      const hud = window.interface("Hud");
      return hud && hud.$refs && hud.$refs.chat ? hud.$refs.chat.$el : null;
    } catch (e) {
      return null;
    }
  }

  // Раньше тут была попытка "перебить" скрытие чата через CSS (z-index/position у $refs.chat.$el).
  function neutralizeHideChat() {
    if (typeof window.shouldHideChat !== "function" || window.shouldHideChat.__zkPatched) return;
    const original = window.shouldHideChat;
    const patched = function () {
      return false;
    };
    patched.__zkPatched = true;
    patched.__zkOriginal = original;
    window.shouldHideChat = patched;
  }

  function restoreHideChat() {
    if (typeof window.shouldHideChat === "function" && window.shouldHideChat.__zkPatched) {
      window.shouldHideChat = window.shouldHideChat.__zkOriginal;
    }
  }

  // Курсор и блокировка движения персонажа управляются через window.setCursorStatus(name, isOn, allowMovement).
  const CURSOR_LOCK_NAME = "zkInterfaceViewer";

  function lockCursorAndMovement() {
    try {
      window.setCursorStatus(CURSOR_LOCK_NAME, true, false);
    } catch (e) {
      console.warn("[ZK-VIEW] setCursorStatus error:", e);
    }
  }

  function unlockCursorAndMovement() {
    try {
      window.setCursorStatus(CURSOR_LOCK_NAME, false);
    } catch (e) {
      console.warn("[ZK-VIEW] setCursorStatus error:", e);
    }
  }

  // Панель живёт вне дерева Vue-приложения (просто appendChild к body), поэтому жёстко заданный системный шрифт ("Segoe UI") иногда рисует ки...
  function getGameFontFamily() {
    try {
      const appEl = document.getElementById("app");
      if (appEl) {
        const f = getComputedStyle(appEl).fontFamily;
        if (f && f.trim()) return f;
      }
    } catch (e) {}
    return '"Segoe UI", Arial, sans-serif';
  }

  function buildPanel() {
    if (panelEl) return panelEl;

    panelEl = document.createElement("div");
    panelEl.id = "zk-interface-viewer-panel";
    Object.assign(panelEl.style, {
      position: "fixed",
      zIndex: "2147483647",
      fontFamily: getGameFontFamily(),
      color: "#f5e9d3",
      background: "#0d1117",
      border: "1px solid #d2a65e",
      borderRadius: "6px",
      boxShadow: "0 4px 16px rgba(0,0,0,0.6)",
      width: "260px",
      maxHeight: "70vh",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    });

    const header = document.createElement("div");
    Object.assign(header.style, {
      padding: "8px 10px",
      borderBottom: "1px solid #30363d",
      fontSize: "13px",
      fontWeight: "600",
      color: "#d2a65e",
      flex: "0 0 auto",
    });
    header.textContent = "Просмотр интерфейсов";
    panelEl.appendChild(header);

    // Поиск по имени интерфейса.
    const searchWrap = document.createElement("div");
    Object.assign(searchWrap.style, {
      padding: "6px 10px",
      borderBottom: "1px solid #30363d",
      flex: "0 0 auto",
    });
    searchInputEl = document.createElement("input");
    searchInputEl.type = "text";
    searchInputEl.placeholder = "Поиск интерфейса...";
    Object.assign(searchInputEl.style, {
      width: "100%",
      boxSizing: "border-box",
      background: "#0000004d",
      border: "1px solid #30363d",
      borderRadius: "4px",
      color: "#f5e9d3",
      font: "inherit",
      fontSize: "12px",
      padding: "5px 7px",
      outline: "none",
    });
    searchInputEl.addEventListener("focus", () => {
      try {
        window.setInputFocus(true);
      } catch (e) {}
    });
    searchInputEl.addEventListener("blur", () => {
      try {
        window.setInputFocus(false);
      } catch (e) {}
    });
    searchInputEl.addEventListener("input", () => {
      query = searchInputEl.value;
      renderList();
    });
    // Стрелки/Enter/Esc внутри поля не должны улетать дальше в document-обработчик движка (см.
    searchInputEl.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        const visible = getVisibleNames();
        if (visible.length) openByIndex(names.indexOf(visible[0]));
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (query) {
          query = "";
          searchInputEl.value = "";
          renderList();
        } else {
          stop();
        }
      }
    });
    // keyup тоже глушим — у движка отдельный document-листенер на keyup
    // (window.onKeyUp) с горячими клавишами (M — карта, E/Q — циклический
    // выбор и т.д.), который иначе сработает на каждую отпущенную букву.
    searchInputEl.addEventListener("keyup", (e) => {
      e.stopPropagation();
    });
    searchWrap.appendChild(searchInputEl);
    panelEl.appendChild(searchWrap);

    counterEl = document.createElement("div");
    Object.assign(counterEl.style, {
      padding: "4px 10px",
      borderBottom: "1px solid #30363d",
      fontSize: "11px",
      color: "#7a7f87",
      flex: "0 0 auto",
    });
    panelEl.appendChild(counterEl);

    listEl = document.createElement("div");
    // КЛЮЧЕВОЙ фикс прокрутки: у flex-элемента по умолчанию min-height:auto, то есть он не может сжаться меньше высоты своего содержимого.
    Object.assign(listEl.style, {
      overflowY: "auto",
      flex: "1 1 auto",
      minHeight: "0",
      padding: "4px",
    });
    panelEl.appendChild(listEl);

    const footer = document.createElement("div");
    Object.assign(footer.style, {
      padding: "6px 10px",
      borderTop: "1px solid #30363d",
      fontSize: "11px",
      color: "#7a7f87",
      flex: "0 0 auto",
    });
    footer.innerHTML = "Стрелки вверх/вниз — листать &middot; клик — открыть &middot; поиск + Enter &middot; /int — выход";
    panelEl.appendChild(footer);

    document.body.appendChild(panelEl);
    return panelEl;
  }

  function positionPanel() {
    const panel = buildPanel();
    const chatEl = getHudChatEl();
    if (chatEl) {
      const r = chatEl.getBoundingClientRect();
      let left = r.right + 12;
      if (left + 260 > window.innerWidth) left = Math.max(8, r.left - 272);
      panel.style.left = left + "px";
      panel.style.top = Math.max(8, r.top) + "px";
      panel.style.right = "";
      panel.style.bottom = "";
    } else {
      panel.style.right = "20px";
      panel.style.bottom = "20px";
      panel.style.left = "";
      panel.style.top = "";
    }
  }

  function getVisibleNames() {
    if (!query) return names;
    const q = query.toLowerCase();
    return names.filter((n) => n.toLowerCase().includes(q));
  }

  // Скроллим список к выделенному пункту так же, как это сделано в нативных окнах игры (см.
  function scrollSelectedIntoView(rowEl) {
    if (!listEl || !rowEl) return;
    const itemHeight = rowEl.offsetHeight;
    if (!itemHeight) return;
    const bufferPx = itemHeight * 2;
    const maxScroll = Math.max(listEl.scrollHeight - listEl.clientHeight, 0);
    const rowTopWithinList = rowEl.getBoundingClientRect().top - listEl.getBoundingClientRect().top + listEl.scrollTop;
    let target = rowTopWithinList - bufferPx;
    if (target < 0) target = 0;
    if (target > maxScroll) target = maxScroll;
    listEl.scrollTop = target;
  }

  // Строка-счётчик: номер в списке игры + статус открытия (уведомления и прочие "уже открытые" и не открывшиеся).
  function updateCounter(visibleCount) {
    if (!counterEl) return;
    let text = `Интерфейс ${idx >= 0 ? idx + 1 : 0} из ${names.length}`;
    if (query) text += ` (найдено: ${visibleCount !== undefined ? visibleCount : getVisibleNames().length})`;
    if (openStatus) text += ` · ${openStatus}`;
    counterEl.textContent = text;
  }

  // openInterface асинхронный (ленивая загрузка компонента): ждём монтирования и пишем в счётчике, что вышло.
  function checkOpened(name, token, tries) {
    if (token !== openToken || !active) return;
    tries = tries || 0;
    let opened = false, mounted = false;
    try {
      opened = !!window.getInterfaceStatus(name);
      mounted = !!window.getInterface(name);
    } catch (e) {}
    if (opened && mounted) {
      openStatus = "";
      updateCounter();
      return;
    }
    if (tries < 20) {
      setTimeout(function () { checkOpened(name, token, tries + 1); }, 100);
      return;
    }
    openStatus = opened ? "открыт, но не смонтирован" : "не открылся (нужны параметры или блокировка)";
    updateCounter();
  }

  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = "";
    const visible = getVisibleNames();

    updateCounter(visible.length);

    if (!visible.length) {
      const empty = document.createElement("div");
      empty.textContent = "Ничего не найдено";
      Object.assign(empty.style, {
        padding: "16px 8px",
        fontSize: "12px",
        fontStyle: "italic",
        color: "#7a7f87",
        textAlign: "center",
      });
      listEl.appendChild(empty);
      return;
    }

    // Поиск только фильтрует, что показано в панели и куда ведёт клик — индекс для каждой строки берём из общего списка names, поэтому стрелки...
    let currentRow = null;
    visible.forEach((name) => {
      const globalIndex = names.indexOf(name);
      const row = document.createElement("div");
      row.textContent = name;
      row.dataset.index = String(globalIndex);
      const isCurrent = globalIndex === idx;
      Object.assign(row.style, {
        padding: "5px 8px",
        marginBottom: "2px",
        borderRadius: "4px",
        fontSize: "12px",
        cursor: "pointer",
        background: isCurrent ? "#1f6feb33" : "transparent",
        border: isCurrent ? "1px solid #d2a65e" : "1px solid transparent",
        color: isCurrent ? "#f5e9d3" : "#c9ced6",
      });
      row.addEventListener("mouseenter", () => {
        if (globalIndex !== idx) row.style.background = "#30363d66";
      });
      row.addEventListener("mouseleave", () => {
        if (globalIndex !== idx) row.style.background = "transparent";
      });
      row.addEventListener("click", () => openByIndex(globalIndex));
      listEl.appendChild(row);
      if (isCurrent) currentRow = row;
    });

    if (currentRow) scrollSelectedIntoView(currentRow);
  }

  function removePanel() {
    if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
    panelEl = null;
    listEl = null;
    counterEl = null;
    searchInputEl = null;
  }

  function closeOpenedByUs() {
    if (openedByUs && !wasOpenBefore[openedByUs] && window.getInterfaceStatus && window.getInterfaceStatus(openedByUs)) {
      try {
        window.closeInterface(openedByUs);
      } catch (e) {
        console.warn("[ZK-VIEW] closeInterface error:", openedByUs, e);
      }
    }
    openedByUs = null;
  }

  function openByIndex(i) {
    if (!names.length) return;
    closeOpenedByUs();
    idx = ((i % names.length) + names.length) % names.length;
    const name = names[idx];
    openedByUs = name;
    const token = ++openToken;
    openStatus = "";
    try { window.blockInterfaces = false; } catch (e) {}
    let already = false;
    try { already = !!window.getInterfaceStatus(name); } catch (e) {}
    if (already) {
      // Открыт игрой ещё до просмотрщика (ScreenNotification, ToastNotifications, Menu ...):
      // повторный openInterface молча выходит, поэтому раньше такие "не открывались".
      openStatus = "уже открыт игрой";
      if (name === "ScreenNotification") {
        try {
          window.interface("ScreenNotification").add('[0, "Просмотр интерфейсов", "Демо-уведомление", "00FFFF", 3000]');
          openStatus += " · демо-уведомление";
        } catch (e) {}
      }
    } else {
      try {
        const r = window.openInterface(name);
        if (r && typeof r.then === "function") {
          r.then(
            function () { checkOpened(name, token); },
            function (e) {
              console.warn("[ZK-VIEW] openInterface error:", name, e);
              if (token === openToken) { openStatus = "ошибка: " + ((e && e.message) || e); updateCounter(); }
            }
          );
        } else {
          checkOpened(name, token);
        }
      } catch (e) {
        console.warn("[ZK-VIEW] openInterface error:", name, e);
        openStatus = "ошибка: " + ((e && e.message) || e);
      }
    }
    lockCursorAndMovement();
    positionPanel();
    renderList();
  }

  function step(delta) {
    const now = Date.now();
    if (now - lastStepAt < STEP_DEBOUNCE_MS) return;
    lastStepAt = now;
    openByIndex(idx + delta);
  }

  function start() {
    if (active) return;
    // Единая точка входа: проверка ника здесь закрывает разом и команду
    // /int, и toggle(), и прямой вызов window.zkInterfaceViewer.start()
    // из консоли — на чужом аккаунте просмотрщик просто не запустится.
    if (!isAllowed()) {
      console.log('[ZK-VIEW] Доступ запрещён: нет записи «int» в Dostup.txt (текущий ник: ' + getOwnNick() + ').');
      try {
        var _sn = window.AhkNotify;
        if (_sn && typeof _sn.add === "function") {
          _sn.add('[1, "/int", "Нет доступа. Ник: ' + String(getOwnNick() || "не определён").replace(/[^A-Za-z0-9_]/g, "?") + '", "FF3333", 5000]');
        }
      } catch (e) {}
      return;
    }
    names = getAllInterfaceNames();
    if (!names.length) {
      console.warn("[ZK-VIEW] Интерфейсы не найдены (window.App.components пуст).");
      return;
    }
    wasOpenBefore = {};
    names.forEach(function (n) { try { if (window.getInterfaceStatus(n)) wasOpenBefore[n] = true; } catch (e) {} });
    active = true;
    query = "";
    neutralizeHideChat();
    lockCursorAndMovement();
    buildPanel();
    openByIndex(0);
    console.log("[ZK-VIEW] Запущено. Всего интерфейсов:", names.length);
  }

  function stop() {
    if (!active) return;
    active = false;
    openToken++;
    closeOpenedByUs();
    wasOpenBefore = {};
    restoreHideChat();
    unlockCursorAndMovement();
    try {
      window.setInputFocus(false);
    } catch (e) {}
    removePanel();
    console.log("[ZK-VIEW] Остановлено.");
  }

  function toggle() {
    active ? stop() : start();
  }

  // Перехват стрелок через тот же канал, что использует движок document уже слушает keydown и зовёт window.onKeyDown(keyCode) — вместо отдель...
  const originalOnKeyDown = window.onKeyDown;
  window.onKeyDown = function (e) {
    if (active) {
      if (e === window.KEY_CODE_ARROW_TOP) {
        step(-1);
        return;
      }
      if (e === window.KEY_CODE_ARROW_BOTTOM) {
        step(1);
        return;
      }
      if (e === window.KEY_CODE_ESC) {
        stop();
        return;
      }
    }
    return originalOnKeyDown.apply(this, arguments);
  };

  // Команда /int теперь обрабатывается внутри sendChatInputCustom (см.

  window.zkInterfaceViewer = { start, stop, toggle, next: () => step(1), prev: () => step(-1) };
})();
/* ============================================================
   [ZK-INTERFACE-VIEWER END]
   ============================================================ */
// ==================== END ПРОСМОТРЩИК ИНТЕРФЕЙСОВ ====================
// ==================== АВТО-СТАНОК (/turz) ====================
// Перенесено из Code2.js (модуль «ЗАВОД»). /turz — вкл/выкл.
(function () {
    'use strict';

    let active = false;
    let pollTimer = null;
    let lastProdClick = 0;
    const PROD_TEXT = 'Начать производство';
    const PROD_TYPE = 399;

    const log = (...a) => console.log('[TURZ]', ...a);

    // Защита от двойного нажатия (хук меню и поиск кнопки работают параллельно)
    function canClickProd() {
        if (!active || Date.now() - lastProdClick < 1000) return false;
        lastProdClick = Date.now();
        return true;
    }

    function notify() {
        if (typeof window.onChatMessage !== 'function') return;
        window.onChatMessage(active
            ? '{999999}СТАНОК — {33DD77}Включён'
            : '{999999}СТАНОК — {EE4444}Выключен', '999999FF');
        setTimeout(() => {
            try {
                const chat = window.interface('Hud').$refs.chat;
                chat.messages = chat.messages.filter(m =>
                    !m.content || !m.content.some(c => c.text && c.text.includes('СТАНОК —')));
            } catch (_) { /* тихо */ }
        }, 3000);
    }

    // Кнопка «Начать производство», если меню уже открыто
    function pollProduction() {
        const items = document.querySelectorAll('.interactions-title');
        for (const el of items) {
            const r = el.getBoundingClientRect();
            if (el.textContent.trim() === PROD_TEXT && (r.width || r.height) && canClickProd()) {
                el.click(); // клик всплывает до .interactions-list
                log('нажата кнопка «' + PROD_TEXT + '»');
                return;
            }
        }
    }

    function toggle() {
        active = !active;
        clearInterval(pollTimer);
        pollTimer = active ? setInterval(pollProduction, 600) : null;
        notify();
        log(active ? 'включён' : 'выключен');
    }

    // ── Команда /turz ──
    const prevSend = window.sendChatInput;
    window.sendChatInput = function (text) {
        if (typeof text === 'string' && text.trim().toLowerCase() === '/turz') {
            toggle();
            return;
        }
        return prevSend ? prevSend.apply(this, arguments) : undefined;
    };

    // ── Перехват открытия интерфейсов ──
    const prevOpen = window.openInterface;
    let restoreUi = null;

    // Пока открыт станок, не даём игре забрать курсор и скрыть HUD/чат
    function keepUi() {
        if (restoreUi) return;
        const origCursor = window.setCursorStatus;
        window.setCursorStatus = function (type, status) {
            if (status === true || status === 1) return;
            return origCursor && origCursor.apply(this, arguments);
        };
        let hud = null, hideHud, hideChat;
        try {
            hud = window.interface('Hud');
            if (hud) {
                hideHud = hud.manualHideHud;
                hideChat = hud.manualHideChat;
                hud.manualHideHud = function () {};
                hud.manualHideChat = function () {};
            }
        } catch (_) {}
        restoreUi = () => {
            window.setCursorStatus = origCursor;
            if (hud) {
                if (hideHud) hud.manualHideHud = hideHud;
                if (hideChat) hud.manualHideChat = hideChat;
            }
            restoreUi = null;
        };
        setTimeout(() => restoreUi && restoreUi(), 600);
    }

    function handleTurner() {
        // Прячем окно станка (оно подгружается не сразу, поэтому несколько попыток)
        [0, 16, 32, 80, 150].forEach(delay => setTimeout(() => {
            const el = document.querySelector('.turner');
            if (!el) return;
            el.style.setProperty('opacity', '0', 'important');
            el.style.setProperty('pointer-events', 'none', 'important');
            el.style.setProperty('background', 'none', 'important');
        }, delay));

        // Сообщаем о готовности фигуры
        setTimeout(() => {
            try {
                window.sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'Turner_OnPlayerEnd');
                log('фигура готова');
            } catch (e) { log('ошибка Turner_OnPlayerEnd:', e.message); }
        }, 0);

        // Закрываем окно, если сервер не закрыл сам
        setTimeout(() => {
            try {
                if (window.getInterfaceStatus
                        ? window.getInterfaceStatus('Turner')
                        : document.querySelector('.turner')) {
                    window.closeInterface('Turner');
                }
            } catch (_) {}
        }, 200);
    }

    function handleInteractions(params) {
        try {
            const parsed = typeof params === 'object' ? params : JSON.parse(params);
            const list = Object.values(parsed);
            const idx = list.findIndex(item => item[0] === PROD_TYPE);
            if (idx === -1) return;
            setTimeout(() => {
                if (!canClickProd()) return;
                try {
                    const iface = window.interface('Interactions');
                    if (iface && typeof iface.onClick === 'function') iface.onClick(idx);
                    else window.sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInteractionsClick', PROD_TYPE);
                    log('начато производство');
                } catch (e) { log('ошибка нажатия:', e.message); }
            }, 80);
        } catch (e) { log('ошибка разбора меню:', e.message); }
    }

    window.openInterface = function (name, params) {
        const isTurner = active && name === 'Turner';
        if (isTurner) keepUi(); // патчи нужны ДО вызова оригинала

        const result = prevOpen ? prevOpen.apply(this, arguments) : undefined;

        if (isTurner) handleTurner();
        if (active && name === 'Interactions' && params) handleInteractions(params);
        return result;
    };

    log('загружен, команда /turz');
})();
// ==================== END АВТО-СТАНОК ====================

}); // конец callback _nickCheck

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


// ==================== ПАНЕЛЬ ИНТЕРФЕЙСОВ (/intbrowse, доступ как у /int) ====================
(function () {
  // панель создаётся только при первом /intbrowse
  function load() {
// IntBrowse.js v3 — панель интерфейсов в стиле игры.
// Подключается как sideEffect (см. IntLoad.js), после index.js. Чистый DOM, без Vue.
//
//  Список берётся ЖИВЬЁМ из window.App.components (то, что реально есть в запущенной игре)
//  + кастомные из window._duranCustomInterfaces. Ничего не зашито: обновили index.js —
//  новые интерфейсы появятся сами (панель перечитывает список раз в секунду, пока открыта).
//
//  Панель:      Alt+I  или  /int  [№|имя]
//  Листать:     ← →  (±1)   PgUp/PgDn (±10)   Home/End      Esc — выход
//  Alt+S поиск · Alt+F избранное · Alt+R открыть заново
//  Команды v2 работают как раньше: /intbrowse /intgo /intstop /openint /closeint /listint /resetnotif

(function () {
    'use strict';
    if (window.__intBrowserV3) { console.log('[IntBrowse] v3 уже загружен'); return; }
    window.__intBrowserV3 = true;

    // Кто-то (старый List.js / v2) уже вешал свой обработчик листания -> предупредим в панели.
    const OLD_HANDLER = !!window.intBrowserKeyHandlerInstalled;
    // Чтобы старый List.js, если он загрузится позже, не ставил второй обработчик стрелок.
    window.intBrowserKeyHandlerInstalled = true;
    window.intBrowserKeyHandlerV2 = true;

    // ───────────────────────── хранилище ─────────────────────────
    const LS = {
        get: function (k, d) {
            try { const v = localStorage.getItem('intBrowser.' + k); return v == null ? d : JSON.parse(v); }
            catch (e) { return d; }
        },
        set: function (k, v) { try { localStorage.setItem('intBrowser.' + k, JSON.stringify(v)); } catch (e) {} }
    };

    // ───────────────────────── состояние ─────────────────────────
    const B = window.intBrowser = { mode: false, list: [], index: 0, current: null, wasOpen: {}, token: 0 };
    window.intBrowserIndex = 0;     // зеркала для старых скриптов (только чтение).
    window.intBrowserList = [];     // intBrowserMode намеренно НЕ включаем: его слушает старый List.js.

    const S = {
        names: [], custom: new Set(), registered: new Set(), sig: '',
        seen: new Set(), fav: new Set(LS.get('fav', [])), params: LS.get('params', {}),
        meta: {}, origOpts: {}, query: '', filter: 'all', sel: null,
        visible: false, compact: !!LS.get('compact', false), side: LS.get('side', 'right'), pos: LS.get('pos', null),
        cursor: false, wantCursor: LS.get('cursor', true), allQuery: '', allFilter: 'all', cursorTimer: null, typingFocus: false, pollTimer: null, hideTimer: null, toastTimer: null, labelTimer: null
    };
    const COLORS = { ok: '#3ddc84', fail: '#ff7a6b', warn: '#ffb457', idle: '#9ad8ff' };

    // ───────────────────────── данные ─────────────────────────
    function readComponents() {
        try { return (window.App && window.App.components) || {}; } catch (e) { return {}; }
    }
    function collect() {
        const comps = readComponents();
        const names = Object.keys(comps);
        const registered = new Set(names);
        const custom = new Set();
        const cl = window._duranCustomInterfaces;
        if (Array.isArray(cl)) {
            cl.forEach(function (c) {
                if (!c || !c.name || (c.type && c.type !== 'interface')) return;
                custom.add(c.name);
                if (names.indexOf(c.name) === -1) names.push(c.name);
            });
        }
        return { names: names, custom: custom, registered: registered };
    }
    window.intList = function () { return collect().names; };

    // "5" -> пятый по списку (с 1); иначе имя (точное, потом без регистра)
    window.intResolve = function (arg, list) {
        list = list || window.intList();
        if (arg === undefined || arg === null || arg === '') return null;
        if (/^\d+$/.test(String(arg))) {
            const n = parseInt(arg, 10);
            return n >= 1 && n <= list.length ? list[n - 1] : null;
        }
        if (list.indexOf(arg) !== -1) return arg;
        const low = String(arg).toLowerCase();
        for (let i = 0; i < list.length; i++) if (list[i].toLowerCase() === low) return list[i];
        return null;
    };

    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function isOpen(n) { try { return !!window.getInterfaceStatus(n); } catch (e) { return false; } }
    function isMounted(n) { try { return !!window.getInterface(n); } catch (e) { return false; } }
    function compOf(n) { return readComponents()[n]; }
    function isNew(n) { return !S.seen.has(n); }

    function parseParams(text) {
        text = (text || '').trim();
        if (!text) return undefined;
        const v = JSON.parse(text);                       // бросит исключение, если не JSON
        return (v !== null && typeof v === 'object') ? v : text;   // openInterface принимает объект или JSON-строку
    }
    function savedParams(n) { try { return parseParams(S.params[n]); } catch (e) { return undefined; } }

    // Какие интерфейсы считать «увиденными»: при самом первом запуске — все, дальше — отмечает человек.
    function initSeen(names) {
        const stored = LS.get('seen', null);
        if (stored === null) { S.seen = new Set(names); LS.set('seen', names); }
        else S.seen = new Set(stored);
    }
    function markSeen() {
        S.seen = new Set(S.names);
        LS.set('seen', S.names);
        renderAll();
        toast('Все интерфейсы отмечены как просмотренные', 'ok', 2200);
    }

    // Читаем список; при изменении — перерисовываем и сообщаем, что добавилось.
    function refresh(silent) {
        const c = collect();
        const sig = c.names.join('|') + '#' + Array.from(c.custom).join(',');
        if (sig === S.sig) return false;
        const prev = S.names;
        const first = S.sig === '';
        S.names = c.names; S.custom = c.custom; S.registered = c.registered; S.sig = sig;
        if (first) initSeen(c.names);
        B.list = c.names; window.intBrowserList = c.names;
        if (B.current) { const ix = c.names.indexOf(B.current); if (ix >= 0) { B.index = ix; window.intBrowserIndex = ix; } }
        if (!first && !silent) {
            const added = c.names.filter(function (n) { return prev.indexOf(n) === -1; });
            const removed = prev.filter(function (n) { return c.names.indexOf(n) === -1; });
            if (added.length || removed.length) {
                toast('Список обновился: +' + added.length + (removed.length ? ' / -' + removed.length : '') +
                    (added.length ? ' (' + added.slice(0, 3).join(', ') + (added.length > 3 ? '…' : '') + ')' : ''), 'warn', 4000);
            }
        }
        renderAll();
        return true;
    }

    // ───────────────────────── подпись поверх экрана (когда панель скрыта) ─────────────────────────
    function floatLabel(text, color, ttl) {
        try {
            let d = document.getElementById('intBrowserLabel');
            if (!d) {
                d = document.createElement('div');
                d.id = 'intBrowserLabel';
                (document.body || document.documentElement).appendChild(d);
            }
            ensureStyle();
            d.textContent = text;
            d.style.color = color || COLORS.idle;
            d.style.display = 'block';
            clearTimeout(S.labelTimer);
            if (ttl) S.labelTimer = setTimeout(function () { d.style.display = 'none'; }, ttl);
        } catch (e) { console.log('[intBrowser]', text); }
    }
    window.intBrowserLabel = function (text, color, ttl) {
        if (S.visible && ui.root) toast(String(text).replace(/\n/g, ' — '), colorToState(color), ttl || 2500);
        else floatLabel(text, color, ttl);
    };
    window.intBrowserLabelHide = function () {
        try { clearTimeout(S.labelTimer); const d = document.getElementById('intBrowserLabel'); if (d) d.style.display = 'none'; } catch (e) {}
    };
    function colorToState(c) {
        if (!c) return 'idle';
        c = String(c).toLowerCase();
        if (c.indexOf('f66') >= 0 || c.indexOf('ff7a') >= 0) return 'fail';
        if (c.indexOf('fa0') >= 0 || c.indexOf('ffb4') >= 0) return 'warn';
        if (c.indexOf('9f9') >= 0 || c.indexOf('0f0') >= 0 || c.indexOf('3ddc') >= 0) return 'ok';
        return 'idle';
    }

    // ───────────────────────── показ интерфейса ─────────────────────────
    // Демо-данные: уведомления открыты с самого старта и пусты, поэтому «не открываются» визуально.
    function demoData(name) {
        try {
            if (name === 'ScreenNotification') {
                window.interface('ScreenNotification').add('[0, "Просмотр интерфейсов", "Демо-уведомление", "00FFFF", 3000]');
                return 'демо-уведомление отправлено';
            }
        } catch (e) { console.error('[intBrowser] демо ' + name + ':', e); }
        return null;
    }

    async function intShow(name, params, token, force) {
        window.blockInterfaces = false;   // иначе openInterface молча выходит

        if (!S.registered.has(name)) {
            return { ok: false, state: 'warn', text: 'нет в App.components (установщик не добавил интерфейс?)' };
        }
        if (isOpen(name)) {
            if (B.wasOpen[name] === undefined && B.current !== name) B.wasOpen[name] = true;
            if (force && !B.wasOpen[name]) {
                try { window.closeInterface(name); } catch (e) {}
                window.blockInterfaces = false;
                await sleep(60);
            } else {
                const demo = demoData(name);
                return { ok: true, state: 'ok', text: 'уже открыт игрой' + (demo ? ' — ' + demo : '') };
            }
        }
        try {
            await window.openInterface(name, params);
        } catch (err) {
            console.error('[intBrowser] openInterface(' + name + '):', err);
            return { ok: false, state: 'fail', text: 'ошибка открытия: ' + ((err && err.message) || err) };
        }
        if (token !== B.token) return null;

        for (let i = 0; i < 20 && !isMounted(name); i++) {     // ленивый компонент монтируется не сразу
            await sleep(100);
            if (token !== B.token) return null;
        }
        if (!isOpen(name)) {
            return { ok: false, state: 'fail', text: 'не открылся: игра отказала (нужны параметры или блокировка)' };
        }
        if (!isMounted(name)) {
            return { ok: false, state: 'warn', text: 'открыт, но не смонтировался (нет файла / ошибка загрузки)' };
        }
        const demo = demoData(name);
        return { ok: true, state: 'ok', text: 'открыт' + (demo ? ' — ' + demo : '') };
    }

    // Закрыть то, что показали мы. То, что было открыто до просмотра, не трогаем.
    function intLeave() {
        const name = B.current;
        B.current = null;
        if (!name || B.wasOpen[name]) return;
        try { window.closeInterface(name); } catch (err) { console.error('[intBrowser] закрытие ' + name + ':', err); }
        window.blockInterfaces = false;
    }

    window.intBrowserGo = async function (index, params, force) {
        if (!B.mode || !B.list.length) return;
        const n = B.list.length;
        index = ((index % n) + n) % n;

        intLeave();
        const token = ++B.token;
        B.index = index; window.intBrowserIndex = index;
        const name = B.list[index];
        B.current = name; S.sel = name;
        S.meta[name] = { state: 'idle', text: 'открываю…' };
        renderAll(true);

        if (params === undefined) params = savedParams(name);
        const res = await intShow(name, params, token, force);
        keepCursorSoon();
        if (!res || token !== B.token) return;      // уже листнули дальше

        S.meta[name] = { state: res.state, text: res.text };
        console.log('[intBrowser] [' + (index + 1) + '/' + n + '] ' + name + ' — ' + res.text);
        renderAll();
        if (!S.visible) floatLabel('[' + (index + 1) + '/' + n + '] ' + name + '\n' + res.text, COLORS[res.state], 0);
    };

    window.switchInterface = function (direction) {
        if (!B.mode) return;
        const step = typeof direction === 'number' ? direction : (direction === 'prev' ? -1 : 1);
        return window.intBrowserGo(B.index + step);
    };

    window.intBrowserStart = function (startArg) {
        if (B.mode) intLeave();
        refresh(true);
        B.list = S.names; window.intBrowserList = S.names;
        if (!B.list.length) { window.intBrowserLabel('Список интерфейсов пуст', '#f66', 3000); return; }

        B.wasOpen = {};
        B.list.forEach(function (nm) { if (isOpen(nm)) B.wasOpen[nm] = true; });

        let start = B.index || 0;
        if (startArg) {
            const nm = window.intResolve(startArg, B.list);
            if (nm) start = B.list.indexOf(nm);
        } else if (S.sel && B.list.indexOf(S.sel) >= 0) start = B.list.indexOf(S.sel);

        B.mode = true;
        console.log('[intBrowser] режим просмотра: ' + B.list.length + ' интерфейсов. ← → PgUp PgDn Home End, Esc — выход');
        return window.intBrowserGo(start);
    };

    window.intBrowserStop = function () {
        if (!B.mode) return false;
        B.token++;
        intLeave();
        B.mode = false;
        keepCursorSoon();
        window.intBrowserLabelHide();
        renderAll();
        toast('Режим просмотра выключен', 'warn', 2200);
        if (!S.visible) floatLabel('Режим просмотра выключен', COLORS.warn, 2500);
        console.log('[intBrowser] режим просмотра выключен');
        return true;
    };

    // Перейти к интерфейсу по имени (из панели): включает режим просмотра, если он выключен.
    function goTo(name, params, force) {
        const ix = S.names.indexOf(name);
        if (ix < 0) return;
        if (!B.mode) return window.intBrowserStart(name);
        return window.intBrowserGo(ix, params, force);
    }

    // ───────────────────────── стили (дизайн игры: dialog-surface / window / button) ─────────────────────────
    const CSS = [
        '#intPanel,#intPanel *,#intModal,#intModal *{box-sizing:border-box}',
        '#intPanel,#intModal{font-family:"Hassle Open Sans","Open Sans",Arial,sans-serif;font-size:1.6vh;font-weight:600;color:#eeeee6;-webkit-user-select:none;user-select:none;line-height:1.25}',
        '#intPanel{position:fixed;top:2.22vh;right:2.22vh;width:52vh;max-width:96vw;max-height:calc(100vh - 4.44vh);z-index:2147483000;display:none;flex-direction:column;pointer-events:auto;opacity:0;transform:scale(.96);transform-origin:top right;transition:opacity .2s cubic-bezier(.16,1,.3,1),transform .2s cubic-bezier(.16,1,.3,1)}',
        '#intPanel.is-left{right:auto;left:2.22vh;transform-origin:top left}',
        '#intPanel.is-on{opacity:1;transform:none}',
        '.ip-surface{position:relative;display:flex;flex-direction:column;min-height:0;max-height:inherit;background:#0c0a06f0;border:.1vh solid #eeeee633;border-radius:2.22vh;overflow:hidden;box-shadow:0 1.5vh 5vh #000000a0}',
        '.ip-glow{position:absolute;left:-1.48vh;top:-4.44vh;width:33.33vh;height:9.26vh;opacity:.4;pointer-events:none;background:radial-gradient(ellipse closest-side,#a16c00 0%,#a16c0000 100%)}',
        '.ip-light{position:absolute;top:0;left:4.44vh;right:4.54vh;height:.09vh;pointer-events:none;background:linear-gradient(90deg,#ffb11000,#ffb110 50%,#ffb11000)}',
        '.ip-head{position:relative;display:flex;align-items:center;gap:.8vh;padding:1.6vh 1.6vh 1vh 2.22vh;cursor:move}',
        '.ip-title{flex:1;min-width:0;font-family:"Hassle Open Sans Condensed","Arial Narrow",Arial,sans-serif;font-size:2.04vh;font-style:italic;font-weight:700;text-transform:uppercase;line-height:1;text-shadow:0 .09vh .09vh #0c0a0699,0 .09vh .74vh #0c0a0666;white-space:nowrap}',
        '.ip-title small{font-size:.62em;font-style:normal;color:#eeeee699;margin-left:.8vh;letter-spacing:.04em}',
        '.ip-btn,.ip-ibtn,.ip-chip,.ip-tg{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-align:center;color:#eeeee6;background:#eeeee61a;border:.09vh solid #eeeee64d;border-radius:.74vh;box-shadow:0 .37vh .74vh -.37vh #00000052,0 .09vh .19vh 0 #00000052;transition:background-color .25s ease,border-color .25s ease,color .25s ease;font-family:inherit;font-size:1.48vh;font-weight:600;-webkit-user-select:none;user-select:none}',
        '.ip-btn:hover,.ip-ibtn:hover,.ip-chip:hover,.ip-tg:hover{background:#eeeee633}',
        '.ip-btn:focus-visible,.ip-ibtn:focus-visible,.ip-chip:focus-visible,.ip-tg:focus-visible{outline:.19vh solid #ffb11088}',
        '.ip-ibtn{width:3.7vh;height:3.7vh;font-size:1.8vh}',
        '.ip-ibtn.is-on{background:#ffb11033;border-color:#ffb110aa;color:#ffb110}',
        '.ip-btn{min-height:4.07vh;padding:0 1.5vh}',
        '.ip-btn_primary{background:#ffb110;border-color:#ffb110;color:#0c0a06}',
        '.ip-btn_primary:hover{background:#ffc440;border-color:#ffc440}',
        '.ip-btn_danger{background:#e2554433;border-color:#e2554488}',
        '.ip-btn_danger:hover{background:#e2554455}',
        '.ip-body{position:relative;display:flex;flex-direction:column;gap:1vh;min-height:0;flex:1 1 auto;padding:0 2.22vh}',
        '.ip-banner{background:#ff944622;border:.09vh solid #ff944666;border-radius:.74vh;padding:.9vh 1.2vh;font-size:.88em;color:#ffd2ad}',
        '.ip-banner[hidden]{display:none}',
        '.ip-statline{display:flex;align-items:center;justify-content:space-between;gap:1vh;color:#eeeee699;font-size:.9em}',
        '.ip-statline b{color:#eeeee6}',
        '.ip-link{all:unset;cursor:pointer;color:#ffb110;font-size:.95em}',
        '.ip-link:hover{text-decoration:underline}',
        '.ip-search{position:relative}',
        '.ip-search input{all:unset;box-sizing:border-box;display:block;width:100%;height:4.07vh;padding:0 4.4vh 0 1.5vh;background:#eeeee60d;border:.09vh solid #eeeee633;border-radius:.74vh;color:#eeeee6;font-size:1.55vh;-webkit-user-select:text;user-select:text}',
        '.ip-search input:focus{border-color:#ffb110aa;background:#eeeee614}',
        '.ip-search input::placeholder{color:#eeeee666}',
        '.ip-clear{position:absolute;right:.5vh;top:.5vh;width:3.07vh;height:3.07vh;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#eeeee699;border-radius:.56vh}',
        '.ip-clear:hover{color:#eeeee6;background:#eeeee61a}',
        '.ip-chips{display:flex;flex-wrap:wrap;gap:.6vh}',
        '.ip-chip{min-height:3.15vh;padding:0 .9vh;font-size:1.25vh;box-shadow:none}',
        '.ip-chip b{margin-left:.6vh;font-weight:700;color:#eeeee699}',
        '.ip-chip.is-on{background:#ffb11026;border-color:#ffb110aa;color:#ffb110}',
        '.ip-chip.is-on b{color:#ffb110}',
        '.ip-ibtn{width:auto!important;min-width:4vh;padding:0 .9vh!important;font-size:1.4vh!important}',
'.ip-title{display:flex;flex-direction:row;min-width:0;overflow:hidden;font-size:1.9vh!important}',
'.ip-title small{display:none}',
'.ip-ibtn{flex-shrink:0;margin-left:.3vh!important}',
'.ip-list{flex:1 1 36vh;min-height:9vh;overflow-y:auto;overflow-x:hidden;margin:0 -1vh;padding:0 1vh}',
        '.ip-list::-webkit-scrollbar{width:.74vh}',
        '.ip-list::-webkit-scrollbar-thumb{background:#eeeee633;border-radius:.37vh}',
        '.ip-list::-webkit-scrollbar-track{background:transparent}',
        '.ip-row{display:flex;align-items:center;gap:1vh;height:3.7vh;padding:0 .8vh;border:.09vh solid transparent;border-radius:.74vh;cursor:pointer}',
        '.ip-row:hover{background:#eeeee614}',
        '.ip-row.is-cur{background:#ffb11022;border-color:#ffb11066}',
        '.ip-n{flex:none;width:4vh;text-align:right;color:#eeeee666;font-size:.88em;font-variant-numeric:tabular-nums}',
        '.ip-dot{flex:none;width:.93vh;height:.93vh;border-radius:50%;background:#eeeee633}',
        '.ip-dot.is-open{background:#0a9947;box-shadow:0 0 .9vh #0a9947}',
        '.ip-dot.is-fail{background:#e25544}',
        '.ip-dot.is-warn{background:#ff9446}',
        '.ip-dot.is-off{background:transparent;border:.19vh solid #eeeee666}',
        '.ip-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.ip-tag{flex:none;padding:.2vh .7vh;border-radius:.56vh;font-size:.7em;font-weight:700;letter-spacing:.05em;text-transform:uppercase}',
        '.ip-tag_new{background:#ffb110;color:#0c0a06}',
        '.ip-tag_custom{background:#7557e655;color:#d3c9ff}',
        '.ip-tag_off{background:#ff944633;color:#ffd2ad}',
        '.ip-star{flex:none;width:3vh;text-align:center;color:#eeeee644;font-size:1.15em;cursor:pointer}',
        '.ip-star:hover{color:#ffb110aa}',
        '.ip-star.is-on{color:#ffb110}',
        '.ip-empty{padding:3vh 1vh;text-align:center;color:#eeeee666}',
        '.ip-card{background:#eeeee60d;border:.09vh solid #eeeee61a;border-radius:1.11vh;padding:1.3vh 1.5vh;display:flex;flex-direction:column;gap:.9vh}',
        '.ip-card-name{font-family:"Hassle Open Sans Condensed","Arial Narrow",Arial,sans-serif;font-size:1.85vh;font-style:italic;font-weight:700;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.ip-card-stat{font-size:.92em;min-height:1.3em}',
        '.ip-card-opts{display:flex;flex-wrap:wrap;align-items:center;gap:.6vh;color:#eeeee699;font-size:.88em}',
        '.ip-tg{min-height:3vh;padding:0 1vh;font-size:1.3vh;box-shadow:none}',
        '.ip-tg.is-on{background:#ffb110;border-color:#ffb110;color:#0c0a06}',
        '.ip-card-btns{display:flex;flex-wrap:wrap;gap:.7vh}',
        '.ip-card-btns .ip-btn{flex:1 1 auto;min-height:3.7vh;padding:0 1.1vh}',
        '.ip-nav{display:flex;align-items:center;gap:1vh;padding:1.1vh 2.22vh 0}',
        '.ip-nav .ip-btn{flex:none;width:6.5vh}',
        '.ip-navinfo{flex:1;min-width:0;text-align:center}',
        '.ip-nav-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}',
        '.ip-nav-stat{font-size:.82em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-height:1.25em}',
        '.ip-hint{padding:.9vh 2.22vh 1.7vh;color:#eeeee666;font-size:.78em;text-align:center}',
        '.ip-toast{position:absolute;left:2.22vh;right:2.22vh;top:6.4vh;padding:1vh 1.4vh;border-radius:.74vh;background:#171511;border:.09vh solid #eeeee64d;box-shadow:0 .74vh 2.2vh #000000b0;font-size:.92em;opacity:0;transform:translateY(-.8vh);pointer-events:none;transition:opacity .2s ease,transform .2s ease;z-index:3}',
        '.ip-toast.is-on{opacity:1;transform:none}',
        '#intPanel.is-compact .ip-body,#intPanel.is-compact .ip-hint{display:none}',
        '#intPanel.is-compact .ip-nav{padding-bottom:1.7vh}',
        '#intPanel.is-compact{width:46vh}',
        '#intBrowserLabel{position:fixed;top:1.1vh;left:50%;transform:translateX(-50%);z-index:2147483000;display:none;pointer-events:none;max-width:90vw;padding:1vh 2vh;text-align:center;white-space:pre-wrap;background:#0c0a06ee;border:.1vh solid #eeeee633;border-radius:1.4vh;font:700 1.7vh/1.3 "Hassle Open Sans","Open Sans",Arial,sans-serif;box-shadow:0 1vh 3vh #000000a0}',
        // модальное окно
        '#intModal{position:fixed;inset:0;z-index:2147483600;display:none;align-items:center;justify-content:center;background:#010106eb;pointer-events:auto}',
        '#intModal.is-on{display:flex}',
        '.ip-dialog{position:relative;width:64vh;max-width:94vw;max-height:94vh;overflow:auto;padding:2.22vh;background:#0c0a06f5;border:.1vh solid #eeeee633;border-radius:2.22vh;box-shadow:0 1.5vh 5vh #000000c0;animation:ipPop .2s cubic-bezier(.16,1,.3,1)}',
        '@keyframes ipPop{from{opacity:0;transform:scale(.95)}to{opacity:1;transform:none}}',
        '.ip-dialog .ip-title{position:relative;font-size:2.3vh;margin-bottom:.6vh}',
        '.ip-dsub{position:relative;color:#fff9;font-size:.95em;margin-bottom:1.4vh}',
        '.ip-label{position:relative;margin:1.2vh 0 .5vh;color:#f4f1e1cc}',
        '.ip-label small{color:#eeeee666;font-weight:600}',
        '.ip-dialog textarea{all:unset;box-sizing:border-box;display:block;width:100%;min-height:11vh;max-height:30vh;overflow:auto;padding:1.1vh 1.3vh;background:#eeeee60d;border:.09vh solid #eeeee633;border-radius:.74vh;color:#eeeee6;font:1.4vh/1.4 Consolas,"Courier New",monospace;white-space:pre-wrap;word-break:break-all;-webkit-user-select:text;user-select:text}',
        '.ip-dialog textarea:focus{border-color:#ffb110aa}',
        '.ip-err{position:relative;margin-top:1.2vh;padding:1vh 1.4vh;background:#e25544;border:.19vh solid #ffffff1a;border-radius:.74vh;box-shadow:inset 0 .74vh 2.22vh 0 #ffffff40;color:#fff}',
        '.ip-err[hidden]{display:none}',
        '.ip-dactions{position:relative;display:flex;flex-wrap:wrap;gap:.74vh;margin-top:1.8vh}',
        '.ip-dactions .ip-btn{flex:1 1 auto}',
        // явный шрифт всем элементам: иначе движок игры рисует русский текст квадратами
        '#intPanel,#intPanel *,#intModal,#intModal *,#intAll,#intAll *,#intBrowserLabel{font-family:"Hassle Open Sans","Open Sans",Arial,sans-serif!important}',
        '#intPanel .ip-title,#intPanel .ip-card-name,#intModal .ip-title,#intAll .ip-title{font-family:"Hassle Open Sans Condensed","Arial Narrow",Arial,sans-serif!important}',
        '.ip-tools{display:flex;gap:.8vh;padding:0 2.22vh 1vh}',
        '.ip-tools .ip-btn{flex:1 1 0;min-height:3.7vh}',
        '#intAll{position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483500;display:none;align-items:center;justify-content:center;background:#010106cc;pointer-events:auto;color:#eeeee6;font-size:1.55vh;font-weight:600;line-height:1.25}',
        '#intAll *{box-sizing:border-box}',
        '#intAll.is-on{display:flex}',
        '.ia-box{display:flex;flex-direction:column;width:92vw;height:86vh;padding:2vh;background:#0c0a06f7;border:.1vh solid #eeeee633;border-radius:2.22vh}',
        '.ia-head{display:flex;align-items:center;gap:1vh;margin-bottom:1.2vh}',
        '#intAll .ip-title{font-size:2.3vh}',
        '#intAll .ip-chips{margin:1vh 0}',
        '.ia-grid{display:flex;flex-wrap:wrap;align-content:flex-start;flex:1 1 0;min-height:0;overflow-y:auto;overflow-x:hidden}',
        '.ia-grid::-webkit-scrollbar{width:.74vh}',
        '.ia-grid::-webkit-scrollbar-thumb{background:#eeeee655;border-radius:.37vh}',
        '.ia-item{display:flex;align-items:center;gap:.8vh;width:20%;height:3.6vh;padding:0 .6vh;border:.09vh solid transparent;border-radius:.74vh;cursor:pointer}',
        '.ia-item:hover{background:#eeeee61f}',
        '.ia-item.is-cur{background:#ffb11022;border-color:#ffb11066}',
        '.ia-grid .ip-empty{width:100%}'
    ].join('\n');

    function ensureStyle() {
        if (document.getElementById('intPanelStyle')) return;
        const st = document.createElement('style');
        st.id = 'intPanelStyle';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }

    // ───────────────────────── панель ─────────────────────────
    const ui = { root: null, modal: null, list: null, chips: null, card: null, stat: null, search: null, nav: null, banner: null, toast: null, all: null };

    function buildPanel() {
        if (ui.root) return;
        ensureStyle();
        const root = document.createElement('div');
        root.id = 'intPanel';
        root.innerHTML =
            '<div class="ip-surface">' +
              '<div class="ip-glow"></div><div class="ip-light"></div>' +
              '<div class="ip-head" data-drag>' +
                '<div class="ip-title">Интерфейсы<small id="ipVer">v3</small></div>' +
                '<div role="button" class="ip-ibtn" data-act="cursor" title="Курсор мыши (чтобы кликать по панели)">Мышь</div>' +
                '<div role="button" class="ip-ibtn" data-act="side" title="Сменить сторону">Бок</div>' +
                '<div role="button" class="ip-ibtn" data-act="compact" title="Свернуть / развернуть (чтобы видеть сам интерфейс)">Вид</div>' +
                '<div role="button" class="ip-ibtn" data-act="close" title="Закрыть панель (Alt+I)">X</div>' +
              '</div>' +
              '<div class="ip-tools">' +
                '<div role="button" class="ip-btn ip-btn_primary" data-act="all" title="Alt+L">Весь список</div>' +
                '<div role="button" class="ip-btn" data-act="find" title="Alt+S">Поиск</div>' +
              '</div>' +
              '<div class="ip-body">' +
                '<div class="ip-banner" id="ipBanner" hidden></div>' +
                '<div class="ip-statline"><span id="ipStat"></span><div role="button" class="ip-link" data-act="refresh">Обновить</div></div>' +
                '<div class="ip-statline"><div role="button" class="ip-link" data-act="seen">Отметить всё просмотренным</div><div role="button" class="ip-link" data-act="copylist">Копировать список</div></div>' +
                '<div class="ip-search"><input id="ipSearch" type="text" placeholder="Поиск: имя или № (Alt+S)" autocomplete="off" spellcheck="false"><span class="ip-clear" data-act="clear">X</span></div>' +
                '<div class="ip-chips" id="ipChips"></div>' +
                '<div class="ip-list" id="ipList"></div>' +
                '<div class="ip-card" id="ipCard"></div>' +
              '</div>' +
              '<div class="ip-nav">' +
                '<div role="button" class="ip-btn" data-act="prev" title="Предыдущий">Назад</div>' +
                '<div class="ip-navinfo" id="ipNav"></div>' +
                '<div role="button" class="ip-btn" data-act="next" title="Следующий">Далее</div>' +
              '</div>' +
              '<div class="ip-hint">Стрелки: листать · PgUp/PgDn ±10 · Home/End · Esc выход · Alt+I панель · Alt+L список · Alt+M мышь</div>' +
              '<div class="ip-toast" id="ipToast"></div>' +
            '</div>';
        document.body.appendChild(root);

        ui.root = root;
        ui.list = root.querySelector('#ipList');
        ui.chips = root.querySelector('#ipChips');
        ui.card = root.querySelector('#ipCard');
        ui.stat = root.querySelector('#ipStat');
        ui.search = root.querySelector('#ipSearch');
        ui.nav = root.querySelector('#ipNav');
        ui.banner = root.querySelector('#ipBanner');
        ui.toast = root.querySelector('#ipToast');

        if (OLD_HANDLER) {
            ui.banner.hidden = false;
            ui.banner.textContent = 'Найден другой обработчик листания (старый List.js?). Если стрелки срабатывают дважды — удалите из List.js блоки «СИСТЕМА ПРОЛИСТЫВАНИЯ» и «ОБРАБОТЧИК КЛАВИШ».';
        }

        root.addEventListener('click', onPanelClick);
        ui.search.addEventListener('input', function () { S.query = ui.search.value; renderList(); });
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            root.addEventListener(t, function (e) { if (e.target && e.target.matches && e.target.matches('input,textarea')) e.stopPropagation(); });
        });
        initDrag(root, root.querySelector('[data-drag]'));
        applyLayout();
    }

    function applyLayout() {
        if (!ui.root) return;
        ui.root.classList.toggle('is-left', S.side === 'left');
        ui.root.classList.toggle('is-compact', S.compact);
        const b = ui.root.querySelector('[data-act="compact"]');
        if (b) b.textContent = 'Вид';
        const cb = ui.root.querySelector('[data-act="cursor"]');
        if (cb) cb.classList.toggle('is-on', S.cursor);
        if (S.pos && typeof S.pos.x === 'number') {
            ui.root.style.left = S.pos.x + 'px'; ui.root.style.top = S.pos.y + 'px'; ui.root.style.right = 'auto';
            ui.root.style.maxHeight = 'calc(100vh - ' + S.pos.y + 'px - 1vh)';
        } else {
            ui.root.style.left = ''; ui.root.style.top = ''; ui.root.style.right = ''; ui.root.style.maxHeight = '';
        }
    }

    function initDrag(root, handle) {
        let drag = false, dx = 0, dy = 0;
        handle.addEventListener('pointerdown', function (e) {
            if (e.target.closest('[role="button"]')) return;
            drag = true;
            const r = root.getBoundingClientRect();
            dx = e.clientX - r.left; dy = e.clientY - r.top;
            try { handle.setPointerCapture(e.pointerId); } catch (err) {}
            e.preventDefault();
        });
        handle.addEventListener('pointermove', function (e) {
            if (!drag) return;
            const x = Math.max(0, Math.min(e.clientX - dx, window.innerWidth - 80));
            const y = Math.max(0, Math.min(e.clientY - dy, window.innerHeight - 60));
            S.pos = { x: Math.round(x), y: Math.round(y) };
            applyLayout();
        });
        const end = function () { if (!drag) return; drag = false; LS.set('pos', S.pos); };
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    }

    function setCursor(on) {
        S.cursor = !!on;
        try { window.setCursorStatus('IntPanel', S.cursor); } catch (e) {}
        applyLayout();
    }

    function showPanel(opts) {
        opts = opts || {};
        if (!document.body) { document.addEventListener('DOMContentLoaded', function () { showPanel(opts); }); return; }
        buildPanel();
        refresh(true);
        if (typeof opts.compact === 'boolean') { S.compact = opts.compact; applyLayout(); }
        clearTimeout(S.hideTimer);
        ui.root.style.display = 'flex';
        S.visible = true;
        window.intBrowserLabelHide();
        renderAll(true);
        requestAnimationFrame(function () { ui.root.classList.add('is-on'); });
        setCursor(S.wantCursor);
        keepCursorSoon();
        clearInterval(S.cursorTimer);
        S.cursorTimer = setInterval(function () { if (window.cursorStatus !== true) keepCursor(); }, 300);
        clearInterval(S.pollTimer);
        S.pollTimer = setInterval(tick, 1000);
    }

    function hidePanel() {
        if (!ui.root || !S.visible) return;
        S.visible = false;
        clearInterval(S.pollTimer);
        clearInterval(S.cursorTimer);
        closeAll();
        ui.root.classList.remove('is-on');
        S.hideTimer = setTimeout(function () { ui.root.style.display = 'none'; }, 220);
        closeModal();
        if (S.cursor) setCursor(false);
        if (S.typingFocus) { S.typingFocus = false; try { window.setInputFocus(false); } catch (e) {} }
        if (B.mode && B.current) floatLabel('[' + (B.index + 1) + '/' + B.list.length + '] ' + B.current, COLORS.idle, 0);
    }

    function togglePanel() { S.visible ? hidePanel() : showPanel(); }

    function tick() {
        if (!S.visible) return;
        refresh(false);
        updateDots();
    }

    // ───────────────────────── отрисовка ─────────────────────────
    function dotClass(name) {
        if (!S.registered.has(name)) return 'is-off';
        const m = S.meta[name];
        if (isOpen(name) && isMounted(name)) return 'is-open';
        if (m && m.state === 'fail') return 'is-fail';
        if (m && m.state === 'warn') return 'is-warn';
        return '';
    }
    function updateDots() {
        if (!ui.list) return;
        const rows = ui.list.querySelectorAll('.ip-row');
        for (let i = 0; i < rows.length; i++) {
            const d = rows[i].querySelector('.ip-dot');
            if (d) d.className = 'ip-dot ' + dotClass(rows[i].getAttribute('data-name'));
        }
        renderStat(); renderNav();
    }

    function matches(name, i, query, filter) {
        const q = (query === undefined ? S.query : query).trim().toLowerCase();
        if (q) {
            const low = name.toLowerCase();
            if (/^\d+$/.test(q)) { if (String(i + 1) !== q && low.indexOf(q) === -1) return false; }
            else if (low.indexOf(q) === -1) return false;
        }
        switch (filter === undefined ? S.filter : filter) {
            case 'new': return isNew(name);
            case 'fav': return S.fav.has(name);
            case 'open': return isOpen(name);
            case 'custom': return S.custom.has(name);
            case 'err': { const m = S.meta[name]; return !!m && (m.state === 'fail' || m.state === 'warn'); }
        }
        return true;
    }

    function counts() {
        const c = { all: S.names.length, new: 0, fav: 0, open: 0, custom: 0, err: 0 };
        S.names.forEach(function (n) {
            if (isNew(n)) c.new++;
            if (S.fav.has(n)) c.fav++;
            if (isOpen(n)) c.open++;
            if (S.custom.has(n)) c.custom++;
            const m = S.meta[n]; if (m && (m.state === 'fail' || m.state === 'warn')) c.err++;
        });
        return c;
    }

    function renderStat() {
        if (!ui.stat) return;
        const c = counts();
        ui.stat.innerHTML = 'В игре: <b>' + S.registered.size + '</b> · кастомных: <b>' + c.custom + '</b> · новых: <b>' + c.new + '</b>';
    }

    function renderChips() { ui.chips.innerHTML = chipsHtml(S.filter); }

    function chipsHtml(active) {
        const c = counts();
        const defs = [['all', 'Все'], ['new', 'Новые'], ['fav', 'Избр.'], ['open', 'Откр.'], ['custom', 'Кастом'], ['err', 'Ошибки']];
        return defs.map(function (d) {
            return '<div role="button" class="ip-chip' + (active === d[0] ? ' is-on' : '') + '" data-f="' + d[0] + '">' + d[1] + (d[0] === 'all' ? '' : '<b>' + c[d[0]] + '</b>') + '</div>';
        }).join('');
    }

    function renderList(scrollToSel) {
        if (!ui.list) return;
        const parts = [];
        let shown = 0;
        S.names.forEach(function (name, i) {
            if (!matches(name, i)) return;
            shown++;
            const fav = S.fav.has(name);
            parts.push(
                '<div class="ip-row' + (name === S.sel ? ' is-cur' : '') + '" data-name="' + esc(name) + '" data-i="' + i + '">' +
                  '<span class="ip-n">' + (i + 1) + '</span>' +
                  '<span class="ip-dot ' + dotClass(name) + '"></span>' +
                  '<span class="ip-name">' + esc(name) + '</span>' +
                  (isNew(name) ? '<span class="ip-tag ip-tag_new">new</span>' : '') +
                  (S.custom.has(name) ? '<span class="ip-tag ip-tag_custom">custom</span>' : '') +
                  (!S.registered.has(name) ? '<span class="ip-tag ip-tag_off">нет в App</span>' : '') +
                  '<span class="ip-star' + (fav ? ' is-on' : '') + '" data-star="' + esc(name) + '">' + (fav ? '*' : '+') + '</span>' +
                '</div>');
        });
        ui.list.innerHTML = parts.length ? parts.join('') : '<div class="ip-empty">Ничего не найдено</div>';
        renderChips();
        if (scrollToSel) scrollSelIntoView();
    }

    function scrollSelIntoView() {
        if (!ui.list || !S.sel) return;
        const rows = ui.list.querySelectorAll('.ip-row');
        for (let i = 0; i < rows.length; i++) {
            if (rows[i].getAttribute('data-name') === S.sel) { try { const x = rows[i], p = x.parentNode, r = x.getBoundingClientRect(), q = p.getBoundingClientRect(); if (r.top < q.top) p.scrollTop -= q.top - r.top; else if (r.bottom > q.bottom) p.scrollTop += r.bottom - q.bottom; } catch (err) {} break; }
        }
    }

    function markCurrentRow() {
        if (!ui.list) return;
        const rows = ui.list.querySelectorAll('.ip-row');
        for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('is-cur', rows[i].getAttribute('data-name') === S.sel);
    }

    const OPT_KEYS = [['hideHud', 'скрыть HUD'], ['hideChat', 'скрыть чат'], ['hud', 'hud']];

    function renderCard() {
        if (!ui.card) return;
        const name = S.sel;
        if (!name) {
            ui.card.innerHTML = '<div class="ip-card-stat" style="color:#eeeee699">Выберите интерфейс в списке или нажмите «Далее» — он откроется в игре.</div>';
            return;
        }
        const c = compOf(name);
        const o = (c && c.options) || {};
        const m = S.meta[name];
        const stat = m ? m.text : (isOpen(name) ? 'открыт' : 'закрыт');
        const state = m ? m.state : (isOpen(name) ? 'ok' : 'idle');
        const rest = Object.keys(o).filter(function (k) { return OPT_KEYS.every(function (p) { return p[0] !== k; }); });
        ui.card.innerHTML =
            '<div style="display:flex;align-items:center;gap:1vh">' +
              '<div class="ip-card-name" style="flex:1">' + esc(name) + '</div>' +
              '<span class="ip-star' + (S.fav.has(name) ? ' is-on' : '') + '" data-star="' + esc(name) + '" title="В избранное (Alt+F)">' + (S.fav.has(name) ? '*' : '+') + '</span>' +
            '</div>' +
            '<div class="ip-card-stat" style="color:' + COLORS[state] + '">' + esc(stat) + '</div>' +
            (c ? '<div class="ip-card-opts">' +
                OPT_KEYS.map(function (p) { return '<div role="button" class="ip-tg' + (o[p[0]] ? ' is-on' : '') + '" data-opt="' + p[0] + '">' + p[1] + '</div>'; }).join('') +
                (o.style ? '<span>style: ' + esc(o.style) + '</span>' : '') +
                (rest.length ? '<span>ещё: ' + esc(rest.join(', ')) + '</span>' : '') +
              '</div>' : '') +
            '<div class="ip-card-btns">' +
              '<div role="button" class="ip-btn ip-btn_primary" data-act="reopen">Открыть заново</div>' +
              '<div role="button" class="ip-btn ip-btn_danger" data-act="closecur">Закрыть</div>' +
              '<div role="button" class="ip-btn" data-act="params">Параметры…</div>' +
              '<div role="button" class="ip-btn" data-act="copycfg">Копировать конфиг</div>' +
            '</div>';
    }

    function renderNav() {
        if (!ui.nav) return;
        const name = B.mode ? B.current : S.sel;
        if (!name) { ui.nav.innerHTML = '<div class="ip-nav-name">— / —</div><div class="ip-nav-stat" style="color:#eeeee666">нажмите «Далее», чтобы начать просмотр</div>'; return; }
        const ix = S.names.indexOf(name) + 1;
        const m = S.meta[name];
        ui.nav.innerHTML = '<div class="ip-nav-name">[' + ix + '/' + S.names.length + '] ' + esc(name) + '</div>' +
            '<div class="ip-nav-stat" style="color:' + COLORS[m ? m.state : 'idle'] + '">' + esc(m ? m.text : (B.mode ? '' : 'просмотр выключен')) + '</div>';
    }

    function renderAll(scroll) {
        if (!ui.root) return;
        renderStat(); renderList(); renderCard(); renderNav();
        if (allOpen()) renderAllList();
        if (scroll) scrollSelIntoView();
    }

    function toast(text, state, ttl) {
        if (!ui.toast || !S.visible) { floatLabel(text, COLORS[state || 'idle'], ttl || 2500); return; }
        ui.toast.textContent = text;
        ui.toast.style.color = COLORS[state || 'idle'];
        ui.toast.classList.add('is-on');
        clearTimeout(S.toastTimer);
        S.toastTimer = setTimeout(function () { ui.toast.classList.remove('is-on'); }, ttl || 2500);
    }

    // ───────────────────────── действия ─────────────────────────
    function copyText(text, okMsg) {
        const done = function () { toast(okMsg || 'Скопировано', 'ok', 2000); };
        const fallback = function () {
            try {
                const ta = document.createElement('textarea');
                ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
                document.body.appendChild(ta); ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                ok ? done() : toast('Не удалось скопировать (текст в консоли F8)', 'warn', 3000);
                if (!ok) console.log(text);
            } catch (e) { console.log(text); toast('Не удалось скопировать (текст в консоли F8)', 'warn', 3000); }
        };
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
            else fallback();
        } catch (e) { fallback(); }
    }

    function toJs(v, ind) {
        ind = ind || '';
        if (v === null || typeof v !== 'object') return JSON.stringify(v);
        const keys = Object.keys(v);
        if (!keys.length) return Array.isArray(v) ? '[]' : '{}';
        if (Array.isArray(v)) return '[' + v.map(function (x) { return toJs(x, ind); }).join(', ') + ']';
        return '{ ' + keys.map(function (k) { return (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + toJs(v[k], ind); }).join(', ') + ' }';
    }
    function configSnippet(name) {
        const c = compOf(name) || {};
        const o = c.options || {};
        return name + ': { open: { status: false }, show: true, options: ' + toJs(o) + ' },';
    }

    function setOpt(name, key) {
        const c = compOf(name);
        if (!c) return;
        if (!c.options) c.options = {};
        if (S.origOpts[name] === undefined) S.origOpts[name] = JSON.stringify(c.options);
        if (c.options[key]) delete c.options[key]; else c.options[key] = true;
        renderCard();
        if (B.mode && B.current === name) { toast('Опции применены, открываю заново', 'idle', 1600); window.intBrowserGo(B.index, undefined, true); }
        else toast('Применится при следующем открытии', 'idle', 2000);
    }

    function toggleFav(name) {
        if (!name) return;
        if (S.fav.has(name)) S.fav.delete(name); else S.fav.add(name);
        LS.set('fav', Array.from(S.fav));
        renderAll();
    }

    function reopenCurrent() {
        const name = S.sel;
        if (!name) { toast('Сначала выберите интерфейс', 'warn', 2000); return; }
        if (!B.mode || B.current !== name) { goTo(name, undefined, true); return; }
        window.intBrowserGo(B.index, undefined, true);
    }

    function closeCurrent() {
        const name = S.sel;
        if (!name) return;
        try { window.closeInterface(name); } catch (e) { console.error(e); }
        window.blockInterfaces = false;
        if (S.meta[name]) S.meta[name] = { state: 'idle', text: 'закрыт' };
        if (B.current === name) B.current = null;
        keepCursorSoon();
        renderAll();
    }

    function onPanelClick(e) {
        const t = e.target;
        const star = t.closest('[data-star]');
        if (star) { toggleFav(star.getAttribute('data-star')); e.stopPropagation(); return; }
        const chip = t.closest('[data-f]');
        if (chip) { S.filter = chip.getAttribute('data-f'); renderList(); return; }
        const tg = t.closest('[data-opt]');
        if (tg) { setOpt(S.sel, tg.getAttribute('data-opt')); return; }
        const act = t.closest('[data-act]');
        if (act) { doAction(act.getAttribute('data-act')); return; }
        const row = t.closest('.ip-row');
        if (row) { S.sel = row.getAttribute('data-name'); markCurrentRow(); renderCard(); goTo(S.sel); }
    }

    function doAction(a) {
        switch (a) {
            case 'close': hidePanel(); break;
            case 'compact': S.compact = !S.compact; LS.set('compact', S.compact); applyLayout(); break;
            case 'side': S.side = S.side === 'left' ? 'right' : 'left'; S.pos = null; LS.set('side', S.side); LS.set('pos', null); applyLayout(); break;
            case 'cursor':
                S.wantCursor = !S.cursor; LS.set('cursor', S.wantCursor); setCursor(S.wantCursor);
                if (!S.wantCursor) toast('Мышь отдана игре. Вернуть: Alt+M', 'warn', 3500);
                break;
            case 'all': openAll(false); break;
            case 'find': openAll(true); break;
            case 'refresh': S.sig = ''; refresh(true); toast('Список перечитан: ' + S.names.length, 'ok', 1800); break;
            case 'seen': markSeen(); break;
            case 'copylist':
                copyText(S.names.map(function (n, i) { return (i + 1) + '. ' + n + (isNew(n) ? '  [NEW]' : ''); }).join('\n'), 'Список скопирован (' + S.names.length + ')');
                break;
            case 'clear': S.query = ''; ui.search.value = ''; renderList(); break;
            case 'prev': B.mode ? window.intBrowserGo(B.index - 1) : window.intBrowserStart(S.sel || undefined); break;
            case 'next': B.mode ? window.intBrowserGo(B.index + 1) : window.intBrowserStart(S.sel || undefined); break;
            case 'reopen': reopenCurrent(); break;
            case 'closecur': closeCurrent(); break;
            case 'params': openModal(S.sel); break;
            case 'copycfg': if (S.sel) copyText(configSnippet(S.sel), 'Конфиг скопирован'); break;
        }
    }

    // ───────────────────────── мышь: не даём ей пропадать ─────────────────────────
    function keepCursor() {
        if (!S.visible || !S.cursor) return;
        try { window.setCursorStatus('IntPanel', true); } catch (e) {}
    }
    // интерфейс может забрать курсор не сразу (mounted / анимация), поэтому повторяем
    function keepCursorSoon() { keepCursor(); setTimeout(keepCursor, 300); setTimeout(keepCursor, 900); }

    // ───────────────────────── весь список (большое окно с поиском) ─────────────────────────
    function allOpen() { return !!(ui.all && ui.all.classList.contains('is-on')); }

    function buildAll() {
        if (ui.all) return;
        ensureStyle();
        const a = document.createElement('div');
        a.id = 'intAll';
        a.innerHTML =
            '<div class="ia-box">' +
              '<div class="ia-head"><div class="ip-title" id="iaTitle">Все интерфейсы</div>' +
                '<div role="button" class="ip-btn" data-a="close">Закрыть</div></div>' +
              '<div class="ip-search"><input id="iaSearch" type="text" placeholder="Поиск: имя или номер. Enter - открыть первый" autocomplete="off" spellcheck="false"><span class="ip-clear" data-a="clear">X</span></div>' +
              '<div class="ip-chips" id="iaChips"></div>' +
              '<div class="ia-grid" id="iaGrid"></div>' +
            '</div>';
        document.body.appendChild(a);
        ui.all = a;
        const input = a.querySelector('#iaSearch');
        input.addEventListener('input', function () { S.allQuery = input.value; renderAllList(); });
        a.addEventListener('mousedown', function (e) { if (e.target === a) closeAll(); });
        a.addEventListener('click', function (e) {
            const t = e.target;
            const act = t.closest('[data-a]');
            if (act) {
                if (act.getAttribute('data-a') === 'close') closeAll();
                else { S.allQuery = ''; input.value = ''; renderAllList(); }
                return;
            }
            const chip = t.closest('[data-f]');
            if (chip) { S.allFilter = chip.getAttribute('data-f'); renderAllList(); return; }
            const item = t.closest('[data-name]');
            if (item) pick(item.getAttribute('data-name'));
        });
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            a.addEventListener(t, function (e) { e.stopPropagation(); });
        });
    }

    function renderAllList() {
        if (!ui.all) return;
        const parts = [];
        S.names.forEach(function (name, i) {
            if (!matches(name, i, S.allQuery, S.allFilter)) return;
            parts.push('<div class="ia-item' + (name === S.sel ? ' is-cur' : '') + '" data-name="' + esc(name) + '" title="' + esc(name) + '">' +
                '<span class="ip-n">' + (i + 1) + '</span><span class="ip-dot ' + dotClass(name) + '"></span>' +
                '<span class="ip-name">' + esc(name) + '</span></div>');
        });
        ui.all.querySelector('#iaGrid').innerHTML = parts.length ? parts.join('') : '<div class="ip-empty">Ничего не найдено</div>';
        ui.all.querySelector('#iaTitle').textContent = 'Все интерфейсы: ' + parts.length + ' из ' + S.names.length;
        ui.all.querySelector('#iaChips').innerHTML = chipsHtml(S.allFilter);
    }

    function openAll(focusSearch) {
        if (!S.visible) showPanel();
        buildAll();
        refresh(true);
        S.allQuery = ''; S.allFilter = 'all';
        const input = ui.all.querySelector('#iaSearch');
        input.value = '';
        ui.all.classList.add('is-on');
        renderAllList();
        setCursor(true);
        keepCursorSoon();
        const cur = ui.all.querySelector('.ia-item.is-cur');
        if (cur) { try { cur.scrollIntoView({ block: 'center' }); } catch (e) {} }
        if (focusSearch) setTimeout(function () { input.focus(); }, 30);
    }

    function closeAll() {
        if (!allOpen()) return;
        const ae = document.activeElement;
        if (ae && ui.all.contains(ae)) ae.blur();
        ui.all.classList.remove('is-on');
        if (S.visible) setCursor(S.wantCursor);
    }

    function pick(name) {
        closeAll();
        S.sel = name;
        renderAll(true);
        goTo(name);
    }

    // ───────────────────────── модальное окно параметров ─────────────────────────
    let modalName = null;

    function buildModal() {
        if (ui.modal) return;
        ensureStyle();
        const m = document.createElement('div');
        m.id = 'intModal';
        m.innerHTML =
            '<div class="ip-dialog">' +
              '<div class="ip-glow"></div><div class="ip-light"></div>' +
              '<div class="ip-title" id="imTitle">Параметры</div>' +
              '<div class="ip-dsub">Параметры открытия и опции интерфейса. Хранятся в этом клиенте.</div>' +
              '<div class="ip-label">Параметры открытия <small>— JSON (объект или массив), пусто = без параметров</small></div>' +
              '<textarea id="imParams" spellcheck="false" placeholder=\'["Заголовок", 1, true]\'></textarea>' +
              '<div class="ip-label">Опции интерфейса <small>— App.components[имя].options, до перезагрузки игры</small></div>' +
              '<textarea id="imOpts" spellcheck="false"></textarea>' +
              '<div class="ip-err" id="imErr" hidden></div>' +
              '<div class="ip-dactions">' +
                '<div role="button" class="ip-btn ip-btn_primary" data-m="apply">Сохранить и открыть</div>' +
                '<div role="button" class="ip-btn" data-m="save">Сохранить</div>' +
                '<div role="button" class="ip-btn" data-m="reset">Сбросить</div>' +
                '<div role="button" class="ip-btn" data-m="cancel">Отмена</div>' +
              '</div>' +
            '</div>';
        document.body.appendChild(m);
        ui.modal = m;
        m.addEventListener('mousedown', function (e) { if (e.target === m) closeModal(); });
        m.addEventListener('click', function (e) {
            const b = e.target.closest('[data-m]');
            if (b) modalAction(b.getAttribute('data-m'));
        });
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            m.addEventListener(t, function (e) {
                if (t === 'keydown' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { modalAction('apply'); }
                e.stopPropagation();
            });
        });
    }

    function openModal(name) {
        if (!name) { toast('Сначала выберите интерфейс', 'warn', 2000); return; }
        buildModal();
        modalName = name;
        const c = compOf(name);
        ui.modal.querySelector('#imTitle').textContent = name;
        ui.modal.querySelector('#imParams').value = S.params[name] || '';
        ui.modal.querySelector('#imOpts').value = c && c.options ? JSON.stringify(c.options, null, 2) : '{}';
        ui.modal.querySelector('#imErr').hidden = true;
        ui.modal.classList.add('is-on');
        setTimeout(function () { const p = ui.modal.querySelector('#imParams'); p.focus(); }, 30);
    }

    function closeModal() {
        if (!ui.modal || !ui.modal.classList.contains('is-on')) return;
        ui.modal.classList.remove('is-on');
        modalName = null;
        const ae = document.activeElement;
        if (ae && ae.blur) ae.blur();
    }

    function modalAction(a) {
        const name = modalName;
        if (!name) return;
        const err = ui.modal.querySelector('#imErr');
        const fail = function (t) { err.textContent = t; err.hidden = false; };
        err.hidden = true;
        if (a === 'cancel') { closeModal(); return; }
        const c = compOf(name);
        if (a === 'reset') {
            delete S.params[name]; LS.set('params', S.params);
            ui.modal.querySelector('#imParams').value = '';
            if (c && S.origOpts[name] !== undefined) {
                const orig = JSON.parse(S.origOpts[name]);
                Object.keys(c.options).forEach(function (k) { delete c.options[k]; });
                Object.assign(c.options, orig);
                ui.modal.querySelector('#imOpts').value = JSON.stringify(c.options, null, 2);
            }
            renderCard();
            return;
        }
        // save / apply
        const ptxt = ui.modal.querySelector('#imParams').value;
        try { parseParams(ptxt); } catch (e) { fail('Параметры открытия — не JSON: ' + e.message); return; }
        let opts = null;
        const otxt = ui.modal.querySelector('#imOpts').value.trim();
        if (otxt) {
            try { opts = JSON.parse(otxt); } catch (e) { fail('Опции — не JSON: ' + e.message); return; }
            if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) { fail('Опции должны быть объектом { ... }'); return; }
        }
        if (ptxt.trim()) S.params[name] = ptxt.trim(); else delete S.params[name];
        LS.set('params', S.params);
        if (c && opts) {
            if (!c.options) c.options = {};
            if (S.origOpts[name] === undefined) S.origOpts[name] = JSON.stringify(c.options);
            Object.keys(c.options).forEach(function (k) { delete c.options[k]; });
            Object.assign(c.options, opts);
        }
        closeModal();
        renderCard();
        if (a === 'apply') goTo(name, undefined, true);
        else toast('Сохранено', 'ok', 1500);
    }

    // ───────────────────────── клавиши ─────────────────────────
    function inOurInput(e) {
        const t = e.target;
        return !!(t && t.closest && t.closest('#intPanel input,#intPanel textarea,#intModal input,#intModal textarea,#intAll input'));
    }

    // Игре нужно знать, что мы печатаем: иначе WASD и прочее уйдёт в управление персонажем.
    document.addEventListener('focusin', function (e) {
        if (inOurInput(e)) { S.typingFocus = true; try { window.setInputFocus(true); } catch (err) {} }
    });
    document.addEventListener('focusout', function (e) {
        if (S.typingFocus && inOurInput(e)) { S.typingFocus = false; try { window.setInputFocus(false); } catch (err) {} }
    });

    window.addEventListener('keydown', function (e) {
        const code = e.code, kc = e.keyCode || e.which;
        const handled = function () { e.preventDefault(); e.stopImmediatePropagation(); };

        // Alt+I — показать/скрыть панель (работает всегда)
        if (e.altKey && !e.ctrlKey && !e.shiftKey && (code === 'KeyI' || kc === 73)) { handled(); togglePanel(); return; }

        // модальное окно: только Esc
        if (ui.modal && ui.modal.classList.contains('is-on')) {
            if (kc === 27) { handled(); closeModal(); }
            return;
        }

        // большое окно списка: Esc закрыть, Enter открыть первый
        if (allOpen()) {
            if (kc === 27) { handled(); closeAll(); }
            else if (kc === 13) { handled(); const f = ui.all.querySelector('.ia-item'); if (f) pick(f.getAttribute('data-name')); }
            return;
        }

        // Alt+L список · Alt+M вернуть мышь
        if (S.visible && e.altKey && !e.ctrlKey && !e.shiftKey) {
            if (code === 'KeyL' || kc === 76) { handled(); openAll(true); return; }
            if (code === 'KeyM' || kc === 77) { handled(); S.wantCursor = true; LS.set('cursor', true); setCursor(true); keepCursorSoon(); return; }
        }

        // Alt+S / Alt+F / Alt+R — когда панель открыта
        if (S.visible && e.altKey && !e.ctrlKey && !e.shiftKey) {
            if (code === 'KeyS' || kc === 83) { handled(); if (S.compact) { openAll(true); return; } ui.search.focus(); ui.search.select(); return; }
            if (code === 'KeyF' || kc === 70) { handled(); toggleFav(S.sel); return; }
            if (code === 'KeyR' || kc === 82) { handled(); reopenCurrent(); return; }
        }

        // печатаем в поле поиска
        if (inOurInput(e)) {
            if (kc === 27) { handled(); if (ui.search.value) { S.query = ''; ui.search.value = ''; renderList(); } else ui.search.blur(); }
            else if (kc === 13) { handled(); const first = ui.list.querySelector('.ip-row'); if (first) { S.sel = first.getAttribute('data-name'); renderCard(); markCurrentRow(); goTo(S.sel); ui.search.blur(); } }
            return;
        }
        if (window.inputFocus) return;   // игра печатает в чат и т.п.

        // листание
        if (B.mode) {
            let ok = true;
            switch (kc) {
                case 39: window.intBrowserGo(B.index + 1); break;                                   // →
                case 37: window.intBrowserGo(B.index - 1); break;                                   // ←
                case 34: window.intBrowserGo(Math.min(B.index + 10, B.list.length - 1)); break;    // PgDn
                case 33: window.intBrowserGo(Math.max(B.index - 10, 0)); break;                     // PgUp
                case 36: window.intBrowserGo(0); break;                                             // Home
                case 35: window.intBrowserGo(B.list.length - 1); break;                             // End
                case 27: window.intBrowserStop(); break;                                            // Esc
                default: ok = false;
            }
            if (ok) handled();
            return;
        }
        if (kc === 27 && S.visible) { handled(); hidePanel(); }
    }, true);

    // ───────────────────────── уведомления (совместимость с List.js) ─────────────────────────
    if (!window.resetScreenNotification) {
        window.resetScreenNotification = function () {
            try {
                if (window.getInterfaceStatus && window.getInterfaceStatus('ScreenNotification')) window.closeInterface('ScreenNotification');
                setTimeout(function () {
                    try { window.openInterface('ScreenNotification'); console.log('🔄 ScreenNotification перезапущен'); }
                    catch (err) { console.error('❌ Ошибка открытия ScreenNotification:', err); }
                }, 50);
            } catch (err) { console.error('❌ Ошибка перезапуска ScreenNotification:', err); }
        };
    }
    if (!window.safeNotification) {
        window.safeNotification = function (title, message, color, duration) {
            color = color || '00FFFF'; duration = duration || 3000;
            const payload = '[0, "' + title + '", "' + message + '", "' + color + '", ' + duration + ']';
            try {
                window.resetScreenNotification();
                setTimeout(function () {
                    try { window.interface('ScreenNotification').add(payload); }
                    catch (err) {
                        console.error('❌ Ошибка показа уведомления:', err);
                        setTimeout(function () { try { window.interface('ScreenNotification').add(payload); } catch (e) { console.error('❌ Повторная ошибка уведомления:', e); } }, 1000);
                    }
                }, 100);
            } catch (err) { console.error('❌ Критическая ошибка safeNotification:', err); }
        };
    }

    // ───────────────────────── команды чата ─────────────────────────
    //   /int [№|имя]        — панель (открыть/закрыть; с аргументом — сразу перейти к интерфейсу)
    //   /intbrowse [№|имя]  — режим просмотра, панель в свёрнутом виде (интерфейс виден целиком)
    //   /intgo <№|имя>, /intstop, /openint <№|имя> [json], /closeint <№|имя>, /listint, /resetnotif
    const previousSendChatInput = window.sendChatInput;

    window.__intChat = function (e) {
        const text = String(e).trim();
        const args = text.split(' ');
        const cmd = args[0];

        if (cmd === '/int') {
            if (args[1]) { showPanel({ compact: false }); window.intBrowserStart(args[1]); }
            else togglePanel();
            return;
        }
        if (cmd === '/intbrowse' || cmd === '/intview') {
            showPanel({ compact: true });
            window.intBrowserStart(args[1]);
            return;
        }
        if (cmd === '/intgo') {
            if (!B.mode) { window.intBrowserLabel('Сначала /intbrowse', '#f66', 3000); return; }
            const nm = window.intResolve(args[1], B.list);
            if (!nm) { window.intBrowserLabel('Не найден: ' + (args[1] || ''), '#f66', 3000); return; }
            window.intBrowserGo(B.list.indexOf(nm));
            return;
        }
        if (cmd === '/intstop') {
            if (!window.intBrowserStop()) console.log('ℹ️ Режим просмотра не активен');
            return;
        }
        if (cmd === '/resetnotif') {
            window.resetScreenNotification();
            setTimeout(function () { window.safeNotification('Тест уведомлений', 'ScreenNotification работает корректно!', '00FF00', 3000); }, 200);
            return;
        }
        if (cmd === '/openint' || cmd === '/closeint') {
            const opening = cmd === '/openint';
            const name = window.intResolve(args[1]);
            if (!args[1]) { window.intBrowserLabel('Использование: ' + cmd + ' <№ или название>' + (opening ? ' [json]' : ''), '#f66', 4000); return; }
            if (!name) { console.error('❌ Не найден: ' + args[1]); window.intBrowserLabel("Интерфейс '" + args[1] + "' не найден", '#f66', 4000); return; }
            if (opening) {
                let params;
                const m = text.match(/^\S+\s+\S+\s*([\s\S]*)$/);
                const rest = m ? m[1].trim() : '';
                if (rest) {
                    try { params = JSON.parse(rest); }
                    catch (err) { window.intBrowserLabel('Параметры не JSON: ' + err.message, '#f66', 4000); return; }
                }
                window.blockInterfaces = false;
                if (window.getInterfaceStatus(name)) { try { window.closeInterface(name); } catch (err) {} window.blockInterfaces = false; }
                Promise.resolve(window.openInterface(name, params)).then(function () {
                    console.log('✅ Открыт: ' + name);
                    window.intBrowserLabel('Открыт: ' + name, '#0f0', 2500);
                }, function (err) {
                    console.error('❌ ' + name + ':', err);
                    window.intBrowserLabel(name + ': ' + ((err && err.message) || err), '#f66', 4000);
                });
            } else {
                try { window.closeInterface(name); } catch (err) { console.error(err); }
                window.blockInterfaces = false;
                window.intBrowserLabel('Закрыт: ' + name, '#0f0', 2500);
            }
            return;
        }
        if (cmd === '/listint') {
            const list = window.intList();
            console.log('📋 Интерфейсы (' + list.length + '), как в игре:\n' + list.map(function (n, i) { return (i + 1) + '. ' + n; }).join('\n'));
            window.intBrowserLabel('Интерфейсов: ' + list.length + '. Список в консоли (F8)', '#0af', 4000);
            return;
        }
        if (typeof previousSendChatInput === 'function') return previousSendChatInput(e);
        window.App && window.App.developmentMode || (typeof engine !== 'undefined' && engine.trigger('SendChatInput', e));
    };
    window.sendChatInput = window.__intChat;

    // публичное API панели
    window.intPanel = {
        show: showPanel, hide: hidePanel, toggle: togglePanel,
        refresh: function () { S.sig = ''; return refresh(true); },
        markSeen: markSeen, state: S
    };

    // стартовое чтение: запомнить список (для меток NEW) и показать, сколько интерфейсов видим
    function boot() {
        try { refresh(true); } catch (e) { console.error('[IntBrowse] первичное чтение:', e); }
        console.log('✅ IntBrowse v3: интерфейсов в игре — ' + S.names.length + ' (кастомных: ' + S.custom.size + ', новых: ' + counts().new + ')');
        console.log('📋 Панель: Alt+I или /int · /intbrowse, /intgo, /intstop, /openint, /closeint, /listint, /resetnotif');
    }
    boot();
})();

  }
  // основные AHK (mvdF, fsb, fsin, gang) отдают сюда свою команду /int
  window.__intPanelCmd = function (e) {
    if (!window.__intBrowserV3) {
      var nick = null;
      try { nick = window.App.$store.getters['player/nickName']; } catch (err) {}
      if (!(window.AhkAccess && window.AhkAccess.has('int', nick))) {
        try { window.AhkNotify.add('[1, "/int", "Нет доступа", "FF3333", 5000]'); } catch (err) {}
        return;
      }
      load();
    }
    if (typeof window.__intChat === 'function') return window.__intChat(e);
    if (window.intPanel) window.intPanel.toggle();
  };

  var prev = window.sendChatInput;
  window.sendChatInput = function (e) {
    var cmd = String(e).trim().split(' ')[0];
    if ((cmd === '/int' || cmd === '/intbrowse' || cmd === '/intview') && !window.__intBrowserV3) {
      var nick = null;
      try { nick = window.App.$store.getters['player/nickName']; } catch (err) {}
      if (!(window.AhkAccess && window.AhkAccess.has('int', nick))) {
        try { window.AhkNotify.add('[1, "/intbrowse", "Нет доступа", "FF3333", 5000]'); } catch (err) {}
        return;
      }
      load();
      return window.__intChat(e);
    }
    if (typeof prev === 'function') return prev.apply(this, arguments);
    window.App && window.App.developmentMode || engine.trigger('SendChatInput', e);
  };
})();
// ==================== END ПАНЕЛЬ ИНТЕРФЕЙСОВ ====================
