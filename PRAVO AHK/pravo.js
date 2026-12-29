// ⚠️ ЧТО ЭТО ЗА ФАЙЛ pravo.js — ПОМОЩНИК ДЛЯ ТЕСТИРОВАНИЯ ПРАВО И ФУНКЦИЙ ДЛЯ РАЗРАБОТЧИКОВ ИГРЫ.

// ПРОВЕРКА НИКА Добавляй/убирай ники здесь.
// ═══════════ AhkNotify: уведомления АХК на родном тосте игры (заменяет ZkmScreenNotification) ═══════════
// AhkNotify — уведомления АХК на РОДНОМ тосте игры (window.pushToast), позиция: слева снизу.
//
// Родные ToastNotifications (js/css игры) НЕ меняются. Здесь только:
//   • тонкая обёртка над window.pushToast с тем же API, что был у старого Zkm-уведомления
//     (add / hideAll / addTimer / updateTimer / hideTimer / hideAllTimers /
//      addOfferChoice / highlightOfferChoice / resolveOfferChoice / hideOfferChoice / hideAllOffers),
//   • карточки-таймеры из разметки/классов самого родного тоста (у него таймера нет; InformationTimer один на всех, а таймеры АХК
//     бывают одновременно: отслеживание + КД /setmark + КД штрафа + «Вышел из игры»),
//   • «оффер» (проверка документов / цитирование): тост с подсказкой «Alt ×1 — отмена, Alt ×2 — подтвердить»;
//     сама Alt-логика живёт в скрипте АХК, здесь только таймаут и колбэк onFinish(id, 'yes'|'no'|'expire').
//
// Тип тоста выбирается по цвету-акценту из payload:
//   красный → failure, зелёный → success, оранжевый/золотой → warning, остальное (синий, серый) → info.
//
// Родной тост нельзя убрать по одному — только clearToasts() (стирает и тосты самой игры),
// поэтому hideAll() по умолчанию ничего не стирает: тосты уходят сами по таймеру,
// третий вытесняет самый старый.
;(function () {
    if (window.AhkNotify) return;   // уже определён другим скриптом АХК — не дублируем
    'use strict';

    /* ═════════════════════════ НАСТРОЙКИ ═════════════════════════ */
    // Позиция родного тоста: 0 TOP_LEFT, 1 TOP_CENTER, 2 TOP_RIGHT, 3 BOTTOM_LEFT, 4 BOTTOM_CENTER, 5 BOTTOM_RIGHT.
    // Позиции из payload ([0|1|2, ...]) игнорируются — все уведомления слева снизу.
    var TOAST_POS = 3;

    // Карточки-таймеры стоят над колонкой тостов (левый край ≈ левый край родного тоста, 7vw на 16:9),
    // низ = верх колонки тостов (12.59vh + отступ 1.48vh) + небольшой зазор.
    // Позиция в vh по обеим осям (так привязаны HUD-интерфейсы игры: InformationTimer left:35vh, ScreenNotification left:4.26vh),
    // плюс --special-offset (безопасная зона на телефонах с вырезом). 12.44vh ≈ прежние 7vw на экране 16:9.
    var TIMER_LEFT_VH   = 0;
    var TIMER_BOTTOM_VH = 32.56;

    // Обычные тосты ставятся в ТУ ЖЕ точку, что и таймеры (TIMER_LEFT_VH / TIMER_BOTTOM_VH, их двигает /tpos):
    // левый край = left, ВЕРХ тоста = верх карточки-таймера. TOAST_H_VH — высота родного тоста (≈ карточки таймера),
    // если тост сидит чуть выше/ниже таймера — поправьте на 0.2–0.5.
    var TOAST_H_VH = 4.08;

    // hideAll() стирает тосты (в т.ч. игровые), если наш тост ещё на экране.
    var HIDE_ALL_CLEARS = false;

    // Когда оффер закрыт (Alt×2 / Alt×1 / отмена снаружи) — стереть его тост, чтобы подсказка не висела.
    var CLEAR_ON_OFFER_END = true;

    /* ═════════════════════════ СЛУЖЕБНОЕ ═════════════════════════ */
    var T_INFO = 0, T_SUCCESS = 1, T_FAILURE = 2, T_WARNING = 3;

    var last = 0;                 // счётчик id (общий для таймеров и офферов)
    var ownToastUntil = 0;        // до какого момента наш тост ещё на экране
    var warnedNoToast = false;

    /* Убираем мусор: цвет-теги {RRGGBB}, <br> → " · ", любые HTML-теги, &nbsp; */
    function strip(s) {
        return String(s == null ? '' : s)
            .replace(/\{[0-9A-Fa-f]{6}\}/g, '')
            .replace(/<br\s*\/?>/gi, ' · ')
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function parse(payload) {
        try { return typeof payload === 'string' ? JSON.parse(payload) : payload; }
        catch (e) { console.error('[AhkNotify] payload не разобран:', e && e.message, payload); return null; }
    }

    /* Цвет-акцент → '#rrggbb' + hue/saturation */
    function normHex(hex) {
        var h = String(hex == null ? '' : hex).replace(/^#/, '');
        if (!/^[0-9a-fA-F]{1,6}$/.test(h)) return '#f9b701';
        while (h.length < 6) h = '0' + h;
        return '#' + h.toLowerCase();
    }
    function hsv(hex) {
        var h = hex.replace('#', '');
        var r = parseInt(h.substr(0, 2), 16) / 255,
            g = parseInt(h.substr(2, 2), 16) / 255,
            b = parseInt(h.substr(4, 2), 16) / 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, hue = 0;
        if (d > 0) {
            if (mx === r) hue = ((g - b) / d) % 6;
            else if (mx === g) hue = (b - r) / d + 2;
            else hue = (r - g) / d + 4;
            hue *= 60; if (hue < 0) hue += 360;
        }
        return { h: hue, s: mx === 0 ? 0 : d / mx, v: mx };
    }
    function toastType(hex) {
        var c = hsv(normHex(hex));
        if (c.s < 0.35 || c.v < 0.35) return T_INFO;        // серый / тёмный
        if (c.h < 14 || c.h >= 345) return T_FAILURE;        // красный
        if (c.h < 70) return T_WARNING;                      // оранжевый / золотой
        if (c.h < 170) return T_SUCCESS;                     // зелёный
        return T_INFO;                                       // голубой / синий / фиолетовый
    }

    /* Родной тост «снизу слева» стоит по CSS (left:7vw; bottom:12.59vh). CUSTOM-позиция центрирует колонку по центру,
       и левый край гуляет от длины текста — поэтому вместо неё временно подменяем CSS колонки .toast-stack_bottom-left:
       левый край = TIMER_LEFT_VH, верх тоста = верх карточки-таймера. Стиль живёт, пока на экране наш тост (+3 с на анимацию ухода). */
    var toastStyleEl = null, toastStyleTimer = null, toastStyleUntil = 0;
    function applyToastPos(ms) {
        try {
            var bottom = TIMER_BOTTOM_VH + TOAST_H_VH - 1.48;      // 1.48vh — высота .toast-wrapper; тост растёт вниз от его верха
            var css = '.toast-stack_bottom-left{left:calc(' + (Math.round(TIMER_LEFT_VH * 100) / 100) + 'vh + var(--special-offset, 0vw)) !important;' +
                      'bottom:' + (Math.round(bottom * 100) / 100) + 'vh !important;right:auto !important;top:auto !important;}';
            if (!toastStyleEl || !toastStyleEl.parentNode) {
                toastStyleEl = document.createElement('style');
                toastStyleEl.id = 'ahk-toast-pos';
                (document.head || document.documentElement).appendChild(toastStyleEl);
            }
            toastStyleEl.textContent = css;
            toastStyleUntil = Math.max(toastStyleUntil, Date.now() + ms + 3000);
            clearTimeout(toastStyleTimer);
            toastStyleTimer = setTimeout(function () {
                try { if (toastStyleEl && toastStyleEl.parentNode) toastStyleEl.parentNode.removeChild(toastStyleEl); } catch (e) {}
                toastStyleEl = null;
            }, Math.max(0, toastStyleUntil - Date.now()));
        } catch (e) { console.error('[AhkNotify] applyToastPos:', e); }
    }

    function pushNative(text, type, ms) {
        ms = Number(ms) || 4000;
        if (typeof window.pushToast === 'function') {
            applyToastPos(ms);
            // [isHud=false (поверх всего), text, type, ms, position, [vw, vh] (нужно всегда, даже если не CUSTOM)]
            window.pushToast([false, text, type, ms, TOAST_POS, [0, 0]]);
            ownToastUntil = Math.max(ownToastUntil, Date.now() + ms);
            return true;
        }
        if (!warnedNoToast) { warnedNoToast = true; console.warn('[AhkNotify] window.pushToast недоступен — уведомления не показываются'); }
        return false;
    }

    function clearOwnToasts() {
        if (Date.now() < ownToastUntil && typeof window.clearToasts === 'function') {
            try { window.clearToasts(); } catch (e) {}
            ownToastUntil = 0;
        }
    }

    function joinText(title, text) {
        title = strip(title); text = strip(text);
        return (title && text) ? (title + ' — ' + text) : (title || text);
    }

    /* ═══════════════ КАРТОЧКИ-ТАЙМЕРЫ ═══════════════
       Карточка собирается из ТОЙ ЖЕ разметки и классов, что у родного тоста (MainNotification):
       main-notification / __body / __icon / __text … — стили, иконка, цвета и шрифт приходят из CSS игры,
       мы ничего не рисуем сами. Единственное, что добавлено, — обратный отсчёт в тексте.
       Запасной вариант (если CSS родного тоста на странице не найден): карточка с inline-стилями. */
    var timers = {};      // id → { card, iv, remaining, total }
    var stackEl = null;
    var scopeAttr = null; // data-v-xxxxxxxx — scoped-атрибут стилей MainNotification (хэш меняется между сборками игры)

    function isMobile() { try { return !!(window.App && window.App.isMobile); } catch (e) { return false; } }

    function fmt(s) {
        if (s < 0) s = 0;
        if (typeof window.getTimeFormatSeconds === 'function') {
            try { return window.getTimeFormatSeconds(s, true); } catch (e) {}
        }
        var m = Math.floor(s / 60), ss = s % 60;
        return (m > 0 ? String(m) + ':' : '') + (ss < 10 ? '0' : '') + ss;
    }

    /* Проверка по ФАКТУ: создаём скрытый «родной» элемент с этим scoped-атрибутом и смотрим, применились ли
       стили MainNotification (размер шрифта 1.3vh на ПК / 2.41vh на мобиле). Так работает и когда CSS игры
       лежит на другом домене и таблицы стилей недоступны для чтения. */
    var probeInfo = '';
    function cssApplies(scope) {
        var p = null;
        try {
            p = document.createElement('div');
            p.className = 'main-notification__text';
            p.setAttribute(scope, '');
            p.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;';
            document.body.appendChild(p);
            var fsRaw = window.getComputedStyle(p).fontSize;
            var fsPx = parseFloat(fsRaw);
            var h = window.innerHeight || 0;
            probeInfo = 'fontSize=' + fsRaw + ', innerHeight=' + h;
            return !!h && (Math.abs(fsPx - h * 0.013) < 0.6 || Math.abs(fsPx - h * 0.0241) < 0.6);
        } catch (e) {
            return false;
        } finally {
            try { if (p) p.remove(); } catch (e2) {}
        }
    }

    /* Кандидаты scoped-атрибута: живой родной тост на экране → таблицы стилей → хэш из сборки игры,
       с которой писался скрипт (data-v-8ec9fd4e). Берём первый, который реально стилизует элемент. */
    function candidateScopes() {
        var c = [];
        function add(x) { if (x && c.indexOf(x) < 0) c.push(x); }
        add(foundScope);
        try {
            var el = document.querySelector('.main-notification__body');
            if (el && el.attributes) {
                for (var i = 0; i < el.attributes.length; i++) {
                    if (/^data-v-[0-9a-f]+$/.test(el.attributes[i].name)) add(el.attributes[i].name);
                }
            }
        } catch (e) {}
        try {
            var sheets = document.styleSheets || [];
            for (var si = 0; si < sheets.length; si++) {
                var rules; try { rules = sheets[si].cssRules; } catch (e) { continue; }
                if (!rules) continue;
                for (var ri = 0; ri < rules.length; ri++) {
                    var m = /\.main-notification__body\[(data-v-[0-9a-f]+)\]/.exec(rules[ri].selectorText || '');
                    if (m) add(m[1]);
                }
            }
        } catch (e) {}
        add('data-v-8ec9fd4e');
        return c;
    }

    /* Берём scoped-хэш из самого MainNotification.css, который загрузила игра (link / resource timing).
       Так работаем с ОРИГИНАЛЬНЫМ CSS и не зависим от хэша конкретной сборки. */
    var foundScope = null, discoverTries = 0, discoverIv = null, lastDiag = '';
    function discoverScope() {
        if (foundScope) return;
        var urls = [];
        function add(u) { if (u && /MainNotification[^\/?#]*\.css/i.test(u) && urls.indexOf(u) < 0) urls.push(u); }
        try { var ls = document.querySelectorAll('link[href]'); for (var i = 0; i < ls.length; i++) add(ls[i].href); } catch (e) {}
        try { var es = performance.getEntriesByType('resource'); for (var j = 0; j < es.length; j++) add(es[j].name); } catch (e) {}
        lastDiag = 'css-урлов: ' + urls.length + (urls[0] ? ' (' + urls[0] + ')' : '');
        if (!urls.length) return;
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', urls[0], true);
            xhr.onload = function () {
                var m = /\.main-notification__body\[(data-v-[0-9a-f]+)\]/.exec(xhr.responseText || '');
                if (m) {
                    foundScope = m[1];
                    if (discoverIv) { clearInterval(discoverIv); discoverIv = null; }
                    console.log('[AhkNotify] хэш родного CSS найден в ' + urls[0] + ': ' + foundScope);
                } else { lastDiag += ', хэш в файле не найден (status ' + xhr.status + ')'; }
            };
            xhr.onerror = function () { lastDiag += ', XHR не удался'; };
            xhr.send();
        } catch (e) { lastDiag += ', ' + (e && e.message); }
    }
    function startDiscover() {
        discoverScope();
        if (discoverIv || foundScope) return;
        discoverIv = setInterval(function () {
            if (foundScope || ++discoverTries > 20) { clearInterval(discoverIv); discoverIv = null; return; }
            discoverScope();
        }, 2000);
    }
    setTimeout(startDiscover, 1500);

    var loggedMode = false;
    function findScope() {
        if (scopeAttr) return scopeAttr;          // уже проверенный
        if (foundScope) {                          // хэш прочитан из загруженного игрой MainNotification.css — проба не нужна
            scopeAttr = foundScope;
            if (!loggedMode) { loggedMode = true; console.log('[AhkNotify] карточки таймеров: РОДНОЙ стиль тоста (' + scopeAttr + ', хэш из css игры; проба: ' + (probeInfo || 'не делалась') + ')'); }
            return scopeAttr;
        }
        var cands = candidateScopes();
        for (var i = 0; i < cands.length; i++) {
            if (cssApplies(cands[i])) {
                scopeAttr = cands[i];
                if (!loggedMode) { loggedMode = true; console.log('[AhkNotify] карточки таймеров: РОДНОЙ стиль тоста (' + scopeAttr + ')'); }
                return scopeAttr;
            }
        }
        if (!loggedMode) {
            loggedMode = true;
            console.warn('[AhkNotify] CSS родного тоста не применился (проверено: ' + cands.join(', ') + '; ' + (lastDiag || 'поиск CSS ещё не шёл') + '; проба: ' + probeInfo + ', стилей на странице: ' + (document.styleSheets ? document.styleSheets.length : '?') + ') — карточки таймеров в запасном виде');
            startDiscover();
        }
        return null;                               // не кэшируем: в следующий раз проверим заново
    }

    var TYPE_CLS = ['info', 'success', 'failure', 'warning'];   // индексы совпадают с T_INFO..T_WARNING

    function ensureStack() {
        if (stackEl && stackEl.parentNode) return stackEl;
        stackEl = document.createElement('div');
        stackEl.style.cssText =
            'position:fixed;z-index:1100;pointer-events:none;' +
            'left:calc(' + TIMER_LEFT_VH + 'vh + var(--special-offset, 0vw));bottom:' + TIMER_BOTTOM_VH + 'vh;' +
            'display:flex;flex-direction:column-reverse;align-items:flex-start;gap:1.48vh;';
        document.body.appendChild(stackEl);
        return stackEl;
    }

    /* Единый интерфейс карточки: paint(title, label, accent) и render(remaining, total) */
    function buildNativeCard(scope) {
        function n(cls) { var e = document.createElement('div'); e.className = cls; e.setAttribute(scope, ''); return e; }
        var root = n('main-notification main-notification_info');
        root.appendChild(n('main-notification__shadows'));
        var body = n('main-notification__body');
        var bg = n('main-notification__inner-bg'); bg.appendChild(n('main-notification__inner-bg-border'));
        var lw = n('main-notification__light-wrapper'); lw.appendChild(n('main-notification__light'));
        var icon = n('main-notification__icon');
        var text = n('main-notification__text');
        text.style.whiteSpace = 'nowrap';
        var pat = n('main-notification__pattern'); pat.appendChild(n('main-notification__pattern-content'));
        body.appendChild(bg); body.appendChild(lw); body.appendChild(icon); body.appendChild(text); body.appendChild(pat);
        root.appendChild(body);
        // вход/выход — как у родного (notification-slide-bottom): прозрачность + сдвиг на 4vh за 0.5с
        root.style.cssText = 'opacity:0;transform:translateY(-4vh);transition:transform .5s ease,opacity .5s ease;';
        var st = { title: '', label: '', time: '' };
        function refresh() {
            text.textContent = st.title + (st.label ? ' — ' + st.label : '') + (st.time ? ' ' + st.time : '');
        }
        return {
            el: root, native: true, textEl: text, extraVh: 5.09,   // 5.09vh = иконка 1.67 + отступ 0.46 + паддинги 2×1.48
            paint: function (title, label, accent) {
                st.title = title; st.label = label;
                root.className = 'main-notification main-notification_' + TYPE_CLS[toastType(accent)];
                refresh();
            },
            render: function (remaining) { st.time = fmt(remaining); refresh(); },
            show: function () { root.style.opacity = '1'; root.style.transform = 'translateY(0)'; },
            hide: function () { root.style.opacity = '0'; root.style.transform = 'translateY(-4vh)'; }
        };
    }

    /* Запасной вариант без CSS игры */
    function accentOf(a) {
        var c = normHex(a), raw = c.replace('#', '');
        var lum = 0.2126 * parseInt(raw.substr(0, 2), 16) / 255 +
                  0.7152 * parseInt(raw.substr(2, 2), 16) / 255 +
                  0.0722 * parseInt(raw.substr(4, 2), 16) / 255;
        if (lum < 0.15) {
            var out = '#';
            for (var i = 0; i < 3; i++) {
                var v = parseInt(raw.substr(i * 2, 2), 16);
                v = Math.min(255, Math.round(v + (255 - v) * 0.45));
                out += (v < 16 ? '0' : '') + v.toString(16);
            }
            return out;
        }
        return c;
    }
    function buildFallbackCard() {
        var f = isMobile() ? 2.41 : 1.3;
        var root = document.createElement('div');
        root.style.cssText =
            'box-sizing:border-box;max-width:40vh;padding:1.11vh 1.48vh;border-radius:1.11vh;' +
            'background:linear-gradient(127deg,#292524 9.34%,#1c1917 149.66%);' +
            'box-shadow:0 0.09vh 0.74vh 0 #0c0a0666,0 0.09vh 0.09vh 0 #0c0a0699;' +
            'color:#eeeee6;font-family:"Hassle Open Sans","Open Sans",Arial,sans-serif;font-weight:700;' +
            'font-size:' + f + 'vh;opacity:0;transform:translateY(-4vh);transition:transform .5s ease,opacity .5s ease;' +
            'overflow-wrap:break-word;';
        var st = { title: '', label: '', time: '' };
        return {
            el: root, native: false, textEl: root, extraVh: 0,
            paint: function (title, label, accent) {
                st.title = title; st.label = label; root.style.borderLeft = '0.37vh solid ' + accentOf(accent);
                root.textContent = st.title + (st.label ? ' — ' + st.label : '') + (st.time ? ' ' + st.time : '');
            },
            render: function (remaining) {
                st.time = fmt(remaining);
                root.textContent = st.title + (st.label ? ' — ' + st.label : '') + (st.time ? ' ' + st.time : '');
            },
            show: function () { root.style.opacity = '1'; root.style.transform = 'translateY(0)'; },
            hide: function () { root.style.opacity = '0'; root.style.transform = 'translateY(-4vh)'; }
        };
    }

    function buildCard() {
        var scope = findScope();
        return scope ? buildNativeCard(scope) : buildFallbackCard();
    }

    function startTick(id, t) {
        clearInterval(t.iv);
        t.iv = setInterval(function () {
            t.remaining--;
            t.card.render(t.remaining, t.total);
            if (t.remaining <= 0) removeTimer(id);
        }, 1000);
    }

    function removeTimer(id) {
        var t = timers[id];
        if (!t) return;
        clearInterval(t.iv);
        delete timers[id];
        var el = t.card.el;
        t.card.hide();
        setTimeout(function () { try { el.remove(); } catch (e) {} }, 520);
    }

    /* ═══════════════ ОФФЕРЫ (подтверждение, Alt-логика снаружи) ═══════════════ */
    var offers = {};      // id → { t, onFinish }

    function finishOffer(id, result, silent) {
        var o = offers[id];
        if (!o) return;
        clearTimeout(o.t);
        delete offers[id];
        if (CLEAR_ON_OFFER_END) clearOwnToasts();
        if (!silent && typeof o.onFinish === 'function') {
            try { o.onFinish(id, result); } catch (e) { console.error('[AhkNotify] onFinish:', e); }
        }
    }

    /* ═══════════════════════════ ПУБЛИЧНЫЙ API ═══════════════════════════ */
    var api = {
        /* [position, title, text, accent, durationMs] */
        add: function (payload) {
            try {
                var d = parse(payload); if (!d) return;
                var text = joinText(d[1], d[2]);
                if (!text) return;
                pushNative(text, toastType(d[3]), Number(d[4]) || 3000);
            } catch (e) { console.error('[AhkNotify] add:', e); }
        },

        hideAll: function () {
            if (HIDE_ALL_CLEARS) clearOwnToasts();
        },

        /* [position, title, label, accent, seconds, totalSeconds?] → id */
        addTimer: function (payload) {
            try {
                var d = parse(payload); if (!d) return;
                var secs  = Number(d[4]) || 60;
                var total = Number(d[5]) || secs;
                var id    = ++last;
                var card  = buildCard();
                var t     = { card: card, remaining: secs, total: total, iv: null };
                timers[id] = t;
                card.paint(strip(d[1]), strip(d[2]), d[3]);
                card.render(t.remaining, t.total);
                ensureStack().appendChild(card.el);
                applyPos();
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { requestAnimationFrame(function () { card.show(); }); });
                else setTimeout(function () { card.show(); }, 16);
                startTick(id, t);
                return id;
            } catch (e) { console.error('[AhkNotify] addTimer:', e); }
        },

        /* Обновить уже висящий таймер без пересоздания. null — такого таймера нет (вызывающий создаст новый). */
        updateTimer: function (id, payload) {
            var t = timers[id];
            if (!t) return null;
            try {
                var d = parse(payload); if (!d) return null;
                var secs  = Number(d[4]) || 60;
                t.total = Number(d[5]) || t.total || secs;
                t.remaining = secs;
                t.card.paint(strip(d[1]), strip(d[2]), d[3]);
                t.card.render(t.remaining, t.total);
                startTick(id, t);
                return id;
            } catch (e) { console.error('[AhkNotify] updateTimer:', e); return null; }
        },

        hideTimer: function (id) { removeTimer(id); },

        hideAllTimers: function () { Object.keys(timers).forEach(removeTimer); },

        /* [position, title, noLabel, yesLabel, accent, seconds] — выбор «Да/Нет» (в АХК не используется) */
        addChoice: function (payload, onFinish) {
            try {
                var d = parse(payload); if (!d) return;
                var secs = Number(d[5]) || 7;
                var no = strip(d[2]) || 'Нет', yes = strip(d[3]) || 'Да';
                return api.addOfferChoice(JSON.stringify([d[1], no + ' / ' + yes, secs]), onFinish);
            } catch (e) { console.error('[AhkNotify] addChoice:', e); }
        },

        /* ["title", "text", seconds, noBtnText?, yesBtnText?] → id.
           onFinish(id, 'yes'|'no'|'expire'). Тост показывает подсказку, решение приходит снаружи
           (resolveOfferChoice) или по таймауту. */
        addOfferChoice: function (payload, onFinish) {
            try {
                var d = parse(payload); if (!d) return;
                var secs = Number(d[2]) || 10;
                var id = ++last;
                pushNative(joinText(d[0], d[1]), T_INFO, secs * 1000);
                offers[id] = {
                    onFinish: onFinish,
                    t: setTimeout(function () { finishOffer(id, 'expire'); }, secs * 1000)
                };
                return id;
            } catch (e) { console.error('[AhkNotify] addOfferChoice:', e); }
        },

        /* Подсветки кнопок в тосте нет — оставлено для совместимости с вызовами из АХК */
        highlightOfferChoice: function () {},

        /* Закрыть как будто выбрали «Да»/«Нет» */
        resolveOfferChoice: function (id, which) {
            finishOffer(id, which === 'yes' ? 'yes' : 'no', false);
        },

        /* Закрыть молча — БЕЗ onFinish */
        hideOfferChoice: function (id) { finishOffer(id, 'no', true); },

        hideAllOffers: function () {
            Object.keys(offers).forEach(function (k) { finishOffer(Number(k), 'expire', false); });
        }
    };


    /* ═══════════ ТЕСТ: перенос карточек-таймеров (/tpos) ═══════════
       /tpos            — режим переноса: тестовая карточка, тащить мышью или стрелками (Shift — крупнее), Enter/Esc — готово;
                          итоговые координаты выводятся тостом и в консоль ([AhkNotify] Позиция …)
       /tpos 12.44 15.6 — задать вручную: left (vh) и bottom (vh) — применяется сразу
       /tpos reset      — вернуть значения по умолчанию
       Позиция запоминается в localStorage (только для теста), пока в код не впишут постоянные TIMER_LEFT_VH / TIMER_BOTTOM_VH. */
    var DEF_LEFT_VW = TIMER_LEFT_VH, DEF_BOTTOM_VH = TIMER_BOTTOM_VH, POS_KEY = 'ahk_timer_pos2';
    try {
        var _sp = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
        if (_sp && isFinite(_sp[0]) && isFinite(_sp[1])) { TIMER_LEFT_VH = +_sp[0]; TIMER_BOTTOM_VH = +_sp[1]; }
    } catch (e) {}

    function r2(x) { return Math.round(x * 100) / 100; }
    function clampPos() {
        var maxL = (window.innerWidth || 1920) / (window.innerHeight || 1080) * 100;
        TIMER_LEFT_VH = Math.max(0, Math.min(maxL, TIMER_LEFT_VH));
        TIMER_BOTTOM_VH = Math.max(0, Math.min(100, TIMER_BOTTOM_VH));
    }
    /* Подгонка под экран: позиция из настроек (vh/vh) сдвигается так, чтобы карточка целиком помещалась.
       Саму настройку не портим — на широком мониторе она останется как задана; сдвиг только для показа.
       fitL/fitB — реально применённые значения. Вызывается при показе/обновлении карточек и смене размера окна. */
    var fitL = TIMER_LEFT_VH, fitB = TIMER_BOTTOM_VH;
    /* Ширина самой широкой карточки (px): ширина ТЕКСТА + иконка/паддинги (в vh). Контейнер-стек не меряем —
       в Gameface он может тянуться до края экрана и давал ложное «не помещается» (карточку прижимало влево). */
    function cardsSize() {
        var H = window.innerHeight || 1080, w = 0, h = 0, n = 0;
        Object.keys(timers).forEach(function (k) {
            try {
                var c = timers[k].card, tr = c.textEl.getBoundingClientRect(), er = c.el.getBoundingClientRect();
                var cw = tr.width + c.extraVh / 100 * H;
                if (cw > w) w = cw;
                h += (er.height || 0); n++;
            } catch (e) {}
        });
        if (n > 1) h += (n - 1) * 1.48 / 100 * H;      // gap между карточками
        return { w: w, h: h };
    }
    function applyPos() {
        clampPos();
        var l = TIMER_LEFT_VH, b = TIMER_BOTTOM_VH;
        if (stackEl) {
            try {
                var W = window.innerWidth || 1920, H = window.innerHeight || 1080;
                var off = 0;
                try { off = (parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--special-offset')) || 0) / 100 * W; } catch (e) {}
                var sz = cardsSize();
                if (sz.w > 0) { var maxL = (W - sz.w - off) / H * 100; if (l > maxL) l = Math.max(0, maxL); }
                if (sz.h > 0) { var maxB = 100 - sz.h / H * 100;       if (b > maxB) b = Math.max(0, maxB); }
                stackEl.style.left = 'calc(' + l + 'vh + var(--special-offset, 0vw))'; stackEl.style.bottom = b + 'vh';
            } catch (e) {}
        }
        fitL = l; fitB = b;
    }
    /* принять применённые значения как настройку (после ручного переноса) */
    function adoptFit() { if (stackEl && stackEl.children.length) { TIMER_LEFT_VH = fitL; TIMER_BOTTOM_VH = fitB; } }
    try { window.addEventListener('resize', function () { applyPos(); }); } catch (e) {}
    function savePos(reset) {
        try { if (reset) localStorage.removeItem(POS_KEY); else localStorage.setItem(POS_KEY, JSON.stringify([r2(TIMER_LEFT_VH), r2(TIMER_BOTTOM_VH)])); } catch (e) {}
    }
    function reportPos(title) {
        var t = 'left=' + r2(TIMER_LEFT_VH) + 'vh, bottom=' + r2(TIMER_BOTTOM_VH) + 'vh';
        console.log('[AhkNotify] ' + title + ': ' + t);
        pushNative(title + ': ' + t, T_INFO, 15000);
    }

    var editSt = null;
    function endEdit() {
        if (!editSt) return;
        var e = editSt; editSt = null;
        window.removeEventListener('mousemove', e.onMove, true);
        window.removeEventListener('mouseup', e.onUp, true);
        window.removeEventListener('keydown', e.onKey, true);
        try { e.st.removeEventListener('mousedown', e.onDown, true); } catch (x) {}
        try {
            e.st.style.pointerEvents = 'none'; e.st.style.cursor = ''; e.st.style.outline = ''; e.st.style.userSelect = '';
            e.lab.remove();
        } catch (x) {}
        applyPos(); adoptFit(); savePos(false);
        removeTimer(e.demoId);
        reportPos('Позиция таймера');
    }
    function startEdit() {
        if (editSt) return;
        var demoId = api.addTimer('[1, "Идет отслеживание", "Тест [22] — метка через", "FF0000", 3600, 3600]');
        var st = ensureStack();
        applyPos();
        st.style.pointerEvents = 'auto'; st.style.cursor = 'move'; st.style.userSelect = 'none';
        st.style.outline = '0.1vh dashed #f9b701';
        var lab = document.createElement('div');
        lab.style.cssText = 'position:fixed;z-index:1101;left:50%;top:2vh;transform:translateX(-50%);padding:1vh 1.5vh;' +
            'border-radius:1vh;background:rgba(0,0,0,.8);color:#fff;font:700 1.4vh "Hassle Open Sans","Open Sans",Arial,sans-serif;' +
            'pointer-events:none;white-space:nowrap;';
        document.body.appendChild(lab);
        function upd() {
            lab.textContent = 'left: ' + r2(fitL) + 'vh   bottom: ' + r2(fitB) +
                'vh   |   мышь — тащить, стрелки — двигать (Shift ×8), Enter/Esc — готово';
        }
        var drag = null;
        function onDown(ev) {
            if (ev.button != null && ev.button !== 0) return;
            drag = { x: ev.clientX, y: ev.clientY, l: TIMER_LEFT_VH, b: TIMER_BOTTOM_VH };
            try { ev.preventDefault(); } catch (x) {}
        }
        function onMove(ev) {
            if (!drag) return;
            var H = window.innerHeight || 1080;
            TIMER_LEFT_VH = drag.l + (ev.clientX - drag.x) / H * 100;
            TIMER_BOTTOM_VH = drag.b - (ev.clientY - drag.y) / H * 100;
            applyPos(); upd();
        }
        function onUp() { if (!drag) return; drag = null; applyPos(); adoptFit(); applyPos(); upd(); }
        function onKey(ev) {
            var k = ev.keyCode || 0, step = ev.shiftKey ? 2 : 0.25;
            if (k === 37) TIMER_LEFT_VH -= step;
            else if (k === 39) TIMER_LEFT_VH += step;
            else if (k === 38) TIMER_BOTTOM_VH += step;
            else if (k === 40) TIMER_BOTTOM_VH -= step;
            else if (k === 13 || k === 27) { endEdit(); try { ev.preventDefault(); ev.stopPropagation(); } catch (x) {} return; }
            else return;
            try { ev.preventDefault(); ev.stopPropagation(); } catch (x) {}
            applyPos(); adoptFit(); applyPos(); upd();
        }
        st.addEventListener('mousedown', onDown, true);
        window.addEventListener('mousemove', onMove, true);
        window.addEventListener('mouseup', onUp, true);
        window.addEventListener('keydown', onKey, true);
        editSt = { st: st, lab: lab, demoId: demoId, onDown: onDown, onMove: onMove, onUp: onUp, onKey: onKey };
        upd();
    }

    /* args — массив строк после "/tpos" */
    api.tpos = function (args) {
        try {
            args = args || [];
            if (!args.length) { if (editSt) endEdit(); else startEdit(); return; }
            if (/^(reset|сброс)$/i.test(args[0])) {
                if (editSt) endEdit();
                TIMER_LEFT_VH = DEF_LEFT_VW; TIMER_BOTTOM_VH = DEF_BOTTOM_VH;
                applyPos(); savePos(true); reportPos('Позиция сброшена');
                return;
            }
            var l = parseFloat(String(args[0]).replace(',', '.')), b = parseFloat(String(args[1]).replace(',', '.'));
            if (!isFinite(l) || !isFinite(b)) { pushNative('/tpos — режим переноса; /tpos 12.44 15.6 — left(vh) bottom(vh); /tpos reset', T_INFO, 8000); return; }
            TIMER_LEFT_VH = l; TIMER_BOTTOM_VH = b;
            applyPos(); adoptFit(); savePos(false); reportPos('Позиция таймера');
        } catch (e) { console.error('[AhkNotify] tpos:', e); }
    };
    /* ═══════════ КОНЕЦ /tpos ═══════════ */

    window.AhkNotify = api;
    console.log('[AhkNotify] готов (родные тосты игры: window.pushToast, слева снизу)');
})();
// ═══════════ КОНЕЦ AhkNotify ═══════════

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
                var m = line.match(/^([^\s:=,;]+)\s*[:=\s]\s*(.+)$/);
                if (!m) {
                    console.warn('[AhkAccess] строка ' + (i + 1) + ' не разобрана (нужно «Ник : где : HWID»): ' + raw);
                    return;
                }
                var nick = m[1], rest = m[2], cut = rest.indexOf(':');
                if (cut !== -1) rest = rest.slice(0, cut);            // всё после второго «:» — HWID, игре не нужен
                if (nick === '?' || nick === '-') return;             // HWID без ника — только для установщика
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
                                     '» (ник ' + nick + '). Допустимо: * ' + KNOWN.join(' '));
                    }
                });
                if (!ok) return;
                var prev = t[nick];                       // один ник в нескольких строках — доступы складываются
                if (prev) { for (var k in set) prev[k] = true; } else { t[nick] = set; nicks++; }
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

const NICK_CHECK_ENABLED = true; // ← поменяй на true чтобы включить проверку

// Кто допущен — решает единый список «Dostup.txt» (папка «AHK konst/Dostup»), а не этот файл.
// Ключ этого AHK в списке:
const AHK_SCOPE = 'pravo';
function _accessCheck(nick, cb) {
    window.AhkAccess.whenReady(function (failed) {
        cb(window.AhkAccess.has(AHK_SCOPE, nick), failed);
    });
}

// Показ уведомления о запрете доступа.
// Приоритет: QuestsProgressInfo (HUD) → ZkmScreenNotification → чат.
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
                    console.warn('[pravo] 🚫 Доступ запрещён: ник "' + nick + '" не в списке.');
                    return;
                }
            }
        } catch (e) {}

        // 2) ZKM-уведомление (красивое, сверху экрана)
        var sn = window.AhkNotify;
        if (sn && typeof sn.add === 'function') {
            try {
                sn.add('[1, "' + title + '", "' + text + '", "FF3333", 15000]');
                shown = true;
                console.warn('[pravo] 🚫 Доступ запрещён (ZKM): ник "' + nick + '".');
                return;
            } catch (e) {}
        }

        // 3) Fallback — сообщение в чат (работает всегда)
        if (typeof window.onChatMessage === 'function') {
            try {
                window.onChatMessage('{FF3333}[AHK] {FFFFFF}' + title + ': ' + text, [0, 0, 'FF3333']);
                shown = true;
                console.warn('[pravo] 🚫 Доступ запрещён (чат): ник "' + nick + '".');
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
                if (!shown) console.warn('[pravo] 🚫 Ник "' + nick + '" — уведомление показать не удалось.');
            }
        }, 500);
    }
}

(function _nickCheck(callback) {
    // Если проверка отключена — сразу запускаем скрипт для всех
    if (!NICK_CHECK_ENABLED) {
        console.log('[pravo] ⚠️ Проверка ника ОТКЛЮЧЕНА (NICK_CHECK_ENABLED = false) — скрипт доступен всем.');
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
                console.log('[pravo] ⏳ Жду ник (вход на сервер/очередь) — подписка на стор активна.');
            } catch (e) { _unwatch = null; }
        }
        if (_tryStart()) return;
        _slow = setTimeout(_arm, _unwatch ? 5000 : 500);
    })();
})(function() {
// ПРЕФЕТЧ ВСЕХ КАСТОМНЫХ ИНТЕРФЕЙСОВ С GITHUB Грузим 5 файлов параллельно при старте игры.
(function prefetchAllCustomUI() {
    // Два варианта кодирования пути: Radmir (CEF) принимает %20, Unreal (Gameface) — %2520.
    // Рабочий вариант запоминается в window.__ghEncVariant (его же ставит LoadPravo.js).
    var BASES = [
        'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/PRAVO%20AHK/'
            + encodeURIComponent('Кастом Интерфейсы') + '/',
        'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/PRAVO%2520AHK/'
            + encodeURIComponent(encodeURIComponent('Кастом Интерфейсы')) + '/'
    ];
    var FILES = {
        zkm_js:       'zkm.js',
        zkm_css:      'zkm.css',
        zkmsn_js:     'ZkmScreenNotification.js',
        zkmsn_css:    'ZkmScreenNotification.css',
        dokladi_js:   'dokladi.js',
        dokladi_css:  'dokladi.css',
        sidemenu_js:  'SideMenu.js',
        sidemenu_css: 'SideMenu.css'
    };
    var RETRIES = 5, BASE_DELAY = 1000;

    function xhrGet(name, attempt, v) {
        v = v || 0;
        return new Promise(function(resolve, reject) {
            var idx = (((window.__ghEncVariant | 0) + v) % BASES.length);
            var xhr = new XMLHttpRequest();
            xhr.open('GET', BASES[idx] + name + '?_=' + Date.now(), true);
            xhr.onload = function() {
                if (xhr.status >= 200 && xhr.status < 300) {
                    window.__ghEncVariant = idx;
                    resolve(xhr.responseText);
                } else if (v + 1 < BASES.length) {
                    xhrGet(name, attempt, v + 1).then(resolve, reject);
                } else if (attempt < RETRIES) {
                    var d = Math.min(BASE_DELAY * Math.pow(2, attempt), 16000);
                    setTimeout(function() { xhrGet(name, attempt + 1, 0).then(resolve, reject); }, d);
                } else reject(new Error('HTTP ' + xhr.status));
            };
            xhr.onerror = function() {
                if (attempt < RETRIES) {
                    var d = Math.min(BASE_DELAY * Math.pow(2, attempt), 16000);
                    setTimeout(function() { xhrGet(name, attempt + 1, 0).then(resolve, reject); }, d);
                } else reject(new Error('Network'));
            };
            xhr.send();
        });
    }

    var promises = {};
    for (var key in FILES) {
        (function(k) {
            promises[k] = xhrGet(FILES[k], 0, 0)
                .then(function(text) {
                    window['__prefetch_' + k] = text;
                    console.log('[pravo] ✅ префетч ' + k + ' (' + text.length + ' байт)');
                    return text;
                })
                .catch(function(e) {
                    console.warn('[pravo] ⚠️ префетч ' + k + ' не удался:', e.message);
                    window['__prefetch_' + k + '_failed'] = true;
                });
        })(key);
    }

    // Сохраняем общий Promise чтобы локальные загрузчики могли await-нуть
    window.__prefetch_promise = Promise.allSettled(Object.values(promises))
        .then(function() {
            console.log('[pravo] 🎯 все префетчи завершены');
        });
})();
// END ПРЕФЕТЧ Загрузчик startup-интерфейсов Вставить в НАЧАЛО mvdF.js.
;(function loadStartupInterfaces() {
    var ifaces = window._duranCustomInterfaces;
    if (!ifaces || !ifaces.length) return;

    ifaces.forEach(function (iface) {
        if (!iface.startup) return;
        (iface.files || []).forEach(function (filename) {
            var ext = filename.split('.').pop().toLowerCase();
            if (ext === 'css') {
                var link  = document.createElement('link');
                link.rel  = 'stylesheet';
                link.href = './' + filename;
                document.head.appendChild(link);
            } else if (ext === 'js') {
                var script = document.createElement('script');
                script.src = './' + filename;
                document.head.appendChild(script);
            }
        });
    });
})();
// ── конец загрузчика ──────────────────────────────────────────────────


// ── ВСЁ ЧТО НИЖЕ ВЫПОЛНЯЕТСЯ ТОЛЬКО ЕСЛИ НИК ПРОШЁЛ ПРОВЕРКУ ──

// PRAVO AHK VERSION: 1.0
console.log("[INIT] === ПРАВИТЕЛЬСТВО AHK v0.779 ЗАГРУЖЕН ===");
// ── ПОКАЗ "AHK by konstt" при первом загрузке ──────────────────────
(function showStartupGameText() {
    var attempts = 0;
    var timer = setInterval(function() {
        attempts++;
        try {
            var gt = window.interface && window.interface('GameText');
            if (gt && typeof gt.add === 'function') {
                clearInterval(timer);
                gt.add('[3, "АНК <span style=\\"color:#CCFF00\\">ПРАВИТЕЛЬСТВО</span>&nbsp;by konstt", 5000, 0, 0, false, false, 2.0]');
            }
        } catch(e) {}
        if (attempts >= 40) clearInterval(timer); // макс. 20 секунд ожидания
    }, 500);
})();
// ──────────────────────────────────────────────────────────────────────
// Надёжное получение своего ID через список игроков window.updatePlayerList() дёргает движковое событие "UpdatePlayersList", ответ на котор...
let cachedMyId = 0;
const _origOnUpdatePlayersList = window.onUpdatePlayersList;
window.onUpdatePlayersList = function(e) {
    try {
        if (e && e.local && e.local.id !== undefined && e.local.id !== null) {
            const id = parseInt(e.local.id, 10);
            if (!isNaN(id) && id > 0) {
                cachedMyId = id;
            }
        }
    } catch(err) {
        console.warn('[PRAVO] Ошибка чтения local.id из onUpdatePlayersList:', err);
    }
    if (typeof _origOnUpdatePlayersList === 'function') {
        return _origOnUpdatePlayersList.apply(this, arguments);
    }
};

// Получить свой ID: кэш из списка игроков, либо фолбэк на HUD
function getMyId() {
    if (cachedMyId > 0) return cachedMyId;
    try {
        const hud = window.interface && window.interface("Hud");
        if (hud && hud.info && hud.info.id) {
            return parseInt(hud.info.id, 10) || 0;
        }
    } catch(e) {
        console.warn('[PRAVO] Ошибка получения ID из Hud:', e);
    }
    return 0;
}

// ── Авто-обновление собственного ID (каждые 30 секунд) ──
setInterval(function() {
    try {
        if (window.updatePlayerList) window.updatePlayerList();
    } catch(e) {}
}, 30000);
// Первый запрос — через 1 секунду после загрузки
setTimeout(function() {
    try { if (window.updatePlayerList) window.updatePlayerList(); } catch(e) {}
}, 1000);
// 1. СНАЧАЛА объявляем все константы и массивы
// Скины ПРАВИТЕЛЬСТВО: 57♂ 141♀ 147♂ 164♀ 165♂ 187♂ 208♂ 227♂ 16360♀
const pravoSkins = [57, 141, 147, 164, 165, 187, 208, 227, 16360];

// Скин Лицензёра (женский): 141♀ — входит в pravoSkins, поэтому для Лицензёра с этим скином
// работают все функции (Interactions, /givelic, круговое меню, быстрая выдача, хоткеи).
const LICENSOR_SKIN_FEMALE = 141;
window.LICENSOR_SKIN_FEMALE = LICENSOR_SKIN_FEMALE;

// Женские скины из pravoSkins (141♀ 164♀ 16360♀) — для правки родов в тексте (благодарен → благодарна).
const pravoFemaleSkins = [141, 164, 16360];
window._isPravoFemaleSkin = function() { return pravoFemaleSkins.includes(skinId); };

// Хелпер для проверки правительственного скина — используется и в LoadPravo.js
window._isPravoSkin = function() { return pravoSkins.includes(skinId); };

let skinId = null;
// 3. Функция получения скина
function getSkinIdFromStore() {
    try {
        const menuInterface = window.interface("Menu");
        if (menuInterface && menuInterface.$store && menuInterface.$store.getters["player/skinId"] !== undefined) {
            return menuInterface.$store.getters["player/skinId"];
        }
        return null;
    } catch (e) {
        console.log(`[SKIN] Ошибка при получении Skin ID: ${e.message}`);
        return null;
    }
}
// 4. Функция отслеживания скина (ИСПРАВЛЕНА)
// ── Общий обработчик смены скина (вызывается как watcher-ом, так и при старте) ──
function _onSkinChange(numericSkin) {
    skinId = numericSkin;
    window._pravoSkinId = skinId;

    if (pravoSkins.includes(skinId)) {
        console.log(`[SKIN] ✅ Скин ${skinId} — правительственный, открываем Interactions`);
    } else {
        console.log(`[SKIN] ❌ Скин ${skinId} — не правительственный, закрываем Interactions`);
    }

    // Небольшая задержка чтобы store и DOM успели обновиться
    setTimeout(function() {
        if (typeof _pravoUpdateHassleInteraction === 'function') {
            _pravoUpdateHassleInteraction(
                typeof giveLicenseTo !== 'undefined' ? (giveLicenseTo || -1) : -1
            );
        }
    }, 150);
}

// 5. ЗАПУСК после загрузки — реактивный Vuex watcher вместо поллинга каждые 5с.
// index.js: window.setPlayerSkinId = e => W.commit("player/setSkin", e)
// Каждый раз когда сервер меняет скин — store.state.player.skinId обновляется,
// watcher срабатывает мгновенно (в том же тике Vue), без любых задержек.
setTimeout(() => {
    console.log('[SKIN] 🚀 Запуск отслеживания скина МВД...');
    const initialSkin = getSkinIdFromStore();
    if (initialSkin !== null) {
        skinId = Number(initialSkin);
        window._pravoSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
        console.log(`[SKIN] 📌 Начальный Skin ID: ${skinId}`);

        if (pravoSkins.includes(skinId)) {
            console.log(`[SKIN] ✅ Скин ${skinId} в списке МВД - меню /dahk доступно`);
        } else {
            console.log(`[SKIN] ⚠️ Скин ${skinId} не является МВД скином`);
        }
    } else {
        console.log('[SKIN] ❌ Не удалось получить начальный Skin ID');
    }

    // Vuex store.watch — мгновенная реакция на смену скина без поллинга
    (function _startSkinWatcher() {
        var store = window.App && window.App.$store;
        if (!store || !store.state || !store.state.player) {
            // store ещё не готов — повторим через 200ms
            setTimeout(_startSkinWatcher, 200);
            return;
        }
        store.watch(
            function(state) { return state.player.skinId; },
            function(newVal) {
                var numericSkin = Number(newVal);
                if (numericSkin !== skinId) {
                    _onSkinChange(numericSkin);
                }
            }
        );
        console.log('[SKIN] 👁️ Реактивный watcher установлен — смена скина определяется мгновенно');
    })();
}, 500);
let autoGrabEnabled = true;
let autoGrabName = `Авто-снаряжение | {00FF00}Вкл`;

// ── Авто-снаряжение: разрешённые звания (Охранник[2] и Нач. Охраны[3]) ──
// Проверяет window._pravoRank — данные приходят из MainMenu (профиль персонажа).
// Возвращает true только для этих двух рангов, для всех остальных — false.
function _isGrabAllowedRank() {
    var r = (window._pravoRank || '').trim();
    // Поддерживаем оба формата: «Охранник» и «Охранник [2]» / «Охранник[2]»
    return /Охранник/i.test(r) || /Нач[\.\s]*\s*Охран/i.test(r);
}
// Проверяет, является ли текущее звание «Лицензёр» — открывает доступ к /givelic меню.
// Учитываем оба написания: Лицензёр / Лицензер (е/ё).
// Скины Лицензёра: женский — 141 (LICENSOR_SKIN_FEMALE), он есть в pravoSkins.
function _isLicensorRank() {
    var r = (window._pravoRank || '').trim();
    return /Лицензёр/i.test(r) || /Лицензер/i.test(r);
}
const povsednevOptions = [
    { name: "1. Приветствие", action: "greeting", needsId: true },
    { name: "2. Проверка документов", action: "checkDocuments" },
];
// ── РЕЕСТР ПУНКТОВ ГЛАВНОГО МЕНЮ ДЛЯ БИНДОВ (читается установщиком) ──────────────
// Пункты диалога «ПРАВИТЕЛЬСТВО» (showMvdSubMenu). Пункты «Повседневной» берутся из
// povsednevOptions, типы лицензий — из _GIVE_LIC_TYPES; здесь их дублировать не нужно.
// Добавили пункт в showMvdSubMenu — добавьте его сюда и в _pravoRunMenuBind,
// и он появится во вкладке «Бинды» установщика.
const mainMenuOptions = [
    { name: "Повседневная (открыть меню)",  action: "povsednev" },
    { name: "Выдача лицензии",              action: "givelic" },
    { name: "Круговое меню (вкл/выкл)",     action: "circle_lic" },
    { name: "Просьба о чае (вкл/выкл)",     action: "tea_ask" },
    { name: "Авто-перевыдача лицензии",     action: "auto_reissue_lic" },
    { name: "Авто-снаряжение (вкл/выкл)",   action: "autograb" },
];
// Запуск бинда пункта, которого нет в «Повседневной»: пункты главного меню и «lic_<тип>»
// (быстрая выдача конкретной лицензии: бинд → ввод ID → /givelic без выбора типа).
// Условия доступности те же, что у пунктов в showMvdSubMenu.
function _pravoRunMenuBind(action) {
    var _label = action;
    var _lic = /^lic_(\d+)$/.exec(action);
    var _licIdx = -1;
    if (_lic) {
        for (var _i = 0; _i < _GIVE_LIC_TYPES.length; _i++) {
            if (_GIVE_LIC_TYPES[_i].type === Number(_lic[1])) { _licIdx = _i; break; }
        }
        if (_licIdx < 0) return;
        _label = 'Выдача: ' + _GIVE_LIC_TYPES[_licIdx].name;
    } else {
        var _m = mainMenuOptions.find(function(o) { return o.action === action; });
        if (!_m) return;
        _label = _m.name;
    }
    var _deny = function() {
        console.log('[AHK-BIND] "' + action + '" сейчас недоступен');
        try { gtAdd('~y~АХК~n~~w~Пункт «' + _label + '» сейчас недоступен', 2500, 3); } catch (e) {}
    };
    var _run = function() {
        var _quickGive = _isLicensorRank() && window._pravoQuickGiveOn();
        if (_licIdx >= 0) {
            if (!_quickGive) return _deny();
            window._pravoPendingLic = { idx: _licIdx, ts: Date.now() };
            window.showGiveLicIdInputDialog();
            return;
        }
        switch (action) {
            case "povsednev":
                lastMenuType = "povsednev";
                currentPage = 0;
                showPovsednevMenuPage(giveLicenseTo === -1 ? undefined : giveLicenseTo);
                break;
            case "givelic":
                if (!_quickGive) return _deny();
                window._pravoPendingLic = null;
                window.showGiveLicIdInputDialog();
                break;
            case "circle_lic":
                if (!(window._pravoCircleAllowed() && window._pravoQuickGiveOn())) return _deny();
                toggleCircleLic();
                break;
            case "tea_ask":
                if (!window._pravoCircleAllowed()) return _deny();
                toggleTeaAsk();
                break;
            case "auto_reissue_lic":
                if (!((AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true) && _isLicensorRank())) return _deny();
                if (_lastGiveLicData) {
                    _pravoReissueLic({});
                } else {
                    gtAdd('~r~Авто-перевыдача~n~~w~Нет данных — сначала выдайте лицензию через меню', 3500, 3);
                }
                break;
            case "autograb":
                if (!(window.AUTO_GRAB === true && _isGrabAllowedRank())) return _deny();
                toggleAutoGrab();
                break;
        }
    };
    // Звание нужно для проверок выше — если профиль ещё не загружен, грузим и повторяем
    if (!window._pravoRank && typeof window._pravoLoadPlayerProfile === 'function') {
        window._pravoLoadPlayerProfile(_run);
    } else {
        _run();
    }
}
const ITEMS_PER_PAGE = 7;
// ==================== БЛОКИРОВКА СООБЩЕНИЯ "* Игрок слишком далеко" ====================
const messageFilters = [
    "* Игрок слишком далеко"
];
function shouldBlockMessage(message) {
    if (typeof message !== 'string') return false;
    const lowerMsg = message.toLowerCase();
    for (const filter of messageFilters) {
        if (lowerMsg.includes(filter.toLowerCase())) {
            console.log(`[FILTER] Заблокировано: "${filter}"`);
            return true;
        }
    }
    return false;
}
let currentPage = 0;
let shownLicenseTypes = [];
let shownMvdSubTypes = [];
let lastMenuType = null; // "povsednev" or "omon" or null
let giveLicenseTo = -1;
let _giveLicTargetId = -1; // ID игрока для быстрой выдачи лицензии (/givelic)
let _giveLicNick = '';     // ник цели (из меню игрока / ответа сервера на /id) — для заголовка диалога и сверки перед выдачей
let targetId = null;
let currentMenu = null;
let currentSubMenu = null;
let currentAction = null;

// ── Авто-перевыдача лицензии (/givelic → /cancel → повтор) ──────────────
// Включается через LoadPravo.js (патч) и переключатель в установщике.
// Используем var, чтобы LoadPravo мог патчить текст до eval.
var AUTO_REISSUE_LIC = false;
// Прокидываем наружу чтобы showMvdSubMenu видел значение
window.AUTO_REISSUE_LIC = AUTO_REISSUE_LIC;

// ── Hassle-режим: постоянный Interaction вместо хоткея ───────────────────────
// Если цель использует мобильный клиент (Hassle), вместо нажатия клавиш
// AUTO_REISSUE_LIC / GIVELIC_KEY показывается постоянный Interaction на экране.
var _PRAVO_INT_REISSUE  = 9901;  // тип: авто-перевыдача лицензии
var _PRAVO_INT_GIVELIC  = 9902;  // тип: быстрая выдача лицензии
var _pravoHassleIntOpen = false;  // флаг: именно мы открыли Interactions
var _pravoLastServerItems = [];   // FIX: кэш серверных пунктов — сохраняем, чтобы восстановить после наших диалогов
var _pravoSkipIntReopen  = false; // FIX: true пока диалог открыт кнопкой 9900 — блокирует повторное появление Interactions в showMvdSubMenu

// ── Hassle Interaction hook: обработка перенесена в sendClientEventCustom ──────
// Хранит данные последней успешно отправленной команды /givelic
let _lastGiveLicData = null; // { targetId, type, price, name }

// ══════════════════════════════════════════════════════════════════════════
// АНТИФЛУД-ПЛАНИРОВЩИК — зеркало серверного антифлуда мода (CheckPlayerFlood)
//   Сервер на КАЖДУЮ команду/сообщение (даже заблокированную): rate += 1000,
//   затем rate -= (мс с прошлой проверки), не ниже 0.
//   rate >= 3000 → «Не флудите», команда НЕ выполняется (счётчик всё равно растёт);
//   rate >= 6000 → кик «Flood».
// Перевыдача = /cancel + /givelic = 2 команды = +2000. Поэтому:
//   • из «тишины» перевыдача уходит МГНОВЕННО;
//   • если лимит исчерпан — команды НЕ отправляются (не раздуваем счётчик),
//     а одна отложенная перевыдача уходит в первый же допустимый момент.
// ══════════════════════════════════════════════════════════════════════════
var PRAVO_FLOOD_MAX    = 3000; // MAX_FLOOD_RATE на сервере
var PRAVO_FLOOD_INC    = 1000; // FLOOD_RATE_INC на сервере (цена одной команды)
var PRAVO_FLOOD_MARGIN = 200;  // запас (мс) на разброс пинга; 0 = впритык
var _pravoFlood = { rate: 0, last: Date.now() };
var _pravoReissueTimer = null;

function _pravoFloodDecay() {
    var now = Date.now();
    _pravoFlood.rate = Math.max(0, _pravoFlood.rate - (now - _pravoFlood.last));
    _pravoFlood.last = now;
}
// Учесть n отправленных серверу команд/сообщений
function _pravoFloodNote(n) {
    _pravoFloodDecay();
    _pravoFlood.rate += (n || 1) * PRAVO_FLOOD_INC;
}
// Сколько мс надо подождать, чтобы n команд подряд прошли без «Не флудите» (0 = можно сейчас)
function _pravoFloodWait(n) {
    _pravoFloodDecay();
    var over = _pravoFlood.rate + n * PRAVO_FLOOD_INC - (PRAVO_FLOOD_MAX - PRAVO_FLOOD_MARGIN);
    return over > 0 ? Math.ceil(over) : 0;
}
// Сервер сам сказал «Не флудите» — подтягиваем нашу модель к реальности
function _pravoFloodServerSaid(hard) {
    _pravoFloodDecay();
    _pravoFlood.rate = Math.max(_pravoFlood.rate, PRAVO_FLOOD_MAX + (hard ? 500 : 0));
}
// Отправка команды серверу (обёртка sendChatInput ниже сама считает в счётчик)
function _pravoSendCmd(text) {
    if (typeof __mvdPrevSendChatInput === "function") {
        __mvdPrevSendChatInput(text);
    } else {
        _pravoFloodNote(1);
        engine.trigger("SendChatInput", text);
    }
}
// Реальная отправка перевыдачи: /id-проверка (если подтверждение старше PRAVO_ID_CHECK_TTL) → /cancel + повтор /givelic (без задержки между ними)
function _pravoReissueSend(opts) {
    opts = opts || {};
    var d = _lastGiveLicData;
    if (!d) return;
    var want = _pravoStripListPrefix(d.verifiedNick || d.hintRaw || d.rawNick || '');
    _pravoVerifyTarget(d.targetId, want, function (res) {   // ID мог сменить владельца с прошлой выдачи — перепроверяем
        if (_lastGiveLicData !== d) return;
        if (!_pravoIdGuardPass(res, d.targetId, want)) { _pravoHassleRefresh(d.targetId, 0); return; }
        d.verifiedNick = (res.ok === true && !res.skipped && res.name) ? res.name : null;
        _pravoWhenFloodFree(2, function () {
            if (_lastGiveLicData !== d) return;
            var cmd = '/givelic ' + d.targetId + ' ' + d.type + ' ' + d.price;
            d.at = Date.now();
            _pravoSendCmd('/cancel');
            _pravoSendCmd(cmd);
            _pravoRefreshLastNick();
            console.log('[REISSUE] /cancel + повтор отправлены: ' + cmd);
            var rnk = _pravoNickDisp(d.targetId) || d.nick || '';
            _pravoTr('GIVE/перевыдача', cmd, 'ID ' + d.targetId, 'ник: ' + (rnk || '—'), 'тип: ' + d.name);
            gtAdd('~g~Авто-перевыдача~n~~w~' + d.name + ' → ' + (rnk ? rnk + ' ' : '') + 'ID: ' + d.targetId + ' | ' + Number(d.price).toLocaleString('ru-RU') + ' ₽', 3000, 3);
            // Hassle: переоткрываем Interaction (пауза 550 мс — даём нотификации появиться)
            if (opts.hassle) _pravoHassleRefresh(d.targetId, 550);
        });
    });
}
// Точка входа для ВСЕХ способов перевыдачи (хоткей, мышь/колесо, меню, Hassle-кнопка)
function _pravoReissueLic(opts) {
    if (!_lastGiveLicData) return false;
    if (_pravoReissueTimer) return true;          // уже стоит в очереди — повторные нажатия не плодим
    var wait = _pravoFloodWait(2);
    if (wait <= 0) { _pravoReissueSend(opts); return true; }   // МГНОВЕННО
    gtAdd('~y~Антифлуд~n~~w~Перевыдача через ' + (wait / 1000).toFixed(1) + ' с', Math.min(wait + 300, 2500), 3);
    var _tick = function() {
        _pravoReissueTimer = null;
        var w = _pravoFloodWait(2);                 // пере-проверяем: за время ожидания могли уйти другие сообщения
        if (w > 0) { _pravoReissueTimer = setTimeout(_tick, w + 5); return; }
        _pravoReissueSend(opts);
    };
    _pravoReissueTimer = setTimeout(_tick, wait + 5);
    return true;
}
// ── END АНТИФЛУД-ПЛАНИРОВЩИК ────────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════════════════
// ПРОВЕРКА НИК ↔ ID ЧЕРЕЗ СЕРВЕРНЫЙ /id (порт из Code3 v1.17–v1.19)
//   /givelic принимает только ID и ничего не знает про ник. ID в SA-MP переиспользуются, поэтому:
//     • ID по нику (круговое меню, E+ПКМ, кнопка в круге) узнаём у сервера «/id <ник>»;
//     • прямо перед выдачей/перевыдачей спрашиваем «/id <ID>» (ответ «Ник, ID: N, уровень: …» или
//       «Такого игрока нет») и сверяем ник. Совпало → выдаём; нет → отмена и подсказка, у кого сейчас этот ID.
//   Ответ сервера — единственный источник истины (список игроков для лицензий больше НЕ используется).
//   Ник цели последней выдачи запоминается в _lastGiveLicData (rawNick) — по нему идут авто-ответы игроку.
// Настройки (window.*): PRAVO_ID_CHECK (true) · PRAVO_ID_CHECK_STRICT (false: сервер не ответил → выдаём без проверки)
//   PRAVO_ID_CHECK_TTL (15000 мс: подтверждённая пара не перепроверяется — перевыдача подряд мгновенная)
//   PRAVO_ID_CHECK_MS (2500 мс: сколько ждать ответ на /id) · PRAVO_LIC_TRACE (true: лог поиска ID)
// Смотреть из консоли: __pravoLic.trace(80) · __pravoLic.traceText(150) · __pravoLic.lastFail() · __pravoLic.diag()
// ══════════════════════════════════════════════════════════════════════════
if (typeof window.PRAVO_ID_CHECK !== 'boolean') window.PRAVO_ID_CHECK = true;
if (typeof window.PRAVO_ID_CHECK_STRICT !== 'boolean') window.PRAVO_ID_CHECK_STRICT = false;
if (typeof window.PRAVO_ID_CHECK_TTL !== 'number') window.PRAVO_ID_CHECK_TTL = 15000;
if (typeof window.PRAVO_ID_CHECK_MS !== 'number') window.PRAVO_ID_CHECK_MS = 2500;
if (typeof window.PRAVO_LIC_TRACE !== 'boolean') window.PRAVO_LIC_TRACE = true;

// ── Трассировка (кольцевой буфер, переживает перезагрузку скрипта) ──
var _pravoTrBuf = window.__pravoLicTrace || (window.__pravoLicTrace = []);
var _pravoTrSeq = window.__pravoLicTraceSeq || 0;
var _pravoTrPrev = '', _pravoTrPrevAt = 0, _pravoTrSkipped = 0, _pravoLicFail = null;
function _pravoTrStr(v) {
    try {
        if (v === undefined) return 'undefined';
        if (v === null) return 'null';
        if (typeof v === 'string') return v;
        if (typeof v === 'function') return 'fn';
        if (v instanceof Error) return (v.name || 'Error') + ': ' + v.message;
        return JSON.stringify(v);
    } catch (e) { return String(v); }
}
function _pravoTrEmit(body) {
    var d = new Date(), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var ts = p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '.' + ('00' + d.getMilliseconds()).slice(-3);
    var line = '#' + (++_pravoTrSeq) + ' ' + ts + ' ' + body;
    window.__pravoLicTraceSeq = _pravoTrSeq;
    _pravoTrBuf.push(line);
    if (_pravoTrBuf.length > 400) _pravoTrBuf.splice(0, _pravoTrBuf.length - 400);
    try { console.log('[PRAVO][LIC] ' + line); } catch (e) {}
}
function _pravoTr(tag) {
    if (window.PRAVO_LIC_TRACE === false) return;
    try {
        var parts = [];
        for (var i = 1; i < arguments.length; i++) parts.push(_pravoTrStr(arguments[i]));
        var body = tag + (parts.length ? ' | ' + parts.join(' | ') : '');
        var now = Date.now();
        if (body === _pravoTrPrev && now - _pravoTrPrevAt < 1500) { _pravoTrSkipped++; _pravoTrPrevAt = now; return; }
        if (_pravoTrSkipped) { _pravoTrEmit('… предыдущая запись повторилась ещё ' + _pravoTrSkipped + ' раз(а)'); _pravoTrSkipped = 0; }
        _pravoTrPrev = body; _pravoTrPrevAt = now;
        _pravoTrEmit(body);
    } catch (e) {}
}
function _pravoNickInfo(n) {
    if (n === undefined || n === null) return String(n);
    var s = String(n), out = JSON.stringify(s) + ' (длина ' + s.length + ')';
    if (/[^A-Za-z0-9_]/.test(s)) { var codes = []; for (var i = 0; i < s.length && i < 40; i++) codes.push(s.charCodeAt(i)); out += ' коды=[' + codes.join(',') + ']'; }
    return out;
}
window.__pravoLic = {
    trace: function (n) { return n ? _pravoTrBuf.slice(-n) : _pravoTrBuf.slice(); },
    traceText: function (n) { return (n ? _pravoTrBuf.slice(-n) : _pravoTrBuf).join('\n'); },
    lastFail: function () { return _pravoLicFail; },
    diag: function () { return { last: _lastGiveLicData, idOk: _pravoIdOk, idq: !!_pravoIdq, why: _pravoIdWhy, lastResolve: _pravoLastResolve, flood: { rate: _pravoFlood.rate } }; }
};

// ── Ники ──
function _pravoStripListPrefix(s) { return String(s === undefined || s === null ? '' : s).replace(/^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?(?:\d+\s*[.)]\s*)?/, '').trim(); }
function _pravoNormNick(s) { return _pravoStripListPrefix(s).split(' ').join('_').toLowerCase(); }
function _pravoSameNick(name, want) {
    var raw = _pravoStripListPrefix(name).toLowerCase();
    want = _pravoNormNick(want);
    if (raw === want) return true;
    var t = raw.split(/\s+/);
    return t.length > 1 && t[t.length - 1] === want;   // перед ником стоит префикс (время и т.п.)
}
// ── Ник цели ПОСЛЕДНЕЙ выдачи ──
// ID в SA-MP переиспользуются, поэтому ник запоминаем в момент /givelic: ответ сервера на «/id <ID>» (verifiedNick),
// а если сервер не ответил — ник из меню игрока (hintRaw). Ответы сервера («штрафы», «нет денег»…) ника не содержат — берём запомненный.
function _pravoLastRaw(id) {
    var l = _lastGiveLicData;
    return (l && l.nickFresh && String(l.targetId) === String(id) && l.rawNick) ? l.rawNick : null;
}
function _pravoLastNickRaw() { var l = _lastGiveLicData; return l ? _pravoLastRaw(l.targetId) : null; }
function _pravoRefreshLastNick() {
    var l = _lastGiveLicData; if (!l) return;
    var rn = _pravoStripListPrefix(l.verifiedNick || l.hintRaw || '') || null;
    l.rawNick = rn; l.nickFresh = true; l.nickAt = Date.now();
    if (rn) l.nick = String(rn).split('_').join(' ');
    _pravoTr('GIVE/ник цели', 'ID ' + l.targetId, 'ник: ' + (rn || '—'), 'источник: ' + (l.verifiedNick ? 'сервер (/id)' : (l.hintRaw ? 'меню игрока' : 'нет')));
    var w = l._nw || []; l._nw = [];
    for (var i = 0; i < w.length; i++) { try { w[i](l.rawNick); } catch (er) {} }
}
// cb(rawНик|null): сразу, если ник последней выдачи уже определён, иначе — как только определится
function _pravoWhenNick(id, cb) {
    var l = _lastGiveLicData;
    if (l && String(l.targetId) === String(id)) {
        if (l.nickFresh) return cb(l.rawNick);
        if (l._nw) { l._nw.push(cb); return; }
    }
    cb(null);
}
function _pravoAddr(id) { var raw = _pravoLastRaw(id); return raw ? raw.split('_').join(' ') : ('Жетон ' + id); }
// Ник для показа: «Имя_Фамилия» → «Имя Фамилия» (из подсказки, иначе ник последней выдачи)
function _pravoNickDisp(id, hint) {
    var n = _pravoStripListPrefix(hint) || _pravoLastRaw(id);
    return n ? _pravoStripListPrefix(n).split('_').join(' ') : '';
}

// ── Серверный /id ──
var _PRAVO_ID_LINE_RE = /^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?(?:\d+\s*[.)]\s*)?(.*?),\s*ID:\s*(\d+),\s*уровень:/;   // «[время] N. Ник, ID: …» → группа 1 = Ник
var _pravoIdq = null;                          // идущая проверка: { id, want, cb, timer, sentAt, byNick }
var _pravoIdOk = { id: null, name: '', at: 0 };   // последняя подтверждённая серверная пара ник↔ID
var _pravoIdWhy = '';                          // почему последний поиск не удался: none | timeout | flood | busy
var _pravoLastResolve = null;
function _pravoSrvWhy() {
    return _pravoIdWhy === 'none' ? 'игрока с таким ником нет (маска/фейк-ник?)' : _pravoIdWhy === 'timeout' ? 'сервер не ответил на /id' : _pravoIdWhy === 'flood' ? 'антифлуд сервера, повторите' : _pravoIdWhy === 'busy' ? 'предыдущая проверка ещё идёт' : 'не удалось определить ID';
}
function _pravoWhenFloodFree(n, fn) {          // ждём, пока антифлуд пропустит n команд подряд
    (function go() {
        var w = _pravoFloodWait(n);
        if (w > 0) { setTimeout(go, w + 5); return; }
        fn();
    })();
}
function _pravoIdCheckFinish(res) {
    var q = _pravoIdq; if (!q) return;
    clearTimeout(q.timer); _pravoIdq = null;
    _pravoTr('ID/ПРОВЕРКА', q.byNick ? 'поиск по нику' : 'ID ' + q.id, 'ждали ник: ' + (q.want || '—'),
        'итог: ' + (res.ok === true ? 'СОВПАЛО' : res.ok === false ? 'ОТКАЗ ' + res.reason : 'нет ответа ' + res.reason),
        res.name ? 'сервер назвал: ' + res.name : '', 'за ' + (q.sentAt ? Date.now() - q.sentAt : 0) + 'мс');
    try { q.cb(res); } catch (e) { console.warn('[PRAVO][LIC] idCheck cb:', e); }
}
// cb({ok:true,name} | {ok:false,reason:'mismatch'|'none'|'busy',name?} | {ok:null,reason:'timeout'|'flood'})
function _pravoVerifyTarget(id, nick, cb) {
    if (window.PRAVO_ID_CHECK === false) return cb({ ok: true, skipped: true, name: '' });
    id = String(id).trim();
    var want = nick ? _pravoNormNick(nick) : '';
    var ttl = Number(window.PRAVO_ID_CHECK_TTL) || 0;
    if (_pravoIdOk.id === id && Date.now() - _pravoIdOk.at < ttl && (!want || _pravoSameNick(_pravoIdOk.name, want))) {
        _pravoTr('ID/ПРОВЕРКА', 'ID ' + id, 'уже подтверждён сервером ' + (Date.now() - _pravoIdOk.at) + 'мс назад', _pravoIdOk.name);
        return cb({ ok: true, cached: true, name: _pravoIdOk.name });
    }
    if (_pravoIdq) return cb({ ok: false, reason: 'busy' });   // предыдущая проверка ещё идёт (двойной тап)
    _pravoIdq = { id: id, want: want, cb: cb, timer: null, sentAt: 0 };
    var q = _pravoIdq;
    _pravoWhenFloodFree(2, function () {           // /id + следующая команда не должны упереться в «Не флудите»
        if (_pravoIdq !== q) return;
        q.sentAt = Date.now();
        q.timer = setTimeout(function () { if (_pravoIdq === q) _pravoIdCheckFinish({ ok: null, reason: 'timeout' }); }, Number(window.PRAVO_ID_CHECK_MS) || 2500);
        _pravoSendCmd('/id ' + id);
    });
}
// cb({ok:true,id,name} | {ok:false,reason:'none'|'busy'} | {ok:null,reason:'timeout'|'flood'})
function _pravoLookupIdByNick(nick, cb) {
    var want = _pravoNormNick(nick || '');
    if (!want) return cb({ ok: false, reason: 'none' });
    var ttl = Number(window.PRAVO_ID_CHECK_TTL) || 0;
    if (_pravoIdOk.id !== null && Date.now() - _pravoIdOk.at < ttl && _pravoSameNick(_pravoIdOk.name, want)) {   // сервер только что сам назвал эту пару
        _pravoTr('ID/ПОИСК', _pravoNickInfo(nick), 'из подтверждения сервера ' + (Date.now() - _pravoIdOk.at) + 'мс назад', 'ID ' + _pravoIdOk.id);
        return cb({ ok: true, id: _pravoIdOk.id, name: _pravoIdOk.name, cached: true });
    }
    if (_pravoIdq) return cb({ ok: false, reason: 'busy' });
    _pravoIdq = { id: null, byNick: true, want: want, cb: cb, timer: null, sentAt: 0 };
    var q = _pravoIdq;
    _pravoWhenFloodFree(2, function () {
        if (_pravoIdq !== q) return;
        q.sentAt = Date.now();
        q.timer = setTimeout(function () { if (_pravoIdq === q) _pravoIdCheckFinish({ ok: null, reason: 'timeout' }); }, Number(window.PRAVO_ID_CHECK_MS) || 2500);
        _pravoSendCmd('/id ' + _pravoStripListPrefix(nick).split(' ').join('_'));
    });
}
// cb(id|null) — id строкой; при неудаче причина в _pravoSrvWhy()
function _pravoResolveId(nick, cb) {
    _pravoIdWhy = '';
    _pravoLookupIdByNick(nick, function (res) {
        var id = null;
        if (res.ok === true && res.id !== undefined && res.id !== null) {
            id = String(res.id);
            _pravoLastResolve = { nick: nick, id: id, how: 'сервер /id (' + (res.name || '') + ')', at: Date.now() };
            console.log('[PRAVO] ID цели:', nick, '→', id, '| сервер /id');
            _pravoTr('ID/НАЙДЕН', _pravoNickInfo(nick), '→ ID ' + id);
        } else {
            _pravoIdWhy = res.reason || 'timeout';
            _pravoTr('ID/НЕ НАЙДЕН', _pravoNickInfo(nick), 'сервер /id: ' + _pravoIdWhy);
            _pravoLicFail = { at: new Date().toISOString(), nick: nick, why: _pravoSrvWhy(), trace: _pravoTrBuf.slice(-60) };
        }
        cb(id);
    });
}
// Разбор строк чата: ответ сервера на нашу проверку «/id …» (вызывается из обработчика чата)
function _pravoIdCheckOnChat(clean) {
    var q = _pravoIdq; if (!q || !q.sentAt) return;
    var m = _PRAVO_ID_LINE_RE.exec(clean);
    if (q.byNick) {   // ищем ID по нику: берём строку с ТОЧНО этим ником (частичные совпадения игнорируем)
        if (m) {
            var nm = _pravoStripListPrefix(m[1]);
            if (_pravoSameNick(nm, q.want)) { _pravoIdOk = { id: m[2], name: nm, at: Date.now() }; _pravoIdCheckFinish({ ok: true, id: m[2], name: nm }); }
        } else if (clean.indexOf('Такого игрока нет') !== -1) _pravoIdCheckFinish({ ok: false, reason: 'none' });
        else if (clean.indexOf('Не флудите') !== -1 || clean.indexOf('Пожалуйста, подождите несколько секунд') !== -1) _pravoIdCheckFinish({ ok: null, reason: 'flood' });
        return;
    }
    if (m) {
        if (m[2] !== q.id) return;                         // строка про другого игрока
        var name = _pravoStripListPrefix(m[1]);
        if (!q.want || _pravoSameNick(name, q.want)) { _pravoIdOk = { id: q.id, name: name, at: Date.now() }; _pravoIdCheckFinish({ ok: true, name: name }); }
        else { _pravoIdOk = { id: null, name: '', at: 0 }; _pravoIdCheckFinish({ ok: false, reason: 'mismatch', name: name }); }
        return;
    }
    if (clean.indexOf('Такого игрока нет') !== -1) { _pravoIdOk = { id: null, name: '', at: 0 }; _pravoIdCheckFinish({ ok: false, reason: 'none' }); }
    else if (clean.indexOf('Не флудите') !== -1 || clean.indexOf('Пожалуйста, подождите несколько секунд') !== -1) _pravoIdCheckFinish({ ok: null, reason: 'flood' });
}
// true — можно слать /givelic. Иначе уже показано уведомление.
function _pravoIdGuardPass(res, id, nick) {
    if (res.ok === true) return true;
    var who = nick ? _pravoStripListPrefix(nick).split('_').join(' ') : '';
    if (res.ok === false) {
        if (res.reason === 'busy') return false;
        if (res.reason === 'none') gtAdd('~r~ID ' + id + '~n~~w~Игрока с таким ID нет — выдача отменена', 4500, 3);
        else gtAdd('~r~Не тот игрок~n~~w~ID ' + id + ' сейчас у ' + _pravoStripListPrefix(res.name).split('_').join(' ') + (who ? ', а нужен ' + who : '') + ' — выдача отменена', 6000, 3);
        return false;
    }
    if (window.PRAVO_ID_CHECK_STRICT) { gtAdd('~r~Проверка /id~n~~w~Сервер не ответил — выдача отменена', 4000, 3); return false; }
    gtAdd('~y~Проверка /id~n~~w~Сервер не ответил — выдаю без проверки', 2500, 3);
    return true;
}
function _pravoHassleRefresh(tid, ms) {
    setTimeout(function () { try { _pravoUpdateHassleInteraction(tid); } catch (e) {} }, ms || 0);
}
// ID введён вручную: сначала узнаём у сервера, чей он, и показываем ник в заголовке диалога выбора типа
function _pravoShowTypeDialogChecked(id) {
    id = String(id).trim();
    if (!/^\d+$/.test(id)) {
        gtAdd('~r~Выдача лицензии~n~~w~ID должен быть числом', 3000, 3);
        setTimeout(function () { window.showGiveLicIdInputDialog(); }, 0);
        return;
    }
    _pravoVerifyTarget(id, '', function (res) {
        if (res.ok === true) return window.showGiveLicTypeDialog(id, res.name || '', true);
        if (res.ok === false && res.reason !== 'busy') { _pravoIdGuardPass(res, id, ''); setTimeout(function () { window.showGiveLicIdInputDialog(); }, 0); return; }
        window.showGiveLicTypeDialog(id, '', true);   // сервер не ответил — как раньше, без ника
    });
}
// Выдача по индексу типа: /id-проверка → /givelic <ID> <тип> <цена>; запоминает данные для перевыдачи и авто-ответов
function _pravoGiveByIndex(targetId, idx, nickHint) {
    var c = _GIVE_LIC_TYPES[idx];
    if (!c || targetId === null || targetId === undefined || targetId === '' || targetId === -1) return false;
    var tid = String(targetId).trim();
    nickHint = _pravoStripListPrefix(nickHint);
    _pravoVerifyTarget(tid, nickHint, function (res) {   // сверка ник ↔ ID у сервера (/id) — только потом /givelic
        if (!_pravoIdGuardPass(res, tid, nickHint)) { _pravoHassleRefresh(tid, 0); return; }
        _pravoWhenFloodFree(1, function () {
            var vn = (res.ok === true && !res.skipped && res.name) ? res.name : null;
            var hint = nickHint || vn || '';
            var cmd = '/givelic ' + tid + ' ' + c.type + ' ' + c.price;
            var nk = _pravoNickDisp(tid, hint);
            console.log('[GIVELIC] Отправка команды: ' + cmd + ' | ник: ' + (nk || '—'));
            _pravoTr('GIVE/отправка', cmd, 'ID ' + tid, 'ник: ' + (nk || '—'), 'тип: ' + c.name, vn ? 'проверено /id' : 'без проверки');
            _pravoSendCmd(cmd);
            _lastGiveLicData = { targetId: tid, type: c.type, price: c.price, name: c.name, nick: nk, at: Date.now(), rawNick: null, nickFresh: false, _nw: [], hintRaw: hint || null, verifiedNick: vn };
            window._lastGiveLicData = _lastGiveLicData;
            _pravoRefreshLastNick();
            _pravoHassleRefresh(tid, 350);
        });
    });
    return true;
}
window._pravoResolveId = _pravoResolveId;
window._pravoSrvWhy = _pravoSrvWhy;
window._pravoVerifyTarget = _pravoVerifyTarget;
window._pravoGiveByIndex = _pravoGiveByIndex;
window._pravoIdCheckOnChat = _pravoIdCheckOnChat;

// ▼▼▼ [TEST] ID ИЗ СПИСКА ИГРОКОВ — НАЧАЛО (чтобы убрать: удалить всё до «КОНЕЦ») ▼▼▼
// Перехватывает _pravoLookupIdByNick (ник → ID) и _pravoVerifyTarget (ID → ник):
// сначала берёт ответ из списка игроков движка (без команд в чат), а если список не
// ответил или игрока в нём нет — вызывает прежнюю проверку через /id.
// Выключить без удаления: window.PRAVO_ID_FROM_LIST = false
(function () {
    if (typeof window.PRAVO_ID_FROM_LIST !== 'boolean') window.PRAVO_ID_FROM_LIST = true;
    var WAIT_MS = 1200;    // сколько ждать список до перехода на /id
    var FRESH_MS = 1500;   // столько полученный список считается свежим
    var cache = null, waiters = [], timer = null, busy = false;

    function toArray(v) {
        if (!v) return [];
        if (Array.isArray(v)) return v;
        return Array.from({ length: Number(v.length || v.count) || 0 }, function (_, i) { return v[i]; });
    }
    function finish(list) {
        clearTimeout(timer); timer = null;
        try {   // выключаем обновление списка, только если его сейчас никто не смотрит
            if (window.setPlayersListActive && !window.getInterfaceStatus('PlayersOnline') && !window.getInterfaceStatus('MainMenu'))
                window.setPlayersListActive(false);
        } catch (e) {}
        var w = waiters; waiters = [];
        w.forEach(function (cb) { try { cb(list); } catch (e) { console.warn('[PRAVO][LIST]', e); } });
    }
    function receive(data) {
        if (!data) return;
        try {
            if (typeof data === 'string') data = JSON.parse(data);
            var list = toArray(data.players).slice();
            if (data.local) list.push(data.local);
            if (!list.length) return;
            cache = { list: list, at: Date.now() };
            if (timer) finish(list);
        } catch (e) { console.warn('[PRAVO][LIST] разбор списка:', e); }
    }
    // cb(массив игроков | null). Один запрос на всех ждущих, без интервалов и повторов.
    function getList(cb) {
        if (cache && Date.now() - cache.at < FRESH_MS) return cb(cache.list);
        waiters.push(cb);
        if (timer) return;
        timer = setTimeout(function () { finish(null); }, WAIT_MS);
        try {
            if (window.setPlayersListActive) window.setPlayersListActive(true);
            window.updatePlayerList();
        } catch (e) { finish(null); }
    }

    // Ответ движка приходит одним из двух путей — слушаем оба
    var prevOnList = window.onUpdatePlayersList;
    window.onUpdatePlayersList = function (e) {
        receive(e);
        if (typeof prevOnList === 'function') return prevOnList.apply(this, arguments);
    };
    window.__pravoListRefSink = function () { receive(window.playersListRef); };
    try {
        if (!window.__pravoListRefHooked && window.engine && window.engine.on) {
            window.__pravoListRefHooked = true;
            window.engine.on('PlayersListUpdated', function () { window.__pravoListRefSink(); });
        }
    } catch (e) {}

    var oldLookup = _pravoLookupIdByNick;
    _pravoLookupIdByNick = function (nick, cb) {
        var want = _pravoNormNick(nick || '');
        if (window.PRAVO_ID_FROM_LIST === false || !want) return oldLookup(nick, cb);
        if (busy) return cb({ ok: false, reason: 'busy' });
        busy = true;
        getList(function (list) {
            busy = false;
            var p = list && list.find(function (x) { return x && _pravoSameNick(x.name, want); });
            if (!p) { _pravoTr('СПИСОК', 'ник ' + want, list ? 'не найден → /id' : 'нет ответа → /id'); return oldLookup(nick, cb); }
            _pravoTr('СПИСОК', 'ник ' + want, '→ ID ' + p.id);
            cb({ ok: true, id: String(p.id), name: String(p.name) });
        });
    };

    var oldVerify = _pravoVerifyTarget;
    _pravoVerifyTarget = function (id, nick, cb) {
        if (window.PRAVO_ID_FROM_LIST === false || window.PRAVO_ID_CHECK === false) return oldVerify(id, nick, cb);
        if (busy) return cb({ ok: false, reason: 'busy' });
        busy = true;
        var tid = String(id).trim();
        getList(function (list) {
            busy = false;
            var p = list && list.find(function (x) { return x && String(x.id) === tid; });
            if (!p) { _pravoTr('СПИСОК', 'ID ' + tid, list ? 'не найден → /id' : 'нет ответа → /id'); return oldVerify(id, nick, cb); }
            var name = String(p.name);
            var ok = !nick || _pravoSameNick(name, nick);
            _pravoTr('СПИСОК', 'ID ' + tid, name, ok ? 'совпало' : 'ДРУГОЙ ИГРОК');
            cb(ok ? { ok: true, name: name } : { ok: false, reason: 'mismatch', name: name });
        });
    };
    window._pravoVerifyTarget = _pravoVerifyTarget;
})();
// ▲▲▲ [TEST] ID ИЗ СПИСКА ИГРОКОВ — КОНЕЦ ▲▲▲
// ── END ПРОВЕРКА НИК ↔ ID ЧЕРЕЗ /id ───────────────────────────────────────

// Хоткей открытия меню МВД — настраивается установщиком через MENU_KEY (по умолчанию Alt+0)
var MENU_KEY = "Alt+0";
// Хоткей авто-перевыдачи лицензии — настраивается установщиком (по умолчанию Alt+R)
var REISSUE_KEY = "Alt+R";
// Хоткей прямого открытия диалога /givelic — настраивается установщиком (пусто = отключено)
var GIVELIC_KEY = "";
// Флаг "Помощник лицензёра" — патчится установщиком через LoadPravo.js (false = выключено)
var LICENSOR_HELPER_ENABLED = false;
// Прокидываем наружу чтобы LoadPravo.js мог получить актуальное значение
window.LICENSOR_HELPER_ENABLED = LICENSOR_HELPER_ENABLED;
// Скрытые пункты меню «Повседневная» — настраивается установщиком
var MENU_HIDDEN_ITEMS = [];
// Биндинги прямого вызова пунктов меню — настраивается установщиком
// Формат: { "greeting": "Alt+G", "cuffing": "Alt+C", ... }
var MENU_BINDS = {};
// Порядок пунктов меню «Повседневная» — настраивается установщиком
// Формат: ["greeting","cuffing","checkDocuments",...] (пусто = по умолчанию)
var MENU_ORDER = [];
// Пункты меню, после которых шлём "/c 60" и закрываем диалог "Точное время" через 1.5с
// Формат: ["greeting","fine",...] (пусто = выключено везде) — настраивается установщиком
var MENU_TIMER_ITEMS = [];

// Флаг: ждём диалог "Точное время" именно как ОТВЕТ на нашу команду "/c 60" после отыгровки.
let _awaitingTimerDialog = false;
let _timerDialogResetTO = null;
// Флаг: диалог "Точное время" сейчас открыт — ждём зелёного сообщения "Снимок экрана сохранен" для закрытия
let _timerDialogOpen = false;
// Флаг: Dokladi был открыт до доклада — восстановить его после закрытия "Точное время"
let _timerDokladiWasOpen = false;

// Таймер после отыгровки: "/c 60" (латинская C, слитно) + автозакрытие диалога "Точное время" Если для конкретного пункта включено в устано...
function runPostActionTimer(actionKey) {
    if (!Array.isArray(MENU_TIMER_ITEMS) || !MENU_TIMER_ITEMS.includes(actionKey)) return;
    sendChatInput("/c 60");
    console.log(`[AHK-TIMER] "${actionKey}": отправлена команда /c 60`);
    // Взводим флаг ожидания — закрыть можно только диалог, пришедший, пока флаг взведён
    _awaitingTimerDialog = true;
    if (_timerDialogResetTO) clearTimeout(_timerDialogResetTO);
    // Если сервер по какой-то причине не прислал диалог за 5с — снимаем флаг,
    // чтобы случайный более поздний "Точное время" не закрылся по ошибке
    _timerDialogResetTO = setTimeout(() => { _awaitingTimerDialog = false; }, 5000);
}

// Применяем порядок пунктов если задан
(function() {
    if (!MENU_ORDER || !MENU_ORDER.length) return;
    var ordered = [];
    // Сначала — пункты в заданном порядке
    MENU_ORDER.forEach(function(action) {
        var found = povsednevOptions.find(function(o) { return o.action === action; });
        if (found) ordered.push(found);
    });
    // Затем — любые пункты которых не было в MENU_ORDER (новые, добавленные позже)
    povsednevOptions.forEach(function(o) {
        if (!ordered.find(function(x) { return x.action === o.action; })) {
            ordered.push(o);
        }
    });
    // Переписываем массив на месте чтобы все ссылки на povsednevOptions остались валидны
    povsednevOptions.length = 0;
    ordered.forEach(function(o) { povsednevOptions.push(o); });
})();

// Вспомогательная функция: проверяет совпадение e с комбо-строкой вида "Alt+G"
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
    var _ok = _hkMainMatch(e, h.main);
    if (_ok && e.type === 'keydown' && window.__hkGuard) window.__hkGuard.arm(e);   // HK-GUARD: символ клавиши не должен попасть в диалог
    return _ok;
}
// Печатаем в чате/поле ввода — «голые» клавиши не должны срабатывать как бинд
function _hkTyping(e) {
    var t = e.target; if (!t || !t.tagName) return false;
    var editable = t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
    return editable && !e.altKey && !e.ctrlKey;
}
// ── HK-GUARD: хоткей открывает диалог, но символ самой клавиши НЕ попадает в поле ввода ──
// Причина утечки: диалог (addDialogInQueue) открывается прямо внутри keydown и сразу получает фокус,
// поэтому keypress / beforeinput / автоповтор / «запоздавший» символ той же клавиши падает в новое поле.
// Решение: при совпадении хоткея (_hkMatch → __hkGuard.arm) физическая клавиша (e.code) помечается «занятой»
// на время удержания (+ короткий хвост после отпускания), и любой ввод её символа в поля глушится.
(function() {
    if (window.__hkGuard) return;
    var GRACE = 300, MAX_HOLD = 5000;          // хвост после keyup, мс / страховка от залипания
    var armed = {};                            // e.code -> { ev, key, lat, t, up }
    var snap = (typeof WeakMap === 'function') ? new WeakMap() : null;   // поле -> последнее «законное» значение
    function now() { return Date.now(); }
    function isText(t) {
        if (!t || !t.tagName) return false;
        if (t.isContentEditable || t.tagName === 'TEXTAREA') return true;
        if (t.tagName !== 'INPUT') return false;
        var ty = String(t.type || 'text').toLowerCase();
        return ty === 'text' || ty === 'password' || ty === 'search' || ty === 'number' || ty === 'tel' || ty === 'email' || ty === 'url';
    }
    function codeChar(code) {                  // латинский символ физической клавиши: Digit7→7, KeyG→g
        var m = /^(?:Digit|Numpad)([0-9])$/.exec(code) || /^Key([A-Z])$/.exec(code);
        return m ? m[1].toLowerCase() : '';
    }
    function live(code) {
        var a = armed[code]; if (!a) return null;
        var n = now();
        if ((a.up && n - a.up > GRACE) || n - a.t > MAX_HOLD) { delete armed[code]; return null; }
        return a;
    }
    function hit(ch) {                         // есть ли активная клавиша, чей символ == ch
        ch = String(ch || '').toLowerCase(); if (!ch) return null;
        for (var c in armed) {
            var a = live(c); if (!a) continue;
            if (ch === a.key || ch === a.lat) return a;
        }
        return null;
    }
    function hasArmed() { for (var c in armed) if (live(c)) return true; return false; }
    function kill(e) { e.preventDefault(); e.stopImmediatePropagation(); }
    function arm(e) {
        if (!e || e.type !== 'keydown' || !e.code || e.code === 'Unidentified') return;
        var k = (typeof e.key === 'string' && e.key.length === 1) ? e.key.toLowerCase() : '';
        armed[e.code] = { ev: e, key: k, lat: codeChar(e.code), t: now(), up: 0 };
    }

    // автоповтор удерживаемой клавиши (в т.ч. если Alt уже отпущен) — в поле не пускаем
    window.addEventListener('keydown', function(e) {
        var a = armed[e.code] && live(e.code);
        if (!a || e === a.ev) return;
        if (!e.repeat) { delete armed[e.code]; return; }   // это новое нажатие (keyup потерялся) — не блокируем
        if (!isText(e.target)) return;
        a.t = now(); kill(e);
    }, true);
    window.addEventListener('keyup', function(e) {
        var a = armed[e.code]; if (!a) return;
        a.up = now();
        setTimeout(function() { if (armed[e.code] === a) delete armed[e.code]; }, GRACE + 20);
    }, true);
    window.addEventListener('keypress', function(e) {
        if (!isText(e.target)) return;
        var ch = (typeof e.key === 'string' && e.key.length === 1) ? e.key : (e.charCode ? String.fromCharCode(e.charCode) : '');
        if (hit(ch)) kill(e);
    }, true);
    window.addEventListener('beforeinput', function(e) {
        if (!isText(e.target) || e.inputType !== 'insertText' || !e.data || e.data.length !== 1) return;
        if (hit(e.data)) kill(e);
    }, true);

    // запасной путь: символ всё-таки попал в value (движок/CEF вставил мимо keydown) — откатываем к снимку
    window.addEventListener('focusin', function(e) {
        var el = e.target; if (snap && el && typeof el.value === 'string') snap.set(el, el.value);
    }, true);
    window.addEventListener('input', function(e) {
        var el = e.target; if (!snap || !el || typeof el.value !== 'string') return;
        var cur = el.value, prev = snap.has(el) ? snap.get(el) : '';   // снимка нет → считаем, что поле было пустым
        if (cur !== prev && hasArmed()) {
            var max = Math.min(prev.length, cur.length), pre = 0, suf = 0;
            while (pre < max && prev.charAt(pre) === cur.charAt(pre)) pre++;
            while (suf < max - pre && prev.charAt(prev.length - 1 - suf) === cur.charAt(cur.length - 1 - suf)) suf++;
            var added = cur.slice(pre, cur.length - suf), removed = prev.slice(pre, prev.length - suf);
            if (!removed && added.length === 1 && hit(added)) {
                el.value = prev;
                try { el.setSelectionRange(pre, pre); } catch (_e) {}
                e.stopImmediatePropagation();   // Vue-обработчик поля не увидит символ
                return;
            }
        }
        snap.set(el, cur);
    }, true);
    window.addEventListener('blur', function() { armed = {}; });   // окно потеряло фокус — keyup может не прийти

    window.__hkGuard = { arm: arm, active: hasArmed };
})();
function _matchesCombo(e, combo) { return _hkMatch(e, combo); }

// Диспетчер прямых биндингов пунктов меню «Повседневная»: клавиатура, колесо, боковые/средняя кнопки мыши
function _menuBindsDispatch(e) {
    if (!pravoSkins.includes(skinId)) return; // все хоткеи работают только при правительственном скине
    if (e.type === 'keydown' && (e.repeat || _hkTyping(e))) return;
    if (MENU_BINDS && typeof MENU_BINDS === 'object') {
        for (var _action in MENU_BINDS) {
            if (!_matchesCombo(e, MENU_BINDS[_action])) continue;
            e.preventDefault && e.preventDefault();
            _runMenuAction(_action);
            break;
        }
    }
}
// Один запуск пункта меню — общий для биндов и кругового меню
function _runMenuAction(_action) {
    if (_action.charAt(0) === '/') { sendChatInput(_action); return; }
            var _opt = povsednevOptions.find(function(o){ return o.action === _action; });
            if (!_opt) { _pravoRunMenuBind(_action); return; }
            currentAction = _action;
            currentMenu = "povsednev"; // FIX: устанавливаем currentMenu чтобы диалог 668 сработал
            // FIX: СОБР-скин (15340) для greeting не требует ID — как в HandlePovsednevCommand
            var _isOmonSkin = false /* ПРАВО: нет ОМОН */;
            var _needsIdForThis = _opt.needsId && !(_action === 'greeting' && _isOmonSkin);
            if (_needsIdForThis) {
                // Открываем серверный диалог ввода ID (668) — нативный путь без MvdMenu
                setTimeout(function(){ showIdInputDialog(giveLicenseTo); }, 50);
            } else {
                executePovsednevAction(_action, giveLicenseTo || -1);
            }
}
window.addEventListener('keydown', function(e) { _menuBindsDispatch(e); }, true);

// Мышь/колесо для MENU_BINDS (раньше бинды ловили только клавиатуру)
(function() {
    var wheel = false, btn = false;
    for (var a in MENU_BINDS) {
        var h = _hkParse(MENU_BINDS[a]); if (!h) continue;
        if (h.main === 'wheelup' || h.main === 'wheeldown') wheel = true;
        else if (h.main === 'mousemiddle' || h.main === 'mouseback' || h.main === 'mouseforward') btn = true;
    }
    if (wheel) window.addEventListener('wheel', function(e) { _menuBindsDispatch(e); }, { passive: false, capture: true });
    if (btn) {
        var downAt = {}, CLICK_MAX_MS = 400; // удержание дольше = камера GTA, не бинд
        window.addEventListener('mousedown', function(e) { downAt[e.button] = Date.now(); }, true);
        window.addEventListener('mouseup', function(e) {
            var t0 = downAt[e.button]; downAt[e.button] = 0;
            if (t0 && Date.now() - t0 <= CLICK_MAX_MS) _menuBindsDispatch(e);
        }, true);
    }
})();

// ==================== КРУГОВОЕ МЕНЮ: оригинальный PlayerInteraction игры со своими пунктами ====================
var RADIAL_MENU = null;
(function() {
    if (window.__ahkRadialOff) window.__ahkRadialOff();
    var cfg = RADIAL_MENU, NAME = 'PlayerInteraction', FAV = 992000, FAV_KEY = 'ahkRadialFav_pravo';
    if (!cfg || cfg.off || !cfg.key) return;
    // fixed — кнопки, поставленные в установщике на места сердечек
    var items = (cfg.items || []).slice(0, 8), fixed = (cfg.favs || []).slice(0, 10);
    if (!items.some(Boolean) && !fixed.some(Boolean)) return;
    if (!items.length) items = [null];   // игре нужна хотя бы одна кнопка на самом круге
    var acts = {}, mine = false, prev = null, hooked = null, watch = null;
    function ui() { try { return window.interface(NAME); } catch (e) { return null; } }
    // savedFav — добавленное из игры клавишей H; на занятых установщиком слотах главнее установщик
    function savedFav() { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch (e) { return []; } }
    function loadFav() {
        var saved = savedFav(), out = [];
        for (var i = 0; i < 10; i++) out.push(fixed[i] || saved[i] || null);
        return out;
    }
    // избранное: приводим слоты компонента к нашим id и запоминаем
    function syncFav(removed) {
        var c = ui(); if (!c || !c.favorites) return;
        if (removed !== undefined && !fixed[removed]) c.favorites[removed] = null;
        var old = savedFav(), saved = [];
        for (var i = 0; i < 10; i++) {
            if (fixed[i]) {   // кнопка из установщика: из игры не удаляется и в память игры не пишется
                acts[FAV + i] = fixed[i].action;
                c.favorites[i] = { id: FAV + i, title: fixed[i].name, options: { id: FAV + i } };
                saved.push(old[i] || null);
                continue;
            }
            var f = c.favorites[i];
            if (!f) { saved.push(null); continue; }
            var a = acts[f.options ? f.options.id : f.id];
            acts[FAV + i] = a;
            c.favorites[i] = { id: FAV + i, title: f.title, options: { id: FAV + i } };
            saved.push({ name: f.title, action: a });
        }
        try { localStorage.setItem(FAV_KEY, JSON.stringify(saved)); } catch (e) {}
    }
    function release() {
        mine = false; window.__ahkRadialOpen = false; clearInterval(watch);
        if (window.sendClientEvent === hooked) { window.sendClientEvent = prev; sendClientEvent = prev; }
    }
    function run(a) { setTimeout(function() { _runMenuAction(a); }, 150); }
    // true = событие наше, на сервер не отправляем
    function handle(name, id, isCategory) {
        if (name === 'MenuInt_OnCloseInterface') { release(); return true; }
        if (String(name).indexOf('MenuInt_') !== 0 || !(id >= 990000)) return false;
        if (name === 'MenuInt_OnAddFavItem') setTimeout(function() { syncFav(); }, 0);
        else if (name === 'MenuInt_OnDeleteFavItem') syncFav(id - FAV);
        else if (isCategory) {
            var it = items[id - 990000];
            if (!it) return true;
            if (it.items) openFolder(it, id);
            else { ui().close(); run(it.action); }
        } else if (acts[id]) run(acts[id]);
        return true;
    }
    // пункты папки отдаём так же, как сервер: тогда игра сама ставит их под свою кнопку
    function openFolder(it, catId) {
        if (!it.items.length) return;
        var list = [];
        for (var j = 0; j < it.items.length; j++) {
            var s = it.items[j], id = 991000 + (catId - 990000) * 100 + j;
            if (s) acts[id] = s.action;
            list.push([0, s ? s.name : '', catId, id]);
        }
        ui().onServerResponse(JSON.stringify(['', list]));
    }
    // Ошибки самого компонента игры (PlayerInteraction.js) — правим только у своего круга
    function fixSectors(tries) {
        var vm = ui();
        if (!vm || !vm.$refs || !vm.$refs.inner) {
            if (mine && tries > 0) setTimeout(function() { fixSectors(tries - 1); }, 50);
            return;
        }
        var coords = vm.getCoords, select = vm.selectOption;
        // 1) кнопка сверху-слева: угол больше 360° не приводился к кругу — обводка рисовалась снизу
        vm.getCoords = function(r, a) { return coords.call(vm, r, a % (Math.PI * 2)); };
        // 2) пустые слоты: сектор поворачивался в обратную сторону — справа и слева смотрел не туда
        vm.getFreeRotate = function(n) { return vm.k * n * 180 / Math.PI; };
        // 3) мышь в центре круга: подсвечивалась (и нажималась) не та кнопка, в сторону которой показываешь
        vm.onMouseMove = function(e) {
            var box = vm.$refs.inner.getBoundingClientRect();
            var x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2;
            var n = (Math.round(Math.atan2(x, -y) * 4 / Math.PI) + 8) % 8;
            if (vm.menu[n] && vm.menu[n].title) vm.onMouseOver(n); else vm.hoveredOption = null;
        };
        vm.selectOption = function(e, n) { if (vm.menu[n]) return select.apply(vm, arguments); };
        // под кнопками из установщика прячем значок «убрать из избранного»
        if (!document.getElementById('ahk-radial-css')) {
            var css = document.createElement('style'); css.id = 'ahk-radial-css';
            css.textContent = '[data-ahk-fixed] .player-interaction-favorite__container{display:none!important}';
            document.head.appendChild(css);
        }
        var hearts = vm.$el && vm.$el.querySelectorAll ? vm.$el.querySelectorAll('.player-interaction-favorite') : [];
        fixed.forEach(function(f, i) { if (f && hearts[i]) hearts[i].setAttribute('data-ahk-fixed', ''); });
        vm.$forceUpdate();
    }
    function show() {
        if (window.getInterfaceStatus(NAME)) return;   // открыто меню самой игры
        acts = {};
        var favs = [], cats = [];
        loadFav().forEach(function(f, i) {
            if (!f) return;
            acts[FAV + i] = f.action;
            favs.push([0, f.name, 0, FAV + i, i]);
        });
        // пустые слоты отдаём без названия и значка, чтобы кнопки стояли там же, где в установщике
        for (var k = 0; k < items.length; k++) { var m = items[k]; cats.push([1, m ? m.name : '', m ? m.icon || 'Menu' : '', 990000 + k]); }
        prev = window.sendClientEvent;
        hooked = function(ev, name, id, flag) {
            if (mine && handle(name, id, flag)) return;
            return prev.apply(this, arguments);
        };
        window.sendClientEvent = hooked; sendClientEvent = hooked; mine = true;
        window.__ahkRadialOpen = true;
        window.openInterface(NAME, JSON.stringify(['', favs.concat(cats)]));
        fixSectors(40);
        clearInterval(watch);
        watch = setInterval(function() { if (!window.getInterfaceStatus(NAME)) release(); }, 500);
    }
    function onInput(e) {
        if (e.repeat || (e.type === 'keydown' && _hkTyping(e)) || !_hkMatch(e, cfg.key)) return;
        if (!pravoSkins.includes(skinId)) return; // как и бинды: только в правительственном скине
        e.preventDefault();
        if (mine && window.getInterfaceStatus(NAME)) ui().close(); else show();
    }
    var events = ['keydown', 'mouseup', 'wheel'];
    events.forEach(function(t) { window.addEventListener(t, onInput, true); });
    window.__ahkRadialOff = function() { release(); events.forEach(function(t) { window.removeEventListener(t, onInput, true); }); };
})();

// Обработчик горячих клавиш
window.addEventListener('keydown', function(e) {
    // Все хоткеи работают только при правительственном скине
    if (!pravoSkins.includes(skinId)) return;
    if (MENU_KEY && !e.repeat && !_hkTyping(e) && _hkMatch(e, MENU_KEY)) {
        sendChatInput('/dahk');
    }
    // Прямые биндинги пунктов меню — теперь обрабатываются в _menuBindsDispatch (capture, клавиатура + мышь)

    // Хоткей авто-перевыдачи лицензии (REISSUE_KEY) — только если AUTO_REISSUE_LIC включён
    if (REISSUE_KEY && (AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true)) {
        if (!e.repeat && !_hkTyping(e) && _hkMatch(e, REISSUE_KEY)) {
            e.preventDefault && e.preventDefault();
            // Тот же путь, что у мыши/колеса: если данных ещё нет — покажет подсказку, а не промолчит
            window._pravoDoReissue && window._pravoDoReissue();
        }
    }
    // Хоткей прямого открытия диалога выдачи лицензии (GIVELIC_KEY)
    if (GIVELIC_KEY && _isLicensorRank()) {
        if (!e.repeat && !_hkTyping(e) && _hkMatch(e, GIVELIC_KEY)) {
            e.preventDefault && e.preventDefault();
            window.showGiveLicIdInputDialog && window.showGiveLicIdInputDialog();
        }
    }
    // Хоткей свапа тазер ↔ дигл теперь регистрируется в LoadAhk.js
    // на основе настройки SWAP_KEY из установщика.
    // Прямые хоткеи здесь убраны — не дублируем.
    // Мышь/колесо для REISSUE_KEY и GIVELIC_KEY — НЕ здесь: keydown мышь не ловит.
    // Обработчики живут в LoadPravo.js.

}, true); // HK-CAPTURE: хоткеи ловим в фазе перехвата — диалог/поле не может съесть событие через stopPropagation

window.addEventListener('keydown', function(e) {
    if (!pravoSkins.includes(skinId)) return;
    // ==================== ALT — ПОКАЗАТЬ/СКРЫТЬ КУРСОР ПРИ ОТКРЫТОЙ КОНСОЛИ ====================
    if (e.keyCode === window.KEY_CODE_ALT) {
        const consoleRef = window.App && window.App.$refs && window.App.$refs.console;
        if (consoleRef && consoleRef.isOpened) {
            window.cursorStatus = !window.cursorStatus;
            window.setCursorStatus('Console', window.cursorStatus);
        }
    }
});

// ── Экспорт авто-перевыдачи для LoadPravo.js (мышь/колесо) ──────────────────
// LoadPravo.js регистрирует mousedown/mouseup/wheel для REISSUE_KEY и вызывает
// window._pravoDoReissue() — точно так же как LoadFsin.js вызывает
// window._fsinSwapTaserDeagle(). keydown здесь мышь не ловит никогда.
window._pravoDoReissue = function() {
    if (!(AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true)) return;
    if (!_lastGiveLicData) {
        gtAdd('~r~Авто-перевыдача~n~~w~Нет данных — сначала выдайте лицензию через меню', 3500, 3);
        // FIX: возвращаем Interactions — панель была закрыта перед вызовом, нужно восстановить
        setTimeout(function() { _pravoUpdateHassleInteraction(giveLicenseTo || -1); }, 200);
        return;
    }
    _pravoReissueLic({ hassle: true }); // мгновенно, либо в первый допустимый момент (антифлуд)
};
// ── END Экспорт авто-перевыдачи ──────────────────────────────────────────────

// ==================== НАТИВНАЯ A/D НАВИГАЦИЯ (TABLIST_HEADERS) ====================
// Диалоги с пагинацией используют стиль 5 (TABLIST_HEADERS) — движок сам добавляет A/D кнопки
// и вызывает OnMultiDialogClickNavigButton при их нажатии
const PAGINATED_DIALOG_IDS = [667];
let _lastPaginatedDialogId = null; // ID последнего открытого пагинированного диалога
let _navPending = false; // флаг: A/D навигация обработана, блокируем следующий OnDialogResponse(response=0)

// Перехватываем нативные A/D кнопки навигации TABLIST_HEADERS диалогов
const _origSendClientEventHandle = window.sendClientEventHandle;
window.sendClientEventHandle = function(event, ...args) {
    if (args[0] === 'OnMultiDialogClickNavigButton') {
        const direction = parseInt(args[1]); // 0 = назад (A), 1 = вперёд (D)
        const dlgId = parseInt(args[2]);
        if (PAGINATED_DIALOG_IDS.includes(dlgId)) {
            _navPending = true;
            setTimeout(() => { _navPending = false; }, 300);
            console.log(`[NAV] A/D dlg=${dlgId} dir=${direction}`);
            if (direction === 0) {
                // A — назад в родительское меню (одна страница — пагинации нет)
                if (dlgId === 667) {
                    lastMenuType = null; currentMenu = null;
                    setTimeout(() => showMvdSubMenu(giveLicenseTo), 50);
                }
            }
            // D — нет следующей страницы, ничего не делаем
            return;
        }
    }
    return _origSendClientEventHandle.call(this, event, ...args);
};
// ==================== END A/D ====================

// ==================== CHAT LOGGING HELPERS ====================
function normalizeColor(color) {
    let normalized = String(color).toUpperCase();
    if (normalized.startsWith('#')) normalized = normalized.slice(1);
    if (normalized.length === 8) normalized = normalized.slice(0, 6);
    return '0x' + normalized;
}
// Экранирует спецсимволы regex (на случай нестандартных ников)
function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
// ==================== END CHAT LOGGING HELPERS ====================

// ── Hassle: показать/обновить постоянный Interaction вместо хоткея ───────────
// Вызывается при загрузке профиля, открытии подменю, после выдачи/перевыдачи.
// targetId == -1 допустим — кнопка «Выдать лицензию» не привязана к конкретному игроку.
// Если МЫ не на Hassle (или нет активных функций) — закрывает наш Interaction.
function _pravoUpdateHassleInteraction(targetId) {
    // FIX: проверяем устройство ОПЕРАТОРА скрипта, а не цели.
    // Interaction нужен нам самим — когда мы на мобилке и не можем жать клавиши.
    var _isLocalHassle = !!(window.App && window.App.isMobile);

    if (!_isLocalHassle) {
        if (_pravoHassleIntOpen) {
            _pravoHassleIntOpen = false; // FIX: флаг ДО close, иначе closeInterface-хук зациклится
            try { window.closeInterface('Interactions'); } catch(e) {}
            console.log('[PRAVO] 📱 Hassle Interaction закрыт (мы на ПК, хоткеи доступны)');
        }
        return;
    }

    // Если скин не правительственный — закрываем наш Interaction и выходим
    if (!pravoSkins.includes(skinId)) {
        // FIX: проверяем реальный статус через getInterfaceStatus, а не только флаг.
        // _pravoHassleIntOpen может быть false если сервер успел сбросить флаг
        // через closeInterface-хук до того как trackSkinId это зафиксировал —
        // но панель при этом могла быть снова открыта сервером уже без нашего флага.
        var _intReallyOpen = typeof window.getInterfaceStatus === 'function'
            && window.getInterfaceStatus('Interactions');
        if (_pravoHassleIntOpen || _intReallyOpen) {
            _pravoHassleIntOpen = false;
            try { window.closeInterface('Interactions'); } catch(e) {}
            console.log('[PRAVO] 🚫 Hassle Interaction закрыт (не правительственный скин)');
        }
        return;
    }

    var _items = [];

    // ── НОВОЕ: кнопка главного меню АНК — всегда для Hassle ──
    _items.push([9900, 'АНК Меню (ПРАВИТЕЛЬСТВО)']);

    // Авто-перевыдача — показываем только если есть сохранённая цель
    if ((AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true) && _lastGiveLicData) {
        var _rNickRaw = _pravoLastNickRaw();
        var _rDisplay = _rNickRaw
            ? _rNickRaw.split('_').join(' ')
            : _lastGiveLicData.name;
        var _reissueLabel = 'Перевыдать на ' + _lastGiveLicData.name + ': ' + _rDisplay;
        _items.push([_PRAVO_INT_REISSUE, _reissueLabel]);
    }

    // Быстрая выдача — показываем если помощник лицензёра включён И звание Лицензёр.
    // На ПК есть хоткей GIVELIC_KEY, на Hassle клавиш нет — кнопка обязательна.
    // LICENSOR_HELPER_ENABLED теперь корректно патчится при Hassle-вставке через insert_hassle_code.
    if (_isLicensorRank() && (LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED)) {
        _items.push([_PRAVO_INT_GIVELIC, 'Выдать лицензию']);
    }

    // _items теперь НИКОГДА не пустой на Hassle (есть минимум кнопка АНК Меню)

    try {
        var _mergedItems = _items.concat(_pravoLastServerItems);

        // ─────────────────────────────────────────────────────────────────────
        // FIX МЕРЦАНИЕ: openInterface делает early-return если интерфейс уже
        // открыт (index.js: `if(getInterfaceStatus(e)||blockInterfaces)return`).
        // Поэтому при открытой панели обновляем список НАПРЯМУЮ через setInfo
        // на экземпляре компонента — без закрытия и повторного открытия.
        // openInterface используем только при первом открытии панели.
        // ─────────────────────────────────────────────────────────────────────
        var _icInst = window.interface && window.interface('Interactions');
        var _alreadyOpen = _pravoHassleIntOpen
            && _icInst
            && typeof window.getInterfaceStatus === 'function'
            && window.getInterfaceStatus('Interactions');

        if (_alreadyOpen) {
            // Панель открыта — обновляем список без перезагрузки (нет мерцания)
            _icInst.setInfo(JSON.stringify(_mergedItems));
            console.log('[PRAVO] 🔄 Hassle Interaction обновлён (setInfo, без перезагрузки)'
                + ': ' + _items.map(function(i){ return i[1]; }).join(' / ')
                + (_pravoLastServerItems.length ? ' + ' + _pravoLastServerItems.length + ' серверных' : ''));
        } else {
            // Панель закрыта — открываем её впервые
            window.openInterface('Interactions', JSON.stringify(_mergedItems));
            _pravoHassleIntOpen = true;
            console.log('[PRAVO] 📱 Hassle Interaction открыт'
                + (targetId && targetId != -1 ? ' для ID ' + targetId : ' (старт/ранг)')
                + ': ' + _items.map(function(i){ return i[1]; }).join(' / ')
                + (_pravoLastServerItems.length ? ' + ' + _pravoLastServerItems.length + ' серверных' : ''));
        }
    } catch(e) {
        console.warn('[PRAVO] ⚠️ Ошибка обновления Interactions:', e);
    }
}
window._pravoUpdateHassleInteraction = _pravoUpdateHassleInteraction;
// ── END _pravoUpdateHassleInteraction ────────────────────────────────────────

// ══════════════════════════════════════════════════════════════════════════════
// ПАТЧ: Interactions — всегда показываем наши пункты вместе с серверными.
//
// Проблема: движок вызывает component.setInfo(serverItems) НАПРЯМУЮ уже
// после того как openInterface отработал с нашим merged-списком —
// в результате наши пункты перезатираются.
// Решение: хукаем setInfo на экземпляре компонента сразу после его открытия,
// а после closeInterface восстанавливаем наши пункты.
// ══════════════════════════════════════════════════════════════════════════════

// ── Вспомогательная функция: строит массив наших пунктов ──────────────────
function _pravoGetOwnItems() {
    // FIX: если скин не правительственный — ничего не добавляем
    if (!pravoSkins.includes(skinId)) return [];
    var items = [];
    items.push([9900, 'АНК Меню (ПРАВИТЕЛЬСТВО)']);
    // Авто-перевыдача — показываем только если есть сохранённая цель
    if ((AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true) && _lastGiveLicData) {
        var _rNickRaw = _pravoLastNickRaw();
        var _rDisplay = _rNickRaw
            ? _rNickRaw.split('_').join(' ')
            : _lastGiveLicData.name;
        var _reissueLabel = 'Перевыдать на ' + _lastGiveLicData.name + ': ' + _rDisplay;
        items.push([_PRAVO_INT_REISSUE, _reissueLabel]);
    }
    if (typeof _isLicensorRank === 'function' && _isLicensorRank()
        && (LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED)) {
        items.push([_PRAVO_INT_GIVELIC, 'Выдать лицензию']);
    }
    return items;
}

// ── Хук setInfo на экземпляре компонента ──────────────────────────────────
// Устанавливается каждый раз после открытия Interactions.
// Перехватывает любой вызов setInfo (от движка, от сервера) и
// добавляет наши пункты поверх серверных.
function _pravoHookInteractionsSetInfo() {
    try {
        var _ic = window.interface && window.interface('Interactions');
        if (!_ic || _ic.__pravoSetInfoHooked) return false;

        var _origSI = _ic.setInfo;
        _ic.setInfo = function(rawData) {
            // Парсим входящие данные
            var serverItems = [];
            try {
                var d = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
                for (var k in d) {
                    var item = d[k];
                    // Поддержка обоих форматов: [type,title] и {type,title}
                    var tp = Array.isArray(item) ? item[0] : (item && item.type);
                    // Фильтруем наши пункты чтобы не дублировать
                    if (tp !== 9900 && tp !== _PRAVO_INT_REISSUE && tp !== _PRAVO_INT_GIVELIC) {
                        serverItems.push(Array.isArray(item) ? item : [item.type, item.title]);
                    }
                }
            } catch(_e) {}

            // FIX: сохраняем серверные пункты для восстановления после наших диалогов
            if (serverItems.length > 0) {
                _pravoLastServerItems = serverItems;
            }

            var pravoItems = _pravoGetOwnItems();
            var combined  = pravoItems.concat(serverItems);
            console.log('[PRAVO] 🔀 setInfo merged: '
                + pravoItems.length + ' наших + ' + serverItems.length + ' серверных');
            _origSI.call(this, combined);
        };
        _ic.__pravoSetInfoHooked = true;
        console.log('[PRAVO] ✅ Interactions.setInfo hooked');
        return true;
    } catch(_e) { return false; }
}
window._pravoHookInteractionsSetInfo = _pravoHookInteractionsSetInfo;

// ── Хуки openInterface и closeInterface ───────────────────────────────────
(function _patchInteractionsHooks() {
    // -- openInterface: передаём уже слитый список + сразу хукаем setInfo ---
    var _oiOrig = window.openInterface;
    window.openInterface = function(name, params) {
        if (name === 'Interactions' && !!(window.App && window.App.isMobile)) {
            // Парсим серверные пункты, отбрасываем наши (чтобы не дублировать)
            var serverItems = [];
            try {
                var _p = typeof params === 'string' ? JSON.parse(params) : (params || []);
                for (var _k in _p) {
                    var _it = _p[_k];
                    var _tp = Array.isArray(_it) ? _it[0] : (_it && _it[0]);
                    if (_tp !== 9900 && _tp !== _PRAVO_INT_REISSUE && _tp !== _PRAVO_INT_GIVELIC) {
                        serverItems.push(_it);
                    }
                }
            } catch(_e) {}

            // FIX: сохраняем серверные пункты для восстановления после наших диалогов
            if (serverItems.length > 0) {
                _pravoLastServerItems = serverItems;
            }

            var pravoItems = _pravoGetOwnItems();
            // FIX: не правительственный скин — не внедряем наши пункты,
            // не ставим флаг, просто пропускаем в оригинальный openInterface
            if (pravoItems.length === 0) {
                return _oiOrig.apply(this, arguments);
            }

            var combined   = pravoItems.concat(serverItems);
            _pravoHassleIntOpen = true;

            // FIX: оригинальный openInterface делает early-return если интерфейс уже открыт
            // (`if(getInterfaceStatus(e)||blockInterfaces)return` — index.js).
            // В этом случае combined-список теряется и серверные пункты не отображаются.
            // Решение: если панель уже открыта — обновляем напрямую через setInfo.
            var _icNow = window.interface && window.interface('Interactions');
            var _isAlreadyOpen = _icNow
                && typeof window.getInterfaceStatus === 'function'
                && window.getInterfaceStatus('Interactions');

            if (_isAlreadyOpen) {
                // Ставим хук если ещё не установлен, затем обновляем список.
                // combined содержит наши + серверные пункты.
                // Если хук установлен — он отфильтрует наши дубли и добавит свежие.
                // Если нет — combined уже содержит всё нужное.
                _pravoHookInteractionsSetInfo();
                _icNow.setInfo(JSON.stringify(combined));
                console.log('[PRAVO] 🔀 openInterface (уже открыт, direct setInfo): '
                    + pravoItems.length + ' наших + ' + serverItems.length + ' серверных');
                return;
            }

            // Панель закрыта — открываем впервые с объединённым списком
            var _res = _oiOrig.call(this, name, JSON.stringify(combined));

            // Хукаем setInfo на компоненте — движок может вызвать его
            // напрямую уже после openInterface, перезатерев наш список
            setTimeout(_pravoHookInteractionsSetInfo, 50);

            console.log('[PRAVO] 🔀 openInterface merged: '
                + pravoItems.length + ' наших + ' + serverItems.length + ' серверных');
            return _res;
        }
        return _oiOrig.apply(this, arguments);
    };

    // -- closeInterface: сервер закрывает Interactions — НЕ закрываем панель,
    // просто убираем серверные пункты из списка.
    // Наш код ВСЕГДА делает _pravoHassleIntOpen = false ДО вызова closeInterface,
    // поэтому _shouldRestore = true только когда закрывает кто-то другой (сервер).
    var _ciOrig = window.closeInterface;
    window.closeInterface = function(name) {
        var _shouldRestore = (name === 'Interactions' && _pravoHassleIntOpen);
        if (_shouldRestore) {
            // Сервер пытается закрыть Interactions, но наши пункты должны остаться.
            // Не вызываем _ciOrig — панель остаётся открытой.
            // Просто убираем серверные пункты и обновляем список.
            _pravoLastServerItems = [];
            try {
                var _ic = window.interface && window.interface('Interactions');
                if (_ic && typeof _ic.setInfo === 'function') {
                    var _ownItems = _pravoGetOwnItems();
                    _ic.setInfo(JSON.stringify(_ownItems));
                    console.log('[PRAVO] 🔄 closeInterface Interactions перехвачен: убрали серверные, осталось ' + _ownItems.length + ' наших');
                }
            } catch(_e) {}
            return;
        }
        return _ciOrig.apply(this, arguments);
    };

    console.log('[PRAVO] ✅ Interactions hooks (open + close + setInfo) установлены');
})();

// ══════════════════════════════════════════════════════════════════════════════
// «Круговое меню» (window.PRAVO_CIRCLE_LIC, переключатель в диалоге «ПРАВИТЕЛЬСТВО»).
// Если ВКЛ и сервер открывает PlayerInteraction для ИГРОКА — сам компонент не открываем
// (как в блоке E+ПКМ ниже: открыть-и-закрыть ломало следующие открытия), а сразу
// открываем showGiveLicTypeDialog(ID). Если ID не нашёлся — показываем обычное меню.
// Действует только у Лицензёра в правительственном скине при включённом помощнике.
// Стоит РАНЬШЕ блока E+ПКМ и кнопки в круге, поэтому они видят открытие первыми.
// ══════════════════════════════════════════════════════════════════════════════
(function _pravoCircleLicenseAuto() {
    if (window.__pravoCircleLic) return;
    window.__pravoCircleLic = true;

    var pending = false, bypass = false, pendTimer = null;

    function parseNick(params) {
        try {
            var p = (typeof params === 'string') ? JSON.parse(params.replace(/\n/, '\\n')) : params;
            var raw = Array.isArray(p) ? p[0] : null;
            return (typeof raw === 'string') ? raw.trim().split(' ').join('_') : '';
        } catch (e) { return ''; }
    }

    function notify(text) {
        try { if (typeof gtAdd === 'function') gtAdd(text, 3000, 3); } catch (e) {}
    }

    function canIntercept(nick) {
        if (window.PRAVO_CIRCLE_LIC !== true) return false;
        if (typeof window._pravoQuickGiveOn !== 'function' || !window._pravoQuickGiveOn()) return false;
        if (typeof window._pravoCircleAllowed !== 'function' || !window._pravoCircleAllowed()) return false;
        if (typeof window.showGiveLicTypeDialog !== 'function') return false;
        // только меню игрока «Имя_Фамилия» (у машин/домов/NPC другой заголовок)
        return /^[^\s_]+_[^\s_]+$/.test(nick);
    }

    // Сообщаем серверу, что меню «закрыто» (компонент мы не открывали)
    function tellServerClosed() {
        try {
            var f = (typeof window.sendClientEventHandle === 'function') ? window.sendClientEventHandle : window.sendClientEvent;
            f(window.gm.EVENT_EXECUTE_PUBLIC, 'MenuInt_OnCloseInterface', 0);
        } catch (e) {}
    }

    // ID цели — у сервера («/id <ник>»), список игроков не используется
    function resolveId(nick, tries, cb) { window._pravoResolveId(nick, cb); }

    function done() {
        pending = false;
        if (pendTimer) { clearTimeout(pendTimer); pendTimer = null; }
    }

    // Не смогли определить цель — показываем обычное круговое меню
    function showNormal(params) {
        done();
        bypass = true;
        try { _oi.call(window, 'PlayerInteraction', params); } catch (e) {}
        bypass = false;
    }

    function handle(nick, params) {
        pending = true;
        if (pendTimer) clearTimeout(pendTimer);
        pendTimer = setTimeout(function () { if (pending) { showNormal(params); } }, 3000); // страховка
        resolveId(nick, 0, function (id) {
            if (!pending) return;
            if (id === null) {
                showNormal(params);
                notify('~y~Круговое меню~n~~w~/id: ' + window._pravoSrvWhy() + ' — откроется обычное меню');
                return;
            }
            done();
            window._pravoLastInteractionTarget = { nick: nick, id: id, src: 'circlelic', time: Date.now() };
            console.log('[PRAVO] 🪪 Круговое меню: выдача лицензии → "' + nick + '" | ID: ' + id);
            tellServerClosed();
            setTimeout(function () {
                if (typeof window.showGiveLicTypeDialog === 'function') window.showGiveLicTypeDialog(id, nick);
            }, 80);
        });
    }

    var _oi = window.openInterface;
    window.openInterface = function (name, params) {
        if (name === 'PlayerInteraction' && !bypass) {
            var was = false;
            try { was = !!window.getInterfaceStatus('PlayerInteraction'); } catch (e) {}
            if (!was) {
                if (pending) return Promise.resolve(); // уже обрабатываем это открытие
                var nick = '';
                try { nick = parseNick(params); } catch (e) {}
                var ok = false;
                try { ok = !!nick && canIntercept(nick); } catch (e) {}
                if (ok) {
                    try { handle(nick, params); } catch (e) { return showNormal(params); }
                    return Promise.resolve();
                }
            }
        }
        return _oi.apply(this, arguments);
    };

    console.log('[PRAVO] ✅ «Круговое меню» (сразу выдача лицензии) установлено');
})();
// ══════════════════════════════════════════════════════════════════════════════

// ── PlayerInteraction: лог ника и ID цели при открытии радиального меню ──────
// Вставить в pravo.js ПОСЛЕ блока _patchInteractionsHooks (после его `})();`)
// или просто в конец файла.
//
// Как это работает: сервер (MenuInteraction / OnEntitySelected) кладёт ник цели
// в params[0] при openInterface('PlayerInteraction', ...) — именно его интерфейс
// показывает как «Взаимодействие с Имя Фамилия». ID в params нет — он узнаётся у сервера
// командой «/id <ник>» (_pravoResolveId) в момент выдачи лицензии.
(function _pravoInteractionTargetLog() {
    if (window.__pravoIntTargetLog) return;
    window.__pravoIntTargetLog = true;

    function parseParams(params) {
        try {
            if (typeof params === 'string') params = JSON.parse(params.replace(/\n/, '\\n'));
            return Array.isArray(params) ? params : null;
        } catch (e) { return null; }
    }

    function logTarget(params, src) {
        var p = parseParams(params);
        var raw = p && p[0];
        if (typeof raw !== 'string' || !raw) return;

        // сервер шлёт «Ivan_Petrov»
        var nick = raw.trim();

        // ID по списку игроков больше не определяем — он узнаётся у сервера через /id в момент выдачи лицензии
        window._pravoLastInteractionTarget = { nick: nick, id: null, src: src, time: Date.now() };
        console.log('[PRAVO] 🎯 PlayerInteraction (' + src + '): цель "' + nick + '" | ID определится через /id при выдаче');
    }

    // openInterface('PlayerInteraction', params)
    var _oi = window.openInterface;
    window.openInterface = function (name, params) {
        var wasOpen = false;
        if (name === 'PlayerInteraction') {
            try { wasOpen = !!window.getInterfaceStatus('PlayerInteraction'); } catch (e) {}
            // если уже открыт — оригинальный openInterface вызов проигнорирует, не логируем
            if (!wasOpen) { try { logTarget(params, 'open'); } catch (e) {} }
        }
        return _oi.apply(this, arguments);
    };

    // updateParams('PlayerInteraction', json) — сервер может обновлять меню на лету
    var _up = window.updateParams;
    if (typeof _up === 'function') {
        window.updateParams = function (name, params) {
            if (name === 'PlayerInteraction') {
                try {
                    var p = parseParams(params);
                    var last = window._pravoLastInteractionTarget;
                    if (p && typeof p[0] === 'string' && (!last || last.nick !== p[0].trim())) {
                        logTarget(params, 'update');
                    }
                } catch (e) {}
            }
            return _up.apply(this, arguments);
        };
    }

    console.log('[PRAVO] ✅ PlayerInteraction target logger установлен');
})();
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
// E + ПКМ по игроку → сразу диалог выбора лицензии (/givelic) для этого игрока.
//
// Как работает: комбинация шлёт на сервер то же событие, что и клавиша R
// (MenuInt_OnPlayerKey) — сервер определяет цель, на которую ты навёл ПКМ, и
// открывает PlayerInteraction. Блок ловит это открытие (openInterface), достаёт ник
// из params[0], узнаёт ID у сервера («/id <ник>»), прячет и закрывает радиальное
// меню и открывает showGiveLicTypeDialog(ID).
// Работает только у Лицензёра (как и GIVELIC_KEY) и только в правительственном скине.
// Обычный ПКМ + R не затронут. С версии «Круговое меню» ОТКЛЮЧЕНО по умолчанию;
// включить обратно: window.PRAVO_QUICKLIC_ENABLED = true.
// ══════════════════════════════════════════════════════════════════════════════
(function _pravoQuickLicenseOnTarget() {
    if (window.__pravoQuickLic) return;
    window.__pravoQuickLic = true;

    var KEY_E = 69, MOUSE_RIGHT = 2;
    var ARM_TIMEOUT = 2500;   // сколько ждём, пока сервер откроет PlayerInteraction
    var COOLDOWN = 1200;      // антиспам комбинации
    var rmbDown = false, eDown = false;
    var armed = false, armTimer = null, lastFire = 0;
    var dropE = false, dropETimer = null;
    var styleEl = null;
    var lastRKey = 0;         // когда игрок сам нажал R (обычное открытие меню)

    // Отладка: window.PRAVO_QUICKLIC_DEBUG = true — пишет в консоль ход комбинации
    function dbg() {
        if (!window.PRAVO_QUICKLIC_DEBUG) return;
        try { console.log.apply(console, ['[PRAVO][QL]'].concat([].slice.call(arguments))); } catch (e) {}
    }

    function notify(text) {
        try { if (typeof gtAdd === 'function') gtAdd(text, 3000, 3); } catch (e) {}
    }

    // Прячем радиальное меню на время «невидимого» открытия, чтобы оно не мигало
    function hideUi(on) {
        try {
            if (on && !styleEl) {
                styleEl = document.createElement('style');
                styleEl.textContent = '.player-interaction,.player-interaction-layer{opacity:0!important;transition:none!important}';
                (document.head || document.documentElement).appendChild(styleEl);
            } else if (!on && styleEl) {
                styleEl.remove();
                styleEl = null;
            }
        } catch (e) {}
    }

    function disarm() {
        armed = false;
        if (armTimer) { clearTimeout(armTimer); armTimer = null; }
        hideUi(false);
    }

    // Закрываем так же, как это делает сам компонент (close()): интерфейс + событие серверу
    // Компонент PlayerInteraction мы НЕ открываем вообще (см. обёртку openInterface ниже),
    // поэтому закрывать нечего — только говорим серверу, что меню «закрыто».
    function closeInteraction() {
        try { window.sendClientEventHandle(window.gm.EVENT_EXECUTE_PUBLIC, 'MenuInt_OnCloseInterface', 0); } catch (e) {}
    }

    // Если комбинация не сработала (нет ID / нажали R) — показываем перехваченное меню как обычно
    var swallowedParams = null;
    function restoreMenu() {
        var p = swallowedParams;
        swallowedParams = null;
        if (p === null) return;
        disarm();
        dbg('restore: открываю обычное меню');
        try { _oi.call(window, 'PlayerInteraction', p); } catch (e) {}
    }

    function canFire() {
        // По умолчанию комбинация ОТКЛЮЧЕНА — её заменяет «Круговое меню» (ПРАВИТЕЛЬСТВО).
        // Вернуть старое поведение: window.PRAVO_QUICKLIC_ENABLED = true.
        if (window.PRAVO_QUICKLIC_ENABLED !== true) return false;
        try {
            if (typeof pravoSkins !== 'undefined' && typeof skinId !== 'undefined' && !pravoSkins.includes(skinId)) return false;
        } catch (e) {}
        if (typeof _isLicensorRank === 'function' && !_isLicensorRank()) return false;
        // те же условия, при которых клиент вообще отправляет R
        if (window.inputFocus || window.isBluredInput === false) return false;
        if (typeof window.IsDialogOpened === 'function' && window.IsDialogOpened()) return false;
        if (typeof window.isOpenedChat === 'function' && window.isOpenedChat()) return false;
        if (window.getInterfaceStatus('PlayerInteraction') || window.getInterfaceStatus('Police')) return false;
        return true;
    }

    function fire() {
        var now = Date.now();
        if (armed || now - lastFire < COOLDOWN || !canFire()) return;
        // игрок только что сам нажал R — его меню не трогаем (иначе оно спрячется/закроется)
        if (now - lastRKey < 700) { dbg('skip: только что нажат R'); return; }
        lastFire = now;
        armed = true;
        swallowedParams = null;
        dbg('fire: отправляю MenuInt_OnPlayerKey');
        dropE = true; // не отправлять серверу «E» при отпускании клавиши
        if (dropETimer) clearTimeout(dropETimer);
        dropETimer = setTimeout(function () { dropE = false; }, 3000); // страховка
        armTimer = setTimeout(function () {
            if (!armed) return;
            disarm();
            notify('~r~Выдача лицензии~n~~w~Игрок не найден — наведитесь на него ПКМ');
        }, ARM_TIMEOUT);
        window.sendClientEvent(window.gm.EVENT_EXECUTE_PUBLIC, 'MenuInt_OnPlayerKey'); // как клавиша R
    }

    // ID цели — у сервера («/id <ник>»), список игроков не используется
    function resolveId(nick, tries, cb) { window._pravoResolveId(nick, cb); }

    function onInteractionOpened(params) {
        if (armTimer) { clearTimeout(armTimer); armTimer = null; }
        var p = null;
        try {
            p = (typeof params === 'string') ? JSON.parse(params.replace(/\n/, '\\n')) : params;
        } catch (e) {}
        var raw = Array.isArray(p) ? p[0] : null;
        var nick = (typeof raw === 'string') ? raw.trim() : '';

        function fail() {
            restoreMenu(); // не смогли определить цель — показываем обычное меню
            console.warn('[PRAVO] ⚠ Быстрая выдача: не удалось определить ID. params =', params);
            notify('~r~Выдача лицензии~n~~w~' + (nick ? '/id: ' + window._pravoSrvWhy() : 'Не удалось определить ID цели'));
        }
        if (!nick) return fail();

        resolveId(nick, 0, function (id) {
            if (!armed) return restoreMenu(); // комбинацию отменили (например, нажали R) — отдаём меню
            if (id === null) return fail();
            window._pravoLastInteractionTarget = { nick: nick, id: id, src: 'quicklic', time: Date.now() };
            console.log('[PRAVO] 🪪 E+ПКМ: выдача лицензии → "' + nick + '" | ID: ' + id);
            swallowedParams = null;
            closeInteraction();
            disarm();
            setTimeout(function () {
                if (typeof window.showGiveLicTypeDialog === 'function') window.showGiveLicTypeDialog(id, nick);
            }, 80);
        });
    }

    // ── перехват открытия PlayerInteraction (оборачиваем уже обёрнутый логгер цели) ──
    var _oi = window.openInterface;
    window.openInterface = function (name, params) {
        if (name === 'PlayerInteraction' && armed && swallowedParams === null) {
            // Компонент НЕ открываем: открыть-и-сразу-закрыть ломало следующие открытия меню
            // (счётчики скрытия HUD/меток, mount/unmount компонента). Просто забираем параметры.
            swallowedParams = (params === undefined || params === null) ? '' : params;
            dbg('open перехвачен, params =', params);
            setTimeout(function () { try { onInteractionOpened(params); } catch (e) { restoreMenu(); } }, 0);
            return Promise.resolve();
        }
        return _oi.apply(this, arguments);
    };

    // ── при комбинации не отправляем серверу «E» (клиент шлёт его на keyup) ──
    var _sce = window.sendClientEvent;
    if (typeof _sce === 'function') {
        window.sendClientEvent = function () {
            if (dropE && arguments[1] === 'OnPlayerClientSideKey' && arguments[2] === KEY_E) return;
            return _sce.apply(this, arguments);
        };
    }

    // ── отслеживание E и ПКМ (capture — раньше остальных обработчиков) ──
    window.addEventListener('keydown', function (e) {
        if (e.keyCode !== KEY_E) {
            if (e.repeat) return;
            // любая другая клавиша сбрасывает «залипший» E (keyup мог не дойти до страницы)
            eDown = false;
            // игрок сам открывает меню клавишей R — снимаем наш «невидимый» режим,
            // чтобы обычное радиальное меню не пряталось и не закрывалось
            if (e.keyCode === 82) {
                lastRKey = Date.now();
                if (armed) { dbg('R во время armed → disarm'); if (swallowedParams !== null) restoreMenu(); else disarm(); }
            }
            return;
        }
        if (e.repeat) return;
        eDown = true;
        if (rmbDown) fire();
    }, true);
    window.addEventListener('keyup', function (e) {
        if (e.keyCode !== KEY_E) return;
        eDown = false;
        // флаг снимаем чуть позже: обработчик игры отправит «E» в этом же событии
        if (dropE) setTimeout(function () { dropE = false; }, 80);
    }, true);
    window.addEventListener('mousedown', function (e) {
        if (e.button !== MOUSE_RIGHT) return;
        rmbDown = true;
        if (eDown) fire();
    }, true);
    window.addEventListener('mouseup', function (e) {
        if (e.button === MOUSE_RIGHT) rmbDown = false;
    }, true);
    // ПКМ «залип» (mouseup не дошёл) — синхронизируемся по e.buttons
    window.addEventListener('mousemove', function (e) {
        if (rmbDown && !(e.buttons & 2)) rmbDown = false;
    }, true);
    window.addEventListener('blur', function () { rmbDown = false; eDown = false; });

    console.log('[PRAVO] ✅ Быстрая выдача лицензии (E + ПКМ) установлена');
})();
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
// Hassle (мобилка) И ПК (Radmir): пункт «Выдача лицензии» В КРУГЕ радиального меню PlayerInteraction.
//
// Пункт добавляется ПРЯМО В ДАННЫЕ компонента (vm.menu) — как обычная категория («Персонаж», «Транспорт»…):
//   • иконку рисует сама игра (родной компонент «Персонаж»), сверху добавляется карточка-лицензия;
//   • по нажатию открывается ВЫБОР В КРУГЕ (подпункты кольца, как у «Персонажа»): Права / Проф. права /
//     Оружие / Рыбалка / Охота; выбор типа → меню закрывается → уходит /givelic <ID> <тип> <цена>;
//   • серверу ничего лишнего не отправляется: клики по нашему пункту перехватываются локально.
// Если нативный способ не удался (нет нужных методов у компонента / нет свободного сектора), включается
// запасная кнопка-DOM поверх круга (нажатие открывает старый диалог выбора лицензии).
//
// Ник цели — params[0] при openInterface/updateParams('PlayerInteraction'), ID — у сервера через «/id <ник>».
// Условия показа: window._pravoCircleAllowed (Лицензёр в правительственном скине; на мобилке ещё помощник)
//   + на ПК и на мобилке обязательно включённая в установщике «Быстрая выдача лицензии»
//   (задан хоткей GIVELIC_KEY или включён LICENSOR_HELPER_ENABLED) — иначе пункта в круге нет.
// Отладка: window.PRAVO_MOBLIC_DEBUG = true — в консоль пишется режим работы и причины, почему кнопки нет.
//
// Настройки:
//   PRAVO_MOBLIC_ICON  — своя картинка вместо встроенной иконки: URL или data:image/... (пусто = встроенная)
//   По умолчанию пункт ставится СЛЕВА от категории «Персонаж» (соседний сектор против часовой стрелки).
//     Сектор свободен — занимаем его (сектора между ним и категориями сервера заполняются пустышками);
//     занят — вставляем вплотную перед «Персонажем», а его и следующие категории сдвигаем на сектор по кругу.
//   window.PRAVO_MOBLIC_SIDE = 'right' — ставить справа от «Персонажа» (по часовой), а не слева.
//   window.PRAVO_MOBLIC_SLOT — жёстко задать номер сектора 0..7 (0 сверху, дальше по часовой); главнее SIDE.
//                              Если сектор занят категорией сервера — она и следующие сдвигаются на один.
//   window.PRAVO_MOBLIC_NATIVE = false — не встраивать в круг, сразу использовать запасную DOM-кнопку.
//   window.PRAVO_MOBLIC_BTN_ENABLED = false — отключить кнопку совсем.
//   window.PRAVO_MOBLIC_LABELS = false — не показывать ники над игроками при раскрытом выборе лицензии.
//
// Ники над игроками: PlayerInteraction в игре открывается с hideLabels (ники скрыты). Пока в круге раскрыт
// выбор типа лицензии нашего пункта — включаем ники (setDrawLabelStatus(true)); вернулись «Назад», выбрали
// другую категорию или закрыли меню — снова скрываем / игра сама возвращает ники при закрытии меню.
// ══════════════════════════════════════════════════════════════════════════════
(function _pravoMobileLicenseButton() {
    if (window.__pravoMobLicBtn) return;
    window.__pravoMobLicBtn = true;

    var VERSION = 'native-v6';
    var PRAVO_MOBLIC_ICON = '';   // ← сюда свою картинку (URL или data:image/png;base64,...)
    var ENTRY_ID = 'pravo_lic';   // id нашего пункта в vm.menu (строка — не пересечётся с числовыми id сервера)
    var MASK_ID = 'pravoLicMask';
    var BTN_ID = 'pravo-moblic-btn';
    var HOV_ID = 'pravo-moblic-hover';
    var TITLE = 'Выдача лицензии';
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var lastNick = '', busy = false, capBox = null, warned = false;
    var labelsOn = false;   // labelsOn — мы сами включили ники (setDrawLabelStatus(true))


    function notify(text) {
        try { if (typeof gtAdd === 'function') gtAdd(text, 3000, 3); } catch (e) {}
    }

    // ══════════ ОПРЕДЕЛЕНИЕ ЦЕЛИ (ник) ══════════
    // Источник истины — сам компонент PlayerInteraction (исходник игры: PlayerInteraction.js):
    //   • data.actionName — «Ivan Petrov» (игра делает split('_').join(' ') из params[0] и пишет «Взаимодействие с …»);
    //     сервер кладёт туда ник цели, а для не-игрока (машина/дом/NPC) — пустую строку;
    //   • проп openParams — сырые params ПЕРВОГО открытия (при повторном ответе сервера НЕ обновляется — «протухший» источник).
    // Читаем то, что реально нарисовано на экране, поэтому кнопка всегда относится к тому, чьё меню открыто.
    // Порядок: actionName → (если в сессии он уже был заполнен, пустой actionName = «не игрок») → openParams только
    // в первые 1.5с жизни компонента → DOM «.player-interaction__action» → ник из события openInterface/updateParams.
    var NICK_RE = /^[^\s_]+(?:_[^\s_]+)+$/;   // «Имя_Фамилия» (2+ части через «_»)
    var Target = (function () {
        var ev = { nick: '', at: 0, src: '' };
        function clean(raw) {
            if (typeof raw !== 'string') return '';
            var s = raw.replace(/\{[0-9A-Fa-f]{6,8}\}/g, '').replace(/\s+/g, ' ').trim();
            if (!s || /[{}\[\]"<>]/.test(s)) return '';
            var parts = s.split(/[ _]+/).filter(Boolean);
            return parts.length >= 2 ? parts.join('_') : '';
        }
        function looseParse(s) {
            try { return JSON.parse(s); } catch (e1) {}
            try { return JSON.parse(s.replace(/\r?\n/g, '\\n')); } catch (e2) {}
            var m = /^\s*\[\s*"((?:[^"\\]|\\.)*)"/.exec(s);
            if (m) { try { return [JSON.parse('"' + m[1].replace(/\r?\n/g, '\\n') + '"')]; } catch (e3) {} }
            dbg('target: не удалось разобрать params', String(s).slice(0, 160));
            return null;
        }
        function first(p) {
            try {
                if (typeof p === 'string') p = looseParse(p);
                if (p && typeof p === 'object') return p[0];
            } catch (e) { dbg('target: ошибка разбора', e); }
            return undefined;
        }
        function nickFromParams(params) { var f = first(params); return typeof f === 'string' ? clean(f) : ''; }
        // что сейчас показывает компонент: { nick, src, known }; st — состояние сессии (sawAction, at)
        function read(vm, st) {
            var r = { nick: '', src: 'нет данных', known: false };
            st = st || {};
            try {
                var an = vm && vm.actionName;
                if (typeof an === 'string' && an) { st.sawAction = true; r.nick = clean(an); r.src = 'actionName'; r.known = true; return r; }
                if (typeof an === 'string' && st.sawAction) { r.src = 'actionName пуст (был заполнен) → не игрок'; r.known = true; return r; }
            } catch (e) {}
            try {
                var op = vm && vm.openParams;
                if (op !== undefined && op !== null) {
                    var f = first(op);
                    if (typeof f === 'string') {
                        var young = !st.at || Date.now() - st.at < 1500;
                        if (young) { r.nick = clean(f); r.src = 'openParams'; r.known = true; return r; }
                        r.src = 'actionName пуст, openParams устарел → не игрок'; r.known = true; return r;
                    }
                }
            } catch (e) {}
            try {
                var el = document.querySelector('.player-interaction__action');
                var tx = el && (el.textContent || '');
                if (tx) { var cn = clean(tx.replace(/^\s*Взаимодействие с\s*/i, '')); if (cn) { r.nick = cn; r.src = 'DOM'; r.known = true; return r; } }
            } catch (e) {}
            if (ev.at && ev.nick && Date.now() - ev.at < 5000) { r.nick = ev.nick; r.src = 'событие ' + ev.src; }
            return r;
        }
        function event(params, src) {
            ev = { nick: nickFromParams(params), at: Date.now(), src: src || '?' };
            dbg('target: событие', ev.src, 'ник из params=' + JSON.stringify(ev.nick));
        }
        return { clean: clean, nickFromParams: nickFromParams, read: read, event: event, last: function () { return ev; } };
    })();

    function dbg() {
        if (!window.PRAVO_MOBLIC_DEBUG) return;
        try { console.log.apply(console, ['[PRAVO][MOBLIC]'].concat([].slice.call(arguments))); } catch (e) {}
    }


    function isOpen() {
        try { return !!window.getInterfaceStatus('PlayerInteraction'); } catch (e) { return false; }
    }
    function getVm() {
        try { return window.interface('PlayerInteraction') || null; } catch (e) { return null; }
    }

    // Координаты сектора i (0 — верх, по часовой) — те же, что игра считает для кнопок категорий
    function coordsFor(vm, slot) {
        try {
            var ang = (vm.k * slot + Math.PI / 2) % (Math.PI * 2);
            return vm.getCoords(vm.innerRadius, ang);
        } catch (e) { return null; }
    }

    function scopeAttr(box) {
        try {
            var ref = box.querySelector('.player-interaction__item') || box;
            for (var i = 0; i < ref.attributes.length; i++) {
                if (ref.attributes[i].name.indexOf('data-v-') === 0) return ref.attributes[i].name;
            }
        } catch (e) {}
        return 'data-v-96e76c6f';
    }

    function hideHover() {
        var h = document.getElementById(HOV_ID);
        if (h && h.parentNode) h.parentNode.removeChild(h);
    }
    function removeBtn() {
        hideHover();
        var old = document.getElementById(BTN_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    // Закрываем как компонент: closeInterface + событие серверу
    function closeMenu() {
        try { window.closeInterface('PlayerInteraction'); } catch (e) {}
        try { window.sendClientEvent(window.gm.EVENT_EXECUTE_PUBLIC, 'MenuInt_OnCloseInterface', 0); } catch (e) {}
    }

    // Определяем ID цели по нику; список игроков обновляется редко — просим движок обновить и ждём до ~1с

    // Выдача по индексу типа лицензии (Права / Проф. права / …); запасной путь — старый диалог
    function giveLicense(id, idx, nick) {
        try {
            if (typeof window.pravoGiveLicenseByIndex === 'function' && window.pravoGiveLicenseByIndex(id, idx, nick)) return;
        } catch (er) { console.warn('[PRAVO] выдача лицензии из круга:', er); }
        if (typeof window.showGiveLicTypeDialog === 'function') window.showGiveLicTypeDialog(id, nick);
    }

    // ══════════════ НАТИВНЫЙ РЕЖИМ: пункт внутри vm.menu ══════════════

    function hasEntry(vm) {
        try { return vm.menu.some(function (m) { return m && m._pravoLic; }); } catch (e) { return false; }
    }
    function ownIndex(vm) {
        try {
            for (var i = 0; i < vm.menu.length; i++) if (vm.menu[i] && vm.menu[i]._pravoLic) return i;
        } catch (e) {}
        return -1;
    }
    function isOwnSelected(vm) {
        try { var m = vm.menu[vm.selectedOption]; return !!(m && m._pravoLic); } catch (e) { return false; }
    }

    // ── Ники над игроками ─────────────────────────────────────────────────────────────────────
    // Игра открывает PlayerInteraction с hideLabels → ники скрыты. Показываем их только пока раскрыт
    // выбор типа лицензии нашего пункта. Счётчики игры (Wa в openInterface/closeInterface) не трогаем:
    // при закрытии меню игра сама шлёт setDrawLabelStatus(true).
    function setLabels(on) {
        if (labelsOn === on) return;
        labelsOn = on;
        try {
            if (typeof window.setDrawLabelStatus === 'function') window.setDrawLabelStatus(on);
            dbg('ники над игроками:', on ? 'показаны (выбор лицензии раскрыт)' : 'скрыты (вернулись в круг)');
        } catch (er) { dbg('setLabels:', er); }
    }
    // Привести ники в соответствие с состоянием круга (идемпотентно, можно дёргать сколько угодно)
    function syncLabels(vm) {
        var want = false, pick = false;
        try { pick = isOpen() && isOwnSelected(vm); } catch (er) {}
        var prevPick = window.__pravoLicPick === true;
        window.__pravoLicPick = pick;   // выбор лицензии раскрыт — по нему же чат выводится над затемнением (блок ниже)
        if (pick !== prevPick && typeof window.__pravoChatSync === 'function') window.__pravoChatSync();   // подмена затемнения в этом же кадре
        try { want = window.PRAVO_MOBLIC_LABELS !== false && pick; } catch (er) {}
        if (want === labelsOn) return;
        if (want) { setLabels(true); return; }
        // гасим только если меню всё ещё открыто; если закрыто — игра уже вернула ники сама
        if (isOpen()) setLabels(false); else labelsOn = false;
    }
    function releaseLabels() {
        if (!labelsOn) return;
        if (isOpen()) setLabels(false); else labelsOn = false;
    }

    // Подпункты кольца — типы лицензий из _GIVE_LIC_TYPES (Права, Проф. права, Оружие, Рыбалка, Охота)
    function licOptions() {
        var list = [];
        try { list = _GIVE_LIC_TYPES; } catch (e) {}
        var out = [];
        for (var i = 0; i < list.length; i++) out.push({ id: 'pravo_lic_' + i, title: list[i].name, _pravoLicIdx: i });
        // Порядок веера на экране. Сетка игры кладёт 1-й пункт ПРАВЕЕ всех, а остальные идут по часовой (справа налево),
        // поэтому при чтении слева направо первой оказывалась «Охота». Разворачиваем массив: слева направо теперь
        // Права → Проф. права → Оружие → Рыбалка → Охота. Тип лицензии берётся из _pravoLicIdx, так что выдача не путается.
        // window.PRAVO_MOBLIC_LAYER_REVERSE = false — вернуть прежний порядок (Права справа, Охота слева).
        if (window.PRAVO_MOBLIC_LAYER_REVERSE !== false) out.reverse();
        return out;
    }

    // Индекс родной категории «Персонаж» (наш собственный пункт с той же иконкой не считаем)
    function characterIndex(vm) {
        try {
            for (var i = 0; i < vm.menu.length; i++) {
                var m = vm.menu[i];
                if (m && !m._pravoLic && !m._pravoPad && (m.icon === 'Character' || m.title === 'Персонаж')) return i;
            }
        } catch (e) {}
        return -1;
    }

    // Куда ставим пункт. Порядок секторов: 0 — сверху, дальше по часовой (3 — справа снизу, 7 — слева сверху).
    // Слот кнопки по умолчанию: 4 = низ по центру (под персонажем, по часовой от верха: 0 верх, 2 право, 4 низ, 6 лево).
    // Внешний слой с типами лицензий раскрывается снизу, и чат (сверху-слева) его не перекрывает.
    // Переопределить: window.PRAVO_MOBLIC_SLOT = 0..7; значение -1 вернёт прежнее поведение (рядом с «Персонаж», см. SIDE).
    function configuredSlot() {
        var s = window.PRAVO_MOBLIC_SLOT;
        return (typeof s === 'number') ? s : 4;
    }

    // Сдвиг внешнего слоя (типы лицензий) по кругу, в секторах по 22.5°. Положительное значение двигает веер ВПРАВО
    // (против часовой на экране). Штатная сетка кладёт первый тип в сектор сразу справа от низа, и веер уходит влево;
    // при слоте 4 по умолчанию сдвигаем на 2 сектора. Переопределить: window.PRAVO_MOBLIC_LAYER_SHIFT = 0..3 (0 = без сдвига).
    // Сдвиг включается, только если удалось подменить вычисляемый угол подсветки (shiftOn), иначе подсветка разъедется с пунктами.
    var shiftOn = false;
    function layerShift() {
        var n = window.PRAVO_MOBLIC_LAYER_SHIFT;
        if (typeof n === 'number') return n;
        return configuredSlot() === 4 ? 2 : 0;
    }
    function patchLayerRotation(vm) {
        var ctx = vm.$ && vm.$.ctx;
        if (!ctx) { dbg('layer shift: нет vm.$.ctx'); return false; }
        var d = Object.getOwnPropertyDescriptor(ctx, 'hoveredLayerRotation');
        if (!d || typeof d.get !== 'function') { dbg('layer shift: нет hoveredLayerRotation'); return false; }
        if (d.get.__pravoShift) return true;
        var og = d.get;
        var ng = function () {
            var r = og.apply(this, arguments);
            try {
                var n = layerShift();
                if (shiftOn && n && isOwnSelected(vm)) r -= n * (vm.k / 2) * 180 / Math.PI;
            } catch (er) {}
            return r;
        };
        ng.__pravoShift = true;
        Object.defineProperty(ctx, 'hoveredLayerRotation', { enumerable: d.enumerable, configurable: true, get: ng, set: d.set });
        return true;
    }

    function targetSlot(vm, total) {
        var len = vm.menu.length;
        var want = configuredSlot();
        if (typeof want === 'number' && want >= 0 && want < total) return want;
        var ch = characterIndex(vm);
        if (ch < 0) return len;                                   // «Персонажа» нет — как раньше, за последней категорией
        var right = (window.PRAVO_MOBLIC_SIDE === 'right');
        var t = right ? (ch + 1) % total : (ch - 1 + total) % total;
        if (t >= len) return t;                                    // соседний сектор свободен — занимаем его, ничего не сдвигая
        return right ? t : ch;                                     // занят — вставляем вплотную к «Персонажу», остальных сдвигаем
    }

    // Пересчитать координаты секторов и позиции подпунктов у пунктов начиная с индекса from
    function relayout(vm, from) {
        for (var i = from; i < vm.menu.length; i++) {
            var m = vm.menu[i], c = coordsFor(vm, i);
            if (!m || !c) continue;
            m.x = c.x; m.y = c.y;
            if (m.options && m.options.length) m.options = vm.setOptionsPositions(i, m.options);
        }
    }

    function addEntry(vm) {
        var total = vm.DEFAULT_MENU_COUNT || 8;
        var len = vm.menu.length;
        if (len >= total) return false;
        var opts = licOptions();
        if (!opts.length) return false;
        var idx = targetSlot(vm, total);
        if (idx < 0 || idx >= total) return false;
        var c = coordsFor(vm, idx);
        if (!c) return false;
        var entry = { id: ENTRY_ID, icon: 'Character', title: TITLE, _pravoLic: true, x: c.x, y: c.y };
        if (idx >= len) {
            // сектор свободен: пустышки до него + сам пункт
            var adds = [];
            for (var p = len; p < idx; p++) {
                var pc = coordsFor(vm, p);
                if (!pc) return false;
                adds.push({ id: 'pravo_pad_' + p, title: '', options: [], _pravoPad: true, x: pc.x, y: pc.y });
            }
            entry.options = vm.setOptionsPositions(idx, opts);     // позиции подпунктов считает сам компонент
            adds.push(entry);
            for (var a = 0; a < adds.length; a++) vm.menu.push(adds[a]);
        } else {
            // сектор занят категорией сервера: вставляем и сдвигаем её и следующие на один сектор по часовой
            entry.options = vm.setOptionsPositions(idx, opts);
            vm.menu.splice(idx, 0, entry);
            relayout(vm, idx + 1);
        }
        return true;
    }

    function removeEntry(vm) {
        try {
            var first = -1;
            for (var i = vm.menu.length - 1; i >= 0; i--) {
                var m = vm.menu[i];
                if (m && (m._pravoLic || m._pravoPad)) { vm.menu.splice(i, 1); first = i; }
            }
            if (first >= 0) relayout(vm, first);                   // вернуть сдвинутые категории на свои места
        } catch (e) {}
    }

    // Нажатие на наш пункт: как ответ сервера для обычной категории — выбираем её локально, серверу ничего не шлём
    function openOwn(vm, t) {
        var m = vm.menu[t];
        if (!m) return;
        vm.onSelectOption(m.id);
        syncLabels(vm);                                // выбор раскрылся — показываем ники над игроками
    }

    // Выбор типа лицензии в кольце: закрываем меню и отправляем /givelic
    function pickType(vm, i) {
        var m = vm.menu[vm.selectedOption];
        var o = m && m.options && m.options[i];
        if (!o || !o.title || busy) return;
        var typeIdx = (typeof o._pravoLicIdx === 'number') ? o._pravoLicIdx : i;
        busy = true;
        try { window.playSound('player_interaction/click-fast.mp3'); } catch (er) {}
        withTargetId(function (id, nick) {
            closeMenu();
            setTimeout(function () { busy = false; giveLicense(id, typeIdx, nick); }, 80);
        });
    }

    // Подменяем методы компонента — на случай, если игра вызовет их сама (клик в центре круга и т.п.)
    function patchVm(vm) {
        if (patchedVms && patchedVms.has(vm)) return true;
        var oSel = vm.selectOption, oLay = vm.selectLayerOption, oTS = vm.onTouchStart, oTE = vm.onTouchEnd;
        if (typeof oSel !== 'function' || typeof oLay !== 'function') return false;
        vm.selectOption = function (e, t) {
            try {
                var m = vm.menu[t];
                if (m && m._pravoLic) {
                    if (!(e && e.target && e.target._prevClass === 'controls-button--text')) openOwn(vm, t);
                    return;
                }
            } catch (er) { dbg('selectOption:', er); }
            return oSel.apply(this, arguments);
        };
        vm.selectLayerOption = function (i) {
            try {
                if (isOwnSelected(vm)) { pickType(vm, i); return; }
            } catch (er) { dbg('selectLayerOption:', er); }
            return oLay.apply(this, arguments);
        };
        // на мобилке долгое нажатие на подпункт перетаскивает его в «избранное» и шлёт серверу его id — для нашего не нужно
        if (typeof oTS === 'function') vm.onTouchStart = function () { if (isOwnSelected(vm)) return; return oTS.apply(this, arguments); };
        if (typeof oTE === 'function') vm.onTouchEnd = function () { if (isOwnSelected(vm)) return; return oTE.apply(this, arguments); };
        // Баг игры: подсветка сектора считает угол как k*индекс+π/2 БЕЗ приведения к 0..2π. Для сектора 7
        // (слева сверху) угол = 9π/4, и getCoords переворачивает Y — подсветка рисуется снизу. Нормализуем угол.
        var oGC = vm.getCoords;
        if (typeof oGC === 'function') vm.getCoords = function (e, t) {
            if (typeof t === 'number' && t >= Math.PI * 2) t = t % (Math.PI * 2);
            return oGC.call(this, e, t);
        };
        //  Сдвиг веера типов лицензий: пункты, подсветка (позиция + угол) считаем со сдвигом на layerShift() секторов
        shiftOn = false;
        try { shiftOn = patchLayerRotation(vm); } catch (er) { dbg('layer shift:', er); }
        var oSOP = vm.setOptionsPositions, oOML = vm.onMouseOverLayer;
        if (typeof oSOP === 'function') vm.setOptionsPositions = function (e, t) {
            try {
                var n = layerShift();
                if (shiftOn && n && typeof e === 'number' && t && t.length && t[0] && typeof t[0]._pravoLicIdx === 'number') {
                    //  +полный оборот (DEFAULT_FIRST_LAYER_SECTORS «пунктов» = 2π), чтобы угол не ушёл в минус; 1 пункт = 2 сектора
                    return oSOP.call(this, e + (vm.DEFAULT_FIRST_LAYER_SECTORS || 8) - n / 2, t);
                }
            } catch (er) { dbg('setOptionsPositions:', er); }
            return oSOP.apply(this, arguments);
        };
        if (typeof oOML === 'function') vm.onMouseOverLayer = function (e) {
            var r = oOML.apply(this, arguments);
            try {
                var n = layerShift();
                if (shiftOn && n && isOwnSelected(vm)) {
                    vm.$nextTick(function () {   //  выполняется сразу после штатного $nextTick оригинала и перезаписывает X/Y
                        try {
                            if (vm.hoveredLayerOption !== e || !isOwnSelected(vm)) return;
                            var rad = vm.$refs.container.getBoundingClientRect().height / 2 + vm.convert(vm.defaultMenuGap);
                            var s = Math.PI * 2 / ((vm.DEFAULT_FIRST_LAYER_SECTORS || 8) * 2);
                            var a = s * (e + vm.selectedOption * 2 - n) + s / 2 + Math.PI * 3 / 8;
                            a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
                            var c = vm.getCoords(rad, a);
                            vm.hoveredLayerSectorX = +c.x;
                            vm.hoveredLayerSectorY = +c.y;
                        } catch (er2) { dbg('hover shift:', er2); }
                    });
                }
            } catch (er) { dbg('onMouseOverLayer:', er); }
            return r;
        };
        // Наведение мышью на центр круга: родная формула игры сравнивает углы в разных системах отсчёта и для
        // дальних секторов выбирает «не тот». Пока в круге есть наш пункт — считаем сектор под курсором честно.
        var oMM = vm.onMouseMove;
        if (typeof oMM === 'function') vm.onMouseMove = function (ev) {
            try {
                if (hasEntry(vm) && ev && vm.$refs && vm.$refs.inner && vm.k) {
                    var u = vm.$refs.inner.getBoundingClientRect();
                    var th = Math.atan2(ev.x - u.x - u.width / 2, -(ev.y - u.y - u.height / 2));   // от верха по часовой
                    if (th < 0) th += Math.PI * 2;
                    var j = Math.round(th / vm.k) % (vm.DEFAULT_MENU_COUNT || 8);
                    var mj = vm.menu[j];
                    if (mj && mj.title) {
                        vm.hoveredOption = j;
                        vm.$nextTick(function () {
                            var cc = vm.getCoords(vm.innerRadius - vm.convert(48 * 0.9) / 4, (vm.k * j + Math.PI / 2) % (Math.PI * 2));
                            vm.hoveredSectorX = cc.x; vm.hoveredSectorY = cc.y;
                        });
                    }
                    return;
                }
            } catch (er) { dbg('onMouseMove:', er); }
            return oMM.apply(this, arguments);
        };
        // Ники: следим за selectedOption — «Назад»/ESC, выбор другой категории и т.п. меняют его не через наши методы
        {
            try {
                if (typeof vm.$watch === 'function') {
                    try { vm.$watch('selectedOption', function () { syncLabels(vm); }, { flush: 'sync' }); }
                    catch (er0) { vm.$watch('selectedOption', function () { syncLabels(vm); }); }
                }
            } catch (er) { dbg('watch selectedOption:', er); }
        }
        var ok = vm.selectOption !== oSel && vm.selectLayerOption !== oLay;
        if (ok && patchedVms) patchedVms.add(vm);
        return ok;
    }

    // Перехват кликов на контейнере (capture) — независимо от того, как именно шаблон вызывает методы
    function stopEv(e) { try { e.stopPropagation(); e.preventDefault(); } catch (er) {} }
    function onCapClick(e) {
        try {
            var v = getVm();
            if (!v || !hasEntry(v)) return;
            var t = e.target;
            if (!t || !t.closest) return;
            if (t.closest('[data-pravo-lic-item]')) {                       // клик по нашему пункту круга
                stopEv(e); openOwn(v, ownIndex(v)); return;
            }
            if (isOwnSelected(v)) {                                         // подпункт нашей категории
                var li = t.closest('.player-interaction-layer__item');
                if (li && li.parentNode) {
                    var all = li.parentNode.querySelectorAll('.player-interaction-layer__item');
                    var pos = Array.prototype.indexOf.call(all, li);
                    if (pos >= 0) {
                        stopEv(e);
                        pickType(v, ((v.pageOptions && v.pageOptions.startIndex) || 0) + pos);
                    }
                    return;
                }
            }
            var inner = t.closest('.player-interaction__inner');            // клик в центре по наведённому сектору
            var h = v.hoveredOption;
            if (inner && h !== null && h !== undefined && v.menu[h] && v.menu[h]._pravoLic && t._prevClass !== 'controls-button--text') {
                stopEv(e); openOwn(v, h);
            }
        } catch (er) { dbg('capture click:', er); }
    }
    function onCapTouch(e) {
        try {
            var v = getVm();
            if (!v || !isOwnSelected(v)) return;
            var t = e.target;
            if (t && t.closest && t.closest('.player-interaction-layer__item')) e.stopPropagation();
        } catch (er) {}
    }
    function attachCapture(box) {
        if (capBox === box) return;
        detachCapture();
        box.addEventListener('click', onCapClick, true);
        box.addEventListener('touchstart', onCapTouch, true);
        capBox = box;
    }
    function detachCapture() {
        if (!capBox) return;
        capBox.removeEventListener('click', onCapClick, true);
        capBox.removeEventListener('touchstart', onCapTouch, true);
        capBox = null;
    }

    // Иконка: берём родной <svg> «Персонажа» (его отрисовала игра) и дорисовываем карточку-лицензию.
    // Если дорисовка почему-то не сработает — останется обычная иконка «Персонаж», пункт без картинки не бывает.
    var CARD_D = 'M17.5 17.4H29A2.5 2.5 0 0 1 31.5 19.9V28.5A2.5 2.5 0 0 1 29 31H17.5A2.5 2.5 0 0 1 15 28.5V19.9A2.5 2.5 0 0 1 17.5 17.4Z' +
        'M17 20.2H20.6V24.6H17ZM22.2 20.4H29.4V21.9H22.2ZM22.2 23.2H29.4V24.7H22.2ZM17 26.6H29.4V28.1H17Z';
    function mk(tag, attrs) {
        var el = document.createElementNS(SVG_NS, tag);
        for (var k in attrs) el.setAttribute(k, attrs[k]);
        return el;
    }
    function paintIcon(svg) {
        var paths = svg.querySelectorAll('path');             // сначала берём родные path — карточку добавим после
        if (PRAVO_MOBLIC_ICON) {
            for (var q = 0; q < paths.length; q++) paths[q].style.display = 'none';
            var im = mk('image', { x: '0', y: '0', width: '32', height: '32', href: PRAVO_MOBLIC_ICON });
            im.setAttributeNS('http://www.w3.org/1999/xlink', 'href', PRAVO_MOBLIC_ICON);
            svg.appendChild(im);
            return;
        }
        var defs = mk('defs', {});
        var mask = mk('mask', { id: MASK_ID, maskUnits: 'userSpaceOnUse', x: '0', y: '0', width: '32', height: '32' });
        mask.appendChild(mk('rect', { width: '32', height: '32', fill: '#fff' }));
        mask.appendChild(mk('rect', { x: '13.4', y: '15.6', width: '20', height: '17', rx: '4', fill: '#000' }));
        defs.appendChild(mask);
        svg.appendChild(defs);
        for (var i = 0; i < paths.length; i++) paths[i].setAttribute('mask', 'url(#' + MASK_ID + ')');
        svg.appendChild(mk('path', { 'fill-rule': 'evenodd', d: CARD_D }));
    }
    function decorate(vm) {
        var box = document.querySelector('.player-interaction__container');
        var idx = ownIndex(vm);
        if (!box || idx < 0) return;
        var el = box.querySelectorAll('.player-interaction__item')[idx];
        if (!el || (el.textContent || '').indexOf(TITLE) < 0) return;     // элемент ещё не отрисован
        var stale = box.querySelectorAll('[data-pravo-lic-item]');
        for (var sI = 0; sI < stale.length; sI++) if (stale[sI] !== el) stale[sI].removeAttribute('data-pravo-lic-item');
        if (!el.hasAttribute('data-pravo-lic-item')) el.setAttribute('data-pravo-lic-item', '1');
        var svg = el.querySelector('svg');
        if (!svg || svg.hasAttribute('data-pravo-lic')) return;
        svg.setAttribute('data-pravo-lic', '1');
        try { paintIcon(svg); dbg('иконка дорисована'); } catch (er) { dbg('иконка: ошибка дорисовки', er); }
    }



    // ══════════════ ЗАПАСНОЙ РЕЖИМ: отдельная кнопка-DOM поверх круга ══════════════

    // выбор сектора: явный PRAVO_MOBLIC_SLOT, иначе самый левый свободный
    function pickSlot(vm) {
        var total = vm.DEFAULT_MENU_COUNT || 8;
        var slot = configuredSlot();
        if (typeof slot === 'number' && slot >= 0 && slot < total) return slot;
        var want = targetSlot(vm, total);                     // «слева от Персонажа», если сектор свободен (сдвигать в DOM-режиме нельзя)
        if (want >= vm.menu.length && want < total) return want;
        var best = -1, bestX = Infinity;
        for (var i = vm.menu.length; i < total; i++) {
            var c = coordsFor(vm, i);
            if (c && c.x < bestX) { bestX = c.x; best = i; }
        }
        return best;
    }

    function openDialog(id, nick) {
        closeMenu();
        setTimeout(function () {
            busy = false;
            if (typeof window.showGiveLicTypeDialog === 'function') window.showGiveLicTypeDialog(id, nick);
        }, 80);
    }
    function onClick(e) {
        try { e.stopPropagation(); e.preventDefault(); } catch (er) {}
        if (busy) return;
        try { window.playSound('player_interaction/click-fast.mp3'); } catch (er) {}
        busy = true;
        withTargetId(openDialog);
    }

    // Иконка запасной кнопки: <img> с SVG в data-URI (не зависит от CSS страницы)
    var LIC_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="#e0bf3e"><defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32"><rect width="32" height="32" fill="#fff"/><rect x="13.4" y="15.6" width="20" height="17" rx="4" fill="#000"/></mask></defs><g mask="url(#m)"><path d="M24 8C24 12.4183 20.4183 16 16 16C11.5817 16 8 12.4183 8 8C8 3.58172 11.5817 0 16 0C20.4183 0 24 3.58172 24 8Z"/><path d="M26.0113 32H32C32 27.7565 30.3143 23.6869 27.3137 20.6863C24.3131 17.6857 20.2435 16 16 16C11.7565 16 7.68688 17.6857 4.68629 20.6863C1.68571 23.6869 0 27.7565 0 32H6.65881C7.17634 28.7259 8.34695 25.3575 10.3003 23.1111C9.45815 24.9955 8.58027 28.4528 9.12668 32L23.5435 32C24.0899 28.4528 23.212 24.9955 22.3698 23.1111C24.3232 25.3575 25.4938 28.7259 26.0113 32Z"/></g><path fill-rule="evenodd" d="' + CARD_D + '"/></svg>';
    var LIC_ICON_URI = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LIC_ICON_SVG);

    function buildIcon(sa) {
        return '<img ' + sa + ' class="player-interaction__icon-lic" draggable="false" alt="" src="' + LIC_ICON_URI + '"' +
            ' style="display:block;width:2.96vh;height:2.96vh;object-fit:contain;pointer-events:none;user-select:none;-webkit-user-drag:none">';
    }

    function injectDom(vm, box) {
        removeBtn();
        var slot = pickSlot(vm);
        if (slot < 0) { console.warn('[PRAVO] Нет свободного сектора в PlayerInteraction для кнопки лицензии'); return; }
        var c = coordsFor(vm, slot);
        if (!c) return;

        var sa = scopeAttr(box);
        var b = document.createElement('div');
        b.id = BTN_ID;
        b.className = 'player-interaction__item';
        b.setAttribute(sa, '');
        b.style.transform = 'translate(' + c.x + 'px, ' + c.y + 'px)';
        b.style.cursor = 'pointer';
        b.style.webkitTapHighlightColor = 'transparent';
        var icon = PRAVO_MOBLIC_ICON
            ? '<img ' + sa + ' src="' + PRAVO_MOBLIC_ICON + '" style="width:2.96vh;height:2.96vh;object-fit:contain;display:block">'
            : buildIcon(sa);
        b.innerHTML = icon + '<div ' + sa + ' class="player-interaction__title">' + TITLE + '</div>';
        try {   // для отладки: видно, загрузилась ли картинка
            var _im = b.querySelector('img');
            if (_im) {
                _im.addEventListener('load', function () { dbg('иконка загружена', _im.naturalWidth + 'x' + _im.naturalHeight); });
                _im.addEventListener('error', function () { dbg('иконка НЕ загрузилась (data-URI)'); });
            }
        } catch (er) {}
        b.addEventListener('click', onClick);
        b.addEventListener('touchstart', function () { b.style.filter = 'brightness(0.6)'; }, { passive: true });
        b.addEventListener('touchend', function () { b.style.filter = ''; }, { passive: true });
        b.addEventListener('touchcancel', function () { b.style.filter = ''; }, { passive: true });
        // ПК: при наведении подсвечиваем СВОЙ сектор (родной hoveredOption игры про нашу кнопку не знает
        // и держит подсветку на последней категории), сбрасываем чужую подсветку и играем звук круга.
        // На мобилке не вешаем: после тапа браузер эмулирует mouse-события.
        if (!(window.App && window.App.isMobile)) {
            var showHover = function () {
                try {
                    var v = getVm();
                    if (!v || v.k == null || v.innerRadius == null) return;
                    hideHover();
                    if (typeof v.resetMainHover === 'function') v.resetMainHover();
                    var r = v.innerRadius - v.convert(48 * 0.9) / 4;   // как в onMouseOver компонента
                    var cc = v.getCoords(r, (v.k * slot + Math.PI / 2) % (Math.PI * 2));
                    var img = document.createElement('img');
                    img.id = HOV_ID;
                    img.setAttribute(sa, '');
                    img.className = 'player-interaction__sector';
                    img.src = v.images['/src/assets/images/player-interaction/option_hover.svg'];
                    img.style.transform = 'translate(' + cc.x + 'px, ' + cc.y + 'px) rotate(' + (v.k * slot * 180 / Math.PI) + 'deg)';
                    img.style.pointerEvents = 'none';
                    box.appendChild(img);
                    window.playSound('player_interaction/wheel.mp3');
                } catch (er) { dbg('hover error', er); }
            };
            b.addEventListener('mouseenter', showHover);
            b.addEventListener('mouseleave', hideHover);
            b.addEventListener('mousedown', function () { b.style.filter = 'brightness(0.6)'; });
            b.addEventListener('mouseup', function () { b.style.filter = ''; });
        }
        box.appendChild(b);
        S.mode = 'dom';
        if (!warned) { warned = true; console.warn('[PRAVO][MOBLIC] пункт в круге не встроился — включена запасная кнопка (включите PRAVO_MOBLIC_DEBUG для причин)'); }
        dbg('режим: dom | слот:', slot, '| ник:', lastNick, '| mobile:', !!(window.App && window.App.isMobile));

    }



    // ══════════ ДВИЖОК: состояние + опрос раз в 100 мс ══════════
    // Не зависит от того, увидели мы событие открытия или нет: каждый тик сравниваем то, что ДОЛЖНО быть в круге
    // (пункт «Выдача лицензии», если цель — игрок и условия выполнены), с тем, что ЕСТЬ, и чиним расхождение.
    // Новый экземпляр компонента = новая сессия (игра создаёт PlayerInteraction заново при каждом открытии;
    // повторный openInterface при открытом меню игра игнорирует, а новые данные приходят в тот же компонент).
    var patchedVms = (typeof WeakSet === 'function') ? new WeakSet() : null;
    function emptyS() { return { vm: null, nick: '', src: '', mode: '', sig: '', stall: 0, decision: '', nativeFailedSig: null, at: 0, sawAction: false }; }
    var S = emptyS();

    function piBox() { return document.querySelector('.player-interaction__container'); }
    function isReady(vm, box) {
        try {
            var last = vm && Array.isArray(vm.menu) && vm.menu.length ? vm.menu[vm.menu.length - 1] : null;
            return !!(box && vm && vm.k != null && vm.innerRadius != null && last && typeof last.x === 'number');
        } catch (e) { return false; }
    }
    function menuSig(vm) {
        try { return vm.menu.length + ':' + vm.menu.map(function (m) { return m ? String(m.id) + '/' + (m.title || '') : '-'; }).join('|'); } catch (e) { return '?'; }
    }
    // '' — можно показывать; иначе причина, почему нет
    function whyNot(nick) {
        if (window.__ahkRadialOpen === true) return 'открыто своё круговое меню АХК';
        if (window.PRAVO_MOBLIC_BTN_ENABLED === false) return 'PRAVO_MOBLIC_BTN_ENABLED=false';
        if (typeof window.showGiveLicTypeDialog !== 'function') return 'нет showGiveLicTypeDialog';
        // Платформа-зависимые условия (скин + Лицензёр + на мобилке помощник) — в одном месте, как у «Кругового меню»
        if (typeof window._pravoCircleAllowed !== 'function' || !window._pravoCircleAllowed()) {
            return '_pravoCircleAllowed()=false | skin: ' + window._pravoSkinId + ' | rank: ' + window._pravoRank +
                ' | mobile: ' + !!(window.App && window.App.isMobile) + ' | helper: ' + !!(LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED);
        }
        // «Быстрая выдача лицензии» выключена в установщике → пункта в круге нет (и на ПК тоже)
        if (typeof window._pravoQuickGiveOn !== 'function' || !window._pravoQuickGiveOn()) return '«Быстрая выдача лицензии» выключена в установщике';
        if (!nick) return 'ник цели не определён (меню не игрока или компонент ещё не заполнен)';
        if (!NICK_RE.test(nick)) return 'ник не похож на ник игрока: ' + JSON.stringify(nick);
        return '';
    }
    function setDecision(d) {
        if (S.decision === d) return;
        S.decision = d;
        dbg('решение:', d, '| ник=' + JSON.stringify(S.nick) + ' (' + S.src + ')');
    }
    function release(why) {
        if (S.vm || S.mode || S.nick) dbg('release:', why, '| режим=' + (S.mode || '—'), '| ник=' + JSON.stringify(S.nick));
        if (window.__pravoLicPick === true) {
            window.__pravoLicPick = false;
            if (typeof window.__pravoChatSync === 'function') window.__pravoChatSync();
        }
        window.__pravoLicPick = false;
        releaseLabels();
        removeBtn();
        detachCapture();
        S = emptyS();
        busy = false;
    }

    function begin(vm) {
        if (S.vm) release('компонент заменён новым');
        S = emptyS();
        S.vm = vm; S.at = Date.now();
        busy = false;
        dbg('новая сессия: создан PlayerInteraction | пунктов=' + ((vm.menu && vm.menu.length) || 0) +
            ' | actionName=' + JSON.stringify(vm.actionName) + ' | openParams=' + (vm.openParams === undefined ? 'нет' : JSON.stringify(vm.openParams).slice(0, 120)));
    }
    function onTarget(vm, t) {
        var prev = S.nick;
        S.nick = t.nick; S.src = t.src; lastNick = t.nick;
        dbg('цель:', JSON.stringify(t.nick), '| источник=' + t.src, '| known=' + t.known);
        if (prev && t.nick !== prev) {   // в уже открытом меню цель поменялась — старый пункт снимаем, соберём заново
            dbg('СМЕНА ЦЕЛИ:', prev + ' → ' + (t.nick || '—'));
            try { removeEntry(vm); } catch (e) {}
            S.mode = ''; S.nativeFailedSig = null; busy = false; S.decision = '';
        }
        var ev = Target.last();
        if (ev.nick && t.nick && ev.nick !== t.nick && Date.now() - ev.at < 5000)
            dbg('РАСХОЖДЕНИЕ: сервер открывал меню для ' + ev.nick + ', а на экране ' + t.nick + ' — берём то, что на экране');
    }

    function tryNative(vm, box) {
        if (window.PRAVO_MOBLIC_NATIVE === false) { dbg('native: выключено PRAVO_MOBLIC_NATIVE=false'); return false; }
        try {
            if (!Array.isArray(vm.menu) || typeof vm.onSelectOption !== 'function' || typeof vm.setOptionsPositions !== 'function') {
                dbg('native: у компонента нет нужных данных/методов'); return false;
            }
            if (!patchVm(vm)) { dbg('native: не удалось подменить методы компонента'); return false; }
            if (!hasEntry(vm) && !addEntry(vm)) { dbg('native: нет свободного сектора или пустой список лицензий | пунктов=' + vm.menu.length); return false; }
            removeBtn();
            attachCapture(box);
            S.mode = 'native'; S.sig = menuSig(vm);
            dbg('режим: native | слот:', ownIndex(vm), '| ник:', S.nick, '| mobile:', !!(window.App && window.App.isMobile));
            return true;
        } catch (er) {
            dbg('native: ошибка', er);
            try { removeEntry(vm); } catch (e2) {}
            return false;
        }
    }
    function ensureEntry(vm, box) {
        if (S.mode === 'native') {
            if (hasEntry(vm)) { attachCapture(box); return; }
            dbg('пункт пропал — меню пересобрано, возвращаем', menuSig(vm));
            S.mode = '';
        }
        if (S.mode === 'dom') {
            if (document.getElementById(BTN_ID)) return;
            S.mode = '';
        }
        var sig = menuSig(vm);
        if (S.nativeFailedSig !== sig) {
            if (tryNative(vm, box)) return;
            S.nativeFailedSig = sig;
        }
        if (!document.getElementById(BTN_ID)) injectDom(vm, box);
    }
    function tick() {
        var open = isOpen(), vm = open ? getVm() : null;
        if (!open || !vm) { if (S.vm || S.mode || S.nick) release(open ? 'компонента нет' : 'меню закрыто'); return; }
        if (vm !== S.vm) begin(vm);
        var t = Target.read(vm, S);
        if (t.nick !== S.nick || t.src !== S.src) onTarget(vm, t);
        var box = piBox();
        if (!isReady(vm, box)) {
            S.stall++;
            if (S.stall === 1) dbg('ждём компонент:', JSON.stringify({ box: !!box, k: vm.k != null, innerRadius: vm.innerRadius != null, menuLen: (vm.menu && vm.menu.length) || 0 }));
            if (S.stall === 40) dbg('компонент не готов 4с (продолжаем ждать) | ник=' + JSON.stringify(S.nick));
            return;
        }
        if (S.stall) { dbg('компонент готов, ждали тиков: ' + S.stall); S.stall = 0; }
        var why = whyNot(S.nick);
        if (why) {
            setDecision('НЕ показываем: ' + why);
            if (hasEntry(vm)) { try { removeEntry(vm); } catch (e) {} }
            if (S.mode) { removeBtn(); detachCapture(); S.mode = ''; }
            return;
        }
        setDecision('показываем «Выдача лицензии»');
        try {
            ensureEntry(vm, box);
            syncLabels(vm);                                // страховка: если $watch недоступен или ники сбросил кто-то ещё
            if (S.mode === 'native') decorate(vm);
            else if (S.mode === 'dom') {
                var el = document.getElementById(BTN_ID);  // как у остальных кнопок: открыта подкатегория — приглушаем
                if (el) el.style.opacity = (vm.selectedOption !== null && vm.selectedOption !== undefined) ? '0.6' : '1';
            }
        } catch (er) { dbg('ОШИБКА в tick:', er); }
    }

    // ID цели — ник перечитываем с экрана в момент нажатия, ID узнаём у сервера («/id <ник>»)
    function withTargetId(cb) {
        var vm = getVm();
        var t = vm ? Target.read(vm, S) : { nick: '', src: 'нет компонента' };
        var nick = t.nick || S.nick || '';
        dbg('withTargetId: на экране=' + JSON.stringify(t.nick) + ' (' + t.src + ') | S.nick=' + JSON.stringify(S.nick) + ' | режим=' + (S.mode || '—'));
        if (!nick) { busy = false; notify('~r~Выдача лицензии~n~~w~Не удалось определить игрока'); return; }
        window._pravoResolveId(nick, function (id) {
            if (!isOpen()) { busy = false; dbg('меню закрыли, пока искали ID'); return; }
            if (id === null) { busy = false; notify('~r~Выдача лицензии~n~~w~/id: ' + window._pravoSrvWhy()); return; }
            cb(id, nick);
        });
    }

    // события открытия/обновления только «подталкивают» движок — решает он сам по состоянию компонента
    function onOpen(params, was) { Target.event(params, was ? 'open (меню уже было открыто)' : 'open'); if (!was) busy = false; setTimeout(tick, 0); }
    function onUpdate(params) { Target.event(params, 'update'); setTimeout(tick, 30); }
    setInterval(tick, 100);
    window.__pravoMobLicState = function () {
        return { nick: S.nick, src: S.src, mode: S.mode, decision: S.decision, stall: S.stall, open: isOpen(), busy: busy, sessionAgeMs: S.at ? Date.now() - S.at : null, event: Target.last() };
    };

    // openInterface('PlayerInteraction', params)
    var _oi = window.openInterface;
    window.openInterface = function (name, params) {
        var was = false;
        if (name === 'PlayerInteraction') { try { was = isOpen(); } catch (e) {} }
        var r = _oi.apply(this, arguments);
        if (name === 'PlayerInteraction') { try { onOpen(params, was); } catch (e) { dbg('openInterface hook:', e); } }
        return r;
    };

    // updateParams('PlayerInteraction', json) — сервер может обновить меню на лету
    var _up = window.updateParams;
    if (typeof _up === 'function') {
        window.updateParams = function (name, params) {
            var r = _up.apply(this, arguments);
            if (name === 'PlayerInteraction') { try { onUpdate(params); } catch (e) { dbg('updateParams hook:', e); } }
            return r;
        };
    }

    console.log('[PRAVO] ✅ Пункт «Выдача лицензии» в круге PlayerInteraction установлен (' + VERSION + ')');
})();
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
// ЧАТ ПРИ ОТКРЫТОМ РАДИАЛЬНОМ МЕНЮ (PlayerInteraction) — Radmir (ПК) и Hassle (мобилка).
//
// Почему чат был тёмным: Hud и PlayerInteraction — два соседних .interface (оба z-index:1), а
// PlayerInteraction в DOM позже, поэтому весь его слой (тёмная подложка круга :after на 600% экрана
// и картинка bg14.png в :before) лежит ВЫШЕ всего Hud, включая чат. Кроме того, при открытии меню
// игра ставит чату «неактивное» состояние (setChatIsInactive(true)) и он выцветает.
//
// Работает ТОЛЬКО пока в круге раскрыт выбор типа лицензии нашего пункта (ровно тогда же, когда
// включаются ники); в остальных меню и в самом круге всё как в игре.
//
// Что делаем:
//   1) штатные :before (bg14) и :after (подложка) круга прячем и рисуем ровно то же самое сами —
//      отдельным слоем ВНУТРИ Hud (в том же .interface, что и чат);
//   2) на время открытого меню поднимаем чату z-index выше нашего слоя. Итог по порядку снизу вверх:
//      остальной Hud → подложка + bg14 → ЧАТ → (слой PlayerInteraction) круг, пункты, сектора.
//      Подложка и bg14 остаются на месте целиком (никаких «дыр»), просто лежат под чатом;
//   3) чат не даём погасить (isInactive), пока меню открыто.
// Никаких файлов игры не трогаем — только pravo.js.
//
// Hassle (мобилка): чат — другой компонент (.chat-container > .chat), и игра вообще прячет его, пока открыт
// PlayerInteraction (hideChat: "mobile" → Hud.setChatStatus(false)). На время выбора лицензии чат
// показываем обратно (Hud.setChatStatus(true)), при возврате в круг — прячем, как в игре.
//
// Настройки:
//   window.PRAVO_CHAT_UNDIM = false — вернуть как в игре (чат затемняется / на мобилке скрыт).
// ══════════════════════════════════════════════════════════════════════════════
(function _pravoChatUnderRadial() {
    if (window.__pravoChatUndim) return;
    window.__pravoChatUndim = true;

    var DIM_ID = 'pravo-pi-dim', STYLE_ID = 'pravo-pi-undim-css', HTML_CLS = 'pravo-pi-undim';
    var Z_DIM = 4000, Z_CHAT = 4001;   // Hud-овские z-index ≤ 10 (кроме окна помощи 9999) — оба выше остального Hud
    var bgUrl = null, lastSig = '';

    function dbg() {
        if (!window.PRAVO_MOBLIC_DEBUG) return;
        try { console.log.apply(console, ['[PRAVO][CHAT]'].concat([].slice.call(arguments))); } catch (e) {}
    }
    function isMobile() { return !!(window.App && window.App.isMobile); }
    function isOpen() { try { return !!window.getInterfaceStatus('PlayerInteraction'); } catch (e) { return false; } }
    // только пока в круге раскрыт выбор типа лицензии (тот же момент, когда включаются ники)
    function enabled() { return window.PRAVO_CHAT_UNDIM !== false && window.__pravoLicPick === true && isOpen(); }
    function getChat() {
        try {
            var hud = window.interface && window.interface('Hud');
            return (hud && hud.$refs && hud.$refs.chat) || null;
        } catch (e) { return null; }
    }
    function getHud() {
        try { return (window.interface && window.interface('Hud')) || null; } catch (e) { return null; }
    }
    // корневой элемент чата: Radmir — .radmir-chat, Hassle — .chat-container (внутри .chat)
    function chatEl() {
        var c = getChat();
        return (c && c.$el && c.$el.nodeType === 1 && c.$el) ||
            document.querySelector('.radmir-chat') || document.querySelector('.chat-container');
    }
    // .interface-обёртка Hud: в ней лежат и чат, и остальной Hud (.hud без z-index контекст не создаёт)
    function hudLayer() {
        var el = chatEl();
        return el ? el.closest('.interface') : null;
    }
    // Hassle (мобилка): игра скрыла чат (hideChat:"mobile") — на время выбора лицензии показываем
    var chatForced = false;
    function forceChatShown() {
        if (!isMobile()) return;
        var hud = getHud();
        if (!hud || typeof hud.setChatStatus !== 'function') return;
        if (hud.chatStatus === false) {
            try { hud.setChatStatus(true); chatForced = true; dbg('чат показан (Hassle)'); } catch (e) {}
        }
    }
    function restoreChatHidden() {
        if (!chatForced) return;
        chatForced = false;
        // вернулись в круг (меню открыто) — прячем чат, как это делает игра; если меню закрыто, чат вернёт сама игра
        if (!isOpen()) return;
        var hud = getHud();
        try { if (hud && typeof hud.setChatStatus === 'function') hud.setChatStatus(false); } catch (e) {}
    }
    function html() { return document.documentElement; }

    (function injectCss() {
        if (document.getElementById(STYLE_ID)) return;
        var st = document.createElement('style');
        st.id = STYLE_ID;
        st.textContent =
            // штатные подложка (:after) и bg14 (:before) круга прячем — вместо них наш слой под чатом
            'html.' + HTML_CLS + ' .player-interaction__container:before,' +
            'html.' + HTML_CLS + ' .player-interaction__container:after{display:none!important}' +
            // чат поднимаем над нашим слоем; z-index из transition:all не анимируем, чтобы чат не «проныривал» под слой
            'html.' + HTML_CLS + ' .radmir-chat{z-index:' + Z_CHAT + '!important;' +
                'transition-property:opacity,left,top,transform!important}' +
            'html.' + HTML_CLS + ' .chat-container>.chat{z-index:' + Z_CHAT + '!important}' +
            // без fade: подмена штатной подложки нашей должна произойти в одном кадре, иначе видно «провал» затемнения
            '#' + DIM_ID + '{position:fixed;left:0;top:0;width:100vw;height:100vh;overflow:hidden;' +
                'pointer-events:none;z-index:' + Z_DIM + '}' +
            '#' + DIM_ID + ' .pravo-pi-bg{position:absolute}';
        (document.head || document.documentElement).appendChild(st);
    })();

    // Пока меню открыто, чат не должен выцветать (в том числе по 20-секундному таймеру неактивности)
    function keepChatActive() {
        var c = getChat();
        if (!c || !c.isInactive) return;
        try {
            if (typeof c.clearInactiveTimeout === 'function') c.clearInactiveTimeout();
            c.isInactive = false;
        } catch (e) {}
    }

    // Адрес bg14.png берём у самого круга (хэш в имени файла у сборок разный)
    function readBgUrl(box) {
        try {
            var bg = getComputedStyle(box, '::before').backgroundImage || '';
            var m = /url\((['"]?)(.*?)\1\)/.exec(bg);
            return m ? m[2] : null;
        } catch (e) { return null; }
    }

    // Убираем наш слой и возвращаем штатные :before/:after в ТОМ ЖЕ кадре — без промежутка без затемнения
    function teardown() {
        var dim = document.getElementById(DIM_ID);
        if (dim && dim.parentNode) dim.parentNode.removeChild(dim);
        html().classList.remove(HTML_CLS);
        lastSig = '';
        restoreChatHidden();
        // вернулись в круг (меню открыто) — чат снова «неактивный», как в игре
        if (isOpen() && !chatForced && !isMobile() && window.PRAVO_CHAT_UNDIM !== false && typeof window.setChatIsInactive === 'function') {
            try { window.setChatIsInactive(true); } catch (e) {}
        }
        dbg('слой убран');
    }

    function tick() {
        if (!enabled()) {
            if (document.getElementById(DIM_ID) || html().classList.contains(HTML_CLS)) teardown();
            return;
        }
        keepChatActive();
        forceChatShown();
        var box = document.querySelector('.player-interaction__container');
        var host = hudLayer();
        if (!box || !host) return;                   // чата/круга ещё нет — остаётся штатное поведение игры
        var cr = box.getBoundingClientRect();
        if (!cr.width || !cr.height) return;
        if (!bgUrl) bgUrl = readBgUrl(box);          // читаем ДО того, как спрячем штатный :before
        if (!bgUrl) return;                          // не смогли прочитать — ничего не ломаем

        var dim = document.getElementById(DIM_ID);
        if (dim && dim.parentNode !== host) { dim.parentNode && dim.parentNode.removeChild(dim); dim = null; }
        if (!dim) {
            dim = document.createElement('div');
            dim.id = DIM_ID;
            var bg = document.createElement('div');
            bg.className = 'pravo-pi-bg';
            dim.appendChild(bg);
            host.appendChild(dim);
            lastSig = '';
            dbg('слой создан');
        }
        html().classList.add(HTML_CLS);              // штатные :before/:after прячутся тем же кадром, в котором уже есть наш слой (ниже стили считаются синхронно)

        var vh = window.innerHeight, vhp = vh / 100;
        var cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
        var sig = [Math.round(cx), Math.round(cy), Math.round(cr.width), window.innerWidth, vh].join(',');
        if (sig === lastSig) return;
        lastSig = sig;

        // 1) подложка: тот же радиальный градиент, что у штатного :after (50% от 600% ширины круга = 3 ширины)
        var R = Math.round(cr.width * 3);
        dim.style.background = 'radial-gradient(circle ' + R + 'px at ' + Math.round(cx) + 'px ' + Math.round(cy) + 'px,' +
            '#141414e6 30%,#141414cc 40%,#141414b3 50%,#14141499 60%,#14141480 70%)';

        // 2) bg14.png: тот же размер (106.5vh) и по центру круга, как штатный :before
        var b = dim.firstChild, bW = 106.5 * vhp;
        b.style.width = bW + 'px';
        b.style.height = bW + 'px';
        b.style.left = Math.round(cx - bW / 2) + 'px';
        b.style.top = Math.round(cy - bW / 2) + 'px';
        b.style.background = 'url("' + bgUrl + '") 50%/cover no-repeat';

        dbg('слой обновлён: центр', Math.round(cx) + ',' + Math.round(cy), '| R', R, '| bg14', Math.round(bW) + 'px');
    }

    // setChatIsInactive(true) от самого PlayerInteraction (mounted) — гасим, пока меню открыто
    (function hookInactive() {
        var orig = window.setChatIsInactive;
        if (typeof orig !== 'function' || orig.__pravoUndim) return;
        var wrapped = function (e) {
            try {
                if (e && enabled()) {
                    var r = orig.call(this, false);
                    var c = getChat();
                    if (c && typeof c.clearInactiveTimeout === 'function') c.clearInactiveTimeout();
                    return r;
                }
            } catch (er) { dbg('setChatIsInactive:', er); }
            return orig.apply(this, arguments);
        };
        wrapped.__pravoUndim = true;
        window.setChatIsInactive = wrapped;
    })();

    // Мгновенная подмена: её дёргает блок кнопки лицензии в момент, когда выбор раскрылся / закрылся
    window.__pravoChatSync = function () { try { lastSig = ''; tick(); } catch (e) { dbg('sync:', e); } };

    // Быстрые тики сразу после открытия меню (контейнер строится асинхронно), дальше — по интервалу
    var _oi = window.openInterface;
    window.openInterface = function (name) {
        var r = _oi.apply(this, arguments);
        if (name === 'PlayerInteraction') {
            lastSig = '';
            [30, 120, 300].forEach(function (ms) { setTimeout(tick, ms); });
            if (window.PRAVO_MOBLIC_DEBUG) setTimeout(function () { if (isOpen()) window.pravoChatProbe(); }, 700);
        }
        return r;
    };
    // Закрытие меню: слой гасим сразу (иначе он провисит до ближайшего тика)
    var _ci = window.closeInterface;
    if (typeof _ci === 'function') {
        window.closeInterface = function (name) {
            var r = _ci.apply(this, arguments);
            if (name === 'PlayerInteraction') { try { teardown(); } catch (e) {} }
            return r;
        };
    }
    setInterval(tick, 250);

    // ── Диагностика ────────────────────────────────────────────────────────────────────────────
    // window.pravoChatProbe() — вручную; при window.PRAVO_MOBLIC_DEBUG = true запускается сама через 700 мс
    // после открытия круга. Пишет в консоль с префиксом [PRAVO][PROBE].
    window.pravoChatProbe = function () {
        try {
            var L = function () { console.log.apply(console, ['[PRAVO][PROBE]'].concat([].slice.call(arguments))); };
            var chat = chatEl(), dim = document.getElementById(DIM_ID);
            var box = document.querySelector('.player-interaction__container');
            var cs = chat && getComputedStyle(chat);
            L('круг открыт:', isOpen(), '| выбор лицензии раскрыт:', window.__pravoLicPick === true, '| html-класс:', html().classList.contains(HTML_CLS),
              '| bg14:', bgUrl ? 'url найден' : 'url НЕ найден', '| isInactive:', (getChat() || {}).isInactive);
            var chatZ = chat && (chat.querySelector(':scope > .chat') || chat);
            L('платформа:', isMobile() ? 'Hassle (мобилка)' : 'ПК', '| чат:', chat ? chat.className : 'НЕ НАЙДЕН',
              '| chatStatus:', (getHud() || {}).chatStatus, '| показан нами:', chatForced);
            L('чат: z=' + (chatZ ? getComputedStyle(chatZ).zIndex : '—'), 'opacity=' + (cs ? cs.opacity : '—'),
              '| в .interface:', !!(chat && chat.closest('.interface')));
            if (dim) {
                var dc = getComputedStyle(dim);
                L('слой: z=' + dc.zIndex, 'opacity=' + dc.opacity, '| в одном .interface с чатом:',
                  !!(chat && dim.parentNode === chat.closest('.interface')));
            } else L('нашего слоя НЕТ в DOM');
            if (box) L('штатные :before/:after круга скрыты:',
                getComputedStyle(box, '::before').display === 'none' && getComputedStyle(box, '::after').display === 'none');
            if (chat && chat.getBoundingClientRect().width > 1) {
                var r = chat.getBoundingClientRect();
                var els = document.elementsFromPoint(r.left + 30, r.top + 14);
                L('сверху вниз над чатом:', els.slice(0, 8).map(function (e) {
                    return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') +
                        (e.className && e.className.baseVal === undefined && e.className ? '.' + String(e.className).trim().split(/\s+/)[0] : '');
                }).join(' > '));
            }
        } catch (e) { try { console.log('[PRAVO][PROBE] ошибка:', e); } catch (_) {} }
    };

    console.log('[PRAVO] ✅ Чат над затемнением радиального меню при выборе лицензии (Radmir + Hassle) установлен');
})();
// ══════════════════════════════════════════════════════════════════════════════

// ══════ Кнопка авто-ответа «Нахожусь в правительстве» у входящих SMS ══════
var PRAVO_SMS_BTN_ENABLED = true;
var PRAVO_SMS_TEXT = 'Здравствуйте, нахожусь в правительстве [/gps - Правительство]'; // текст пункта «Место»
// Пункты, в которые раскрывается кнопка SMS: подпись -> что отправить в /sms
var PRAVO_SMS_LABEL_PLACE = 'Место';
var PRAVO_SMS_LABEL_PRICE = 'Ценовая политика';
// Текст «Ценовой политики» собирается из _GIVE_LIC_TYPES (те же цены, что в меню выдачи). Хочешь свой текст - впиши строку сюда.
var PRAVO_SMS_TEXT_PRICE = '';
// ── Отправка SMS с разбиением на части и очередью ─────────────────────────────
// Сервер отвечает «Слишком длинное сообщение», если текст SMS длинный: 61 символ проходил, 80 - нет (точный лимит /sms в дампе мода не найден).
// Поэтому режем на части <= PRAVO_SMS_MAX_LEN и шлём подряд. Если снова увидите «Слишком длинное сообщение» - уменьшите число.
var PRAVO_SMS_MAX_LEN = 61;
var PRAVO_SMS_PART_DELAY = 700; // мс между частями (как PRAVO_CHAT_PART_DELAY у обычного чата); плюс ждём по модели антифлуда
var _pravoSmsQueue = [];
var _pravoSmsBusy = false;
var _pravoSmsLastAt = 0;
// Сервер режет частые SMS ответом «Подождите несколько секунд...» (серый текст в чате, команда НЕ выполняется).
// Своего кулдауна /sms в дампе мода нет (PHONE_SMS_INTERVAL = 500 мс нигде не применяется, проверка в закрытой части), поэтому подстраиваемся:
// получили «Подождите...» -> часть возвращается в начало очереди, пауза между частями растёт и запоминается.
var PRAVO_SMS_GAP_STEP = 1500;   // мс: на сколько растёт пауза между частями после каждого «Подождите...»
var PRAVO_SMS_GAP_MAX = 8000;    // мс: потолок паузы
var PRAVO_SMS_RETRIES = 4;       // сколько раз повторяем одну часть, прежде чем сдаться
var PRAVO_SMS_ACK_WINDOW = 2500; // мс после отправки части, в течение которых «Подождите...» считаем ответом именно на неё
var _pravoSmsGap = PRAVO_SMS_PART_DELAY;
var _pravoSmsLast = null;        // { job, at, done } - последняя отправленная часть

// Режем по ", " (запятая остаётся в конце строки); слишком длинный кусок без запятых - общим резаком по словам
function _pravoSmsSplit(text, max) {
    text = String(text == null ? '' : text).trim();
    max = max || PRAVO_SMS_MAX_LEN;
    if (text.length <= max) return text ? [text] : [];
    var toks = text.split(', '), parts = [], cur = '';
    for (var i = 0; i < toks.length; i++) {
        var piece = toks[i] + (i < toks.length - 1 ? ',' : '');
        var cand = cur ? cur + ' ' + piece : piece;
        if (cand.length <= max) { cur = cand; continue; }
        if (cur) parts.push(cur);
        cur = piece;
        if (cur.length > max) {
            var sub = _pravoSplitChat(cur, max);
            cur = sub.pop() || '';
            parts = parts.concat(sub);
        }
    }
    if (cur) parts.push(cur);
    return parts;
}
function _pravoSmsDrain() {
    if (_pravoSmsBusy) return;
    _pravoSmsBusy = true;
    (function next() {
        if (!_pravoSmsQueue.length) { _pravoSmsBusy = false; return; }
        var now = Date.now();
        var gap = Math.max(0, _pravoSmsGap - (now - _pravoSmsLastAt));         // пауза между частями (растёт, если сервер просил подождать)
        var fw = _pravoFloodWait(1);                                            // антифлуд сервера (3000/1000 за команду)
        var w = Math.max(gap, fw);
        if (w > 0) {
            if (fw >= 700) { try { gtAdd('~y~Антифлуд~n~~w~SMS через ' + (fw / 1000).toFixed(1) + ' с', Math.min(fw + 300, 2500), 3); } catch (_) {} }
            setTimeout(next, w + 5);
            return;
        }
        var job = _pravoSmsQueue.shift();
        _pravoSendCmd('/sms ' + job.number + ' ' + job.text);
        _pravoSmsLastAt = Date.now();
        _pravoSmsLast = { job: job, at: _pravoSmsLastAt, done: false };
        setTimeout(next, _pravoSmsGap);
    })();
}
// Сервер ответил «Подождите несколько секунд...» на только что отправленную часть -> повторяем её позже
function _pravoSmsOnWait() {
    var l = _pravoSmsLast;
    if (!l || l.done || Date.now() - l.at > PRAVO_SMS_ACK_WINDOW) return; // это «Подождите» от другой команды
    l.done = true;
    var job = l.job;
    job.tries = (job.tries || 0) + 1;
    _pravoSmsGap = Math.min(PRAVO_SMS_GAP_MAX, _pravoSmsGap + PRAVO_SMS_GAP_STEP);
    try { console.log('[PRAVO][SMS] «Подождите...» -> повтор части (' + job.tries + '), пауза ' + _pravoSmsGap + ' мс', job.text); } catch (_) {}
    if (job.tries > PRAVO_SMS_RETRIES) {
        try { gtAdd('~r~SMS не ушло~n~~w~Сервер не принял сообщение', 3000, 3); } catch (_) {}
        return;
    }
    try { gtAdd('~y~SMS~n~~w~Сервер просит подождать, повтор через ' + (_pravoSmsGap / 1000).toFixed(1) + ' с', Math.min(_pravoSmsGap + 300, 3500), 3); } catch (_) {}
    _pravoSmsQueue.unshift(job);
    _pravoSmsDrain(); // если цикл уже остановился (очередь опустела) - запускаем заново
}
// Эхо отправителю «SMS: ... | Получатель: ...» = часть дошла, «Подождите» после неё уже не к ней
function _pravoSmsOnAck() {
    if (_pravoSmsLast) _pravoSmsLast.done = true;
}
function _pravoSmsSend(number, text) {
    var parts = _pravoSmsSplit(text, PRAVO_SMS_MAX_LEN);
    for (var i = 0; i < parts.length; i++) _pravoSmsQueue.push({ number: number, text: parts[i] });
    try { console.log('[PRAVO][SMS] -> ' + number + ': ' + parts.length + ' сообщ.', parts); } catch (_) {}
    _pravoSmsDrain();
}

function _pravoSmsPriceText() {
    if (PRAVO_SMS_TEXT_PRICE) return PRAVO_SMS_TEXT_PRICE;
    try {
        // Одним SMS: короткие названия («Проф. права» -> «Проф»), префикс «Цены: » - только если влезает в PRAVO_SMS_MAX_LEN
        var list = _GIVE_LIC_TYPES.map(function (t) { return t.name.replace(/^Проф\.? права$/i, 'Проф') + ' ' + Math.round(t.price / 1000) + 'к'; }).join(', ');
        var cands = ['Цены: ' + list, list];
        for (var i = 0; i < cands.length; i++) if (cands[i].length <= PRAVO_SMS_MAX_LEN) return cands[i];
        return cands[0]; // не влезло даже без префикса - _pravoSmsSend порежет на части
    } catch (e) {
        return 'Цены: Права 10к, Проф 40к, Оружие 85к, Рыбалка 40к, Охота 65к';
    }
}
// Входящее: "SMS: текст | Отправитель: {v:Ник} [т.333351]"; группа 1 = номер
var PRAVO_SMS_RE = /SMS:.*\|\s*Отправитель:.*?\[т\.(\d+)\]/;
var PRAVO_SMS_ACTION = 9001; // числовой id: парсер чата принимает только {btn:число:число:число}
var PRAVO_SMS_ICON = 4;      // id иконки кнопки. В Hud.js есть только 0..3 (0 = трубка), у 4 иконки нет -> рисуем текст «SMS»
var PRAVO_SMS_LABEL = 'Ответ'; // надпись на кнопке (закрыто: стрелка вниз = можно открыть)
var PRAVO_SMS_LABEL_CLOSE = 'Закрыть'; // надпись, пока выбор раскрыт (стрелка вверх = можно закрыть)
var PRAVO_SMS_OPT_SCALE = 1; // размер кнопок «Место / Ценовая политика» относительно «Ответ» / «Закрыть» (1 = одинаковые)
var PRAVO_SMS_OPT_LINE = 1.15; // высота кнопок выбора в размерах шрифта (так движок рисует «Ответ»: ~19px при шрифте ~16.8px); выросла/упала разница - подправьте
var PRAVO_SMS_OUTLINE_COLOR = 'rgba(255,255,255,.65)'; // цвет контура вокруг сообщения + кнопок при раскрытии ('' = без контура)
var PRAVO_SMS_OUTLINE_RADIUS = '1.4vh'; // скругление углов рамки
var PRAVO_SMS_MENU_TIMEOUT = 30000; // мс: через сколько авто-свернуть раскрытый выбор, если ничего не нажали (0 = не сворачивать)
var PRAVO_SMS_MOBILE_SCALE = 2; // Хасл: во сколько раз кнопка больше, чем стандартная мобильная (2.78vh)
var PRAVO_SMS_PC_SCALE = 1.5;    // ПК: во сколько раз кнопка больше штатного кружка (1.85vh); 1.5 = 2.78vh
var PRAVO_SMS_HOVER_TEXT = 'inherit'; // цвет текста «Ответ»/«Закрыть» при наведении и в раскрытом виде: 'inherit' = цвет самого сообщения (жёлтый), либо любой CSS-цвет, например '#000'
var PRAVO_SMS_HOVER_INVERT = true; // при наведении: белый фон + чёрный текст (как у штатных кнопок чата); false = без подсветки

// ── Стили кнопки «SMS» (вместо круглой иконки-трубки) ─────────────────────────
(function _pravoSmsBtnStyle() {
    var id = 'pravo-sms-btn-css';
    if (document.getElementById(id)) return;
    var pcH = 1.85 * PRAVO_SMS_PC_SCALE;              // высота на ПК (штатный кружок 1.85vh * scale)
    var mbH = 2.78 * PRAVO_SMS_MOBILE_SCALE;          // высота на Хасле (штатные 2.78vh * scale)
    var cssOpt = function (h) {
        return 'height:auto!important;min-width:' + (h * 1.85).toFixed(2) + 'vh!important;' +
               'padding:0 ' + (h * 0.38).toFixed(2) + 'vh!important;border-radius:' + (h / 2).toFixed(2) + 'vh!important;' +
               'font-size:' + (h * 0.56).toFixed(2) + 'vh!important;line-height:' + PRAVO_SMS_OPT_LINE + '!important;';
    };
    var css = function (h) {
        return 'height:' + h + 'vh!important;min-width:' + (h * 1.85).toFixed(2) + 'vh!important;' +
               'padding:0 ' + (h * 0.38).toFixed(2) + 'vh!important;border-radius:' + (h / 2).toFixed(2) + 'vh!important;' +
               'font-size:' + (h * 0.56).toFixed(2) + 'vh!important;';
    };
    var s = document.createElement('style');
    s.id = id;
    s.textContent =
        '.chat-message-content__action.pravo-sms-btn{' + css(pcH) +
            'box-sizing:border-box;background:rgba(255,255,255,.25);color:inherit;font-weight:700;line-height:1;' +
            'letter-spacing:.05em;font-family:"Open Sans",var(--fallback-font),sans-serif;user-select:none;-webkit-user-select:none;}' +
        (PRAVO_SMS_HOVER_INVERT ? '.chat-message-content__action.pravo-sms-btn:hover{background:#fff;color:' + PRAVO_SMS_HOVER_TEXT + ';}' : '') +
        '.chat-message-content__action.pravo-sms-btn>*{display:none!important;}' +
        // подпись + стрелка-треугольник (рисуется границами, не глифом - в шрифте чата может не быть символов-стрелок)
        '.chat-message-content__action.pravo-sms-btn::before{content:"' + PRAVO_SMS_LABEL + '";}' +
        '.chat-message-content__action.pravo-sms-btn::after{content:"";display:block;width:0;height:0;margin-left:.45em;' +
            'border-left:.36em solid transparent;border-right:.36em solid transparent;border-top:.46em solid currentColor;}' +
        // раскрыто: «Закрыть» + стрелка вверх, фон как у обычной «Ответ» (не белый); белым становится только при наведении
        '.chat-message-content__action.pravo-sms-btn.pravo-sms-btn--open{background:rgba(255,255,255,.25);color:inherit;}' +
        (PRAVO_SMS_HOVER_INVERT ? '.chat-message-content__action.pravo-sms-btn.pravo-sms-btn--open:hover{background:#fff;color:' + PRAVO_SMS_HOVER_TEXT + ';}' : '') +
        '.chat-message-content__action.pravo-sms-btn.pravo-sms-btn--open::before{content:"' + PRAVO_SMS_LABEL_CLOSE + '";}' +
        '.chat-message-content__action.pravo-sms-btn.pravo-sms-btn--open::after{border-top:0;border-bottom:.46em solid currentColor;}' +
        '.chat-message-content__action.pravo-sms-btn.pravo-sms-btn--mobile{' + css(mbH) + '}' +
        // раскрытый выбор - отдельная строка под сообщением; вид тот же, что у кнопки «Ответ» (свои элементы без data-v -> штатные стили чата не действуют)
        '.pravo-sms-menu{display:flex;align-items:center;flex-wrap:wrap;box-sizing:border-box;padding:.3vh .6vh .35vh;color:#fff;font-weight:700;}' +
        // контур: сообщение (верх+бока) и строка кнопок (бока+низ) = одна скруглённая рамка из настоящих границ (углы ровные).
        // Ширину обеих частей выставляет _pravoSmsFit() по реальным размерам
        (PRAVO_SMS_OUTLINE_COLOR ?
            '.chat-message.pravo-sms-row--active{background-color:rgba(255,255,255,.08)!important;border:.16vh solid ' + PRAVO_SMS_OUTLINE_COLOR + '!important;border-bottom:0!important;' +
                'border-radius:' + PRAVO_SMS_OUTLINE_RADIUS + ' ' + PRAVO_SMS_OUTLINE_RADIUS + ' 0 0!important;}' +
            '.pravo-sms-menu.pravo-sms-menu--attached{background-color:rgba(255,255,255,.08);border:.16vh solid ' + PRAVO_SMS_OUTLINE_COLOR + ';border-top:0;' +
                'border-radius:0 0 ' + PRAVO_SMS_OUTLINE_RADIUS + ' ' + PRAVO_SMS_OUTLINE_RADIUS + ';}'
        : '') +
        // кнопки выбора = тот же вид, что у «Ответ / Закрыть»: тот же шрифт, отступы, скругление, межбуквенный интервал, обводка текста.
        // Высоту НЕ задаём: у «Ответ» (она внутри строки чата) движок игнорирует height и берёт высоту по шрифту, поэтому и тут высота по шрифту.
        '.pravo-sms-opt{' + cssOpt(pcH * PRAVO_SMS_OPT_SCALE) +
            'display:inline-flex;align-items:center;justify-content:center;cursor:pointer;margin-right:.6vh;position:relative;' +
            'box-sizing:border-box;white-space:nowrap;background:rgba(255,255,255,.25);color:#fff;font-weight:700;' +
            'letter-spacing:.05em;font-family:"Open Sans",var(--fallback-font),sans-serif;user-select:none;-webkit-user-select:none;transition:all .25s ease;' +
            'text-shadow:-0.05vw -0.05vw 0 #000,0 -0.05vw 0 #000,0.05vw -0.05vw 0 #000,0.05vw 0 0 #000,0.05vw 0.05vw 0 #000,0 0.05vw 0 #000,-0.05vw 0.05vw 0 #000,-0.05vw 0 0 #000;}' +
        '.pravo-sms-opt.pravo-sms-opt--mobile{' + cssOpt(mbH * PRAVO_SMS_OPT_SCALE) + '}' +
        '.pravo-sms-opt:hover{background:#fff;color:#000;}' +
        // сообщение в одну строку не переносим: «Ответ» -> «Закрыть» длиннее, иначе кнопка уезжает на вторую строку
        '.chat-message.pravo-sms-row--nowrap .chat-message-content{white-space:nowrap!important;}';
    document.head.appendChild(s);
})();

// ── Новый чат Хасла: кнопки - SVG-иконки в .chat-message__actions ─────────────
// Иконки с номером 4 там нет и текста у кнопки нет, поэтому наша кнопка получалась пустой (невидимой).
// Берём родную иконку «сообщение» (тип 1), а фон и подпись дорисовываем стилями.
// Ширину текста чат считает заранее (по 2.23vh на кнопку) и про подпись не знает, поэтому добавляем
// запасные кнопки-пустышки и прячем их: чат резервирует под нашу кнопку нужное место.
var PRAVO_SMS_NEW_ICON = 1;          // 1 = «Написать сообщение» (ACTION_ICONS нового чата)
var PRAVO_SMS_NEW_COLOR = '#1AAE39'; // зелёный, как у родной кнопки сообщения
var _pravoSmsNewSlots = {};          // номер телефона -> сколько кнопок добавили в сообщение

function _pravoSmsChat() {
    try { var h = window.getInterface('Hud'); return (h && h.$refs && h.$refs.chat) || null; } catch (e) { return null; }
}
function _pravoSmsIsNewChat(chat) { return !!chat && typeof chat.parseMessage === 'function'; }
function _pravoSmsFontVh(chat) {
    return (chat && (+chat.MESSAGE_FONT_SIZE_VH || +chat.DEFAULT_FONT_SIZE * (+chat.fontSize || 1))) || 2;
}
function _pravoSmsTags(number) {
    var chat = _pravoSmsChat(), icon = PRAVO_SMS_ICON, n = 1, out = '';
    if (_pravoSmsIsNewChat(chat)) {
        icon = PRAVO_SMS_NEW_ICON;
        n = Math.max(2, Math.min(8, Math.ceil(_pravoSmsFontVh(chat) * 5.9 / 2.23)));
        _pravoSmsNewSlots[number] = n;
    }
    for (var i = 0; i < n; i++) out += '{btn:' + icon + ':' + PRAVO_SMS_ACTION + ':' + number + '}';
    return out;
}
// Наши кнопки всегда последние в сообщении: первую показываем как «Ответ», остальные прячем
function _pravoMarkNewSmsBtns(scope) {
    try {
        var rows = [].slice.call(scope.querySelectorAll('.chat-message'));
        var own = scope.closest ? scope.closest('.chat-message') : null;
        if (own) rows.push(own);
        rows.forEach(function (row) {
            var acts = row.querySelectorAll('.chat-message__action');
            if (!acts.length) return;
            var m = String(row.textContent || '').replace(/\s+/g, '').match(/SMS:.*Отправитель:.*\[т\.(\d+)\]/);
            if (!m) return;
            var n = _pravoSmsNewSlots[m[1]];
            if (!n || acts.length < n) return;
            var first = acts.length - n;
            row.classList.add('pravo-sms-msg');
            acts[first].classList.add('pravo-sms-btn');
            acts[first].classList.add('pravo-sms-new');
            for (var i = first + 1; i < acts.length; i++) acts[i].classList.add('pravo-sms-slot');
        });
    } catch (e) {}
}
(function _pravoSmsNewStyle() {
    var id = 'pravo-sms-new-css';
    if (document.getElementById(id)) return;
    var btn = '.chat-message .chat-message__action.pravo-sms-new';
    var opt = '.pravo-sms-menu.pravo-sms-menu--new .pravo-sms-opt';
    var chip = 'display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;cursor:pointer;white-space:nowrap;' +
        'background:rgba(12,10,6,.65);color:#eeeee6;border-radius:.4em!important;padding:.15em .55em!important;line-height:1.35!important;' +
        'font-family:"Open Sans",var(--fallback-font),sans-serif;font-weight:700;user-select:none;-webkit-user-select:none;';
    var on = 'background:' + PRAVO_SMS_NEW_COLOR + '!important;color:#fff!important;';
    var s = document.createElement('style');
    s.id = id;
    s.textContent =
        '.chat-message.pravo-sms-msg{flex-wrap:wrap;}' +
        '.chat-message .chat-message__action.pravo-sms-slot{display:none!important;}' +
        btn + '{' + chip + 'flex-direction:row;opacity:1;margin:0 0 0 .4em;font-size:.8em;}' +
        btn + ' .chat-action__icon{width:1.1em!important;height:1.1em!important;margin-right:.35em;color:' + PRAVO_SMS_NEW_COLOR + '!important;}' +
        btn + '::after{content:"' + PRAVO_SMS_LABEL + '";}' +
        btn + '.pravo-sms-btn--open::after{content:"' + PRAVO_SMS_LABEL_CLOSE + '";}' +
        btn + ':hover,' + btn + '.pravo-sms-btn--open{' + on + '}' +
        btn + ':hover .chat-action__icon,' + btn + '.pravo-sms-btn--open .chat-action__icon{color:#fff!important;}' +
        '.pravo-sms-menu.pravo-sms-menu--new{padding:.25em 0 .35em;}' +
        opt + '{' + chip + 'height:auto!important;min-width:0!important;font-size:1em!important;margin:0 .45em 0 0;text-shadow:0 .09vh .19vh #0d0d17;}' +
        opt + ':hover{' + on + '}' +
        '.chat-message.pravo-sms-row--new-active{background:rgba(238,238,230,.1);border-radius:.6vh;}';
    document.head.appendChild(s);
    
})();

// Помечаем кнопки SMS в чате: у них нет иконки (id PRAVO_SMS_ICON не существует) и рядом текст «SMS:»
function _pravoMarkSmsBtns(root) {
    try {
        var scope = (root && root.querySelectorAll) ? root : document;
        _pravoMarkNewSmsBtns(scope);
        var imgs = scope.querySelectorAll('.chat-message-content__action-image');
        var mobile = !!(window.App && window.App.isMobile);
        for (var i = 0; i < imgs.length; i++) {
            var src = imgs[i].getAttribute('src');
            if (src && !/undefined$/.test(src)) continue;         // у обычных кнопок иконка есть
            var btn = imgs[i].parentNode;
            if (!btn || !btn.classList || btn.classList.contains('pravo-sms-btn')) continue;
            var p = btn.parentNode;
            if (!p || String(p.textContent || '').indexOf('SMS:') === -1) continue;
            btn.classList.add('pravo-sms-btn');
            if (mobile) btn.classList.add('pravo-sms-btn--mobile');
        }
    } catch (e) {}
}
(function _pravoSmsBtnObserver() {
    var tries = 0;
    (function start() {
        if (!document.body) { if (++tries < 100) setTimeout(start, 100); return; }
        try {
            new MutationObserver(function (muts) {
                for (var i = 0; i < muts.length; i++) {
                    var added = muts[i].addedNodes;
                    for (var j = 0; j < added.length; j++) {
                        if (added[j].nodeType === 1) _pravoMarkSmsBtns(added[j]);
                    }
                }
            }).observe(document.body, { childList: true, subtree: true });
        } catch (e) {}
        _pravoMarkSmsBtns(document);
    })();
})();

// ── Раскрытие кнопки SMS в выбор «Место / Ценовая политика» ───────────────────
var _pravoSmsLastBtn = null; // кнопка SMS, по которой кликнули (DOM-элемент); значение номера придёт в onChatMessageAction

function _pravoSmsCollapse(menu) {
    try {
        if (!menu) return;
        if (menu._pravoTimer) { clearTimeout(menu._pravoTimer); menu._pravoTimer = 0; }
        var btn = menu._pravoBtn;
        if (btn) { btn._pravoMenu = null; if (btn.classList) btn.classList.remove('pravo-sms-btn--open'); }
        if (menu._pravoRow && menu._pravoRow.classList) {
            var r = menu._pravoRow;
            r.classList.remove('pravo-sms-row--active');
            r.classList.remove('pravo-sms-row--new-active');
            r.classList.remove('pravo-sms-row--nowrap');
            r.style.width = r.style.boxSizing = r.style.paddingLeft = r.style.paddingRight = '';
            r.style.flexGrow = r.style.flexShrink = r.style.alignSelf = '';
        }
        if (menu.parentNode) menu.parentNode.removeChild(menu);
    } catch (e) {}
}
function _pravoSmsCollapseAll() {
    try {
        var menus = document.querySelectorAll('.pravo-sms-menu');
        for (var i = 0; i < menus.length; i++) _pravoSmsCollapse(menus[i]);
    } catch (e) {}
}
// Строка сообщения чата (flex: время + текст), под которой показываем выбор
function _pravoSmsRow(btn) {
    var el = btn;
    for (var i = 0; i < 6 && el && el.parentNode; i++) {
        if (el.classList && el.classList.contains('chat-message')) return el;
        el = el.parentNode;
    }
    return null;
}
// Подгоняем рамку: одна скруглённая рамка по ширине самого длинного из двух - сообщения или строки кнопок (а не на весь чат).
// Размеры берём из getBoundingClientRect (экранные px) и переводим в px вёрстки через эталон: у чата может быть scale/transform.
// getComputedStyle в этом движке может вернуть значение в vh/vw/em (напр. "1.55vh"), а не в px - переводим в px вёрстки сами
function _pravoPx(val, el) {
    try {
        var str = String(val == null ? '' : val).trim();
        var n = parseFloat(str);
        if (!isFinite(n)) return 0;
        if (/vh\s*$/i.test(str)) return n * (window.innerHeight || 1080) / 100;
        if (/vw\s*$/i.test(str)) return n * (window.innerWidth || 1920) / 100;
        if (/em\s*$/i.test(str) && !/rem\s*$/i.test(str)) {
            var fs = el ? _pravoPx(getComputedStyle(el).fontSize, null) : 16;
            return n * (fs || 16);
        }
        return n;
    } catch (e) { return 0; }
}
function _pravoSmsFit(row, menu, btn) {
    try {
        if (!PRAVO_SMS_OUTLINE_COLOR || !row || !menu || !menu.parentNode) return;
        var kids = row.children, lastR = kids && kids.length ? kids[kids.length - 1] : null;
        var lastM = menu.lastElementChild;
        if (!lastR || !lastM) return;
        // 1) масштаб чата (экранные px -> px вёрстки): отношение экранной ширины строки к её offsetWidth; без масштаба = 1
        var scale = 1;
        try {
            var _rw = row.getBoundingClientRect().width, _ow = row.offsetWidth;
            if (_rw > 0 && _ow > 0) scale = _rw / _ow;
            if (!(scale > 0.4 && scale < 2.5) || Math.abs(scale - 1) < 0.03) scale = 1;
        } catch (_) { scale = 1; }
        // 2) естественные ширины (до наших отступов)
        var rr = row.getBoundingClientRect(), mm = menu.getBoundingClientRect();
        var lr = lastR.getBoundingClientRect(), lm = lastM.getBoundingClientRect();
        var padM = _pravoPx(getComputedStyle(menu).paddingLeft, menu);
        var padR = padM;
        var bw = _pravoPx(getComputedStyle(row).borderLeftWidth, row); // толщина границы рамки
        var mR = _pravoPx(getComputedStyle(lastM).marginRight, lastM);
        var w1 = (lr.right - rr.left) / scale + padR * 2 + bw * 2; // сообщение
        var w2 = (lm.right - mm.left) / scale + mR + padM + bw * 2; // кнопки
        // 2b) подпись «Ответ» -> «Закрыть» длиннее на ~2 буквы, а движок пересчитывает её не сразу.
        //     Движок отдаёт размеры прошлого кадра (с подписью «Ответ»), поэтому запас закладываем вручную, иначе «Закрыть» не влезает и переносится вниз.
        var reserve = 0;
        try {
            var bfs = _pravoPx(getComputedStyle(btn).fontSize, btn) || 16;
            if (bfs < 6) bfs = (window.innerHeight || 1080) * 0.0155; // страховка: шрифт кнопки ~1.55vh
            // «Закрыть» шире «Ответ» на ~25px при шрифте ~16.8px (замер по скриншотам: 100px против 75px) = ~0.75 шрифта на лишнюю букву.
            // + запас 0.6 шрифта (~10px), чтобы кнопка гарантированно не переносилась на вторую строку. Свойство min-width на кнопку в чате движок игнорирует
            reserve = Math.max(0, PRAVO_SMS_LABEL_CLOSE.length - PRAVO_SMS_LABEL.length) * bfs * 0.75 + bfs * 0.6;
        } catch (_) {}
        w1 += reserve;
        var full = rr.width / scale;                        // ширина списка сообщений
        var W = Math.ceil(Math.max(w1, w2)) + 4;            // +4px запаса: иначе из-за округления текст/кнопки могут перенестись
        if (full > 0) W = Math.min(W, Math.floor(full));
        try { console.log('[PRAVO][SMS] рамка: scale=' + scale.toFixed(3) + ' сообщение=' + Math.round(w1) + ' (запас ' + Math.round(reserve) + ') кнопки=' + Math.round(w2) + ' список=' + Math.round(full) + ' -> ' + W + 'px'); } catch (_) {}
        if (!(W > 0)) return;
        // 3) обе части одной ширины = одна рамка
        row.style.boxSizing = 'border-box';
        row.style.paddingLeft = padR + 'px';
        row.style.paddingRight = padR + 'px';
        row.style.width = W + 'px';
        row.style.flexGrow = '0'; row.style.flexShrink = '0'; row.style.alignSelf = 'flex-start';
        menu.style.width = W + 'px';
        menu.style.flexWrap = 'nowrap';
        menu.style.flexGrow = '0'; menu.style.flexShrink = '0'; menu.style.alignSelf = 'flex-start';
        // 4) сообщение, которое и так умещалось в одну строку, держим в одну строку; длинные (в несколько строк) переносятся как обычно
        if (full > 0 && w1 + 40 < full) row.classList.add('pravo-sms-row--nowrap');
    } catch (e) { try { console.log('[PRAVO][SMS] ошибка подгонки рамки', e); } catch (_) {} }
}
function _pravoSmsExpand(btn, number) {
    try {
        if (!btn || !btn.parentNode) return false;
        // повторный клик по «Ответ» сворачивает выбор
        if (btn._pravoMenu && btn._pravoMenu.parentNode) { _pravoSmsCollapse(btn._pravoMenu); return true; }
        _pravoSmsCollapseAll(); // одновременно раскрыта только одна кнопка
        var mobile = btn.classList.contains('pravo-sms-btn--mobile');
        var menu = document.createElement('div');
        menu.className = 'pravo-sms-menu';
        menu._pravoBtn = btn;
        var isNew = btn.classList.contains('pravo-sms-new');
        if (isNew) {
            menu.classList.add('pravo-sms-menu--new');
            menu.style.fontSize = (_pravoSmsFontVh(_pravoSmsChat()) * 0.8).toFixed(2) + 'vh';
        }
        var opts = [
            { label: PRAVO_SMS_LABEL_PLACE, text: function () { return PRAVO_SMS_TEXT; } },
            { label: PRAVO_SMS_LABEL_PRICE, text: _pravoSmsPriceText }
        ];
        opts.forEach(function (o) {
            var b = document.createElement('span');
            b.className = 'pravo-sms-opt' + (mobile ? ' pravo-sms-opt--mobile' : '');
            b.textContent = o.label;
            b.addEventListener('click', function (ev) {
                try { ev.stopPropagation(); ev.preventDefault(); } catch (_) {}
                try { _pravoSmsSend(number, o.text()); } catch (e) {
                    try { console.log('[PRAVO] SMS: ошибка отправки', e); } catch (_) {}
                }
                _pravoSmsCollapse(menu); // отправили -> выбор убирается, остаётся одна кнопка «Ответ»
            });
            menu.appendChild(b);
        });
        btn.classList.add('pravo-sms-btn--open'); // «Закрыть» + стрелка вверх (до замеров рамки: подпись меняет ширину)
        var row = _pravoSmsRow(btn);
        if (row && row.parentNode) {
            row.parentNode.insertBefore(menu, row.nextSibling); // отдельной строкой под сообщением
            menu._pravoRow = row;
            if (isNew) {
                row.classList.add('pravo-sms-row--new-active');
                var ch = _pravoSmsChat();   // меню под последним сообщением уходит за край - докручиваем чат
                if (!menu.parentNode.nextElementSibling && ch && ch.$refs && ch.$refs.scrolling) {
                    setTimeout(function () { try { ch.$refs.scrolling.scrollToBottom(); } catch (_) {} }, 50);
                }
            } else {
                row.classList.add('pravo-sms-row--active');        // контур вокруг «своего» сообщения + строки кнопок
                menu.classList.add('pravo-sms-menu--attached');
                _pravoSmsFit(row, menu, btn);
            }
        } else btn.parentNode.appendChild(menu);
        btn._pravoMenu = menu;
        if (PRAVO_SMS_MENU_TIMEOUT > 0) menu._pravoTimer = setTimeout(function () { _pravoSmsCollapse(menu); }, PRAVO_SMS_MENU_TIMEOUT);
        return true;
    } catch (e) { return false; }
}
// Запоминаем, по какой именно кнопке SMS кликнули (capture: срабатывает раньше обработчика Vue)
(function _pravoSmsClickTracker() {
    var tries = 0;
    (function start() {
        if (!document.body) { if (++tries < 100) setTimeout(start, 100); return; }
        document.addEventListener('click', function (e) {
            try {
                var t = e.target;
                _pravoSmsLastBtn = (t && t.closest) ? t.closest('.pravo-sms-btn') : null;
            } catch (_) { _pravoSmsLastBtn = null; }
        }, true);
    })();
})();

function _pravoAddSmsButton(message) {
    try {
        if (!PRAVO_SMS_BTN_ENABLED || typeof message !== 'string') return message;
        if (!_isLicensorRank()) return message;
        if (message.indexOf(':' + PRAVO_SMS_ACTION + ':') !== -1) return message; // наша кнопка уже есть (чужие не мешают)
        var m = message.match(PRAVO_SMS_RE);
        if (!m) return message;
        return message + ' ' + _pravoSmsTags(m[1]);
    } catch (e) { return message; }
}

(function _pravoHookChatAction() {
    var tries = 0;
    (function hook() {
        var orig = window.onChatMessageAction;
        if (typeof orig !== 'function') {
            if (++tries < 100) setTimeout(hook, 100);
            return;
        }
        window.onChatMessageAction = function (button, action, value) {
            if (String(action) === String(PRAVO_SMS_ACTION)) {
                var _b = _pravoSmsLastBtn; _pravoSmsLastBtn = null;
                // Раскрываем выбор «Место / Ценовая политика»; если кнопку в DOM не нашли - шлём «Место» как раньше
                if (!_pravoSmsExpand(_b, value)) _pravoSmsSend(value, PRAVO_SMS_TEXT);
                return;
            }
            return orig.apply(this, arguments);
        };
    })();
})();

let _mainChatHandlerReady = false;


const setupChatHandler = () => {
    if (window.interface && window.interface('Hud')?.$refs?.chat?.add) {
        const originalAddFunction = window.interface('Hud').$refs.chat.add;
 
        window.interface('Hud').$refs.chat.add = function(message, ...args) {
            // ========== ЛОГИРОВАНИЕ ЧАТА (как в Code.js) ==========
            try {
                const _msg    = String(message);
                const _color  = args[0];          // первый arg — цвет (если есть)
                const _now    = new Date();
                const _ts     = `${String(_now.getHours()).padStart(2,'0')}:${String(_now.getMinutes()).padStart(2,'0')}:${String(_now.getSeconds()).padStart(2,'0')}`;
                const _actualColor = normalizeColor(_color).replace('0x', '');
                const _colorTag = `[#${_actualColor}]`;
                console.log(`[${_ts}]${_colorTag} ${_msg}`);
            } catch (_e) { /* тихо игнорируем */ }
            // КОНЕЦ ЛОГИРОВАНИЯ ОТМЕНА ПОДТВЕРЖДЕНИЯ ПРОВЕРКИ ДОКУМЕНТОВ Если игрок явно отказался показать документы ("Vlad_Giovanni отказался от Ваше...
            if (typeof message === 'string') {
                // Сервер сказал «Не флудите» — подтягиваем модель антифлуда к реальному счётчику
                if (message.includes('Пожалуйста, подождите несколько секунд')) _pravoFloodServerSaid(true);
                else if (message.includes('Не флудите')) _pravoFloodServerSaid(false);
                // SMS: «Подождите несколько секунд...» (с большой П, без «Пожалуйста,») = часть не ушла; эхо «SMS: ... | Получатель: ...» = ушла
                if (message.includes('Подождите несколько секунд')) { try { _pravoSmsOnWait(); } catch (_) {} }
                else if (message.indexOf('SMS:') !== -1 && message.indexOf('Получатель:') !== -1) { try { _pravoSmsOnAck(); } catch (_) {} }
                // Ответ сервера на нашу проверку «/id …» (ник ↔ ID) — порт из Code3
                const _idClean = message.replace(/\{[0-9a-fA-F]{6}\}/g, '');
                const _idPending = !!(_pravoIdq && _pravoIdq.sentAt);
                try { _pravoIdCheckOnChat(_idClean); } catch (_ic) { console.warn('[PRAVO][LIC] idCheck:', _ic); }
                // Подсказки по последней выдаче
                if (_lastGiveLicData && _lastGiveLicData.at && Date.now() - _lastGiveLicData.at < 20000 && _isLicensorRank()) {
                    // Меню игрока открывается с 8 м, а /givelic требует не дальше 6 м
                    if (_idClean.indexOf('Игрок находится слишком далеко') !== -1 && !(window._pravoFarHintAt && Date.now() - window._pravoFarHintAt < 3000)) {
                        window._pravoFarHintAt = Date.now();
                        gtAdd('~y~Игрок далеко~n~~w~ID ' + _lastGiveLicData.targetId + (_lastGiveLicData.nick ? ' (' + _lastGiveLicData.nick + ')' : '') + ' · /givelic работает до 6 м, меню открывается с 8 м. Если рядом — проверьте ID', 4500, 3);
                    }
                    // /givelic не принят: у нас ещё висит предыдущее предложение — его надо отозвать (/cancel)
                    if (_idClean.indexOf('чтобы отозвать предыдущее предложение') !== -1 && !(window._pravoBusyHintAt && Date.now() - window._pravoBusyHintAt < 3000)) {
                        window._pravoBusyHintAt = Date.now();
                        gtAdd('~y~Запрос НЕ отправлен~n~~w~Есть активное предложение — отзовите его: /cancel', 5000, 3);
                    }
                }
                if (message.includes('отказался от Вашего предложения') ||
                    message.includes('слишком далеко') ||   // сервер: "Игрок находится слишком далеко"
                    (message.includes('Такого игрока нет') && !_idPending)) {   // ответ на наш /id — не отмена проверки документов

                    if (_docCheckActive) {
                        console.log('[PRAVO] 🚫 Проверка документов отменена (отказ/далеко/нет игрока)');
                        _docCheckCleanup();
                        _docCheckHideNotif();
                    }

                    // Гонка: сервер может ответить "слишком далеко" / "такого игрока нет" РАНЬШЕ, чем showDocCheckPrompt() успеет выставить docCheckActive = tr...
                    _docCheckAbortedTargetId = (_docCheckTargetId !== -1)
                        ? _docCheckTargetId
                        : (giveLicenseTo || -1);
                    _docCheckAbortedAt = Date.now();
                }

                // ── Авто-сообщение о штрафах после /givelic ──────────────────────────
                if (message.includes('У человека есть неоплаченные штрафы') && _lastGiveLicData) {
                    const _fId = _lastGiveLicData.targetId;
                    setTimeout(() => {
                        // Ник цели — из ответа сервера на /id (или из меню игрока), фолбэк — "Жетон ID"
                        const _fNickRaw = _pravoLastRaw(_fId);
                        const _fAddr   = _fNickRaw
                            ? _fNickRaw.split('_').join(' ')   // Ivan_Petrov → Ivan Petrov
                            : `Жетон ${_fId}`;
                        const _fMsg = `${_fAddr}, у вас имеются неоплаченные штрафы. Оплатить их можно в любом банкомате`;
                        if (typeof __mvdPrevSendChatInput === "function") {
                            __mvdPrevSendChatInput(_fMsg);
                        } else {
                            engine.trigger("SendChatInput", _fMsg);
                        }
                        console.log(`[PRAVO] 💬 Отправлено уведомление о штрафах → ${_fAddr} (ID ${_fId})`);
                    }, 300);
                }
                // ── «Просьба о чае»: сервер подтвердил выдачу (покупатель принял оффер) ──
                // Пример: Вы выдали "Лицензия на ношение и хранение оружия" игроку Allishka_Holod за 85.000 руб
                // Формат в исходнике мода (offer.pwn): Вы выдали лицензию `Название` игроку Ник за N руб — тоже ловим
                if (window.PRAVO_TEA_ASK === true && message.includes('Вы выдали')) {
                    try {
                        const _tm = message.replace(/\{[0-9a-fA-F]{6}\}/g, '')
                            .match(/Вы выдали\s+(?:лицензию\s+)?["«“`'][^"»”`']+["»”`']\s+игроку\s+(\S+)\s+за\s+[\d.\s]+\s*руб/i);
                        if (_tm && _isLicensorRank()) {
                            const _tNick = _tm[1];
                            const _tNow = Date.now();
                            // защита от дубля одного и того же сообщения
                            if (!(window._pravoTeaLast && window._pravoTeaLast.nick === _tNick && _tNow - window._pravoTeaLast.t < 5000)) {
                                window._pravoTeaLast = { nick: _tNick, t: _tNow };
                                let _tBody = String(window.PRAVO_TEA_TEXT).split('{nick}').join(_tNick);
                                // женский скин → «благодарна» вместо «благодарен»
                                if (window._isPravoFemaleSkin()) _tBody = _tBody.replace(/благодарен/gi, function(m) { return m[0] === 'Б' ? 'Благодарна' : 'благодарна'; });
                                const _tText = '/n ' + _tBody;
                                const _tSend = () => {
                                    const _w = _pravoFloodWait(1);   // антифлуд: не раздуваем счётчик
                                    if (_w > 0) { setTimeout(_tSend, _w + 5); return; }
                                    _pravoSendCmd(_tText);
                                    console.log('[PRAVO] ☕ Просьба о чае → ' + _tNick);
                                };
                                setTimeout(_tSend, 1500);
                            }
                        }
                    } catch (_te) {}
                }
                // ── Авто-сообщение о запрете на покупку лицензии на оружие ──────────
                // FIX: раньше условие было includes('наложен запрет на покупку лицензии на оружие') —
                // это совпадало и с ЭХОМ нашего же сообщения в чате («на вас наложен запрет...»),
                // отсюда цикл: своё сообщение → эхо → новое сообщение → ... → «Не флудите».
                // Теперь реагируем только на системную строку сервера «У покупателя наложен запрет...»,
                // не на строки чата игроков (они кончаются на «(Ник)[id]»), плюс кулдаун.
                const _bClean = message.replace(/\{[0-9a-fA-F]{6}\}/g, '');
                if (_bClean.includes('У покупателя наложен запрет на покупку лицензии на оружие') &&
                    !/\(\S+\)\[\d+\]\s*$/.test(_bClean) &&
                    _lastGiveLicData &&
                    !(window._pravoBanMsgAt && Date.now() - window._pravoBanMsgAt < 8000)) {
                    window._pravoBanMsgAt = Date.now();
                    const _bId = _lastGiveLicData.targetId;
                    const _bHoursMatch = _bClean.match(/Осталось\s+(\d+)\s+час/i);
                    const _bHours = _bHoursMatch ? _bHoursMatch[1] : null;
                    setTimeout(() => {
                        const _bNickRaw = _pravoLastRaw(_bId);
                        const _bAddr = _bNickRaw
                            ? _bNickRaw.split('_').join(' ')
                            : `Жетон ${_bId}`;
                        const _bMsg = `${_bAddr}, на вас наложен запрет на покупку лицензии на оружие` +
                            (_bHours ? `. Осталось ${_bHours} час(а)` : '');
                        if (typeof __mvdPrevSendChatInput === "function") {
                            __mvdPrevSendChatInput(_bMsg);
                        } else {
                            engine.trigger("SendChatInput", _bMsg);
                        }
                        console.log(`[PRAVO] 💬 Отправлено уведомление о запрете лицензии → ${_bAddr} (ID ${_bId})`);
                    }, 300);
                }
                // ── Авто-ответ: недостаточно денег / лицензия уже есть ──────────────
                if (_lastGiveLicData &&
                    (message.includes('У покупателя недостаточно денег') ||
                     message.includes('У покупателя уже есть этот тип лицензии'))) {
                    const _ld = _lastGiveLicData;
                    const _noMoney = message.includes('У покупателя недостаточно денег');
                    setTimeout(() => {
                        const _nickRaw = _pravoLastRaw(_ld.targetId);
                        const _addr = _nickRaw ? _nickRaw.split('_').join(' ') : `Жетон ${_ld.targetId}`;
                        const _priceStr = Number(_ld.price).toLocaleString('ru-RU').replace(/\s/g, ' ');
                        const _LIC_PHRASE = {
                            1: { nom: 'водительские права',        acc: 'водительские права' },
                            2: { nom: 'профессиональные права',    acc: 'профессиональные права' },
                            3: { nom: 'лицензия на оружие',        acc: 'лицензию на оружие' },
                            4: { nom: 'лицензия на рыбалку',       acc: 'лицензию на рыбалку' },
                            5: { nom: 'лицензия на охоту',         acc: 'лицензию на охоту' }
                        };
                        const _ph = _LIC_PHRASE[_ld.type] || { nom: _ld.name, acc: _ld.name };
                        const _txt = _noMoney
                            ? `${_addr}, у вас недостаточно денег на ${_ph.acc}. Стоимость: ${_priceStr} руб.`
                            : `${_addr}, у вас уже есть ${_ph.nom}`;
                        if (typeof __mvdPrevSendChatInput === "function") {
                            __mvdPrevSendChatInput(_txt);
                        } else {
                            engine.trigger("SendChatInput", _txt);
                        }
                        console.log(`[PRAVO] 💬 Авто-ответ (${_noMoney ? 'нет денег' : 'уже есть'}) → ${_addr} (ID ${_ld.targetId})`);
                    }, 300);
                }
                // ─────────────────────────────────────────────────────────────────────
            }
            // ========== ФИЛЬТРАЦИЯ СООБЩЕНИЙ ==========
            if (shouldBlockMessage(message)) {
                console.log('[FILTER] ✋ Сообщение заблокировано');
                return;
            }
            // ==================== КОНЕЦ ОТСЛЕЖИВАНИЯ ====================



            // ── Закрытие "Точное время" и восстановление Dokladi по скриншоту ──
            // Движок шлёт сообщение {3EB936}Снимок экрана сохранен {FFFFFF}radmir-....jpg
            // именно через chat.add (основной обработчик), а не через onChatMessage.
            try {
                if (_timerDialogOpen && typeof message === 'string' &&
                    (message.includes('Снимок экрана сохранен') ||
                     (message.includes('3EB936') && message.toLowerCase().includes('снимок')))) {
                    _timerDialogOpen = false;
                    if (_timerDialogResetTO) { clearTimeout(_timerDialogResetTO); _timerDialogResetTO = null; }
                    setTimeout(() => {
                        try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                        console.log('[AHK-TIMER] Диалог "Точное время" закрыт — скриншот подтверждён');
                        // Восстанавливаем тост таймера
                        try {
                            window._dokladToastSuppressed = false;
                        } catch(e) {}
                        // Возвращаем Dokladi если он был открыт до доклада
                        if (_timerDokladiWasOpen) {
                            _timerDokladiWasOpen = false;
                            setTimeout(() => {
                                try { window.openInterface('Dokladi'); } catch(e) {}
                                console.log('[AHK-TIMER] Dokladi восстановлен');
                            }, 200);
                        }
                    }, 200);
                }
            } catch (_e) { /* тихо игнорируем */ }

// ==================== ЗАМЕНА СООБЩЕНИЙ В ЧАТЕ ====================
// Вставить ПЕРЕД строкой:
//   return originalAddFunction.apply(this, [message, ...args]);
// внутри setupChatHandler → window.interface('Hud').$refs.chat.add = function(message, ...args)

// ──────────────────────────────────────────────────────────────────
// НАСТРОЙКА: добавляй/убирай правила замены здесь.
//
// Каждое правило — объект с полями:
//   nick    (необязательно) — ник отправителя вида {v:Nick_Name} или Mask_ в сообщении
//   id      (необязательно) — ID отправителя в квадратных скобках [172] в сообщении
//   find    — текст/подстрока которую ищем в сообщении (регистр не важен)
//   replace — на что заменяем
//
// Если указаны и nick и id — оба должны совпасть.
// Если указан только find — работает для ВСЕХ отправителей.
// ──────────────────────────────────────────────────────────────────
const _MSG_REPLACE_RULES = [
    // Пример 2: любой игрок пишет "тест" — показываем "[ТЕСТ]"
    // {
    //     find:    'тест',
    //     replace: '[ТЕСТ]'
    // },

    // Пример 3: только ID 172, текст "ок" → "понял"
    // {
    //     id:      '172',
    //     find:    'ок',
    //     replace: 'понял'
    // },
];

// ── Движок замены — трогать не нужно ────────────────────────────
if (typeof message === 'string' && _MSG_REPLACE_RULES.length) {
    try {
        for (const _rule of _MSG_REPLACE_RULES) {
            // Проверяем совпадение по нику (тег {v:Nick} или просто Nick[ID])
            if (_rule.nick) {
                const _nickRe = new RegExp(
                    `(?:\\{v:${_rule.nick.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\}|\\b${_rule.nick.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b)`,
                    'i'
                );
                if (!_nickRe.test(message)) continue; // ник не совпал — пропускаем правило
            }
            // Проверяем совпадение по ID в [ID]
            if (_rule.id) {
                const _idRe = new RegExp(`\\[${String(_rule.id).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\]`);
                if (!_idRe.test(message)) continue; // ID не совпал — пропускаем правило
            }
            // Подстрока find должна присутствовать в сообщении
            if (_rule.find && message.toLowerCase().includes(_rule.find.toLowerCase())) {
                // Заменяем все вхождения find на replace (регистр оригинала)
                const _findRe = new RegExp(_rule.find.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'gi');
                const _msgBefore = message;
                message = message.replace(_findRe, _rule.replace);
                if (message !== _msgBefore) {
                    console.log(`[MSG-REPLACE] Заменено: "${_rule.find}" → "${_rule.replace}" (ник: ${_rule.nick||'any'}, id: ${_rule.id||'any'})`);
                }
            }
        }
    } catch (_replErr) {
        console.warn('[MSG-REPLACE] Ошибка замены:', _replErr);
    }
}
// ==================== КОНЕЦ ЗАМЕНЫ СООБЩЕНИЙ ====================

// Замена стиля одежды перенесена в fkonst.js
// ────────────────────────────────────────────────────────────────
            message = _pravoAddSmsButton(message);
            // текст из уведомления: проверки пройдены, в чат не пишем
            if (window.__ahkNotice) { window.__ahkNotice.passed = true; return; }
            return originalAddFunction.apply(this, [message, ...args]);
        };
        console.log('[PRAVO] Обработчик чата успешно установлен');
        _mainChatHandlerReady = true;

        // ── Unreal: системные сообщения (погоня и т.п.) приходят уведомлением HUD, а не в чат ──
        // Текст уведомления прогоняем через те же проверки, что и чат; в сам чат он не пишется
        setInterval(() => {
            if (window.App.engine !== 'default') return;
            const hud = window.interface('Hud');
            const inner = hud && (hud.$refs.radmir || hud.$refs.hassle);
            const box = inner && inner.$refs.infoNotifications;
            if (!box || box.push.__ahk) return;
            const realPush = box.push;
            const push = function(data) {
                let item = data;
                try { if (typeof data === 'string') item = JSON.parse(data); } catch (_e) {}
                // только обычные уведомления; карточку таймера адвоката пропускаем
                if (Array.isArray(item) && item[0] === 0 && typeof item[1] === 'string' &&
                    !String(item.id || '').startsWith('adv_timer')) {
                    const notice = window.__ahkNotice = { passed: false };
                    try { window.interface('Hud').$refs.chat.add(item[1], 'FFFFFF'); }
                    catch (e) { console.warn('[NOTICE]', e); notice.passed = true; }
                    finally { window.__ahkNotice = null; }
                    if (!notice.passed) return; // фильтр скрыл сообщение — не показываем и уведомление
                }
                return realPush.apply(this, arguments);
            };
            push.__ahk = true;
            box.push = push;
        }, 1000);
    } else {
        setTimeout(setupChatHandler, 100);
    }
};
setupChatHandler();

// РАННЕЕ ЛОГИРОВАНИЕ ВСЕХ ЧАТ-СООБЩЕНИЙ window.onChatMessage вызывается движком для КАЖДОГО сообщения с сервера, доступен с самого старта (...
(() => {
    const originalOnChatMessage = window.onChatMessage;
    if (typeof originalOnChatMessage !== 'function') {
        console.log('[PRAVO-CHAT] window.onChatMessage не найден — раннее логирование не установлено');
        return;
    }
    window.onChatMessage = function(message, args) {
        if (!_mainChatHandlerReady) {
            try {
                const _msg    = String(message);
                // args приходит как массив, args[2] (после .slice(2) внутри оригинала) — цвет
                const _color  = Array.isArray(args) ? args[2] : undefined;
                const _now    = new Date();
                const _ts     = `${String(_now.getHours()).padStart(2,'0')}:${String(_now.getMinutes()).padStart(2,'0')}:${String(_now.getSeconds()).padStart(2,'0')}`;
                const _actualColor = normalizeColor(_color).replace('0x', '');
                const _colorTag = `[#${_actualColor}]`;
                console.log(`[${_ts}]${_colorTag} ${_msg}`);
            } catch (_e) { /* тихо игнорируем */ }
        }
        return originalOnChatMessage.apply(this, arguments);
    };
    console.log('[PRAVO-CHAT] Раннее логирование чата установлено (onChatMessage)');
})();
// ==================== КОНЕЦ РАННЕГО ЛОГИРОВАНИЯ ====================

// ФУНКЦИИ SCREENNOTIFICATION ВАЖНО: используем ТОЛЬКО изолированный window.AhkNotify (см.
const getZkmSN = () => window.AhkNotify || null;

const snAdd = (payload) => {
    try {
        const sn = getZkmSN();
        if (sn && typeof sn.hideAll === 'function') sn.hideAll();
        setTimeout(() => {
            try { getZkmSN()?.add(payload); } catch(e) {}
        }, 100);
    } catch(e) {}
};
// GameText-уведомление (замена ZKM для авто-перевыдачи и др.)
// gtAdd(text, duration, type)
//   text     — строка с ~n~ (перенос) и ~r~/~g~/~y~/~w~/~b~/~o~/~d~ (цвет)
//   duration — мс (по умолчанию 3000)
//   type     — 0=center, 1=top, 2=right, 3=bottom (по умолчанию 3)
const gtAdd = (text, duration, type) => {
    try {
        const gt = window.interface && window.interface('GameText');
        if (gt && typeof gt.add === 'function') {
            const t    = (type     !== undefined) ? type     : 3;
            const dur  = (duration !== undefined) ? duration : 3000;
            gt.add(JSON.stringify([t, text, dur, 0, 0, true, false, 2.0]));
        }
    } catch(e) {}
};
const toggleAutoGrab = () => {
    autoGrabEnabled = !autoGrabEnabled;
    autoGrabName = `Авто-снаряжение | ${autoGrabEnabled ? "{00FF00}Вкл" : "{FF0000}Выкл"}`;
    try {
        if (autoGrabEnabled) {
            const skipList = (typeof AUTO_GRAB_SKIP !== 'undefined' && AUTO_GRAB_SKIP.length)
                ? AUTO_GRAB_SKIP
                : ((typeof window._pravoGrabSkip !== 'undefined') ? window._pravoGrabSkip : []);
            const skip = (key) => skipList.includes(key);
            const allItems = [
                { key: 'medkit',     label: 'Аптечка' },
                { key: 'painkiller', label: 'Обезболивающее' },
                { key: 'baton',      label: 'Дубинка' },
                { key: 'shield',     label: 'Щит' },
                { key: 'vest',       label: 'Бронежилет' },
                { key: 'deagle',     label: 'Desert Eagle' },
                { key: 'magnum',     label: 'Патроны .44' },
                { key: 'akm',        label: 'АКМ' },
                { key: 'ammo762',    label: 'Патроны 7.62' },
                { key: 'aks74u',     label: 'АКС-74У' },
                { key: 'ammo545',    label: 'Патроны 5.45' },
            ];
            const takenItems = allItems.filter(i => !skip(i.key)).map(i => i.label);
            gtAdd(`~g~Авто-снаряжение~n~~w~Берётся: ${takenItems.join(', ')}`, 5000, 3);
        } else {
            gtAdd('~r~Авто-снаряжение~n~~w~Выключено', 3000, 3);
        }
    } catch(e) {
        console.warn('[PRAVO-GRAB] toggleAutoGrab notify error:', e);
    }
};
// ── «Круговое меню»: при открытии PlayerInteraction игрока сразу открывается выдача лицензии ──
// Изначально ВЫКЛ. Включается пунктом «Круговое меню» в диалоге «ПРАВИТЕЛЬСТВО».
// Само поведение — в блоке _pravoCircleLicenseAuto (перед логгером цели PlayerInteraction).
if (typeof window.PRAVO_CIRCLE_LIC !== 'boolean') window.PRAVO_CIRCLE_LIC = false;
// Доступность режима: ПК — Лицензёр в правительственном скине (как раньше у E+ПКМ);
// мобилка — дополнительно нужен помощник лицензёра (как у кнопки в круге).
// «Быстрая выдача лицензии» включена в установщике: задан хоткей GIVELIC_KEY или включён флаг помощника.
window._pravoQuickGiveOn = function () {
    return !!(GIVELIC_KEY || LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED);
};
window._pravoCircleAllowed = function () {
    try { if (!pravoSkins.includes(skinId)) return false; } catch (e) { return false; }
    if (typeof _isLicensorRank !== 'function' || !_isLicensorRank()) return false;
    if (window.App && window.App.isMobile) return !!(GIVELIC_KEY || LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED);
    return true;
};
// ── «Просьба о чае»: после успешной выдачи лицензии (игрок купил) пишем в /n просьбу о чае ──
// Изначально ВЫКЛ. Триггер — сообщение сервера лицензёру после покупки:
//   Вы выдали "Лицензия на ..." игроку Ник_Фамилия за 85.000 руб
// Текст меняется через window.PRAVO_TEA_TEXT ({nick} подставится ником игрока).
if (typeof window.PRAVO_TEA_ASK !== 'boolean') window.PRAVO_TEA_ASK = false;
if (typeof window.PRAVO_TEA_TEXT !== 'string') window.PRAVO_TEA_TEXT = '{nick}, на чай не найдётся? А то 10 процентов с лицензии, буду благодарен';
const teaAskName = () => `Просьба о чае | ${window.PRAVO_TEA_ASK ? "{00FF00}Вкл" : "{FF0000}Выкл"}`;
const toggleTeaAsk = () => {
    window.PRAVO_TEA_ASK = !window.PRAVO_TEA_ASK;
    if (window.PRAVO_TEA_ASK) {
        gtAdd('~g~Просьба о чае~n~~w~Вкл: после выдачи лицензии напишу игроку в /n', 4000, 3);
    } else {
        gtAdd('~r~Просьба о чае~n~~w~Выкл', 3000, 3);
    }
};
const circleLicName = () => `Круговое меню | ${window.PRAVO_CIRCLE_LIC ? "{00FF00}Вкл" : "{FF0000}Выкл"}`;
const toggleCircleLic = () => {
    window.PRAVO_CIRCLE_LIC = !window.PRAVO_CIRCLE_LIC;
    if (window.PRAVO_CIRCLE_LIC) {
        gtAdd('~g~Круговое меню~n~~w~Вкл: при открытии меню игрока сразу откроется выдача лицензии', 4000, 3);
    } else {
        gtAdd('~r~Круговое меню~n~~w~Выкл: меню игрока открывается как обычно', 3000, 3);
    }
};
const SendGiveLicenseCommand = (to, index) => {
    if (index < 0 || index >= shownLicenseTypes.length)
        return;
    const selected = shownLicenseTypes[index];
    switch (selected.id) {
        case "mvd_main": // МВД
            lastMenuType = "mvd_sub";
            setTimeout(() => {
                showMvdSubMenu(giveLicenseTo);
            }, 100);
            break;
    }
};
const HandlePovsednevCommand = (optionIndex) => {
    const _visible = povsednevOptions.filter(o => !MENU_HIDDEN_ITEMS.includes(o.action));
    const adjustedIndex = optionIndex; // все пункты на одной странице, смещение не нужно
    if (adjustedIndex >= 0 && adjustedIndex < _visible.length) {
        const option = _visible[adjustedIndex];
        currentAction = option.action;
  
        // Динамическая проверка needsId: для "greeting" не запрашивать ID, если скин ОМОН (15340)
        const isOmonSkin = false /* ПРАВО: нет ОМОН */;
        const needsIdForThis = option.needsId && !(option.action === "greeting" && isOmonSkin);
  
        if (needsIdForThis) {
            setTimeout(() => {
                showIdInputDialog(giveLicenseTo);
            }, 50);
        } else {
            executePovsednevAction(option.action, giveLicenseTo);
        }
    }
};
const HandleMvdSubCommand = (index) => {
    if (index < 0 || index >= shownMvdSubTypes.length)
        return;
    const selected = shownMvdSubTypes[index];
    switch (selected.id) {
        case "povsednev":
            lastMenuType = "povsednev";
            currentPage = 0;
            setTimeout(() => {
                showPovsednevMenuPage(giveLicenseTo);
            }, 50);
            break;
        case "givelic":
            setTimeout(() => window.showGiveLicIdInputDialog(), 50);
            break;
        case "tea_ask":
            toggleTeaAsk();
            setTimeout(() => {
                showMvdSubMenu(giveLicenseTo);
            }, 50);
            break;
        case "circle_lic":
            toggleCircleLic();
            setTimeout(() => {
                showMvdSubMenu(giveLicenseTo);
            }, 50);
            break;
        case "autograb":
            toggleAutoGrab();
            setTimeout(() => {
                showMvdSubMenu(giveLicenseTo);
            }, 50);
            break;
        case "auto_reissue_lic":
            // ── Авто-перевыдача: /cancel → повтор последней команды /givelic ──────
            if (_lastGiveLicData) {
                _pravoReissueLic({}); // мгновенно, либо в первый допустимый момент (антифлуд)
                // Закрываем меню сразу, не ждём
                setTimeout(() => showMvdSubMenu(giveLicenseTo), 150);
            } else {
                gtAdd('~r~Авто-перевыдача~n~~w~Нет данных — сначала выдайте лицензию через меню', 3500, 3);
                setTimeout(() => showMvdSubMenu(giveLicenseTo), 100);
            }
            break;
    }
};
// ПОДТВЕРЖДЕНИЕ ПРОВЕРКИ ДОКУМЕНТОВ (Alt x1 / Alt x2) После "Приветствия" снизу экрана показывается фирменное ZKM-уведомление с двумя карто...
const DOC_CHECK_PROMPT_SEC = 10;  // длительность таймера уведомления, сек
const DOC_CHECK_DBLTAP_MS  = 400; // макс. интервал между двумя Alt для "Да"

let _docCheckActive       = false;
let _docCheckAltPressedAt = 0;
let _docCheckSingleTimer  = null;
let _docCheckExpireTimer  = null; // fallback-таймер, см. ниже
let _docCheckTargetId     = -1;
let _docCheckSnId         = null; // id уведомления addOfferChoice() в ZKM (offerQueue)
let _docCheckAbortedTargetId = null; // цель, по которой недавно пришла отмена
let _docCheckAbortedAt       = 0;    // Date.now() момента отмены
const DOC_CHECK_ABORT_WINDOW_MS = 3000; // окно, в течение которого отмена ещё "свежая"

function _docCheckCleanup() {
    _docCheckActive = false;
    if (_docCheckSingleTimer) { clearTimeout(_docCheckSingleTimer); _docCheckSingleTimer = null; }
    if (_docCheckExpireTimer) { clearTimeout(_docCheckExpireTimer); _docCheckExpireTimer = null; }
    _docCheckAltPressedAt = 0;
}

// Убирает ZKM-уведомление вручную (решение принято раньше, чем истёк таймер)
function _docCheckHideNotif() {
    if (_docCheckSnId !== null) {
        try { getZkmSN()?.hideOfferChoice(_docCheckSnId); } catch (err) {}
        _docCheckSnId = null;
    }
}

function showDocCheckPrompt(targetId) {
    _docCheckCleanup();
    _docCheckHideNotif();

    const _resolvedTarget = (targetId != null && targetId !== -1) ? targetId : (giveLicenseTo || -1);

    // Если по этой же цели только что (в пределах окна) уже пришло "слишком
    // далеко" / "такого игрока нет" / отказ — это гонка: ответ сервера обогнал
    // открытие уведомления. Не показываем уведомление вовсе.
    if (_docCheckAbortedTargetId !== null &&
        String(_docCheckAbortedTargetId) === String(_resolvedTarget) &&
        (Date.now() - _docCheckAbortedAt) < DOC_CHECK_ABORT_WINDOW_MS) {
        console.log('[PRAVO] 🚫 Проверка документов пропущена (недавняя отмена по этой цели)');
        _docCheckAbortedTargetId = null;
        return;
    }

    _docCheckActive   = true;
    _docCheckTargetId = _resolvedTarget;

    const sn = getZkmSN();
    if (sn && typeof sn.addOfferChoice === 'function') {
        // Дизайн уведомления теперь один-в-один с Offer.js/Offer.css
        // (круглые кнопки N/Y, slide-энтер снизу экрана) — см.
        // addOfferChoice() в ZkmScreenNotification.js. Клик по кнопке
        // работает как обычно, а Alt ×1/×2 (слушатель ниже) просто
        // резолвит то же уведомление программно через resolveOfferChoice().
        _docCheckSnId = sn.addOfferChoice(
            JSON.stringify(['Проверка документов', 'Alt ×1 — отмена, Alt ×2 — подтвердить', DOC_CHECK_PROMPT_SEC]),
            function (id, result) {
                // Сюда попадаем при любом закрытии: клик по кнопке,
                // resolveOfferChoice() из Alt-слушателя или истечение таймера
                _docCheckSnId = null;
                if (result === 'yes') {
                    const tId = _docCheckTargetId;
                    _docCheckCleanup();
                    executePovsednevAction('checkDocuments', tId);
                } else {
                    // 'no' (клик по N) или 'expire' (никто не ответил) — отмена
                    _docCheckCleanup();
                }
            }
        );
    } else {
        // Fallback на случай, если ZKM ещё не подгружен или это старая версия без addOfferChoice
        console.warn('[PRAVO] AhkNotify.addOfferChoice недоступен — fallback на обычное уведомление');
        gtAdd(`~y~Проверка документов~n~~w~Alt (1 раз) — Нет | Alt (2 раза) — Да`, DOC_CHECK_PROMPT_SEC * 1000, 3);
        _docCheckExpireTimer = setTimeout(_docCheckCleanup, DOC_CHECK_PROMPT_SEC * 1000);
    }
}

// Отдельный слушатель Alt — реагирует ТОЛЬКО пока активно окно решения
// (_docCheckActive), поэтому не пересекается с существующей логикой
// курсора в консоли (см. KEY_CODE_ALT выше) и с MENU_BINDS.
window.addEventListener('keydown', function (e) {
    if (!_docCheckActive) return;
    if (e.keyCode !== window.KEY_CODE_ALT) return;

    const sn  = getZkmSN();
    const now = Date.now();

    if (_docCheckAltPressedAt && (now - _docCheckAltPressedAt) <= DOC_CHECK_DBLTAP_MS) {
        // Двойное нажатие Alt — "Да": подсвечиваем кнопку Y и резолвим
        // уведомление так же, как клик по ней (см. addOfferChoice)
        if (_docCheckSingleTimer) { clearTimeout(_docCheckSingleTimer); _docCheckSingleTimer = null; }
        if (sn && _docCheckSnId !== null) sn.highlightOfferChoice(_docCheckSnId, 'yes', true);
        setTimeout(function () {
            if (sn && _docCheckSnId !== null) sn.resolveOfferChoice(_docCheckSnId, 'yes');
        }, 90); // короткая пауза, чтобы подсветка кнопки успела мигнуть перед закрытием
        return;
    }

    _docCheckAltPressedAt = now;
    if (sn && _docCheckSnId !== null) sn.highlightOfferChoice(_docCheckSnId, 'no', true);
    if (_docCheckSingleTimer) clearTimeout(_docCheckSingleTimer);
    _docCheckSingleTimer = setTimeout(function () {
        // Второй Alt не пришёл вовремя — одиночное нажатие = "Нет"
        if (sn && _docCheckSnId !== null) {
            sn.highlightOfferChoice(_docCheckSnId, 'no', false);
            sn.resolveOfferChoice(_docCheckSnId, 'no');
        }
    }, DOC_CHECK_DBLTAP_MS);
});
// ==================== КОНЕЦ ПОДТВЕРЖДЕНИЯ ПРОВЕРКИ ДОКУМЕНТОВ ====================



const executePovsednevAction = (action, targetId) => {
    if (!targetId) targetId = giveLicenseTo;
    const isOmonSkin = false /* ПРАВО: нет ОМОН */;
    switch (action) {
	case "greeting":
		const _rank = window._pravoRank || '';
		const _firstName = window._pravoFirstName || '';
		const _lastName = window._pravoLastName || '';
		const _callsign = CALLSIGN || window._pravoCallsign || '';

		if (isOmonSkin) {
			sendMessagesWithDelay([
				`Работает сотрудник ПРАВО | Мой позывной ${_callsign}`,
				"Предъявите, пожалуйста, Ваши документы, удостоверяющие Вашу личность.",
				"Если Вы в течение 30 секунд не предъявите мне документы я сочту это за 5.2 УК.",
				"Если Вы убежите или попробуете это сделать я сочту это за 5.2.1 УК."
			], [0, 500, 500, 500]);
			setTimeout(() => showDocCheckPrompt(targetId), 1800);
			setTimeout(() => runPostActionTimer('greeting'), 1800);
		} else {
			sendMessagesWithDelay([
				`Здравия желаю, Вас беспокоит ${_rank} - ${_firstName} ${_lastName}.`,
				`/doc ${targetId}` 
			], [0, 1000]);
			setTimeout(() => showDocCheckPrompt(targetId), 1300);
			setTimeout(() => runPostActionTimer('greeting'), 1300);
		}
		break;
      
     case "checkDocuments":
         if (isOmonSkin) {
             sendMessagesWithDelay([
                 "/s Работает ПРАВО, руки за голову!",
                 "/s Если Вы убежите или попробуете это сделать я сочту это за 5.2.1 УК",
                 "/s Готовим свои документы!"
             ], [750, 1000, 1000]);
         } else {
             // ── Определяем скины ГУВД ──
             const guvdSkins = []; // ПРАВО: нет ГУВД-подразделений
             const isGuvdSkin = guvdSkins.includes(skinId);
             
             // ── Получаем свой ID (список игроков, с фолбэком на HUD) ──
             let myId = getMyId();
             
             if (isGuvdSkin) {
                 // ── ГУВД: только паспорт, без прав и ремня ──
                 sendMessagesWithDelay([
                     "Будьте добры предъявить Ваши документы, а именно:",
                     "Паспорт.",
                     `/n /pass ${myId}`
                 ], [0, 1000, 1000]);
             } else {
                 // ── Остальные скины: полный комплект (паспорт + права + документы на т/с + ремень) ──
                 sendMessagesWithDelay([
                     "Будьте добры предъявить Ваши документы, а именно:",
                     "Паспорт, вод.права и документы на т/с.",
                     `/n /pass ${myId}, /carpass ${myId}`,
                     "А также, отстегните пожалуйста ремень безопасности.",
                     "/n /rem"
                 ], [0, 1000, 1000, 1000, 1000]);
             }
         }
         break;
      
    }
};
window.showGiveLicenseDialog = (e) => {
    giveLicenseTo = e;
    currentMenu = null;
    let availableTypes = [];
    if (pravoSkins.includes(skinId)) {
        availableTypes.push({ name: "ПРАВИТЕЛЬСТВО", id: "mvd_main" });
    }
    shownLicenseTypes = availableTypes;
    let licenseList = '';
    availableTypes.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[666,2,"АХК tg:ZaharKonst | СБ: ${giveLicenseTo}","","Выбрать","Отмена",0,0]`, licenseList, 0);
};
// ── Внутренний построитель диалога 667 (Повседневная) ───────────────────────
// Используется как window.showPovsednevMenuPage (начальный вызов, сбрасывает страницу),
// так и из A/D-обработчика напрямую (страница уже обновлена до вызова).
function _buildPovsednevDialog() {
    const _visible = povsednevOptions.filter(function(o) {
        return !MENU_HIDDEN_ITEMS.includes(o.action);
    });
    // Стиль 4 = list_title: первая строка — серый нон-кликабельный заголовок,
    // остальные кликабельны. Индексы ответа считаются БЕЗ заголовка (0 = первый пункт).
    let _content = 'AHK by konstt<n>';
    _visible.forEach(function(opt) { _content += opt.name + '<n>'; });
    window.addDialogInQueue(
        '[667,4,"ПРАВИТЕЛЬСТВО | Повседневная","","Выбрать","Назад",0,0]',
        _content, 0
    );
}

window.showPovsednevMenuPage = (e) => {
    giveLicenseTo = e;
    currentMenu = "povsednev";
    currentPage = 0;   // сброс пагинации при каждом свежем открытии
    _buildPovsednevDialog();
};

// Открыть главное меню МВД — для хоткея MENU_KEY: открываем серверный диалог 677
window.showMvdMainMenuPage = (e) => {
    giveLicenseTo = e;
    currentMenu = "main";
    currentPage = 0;
    showMvdSubMenu(e);
};

// Публичный API — выполнить действие Повседневной напрямую (хоткеи, внешний вызов)
window._mvdExecuteAction = function(action, id) {
    giveLicenseTo = (id !== undefined && id !== null && id !== -1) ? id : giveLicenseTo;
    currentAction = action;
    currentMenu = "povsednev";
    // FIX: если профиль ещё не загружен (бинд нажат раньше открытия меню) —
    // сначала загружаем rank/firstName/lastName, потом выполняем действие.
    var doExecute = function() { executePovsednevAction(action, giveLicenseTo); };
    if (!window._pravoFirstName || !window._pravoLastName || !window._pravoRank) {
        if (typeof window._pravoLoadPlayerProfile === 'function') {
            window._pravoLoadPlayerProfile(doExecute);
        } else {
            doExecute();
        }
    } else {
        doExecute();
    }
};
// Публичный API для Dokladi — отправить доклад по посту/патрулю (стадия: start/middle/end)
// reportType: "post" | "patrol", stage: "start" | "middle" | "end"
window._mvdExecuteDoklad = function(reportType, reportName, stage) {
    var doSend = function() {
        const _rank = window._pravoRank || '';
        const _lastName = window._pravoLastName || '';
        const name = reportName || '';
        let text = '';
        if (reportType === 'post') {
            if (stage === 'start')       text = `/r Докладывает: ${_rank} ${_lastName}. Занял пост ${name}. Сост.: Стабильное.`;
            else if (stage === 'middle') text = `/r Докладывает: ${_rank} ${_lastName}. Продолжаю стоять на посту ${name}. Сост.: Стабильное.`;
            else if (stage === 'end')    text = `/r Докладывает: ${_rank} ${_lastName}. Закончил стоять на посту ${name}. Сост.: Стабильное.`;
        } else if (reportType === 'patrol') {
            if (stage === 'start')       text = `/r Докладывает: ${_rank} ${_lastName}. Выехал в патруль ${name}. Сост.: Стабильное.`;
            else if (stage === 'middle') text = `/r Докладывает: ${_rank} ${_lastName}. Продолжаю патрулировать ${name}. Сост.: Стабильное.`;
            else if (stage === 'end')    text = `/r Докладывает: ${_rank} ${_lastName}. Завершаю патрулировать ${name}. Сост.: Стабильное.`;
        }
        if (text) {
            sendChatInput(text);
            // Отдельной командой (не частью текста доклада) — переключение на канал
            // 60. Важно: слитно "/c", без пробела между слэшем и "c".
            sendChatInput('/c 60');
            // Взводим флаг ожидания диалога "Точное время" — без него onShowDialog
            // не выставит _timerDialogOpen, и chat.add не закроет диалог после скрина.
            _awaitingTimerDialog = true;
            if (_timerDialogResetTO) clearTimeout(_timerDialogResetTO);
            _timerDialogResetTO = setTimeout(() => { _awaitingTimerDialog = false; }, 8000);
            // Если Dokladi открыт — скрываем его до получения скриншота,
            // откроем заново после того как диалог "Точное время" закроется.
            _timerDokladiWasOpen = !!window._dokladMenuMounted;
            if (_timerDokladiWasOpen) {
                try { window.closeInterface('Dokladi'); } catch(e) {}
                console.log('[AHK-TIMER] Dokladi скрыт — жду скриншот');
            }
            // Скрываем плавающий тост с таймером, чтоб он не попал на скрин
            try {
                window._dokladToastSuppressed = true;
                const _toast = document.getElementById('dokladi-toast');
                if (_toast) _toast.remove();
            } catch(e) {}
        }
    };
    // Как и в _mvdExecuteAction: если профиль (звание/фамилия) ещё не загружен —
    // сначала подгружаем его, потом отправляем доклад.
    if (!window._pravoLastName || !window._pravoRank) {
        if (typeof window._pravoLoadPlayerProfile === 'function') {
            window._pravoLoadPlayerProfile(doSend);
        } else {
            doSend();
        }
    } else {
        doSend();
    }
};
window.showMvdSubMenu = (e) => {
    giveLicenseTo = e;
    currentMenu = "mvd_sub";
    let availableSub = [
        { name: "Повседневная", id: "povsednev" }
    ];
    // Выдача лицензии: только для Лицензёра И если фича включена в установщике.
    // ПК: проверяем GIVELIC_KEY (хоткей «Быстрой выдачи»).
    // Hassle: проверяем LICENSOR_HELPER_ENABLED (галочка «Быстрая выдача» в установщике).
    if (_isLicensorRank() && (GIVELIC_KEY || LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED)) {
        availableSub.push({ name: "Выдача лицензии", id: "givelic" });
    }
    // «Круговое меню» открывает диалог выдачи лицензии — значит нужна включённая в установщике «Быстрая выдача»
    if (window._pravoCircleAllowed() && window._pravoQuickGiveOn()) {
        availableSub.push({ name: circleLicName(), id: "circle_lic" });
    }
    // «Просьба о чае» — после «Круговое меню» (те же условия: Лицензёр; на мобилке + помощник)
    if (window._pravoCircleAllowed()) {
        availableSub.push({ name: teaAskName(), id: "tea_ask" });
    }
    // Авто-перевыдача: только для Лицензёра, если включена в установщике и есть сохранённая команда
    if ((AUTO_REISSUE_LIC || window.AUTO_REISSUE_LIC === true) && _isLicensorRank() && _lastGiveLicData) {
        const _rl = _lastGiveLicData;
        availableSub.push({
            name: `Авто-перевыдача | {00FF00}${_rl.name} [ID: ${_rl.targetId}]`,
            id: "auto_reissue_lic"
        });
    }
    // Авто-снаряжение: только для Охранник[2] и Нач. Охраны[3]
    if (window.AUTO_GRAB === true && _isGrabAllowedRank()) {
        availableSub.push({ name: autoGrabName, id: "autograb" });
    }
    shownMvdSubTypes = availableSub;
    let licenseList = 'AHK by konstt<n>';
    availableSub.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[677,4,"ПРАВИТЕЛЬСТВО","","Выбрать","Отмена",0,0]`, licenseList, 0);
    // ── Hassle: показываем Interaction поверх диалога (только если диалог открыт НЕ из кнопки Interactions) ──
    // Если диалог открыт кнопкой 9900 (АНК Меню) — Interactions уже были закрыты и не должны появляться
    // поверх диалога. Флаг _pravoSkipIntReopen выставляется обработчиком 9900 и сбрасывается здесь.
    if (!_pravoSkipIntReopen) {
        (function(_glt) {
            setTimeout(function() { _pravoUpdateHassleInteraction(_glt); }, 120);
        })(giveLicenseTo);
    }
    _pravoSkipIntReopen = false; // сбрасываем флаг в любом случае
};
// ==================== KEYBOARD PATCH: 123-РАСКЛАДКА + НИКИ ДЛЯ НАШИХ ДИАЛОГОВ ====================
// При открытии ввода ID (диалоги 668 и 678) клавиатура на Hassle автоматически:
//   1) Открывается на числовой раскладке "123" (toggleNumbers)
//   2) Показывает ники над головами (setDrawLabelStatus остаётся true)
// Для всех обычных диалогов и обычной клавиатуры поведение НЕ меняется.
;(function _pravoKeyboardPatch() {
    window._pravoIsOurKeyboard = false;

    // ── Есть ли открытый интерфейс, который штатно должен скрывать ники (hideHud/hideLabels) ──
    window._pravoShouldHideLabels = function() {
        try {
            if (window._pravoIsOurKeyboard) return false; // наш диалог ввода ID — ники нужны
            var comps = window.App && window.App.components;
            if (!comps) return false;
            for (var name in comps) {
                var c = comps[name];
                if (c && c.open && c.open.status && c.options && !c.options.hud &&
                    (c.options.hideHud || c.options.hideLabels)) return true;
            }
        } catch (e) {}
        return false;
    };

    // ── Блокируем скрытие ников ТОЛЬКО пока наша клавиатура реально открыта ──────────
    function _patchSdls() {
        var _orig = window.setDrawLabelStatus;
        if (typeof _orig !== 'function') return false;
        // Сохраняем оригинал для прямого вызова внутри патча
        window._pravoSdlsOrig = _orig;
        window.setDrawLabelStatus = function(value) {
            // Обычная клавиатура (наш флаг не выставлен) — пропускаем всё как есть
            if (!window._pravoIsOurKeyboard) return _orig.apply(this, arguments);
            // Наш диалог: блокируем только вызовы false (скрытие ников)
            if (!value) {
                var _pauseOpen = false;
                try {
                    _pauseOpen = !!(window.getInterfaceStatus &&
                        (window.getInterfaceStatus('PauseMenu') || window.getInterfaceStatus('MainMenu')));
                } catch (e) {}
                var _kbVisible = !!document.querySelector('.keyboard-container');
                if (_kbVisible && !_pauseOpen) {
                    console.log('[PRAVO-KB] setDrawLabelStatus(false) заблокирован — ники остаются видны');
                    return;
                }
                // Клавиатуры уже нет или открыта пауза/меню — флаг залип, сбрасываем и пропускаем вызов
                window._pravoIsOurKeyboard = false;
            }
            return _orig.apply(this, arguments);
        };
        return true;
    }
    if (!_patchSdls()) {
        // setDrawLabelStatus ещё не появилась (маловероятно) — ждём
        var _sdlsTimer = setInterval(function() {
            if (_patchSdls()) clearInterval(_sdlsTimer);
        }, 200);
    }

    // ── Страховка: ESC тоже сбрасывает флаг ──────────────────────────────────
    window.addEventListener('keyup', function(e) {
        if (e.keyCode === 27) window._pravoIsOurKeyboard = false;
    });

    // ── Сбрасываем флаг при закрытии клавиатуры ──────────────────────────────
    function _patchHideKb() {
        var _origHK = window.hideKeyboard;
        if (typeof _origHK !== 'function') return false;
        window.hideKeyboard = function() {
            window._pravoIsOurKeyboard = false;
            return _origHK.apply(this, arguments);
        };
        return true;
    }
    if (!_patchHideKb()) {
        var _hkTimer = setInterval(function() {
            if (_patchHideKb()) clearInterval(_hkTimer);
        }, 200);
    }

    // ── Переключение на 123 + восстановление ников после mount клавиатуры ────
    // Три уровня: interface() → Vue internal → DOM-клик по кнопке "123"
    // Клавиатура у чата и у диалога ОДНА. Раньше _pravoKbDialogId залипал, если диалог ID закрыли (Отмена/ESC/игра закрыла) —
    // и следующая отправка чата/команды уходила как «ответ диалога 678»: открывалась выдача лицензии с этим текстом.
    // Теперь ввод считается ответом диалога, только если наш диалог ID РЕАЛЬНО открыт (.input-window, поле ввода внутри него).
    window._pravoDlgInputVisible = function() {
        try {
            var ci = window.currentKeyboardInput;
            if (ci && typeof ci.closest === 'function') return !!ci.closest('.input-window');
            return !!document.querySelector('.input-window');
        } catch (e) { return false; }
    };
    window._pravoKbDialogLive = function() { return !!window._pravoKbDialogId && window._pravoDlgInputVisible(); };
    window._pravoKbDialogDrop = function(why) {
        if (window._pravoKbDialogId) console.log('[PRAVO-KB] сброс диалога ID: ' + why);
        window._pravoKbDialogId = null;
    };
    setInterval(function() {   // диалог ID не появился за 3 с или уже закрыт (ESC/игра) — сбросить, чтобы не перехватить чат
        if (window._pravoKbDialogId && Date.now() - (window._pravoKbDialogAt || 0) > 3000 && !window._pravoDlgInputVisible()) {
            window._pravoKbDialogDrop('диалога ID нет на экране');
        }
    }, 500);
    window._pravoScheduleKeyboardNumeric = function() {
        window._pravoIsOurKeyboard = true;
        var _a = 0;
        var _t = setInterval(function() {
            _a++;
            try {
                // .keyboard-container рендерится только при state=1 (клавиатура видна)
                var _kbContainer = document.querySelector('.keyboard-container');
                if (!_kbContainer) return; // ещё не показалась — ждём

                var _switched = false;

                // А: window.interface('Keyboard')
                try {
                    var kb = window.interface && window.interface('Keyboard');
                    if (kb && typeof kb.toggleNumbers === 'function') {
                        if (!kb.isNumbers) kb.toggleNumbers();
                        _switched = true;
                        console.log('[PRAVO-KB] A: toggleNumbers() via interface');
                    }
                } catch(_e) {}

                // Б: Vue internal (__vueParentComponent)
                if (!_switched) {
                    try {
                        var _kbEl = document.querySelector('.keyboard');
                        var _vc = _kbEl && (_kbEl.__vueParentComponent || _kbEl._vueParentComponent || _kbEl.__vue__);
                        var _proxy = _vc && (_vc.proxy || _vc);
                        if (_proxy && typeof _proxy.toggleNumbers === 'function') {
                            if (!_proxy.isNumbers) _proxy.toggleNumbers();
                            _switched = true;
                            console.log('[PRAVO-KB] Б: toggleNumbers() via __vueParentComponent');
                        }
                    } catch(_e) {}
                }

                // В: прямой DOM-клик по кнопке «123» — самый надёжный
                // <div class="keyboard-key keyboard-key_controller"> ← onClick=toggleNumbers
                //   <div class="keyboard-key__value">123</div>
                // </div>
                if (!_switched) {
                    try {
                        var _vals = _kbContainer.querySelectorAll('.keyboard-key__value');
                        for (var _i = 0; _i < _vals.length; _i++) {
                            if ((_vals[_i].textContent || '').trim() === '123') {
                                var _keyEl = _vals[_i].parentElement;
                                if (_keyEl) {
                                    _keyEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                                    _switched = true;
                                    console.log('[PRAVO-KB] В: DOM-клик по кнопке 123 ✅');
                                }
                                break;
                            }
                        }
                    } catch(_e) {}
                }

                if (!_switched) console.warn('[PRAVO-KB] Все три метода не сработали');

                // Показываем ники (перекрываем возможный mounted()-вызов false)
                var _sdls = window._pravoSdlsOrig;
                if (typeof _sdls === 'function') {
                    _sdls.call(window, true);
                    console.log('[PRAVO-KB] setDrawLabelStatus(true) — ники видны');
                }

                // ── FIX: hook send() → авто-подтверждение диалога 678/668 ──────────────
                // Перехватываем ctx.send Vue-компонента клавиатуры.
                // При нажатии «Send» сами вызываем sendClientEventCustom(OnDialogResponse) —
                // диалог не слушает Enter-событие на document, которое шлёт оригинальный send().
                try {
                    var _kbElH = document.querySelector('.keyboard');
                    var _vcH   = _kbElH && (
                        _kbElH.__vueParentComponent ||
                        _kbElH._vueParentComponent  ||
                        _kbElH.__vue__
                    );
                    var _ctxH  = _vcH && _vcH.ctx;

                    if (_ctxH && typeof _ctxH.send === 'function' && !_ctxH._pravoSendHooked) {
                        (function(_orig) {
                            _ctxH.send = function() {
                                // Читаем текст ДО вызова оригинала (this = proxy → this.text реактивен)
                                var _sv  = (this && this.text != null)
                                             ? String(this.text)
                                             : ((window.currentKeyboardInput && window.currentKeyboardInput.value) || '');
                                var _sid = window._pravoKbDialogId || null;
                                if (_sid && !window._pravoKbDialogLive()) { window._pravoKbDialogDrop('отправка при закрытом диалоге — обычный ввод (чат/команда)'); _sid = null; }

                                // Сбрасываем ДО _orig.apply() — Enter-fallback (ниже) увидит null и не задублирует
                                if (_sid) window._pravoKbDialogId = null;

                                // Оригинальное поведение: addHistory → hide → Enter-диспатч
                                _orig.apply(this, arguments);

                                // Авто-подтверждение: только если мы открыли этот диалог и есть ввод
                                if (_sid && _sv.trim() !== '') {
                                    setTimeout(function() {
                                        window.sendClientEventCustom(0, 'OnDialogResponse', _sid, 1, 0, _sv);
                                        console.log('[PRAVO-KB] ✅ авто-ответ dlg=' + _sid + ' val="' + _sv + '"');
                                    }, 80);
                                }

                                // Hook одноразовый — восстанавливаем оригинал
                                _ctxH.send = _orig;
                                _ctxH._pravoSendHooked = false;
                            };
                            _ctxH._pravoSendHooked = true;
                        })(_ctxH.send);

                        console.log('[PRAVO-KB] 🎣 send() hook → dlg=' + (window._pravoKbDialogId || 'none'));
                    }
                } catch (_he) {
                    console.warn('[PRAVO-KB] send() hook ошибка:', _he);
                }
                // ─────────────────────────────────────────────────────────────────────────

                clearInterval(_t);
            } catch(e) {
                console.warn('[PRAVO-KB] Ошибка в поллинге:', e);
            }
            if (_a >= 30) {
                clearInterval(_t);
                window._pravoIsOurKeyboard = false;
                console.warn('[PRAVO-KB] Таймаут — .keyboard-container не появился за 3 сек');
            }
        }, 100);
    };

    // ── FALLBACK: синтетический Enter от keyboard.send() ──────────────────────────
    // keyboard.send() всегда вызывает dispatchEvent(new KeyboardEvent("keydown",...))
    // Такой ивент имеет isTrusted=false — отличаем от реального нажатия Enter.
    // Срабатывает если ctx.send hook не установился (основной баг на Hassle).
    // ctx.send hook при успешной установке обнуляет _pravoKbDialogId ДО _orig.apply(),
    // поэтому здесь увидим null и не задублируем вызов.
    document.addEventListener('keydown', function(e) {
        if ((e.key !== 'Enter' && e.keyCode !== 13) || e.isTrusted) return;
        var sid = window._pravoKbDialogId;
        if (!sid) return;
        if (!window._pravoKbDialogLive()) { window._pravoKbDialogDrop('Enter при закрытом диалоге — обычный ввод'); return; }
        window._pravoKbDialogId = null;
        var sv = (window.currentKeyboardInput && window.currentKeyboardInput.value) || '';
        if (sv.trim() !== '') {
            setTimeout(function() {
                window.sendClientEventCustom(0, 'OnDialogResponse', sid, 1, 0, sv);
                console.log('[PRAVO-KB] ✅ Enter-fallback dlg=' + sid + ' val="' + sv + '"');
            }, 80);
        }
    }, true); // capture — перехватываем ДО Vue и движка

    console.log('[PRAVO-KB] Патч клавиатуры (123 + ники) установлен + Enter-fallback');
})();
// ==================== END KEYBOARD PATCH ====================

window.showIdInputDialog = (e) => {
    giveLicenseTo = e;
    window._pravoKbDialogId = 668; // FIX: авто-подтверждение через клавиатуру
    window._pravoKbDialogAt = Date.now();
    window._pravoScheduleKeyboardNumeric && window._pravoScheduleKeyboardNumeric();
    window.addDialogInQueue(`[668,1,"Ввод ID","Введите ID игрока:","Подтвердить","Отмена",0,0]`, "", 0);
};

// ==================== /givelic — БЫСТРАЯ ВЫДАЧА ЛИЦЕНЗИИ ====================
// Типы лицензий: name — отображаемое название, type — код команды, price — цена
const _GIVE_LIC_TYPES = [
    { name: "Права",       type: 1, price: 10000 },
    { name: "Проф. права", type: 2, price: 40000 },
    { name: "Оружие",      type: 3, price: 85000 },
    { name: "Рыбалка",     type: 4, price: 40000 },
    { name: "Охота",       type: 5, price: 65000 },
];

// Диалог 678 — ввод ID игрока для /givelic
window.showGiveLicIdInputDialog = () => {
    window._pravoKbDialogId = 678; // FIX: авто-подтверждение через клавиатуру
    window._pravoKbDialogAt = Date.now();
    window._pravoScheduleKeyboardNumeric && window._pravoScheduleKeyboardNumeric();
    window.addDialogInQueue(`[678,1,"Выдача лицензии","Введите ID игрока:","Далее","Отмена",0,0]`, "", 0);
};

// Диалог 679 — выбор типа лицензии после ввода ID
window.showGiveLicTypeDialog = (id, nickHint) => {
    _giveLicTargetId = id;
    _giveLicNick = _pravoStripListPrefix(nickHint);
    const _nk = _pravoNickDisp(id, _giveLicNick);
    let list = 'Выберите тип лицензии:<n>';
    _GIVE_LIC_TYPES.forEach((t, i) => {
        list += `${i + 1}. ${t.name}  [${t.price.toLocaleString('ru-RU')} ₽]<n>`;
    });
    window.addDialogInQueue(`[679,4,"Выдача лицензии | ID: ${id}${_nk ? ' | ' + _nk : ''}","","Выдать","Отмена",0,0]`, list, 0);
};
// Прямая выдача по индексу типа лицензии — для выбора в кольце PlayerInteraction (без диалога 679).
// Делает то же, что ветка диалога 679: шлёт /givelic, запоминает данные для авто-перевыдачи, обновляет Interaction.
window.pravoGiveLicenseByIndex = (targetId, idx, nickHint) => {
    // /id-проверка ник ↔ ID → /givelic → запоминание данных для авто-перевыдачи и авто-ответов (см. _pravoGiveByIndex)
    return _pravoGiveByIndex(targetId, idx, nickHint);
};
// ==================== END /givelic ====================
window.sendClientEventCustom = (event, ...args) => {
    console.log(`[EVENT] Событие: ${event}, Аргументы:`, args);

    // ── HASSLE: перехват кликов по Interaction-типам (9900/9901/9902) ───────
    if (args[0] === 'OnInteractionsClick') {
        const _hInt = parseInt(args[1]);
        if (_hInt === 9900) {
            _pravoHassleIntOpen = false;
            _pravoSkipIntReopen = true; // FIX: диалог открывается из кнопки — блокируем повторное появление Interactions в showMvdSubMenu
            try { window.closeInterface('Interactions'); } catch(e) {}
            setTimeout(function() { window.sendChatInput('/dahk'); }, 50);
            return;
        }
        if (_hInt === _PRAVO_INT_REISSUE) {
            // FIX: НЕ закрываем Interactions перед вызовом — панель остаётся открытой.
            // После выдачи _pravoDoReissue вызовет _pravoUpdateHassleInteraction,
            // которая теперь обновляет список через setInfo (без мерцания).
            if (typeof window._pravoDoReissue === 'function') window._pravoDoReissue();
            return;
        }
        if (_hInt === _PRAVO_INT_GIVELIC) {
            _pravoHassleIntOpen = false;
            try { window.closeInterface('Interactions'); } catch(e) {}
            if (typeof window.showGiveLicIdInputDialog === 'function') window.showGiveLicIdInputDialog();
            return;
        }
    }
    // ────────────────────────────────────────────────────────────────────────

    // Alt+Q — авто-тазер (своп тазер ↔ дигл) перехватывается через keydown (браузерный уровень)

    if (args[0] === "OnDialogResponse" && (args[1] >= 666 && args[1] <= 679)) {
        if (args[1] === 666) { // Главное меню
            const listitem = args[3];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                SendGiveLicenseCommand(giveLicenseTo, listitem);
            } else {
                lastMenuType = null;
                currentMenu = null;
            }
        }
        else if (args[1] === 667) { // Меню Повседневная
            const optionIndex = args[3];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                HandlePovsednevCommand(optionIndex);
            } else if (args[2] === 0 && _navPending) {
                _navPending = false;
                return;
            } else if (args[2] === 0) {
                // ESC — возврат в МВД подменю
                currentPage = 0;
                lastMenuType = null; currentMenu = null;
                setTimeout(() => showMvdSubMenu(giveLicenseTo), 50);
                return;
            }
        }
        else if (args[1] === 668) { // Диалог ввода ID
            window._pravoKbDialogId = null; // диалог закрыт (любой кнопкой) — клавиатура больше не «его»
            const inputId = args[4];
            // Читаем action из currentAction (биндинги) или _mvdMenuPendingAction (fallback)
            const resolvedAction = currentAction || window._mvdMenuPendingAction || null;
            if (args[2] === 1 && resolvedAction) {
                giveLicenseTo = inputId;
                executePovsednevAction(resolvedAction, inputId);
            }
            currentAction = null;
            window._mvdMenuPendingAction = null;
        }
        else if (args[1] === 677) { // Меню МВД sub
            const listitem = args[3];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                HandleMvdSubCommand(listitem);
            } else if (args[2] === 0) {
                // Отмена / ESC — закрываем меню и восстанавливаем Interaction
                // (актуально когда диалог был открыт кнопкой 9900 и Interactions были скрыты)
                setTimeout(function() { _pravoUpdateHassleInteraction(giveLicenseTo || -1); }, 120);
            }
        }
        else if (args[1] === 678) { // /givelic: ввод ID игрока
            // Бинд на конкретную лицензию (lic_<тип>) оставляет здесь выбранный тип (актуален 60 с)
            const _pend = window._pravoPendingLic;
            window._pravoPendingLic = null;
            window._pravoKbDialogId = null; // диалог закрыт (любой кнопкой) — клавиатура больше не «его»
            if (args[2] === 1) {
                const inputId = String(args[4] || '').trim();
                if (inputId) {
                    if (_pend && (Date.now() - _pend.ts) < 60000) {
                        // выдача по бинду lic_<тип>: сверка ID у сервера делается внутри
                        setTimeout(() => window.pravoGiveLicenseByIndex(inputId, _pend.idx), 50);
                    } else {
                        // ID введён вручную: спрашиваем у сервера, чей он, и показываем ник в заголовке выбора типа
                        setTimeout(() => _pravoShowTypeDialogChecked(inputId), 50);
                    }
                }
            } else {
                // Отмена — возвращаем Interaction (FIX: раньше не появлялся)
                setTimeout(function() { _pravoUpdateHassleInteraction(giveLicenseTo || -1); }, 100);
            }
        }
        else if (args[1] === 679) { // /givelic: выбор типа лицензии
            if (args[2] !== 1) {
                // Отмена — возвращаем Interaction (FIX: раньше не появлялся)
                setTimeout(function() { _pravoUpdateHassleInteraction(giveLicenseTo || -1); }, 100);
            }
            if (args[2] === 1) {
                const idx = parseInt(args[3]);
                if (idx >= 0 && idx < _GIVE_LIC_TYPES.length) {
                    // /id-проверка → /givelic → данные для авто-перевыдачи (аргументы берутся по значению — сброс ниже не мешает)
                    _pravoGiveByIndex(_giveLicTargetId, idx, _giveLicNick);
                }
            }
            _giveLicTargetId = -1; // сброс после выбора или отмены
            _giveLicNick = '';
        }
    } else {
        window.sendClientEventHandle(event, ...args);
    }
};
var __mvdPrevSendChatInput = window.sendChatInput;
// Считаем в антифлуд-счётчик всё, что мы отправляем серверу (команды, авто-ответы, чат)
// ── ЗАЩИТА ОТ «Слишком длинное сообщение» ────────────────────────────────────
// Сервер (OnPlayerText) отбрасывает обычный чат длиннее 83 символов: if(str_len > 83).
// Команды (/...) под этот лимит не попадают, их не трогаем.
// Любой обычный текст, который уходит через __mvdPrevSendChatInput (авто-ответы
// лицензёра, приветствия, ручной ввод), автоматически режется на части ≤ 83
// и отправляется по очереди, чтобы порядок и антифлуд сохранялись.
const PRAVO_SERVER_CHAT_LIMIT = 83;
const PRAVO_CHAT_PART_DELAY   = 700; // мс между частями одного сообщения

function _pravoSplitChat(text, max) {
    max = max || PRAVO_SERVER_CHAT_LIMIT;
    if (typeof text !== 'string') return [text];
    if (text.charAt(0) === '/') return [text];          // команды не режем
    text = text.trim();
    if (text.length <= max) return [text];
    const parts = [];
    let s = text;
    while (s.length > max) {
        const win = s.slice(0, max + 1);                 // окно с запасом в 1 символ
        let cut = -1;
        // 1) конец предложения (. ! ?), если он не слишком близко к началу
        for (const m of ['. ', '! ', '? ']) {
            const i = win.lastIndexOf(m);
            if (i >= max * 0.4) cut = Math.max(cut, i + 1);
        }
        // 2) запятая / точка с запятой
        if (cut === -1) {
            for (const m of [', ', '; ']) {
                const i = win.lastIndexOf(m);
                if (i >= max * 0.4) cut = Math.max(cut, i + 1);
            }
        }
        // 3) любой пробел
        if (cut === -1) {
            const i = win.lastIndexOf(' ');
            if (i > 0) cut = i;
        }
        // 4) нет пробелов вообще — жёсткий обрез
        if (cut <= 0) cut = max;
        parts.push(s.slice(0, cut).trim());
        s = s.slice(cut).trim();
    }
    if (s) parts.push(s);
    return parts.filter(Boolean);
}

if (typeof __mvdPrevSendChatInput === "function") {
    (function(_rawSend) {
        const _queue = [];
        let _draining = false;
        function _drain() {
            if (!_queue.length) { _draining = false; return; }
            _draining = true;
            const part = _queue.shift();
            _pravoFloodNote(1);
            _rawSend.call(window, part);
            setTimeout(_drain, PRAVO_CHAT_PART_DELAY);
        }
        __mvdPrevSendChatInput = function(t) {
            // команды и не-строки — как раньше
            if (typeof t !== 'string' || t.charAt(0) === '/') {
                _pravoFloodNote(1);
                return _rawSend.apply(window, arguments);
            }
            const parts = _pravoSplitChat(t);
            // короткое сообщение и очередь пуста — отправляем сразу
            if (parts.length === 1 && !_draining) {
                _pravoFloodNote(1);
                return _rawSend.call(window, parts[0]);
            }
            // иначе — в очередь (сохраняем порядок)
            for (const p of parts) _queue.push(p);
            if (!_draining) _drain();
        };
    })(__mvdPrevSendChatInput);
}
window.sendChatInputCustom = e => {
    const args = e.split(" ");
    if (args[0] == "/dahk") {
    targetId = args[1];
    const freshSkin = getSkinIdFromStore();
    if (freshSkin !== null) skinId = Number(freshSkin);
    window._pravoSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
    if (pravoSkins.includes(skinId)) {
        
        const openMenu = () => {
            try {
                const gt = window.interface && window.interface("GameText");
                if (gt && typeof gt.add === 'function') {
                    gt.add('[3, "АНК <span style=\\"color:#CCFF00\\">ПРАВИТЕЛЬСТВО</span>&nbsp;by konstt", 5000, 0, 0, false, false, 2.0]');
                }
            } catch(e) {}
            showMvdMainMenuPage(args[1]);
        };

        // Если данные уже загружены — открываем меню МГНОВЕННО
        if (window._pravoFirstName && window._pravoLastName && window._pravoRank) {
            openMenu();
        } else if (typeof window._pravoLoadPlayerProfile === 'function') {
            // Первый раз — загружаем профиль, потом открываем
            window._pravoLoadPlayerProfile(openMenu);
        } else {
            openMenu();
        }
    } else {
        gtAdd('~w~AHK by TG: ZaharKonst~n~~d~Не удалось определить фракцию — попробуйте ещё раз', 5000, 3);
    }
    } else if (args[0] == "/givelic" && args.length === 1) {
        // Всегда пропускаем оригинальную команду на сервер
        if (typeof __mvdPrevSendChatInput === "function") {
            __mvdPrevSendChatInput(e);
        } else {
            engine.trigger("SendChatInput", e);
        }
        // Дополнительно показываем наше меню только если помощник лицензёра включён И звание Лицензёр
        if (_isLicensorRank() && (LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED)) {
            window.showGiveLicIdInputDialog();
        }
    } else if (args[0] == "/givelic" && args.length === 2) {
        // Всегда пропускаем оригинальную команду на сервер
        if (typeof __mvdPrevSendChatInput === "function") {
            __mvdPrevSendChatInput(e);
        } else {
            engine.trigger("SendChatInput", e);
        }
        // Дополнительно показываем наше меню только если помощник лицензёра включён И звание Лицензёр
        if (_isLicensorRank() && (LICENSOR_HELPER_ENABLED || window.LICENSOR_HELPER_ENABLED)) {
            window.showGiveLicTypeDialog(args[1]);
        }
    } else if (args[0] == "/console") {
        try {
            const consoleRef = window.App && window.App.$refs && window.App.$refs.console;
            const willOpen = !consoleRef || !consoleRef.isOpened;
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
                // Было открыто — теперь закрываем не просто сворачивая, а полностью прячем виджет
                window.App.setConsoleActive(false);
            }
            if (!willOpen && typeof window.setCursorStatus === "function") {
                // Курсор мог быть включён через Alt пока консоль была открыта — гасим его при закрытии
                window.cursorStatus = false;
                window.setCursorStatus('Console', false);
            }
        } catch (e) {
            console.log('[CONSOLE] Ошибка переключения консоли:', e.message);
        }
    } else if (args[0] == "/mvdreset") {
        lastMenuType = null;
        currentMenu = null;
        currentSubMenu = null;
        currentAction = null;
        currentPage = 0;
        sendChatInput("Настройки ПРАВО сброшены. Следующее /dahk откроет главное меню.");
    } else if (args[0] == "/int") {
        // Просмотрщик интерфейсов (см.
        try {
            if (window.zkInterfaceViewer && typeof window.zkInterfaceViewer.toggle === "function") {
                window.zkInterfaceViewer.toggle();
            } else {
                console.warn('[ZK-VIEW] window.zkInterfaceViewer ещё не готов (интерфейс не успел загрузиться)');
            }
        } catch (err) {
            console.warn('[ZK-VIEW] /int toggle error:', err);
        }
    } else if (typeof __mvdPrevSendChatInput === "function") {
        // отдаём команду предыдущему обработчику
        __mvdPrevSendChatInput(e);
    } else {
        window.App.developmentMode || engine.trigger("SendChatInput", e);
    }
};
// Максимальная длина чат-сообщения (лимит сервера)
const _CHAT_MAX_LEN = PRAVO_SERVER_CHAT_LIMIT; // было 120 — сервер режет всё, что длиннее 83

// Разбивает текст цитирования на строки по 83 символа (как в C++ хелпере)
// с разбивкой по пробелу; пустые строки пропускаются
function _splitCitation83(text) {
    const maxLen = 83;
    const result = [];
    for (const rawLine of text.split('\n')) {
        if (!rawLine) continue;
        let s = rawLine;
        while (s.length > maxLen) {
            let cut = s.lastIndexOf(' ', maxLen);
            if (cut <= 0) cut = maxLen;
            result.push(s.slice(0, cut));
            s = s.slice(cut).replace(/^\s+/, '');
        }
        if (s) result.push(s);
    }
    return result;
}

// Разбивает длинный текст на части по границам предложений/слов (команды не трогает)
function _splitChatMessage(text) {
    return _pravoSplitChat(text, _CHAT_MAX_LEN);
}

function sendMessagesWithDelay(messages, delays, index = 0) {
    if (index >= messages.length) return;
    setTimeout(() => {
        const parts = _splitChatMessage(messages[index]);
        sendChatInput(parts[0]);
        // Если сообщение разбилось — шлём хвосты с паузой 700мс, потом идём дальше
        let extraWait = 0;
        for (let i = 1; i < parts.length; i++) {
            extraWait += 700;
            const _p = parts[i];
            setTimeout(() => sendChatInput(_p), extraWait);
        }
        setTimeout(() => sendMessagesWithDelay(messages, delays, index + 1), extraWait);
    }, delays[index]);
}


sendChatInput = sendChatInputCustom;
sendClientEvent = sendClientEventCustom;




// ==================== DIALOG MONITOR (console only) ====================
// Перехват серверных диалогов — вывод в консоль + авто-действия


const _dlgOrigAddDialogInQueue = window.addDialogInQueue;
window.addDialogInQueue = function(dialogParams, content, priority) {
    try {
        if (dialogParams && typeof dialogParams === 'string') {
            const parsed = JSON.parse(dialogParams.trim());
            const dialogId = parseInt(parsed[0]);
            const style    = parseInt(parsed[1]);
            const title    = (parsed[2] || '').replace(/\{[A-Fa-f0-9]{6}\}/g, '');
            const info     = (parsed[3] || '').replace(/\{[A-Fa-f0-9]{6}\}/g, '');
            const button1  = (parsed[4] || '');
            const button2  = (parsed[5] || '');

            const styleNames = {0:'MSGBOX', 1:'INPUT', 2:'LIST', 3:'PASSWORD', 4:'TABLIST', 5:'TABLIST_HEADERS'};

            let contentText = '';
            if (content) {
                const raw = Array.isArray(content) ? content.join('') : String(content);
                contentText = raw
                    .replace(/<t>/gi, ' | ')
                    .replace(/\{[A-Fa-f0-9]{6}\}/g, '')
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<[^>]+>/g, '')
                    .split('<n>').join('\n')
                    .trim();
            }

            console.log(
                `[DIALOG] id=${dialogId} style=${styleNames[style] || style}\n` +
                `  Заголовок: ${title}\n` +
                `  Инфо: ${info}\n` +
                (contentText ? `  Контент:\n${contentText.split('\n').map(l => '    ' + l).join('\n')}\n` : '') +
                `  Кнопки: [${button1}] [${button2}]`
            );

            // Авто-закрытие диалога "Точное время" (открывается после команды /c 60)
            // Закрываем ТОЛЬКО если этот диалог пришёл в ответ на НАШУ команду /c 60,
            // и ТОЛЬКО после появления зелёного сообщения "Снимок экрана сохранен" в чате.
            if (style === 0 && title.includes('Точное время') && _awaitingTimerDialog) {
                _awaitingTimerDialog = false;
                if (_timerDialogResetTO) { clearTimeout(_timerDialogResetTO); _timerDialogResetTO = null; }
                _timerDialogOpen = true;
                console.log('[AHK-TIMER] Диалог "Точное время" открыт — жду сообщение "Снимок экрана сохранен" в чате');
                // Защитный таймаут: если скриншот так и не появился за 30 секунд — всё равно закрываем
                _timerDialogResetTO = setTimeout(() => {
                    if (_timerDialogOpen) {
                        _timerDialogOpen = false;
                        try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                        console.log('[AHK-TIMER] Диалог "Точное время" закрыт по таймауту (30с)');
                        // Восстанавливаем тост и Dokladi
                        try { window._dokladToastSuppressed = false; } catch(e) {}
                        if (_timerDokladiWasOpen) { _timerDokladiWasOpen = false; try { window.openInterface('Dokladi'); } catch(e) {} }
                    }
                }, 30000);
            }

            // ── Трекинг пагинированных диалогов для Q/E перелистывания ──
            if (PAGINATED_DIALOG_IDS.includes(dialogId)) {
                _lastPaginatedDialogId = dialogId;
                console.log(`[Q/E] Открыт пагинированный диалог ${dialogId}`);
            } else {
                _lastPaginatedDialogId = null;
            }

            // ── Авто-снаряжение МВД: LIST "Полицейская служба" (id=0) ──
            if (style === 2 && dialogId === 0 && title.includes('СЛУЖБА БЕЗОПАСНОСТИ') && window.AUTO_GRAB && typeof window.autoGrab === 'function' && _isGrabAllowedRank()) {
                if (!window._pravoGrabProcessing) {
                    console.log('[PRAVO-GRAB] === v2.1 🎯 ТРИГГЕР СРАБОТАЛ — Полицейская служба ===');
                    setTimeout(() => window.autoGrab(), 150);
                }
            }


        }
    } catch (err) {
        console.error('[DIALOG] Ошибка перехвата:', err.message);
    }
    const _dlgResult = _dlgOrigAddDialogInQueue.call(this, dialogParams, content, priority);

    // ── МОБИЛА (Hassle): авто-открытие клавиатуры при INPUT-диалогах ввода ID ──
    // Диалоги 668 («Ввод ID»)  и  678 («Выдача лицензии — Введите ID игрока»)
    try {
        if (
            window.App && window.App.isMobile &&
            dialogParams && typeof dialogParams === 'string'
        ) {
            const _kb_p     = JSON.parse(dialogParams.trim());
            const _kb_style = parseInt(_kb_p[1]);  // 1 = INPUT dialog
            const _kb_dlgId = parseInt(_kb_p[0]);

            if (_kb_style === 1 && (_kb_dlgId === 668 || _kb_dlgId === 678)) {
                // Ждём ~200 мс — Vue успеет отрисовать Window-компонент
                setTimeout(function _pravoOpenHassleKeyboard() {
                    try {
                        const _kb_q = window.App.dialogsQueue;
                        if (!_kb_q || !_kb_q.length) return;

                        // dialogsQueue.unshift([idx, priority]) → свежий диалог первый
                        const _kb_idx = _kb_q[0][0];
                        let _kb_dlg = window.App.$refs['Window' + _kb_idx];
                        if (Array.isArray(_kb_dlg)) _kb_dlg = _kb_dlg[0];
                        if (!_kb_dlg || !_kb_dlg.$el) return;

                        // Берём <input> из диалога (type=INPUT рендерит текстовое поле)
                        const _kb_inp = _kb_dlg.$el.querySelector('input, textarea');
                        if (!_kb_inp) return;

                        // Устанавливаем target и открываем клавиатуру Hassle
                        window.currentKeyboardInput = _kb_inp;
                        if (typeof window.showKeyboard === 'function') {
                            window.showKeyboard('game');
                            console.log(
                                '[PRAVO-KB] ⌨️ Клавиатура Hassle открыта для диалога ID=' +
                                _kb_dlgId + ' (Window' + _kb_idx + ')'
                            );
                        }
                    } catch (_kb_e2) {
                        console.warn('[PRAVO-KB] Авто-клавиатура — ошибка:', _kb_e2.message);
                    }
                }, 200);
            }
        }
    } catch (_kb_e) { /* не критично */ }
    // ── END МОБИЛА авто-клавиатура ─────────────────────────────────────────

    return _dlgResult;
};

console.log('[DIALOG MONITOR] Загружен. Все диалоги выводятся в консоль.');
// ==================== END DIALOG MONITOR ====================

// АВТОБРАНИЕ МВД Авто-снаряжение — включается только если AUTO_GRAB === true (LoadAhk патчит константы ниже перед eval) Используем var чтоб...
var AUTO_GRAB = false;
var AUTO_GRAB_SKIP = [];
// Явно пишем в window чтобы showMvdSubMenu (загруженный ДО eval) видел значение
window.AUTO_GRAB = AUTO_GRAB;
window.AUTO_GRAB_SKIP = AUTO_GRAB_SKIP;
// Синхронизируем AUTO_REISSUE_LIC и REISSUE_KEY в window после eval (патч LoadPravo применяется ДО eval)
window.AUTO_REISSUE_LIC = AUTO_REISSUE_LIC;
window.REISSUE_KEY = REISSUE_KEY;
// Проверяем и локальную переменную и window (на случай если патч LoadAhk сработал через window)
if (AUTO_GRAB || window.AUTO_GRAB === true) {
(function() {
console.log('[PRAVO-GRAB] === v2.2 🔫 БЛОК AUTO_GRAB ЗАПУЩЕН (МОМЕНТАЛЬНЫЙ) ===');
window.AUTO_GRAB = true; // гарантируем что window.AUTO_GRAB = true внутри блока

// ==================== ID ПРЕДМЕТОВ ====================
 const ITEM = {
     PAINKILLERS: 379,  // Обезболивающее
     MEDKIT:      2,    // Аптечка
     BATON:       32,   // Дубинка
     SHIELD:      385,  // Щит ⚠️ уточни ID предмета в игре
     TASER:       13,   // Тазер (не используется в ПРАВИТЕЛЬСТВО)
     DEAGLE:      19,   // Desert Eagle
     AKM:         21,   // АКМ
     AKS74U:      18,   // АКС-74У
     AMMO_MAGNUM: 363,  // Патроны .44 Magnum
     AMMO_762:    368,  // Патроны 7.62x39
     AMMO_545:    366,  // Патроны 5.45x39
 };

 // ==================== ПОРОГИ ПАТРОНОВ ====================
 const AMMO_THRESHOLD = { MAGNUM: 30, AK762: 60, AKS545: 60 };

 // ==================== ПОЗИЦИИ В МЕНЮ МВД (0-based) ====================
 // ======= ПОЗИЦИИ В МЕНЮ ПРАВИТЕЛЬСТВО (0-based, по скриншоту) =======
 // 0:Обезбол 1:Аптечка 2:Дубинка 3:Щит 4:Бронежилет 5:Desert Eagle
 // 6:АКМ 7:АКС-74У 8:Патроны.44 9:Патроны7.62 10:Патроны5.45
 const MENU = {
     PAINKILLERS:  0,
     MEDKIT:       1,
     BATON:        2,
     SHIELD:       3,  // Щит
     VEST:         4,
     DEAGLE:       5,
     AKM:          6,
     AKS74U:       7,
     AMMO_MAGNUM:  8,
     AMMO_762:     9,
     AMMO_545:    10,
     // TASER убран из авто-снаряжения ПРАВИТЕЛЬСТВО
 };

 const DIALOG_ID = 0;
 const CT = { ACC: 0, INV: 1, BACK: 2, EXTRA: 3 };

 let isProcessing = false;

 function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

 function notify(title, text, color = "FFFFFF") {
     const _colorMap = { "00FF00": "g", "FF0000": "r", "FFA500": "o", "f9b701": "y", "FFFF00": "y", "FF4444": "r" };
     const _c = _colorMap[(color || "").toUpperCase()] || _colorMap[color] || "w";
     gtAdd(`~${_c}~${title}~n~~w~${text}`, 2500, 3);
 }

 // ==================== БРОНЯ ЧЕРЕЗ ХУД ====================
 function getArmourValue() {
     try {
         const hud = window.interface("Hud");
         if (!hud) return 0;
         const armour = hud.$data?.info?.armour ?? hud.data?.info?.armour ?? 0;
         return Number(armour) || 0;
     } catch(e) { return 0; }
 }

 // ==================== ИНВЕНТАРЬ ====================
 const CT_NAMES_GRAB = { 0: 'ACC', 1: 'INV', 2: 'BACK', 3: 'EXTRA' };

 function logInventoryGrab(label) {
     try {
         const inv = window.interface("InventoryNew");
         if (!inv?.items) { console.log(`[GRAB-LOG] ${label}: items недоступны`); return; }
         const lines = [`[GRAB-LOG] ── ${label} ──`];
         for (const cid of [0, 1, 2, 3]) {
             const c = inv.items[cid];
             if (!c) { lines.push(`  ${CT_NAMES_GRAB[cid]}(${cid}): нет контейнера`); continue; }
             const entries = Object.entries(c);
             if (entries.length === 0) { lines.push(`  ${CT_NAMES_GRAB[cid]}(${cid}): пусто`); continue; }
             for (const [slot, item] of entries) {
                 if (!item) continue;
                 lines.push(`  ${CT_NAMES_GRAB[cid]}(${cid}) slot${slot}: id=${item.id} x${item.count||1} w=${item.weight}`);
             }
         }
         console.log(lines.join('\n'));
     } catch(e) { console.log(`[GRAB-LOG] ${label}: ошибка`, e); }
 }

 function findItem(itemId) {
     try {
         const inv = window.interface("InventoryNew");
         if (!inv?.items) return null;
         for (const cid of [CT.INV, CT.BACK, CT.ACC]) {
             const c = inv.items[cid];
             if (!c) continue;
             for (const [slot, item] of Object.entries(c)) {
                 if (item?.id === itemId) {
                     console.log(`[GRAB] findItem(id=${itemId}): найден в ${CT_NAMES_GRAB[cid]} slot${slot} x${item.count||1}`);
                     return { cid, slot: parseInt(slot), count: item.count || 1 };
                 }
             }
         }
     } catch(e) {}
     console.log(`[GRAB] findItem(id=${itemId}): НЕ НАЙДЕН`);
     return null;
 }

 function findItemInInv(itemId) {
     try {
         const inv = window.interface("InventoryNew");
         if (!inv?.items) return null;
         const c = inv.items[CT.INV];
         if (!c) return null;
         for (const [slot, item] of Object.entries(c)) {
             if (item?.id === itemId) {
                 console.log(`[GRAB] findItemInInv(id=${itemId}): найден в INV slot${slot} x${item.count||1}`);
                 return { cid: CT.INV, slot: parseInt(slot), count: item.count || 1 };
             }
         }
     } catch(e) {}
     console.log(`[GRAB] findItemInInv(id=${itemId}): НЕ НАЙДЕН (в поясе)`);
     return null;
 }

 function countItem(itemId) {
     try {
         const inv = window.interface("InventoryNew");
         if (!inv?.items) return 0;
         let total = 0;
         for (const cid of [CT.INV, CT.BACK]) {
             const c = inv.items[cid];
             if (!c) continue;
             for (const item of Object.values(c)) {
                 if (item?.id === itemId) total += (item.count || 1);
             }
         }
         console.log(`[GRAB] countItem(id=${itemId}): итого x${total}`);
         return total;
     } catch(e) { return 0; }
 }

 function openInventory() {
     console.log('[GRAB] openInventory()');
     sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, "OnInventoryDisplayChange");
 }

 function closeInventory() {
 	console.log('[GRAB] closeInventory() — через сервер (синхронизация)');
 	sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, "OnInventoryDisplayChange");
 }

 async function waitInventory(maxMs = 1000) {
     console.log(`[GRAB] waitInventory(${maxMs}ms)...`);
     for (let i = 0; i < maxMs; i += 50) {
         try {
             const inv = window.interface("InventoryNew");
             if (inv?.items?.[CT.INV] !== undefined) {
                 console.log(`[GRAB] waitInventory: готов за ${i}мс`);
                 return true;
             }
         } catch(e) {}
         await sleep(50);
     }
     console.error(`[GRAB] waitInventory: таймаут!`);
     return false;
 }

 // ==================== МЕНЮ ====================
 function take(index) {
     sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, "OnDialogResponse", DIALOG_ID, 1, index, "");
 }

 function closeMenu() {
     sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, "OnDialogResponse", DIALOG_ID, 0, 0, "");
 }

 function openMenu() {
     sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, "OnPlayerClientSideKey", 18);
 }

 // ==================== ОСНОВНАЯ ЛОГИКА ====================
 async function autoGrab() {
     if (typeof autoGrabEnabled !== 'undefined' && !autoGrabEnabled) return;
     // Проверка звания: авто-снаряжение работает только для Охранник[2] и Нач. Охраны[3]
     if (!_isGrabAllowedRank()) {
         console.log(`[PRAVO-GRAB] ⛔ Звание "${window._pravoRank}" не в списке — авто-снаряжение пропущено`);
         return;
     }
     if (isProcessing) return;
     isProcessing = true;

     // ── ПАТЧИ: скрываем визуал инвентаря на ВЕСЬ авто-граб ──
     const _grabOrigPlaySound         = window.playSound;
     const _grabOrigSetHudStatus      = window.setHudStatus;
     const _grabOrigSetDrawLabel      = window.setDrawLabelStatus;
     let _grabPatchesActive = true;
     let _grabSdlsWrapper = null;

     function applyGrabPatches() {
         _grabPatchesActive = true;
         window.playSound = function(path, ...rest) {
             if (_grabPatchesActive && typeof path === 'string' && path.includes('inventory')) {
                 return;
             }
             return _grabOrigPlaySound.apply(this, [path, ...rest]);
         };
         window.setHudStatus = function(status) {
             if (_grabPatchesActive) return;
             return _grabOrigSetHudStatus.apply(this, arguments);
         };
         _grabSdlsWrapper = function(status) {
             if (_grabPatchesActive) return;
             return _grabOrigSetDrawLabel.apply(this, arguments);
         };
         window.setDrawLabelStatus = _grabSdlsWrapper;
     }

     function restoreGrabPatches() {
         _grabPatchesActive = false;
         window.playSound          = _grabOrigPlaySound;
         window.setHudStatus       = _grabOrigSetHudStatus;
         // Восстанавливаем только если наша обёртка всё ещё стоит (не затираем чужие патчи)
         if (window.setDrawLabelStatus === _grabSdlsWrapper) window.setDrawLabelStatus = _grabOrigSetDrawLabel;
     }

     function hideInventoryUI() {
         const id = setInterval(() => {
             const el = document.querySelector('.iface-container.inventory')
                     || document.querySelector('.inventory')
                     || document.querySelector('[class*="InventoryNew"]')
                     || document.querySelector('.iface-container');
             if (el && el.style.visibility !== 'hidden') {
                 el.style.visibility = 'hidden';
                 el.style.pointerEvents = 'none';
                 el.style.opacity = '0';
             }
             const dlg = document.querySelector('.dialog-container')
                      || document.querySelector('[class*="Dialog"]');
             if (dlg && dlg.style.visibility !== 'hidden') {
                 dlg.style.visibility = 'hidden';
                 dlg.style.pointerEvents = 'none';
                 dlg.style.opacity = '0';
             }
         }, 10);
         return id;
     }

     applyGrabPatches();
     const hideInterval = hideInventoryUI();

     try {
         const armourVal = getArmourValue();

         // ── Шаг 1: открываем инвентарь (невидимо благодаря патчам выше) ──
         let ready = false;
         for (let attempt = 0; attempt < 2 && !ready; attempt++) {
             if (attempt > 0) await sleep(300);
             openInventory();
             ready = await waitInventory(1500);
         }
         if (!ready) {
             notify("Ошибка", "Инвентарь не открылся", "FF0000");
             return; 
         }

         // ── Шаг 2: читаем что нужно ──
         logInventoryGrab('GRAB ДО ВЗЯТИЯ');
         const skipList = (typeof AUTO_GRAB_SKIP !== 'undefined' && AUTO_GRAB_SKIP.length) ? AUTO_GRAB_SKIP : ((typeof window._pravoGrabSkip !== 'undefined') ? window._pravoGrabSkip : []);
         const skip = (key) => skipList.includes(key);

         const has = {
             painkillers: skip('painkiller')  ? 1   : (findItem(ITEM.PAINKILLERS) ? 1 : 0),
             medkit:      skip('medkit')      ? 999 : (findItemInInv(ITEM.MEDKIT)  ? 1 : 0),
             baton:       skip('baton')       ? 1   : (findItem(ITEM.BATON)       ? 1 : 0),
             shield:      skip('shield')      ? 1   : (findItem(ITEM.SHIELD)      ? 1 : 0),
             vest:        skip('vest') ? 100 : armourVal,
             deagle:      skip('deagle')      ? 1   : (findItem(ITEM.DEAGLE)      ? 1 : 0),
             akm:         skip('akm')         ? 1   : (findItem(ITEM.AKM)         ? 1 : 0),
             aks74u:      skip('aks74u')      ? 1   : (findItem(ITEM.AKS74U)      ? 1 : 0),
             magnum:      skip('magnum')      ? 999 : countItem(ITEM.AMMO_MAGNUM),
             ammo762:     skip('ammo762')     ? 999 : countItem(ITEM.AMMO_762),
             ammo545:     skip('ammo545')     ? 999 : countItem(ITEM.AMMO_545),
         };

         const need = {
             painkillers: !has.painkillers,
             medkit:      has.medkit < 1,
             baton:       !has.baton,
             shield:      !has.shield,
             vest:        has.vest < 10,
             deagle:      !has.deagle,
             akm:         !has.akm,
             aks74u:      !has.aks74u,
             magnum:      has.magnum < AMMO_THRESHOLD.MAGNUM,
             ammo762:     has.ammo762 < AMMO_THRESHOLD.AK762,
             ammo545:     has.ammo545 < AMMO_THRESHOLD.AKS545,
         };

         console.log('[GRAB] has:', JSON.stringify(has));
         console.log('[GRAB] need:', JSON.stringify(need));

         // ── Шаг 3: запоминаем слоты и закрываем инвентарь (невидимо) ──
         const freeInvSlots = [];
         const freeBACKSlots = [];
         try {
             const inv0 = window.interface("InventoryNew");
             if (inv0?.items) {
                 const invMap  = inv0.items[CT.INV]  || {};
                 const backMap = inv0.items[CT.BACK] || {};
                 for (let s = 0; s < 20; s++) if (!invMap[s])  freeInvSlots.push(s);
                 for (let s = 0; s < 50; s++) if (!backMap[s]) freeBACKSlots.push(s);
             }
         } catch(e) {}
         
         closeInventory();
         await sleep(50);

         // ── ВСЁ ЕСТЬ: выходим, инвентарь уже закрыт и невидим ──
         if (!Object.values(need).some(Boolean)) {
             notify("ПРАВИТЕЛЬСТВО", "Всё снаряжение есть ✓", "00FF00");
             return; 
         }

         // ── Шаг 4: МОМЕНТАЛЬНО берём предметы из меню ──
         // toTake: строго в порядке меню ПРАВО (0→10) чтобы не было двойных нажатий
         const toTake = [];
         if (need.painkillers) toTake.push({ name: "Обезболивающее",                      idx: MENU.PAINKILLERS });
         if (need.medkit)      toTake.push({ name: "Аптечка",                             idx: MENU.MEDKIT });
         if (need.baton)       toTake.push({ name: "Дубинка",                             idx: MENU.BATON });
         if (need.shield)      toTake.push({ name: "Щит",                                 idx: MENU.SHIELD });
         if (need.vest)        toTake.push({ name: `Бронежилет (${armourVal}%)`,          idx: MENU.VEST });
         if (need.deagle)      toTake.push({ name: "Desert Eagle",                        idx: MENU.DEAGLE });
         if (need.akm)         toTake.push({ name: "АКМ",                                 idx: MENU.AKM });
         if (need.aks74u)      toTake.push({ name: "АКС-74У",                             idx: MENU.AKS74U });
         if (need.magnum)      toTake.push({ name: `Патроны .44 (есть: ${has.magnum})`,   idx: MENU.AMMO_MAGNUM });
         if (need.ammo762)     toTake.push({ name: `Патроны 7.62 (есть: ${has.ammo762})`, idx: MENU.AMMO_762 });
         if (need.ammo545)     toTake.push({ name: `Патроны 5.45 (есть: ${has.ammo545})`, idx: MENU.AMMO_545 });
         // Тазер не используется в ПРАВИТЕЛЬСТВО

         for (let i = 0; i < toTake.length; i++) {
             console.log(`[PRAVO-GRAB] → беру: ${toTake[i].name} (idx=${toTake[i].idx}) [МОМЕНТАЛЬНО]`);
             take(toTake[i].idx);
             // Микро-задержка 20мс на случай жесткого анти-флуда на сервере.
             // Для глаза это выглядит как мгновенное выполнение.
             await sleep(20); 
         }

         // ⚠️ ВАЖНО: Закрываем меню принудительно, чтобы сервер не переоткрывал диалог
         closeMenu();

         const notifyNames = toTake.map(t => t.name.replace(/ \(есть: \d+\)/, ''));
         notify("ПРАВИТЕЛЬСТВО", notifyNames.join(", "), "00FF00");
         window.playSound("inventory/take_light.mp3");

     } catch (err) {
         console.error('[PRAVO-GRAB] Ошибка:', err);
         notify("Ошибка", err.message, "FF0000");
     } finally {
         // ── Гарантированное восстановление при ЛЮБОМ выходе ──
         clearInterval(hideInterval);
         try {
             document.querySelectorAll('.iface-container.inventory, .inventory, [class*="InventoryNew"], .dialog-container, [class*="Dialog"]').forEach(el => {
                 el.style.visibility = '';
                 el.style.pointerEvents = '';
                 el.style.opacity = '';
             });
         } catch(e) {}
         restoreGrabPatches();
         isProcessing = false;
         console.log('[PRAVO-GRAB] готов (моментальный + закрытие меню)');
     }
 }

 // ==================== ТРИГГЕР ====================
 window.autoGrab = autoGrab;
 Object.defineProperty(window, '_pravoGrabProcessing', {
     get: () => isProcessing,
     configurable: true
 });
 console.log('[PRAVO-GRAB] === v2.2 ✅ ГОТОВ — жду диалог Полицейская служба ===');
})();
} // end if (AUTO_GRAB)
// ==================== END АВТОБРАНИЕ МВД ====================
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
                 ник читаем тем же способом, что и при определении
                 выписавшего штраф (window.App.$store.getters['player/nickName']),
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
    footer.innerHTML = "&uarr; / &darr; — листать &middot; клик — открыть &middot; поиск + Enter &middot; /int — выход";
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

// ЗАГРУЗЧИК ПРОФИЛЯ ИГРОКА (ник + звание) При первом открытии меню /dahk один раз считывает актуальные данные персонажа (ник, звание, должн...
(function() {
'use strict';
var _fetching = false;

// ── Кэш профиля (ник + звание) между запусками игры ──────────────────────────
// Звание есть только на сервере, поэтому раньше каждый вход требовал запроса и ожидания ответа.
// Теперь прошлый результат лежит в localStorage и подхватывается сразу, как только известен ник;
// актуальность проверяется фоновой тихой сверкой (без окон и мерцания).
var _PRAVO_PROFILE_CACHE_KEY = 'pravo_profile_v1';
function _currentNick() {
    try { return window.App.$store.getters['player/nickName'] || ''; } catch(e) { return ''; }
}
function _cacheRead() {
    try { var raw = localStorage.getItem(_PRAVO_PROFILE_CACHE_KEY); return raw ? JSON.parse(raw) : null; } catch(e) { return null; }
}
function _cacheWrite(nick, rank) {
    try { if (nick) localStorage.setItem(_PRAVO_PROFILE_CACHE_KEY, JSON.stringify({ nick: nick, rank: rank || '', ts: Date.now() })); } catch(e) {}
}

// Аварийная очистка при (пере)загрузке скрипта: если предыдущий экземпляр оставил "залипший" стиль (например, скрипт был перезапущен посред...
try {
    var _leftoverStyle = document.getElementById('mvd-profile-styles');
    if (_leftoverStyle && _leftoverStyle.parentNode) {
        _leftoverStyle.parentNode.removeChild(_leftoverStyle);
    }
    var _leftoverOverlay = document.getElementById('mvd-profile-scan-overlay');
    if (_leftoverOverlay && _leftoverOverlay.parentNode) {
        _leftoverOverlay.parentNode.removeChild(_leftoverOverlay);
    }
} catch(e) {}

// ── Сохраняем оригиналы системных функций ──
var _origSetCursorStatus = window.setCursorStatus;
var _origSetDrawLabelStatus = window.setDrawLabelStatus;
var _patchesActive = false;
var _profileSdlsWrapper = null;
function applyCursorPatch() {
    _patchesActive = true;
    window.setCursorStatus = function(name, status, allowMovement) {
        if (_patchesActive && name === 'MainMenu') {
            try {
                if (typeof engine !== 'undefined' && engine.trigger) {
                    engine.trigger("SetCursorStatus", false, true);
                }
            } catch(e) {}
            return;
        }
        return _origSetCursorStatus.apply(this, arguments);
    };
    // Блокируем скрытие ников (setDrawLabelStatus(false)) пока грузим профиль.
    // MainMenu при открытии вызывает setCursorStatus → движок вызывает setDrawLabelStatus(false) →
    // ники над головами пропадают. Подменяем функцию: false — игнорируем, true — пропускаем как есть.
    _profileSdlsWrapper = function(status) {
        if (_patchesActive && !status) {
            console.log('[Profile] 🔒 setDrawLabelStatus(false) заблокировано — ники остаются видны');
            return;
        }
        return _origSetDrawLabelStatus && _origSetDrawLabelStatus.apply(this, arguments);
    };
    window.setDrawLabelStatus = _profileSdlsWrapper;
}
function restoreCursorPatch() {
    _patchesActive = false;
    window.setCursorStatus = _origSetCursorStatus;
    if (window.setDrawLabelStatus === _profileSdlsWrapper) window.setDrawLabelStatus = _origSetDrawLabelStatus;
    // Возвращаем ники только если сейчас не открыт интерфейс, который должен их скрывать (пауза, меню и т.д.)
    try {
        var _menuOpen = false;
        try {
            _menuOpen = !!(window.getInterfaceStatus &&
                (window.getInterfaceStatus('PauseMenu') || window.getInterfaceStatus('MainMenu')));
        } catch(e2) {}
        if (!_menuOpen && !(window._pravoShouldHideLabels && window._pravoShouldHideLabels())) {
            window.setDrawLabelStatus && window.setDrawLabelStatus(true);
        }
    } catch(e) {}
}

// ── Подмена опций интерфейса для корректной работы загрузки ──
var _origHideHud = null;
var _origHideChat = null;
function patchMainMenuOptions() {
    try {
        var mmComp = window.App && window.App.components && window.App.components.MainMenu;
        if (!mmComp || !mmComp.options) return;
        _origHideHud = mmComp.options.hideHud;
        _origHideChat = mmComp.options.hideChat;
        mmComp.options.hideHud = false;
        mmComp.options.hideChat = false;
    } catch(e) {}
}
function restoreMainMenuOptions() {
    try {
        var mmComp = window.App && window.App.components && window.App.components.MainMenu;
        if (!mmComp || !mmComp.options) return;
        if (_origHideHud !== null) mmComp.options.hideHud = _origHideHud;
        if (_origHideChat !== null) mmComp.options.hideChat = _origHideChat;
        _origHideHud = null;
        _origHideChat = null;
    } catch(e) {}
}

// Безопасное скрытие меню через ИНЛАЙН-СТИЛИ (не ломает Vue Transition) Почему инлайн, а не CSS-тег <style>? MainMenu.js использует Vue Tra...
// Используем MutationObserver вместо setInterval — он срабатывает в той же
// задаче сразу после добавления элемента в DOM, ДО перерисовки браузера.
// Это полностью исключает мерцание (setInterval с 50мс давал 0-50мс окно,
// за которое браузер успевал нарисовать кадр с видимым меню).
var _profileObserver = null;

function applyProfileStyles(skipHiding) {
    removeProfileStyles();
    if (skipHiding) return; // Меню уже открыто игроком — не трогаем его

    _profileObserver = new MutationObserver(function() {
        var el = document.querySelector('.main-menu');
        if (el) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            _profileObserver.disconnect();
            _profileObserver = null;
        }
    });
    // subtree:true — ловим вложенные добавления; childList:true — добавление узлов
    _profileObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function removeProfileStyles() {
    if (_profileObserver) {
        _profileObserver.disconnect();
        _profileObserver = null;
    }
    // ВАЖНО: инлайн-стили НЕ убираем намеренно!
    // closeInterface() удалит DOM-элемент вместе с ними.
    // Следующее openInterface() создаст чистый элемент без инлайн-стилей.
}

// ── Извлечение данных из профиля ──
function extractProfileData(mm) {
    try {
        var s = mm.statistics;
        if (!s) return null;
        var org  = s.organization || {};
        var info = s.info || {};

        // ── Заглушка MainMenu.js: до прихода данных с сервера
        // organization содержит mock-значения "Officer" / "Police departament".
        // Принимать их нельзя — ждём настоящий ответ сервера.
        if (org.rangName === 'Officer' || org.title === 'Police departament') {
            console.log('[Profile] ⏳ Пропускаем mock-данные (Officer / Police departament) — ждём сервер...');
            return null;
        }

        var realNick = null;
        try {
            realNick = window.App && window.App.$store && 
                       window.App.$store.getters['player/nickName'];
        } catch(e) {}
        return {
            orgRangName: org.rangName || null,
            nickname:    realNick || info.nickname || null,
            fetchedAt: Date.now()
        };
    } catch(e) {
        return null;
    }
}

// ── Основная функция: считывает ОДИН РАЗ, дальше возвращает сохранённые данные ──
function loadPlayerProfile(callback, force) {
    // Если профиль уже считан (даже без звания — игрок не в организации) — НЕ открываем повторно.
    // force=true — фоновая сверка: идём на сервер, даже если данные уже есть.
    if (!force && (window._pravoProfileChecked || (window._pravoFirstName && window._pravoLastName && window._pravoRank))) {
        console.log('[Profile] Данные уже загружены — использую сохранённые');
        if (callback) callback({
            nickname: window._pravoCallsign,
            orgRangName: window._pravoRank
        });
        return;
    }
    
    if (_fetching) {
        // Уже идёт загрузка — ждём завершения
        var waitPoll = setInterval(function() {
            if (!_fetching) {
                clearInterval(waitPoll);
                if (callback) callback({
                    nickname: window._pravoCallsign,
                    orgRangName: window._pravoRank
                });
            }
        }, 100);
        return;
    }
    
    _fetching = true;
    window._mvdProfileLoading = true; // блокируем патч вкладки пока читаем профиль
    console.log('[Profile] Загрузка данных персонажа (первый раз)...');

    // Сначала пробуем «тихо»: без открытия MainMenu вообще (нет мерцания и подвисания).
    // Если сервер не ответил — откатываемся на старый путь через открытие меню.
    silentReadProfile(function(data) {
        if (data && data.nickname && data.orgRangName) {
            applyProfileResult(data.nickname, data.orgRangName);
            console.log('[Profile] ✅ Тихое чтение: ' + window._pravoRank + ' ' + window._pravoFirstName + ' ' + window._pravoLastName);
            _fetching = false;
            window._mvdProfileLoading = false;
            if (callback) callback({ nickname: window._pravoCallsign, orgRangName: window._pravoRank });
            return;
        }
        if (data) { // ответ пришёл, но звания нет (не в организации) — запоминать нечего
            console.log('[Profile] Тихое чтение: звания нет');
            applyProfileResult(data.nickname, '');
            _fetching = false;
            window._mvdProfileLoading = false;
            if (callback) callback({ nickname: window._pravoCallsign, orgRangName: window._pravoRank });
            return;
        }
        if (force && window._pravoProfileChecked) { // фоновая сверка: данные из кэша уже есть — окно не открываем
            console.log('[Profile] Сверка не удалась — остаются данные из кэша');
            _fetching = false;
            window._mvdProfileLoading = false;
            if (callback) callback({ nickname: window._pravoCallsign, orgRangName: window._pravoRank });
            return;
        }
        console.warn('[Profile] Тихое чтение не удалось — открываю меню по-старому');
        readViaUI();
    });

    function readViaUI() {

    var _done = false;
    var _watchdog = null;

    // Если игрок уже сам открыл MainMenu (например, нажал M) — не трогаем
    // его открытие/закрытие вообще, просто читаем то, что уже на экране.
    var _wasAlreadyOpen = false;
    try { _wasAlreadyOpen = !!window.getInterfaceStatus('MainMenu'); } catch(e) {}

    // Единая точка выхода.
    function finishFlow(result) {
        if (_done) return;
        _done = true;
        if (_watchdog) { clearTimeout(_watchdog); _watchdog = null; }

        // Закрываем ТОЛЬКО если открывали сами — и обязательно уведомляем об этом сервер тем же событием, что уходит при нажатии ESC.
        if (!_wasAlreadyOpen) {
            try {
                // sendClientEventHandle минует проверку «открыт чат», из-за которой событие терялось
                // и сервер считал MainMenu открытым (MainMenu:Open → return false: /gps, M, /menu молча не работали)
                if (typeof window.sendClientEventHandle === 'function') {
                    window.sendClientEventHandle(0, "MainMenu_OnPlayerCloseInterface");
                } else if (typeof window.sendClientEvent === 'function') {
                    window.sendClientEvent(0, "MainMenu_OnPlayerCloseInterface");
                }
            } catch(e) {}
            try { window.closeInterface('MainMenu'); } catch(e) {}
        }

        restoreMainMenuOptions();
        restoreCursorPatch();
        removeProfileStyles();
        _fetching = false;
        window._mvdProfileLoading = false; // разблокируем патч вкладки
        if (callback) callback(result);
    }

    // ── Аварийный предохранитель: что бы ни пошло не так дальше
    // (подвисший поллинг, ошибка в чужом коде, перерендер интерфейса),
    // авточтение не может провисеть дольше 8 секунд. ──
    _watchdog = setTimeout(function() {
        console.warn('[Profile] Watchdog — принудительно завершаю чтение профиля');
        finishFlow({
            nickname: window._pravoCallsign || '',
            orgRangName: window._pravoRank || ''
        });
    }, 8000);

    patchMainMenuOptions();
    applyCursorPatch();
    applyProfileStyles(_wasAlreadyOpen);

    if (!_wasAlreadyOpen) {
        try {
            window.openInterface('MainMenu');
        } catch(e) {
            console.error('[Profile] Ошибка открытия профиля:', e);
            finishFlow(null);
            return;
        }
    }

    setTimeout(function() {
        if (_done) return; // watchdog уже всё снял — дальше не лезем
        var mm = window.interface('MainMenu');
        if (!mm) {
            console.error('[Profile] Профиль не найден');
            finishFlow(null);
            return;
        }
        try {
            if (typeof mm.selectTab === 'function') mm.selectTab('Statistics');
        } catch(e) {}

        var attempts = 0;
        var maxAttempts = 30;
        // Стабилизация: не принимаем данные по первому же непустому результату — сервер может сперва прислать заглушку (например, звание по умолчан...
        var _lastKey = null;
        var _stableCount = 0;
        var poll = setInterval(function() {
            if (_done) { clearInterval(poll); return; }
            attempts++;
            var stats = extractProfileData(mm);
            var isReal = stats && stats.nickname && stats.orgRangName;

            if (isReal) {
                var key = stats.nickname + '|' + stats.orgRangName;
                if (key === _lastKey) {
                    _stableCount++;
                } else {
                    _lastKey = key;
                    _stableCount = 1;
                }
            } else {
                _lastKey = null;
                _stableCount = 0;
            }

            if ((isReal && _stableCount >= 2) || attempts >= maxAttempts) {
                clearInterval(poll);

                if (stats && isReal) {
                    console.log('[Profile] Данные успешно загружены:', stats);

                    // Сохраняем в window НАВСЕГДА
                    window._pravoCallsign = stats.nickname || '';
                    window._pravoRank = stats.orgRangName || '';

                    // Парсим ник на Имя и Фамилию
                    var nickParts = (stats.nickname || '').split(/[_\s]+/);
                    window._pravoFirstName = nickParts[0] || '';
                    window._pravoLastName = nickParts[1] || '';

                    console.log('[Profile] Запомнено: ' + window._pravoRank + ' ' + window._pravoFirstName + ' ' + window._pravoLastName);
                    window._pravoProfileChecked = true;
                    _cacheWrite(window._pravoCallsign, window._pravoRank);
                } else {
                    console.warn('[Profile] Таймаут — данные не получены');
                }

                setTimeout(function() {
                    finishFlow({
                        nickname: window._pravoCallsign,
                        orgRangName: window._pravoRank
                    });
                }, 150);
            }
        }, 100); // ↓ 200→100ms: быстрее считываем данные
    }, 250);  // ↓ 600→250ms: Vue успевает примонтироваться, но не ждём лишнего
    } // конец readViaUI
}

function applyProfileResult(nick, rank, fromCache) {
    window._pravoProfileChecked = true;
    if (!fromCache) _cacheWrite(nick, rank);
    window._pravoCallsign = nick || '';
    window._pravoRank = rank || '';
    var nickParts = (nick || '').split(/[_\s]+/);
    window._pravoFirstName = nickParts[0] || '';
    window._pravoLastName = nickParts[1] || '';
}

// ── ТИХОЕ чтение профиля ─────────────────────────────────────────────────────
// Сервер на событие MainMenu_OnPlayerChangeTab(1) шлёт статистику строкой
//   interface('MainMenu').onServerResponse(0, '[ник, статус, ..., [ранг, звание, орг.]...]')
// Окно для этого открывать не нужно: на время ответа подставляем вместо окна «приёмник»,
// забираем ник и звание и тут же шлём серверу MainMenu_OnPlayerCloseInterface.
// Индексы как в MainMenu.js (updateMainStats): [0] — ник, [9] — [rang, rangName, title].
function silentReadProfile(cb) {
    var origInterface = window.interface;
    var alreadyOpen = false;
    try { alreadyOpen = !!window.getInterfaceStatus('MainMenu'); } catch(e) {}
    if (alreadyOpen || typeof origInterface !== 'function' || typeof window.sendClientEventHandle !== 'function') {
        cb(null); // меню уже открыто игроком / нет нужных функций — обычный путь
        return;
    }

    var settled = false;
    var timer = null;
    var EVT = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC) || 0;

    function finish(result) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (window.interface === wrapper) window.interface = origInterface;
        // Сообщаем серверу, что «окно закрыто», иначе MainMenu:Open (M, /menu, /gps) будет игнорироваться
        try { window.sendClientEventHandle(EVT, 'MainMenu_OnPlayerCloseInterface'); } catch(e) {}
        cb(result);
    }

    function onResponse(type, json) {
        if (Number(type) !== 0) return; // 0 = UPDATE_MAIN_STATS
        try {
            var arr = typeof json === 'string' ? JSON.parse(json) : json;
            var realNick = null;
            try { realNick = window.App.$store.getters['player/nickName']; } catch(e) {}
            var org = Array.isArray(arr[9]) ? arr[9] : [];
            finish({ nickname: realNick || arr[0] || '', orgRangName: org[1] || '' });
        } catch(e) {
            finish(null);
        }
    }

    var sink = new Proxy({}, {
        get: function(_, prop) {
            if (typeof prop === 'symbol') return undefined;
            if (prop === 'onServerResponse') return onResponse;
            return function() {};
        }
    });
    var wrapper = function(name) {
        var r = origInterface.apply(this, arguments);
        if (!r && name === 'MainMenu' && !settled) return sink;
        return r;
    };

    window.interface = wrapper;
    timer = setTimeout(function() { finish(null); }, 2500);
    try {
        window.sendClientEventHandle(EVT, 'MainMenu_OnPlayerChangeTab', 1); // 1 = «Персонаж»
    } catch(e) {
        finish(null);
    }
}

// ── Команда /mmenu для принудительного обновления данных ──
function waitForApp(cb, attempts) {
    attempts = attempts || 0;
    if (window.App && window.interface) { cb(); }
    else if (attempts < 100) { setTimeout(function() { waitForApp(cb, attempts + 1); }, 200); }
}
waitForApp(function() {
    var _origSendChatInput = window.sendChatInput;
    window.sendChatInput = function(cmd) {
        if (typeof cmd === 'string') {
            var trimmed = cmd.trim().toLowerCase();
            if (/^\/tpos(\s|$)/.test(trimmed)) {
                try { window.AhkNotify && window.AhkNotify.tpos(cmd.trim().split(/\s+/).slice(1)); } catch (e) {}
                return;
            }
            if (trimmed === '/mmenu') {
                // Принудительный сброс — перечитать данные
                window._pravoFirstName = null;
                window._pravoLastName = null;
                window._pravoRank = null;
                window._pravoCallsign = null;
                window._pravoProfileChecked = false;
                loadPlayerProfile(function(data) {
                    if (data) {
                        try {
                            var sn = window.AhkNotify;
                            if (sn && typeof sn.add === 'function') {
                                sn.add('[1, "Профиль", "Данные обновлены", "00CC44", 3000]');
                            }
                        } catch(e) {}
                    }
                });
                return;
            }
        }
        return _origSendChatInput.apply(this, arguments);
    };
    console.log('[Profile] Загрузчик профиля готов. Команда: /mmenu (обновить данные)');

    // ── Фоновая предзагрузка профиля при старте ──────────────────────────────
    // Запускаем loadPlayerProfile сразу после готовности App — невидимо для
    // игрока — чтобы к первому /dahk данные уже лежали в window._pravoRank /
    // _mvdFirstName / _mvdLastName и MvdMenu открывалось мгновенно.
    function _pravoWaitConnected(cb, n) {
        var ok = false;
        try { ok = !!window.App.$store.getters['player/isPlayerConnected']; } catch(e) {}
        // Есть кэш — спешить некуда (данные уже применены); нет кэша — стартуем быстрее
        if (ok) { setTimeout(cb, window._pravoProfileChecked ? 1500 : 600); return; }
        if ((n || 0) < 600) setTimeout(function() { _pravoWaitConnected(cb, (n || 0) + 1); }, 1000);
    }

    // ── Мгновенная подгрузка из кэша, как только стал известен ник ───────────
    (function _pravoHydrateProfile(n) {
        if (window._pravoProfileChecked) return;
        var nick = _currentNick();
        if (nick) {
            var c = _cacheRead();
            if (c && c.nick === nick) {
                applyProfileResult(nick, c.rank, true);
                console.log('[Profile] ⚡ Профиль из кэша: ' + (c.rank || 'без звания') + ' ' + nick);
            }
            return;
        }
        if ((n || 0) < 300) setTimeout(function() { _pravoHydrateProfile((n || 0) + 1); }, 100);
    })(0);

    _pravoWaitConnected(function() {
        var _hadCache = !!window._pravoProfileChecked;
        var _prevRank = window._pravoRank || '';
        function _hassleShow() {
            // Hassle (мобилка): сразу показываем Interaction, не дожидаясь первого открытия меню
            if (window.App && window.App.isMobile) {
                setTimeout(function() {
                    _pravoUpdateHassleInteraction(-1);
                    console.log('[PRAVO] 📱 Hassle Interaction показан при старте');
                }, 500);
            }
        }
        if (_hadCache) _hassleShow();
        console.log('[Profile] 🔄 Фоновая ' + (_hadCache ? 'сверка' : 'предзагрузка') + ' профиля после входа в игру...');
        loadPlayerProfile(function(data) {
            if (data && data.orgRangName) {
                console.log('[Profile] ✅ Профиль актуален: ' + data.orgRangName + ' ' + (window._pravoFirstName||'') + ' ' + (window._pravoLastName||''));
                if (!_hadCache || (window._pravoRank || '') !== _prevRank) _hassleShow();
            } else if (!_hadCache) {
                console.warn('[Profile] ⚠️ Предзагрузка: данные не получены — при первом /dahk будет обычная загрузка');
            }
        }, true);
    });
});

// ── Пассивный сбор звания: когда сервер сам открывает MainMenu (M, /menu), в params уже лежит ──
// статистика персонажа [0, вкладка, json] (тип 0 = UPDATE_MAIN_STATS, [9] = [ранг, звание, орг.]).
// Берём оттуда ник и звание бесплатно: без запросов, окон и ожидания; заодно обновляется кэш.
window._pravoHarvestMainMenuParams = function(params) {
    try {
        if (!params || _fetching) return;
        var p = typeof params === 'string' ? JSON.parse(params.replace(/\n/, '\\n')) : params;
        if (!Array.isArray(p) || Number(p[0]) !== 0 || p[2] === undefined || p[2] === null) return;
        var arr = typeof p[2] === 'string' ? JSON.parse(p[2]) : p[2];
        if (!Array.isArray(arr)) return;
        var nick = _currentNick() || arr[0] || '';
        if (!nick) return;
        var org = Array.isArray(arr[9]) ? arr[9] : [];
        var rank = org[1] || '';
        var prev = window._pravoRank || '';
        applyProfileResult(nick, rank);
        console.log('[Profile] 🔁 Звание обновлено из открытия меню: ' + (rank || 'без звания'));
        if (rank !== prev && window.App && window.App.isMobile && typeof _pravoUpdateHassleInteraction === 'function') {
            setTimeout(function() { try { _pravoUpdateHassleInteraction(-1); } catch(e) {} }, 300);
        }
    } catch(e) {}
};

window._pravoLoadPlayerProfile = loadPlayerProfile;
})();
// ==================== END ЗАГРУЗЧИК ПРОФИЛЯ ====================

// ==================== ПАТЧ: MainMenu открывается сразу на «Персонаж» ====================
// Когда игрок нажимает M (или любой другой код открывает MainMenu напрямую),
// автоматически переключаем на вкладку Statistics («Персонаж»).
// Пока работает loadPlayerProfile (_mvdProfileLoading = true) — патч пассивен,
// чтобы не мешать невидимому считыванию данных.
(function() {
'use strict';
// Открытия с сервера (MainMenu:Open → SHOW_INTERFACE) приходят с массивом [тип_данных:число, вкладка, json]
// и уже содержат нужную вкладку: M и /menu сервер открывает на «Персонаж», /gps — на «Карту», J — на «Задания».
// Переключаем ТОЛЬКО прямые клиентские открытия без вкладки (params пуст или ['not_from_server', 0, ...]).
function _pravoIsBareClientOpen(p) {
    try {
        if (p === undefined || p === null || p === '') return true;
        if (typeof p === 'string') p = JSON.parse(p.replace(/\n/, '\\n'));
        return Array.isArray(p) && p[0] === 'not_from_server' && Number(p[1]) === 0;
    } catch(e) { return false; }
}
function applyMainMenuTabPatch() {
    var _origOI = window.openInterface;
    window.openInterface = function(name, params) {
        if (name === 'MainMenu' && typeof window._pravoHarvestMainMenuParams === 'function') {
            window._pravoHarvestMainMenuParams(params);
        }
        var result = _origOI.apply(this, arguments);
        if (name === 'MainMenu' && !window._mvdProfileLoading && _pravoIsBareClientOpen(params)) {
            // Небольшая задержка: Vue-компонент должен смонтироваться
            setTimeout(function() {
                try {
                    var mm = window.interface && window.interface('MainMenu');
                    if (mm && typeof mm.selectTab === 'function') {
                        mm.selectTab('Statistics');
                    }
                } catch(e) {}
            }, 80);
        }
        return result;
    };
    console.log('[PRAVO] Патч MainMenu→Персонаж активен');
}

// Ждём готовности App (openInterface и window.interface могут появиться позже)
(function tryApply(n) {
    if (window.openInterface && window.interface) {
        applyMainMenuTabPatch();
    } else if (n < 100) {
        setTimeout(function() { tryApply(n + 1); }, 200);
    }
})(0);
})();
// ==================== END ПАТЧ MainMenu→Персонаж ====================

// /are и /are_s перенесены в fkonst.js
// ── КОНЕЦ БЛОКА ПРОВЕРКИ НИКА ─────────────────────────────────

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║                                                                          ║
// ║          ⬇  НАСТРОЙКА SideMenu / СТРОЙ  —  РЕДАКТИРУЙ ЗДЕСЬ  ⬇         ║
// ║                                                                          ║
// ╚══════════════════════════════════════════════════════════════════════════╝

// ── Команда для открытия / закрытия меню ─────────────────────────────────────
//    Поменяй строку ниже, если хочешь другую команду.
var STROI_COMMAND = '/stroi';

// ── Пункты меню и сообщение, которое ПЕЧАТАЕТСЯ В ЧАТ при выборе ─────────────
//    • id      — уникальное имя (латиница, без пробелов)
//    • title   — текст пункта в меню
//    • message — что будет напечатано в чат (посимвольно, как живой набор)
//
//    Добавляй строки, удаляй, меняй title/message — остальное подхватится само.
window._stroiMenuItems = [
    {
        id: 'lecture',
        title: 'Лекция',
        // subItems открывают второй экран в SideMenu.
        // ESC на нём возвращает назад, как в оригинальном Window/Modal.
        // Каждый пункт имеет messages[] — массив /s-команд, отправляемых
        // последовательно с паузой 4 с между ними (см. sendSequentialMessages в SideMenu.js).
        subItems: [
            {
                id: 'lecture_1',
                title: '1. Заключённые',
                messages: [
                    '/s Доброго времени суток, тема лекции, общие положения о заключённых.',
                    '/s Обыскивайте камеры на запрещённые предметы. При бунте, наручники и карцер. При групповом, подмога и дубинки.',
                    '/s Выводите заключённых на улицу, кухню, цех и прачечную. Навещайте карцер.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_2',
                title: '2. Субординация',
                messages: [
                    '/s Доброго времени суток, тема лекции, субординация.',
                    '/s К старшим по званию "Товарищ [звание]", ко всем сослуживцам на "Вы". Нарушение устава, глава 4 пункт 1.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_3',
                title: '3. Поведение в строю',
                messages: [
                    '/s Доброго времени суток, тема лекции, поведение в строю.',
                    '/s В строю запрещено разговаривать, выходить, пользоваться телефоном и доставать оружие.',
                    '/s Есть вопрос, говорите "Разрешите обратиться". Глава 6 устава. Лекция окончена.'
                ]
            },
            {
                id: 'lecture_4',
                title: '4. Служебный транспорт',
                messages: [
                    '/s Доброго времени суток, тема лекции, служебный транспорт.',
                    '/s Паркуйтесь только на парковке по ПДД. Блокировать ворота запрещено. У ворот зоны парковаться только в крайних случаях.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_5',
                title: '5. Несение службы',
                messages: [
                    '/s Доброго времени суток, слушайте внимательно.',
                    '/s Доклады каждые 10 минут. Пост покидать только с разрешения. Транспорт и оружие только с разрешения. Стрелять по гражданам запрещено.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_6',
                title: '6. Рация',
                messages: [
                    '/s Доброго времени суток, тема лекции, рация.',
                    '/s Рация это средство связи для докладов. Запрещены оскорбления, мат и бессмысленные сообщения. За нарушение выговор.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_7',
                title: '7. КПП с гражданскими',
                messages: [
                    '/s Доброго времени суток, тема лекции, поведение на КПП.',
                    '/s Приветствуйте гостя, уберите оружие и спросите цель визита. Не допускайте конфликтов.',
                    '/s Если гражданин нарушает, попросите отойти на 30 метров. Не подчиняется, досчитайте до 10 и применяйте силу. Бить и стрелять без причины, увольнение и ЧС ПРАВО.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_8',
                title: '8. Тренировка',
                messages: [
                    '/s Доброго времени суток, тема лекции, поведение на тренировке.',
                    '/s Слушайтесь старших, оружие по приказу, в строю молчать. Проводит тренировку сотрудник от звания Инспектор и выше.',
                    '/s Устали, подойдите к организатору. Сон в строю, выговор. Лекция окончена.'
                ]
            }
        ]
    },
    // { id: 'training', title: 'Тренировка',   message: 'Сейчас пройдет тренировка'  },
    // { id: 'special',  title: 'Спец задания', message: 'Сейчас пройдут спец задания' },
    // Примеры — раскомментируй или добавь свои:
    // { id: 'briefing', title: 'Инструктаж',   message: 'Начинается инструктаж'},
    // { id: 'checkout', title: 'Проверка',      message: 'Проводится проверка личного состава'},
];

// ── Регистрация команды (не трогай) ──────────────────────────────────────────
;(function(){
    var _prev = window.sendChatInput;
    window.sendChatInput = function(text){
        if(typeof text === 'string' && text.trim().toLowerCase() === STROI_COMMAND.toLowerCase()){
            if(window.getInterfaceStatus('SideMenu')){
                var comp = window.interface('SideMenu');
                if(comp) comp.close();
            } else {
                window.openInterface('SideMenu');
            }
            return;
        }
        return _prev && _prev(text);
    };
    sendChatInput = window.sendChatInput;
    console.log('[STROI] Команда ' + STROI_COMMAND + ' зарегистрирована. Пунктов меню: ' + window._stroiMenuItems.length);
})();

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║          ⬆  КОНЕЦ НАСТРОЙКИ SideMenu  ⬆                                ║
// ╚══════════════════════════════════════════════════════════════════════════╝



// ==================== DRAG ENGINE (общий для всех drag-модулей) ====================
// Один набор обработчиков mouse/touch/click на document (capture-фаза).
// Каждый модуль ниже регистрирует «зону» через _pravoDrag.add({...}):
//   find(target)          → { el, key } | null — что тащим за этот target
//   save(el, key)         — вызывается при отпускании (запомнить позицию)
//   tap: true             — (мобилка) одиночный тап по зоне центрирует элемент
//   absolute / info / clamp — необязательно: своя математика (по умолчанию —
//                           позиционирование по offsetParent и границы экрана)
// PC (Radmir): мышь. Hassle (App.isMobile): тач + тап.
var _pravoDrag = window._pravoDrag || (window._pravoDrag = (function () {
    var zones = [], drag = null, touchMoved = false;

    function isMobile() { return !!(window.App && window.App.isMobile); }
    function leaving(el) { return String(el.className || '').indexOf('leave-active') !== -1; }

    // Переводим элемент в absolute, сохраняя видимую позицию (сбрасываем transform)
    function absolute(el) {
        if (el.style.position === 'absolute' && el.style.left !== '' && el.style.top !== '') return;
        var r = el.getBoundingClientRect();
        var p = (el.offsetParent || document.body).getBoundingClientRect();
        el.style.position = 'absolute';
        el.style.margin = '0';
        el.style.transform = 'none';
        el.style.left = (r.left - p.left) + 'px';
        el.style.top = (r.top - p.top) + 'px';
    }

    // Границы экрана
    function clamp(el, left, top) {
        var w = el.offsetWidth || el.getBoundingClientRect().width;
        var h = el.offsetHeight || el.getBoundingClientRect().height;
        return {
            left: Math.max(0, Math.min(left, window.innerWidth - w)),
            top: Math.max(0, Math.min(top, window.innerHeight - h))
        };
    }

    // Применяет сохранённую позицию один раз на элемент (mark хранится в атрибуте,
    // при пересоздании DOM атрибут пропадает и позиция применится заново)
    function place(el, pos, attr, mark) {
        if (el.getAttribute(attr) === mark) return;
        if (!el.offsetWidth && !el.offsetHeight) return; // ещё не в DOM
        if (pos) {
            var c = clamp(el, parseFloat(pos.left) || 0, parseFloat(pos.top) || 0);
            el.style.position = 'absolute';
            el.style.margin = '0';
            el.style.transform = 'none';
            el.style.left = c.left + 'px';
            el.style.top = c.top + 'px';
        }
        el.setAttribute(attr, mark);
    }

    function find(target) {
        if (!target || !target.closest) return null;
        for (var i = 0; i < zones.length; i++) {
            var f = zones[i].find(target);
            if (f) { f.zone = zones[i]; return f; }
        }
        return null;
    }

    function begin(e, pt) {
        var f = find(pt.target);
        if (!f) return;
        var z = f.zone;
        (z.absolute || absolute)(f.el);
        drag = {
            zone: z, el: f.el, key: f.key,
            info: z.info ? z.info(f.el) : null,
            sx: pt.clientX, sy: pt.clientY,
            sl: parseFloat(f.el.style.left) || 0,
            st: parseFloat(f.el.style.top) || 0
        };
        document.body.style.userSelect = 'none';
        e.preventDefault();
        e.stopPropagation();
    }

    function move(e, pt) {
        var d = drag, i = d.info;
        var c = (d.zone.clamp || clamp)(
            d.el,
            d.sl + (pt.clientX - d.sx) / (i ? i.sx : 1),
            d.st + (pt.clientY - d.sy) / (i ? i.sy : 1),
            i
        );
        d.el.style.left = c.left + 'px';
        d.el.style.top = c.top + 'px';
        e.preventDefault();
    }

    function end() {
        if (!drag) return;
        var d = drag;
        drag = null;
        d.zone.save(d.el, d.key);
        document.body.style.userSelect = '';
    }

    // Мышь (PC)
    document.addEventListener('mousedown', function (e) {
        if (isMobile() || e.button !== 0) return;
        begin(e, e);
    }, true);
    document.addEventListener('mousemove', function (e) {
        if (isMobile() || !drag) return;
        move(e, e);
    }, true);
    document.addEventListener('mouseup', function () {
        if (!isMobile()) end();
    }, true);

    // Тач (мобилка): passive:false обязателен для preventDefault()
    document.addEventListener('touchstart', function (e) {
        if (!isMobile()) return;
        touchMoved = false;
        if (e.touches[0]) begin(e, e.touches[0]);
    }, { capture: true, passive: false });
    document.addEventListener('touchmove', function (e) {
        if (!isMobile()) return;
        touchMoved = true; // палец двигался → это drag, не тап
        if (drag && e.touches[0]) move(e, e.touches[0]);
    }, { capture: true, passive: false });
    document.addEventListener('touchend', function () {
        if (isMobile()) end();
    }, { capture: true, passive: true });

    // Тап (мобилка): одиночный тап по зоне с tap:true центрирует элемент
    document.addEventListener('click', function (e) {
        if (!isMobile() || touchMoved) return;
        var f = find(e.target);
        if (!f || !f.zone.tap) return;
        var el = f.el;
        absolute(el);
        el.style.left = Math.max(0, Math.round((window.innerWidth - (el.offsetWidth || 0)) / 2)) + 'px';
        el.style.top = Math.max(0, Math.round((window.innerHeight - (el.offsetHeight || 0)) / 2)) + 'px';
        f.zone.save(el, f.key);
    }, true);

    return {
        add: function (z) { zones.push(z); },
        cancel: function () { drag = null; },
        isMobile: isMobile, leaving: leaving, place: place
    };
})());
// ==================== END DRAG ENGINE ====================

// ==================== WINDOW/MODAL: CURSOR / HIDE / DRAG v5 ====================
// Скрытие курсора (короткий Alt), скрытие диалога (Alt удержание >=500 мс)
// и перетаскивание за заголовок — для серверных диалогов 666–677, 695–696,
// отрисовываемых Window.js / Modal.js. Window.js и Modal.js не трогаем.
//
// Исправлено:
//   • курсор скрывается реально, потому что гасятся настоящие имена Window0/Window1/...
//   • скрытие диалога мгновенное, включая кнопки ControlsContaineredButton;
//   • drag работает через делегирование и переживает замену DOM после переходов;
//   • позиция 677 и 667 общая, так как это один тип меню;
//   • при пагинации / переходах позиция восстанавливается корректно.
;(function () {
'use strict';

// Защита от двойного подключения
if (window.__pravoWindowModalV5) return;
window.__pravoWindowModalV5 = true;

var CURSOR_NAME = 'Window';
var ALT_HOLD_MS = 500;
var STYLE_ID = 'pravo-window-modal-v5-style';

var _active = false;
var _menuHidden = false;
var _altHoldTimer = null;
var _altHoldFired = false;
var _blurredInput = null;
var _cursorVisible = true;
var _hiddenCursorNames = [];

var _currentDialogId = null;
var _currentDialogStyle = null;
var _currentCursorName = null;

var _savedPositions = {};

var _prevOnKeyDown = null;
var _prevOnKeyUp = null;

var _pollTimer = null;

// Сброс сохранённых позиций
window._pravoResetDialogPositions = function () {
    _savedPositions = {};
    console.log('[PRAVO] Позиции диалогов сброшены');
};

function _isOurDialog(id) {
    return (id >= 666 && id <= 679) || id === 695 || id === 696;
}

// ── CSS: мгновенное скрытие диалога ───────────────────────────────────────
function _injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
        '.pravo-dialog-hidden,',
        '.pravo-dialog-hidden *,',
        '.pravo-dialog-hidden *::before,',
        '.pravo-dialog-hidden *::after{',
        '  display:none !important;',
        '  visibility:hidden !important;',
        '  opacity:0 !important;',
        '  pointer-events:none !important;',
        '  transition:none !important;',
        '  animation:none !important;',
        '}',

        '.dialog-surface.window .dialog__header{',
        '  align-self:stretch;',
        '  user-select:none !important;',
        '  cursor:grab;',
        '}',

        '.dialog-surface.window .dialog__header:active{',
        '  cursor:grabbing;',
        '}'
    ].join('\n');

    document.head.appendChild(st);
}

// ── Ключ позиции ─────────────────────────────────────────────────────────
// 667 и 677 используют одну позицию, потому что это один тип меню.
// 678 и 679 — диалоги выдачи лицензий, у каждого своя отдельная позиция,
// не связанная с остальными АХК-диалогами.
function _getPositionKey() {
    var groups = {
        667: 'pravo-list-menu',
        677: 'pravo-list-menu',

        666: 'pravo-select',
        668: 'pravo-input',

        678: 'givelic-id-input',   // ввод ID игрока — своя позиция
        679: 'givelic-type-list',  // выбор типа лицензии — своя позиция

        695: 'scc-period',
        696: 'scc-table'
    };

    if (_currentDialogId !== null && groups[_currentDialogId]) {
        return groups[_currentDialogId];
    }

    if (_currentDialogStyle !== null) {
        return 'dialog-style-' + _currentDialogStyle;
    }

    return 'dialog-' + _currentDialogId;
}

// ── Получаем реальные имена курсоров из index.js ─────────────────────────
// index.js открывает диалоговый курсор как Window0, Window1, Window2 и т.д.
// Поэтому нужно гасить именно их, а не абстрактный "Window".
function _getWindowCursorNames() {
    var names = [];

    if (_currentCursorName) {
        names.push(_currentCursorName);
    }

    try {
        if (window.App && Array.isArray(window.App.dialogsQueue)) {
            window.App.dialogsQueue.forEach(function (q) {
                var idx = Array.isArray(q) ? q[0] : q;
                if (idx !== undefined && idx !== null) {
                    names.push('Window' + idx);
                }
            });
        }
    } catch (e) {}

    try {
        if (window.App && window.App.components) {
            Object.keys(window.App.components).forEach(function (key) {
                if (!/^Window\d+$/.test(key)) return;

                var comp = window.App.components[key];
                if (comp && comp.open && comp.open.status) {
                    names.push(key);
                }
            });
        }
    } catch (e) {}

    // Убираем дубли
    return names.filter(function (name, index) {
        return names.indexOf(name) === index;
    });
}

// ── Скрытие / показ курсора ────────────────────────────────────────────────
function hideCursor() {
    if (!_cursorVisible) return;

    _cursorVisible = false;

    var wrapper = _getActiveWrapper();
    var ae = document.activeElement;

    if (
        ae &&
        wrapper &&
        wrapper.contains(ae) &&
        (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')
    ) {
        _blurredInput = ae;
        ae.blur();
    } else {
        _blurredInput = null;
    }

    var names = _getWindowCursorNames();
    _hiddenCursorNames = names.slice();

    if (typeof window.setCursorStatus === 'function') {
        names.forEach(function (name) {
            try {
                window.setCursorStatus(name, false);
            } catch (e) {}
        });

        // Старое служебное имя — на всякий случай тоже гасим
        try {
            window.setCursorStatus(CURSOR_NAME, false);
        } catch (e) {}
    }
}

function showCursor() {
    if (_cursorVisible) return;

    _cursorVisible = true;

    var names = _getWindowCursorNames();

    if (!names.length && _hiddenCursorNames.length) {
        names = _hiddenCursorNames;
    }

    if (typeof window.setCursorStatus === 'function') {
        names.forEach(function (name) {
            try {
                window.setCursorStatus(name, true);
            } catch (e) {}
        });
    }

    _hiddenCursorNames = [];

    if (
        !(window.App && window.App.developmentMode) &&
        typeof window.setDrawLabelStatus === 'function' &&
        !(window._pravoShouldHideLabels && window._pravoShouldHideLabels())
    ) {
        window.setDrawLabelStatus(true);
    }

    var el = _blurredInput;
    _blurredInput = null;

    if (el && el.isConnected) {
        setTimeout(function () {
            if (el.isConnected) el.focus();
        }, 0);
    }
}

// ── DOM-хелперы ───────────────────────────────────────────────────────────
function _getRoots() {
    var roots = [];
    var wrappers = document.querySelectorAll('.dialog-surface.window');

    Array.prototype.forEach.call(wrappers, function (w) {
        if (!w.isConnected) return;
        if (!w.closest || !w.closest('.window')) return;

        var root = w.closest('.iface-centered') || w;

        if (roots.indexOf(root) === -1) {
            roots.push(root);
        }
    });

    return roots;
}

function _getActiveWrapper() {
    var all = Array.prototype.slice.call(document.querySelectorAll('.dialog-surface.window'));
    var i, w;

    // Сначала ищем живой wrapper, который не находится в leave-анимации
    for (i = all.length - 1; i >= 0; i--) {
        w = all[i];

        if (!w.isConnected) continue;
        if (!w.closest || !w.closest('.window')) continue;
        if (w.closest('.dialog-window-leave-active')) continue;

        if (w.querySelector('.dialog__header')) {
            return w;
        }
    }

    // Fallback: любой живой Window-wrapper
    for (i = all.length - 1; i >= 0; i--) {
        w = all[i];

        if (!w.isConnected) continue;
        if (!w.closest || !w.closest('.window')) continue;

        if (w.querySelector('.dialog__header')) {
            return w;
        }
    }

    return null;
}

// ── Позиция ───────────────────────────────────────────────────────────────
function _applySavedPosition() {
    if (!_active || _currentDialogId === null) return;

    var w = _getActiveWrapper();
    if (!w) return;

    // mark включает и группу, и текущий ID, чтобы при смене диалога внутри
    // одной группы позиция всё равно повторно применялась.
    var key = _getPositionKey();
    _pravoDrag.place(w, _savedPositions[key], 'data-pravo-pos', 'pravo-pos-' + key + '-' + _currentDialogId);
}

// ── Скрытие / показ диалога ───────────────────────────────────────────────
function _syncHidden() {
    if (!_active) return;

    var roots = _getRoots();

    Array.prototype.forEach.call(roots, function (root) {
        if (_menuHidden) {
            root.classList.add('pravo-dialog-hidden');
        } else {
            root.classList.remove('pravo-dialog-hidden');
        }
    });
}

function _updateUi() {
    if (!_active) return;
    _applySavedPosition();
    _syncHidden();
}

function _startPoll() {
    if (_pollTimer) return;

    _pollTimer = setInterval(_updateUi, 100);
    _updateUi();
}

function _stopPoll() {
    if (_pollTimer) {
        clearInterval(_pollTimer);
        _pollTimer = null;
    }
}

function _setHidden(state) {
    if (_menuHidden === state) return;

    _menuHidden = state;

    _injectStyles();
    _syncHidden();

    if (state) {
        hideCursor();
    } else {
        showCursor();
    }
}

// ── Drag ──────────────────────────────────────────────────────────────────
// Логика перетаскивания/тапа — в общем _pravoDrag. Здесь только: что считается
// заголовком нашего диалога и куда сохранять позицию.
_pravoDrag.add({
    tap: true,
    find: function (t) {
        if (!_active || _menuHidden) return null;
        var title = t.closest('.dialog__header');
        if (!title) return null;
        var w = title.closest('.dialog-surface.window');
        if (!w || !w.isConnected || !w.closest('.window') || w.closest('.dialog-window-leave-active')) return null;
        return { el: w };
    },
    save: function (w) {
        if (_currentDialogId === null) return;
        _savedPositions[_getPositionKey()] = { left: w.style.left, top: w.style.top };
    }
});

// ── Подключение / отключение ───────────────────────────────────────────────
function _attach() {
    if (_active) return;

    _active = true;
    _menuHidden = false;
    _altHoldFired = false;
    _blurredInput = null;
    _cursorVisible = true;
    _hiddenCursorNames = [];

    _injectStyles();

    if (
        !(window.App && window.App.developmentMode) &&
        typeof window.setDrawLabelStatus === 'function' &&
        !(window._pravoShouldHideLabels && window._pravoShouldHideLabels())
    ) {
        window.setDrawLabelStatus(true);
    }

    _prevOnKeyDown = window.onKeyDown;
    _prevOnKeyUp = window.onKeyUp;

    window.onKeyDown = function (e) {
        if (e === window.KEY_CODE_ALT) {
            if (!_altHoldTimer && !_altHoldFired) {
                _altHoldTimer = setTimeout(function () {
                    _altHoldTimer = null;
                    _altHoldFired = true;
                    _setHidden(!_menuHidden);
                }, ALT_HOLD_MS);
            }
            return;
        }

        if (typeof _prevOnKeyDown === 'function') {
            return _prevOnKeyDown(e);
        }
    };

    window.onKeyUp = function (e) {
        if (e === window.KEY_CODE_ALT) {
            if (_altHoldTimer) {
                clearTimeout(_altHoldTimer);
                _altHoldTimer = null;

                if (!_menuHidden) {
                    if (_cursorVisible) {
                        hideCursor();
                    } else {
                        showCursor();
                    }
                }
            }

            _altHoldFired = false;
            return;
        }

        if (typeof _prevOnKeyUp === 'function') {
            return _prevOnKeyUp(e);
        }
    };

    _startPoll();
}

function _detach() {
    if (!_active) return;

    _active = false;

    if (_altHoldTimer) {
        clearTimeout(_altHoldTimer);
        _altHoldTimer = null;
    }

    window.onKeyDown = _prevOnKeyDown;
    window.onKeyUp = _prevOnKeyUp;

    _prevOnKeyDown = null;
    _prevOnKeyUp = null;

    _stopPoll();

    _pravoDrag.cancel();
    _menuHidden = false;
    _blurredInput = null;
    _cursorVisible = true;
    _hiddenCursorNames = [];
    _currentCursorName = null;

    // Страховка: снимаем класс скрытия, если DOM ещё жив
    Array.prototype.forEach.call(
        document.querySelectorAll('.pravo-dialog-hidden'),
        function (el) {
            el.classList.remove('pravo-dialog-hidden');
        }
    );
}

// ── Хук открытия диалога ───────────────────────────────────────────────────
var _prevAddDialog = window.addDialogInQueue;

window.addDialogInQueue = function (dialogParams, content, priority) {
    var dialogId = null;
    var dialogStyle = null;

    try {
        if (dialogParams && typeof dialogParams === 'string') {
            var parsed = JSON.parse(dialogParams.trim());
            dialogId = parseInt(parsed[0], 10);
            dialogStyle = parseInt(parsed[1], 10);
        }
    } catch (e) {}

    var isOur = _isOurDialog(dialogId);

    if (isOur) {
        _currentDialogId = dialogId;
        _currentDialogStyle = dialogStyle;
    }

    var result;

    if (typeof _prevAddDialog === 'function') {
        result = _prevAddDialog.apply(this, arguments);
    } else if (window.App && typeof window.App.addDialogInQueue === 'function') {
        result = window.App.addDialogInQueue(dialogParams, content, priority);
    }

    if (isOur) {
        _currentDialogId = dialogId;
        _currentDialogStyle = dialogStyle;

        // index.js увеличивает dialogIdx после добавления диалога.
        // Реальный курсор будет называться Window(dialogIdx - 1).
        try {
            if (
                window.App &&
                typeof window.App.dialogIdx === 'number' &&
                window.App.dialogIdx > 0
            ) {
                _currentCursorName = 'Window' + (window.App.dialogIdx - 1);
            }
        } catch (e) {}

        setTimeout(function () {
            if (_active) {
                _updateUi();
            } else {
                _attach();
            }
        }, 80);

        // Дополнительные проверки, пока Vue/Transition перерисовывает диалог
        setTimeout(_updateUi, 250);
        setTimeout(_updateUi, 600);
        setTimeout(_updateUi, 1000);
    }

    return result;
};

// ── Хук закрытия диалога ───────────────────────────────────────────────────
var _prevCloseLastDialog = window.closeLastDialog;

window.closeLastDialog = function () {
    _detach();

    if (typeof _prevCloseLastDialog === 'function') {
        return _prevCloseLastDialog.apply(this, arguments);
    }

    if (window.App && typeof window.App.closeLastDialog === 'function') {
        return window.App.closeLastDialog();
    }
};

console.log('[PRAVO] Window/Modal cursor/hide/drag v5 готов (Alt=курсор, Alt>=500мс=диалог)');

})();
// ==================== END WINDOW/MODAL: CURSOR / HIDE / DRAG ====================

// ==================== ZKM / SIDEMENU: DRAG ====================
// Перетаскивание кастомных интерфейсов ZKM и SideMenu (открываются через
// openInterface, поэтому не зависят от Window/Modal drag). Сама механика — в _pravoDrag.
// Позиция хранится в _savedPos и восстанавливается поллингом (200 мс).
;(function () {
'use strict';

if (window.__pravoCustomIfaceDragV1) return;
window.__pravoCustomIfaceDragV1 = true;

// rootSel    — корневой .modal интерфейса
// dragZone   — зоны, за которые тащим
// noInteract — элементы внутри dragZone, по которым drag НЕ начинается
// posKey     — ключ для _savedPos
var IFACES = [
    { rootSel: '.modal.zkm', dragZone: '.modal__title, .zkm__subheader',
      noInteract: '.laws-helper__icon-btn, .laws-helper__tab', posKey: 'zkm' },
    { rootSel: '.modal.side-menu', dragZone: '.modal__title', noInteract: null, posKey: 'side-menu' }
];

var _savedPos = {};

_pravoDrag.add({
    find: function (t) {
        for (var i = 0; i < IFACES.length; i++) {
            var cfg = IFACES[i], zone = t.closest(cfg.dragZone);
            if (!zone) continue;
            if (cfg.noInteract && t.closest(cfg.noInteract)) return null;
            var w = zone.closest('.modal-container-wrapper');
            // не трогаем карточку, которая уходит через transition
            if (!w || !w.isConnected || !w.closest(cfg.rootSel) || _pravoDrag.leaving(w)) return null;
            return { el: w, key: cfg.posKey };
        }
        return null;
    },
    save: function (w, key) {
        _savedPos[key] = { left: w.style.left, top: w.style.top };
        w.setAttribute('data-cif-pos', 'cif-' + key);
    }
});

// Восстановление позиции при повторном открытии интерфейса
setInterval(function () {
    IFACES.forEach(function (cfg) {
        var root = document.querySelector(cfg.rootSel);
        var w = root && root.querySelector('.modal-container-wrapper');
        if (!w || !w.isConnected || _pravoDrag.leaving(w)) return;
        _pravoDrag.place(w, _savedPos[cfg.posKey], 'data-cif-pos', 'cif-' + cfg.posKey);
    });
}, 200);

// Сброс позиций через консоль браузера
window._pravoResetCustomIfacePos = function () {
    _savedPos = {};
    console.log('[PRAVO] Позиции ZKM/SideMenu сброшены');
};

console.log('[PRAVO] ZKM/SideMenu drag v1 готов  (PC=mouse / Hassle=touch)');

})();
// ==================== END ZKM / SIDEMENU: DRAG ====================

// ============================================================
//  TimerK — таймер подачи такси
//  Регистрация: IntLoad.js (name: "TimerK").
//  Логика обводки радара живёт в TimerK.js (_setRadarBorder).
// ============================================================

/* openTimerK(секунды, текст, вариант)
   вариант 1 = жёлтый (activity), 0 = danger (красный) */
window.openTimerK = (e = 254, t = "Время подачи", o = 1) => {
    if (window.getInterfaceStatus("TimerK")) {
        const n = window.interface("TimerK");
        n && n.start(e, t, o);
    } else {
        window.openInterface("TimerK", JSON.stringify([e, t, o]));
    }
};

window.hideTimerK = () => {
    window.closeInterface("TimerK");
};

/* ── /tt — перехват на уровне engine.trigger ──────────────────────────────
   /tt              — 254 с, "Время подачи", вариант 1
   /tt <сек>        — свои секунды
   /tt <сек> <текст> [0|1] — секунды + текст + вариант
   /tt stop / off   — скрыть таймер                                       */
(() => {
    const eng = window.engine;
    if (!eng || !eng.trigger) return;

    const _orig = eng.trigger.bind(eng);
    eng.trigger = function(name) {
        if (name === 'SendChatInput') {
            const msg = ((arguments[1]) || '').trim();
            if (/^\/tt(\s|$)/i.test(msg)) {
                const args = msg.slice(3).trim().split(/\s+/).filter(Boolean);
                if (args.length && /^(stop|off|hide)$/i.test(args[0])) {
                    window.hideTimerK && window.hideTimerK();
                } else if (!args.length) {
                    window.openTimerK && window.openTimerK();
                } else {
                    const dur  = parseInt(args[0]) > 0 ? parseInt(args[0]) : 254;
                    const rest = args.slice(1);
                    const lastIsVar = rest.length && /^[012]$/.test(rest[rest.length - 1]);
                    const v    = lastIsVar ? +rest.pop() : 1;
                    const text = rest.join(' ') || 'Время подачи';
                    window.openTimerK && window.openTimerK(dur, text, v);
                }
                return;
            }
        }
        return _orig.apply(eng, arguments);
    };
})();
// ==================== END TimerK ====================
// ==================== INTERACTIONS: DRAG ====================
// Drag для .interactions__container. У Interactions масштабируемый контейнер
// (transform: scale), поэтому своя математика координат: info/absolute/clamp.
;(function () {
'use strict';

if (window.__pravoInteractionsDragV1) return;
window.__pravoInteractionsDragV1 = true;

var ROOT = '.interactions', CONT = '.interactions__container',
    NO_DRAG = '.interactions-list, .interactions-hint', HANDLE = 'pravo-inter-handle',
    _savedPos = null;

(function () {
    var id = 'pravo-inter-drag-css';
    if (document.getElementById(id)) return;
    var s = document.createElement('style');
    s.id = id;
    s.textContent = '.interactions__container{pointer-events:auto!important;cursor:grab}.interactions-list,.interactions-hint{cursor:default}.' + HANDLE + '{display:flex;align-items:center;justify-content:center;width:100%;height:3vh;pointer-events:auto;cursor:grab;flex-basis:100%;flex-shrink:0;order:-1}.' + HANDLE + ':active{cursor:grabbing}.' + HANDLE + '::after{content:"";display:block;width:5vh;height:.35vh;background:rgba(255,255,255,.35);border-radius:1vh}';
    document.head.appendChild(s);
})();

// Ближайший предок с transform/position: его rect и масштаб
function _cb(el) {
    for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        var cs = window.getComputedStyle(p), t = cs.transform;
        if ((t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)') || cs.position !== 'static') {
            var r = p.getBoundingClientRect();
            return { rect: r, sx: r.width / (p.offsetWidth || 1), sy: r.height / (p.offsetHeight || 1) };
        }
    }
    return { rect: { left: 0, top: 0 }, sx: 1, sy: 1 };
}

function _abs(el) {
    if (el.style.position === 'absolute' && el.style.left !== '' && el.style.top !== '') return;
    var i = _cb(el), r = el.getBoundingClientRect();
    el.style.position = 'absolute';
    el.style.right = 'auto';
    el.style.margin = '0';
    el.style.left = ((r.left - i.rect.left) / i.sx) + 'px';
    el.style.top = ((r.top - i.rect.top) / i.sy) + 'px';
}

function _clampS(el, left, top, i) {
    i = i || _cb(el);
    var maxL = (window.innerWidth - i.rect.left) / i.sx - el.offsetWidth,
        maxT = (window.innerHeight - i.rect.top) / i.sy - el.offsetHeight;
    return {
        left: Math.max(-i.rect.left / i.sx, Math.min(left, maxL)),
        top: Math.max(-i.rect.top / i.sy, Math.min(top, maxT))
    };
}

_pravoDrag.add({
    info: _cb, absolute: _abs, clamp: _clampS,
    find: function (t) {
        var c = t.closest(CONT);
        if (!c || !c.closest(ROOT) || t.closest(NO_DRAG)) return null;
        return { el: c };
    },
    save: function (el) {
        _savedPos = { left: parseFloat(el.style.left), top: parseFloat(el.style.top) };
        el.setAttribute('data-pr-inter-pos', '1');
    }
});

// Поллинг: ручка для тача (мобилка) + восстановление позиции
setInterval(function () {
    var c = document.querySelector(ROOT + ' ' + CONT);
    if (!c || !c.isConnected) return;
    if (_pravoDrag.isMobile() && !c.querySelector('.' + HANDLE)) {
        var h = document.createElement('div');
        h.className = HANDLE;
        c.insertBefore(h, c.firstChild);
    }
    if (!_savedPos || c.getAttribute('data-pr-inter-pos') === '1' || !c.offsetWidth) return;
    _abs(c);
    var p = _clampS(c, _savedPos.left, _savedPos.top, _cb(c));
    c.style.left = p.left + 'px';
    c.style.top = p.top + 'px';
    c.setAttribute('data-pr-inter-pos', '1');
}, 200);

window._pravoResetInteractionsPos = function () {
    _savedPos = null;
    var el = document.querySelector(ROOT + ' ' + CONT);
    if (el) el.removeAttribute('data-pr-inter-pos');
    console.log('[PRAVO] Interactions позиция сброшена');
};

console.log('[PRAVO] Interactions drag v1 готов  (PC=mouse / Hassle=touch)');

})();
// ==================== END INTERACTIONS: DRAG ====================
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
        cursor: false, typingFocus: false, pollTimer: null, hideTimer: null, toastTimer: null, labelTimer: null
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
        '#intPanel.is-compact{width:40vh}',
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
        '.ip-dactions .ip-btn{flex:1 1 auto}'
    ].join('\n');

    function ensureStyle() {
        if (document.getElementById('intPanelStyle')) return;
        const st = document.createElement('style');
        st.id = 'intPanelStyle';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }

    // ───────────────────────── панель ─────────────────────────
    const ui = { root: null, modal: null, list: null, chips: null, card: null, stat: null, search: null, nav: null, banner: null, toast: null };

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
                '<button class="ip-ibtn" data-act="cursor" title="Курсор мыши (чтобы кликать по панели)">Мышь</button>' +
                '<button class="ip-ibtn" data-act="side" title="Сменить сторону">Бок</button>' +
                '<button class="ip-ibtn" data-act="compact" title="Свернуть / развернуть (чтобы видеть сам интерфейс)">Вид</button>' +
                '<button class="ip-ibtn" data-act="close" title="Закрыть панель (Alt+I)">X</button>' +
              '</div>' +
              '<div class="ip-body">' +
                '<div class="ip-banner" id="ipBanner" hidden></div>' +
                '<div class="ip-statline"><span id="ipStat"></span><button class="ip-link" data-act="refresh">Обновить</button></div>' +
                '<div class="ip-statline"><button class="ip-link" data-act="seen">Отметить всё просмотренным</button><button class="ip-link" data-act="copylist">Копировать список</button></div>' +
                '<div class="ip-search"><input id="ipSearch" type="text" placeholder="Поиск: имя или № (Alt+S)" autocomplete="off" spellcheck="false"><span class="ip-clear" data-act="clear">X</span></div>' +
                '<div class="ip-chips" id="ipChips"></div>' +
                '<div class="ip-list" id="ipList"></div>' +
                '<div class="ip-card" id="ipCard"></div>' +
              '</div>' +
              '<div class="ip-nav">' +
                '<button class="ip-btn" data-act="prev" title="Предыдущий">Назад</button>' +
                '<div class="ip-navinfo" id="ipNav"></div>' +
                '<button class="ip-btn" data-act="next" title="Следующий">Далее</button>' +
              '</div>' +
              '<div class="ip-hint">Стрелки: листать · PgUp/PgDn ±10 · Home/End · Esc выход · Alt+I панель</div>' +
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
            if (e.target.closest('button')) return;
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
        if (!S.compact) setCursor(true);
        clearInterval(S.pollTimer);
        S.pollTimer = setInterval(tick, 1000);
    }

    function hidePanel() {
        if (!ui.root || !S.visible) return;
        S.visible = false;
        clearInterval(S.pollTimer);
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

    function matches(name, i) {
        const q = S.query.trim().toLowerCase();
        if (q) {
            const low = name.toLowerCase();
            if (/^\d+$/.test(q)) { if (String(i + 1) !== q && low.indexOf(q) === -1) return false; }
            else if (low.indexOf(q) === -1) return false;
        }
        switch (S.filter) {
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

    function renderChips() {
        const c = counts();
        const defs = [['all', 'Все'], ['new', 'Новые'], ['fav', 'Избр.'], ['open', 'Откр.'], ['custom', 'Кастом'], ['err', 'Ошибки']];
        ui.chips.innerHTML = defs.map(function (d) {
            return '<button class="ip-chip' + (S.filter === d[0] ? ' is-on' : '') + '" data-f="' + d[0] + '">' + d[1] + (d[0] === 'all' ? '' : '<b>' + c[d[0]] + '</b>') + '</button>';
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
                OPT_KEYS.map(function (p) { return '<button class="ip-tg' + (o[p[0]] ? ' is-on' : '') + '" data-opt="' + p[0] + '">' + p[1] + '</button>'; }).join('') +
                (o.style ? '<span>style: ' + esc(o.style) + '</span>' : '') +
                (rest.length ? '<span>ещё: ' + esc(rest.join(', ')) + '</span>' : '') +
              '</div>' : '') +
            '<div class="ip-card-btns">' +
              '<button class="ip-btn ip-btn_primary" data-act="reopen">Открыть заново</button>' +
              '<button class="ip-btn ip-btn_danger" data-act="closecur">Закрыть</button>' +
              '<button class="ip-btn" data-act="params">Параметры…</button>' +
              '<button class="ip-btn" data-act="copycfg">Копировать конфиг</button>' +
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
            case 'cursor': setCursor(!S.cursor); break;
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
                '<button class="ip-btn ip-btn_primary" data-m="apply">Сохранить и открыть</button>' +
                '<button class="ip-btn" data-m="save">Сохранить</button>' +
                '<button class="ip-btn" data-m="reset">Сбросить</button>' +
                '<button class="ip-btn" data-m="cancel">Отмена</button>' +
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
        return !!(t && t.closest && t.closest('#intPanel input,#intPanel textarea,#intModal input,#intModal textarea'));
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

        // Alt+S / Alt+F / Alt+R — когда панель открыта
        if (S.visible && e.altKey && !e.ctrlKey && !e.shiftKey) {
            if (code === 'KeyS' || kc === 83) { handled(); if (S.compact) { S.compact = false; LS.set('compact', false); applyLayout(); } ui.search.focus(); ui.search.select(); return; }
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
  var prev = window.sendChatInput;
  window.sendChatInput = function (e) {
    var cmd = String(e).trim().split(' ')[0];
    if ((cmd === '/intbrowse' || cmd === '/intview') && !window.__intBrowserV3) {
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
