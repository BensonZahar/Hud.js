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
