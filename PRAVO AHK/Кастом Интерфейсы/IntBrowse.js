// IntBrowse.js - просмотрщик интерфейсов по списку игры. Подключается в index.html после index.js (рядом с ahk.js). Не зависит от внутренних переменных index.js.

// ============================================
// 🎮 ПРОСМОТРЩИК ИНТЕРФЕЙСОВ (v2)
//    Идёт по списку игры КАК ЕСТЬ: Object.keys(window.App.components),
//    в том же порядке, без фильтров и без привязки к названиям.
//    Навигация по номеру: ← → (±1), PageUp/PageDown (±10), Home/End.
// ============================================

window.intBrowser = window.intBrowser || {
    mode: false,
    list: [],
    index: 0,
    current: null,   // имя интерфейса, который показан сейчас
    wasOpen: {},     // что было открыто ДО входа в режим (уведомления, Menu и т.д.) - такое не закрываем
    token: 0         // защита от гонок при быстром листании
};
// старые поля, на которые могут опираться другие скрипты
window.intBrowserMode = false;
window.intBrowserIndex = 0;
window.intBrowserList = [];

// ---------- подпись "[12/320] Name" поверх всего (чистый DOM, без Vue) ----------
(function () {
    const ID = 'intBrowserLabel';
    let hideTimer = null;

    function el() {
        let d = document.getElementById(ID);
        if (!d) {
            d = document.createElement('div');
            d.id = ID;
            d.style.cssText = [
                'position:fixed', 'top:8px', 'left:50%', 'transform:translateX(-50%)',
                'z-index:2147483647', 'pointer-events:none', 'padding:6px 14px',
                'border-radius:8px', 'background:rgba(0,0,0,.82)', 'color:#0ff',
                'font:600 14px/1.3 Arial,sans-serif', 'text-align:center',
                'max-width:90vw', 'white-space:pre-wrap', 'display:none'
            ].join(';');
            (document.body || document.documentElement).appendChild(d);
        }
        return d;
    }

    window.intBrowserLabel = function (text, color, ttl) {
        try {
            const d = el();
            d.textContent = text;
            d.style.color = color || '#0ff';
            d.style.display = 'block';
            clearTimeout(hideTimer);
            if (ttl) hideTimer = setTimeout(function () { d.style.display = 'none'; }, ttl);
        } catch (e) { console.log('[intBrowser]', text); }
    };
    window.intBrowserLabelHide = function () {
        try { clearTimeout(hideTimer); el().style.display = 'none'; } catch (e) {}
    };
})();

// ---------- вспомогательное ----------
window.intList = function () {
    return Object.keys(window.App.components);   // как есть, в порядке игры
};

// "5" -> пятый по списку (нумерация с 1); иначе имя (точное, затем без регистра)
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

function intSleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function intIsOpen(name) {
    try { return !!window.getInterfaceStatus(name); } catch (e) { return false; }
}
function intIsMounted(name) {
    try { return !!window.getInterface(name); } catch (e) { return false; }
}

// Демо-данные для интерфейсов-уведомлений: они открыты с самого старта и пусты,
// пока игра не пришлёт данные, поэтому "не открываются" визуально.
function intDemoData(name) {
    try {
        if (name === 'ScreenNotification') {
            window.interface('ScreenNotification').add('[0, "Просмотр интерфейсов", "Демо-уведомление", "00FFFF", 3000]');
            return 'демо-уведомление отправлено';
        }
    } catch (e) {
        console.error('[intBrowser] демо ' + name + ':', e);
    }
    return null;
}

// Показ одного интерфейса. Возвращает строку-статус.
async function intShow(name, params, token) {
    const B = window.intBrowser;
    window.blockInterfaces = false;   // иначе openInterface молча выходит

    // уже открыт (ScreenNotification, ToastNotifications, Menu, FullScreenPreloader ...)
    if (intIsOpen(name)) {
        const demo = intDemoData(name);
        return { ok: true, text: 'уже открыт игрой' + (demo ? ' - ' + demo : ''), color: '#9f9' };
    }

    try {
        await window.openInterface(name, params);
    } catch (err) {
        console.error('[intBrowser] openInterface(' + name + '):', err);
        return { ok: false, text: 'ошибка открытия: ' + (err && err.message || err), color: '#f66' };
    }
    if (token !== B.token) return null;

    // ленивый компонент может смонтироваться не сразу
    for (let i = 0; i < 20 && !intIsMounted(name); i++) {
        await intSleep(100);
        if (token !== B.token) return null;
    }

    if (!intIsOpen(name)) {
        return { ok: false, text: 'не открылся (игра отказала: нужны параметры или блокировка)', color: '#f66' };
    }
    if (!intIsMounted(name)) {
        return { ok: false, text: 'открыт, но компонент не смонтировался (нет файла/ошибка загрузки)', color: '#fa0' };
    }
    const demo = intDemoData(name);
    return { ok: true, text: 'открыт' + (demo ? ' - ' + demo : ''), color: '#0ff' };
}

// Закрыть то, что показали мы. То, что было открыто до просмотра, не трогаем.
function intLeave() {
    const B = window.intBrowser;
    const name = B.current;
    B.current = null;
    if (!name || B.wasOpen[name]) return;
    try { window.closeInterface(name); } catch (err) { console.error('[intBrowser] закрытие ' + name + ':', err); }
    window.blockInterfaces = false;
}

window.intBrowserGo = async function (index, params) {
    const B = window.intBrowser;
    if (!B.mode || !B.list.length) return;

    const n = B.list.length;
    index = ((index % n) + n) % n;

    intLeave();
    const token = ++B.token;
    B.index = index;
    window.intBrowserIndex = index;

    const name = B.list[index];
    B.current = name;
    const head = '[' + (index + 1) + '/' + n + '] ' + name;
    window.intBrowserLabel(head + '\n...', '#0ff');

    const res = await intShow(name, params, token);
    if (!res || token !== B.token) return;   // уже листнули дальше

    console.log('[intBrowser] ' + head + ' - ' + res.text);
    window.intBrowserLabel(head + '\n' + res.text, res.color);
};

window.switchInterface = function (direction) {
    const B = window.intBrowser;
    if (!B.mode) return;
    const step = typeof direction === 'number' ? direction : (direction === 'prev' ? -1 : 1);
    return window.intBrowserGo(B.index + step);
};

window.intBrowserStart = function (startArg) {
    const B = window.intBrowser;
    if (B.mode) intLeave();

    B.list = window.intList();
    window.intBrowserList = B.list;
    if (!B.list.length) { window.intBrowserLabel('Список интерфейсов пуст', '#f66', 3000); return; }

    // запоминаем, что уже было открыто до просмотра
    B.wasOpen = {};
    B.list.forEach(function (nm) { if (intIsOpen(nm)) B.wasOpen[nm] = true; });

    let start = 0;
    if (startArg) {
        const nm = window.intResolve(startArg, B.list);
        if (nm) start = B.list.indexOf(nm);
    }

    B.mode = true;
    window.intBrowserMode = true;
    console.log('[intBrowser] режим просмотра: ' + B.list.length + ' интерфейсов. ← → PgUp PgDn Home End, ESC - выход');
    return window.intBrowserGo(start);
};

window.intBrowserStop = function () {
    const B = window.intBrowser;
    if (!B.mode) return false;
    B.token++;
    intLeave();
    B.mode = false;
    window.intBrowserMode = false;
    window.intBrowserLabel('Режим просмотра выключен', '#fa0', 2500);
    console.log('[intBrowser] режим просмотра выключен');
    return true;
};

// ============================================
// 🔧 ОБРАБОТЧИК КЛАВИШ
// ============================================

if (!window.intBrowserKeyHandlerV2) {
    const previousOnKeyDown = window.onkeydown;

    window.onkeydown = function (e) {
        const B = window.intBrowser;
        const keyCode = e.keyCode || e.which;

        if (B && B.mode && !window.inputFocus) {
            let handled = true;
            switch (keyCode) {
                case 39: window.intBrowserGo(B.index + 1); break;            // →
                case 37: window.intBrowserGo(B.index - 1); break;            // ←
                case 34: window.intBrowserGo(Math.min(B.index + 10, B.list.length - 1)); break; // PgDn
                case 33: window.intBrowserGo(Math.max(B.index - 10, 0)); break;                 // PgUp
                case 36: window.intBrowserGo(0); break;                      // Home
                case 35: window.intBrowserGo(B.list.length - 1); break;      // End
                case 27: window.intBrowserStop(); break;                     // ESC
                default: handled = false;
            }
            if (handled) {
                if (e.preventDefault) e.preventDefault();
                return false;
            }
        }

        if (previousOnKeyDown) {
            return previousOnKeyDown.call(this, e);
        }
    };

    window.intBrowserKeyHandlerV2 = true;
    window.intBrowserKeyHandlerInstalled = true;
    console.log('⌨️  Обработчик клавиш просмотрщика установлен');
}

// ============================================
// 🔧 ФУНКЦИЯ ПЕРЕЗАПУСКА SCREENNOTIFICATION
// ============================================

if (!window.resetScreenNotification) {
    window.resetScreenNotification = function() {
        try {
            if (window.getInterfaceStatus && window.getInterfaceStatus('ScreenNotification')) {
                window.closeInterface('ScreenNotification');
            }
            
            setTimeout(() => {
                try {
                    window.openInterface('ScreenNotification');
                    console.log('🔄 ScreenNotification перезапущен');
                } catch (err) {
                    console.error('❌ Ошибка открытия ScreenNotification:', err);
                }
            }, 50);
        } catch (err) {
            console.error('❌ Ошибка перезапуска ScreenNotification:', err);
        }
    };
}

if (!window.safeNotification) {
    window.safeNotification = function(title, message, color = "00FFFF", duration = 3000) {
        try {
            window.resetScreenNotification();
            
            setTimeout(() => {
                try {
                    window.interface('ScreenNotification').add(
                        `[0, "${title}", "${message}", "${color}", ${duration}]`
                    );
                } catch (err) {
                    console.error('❌ Ошибка показа уведомления:', err);
                    setTimeout(() => {
                        try {
                            window.interface('ScreenNotification').add(
                                `[0, "${title}", "${message}", "${color}", ${duration}]`
                            );
                        } catch (e) {
                            console.error('❌ Повторная ошибка уведомления:', e);
                        }
                    }, 1000);
                }
            }, 100);
        } catch (err) {
            console.error('❌ Критическая ошибка safeNotification:', err);
        }
    };
}

// ============================================
// 🎮 КОМАНДЫ ДЛЯ УПРАВЛЕНИЯ ИНТЕРФЕЙСАМИ
//   /intbrowse [№|имя]   - режим просмотра по списку игры (← → PgUp PgDn Home End, ESC)
//   /intgo <№|имя>       - прыжок на интерфейс в режиме просмотра
//   /intstop             - выйти из режима просмотра
//   /openint <№|имя> [json-параметры]
//   /closeint <№|имя>
//   /listint             - весь список с номерами (консоль F8)
//   /resetnotif          - перезапуск ScreenNotification
// ============================================

const previousSendChatInput = window.sendChatInputCustom || window.sendChatInput;

window.sendChatInputCustom = function (e) {
    const text = String(e).trim();
    const args = text.split(" ");
    const cmd = args[0];

    if (cmd === "/intbrowse" || cmd === "/intview") {
        window.intBrowserStart(args[1]);
        return;
    }

    if (cmd === "/intgo") {
        const B = window.intBrowser;
        if (!B.mode) { window.intBrowserLabel('Сначала /intbrowse', '#f66', 3000); return; }
        const nm = window.intResolve(args[1], B.list);
        if (!nm) { window.intBrowserLabel('Не найден: ' + (args[1] || ''), '#f66', 3000); return; }
        window.intBrowserGo(B.list.indexOf(nm));
        return;
    }

    if (cmd === "/intstop") {
        if (!window.intBrowserStop()) console.log('ℹ️ Режим просмотра не активен');
        return;
    }

    if (cmd === "/resetnotif") {
        window.resetScreenNotification();
        console.log('🔄 ScreenNotification перезапущен вручную');
        setTimeout(function () {
            if (window.safeNotification) {
                window.safeNotification("Тест уведомлений", "ScreenNotification работает корректно!", "00FF00", 3000);
            }
        }, 200);
        return;
    }

    if (cmd === "/openint" || cmd === "/closeint") {
        const opening = cmd === "/openint";
        const name = window.intResolve(args[1]);

        if (!args[1]) {
            window.intBrowserLabel('Использование: ' + cmd + ' <№ или название>' + (opening ? ' [json]' : ''), '#f66', 4000);
            return;
        }
        if (!name) {
            console.error('❌ Не найден: ' + args[1]);
            window.intBrowserLabel("Интерфейс '" + args[1] + "' не найден", '#f66', 4000);
            return;
        }

        if (opening) {
            let params;
            const m = text.match(/^\S+\s+\S+\s*([\s\S]*)$/);
            const rest = m ? m[1].trim() : '';
            if (rest) {
                try { params = JSON.parse(rest); }
                catch (err) { window.intBrowserLabel('Параметры не JSON: ' + err.message, '#f66', 4000); return; }
            }
            window.blockInterfaces = false;
            if (window.getInterfaceStatus(name)) {
                // уже открыт (уведомления и т.п.): открыть повторно нельзя, закрываем и открываем заново
                try { window.closeInterface(name); } catch (err) {}
                window.blockInterfaces = false;
            }
            Promise.resolve(window.openInterface(name, params)).then(function () {
                console.log('✅ Открыт: ' + name);
                window.intBrowserLabel("Открыт: " + name, '#0f0', 2500);
            }, function (err) {
                console.error('❌ ' + name + ':', err);
                window.intBrowserLabel(name + ': ' + (err && err.message || err), '#f66', 4000);
            });
        } else {
            try { window.closeInterface(name); } catch (err) { console.error(err); }
            window.blockInterfaces = false;
            console.log('✅ Закрыт: ' + name);
            window.intBrowserLabel("Закрыт: " + name, '#0f0', 2500);
        }
        return;
    }

    if (cmd === "/listint") {
        const list = window.intList();
        console.log('📋 Интерфейсы (' + list.length + '), как в игре:\n' +
            list.map(function (n, i) { return (i + 1) + '. ' + n; }).join('\n'));
        window.intBrowserLabel('Интерфейсов: ' + list.length + '. Список в консоли (F8)', '#0af', 4000);
        return;
    }

    if (typeof previousSendChatInput === 'function') {
        return previousSendChatInput(e);
    } else {
        window.App.developmentMode || engine.trigger("SendChatInput", e);
    }
};

window.sendChatInput = window.sendChatInputCustom;

console.log('✅ Загрузчик интерфейсов полностью загружен');
console.log('📦 Кастомные интерфейсы: Theory2, CustomInterface1, MyAwesomeUI');
console.log('📋 Команды: /intbrowse [№], /intgo, /intstop, /openint, /closeint, /listint, /resetnotif');
console.log('⌨️  ← → PgUp PgDn Home End для переключения, ESC для выхода');
