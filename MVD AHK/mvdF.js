// ⚠️ ЧТО ЭТО ЗА ФАЙЛ mvdF.js — ПОМОЩНИК ДЛЯ ТЕСТИРОВАНИЯ МВД И ФУНКЦИЙ ДЛЯ РАЗРАБОТЧИКОВ ИГРЫ.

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
const AHK_SCOPE = 'mvd';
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
                    console.warn('[mvdF] 🚫 Доступ запрещён: ник "' + nick + '" не в списке.');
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
                console.warn('[mvdF] 🚫 Доступ запрещён (ZKM): ник "' + nick + '".');
                return;
            } catch (e) {}
        }

        // 3) Fallback — сообщение в чат (работает всегда)
        if (typeof window.onChatMessage === 'function') {
            try {
                window.onChatMessage('{FF3333}[AHK] {FFFFFF}' + title + ': ' + text, [0, 0, 'FF3333']);
                shown = true;
                console.warn('[mvdF] 🚫 Доступ запрещён (чат): ник "' + nick + '".');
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
                if (!shown) console.warn('[mvdF] 🚫 Ник "' + nick + '" — уведомление показать не удалось.');
            }
        }, 500);
    }
}

(function _nickCheck(callback) {
    // Если проверка отключена — сразу запускаем скрипт для всех
    if (!NICK_CHECK_ENABLED) {
        console.log('[mvdF] ⚠️ Проверка ника ОТКЛЮЧЕНА (NICK_CHECK_ENABLED = false) — скрипт доступен всем.');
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
                console.log('[mvdF] ⏳ Жду ник (вход на сервер/очередь) — подписка на стор активна.');
            } catch (e) { _unwatch = null; }
        }
        if (_tryStart()) return;
        _slow = setTimeout(_arm, _unwatch ? 5000 : 500);
    })();
})(function() {
// ПРЕФЕТЧ ВСЕХ КАСТОМНЫХ ИНТЕРФЕЙСОВ С GITHUB Грузим 5 файлов параллельно при старте игры.
(function prefetchAllCustomUI() {
    var BASE = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/MVD%20AHK/'
             + encodeURIComponent('Кастом Интерфейсы') + '/';
    var FILES = {
        mvdmenu_js:  BASE + 'MvdMenu.js',
        advmenu_js:  BASE + 'AdvMenu.js',
        zkm_js:      BASE + 'zkm.js',
        zkm_css:     BASE + 'zkm.css',
        zkmsn_js:    BASE + 'ZkmScreenNotification.js',
        zkmsn_css:   BASE + 'ZkmScreenNotification.css',
        dokladi_js:  BASE + 'dokladi.js',
        dokladi_css: BASE + 'dokladi.css',
        sidemenu_js:  BASE + 'SideMenu.js',
        sidemenu_css: BASE + 'SideMenu.css'
    };
    var RETRIES = 5, BASE_DELAY = 1000;

    // Radmir (CEF) принимает путь как есть (%20), Unreal (Gameface) раскодирует путь один раз — ему нужен %2520.
    // Пробуем оба варианта, рабочий запоминаем в window.__ghEncVariant (его же выставляет загрузчик LoadXxx.js).
    function ghAlt(u) { var i = u.indexOf('/main/'); return i < 0 ? u : u.slice(0, i + 6) + u.slice(i + 6).replace(/%/g, '%25'); }
    function xhrGet(url, attempt, v) {
        v = v || 0;
        return new Promise(function(resolve, reject) {
            var idx = (((window.__ghEncVariant | 0) + v) % 2);
            var xhr = new XMLHttpRequest();
            xhr.open('GET', (idx ? ghAlt(url) : url) + '?_=' + Date.now(), true);
            xhr.onload = function() {
                if (xhr.status >= 200 && xhr.status < 300) {
                    window.__ghEncVariant = idx;
                    resolve(xhr.responseText);
                } else if (v < 1) {
                    xhrGet(url, attempt, v + 1).then(resolve, reject);
                } else if (attempt < RETRIES) {
                    var d = Math.min(BASE_DELAY * Math.pow(2, attempt), 16000);
                    setTimeout(function() { xhrGet(url, attempt + 1, 0).then(resolve, reject); }, d);
                } else reject(new Error('HTTP ' + xhr.status));
            };
            xhr.onerror = function() {
                if (attempt < RETRIES) {
                    var d = Math.min(BASE_DELAY * Math.pow(2, attempt), 16000);
                    setTimeout(function() { xhrGet(url, attempt + 1, 0).then(resolve, reject); }, d);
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
                    console.log('[mvdF] ✅ префетч ' + k + ' (' + text.length + ' байт)');
                    return text;
                })
                .catch(function(e) {
                    console.warn('[mvdF] ⚠️ префетч ' + k + ' не удался:', e.message);
                    window['__prefetch_' + k + '_failed'] = true;
                });
        })(key);
    }

    // Сохраняем общий Promise чтобы локальные загрузчики могли await-нуть
    window.__prefetch_promise = Promise.allSettled(Object.values(promises))
        .then(function() {
            console.log('[mvdF] 🎯 все префетчи завершены');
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

// MVD AHK VERSION: 2.3 (NAPARNICK)
console.log("[INIT] === MVD AHK v0.8 ЗАГРУЖЕН ===");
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
        console.warn('[MVD] Ошибка чтения local.id из onUpdatePlayersList:', err);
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
        console.warn('[MVD] Ошибка получения ID из Hud:', e);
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
const mvdSkins = [15321, 15323, 15325, 15330, 15332, 15334, 15335, 190, 148, 15340, 15341, 15342, 15343, 15344, 15348, 15351, 15400, 15405, 208];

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
function trackSkinId() {
    const currentSkin = getSkinIdFromStore();
    if (currentSkin !== null) {
        const numericSkin = Number(currentSkin);
        // ВАЖНО: сравниваем уже приведённые к числу значения,
        // иначе store иногда отдаёт строку и проверка ложно
        // считает это "изменением" скина каждый цикл опроса
        if (numericSkin !== skinId) {
            skinId = numericSkin;
            window._mvdSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js (проверка исключения СОБР для greeting)

            console.log(`[SKIN] 🔍 Новый Skin ID обнаружен: ${skinId}`);

            // Проверяем, является ли скин МВД
            if (mvdSkins.includes(skinId)) {
                console.log(`[SKIN] ✅ Скин ${skinId} - это МВД скин!`);
            } else {
                console.log(`[SKIN] ❌ Скин ${skinId} НЕ входит в список МВД`);
            }
        }
    }
    setTimeout(trackSkinId, 5000);
}
// 5. ЗАПУСК после загрузки
setTimeout(() => {
    console.log('[SKIN] 🚀 Запуск отслеживания скина МВД...');
    const initialSkin = getSkinIdFromStore();
    if (initialSkin !== null) {
        // Приводим к числу сразу
        skinId = Number(initialSkin);
        window._mvdSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
        console.log(`[SKIN] 📌 Начальный Skin ID: ${skinId}`);
    
        if (mvdSkins.includes(skinId)) {
            console.log(`[SKIN] ✅ Скин ${skinId} в списке МВД - меню /dahk доступно`);
        } else {
            console.log(`[SKIN] ⚠️ Скин ${skinId} не является МВД скином`);
        }
    } else {
        console.log('[SKIN] ❌ Не удалось получить начальный Skin ID');
    }
    trackSkinId();
}, 500);
let trackingName = `Отслеживание | {FF0000}Выкл`;
let autoCuffName = `Auto-cuff | {FF0000}Выкл`;
let autoGrabEnabled = true;
let autoGrabName = `Авто-снаряжение | {00FF00}Вкл`;
const povsednevOptions = [
    { name: "1. Приветствие", action: "greeting", needsId: true },
    { name: "2. Проверка документов", action: "checkDocuments" },
    { name: "3. Снятие наручников", action: "uncuffing", needsId: true },
    { name: "4. Преследование преступника", action: "chase", needsId: true },
    { name: "5. Обыск", action: "search", needsId: true },
    { name: "6. Конвоирование", action: "escort", needsId: true },
    { name: "7. Снятие розыска", action: "clearWanted", needsId: true },
    { name: "8. Выдача штрафа [/ticket]", action: "fine" },
    { name: "9. Выдача розыска [/su]", action: "wantedFine" },
    { name: "10. Изъятие веществ", action: "confiscate", needsId: true },
    { name: "11. Разбитие стекла", action: "breakGlass", needsId: true },
    { name: "12. Снятие маски", action: "removeMask" },
    { name: "13. Сканирование отпечатков", action: "fingerprint" },
    { name: "14. Изъятие прав", action: "takeLicense", needsId: true },
    { name: "15. Права Миранды", action: "miranda" }
];
// ── РЕЕСТР ПУНКТОВ ГЛАВНОГО МЕНЮ ДЛЯ БИНДОВ (читается установщиком) ──────────────
// Пункты диалога главного меню (showMvdSubMenu). Пункты «Повседневной» берутся из
// povsednevOptions, здесь их дублировать не нужно.
// Добавили пункт в showMvdSubMenu — добавьте его сюда и в _menuRunBind,
// и он появится во вкладке «Бинды» установщика.
const mainMenuOptions = [
    { name: "Повседневная (открыть меню)", action: "povsednev" },
    { name: "Отслеживание (вкл/выкл)",     action: "tracking" },
    { name: "Auto-cuff (вкл/выкл)",        action: "autocuff" },
    { name: "Авто-снаряжение (вкл/выкл)",  action: "autograb" },
    { name: "Напарник",                    action: "naparnick" },
    { name: "Вызов адвоката",              action: "advmenu" },
    { name: "Законы",                      action: "laws" },
];
// Короткое экранное уведомление для бинда (тот же GameText, что у остальных уведомлений АХК)
function _menuBindNote(text) {
    try {
        var gt = window.interface && window.interface('GameText');
        if (gt && typeof gt.add === 'function') gt.add(JSON.stringify([3, text, 2500, 0, 0, true, false, 2]));
    } catch (e) {}
}
// Запуск бинда пункта главного меню (пункты «Повседневной» обрабатывает сам keydown).
// giveLicenseTo === -1 заменяем на undefined — так же, как это делает /dahk без ID
// (иначе ответ диалога ввода ID отбрасывается проверкой giveLicenseTo !== -1).
function _menuRunBind(action) {
    var _m = mainMenuOptions.find(function(o) { return o.action === action; });
    if (!_m) return;
    var _target = (giveLicenseTo === -1) ? undefined : giveLicenseTo;
    var _deny = function() {
        console.log('[AHK-BIND] "' + action + '" сейчас недоступен');
        _menuBindNote('~y~АХК~n~~w~Пункт «' + _m.name + '» сейчас недоступен');
    };
    switch (action) {
        case "povsednev":
            lastMenuType = "povsednev";
            currentPage = 0;
            showPovsednevMenuPage(_target);
            break;
        case "tracking":
            if (currentScanId) {
                stopTracking();
                _menuBindNote('~w~Отслеживание~n~~r~Выкл');
            } else {
                showTrackingInputDialog(_target);
            }
            break;
        case "autocuff":
            toggleAutoCuff();
            _menuBindNote('~w~Auto-cuff~n~' + (autoCuffEnabled ? '~g~Вкл' : '~r~Выкл'));
            break;
        case "autograb":
            if (window.AUTO_GRAB !== true) return _deny();
            toggleAutoGrab();
            break;
        case "naparnick":
            showPartnerMenu(_target);
            break;
        case "advmenu":
            window.openInterface('AdvMenu');
            break;
        case "laws":
            window._duranOpenMode = 'laws';
            window.openInterface('Zkm');
            break;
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
let targetId = null;
let currentMenu = null;
let currentSubMenu = null;
let currentAction = null;
let scanInterval = null;
let setmarkInterval = null;
let pgInterval = null;
let trackingNotificationOpen = false;
let chaseNotificationOpen = false;
let trackingNickname = null;
let trackingLevel  = null;   // уровень отслеживаемого игрока (из списка)
let trackingDevice = null;   // 'Radmir' (ПК) или 'Hassle' (телефон)
let lastFineTimerOpenAt = 0; // защита от повторного открытия таймера на радио-дубль сообщения
let fineTimerSnId = null;    // id текущего ZKM-таймера КД штрафа (для возможной ручной отмены)
const FINE_CD_TIMER_ENABLED = false; // [ВЫКЛ] таймер КД штрафа временно отключён (убрали КД)
let _lastWantedChatAt = 0;   // защита от дубля при цитировании розыска (аналог lastFineTimerOpenAt)
let currentScanId = null;
let autoCuffEnabled = false;
let lastWantedCode = null; // последняя статья УК для авто-подстановки в серверный диалог
let _autoWantedActive = false; // флаг: /su отправлен через меню авторозыска — только тогда авто-причина работает
let lastTakeLicCode = null;    // статья КоАП для авто-подстановки в серверный диалог изъятия прав
let _autoTakeLicActive = false; // флаг: /takelic отправлен через наш диалог → авто-выбор "Водительские права"
let _awaitingTakeLicInput = false; // флаг: ожидаем INPUT диалог "Укажите причину" после выбора лицензии
// Публичный API для LawsHelper — устанавливает причину и активирует авто-розыск
window._mvdSetLastWantedCode = function(code) {
    lastWantedCode = code;
    _autoWantedActive = true;
    // Страховочный сброс — если сервер не открыл диалог за 5 секунд
    setTimeout(function() { _autoWantedActive = false; }, 5000);
    console.log('[AUTO-РОЗЫСК] lastWantedCode="' + code + '", _autoWantedActive=true (через LawsHelper)');
};
// ==================== НАПАРНИК ====================
let partnerNick = null;            // Ник напарника (из ответа /id)
let partnerId = null;              // ID напарника
let partnerTrackingEnabled = false; // "Следить за напарником" включено
let partnerMessageEnabled = false;  // "Сообщение для напарника" включено
let _awaitingPartnerId = false;    // Ждём ответ /id для установки напарника
let partnerMessageName = `Сообщение для напарника | {FF0000}Выкл`;
function getPartnerTrackingLabel() {
    if (partnerTrackingEnabled && partnerNick && partnerId) {
        return `Следить: {00FF00}${partnerNick}[${partnerId}]`;
    }
    return `Следить за напарником | {FF0000}Выкл`;
}
function getPartnerMenuLabel() {
    if (partnerTrackingEnabled && partnerNick && partnerId) {
        return `Напарник | {00FF00}${partnerNick}[${partnerId}]`;
    }
    return `Напарник | {FF0000}Выкл`;
}
// КОНЕЦ НАПАРНИК STATE Обновление ID напарника по нику (/id ник) При открытии меню отправляем /id partnerNick вместо /id partnerId.
let _partnerNickSearch = false;       // идёт поиск напарника по нику
let _partnerNickSearchTarget = null;  // ник, который ищём сейчас
function refreshPartnerNickSilent() {
    if (!partnerTrackingEnabled || !partnerNick) return; // нужен ник для поиска
    if (_partnerNickSearch) return; // уже ищем

    // Сначала ищем актуальный ID напарника в списке игроков — без /id в чат
    const foundId = getIdByNickFromList(partnerNick);
    if (foundId !== null) {
        if (String(foundId) !== String(partnerId)) {
            const _oldId = partnerId;
            partnerId = String(foundId);
            console.log(`[PARTNER] 🔄 ID напарника обновлён из списка: ${_oldId} → ${partnerId} (${partnerNick})`);
            snAdd(`[1, "Напарник", "${partnerNick}: ID ${_oldId}→${partnerId}", "00FF00", 3000]`);
        } else {
            console.log(`[PARTNER] ✅ Напарник в сети (список): ${partnerNick}[${partnerId}]`);
        }
        return;
    }

    // Напарник не найден в списке игроков — возможно, вышел из игры
    console.log(`[PARTNER] ⚠️ Напарник ${partnerNick} не найден в списке игроков (возможно, не в сети)`);
    snAdd(`[1, "Напарник", "${partnerNick} — не в сети", "FF4444", 3000]`);
}
// ── END обновление по нику ────────────────────────────────────────────────────
// Хоткей открытия меню МВД — настраивается установщиком через MENU_KEY (по умолчанию Alt+0)
var MENU_KEY = "Alt+0";
// Хоткей авто-выброса из авто — настраивается установщиком через EJECT_KEY
var EJECT_KEY = "Alt+U";
// Скрытые пункты меню «Повседневная» — настраивается установщиком
var MENU_HIDDEN_ITEMS = [];
// Биндинги прямого вызова пунктов меню — настраивается установщиком
// Формат: { "greeting": "Alt+G", "cuffing": "Alt+C", ... }
var MENU_BINDS = {};
// Порядок пунктов меню «Повседневная» — настраивается установщиком
// Формат: ["greeting","cuffing","checkDocuments",...] (пусто = по умолчанию)
var MENU_ORDER = [];
// Пункты меню, после которых шлём "/c 60" и закрываем диалог "Точное время" через 1.5с
// Формат: ["greeting","fine","wantedFine",...] (пусто = выключено везде) — настраивается установщиком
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
            if (!_opt) { _menuRunBind(_action); return; }
            currentAction = _action;
            currentMenu = "povsednev"; // FIX: устанавливаем currentMenu чтобы диалог 668 сработал
            // FIX: СОБР-скин (15340) для greeting не требует ID — как в HandlePovsednevCommand
            var _isOmonSkin = skinId === 15340;
            var _needsIdForThis = _opt.needsId && !(_action === 'greeting' && _isOmonSkin);
            if (_needsIdForThis) {
                // Открываем серверный диалог ввода ID (668) — currentAction уже выставлен выше
                setTimeout(function(){ showIdInputDialog(giveLicenseTo || -1); }, 50);
            } else if (_action === 'fine') {
                setTimeout(function(){ showKoapTypeMenu(giveLicenseTo || -1); }, 50);
            } else if (_action === 'wantedFine') {
                setTimeout(function(){ showUkInputDialog(giveLicenseTo || -1); }, 50);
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

// ==================== СВОЁ КРУГОВОЕ МЕНЮ (настраивается установщиком) ====================
var RADIAL_MENU = null;
var _PI_CSS=".player-interaction-layer[data-v-cf224ad7]{align-items:center;background:url(./wide_radial.svg) 50%/contain no-repeat;border:0.09vh solid #f4f1e199;border-radius:50%;display:flex;height:81vh;justify-content:center;position:absolute;width:81vh;z-index:1}.player-interaction-layer_mobile[data-v-cf224ad7]{background:url(./wide_radial_mobile.svg) 50%/contain no-repeat;height:93.14999999999999vh;width:93.14999999999999vh}.player-interaction-layer_mobile .player-interaction-layer__item[data-v-cf224ad7]{font-size:2.22vh;height:14.95vh;width:14.95vh}.player-interaction-layer_mobile .player-interaction-layer__sector[data-v-cf224ad7]{height:17.077499999999997vh;width:20.7vh}.player-interaction-layer__item[data-v-cf224ad7]{align-items:center;color:#f4f1e1;display:flex;font-size:1.48vh;font-weight:600;height:9vh;justify-content:center;line-height:2.22vh;position:absolute;text-align:center;transition:color 0.25s;width:9vh;z-index:10}.player-interaction-layer__item_active[data-v-cf224ad7]{color:#141414}.player-interaction-layer__sector[data-v-cf224ad7]{display:flex;height:14.85vh;position:absolute;width:18vh;z-index:1}svg[data-v-b32c2421]{height:2.96vh;width:2.96vh}svg[data-v-6129fd03]{height:2.96vh;width:4.44vh}svg[data-v-369dac62]{height:2.96vh;width:3.89vh}svg[data-v-6f9a0bc2]{height:2.96vh;width:2.96vh}svg[data-v-824e2dd9]{height:1.85vh;width:5vh}svg[data-v-62a1b58a]{height:2.96vh;width:2.59vh}svg[data-v-6fe03e6a]{height:0.93vh;width:3.24vh}svg[data-v-4e0b4c3d]{height:1.67vh;transition:fill 0.25s;width:2.04vh}.player-interaction[data-v-96e76c6f]{align-items:center;display:flex;flex-direction:column;justify-content:center;position:relative;width:100%}.player-interaction_mobile .player-interaction-favorite[data-v-96e76c6f]{border:0.09vh solid #f4f1e133;height:11.27vh;width:11.27vh}.player-interaction_mobile .player-interaction-favorite__icon[data-v-96e76c6f]{height:1.725vh;width:2.07vh}.player-interaction_mobile .player-interaction-favorite__container[data-v-96e76c6f]{height:3.68vh;width:3.68vh}.player-interaction_mobile .player-interaction__container[data-v-96e76c6f]{background:url(./radial_mobile.svg) 50%/cover no-repeat;border:0.09vh solid #f4f1e1;height:64.16999999999999vh;width:64.16999999999999vh}.player-interaction_mobile .player-interaction__container[data-v-96e76c6f]:before{background:url(./bg_mobile.png) 50%/cover no-repeat}.player-interaction_mobile .player-interaction__sector[data-v-96e76c6f]{height:17.336249999999996vh;width:26.909999999999997vh}.player-interaction_mobile .player-interaction__item[data-v-96e76c6f]{height:12.42vh;width:12.42vh}.player-interaction_mobile .player-interaction__inner[data-v-96e76c6f]{border:0.19vh solid #f4f1e199;height:35.65vh;width:35.65vh}.player-interaction_mobile .player-interaction__subtitle[data-v-96e76c6f],.player-interaction_mobile .player-interaction__title[data-v-96e76c6f]{font-size:2.22vh}.player-interaction_mobile .player-interaction__option[data-v-96e76c6f]{font-size:3.33vh}.player-interaction-delete[data-v-96e76c6f]{align-items:center;display:flex;height:100%;justify-content:center;position:absolute;right:0;top:0;width:30%}.player-interaction-delete__attention[data-v-96e76c6f]{color:#ea4f3d;font-size:3.33vh;position:absolute;width:65%;z-index:10}.player-interaction-delete__background[data-v-96e76c6f]{display:block;height:100%;position:absolute;width:100%}.player-interaction-favorite[data-v-96e76c6f]{align-items:center;background:linear-gradient(136.3deg,#f4f1e100 -0.6%,#f4f1e100 75.57%);border:0.09vh solid #f4f1e133;border-radius:50%;cursor:pointer;display:flex;flex-direction:column;height:9.8vh;justify-content:center;position:absolute;transition:all 0.25s ease;width:9.8vh;z-index:100}.player-interaction-favorite_delete[data-v-96e76c6f]{border:0.19vh solid #ea4f3d}.player-interaction-favorite[data-v-96e76c6f]:hover,.player-interaction-favorite_active[data-v-96e76c6f]{background:linear-gradient(136.3deg,#f4f1e140 -0.6%,#f4f1e100 75.57%)}.player-interaction-favorite__title[data-v-96e76c6f]{color:#f4f1e1;font-size:1.3vh;font-weight:600;text-align:center}.player-interaction-favorite__icon[data-v-96e76c6f]{display:block;height:1.5vh;width:1.8vh}.player-interaction-favorite__container[data-v-96e76c6f]{align-items:center;border-radius:50%;bottom:-1.6vh;display:flex;height:3.2vh;justify-content:center;left:50%;position:absolute;transform:translateX(-50%);transition:all 0.25s ease;width:3.2vh}.player-interaction-favorite__container[data-v-96e76c6f]:hover{background:#ea4f3d}.player-interaction-favorite__container:hover>.player-interaction-favorite__like[data-v-96e76c6f]{fill:#fff}.player-interaction-favorite__like[data-v-96e76c6f]{fill:#ea4f3d;position:absolute}.player-interaction__action[data-v-96e76c6f]{color:#f4f1e1;font-size:1.37vh;line-height:3.2vh;position:relative;z-index:1}.player-interaction-mobile__container[data-v-96e76c6f]{align-items:center;border-radius:50%;display:flex;height:12.304999999999998vh;justify-content:center;left:0;position:absolute;top:0;width:12.304999999999998vh;z-index:10}.player-interaction-mobile__close[data-v-96e76c6f]{cursor:pointer;height:15.444499999999998vh;left:5.93vh;position:relative;top:5.93vh;width:15.444499999999998vh;z-index:10}.player-interaction-mobile__arrow[data-v-96e76c6f]{cursor:pointer;height:10.004999999999999vh;width:10.004999999999999vh}.player-interaction__container[data-v-96e76c6f]{align-items:center;background:url(./radial.svg) 50%/cover no-repeat;border:0.09vh solid #f4f1e199;border-radius:50%;display:flex;height:55.8vh;justify-content:center;position:relative;width:55.8vh}.player-interaction__container[data-v-96e76c6f]:before{background:url(./bg12.png) 50%/cover no-repeat;content:\"\";display:block;height:106.5vh;position:absolute;width:106.5vh;z-index:1}.player-interaction__container[data-v-96e76c6f]:after{background:radial-gradient(50% 50% at 50% 50%,#141414e6 30%,#141414cc 40%,#141414b3 50%,#14141499 60%,#14141480 70%);content:\"\";display:block;height:600%;position:absolute;transform:rotate(90deg);width:600%;z-index:-1}.player-interaction__sector[data-v-96e76c6f]{display:flex;height:15.075vh;position:absolute;width:23.4vh;z-index:1}.player-interaction__item[data-v-96e76c6f]{align-items:center;display:flex;flex-direction:column;height:10.8vh;justify-content:center;position:absolute;transition:opacity 0.25s;width:10.8vh;z-index:9999}.player-interaction__item_disable[data-v-96e76c6f]{opacity:0.6}.player-interaction__icon[data-v-96e76c6f]{fill:#e0bf3e;transition:fill 0.25s}.player-interaction__icon_active[data-v-96e76c6f]{fill:#141414!important}.player-interaction__title[data-v-96e76c6f]{color:#f4f1e1;font-size:1.48vh;font-style:italic;font-weight:600;line-height:2.22vh;transition:color 0.25s}.player-interaction__title_active[data-v-96e76c6f]{color:#141414}.player-interaction__inner[data-v-96e76c6f]{align-items:center;border:0.19vh solid #f4f1e133;border-radius:50%;display:flex;flex-direction:column;height:31vh;justify-content:center;position:relative;width:31vh;z-index:999}.player-interaction__buttons[data-v-96e76c6f]{align-items:center;display:flex;position:relative;z-index:1}.player-interaction__buttons-container[data-v-96e76c6f]{margin-right:0!important}.player-interaction__subtitle[data-v-96e76c6f]{color:#f4f1e199;font-size:1.48vh;font-style:italic;line-height:2.22vh;margin-bottom:0.74vh;position:relative;z-index:1}.player-interaction__option[data-v-96e76c6f]{color:#f4f1e1;font-size:2.22vh;font-style:italic;line-height:3.33vh;margin-bottom:1.48vh;position:relative;z-index:1}.player-interaction__close[data-v-96e76c6f]{left:0;position:relative;top:0}.controls-button__container[data-v-3910a859]{align-items:center;display:flex;margin-right:2.96vh}.controls-button__container-extra-text[data-v-3910a859],.controls-button__container-text[data-v-3910a859]{color:#e7e5e4;font-family:\"Hassle Open Sans Condensed\",var(--fallback-font);font-size:1.3vh;font-style:italic;font-weight:700;line-height:normal;text-align:center;text-shadow:var(--gl-text-shadow);text-transform:none;text-transform:uppercase}.controls-button__container-extra-text[data-v-3910a859]{color:#a6a09b;margin-left:0.37vh}.controls-button__container_gold .controls-button__container-text[data-v-3910a859]{color:#ffb110}.controls-button__container_normal-case .controls-button__container-extra-text[data-v-3910a859],.controls-button__container_normal-case .controls-button__container-text[data-v-3910a859]{text-transform:none}.controls-button__container_disabled .controls-button__container-extra-text[data-v-3910a859],.controls-button__container_disabled .controls-button__container-text[data-v-3910a859]{color:#eeeee633}.controls-button-bar[data-v-267e6627]{bottom:0;left:0;position:absolute;right:0;top:0}.controls-button-bar__fill[data-v-267e6627]{align-items:flex-end;border-radius:0.65vh;bottom:0.1vh;display:flex;justify-content:center;left:0.1vh;overflow:hidden;position:absolute;right:0.1vh;top:0.1vh}.controls-button-bar__fill-progress[data-v-267e6627]{background:#ffb110cc;height:0%;width:100%}.controls-button-bar__arrow[data-v-267e6627]{background:url(\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAMAAAC7IEhfAAAAAXNSR0IArs4c6QAAAAlwSFlzAAAWJQAAFiUBSVIk8AAAADxQTFRFR3BMDQoDCwYGDAoEDAgFDAsFDAoFDAkGDAkF1tPRycbEube0o6CeioiFbGpnT01KJSMgJSMfGRcTDAoGqR5d/AAAAAl0Uk5TABgwRHWPn7/oX1uyNQAAAIJJREFUeNrt01EOwyAMA9DQZhDICqy+/12n7aOiKJQL8L4tK7IUWpYnLgga4h2ZNkFHNrIIcooNLRAy7Kix84FVySixU7BbJ+LUeKN2IwVU7XKBLE5Q9ZYTN9oRVds+N178uvN9wjsaewHHL3cAnh4xkFPKANME449pigMk7OtFlrkvil4Kcjmby10AAAAASUVORK5CYII=\") no-repeat 50%/contain;height:1.85vh;left:50%;position:absolute;top:0;transform:translate(-50%,-50%);width:1.85vh}.controls-button-bar__arrow_active[data-v-267e6627]{background:url(\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAMAAAC7IEhfAAAAAXNSR0IArs4c6QAAAAlwSFlzAAAWJQAAFiUBSVIk8AAAADxQTFRFR3BMDQoDCwYGDAoEDAgFDAsFDAoFDAkGDAoGDAkF/7EQ8KcP4ZwOzo8NlWgLb04JWD4JKh8HGxQHDAoGci+XjgAAAAp0Uk5TABgwRHWPn7rP6PYxatgAAACESURBVHja7dNRCoQwDADRRLvWaK3Wuf9dl4UVtES9QN/3EEIg0jRPNBonNqi4OqNinXiMdZ5O0oqJo6dMlYI3MrDV4Ubvrcierl3yJ0qkpKqL4lE7yqMzFZeOlOXolsKo9xdnX/7dzqBy7wP512UY5FGAPM8ZgshrCVXnCxGLfXuR5t0XUq4K+YTNsgoAAAAASUVORK5CYII=\") no-repeat 50%/contain}.controls-button-bar_mouse .controls-button-bar__fill[data-v-267e6627]{border-radius:1.11vh 1.11vh 1.3vh 1.3vh}.widget-wrapper[data-v-a190be37]{align-items:center;background:#eeeee61a;border-radius:0.74vh;box-shadow:0vh 0.37vh 0.74vh -0.37vh #00000052,0vh 0.09vh 0.19vh 0vh #00000052;cursor:pointer;display:flex;justify-content:center;overflow:hidden;position:relative;transition:all 0.25s ease}@media (platform:mobile){.widget-wrapper[data-v-a190be37]{border-radius:1.48vh;box-shadow:none}}.widget-wrapper__light[data-v-a190be37]{height:0.1vh;left:50%;position:absolute;transform:translate(-50%,-100%);transition:opacity 0.25s ease;width:66%}@media (platform:mobile){.widget-wrapper__light[data-v-a190be37]{display:none}}.widget-wrapper__light_bottom[data-v-a190be37]{background:linear-gradient(90deg,#0c0a0600,#0c0a0699 50.25%,#0c0a0600);bottom:0}.widget-wrapper__light_top[data-v-a190be37]{background:linear-gradient(90deg,#eeeee600,#eeeee6cc 50.25%,#eeeee600);top:0.09vh}.widget-wrapper__borders[data-v-a190be37]{border:0.09vh solid #eeeee64d;border-radius:0.74vh;bottom:0;left:0;position:absolute;right:0;top:0;transition:border-color 0.25s ease}@media (platform:mobile){.widget-wrapper__borders[data-v-a190be37]{border-radius:1.48vh}}.widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border:0.09vh solid #eeeee633;border-radius:0.65vh;height:100%;transition:border-color 0.25s ease;width:100%}.widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{align-items:center;border:0.09vh solid #eeeee60d;border-radius:0.56vh;display:flex;height:100%;justify-content:center;transition:border-color 0.25s ease;width:100%}@media (platform:mobile){.widget-wrapper__inner-bg[data-v-a190be37]{display:none}}.widget-wrapper__icon[data-v-a190be37]{align-items:center;display:flex;height:100%;justify-content:center;width:100%}.widget-wrapper_active-style[data-v-a190be37],.widget-wrapper_hoverable[data-v-a190be37]:hover{background-color:#ffffff40}.widget-wrapper_active-style .widget-wrapper[data-v-a190be37],.widget-wrapper_hoverable:hover .widget-wrapper[data-v-a190be37]{border:none}.widget-wrapper_active-style .widget-wrapper__borders[data-v-a190be37],.widget-wrapper_active-style .widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_hoverable:hover .widget-wrapper__borders[data-v-a190be37],.widget-wrapper_hoverable:hover .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0000}.widget-wrapper_active-style .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_active-style .widget-wrapper__light_top[data-v-a190be37],.widget-wrapper_hoverable:hover .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_hoverable:hover .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_content-auto-size .widget-wrapper__icon[data-v-a190be37]{flex:1 1;height:auto;width:auto}.widget-wrapper_light-hidden .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_light-hidden .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_two-borders .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{display:none}.widget-wrapper_theme-dark-white .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_theme-dark-white .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_theme-dark-white .widget-wrapper__borders[data-v-a190be37]{border-color:#0c0a061a}.widget-wrapper_theme-dark-white .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a060d}.widget-wrapper_theme-dark-white .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a060d;opacity:0.5}.widget-wrapper_theme-dim-yellow .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_theme-dim-yellow .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_theme-dim-yellow .widget-wrapper__borders[data-v-a190be37]{border-color:#ffb11033}.widget-wrapper_theme-dim-yellow .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-dim-yellow .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#eeeee60d}.widget-wrapper_theme-dim-gray .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_theme-dim-gray .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_theme-dim-gray .widget-wrapper__borders[data-v-a190be37]{border-color:#eeeee633}.widget-wrapper_theme-dim-gray .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-dim-gray .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#eeeee60d}.widget-wrapper_theme-inner-dim-gray .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_theme-inner-dim-gray .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_theme-inner-dim-gray .widget-wrapper__borders[data-v-a190be37]{border-color:#0c0a061a}.widget-wrapper_theme-inner-dim-gray .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a0633}.widget-wrapper_theme-inner-dim-gray .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a064d}.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__light_bottom[data-v-a190be37],.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__light_top[data-v-a190be37]{opacity:0}.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__borders[data-v-a190be37]{border-color:#0c0a06}.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__borders .widget-wrapper__inner-bg[data-v-a190be37]{coh-rendering-option:snap-off aa-on;left:50%;position:absolute;top:50%;transform:translate(-50%,-50%)}.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a0633}.widget-wrapper_theme-inner-dim-gray-black-border .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0c0a064d}.widget-wrapper_theme-yellow[data-v-a190be37]{box-shadow:0 0.37vh 2.222vh #ffb11033,0 0.093vh 0.185vh #00000052}.widget-wrapper_theme-yellow .widget-wrapper__borders[data-v-a190be37]{border-color:#ffb110}.widget-wrapper_theme-yellow .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border-color:#ffb11033}.widget-wrapper_theme-yellow .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#ffb1101a}.widget-wrapper_theme-white[data-v-a190be37]{box-shadow:0 1px 2px 0 #00000052,0 4px 24px 0 #eeeee633}.widget-wrapper_theme-white .widget-wrapper__borders[data-v-a190be37]{border-color:#eeeee6}.widget-wrapper_theme-white .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-white .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#eeeee60d}.widget-wrapper_theme-green[data-v-a190be37]{background:#1aae39}.widget-wrapper_theme-green .widget-wrapper__borders[data-v-a190be37]{border-color:#0000}.widget-wrapper_theme-green .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37]{border-color:#27a340}.widget-wrapper_theme-green .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#229239}.widget-wrapper_theme-green .widget-wrapper__light[data-v-a190be37]{display:none}.widget-wrapper_theme-dim-red .widget-wrapper__borders[data-v-a190be37]{border-color:#f649321a}.widget-wrapper_theme-dim-red .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-dim-red .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#f649320d}.widget-wrapper_theme-dim-red .widget-wrapper__light_top[data-v-a190be37]{background:linear-gradient(90deg,#eeeee600,#eeeee666 50.25%,#eeeee600)}.widget-wrapper_theme-red .widget-wrapper__borders[data-v-a190be37],.widget-wrapper_theme-red .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-red .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#f64932}.widget-wrapper_theme-red .widget-wrapper__light_top[data-v-a190be37]{background:linear-gradient(90deg,#eeeee600,#eeeee666 50.25%,#eeeee600)}.widget-wrapper_theme-dim-white .widget-wrapper__borders[data-v-a190be37]{border-color:#eeeee61a}.widget-wrapper_theme-dim-white .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-dim-white .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#eeeee60d}.widget-wrapper_theme-transparent .widget-wrapper__borders[data-v-a190be37],.widget-wrapper_theme-transparent .widget-wrapper__borders>.widget-wrapper__inner-bg[data-v-a190be37],.widget-wrapper_theme-transparent .widget-wrapper__borders>.widget-wrapper__inner-bg .widget-wrapper__inner-bg[data-v-a190be37]{border-color:#0000}.widget-wrapper_transparent[data-v-a190be37]{background:#0000}.controls-button[data-v-58221727]{align-items:center;display:flex;height:2.4vh;justify-content:center;position:relative;transition:all 0.25s ease;z-index:2}.controls-button-shadow[data-v-58221727]{background-color:#ffffff40;border-radius:0.19vh 0.19vh 0.74vh 0.74vh;bottom:-0.19vh;left:0;position:absolute;right:0;top:0.19vh;z-index:-1}.controls-button-hold-progress[data-v-58221727]{bottom:0;display:flex;left:0;position:absolute;right:0;top:0;z-index:99}.controls-button-content[data-v-58221727]{align-items:center;background:#d8d4cc;display:flex;flex:1 1;height:100%;justify-content:center;padding:0 0.74vh;position:relative;transition:all 0.1s ease;z-index:9}.controls-button-icon[data-v-58221727]{transition:all 0.25s ease}.controls-button-icon_esc-hover[data-v-58221727]{background:url(\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAMAAABEpIrGAAAAAXNSR0IArs4c6QAAAAlwSFlzAAAWJQAAFiUBSVIk8AAAACRQTFRFR3BM6+vf6+vn6+vf7u7m7u7m7u7m7u7l7u7m7+/n7u7m7u7mHNLc2wAAAAt0Uk5TABAgIEZff4+f3+8Z0DUEAAAAq0lEQVR42q2TUQ7EIAhERRBF7n/fTVtKFqtxN+n7MSkz00IxvQxQIYJVNbPoiTSclZt+8ZRQ14BQrBd9UIJfJ1BysuiEji5oOqV5gHvuw8AhABMfR3UHm0DMmFLi66lliM1XjXoo+JQZ4D2GSB46JY0KHodV1gL67RXg9fsjqxqwbTNG4mVlH1Tbjnr/s4zcdYLgbmG2Kxcg0UCnf9beJZYijOurR4Xg5fv8AXMTFYtK2OWcAAAAAElFTkSuQmCC\") no-repeat 50%/contain;height:1.48vh;left:50%;opacity:0;position:absolute;top:50%;transform:translate(-50%,-50%);transition:opacity 0.25s ease;width:1.48vh}.controls-button-icon_arrow[data-v-58221727]{height:1.67vh;transition:all 0.25s ease;width:1.67vh;fill:#141414}.controls-button_with-hover.clickable:hover .controls-button--text-border[data-v-58221727]{display:none}.controls-button.clickable[data-v-58221727]{cursor:pointer}.controls-button.pressed .controls-button--text-border[data-v-58221727]{display:none}.controls-button.pressed .controls-button-content[data-v-58221727]{transform:translateY(0.19vh)}.controls-button.pressed .controls-button-shadow[data-v-58221727]{opacity:0}.controls-button .disabled-mouse[data-v-58221727],.controls-button .left-mouse[data-v-58221727],.controls-button .middle-mouse[data-v-58221727],.controls-button .right-mouse[data-v-58221727]{height:2.59vh;width:2.59vh}.controls-button .rmb[data-v-58221727]{transform:scaleX(-1)}.controls-button--text[data-v-58221727]{align-items:center;color:#010106;display:flex;font-family:\"Hassle Open Sans Condensed\",var(--fallback-font);font-size:1.3vh;font-style:italic;font-weight:700;justify-content:center;line-height:69%;text-transform:uppercase;transition:all 0.25s ease}.controls-button--text-wrapper[data-v-58221727]{display:flex;flex-direction:column;height:100%;justify-content:center}.controls-button--text-border[data-v-58221727]{background-color:#01010640;height:0.19vh;margin-top:0.19vh;width:100%}.controls-button_length-1[data-v-58221727],.controls-button_length-3[data-v-58221727],.controls-button_length-5[data-v-58221727]{width:2.4vh}.controls-button_length-1 .controls-button-content[data-v-58221727],.controls-button_length-3 .controls-button-content[data-v-58221727],.controls-button_length-5 .controls-button-content[data-v-58221727]{padding:0}.controls-button_length-3[data-v-58221727]{width:3.89vh}.controls-button_length-5[data-v-58221727]{width:5.56vh}.controls-button_disabled-mouse[data-v-58221727],.controls-button_left-mouse[data-v-58221727],.controls-button_middle-mouse[data-v-58221727],.controls-button_right-mouse[data-v-58221727]{height:2.59vh;width:1.8vh}.controls-button_disabled-mouse .controls-button-shadow[data-v-58221727],.controls-button_left-mouse .controls-button-shadow[data-v-58221727],.controls-button_middle-mouse .controls-button-shadow[data-v-58221727],.controls-button_right-mouse .controls-button-shadow[data-v-58221727]{display:none}.controls-button_disabled-mouse .controls-button-content[data-v-58221727],.controls-button_left-mouse .controls-button-content[data-v-58221727],.controls-button_middle-mouse .controls-button-content[data-v-58221727],.controls-button_right-mouse .controls-button-content[data-v-58221727]{background:#0000;padding:0}.controls-button_mouse-holding .left-mouse[data-v-58221727],.controls-button_mouse-holding .middle-mouse[data-v-58221727],.controls-button_mouse-holding .right-mouse[data-v-58221727]{opacity:0.6;transition:opacity 0.15s ease}.controls-button_is-holding[data-v-58221727]{transform:translateY(0.19vh)}.controls-button_small[data-v-58221727]{height:1.48vh;position:absolute;right:0;top:0;transform:translate(30%,-50%);width:auto}.controls-button_small.controls-button_low-char .controls-button--text[data-v-58221727]{padding-bottom:0.1vh}.controls-button_small.controls-button_holding[data-v-58221727] .controls-button-bar__fill{border-radius:0.462963vh;bottom:0.092593vh;left:0.092593vh;right:0.092593vh;top:0.092593vh}.controls-button_small.controls-button_length-1[data-v-58221727],.controls-button_small.controls-button_length-3[data-v-58221727],.controls-button_small.controls-button_length-5[data-v-58221727]{width:1.59vh}.controls-button_small.controls-button_length-3[data-v-58221727]{width:2.89vh}.controls-button_small.controls-button_length-5[data-v-58221727]{width:5vh}.controls-button_small .controls-button-content[data-v-58221727]{background:#fff;padding:0}.controls-button_small .controls-button--text[data-v-58221727]{color:#010106;font-family:\"Hassle Open Sans\",var(--fallback-font);font-size:0.7vh;font-style:normal;font-weight:700;letter-spacing:0.059vh;line-height:1;text-transform:uppercase}.controls-button_gold .controls-button-content[data-v-58221727]{background:#ffb110}.controls-button_secondary .controls-button-content[data-v-58221727]{background:#44403b}.controls-button_secondary .controls-button--text[data-v-58221727]{color:#eeeee6}.controls-button_preview[data-v-58221727]{height:1.48vh;min-width:1.48vh;width:auto!important}.controls-button_preview .controls-button-content[data-v-58221727]{background:#eeeee60d;border:0.09vh solid #eeeee61a;border-radius:0.37vh}.controls-button_preview .controls-button--text[data-v-58221727]{color:#eeeee6;font-size:1.11vh;padding:0.37vh}.controls-button_is-back .controls-button-icon_esc-hover[data-v-58221727]{background-image:url(\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgBAMAAACBVGfHAAAAAXNSR0IArs4c6QAAAAlwSFlzAAAWJQAAFiUBSVIk8AAAABtQTFRFR3BMEAwACwUFDQoFCwgEDAoFDAoHDAkFDAoGLwx8XgAAAAh0Uk5TABUwXnubv+3xxsvxAAAAPklEQVR42mMYXEBZAJXPVBGAKqDe4YCmoBVdQQAhBcXGEAAVyOiAAQcMAXQtGIZiWotHiQMBzzEICzAMMgAAaUMZsSebnOEAAAAASUVORK5CYII=\")}.controls-button_is-hovered.controls-button_is-esc .controls-button-content[data-v-58221727]{background:#fb2c36}.controls-button_is-hovered.controls-button_is-esc .controls-button-icon_esc-hover[data-v-58221727]{opacity:1}.controls-button_is-hovered.controls-button_is-esc .controls-button--text[data-v-58221727]{opacity:0}.controls-button_is-hovered.controls-button_is-esc.controls-button_is-back .controls-button-content[data-v-58221727]{background:#f5f5f4}.controls-button_holding .controls-button--text-border[data-v-58221727],.controls-button_holding .controls-button-shadow[data-v-58221727]{display:none}.controls-button_holding.pressed .controls-button-content[data-v-58221727]{transform:none}.controls-button_disabled[data-v-58221727]{pointer-events:none}.controls-button_disabled .controls-button-shadow[data-v-58221727]{opacity:0}.controls-button_disabled .controls-button-content[data-v-58221727]{background:#292524}.controls-button_disabled .controls-button--text[data-v-58221727]{color:#eeeee633}.controls-button_disabled .controls-button--text-border[data-v-58221727]{display:none}.controls-button_hide-background .controls-button-content[data-v-58221727]{background:#0000}.controls-button_hide-background .controls-button--text-border[data-v-58221727],.controls-button_hide-background .controls-button-shadow[data-v-58221727]{display:none}",_PI_ICONS={"Menu": [32, 32, ["M0 0H14.2222L16 16L0 14.2222V0Z", "M0 17.7778L16 16L14.2222 32H0V17.7778Z", "M17.7778 0H32V14.2222L16 16L17.7778 0Z", "M16 16L32 17.7778V32H17.7778L16 16Z"]], "Organization": [48, 32, ["M24 16c4.26 0 7.714-3.582 7.714-8S28.261 0 24 0c-4.26 0-7.714 3.582-7.714 8s3.453 8 7.714 8zM24 16c-4.092 0-8.016 1.686-10.91 4.686-2.893 3-4.519 7.07-4.519 11.314h6.421c.5-3.274 1.628-6.642 3.512-8.889-.812 1.884-1.659 5.342-1.132 8.889h13.902c.527-3.547-.32-7.005-1.132-8.889 1.884 2.247 3.013 5.615 3.512 8.889h5.775c0-4.244-1.626-8.313-4.52-11.314C32.017 17.686 28.093 16 24 16zM6.75 10.667c0 3.162 1.96 5.842 4.669 6.766A18.862 18.862 0 0 1 15 14.815 11.79 11.79 0 0 1 12.857 8c0-1.574.304-3.074.853-4.441a6.53 6.53 0 0 0-.21-.003c-3.728 0-6.75 3.183-6.75 7.11zM5.053 32c.029-.194.062-.386.098-.576.141-4.978 2.11-9.72 5.515-13.252l.096-.099c-2.56.559-4.932 1.894-6.808 3.87C1.422 24.61 0 28.228 0 32h5.053zM34.29 3.559l.21-.003c3.728 0 6.75 3.183 6.75 7.11 0 3.163-1.96 5.843-4.669 6.767A18.862 18.862 0 0 0 33 14.815 11.79 11.79 0 0 0 35.143 8c0-1.574-.303-3.074-.853-4.441zM44.046 21.943c-1.876-1.976-4.248-3.311-6.808-3.87l.096.1c3.405 3.53 5.374 8.273 5.515 13.25.036.191.069.384.098.577H48c0-3.772-1.422-7.39-3.954-10.057z"]], "Family": [42, 32, ["M42 7.43279L31.5815 11.0343L32.2018 12.2376C33.0845 13.9525 32.2338 16.0702 29.9482 16.6867C29.9193 16.696 26.7535 17.5204 25.792 14.7268L24.8653 12.0265L27.5023 9.46729L20.9952 0L14.4881 9.46729L17.1251 12.0265L16.1984 14.7268C15.5986 16.4698 14.3114 17.0574 12.0302 16.6366C11.7811 16.5188 10.4802 16.4642 9.74418 14.9098C9.33795 14.054 9.35477 13.0805 9.78865 12.2376L10.4076 11.0354L0 7.4316L4.64346 24.8366H15.5626L20.9952 19.5666L26.4278 24.8366H37.3494L42 7.43279Z", "M17.8074 26.0294L20.9896 22.9425L24.1717 26.0294L20.9896 29.1163L17.8074 26.0294Z", "M15.5626 27.2244L4.64346 24.8366L4.99545 32H20.9952L15.5626 27.2244Z", "M37.3494 24.8366L26.4278 27.2244L20.9952 32H36.995L37.3494 24.8366Z"]], "Character": [32, 32, ["M24 8C24 12.4183 20.4183 16 16 16C11.5817 16 8 12.4183 8 8C8 3.58172 11.5817 0 16 0C20.4183 0 24 3.58172 24 8Z", "M26.0113 32H32C32 27.7565 30.3143 23.6869 27.3137 20.6863C24.3131 17.6857 20.2435 16 16 16C11.7565 16 7.68688 17.6857 4.68629 20.6863C1.68571 23.6869 0 27.7565 0 32H6.65881C7.17634 28.7259 8.34695 25.3575 10.3003 23.1111C9.45815 24.9955 8.58027 28.4528 9.12668 32L23.5435 32C24.0899 28.4528 23.212 24.9955 22.3698 23.1111C24.3232 25.3575 25.4938 28.7259 26.0113 32Z"]], "Vehicle": [54, 20, ["M27 0L23.3582 0.378946C15.1772 1.22995 7.24287 3.65061 0 7.50509L3.375 14.1763H6.88829C7.48759 11.493 9.90843 9.4856 12.8036 9.4856C15.6988 9.4856 18.1196 11.493 18.7189 14.1763H36.138C36.7373 11.493 39.1582 9.4856 42.0533 9.4856C44.9485 9.4856 47.3693 11.493 47.9686 14.1763H50.625L54 9.17289C49.2751 3.16879 39.6562 3.3356 35.4375 4.16949L27 0ZM2.4917 8.11938L34.5542 5.10139L26.9202 1.32903L23.6253 1.67187C16.2234 2.44184 9.04477 4.63191 2.4917 8.11938Z", "M12.9111 19.9788C15.3964 19.9788 17.4111 17.9876 17.4111 15.5314C17.4111 13.0751 15.3964 11.0839 12.9111 11.0839C10.4259 11.0839 8.41113 13.0751 8.41113 15.5314C8.41113 17.9876 10.4259 19.9788 12.9111 19.9788Z", "M42.0675 20C44.5527 20 46.5675 18.0089 46.5675 15.5525C46.5675 13.0963 44.5527 11.1051 42.0675 11.1051C39.5822 11.1051 37.5675 13.0963 37.5675 15.5525C37.5675 18.0089 39.5822 20 42.0675 20Z"]], "Buildings": [28, 32, ["M14 0L0 9.84615H28L14 0Z", "M0 14.5799V32H16.3333V19.6923H23.3333V32H28V10.0355L0 14.5799ZM11.6667 19.6923H4.66667V27.0769H11.6667V19.6923Z"]], "Other": [35, 10, ["M10 5C10 7.76142 7.76142 10 5 10C2.23858 10 0 7.76142 0 5C0 2.23858 2.23858 0 5 0C7.76142 0 10 2.23858 10 5Z", "M22.5 5C22.5 7.76142 20.2614 10 17.5 10C14.7386 10 12.5 7.76142 12.5 5C12.5 2.23858 14.7386 0 17.5 0C20.2614 0 22.5 2.23858 22.5 5Z", "M35 5C35 7.76142 32.7614 10 30 10C27.2386 10 25 7.76142 25 5C25 2.23858 27.2386 0 30 0C32.7614 0 35 2.23858 35 5Z"]], "Favorite": [22, 18, ["M16.1562 0C13.5504 0 11.8762 1.68338 11 3.19585C10.1238 1.68338 8.44959 0 5.84375 0C2.53675 0 0 2.50049 0 5.8169C0 9.41294 3.17814 11.8618 7.924 15.5697C10.2478 17.3837 10.3971 17.5215 11 18C11.492 17.6095 11.7643 17.3743 14.076 15.5697C18.8219 11.8618 22 9.41294 22 5.8169C22 2.50053 19.4633 0 16.1562 0Z"]]},_PI_FREE="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPUAAACdCAMAAABbyM5gAAAA5FBMVEUAAAD///+AgID//4D///+qqqr//6r///+/v7///7/////MzMz//8z////V1dX//9X////b29v//9v////f37/f39///9/////j48bj4+P//+P////m5szm5ub//8z//+b////o6NHo6Oj//9H//+j////q6tXq6ur//9X//+r////r69jr6+v//9j//+vt7cjt7dvt7e3//9v//+3u7szu7t3u7u7//93//+7v78/v79/v7+///9///+/w8NLw8OHw8PD//+H///Dx8dXx8ePx8fH//+P///Hy8tfy8uT//+Ty8tkaipk6AAAATHRSTlMAAQICAgMDAwQEBAUFBQYGBgcHBwgICAgJCQkJCgoKCgoLCwsLCwwMDAwMDQ0NDQ4ODg4ODw8PDw8QEBAQEBEREREREhISEhITExMUTI/YiAAAAAFiS0dEAf8CLd4AAAtRSURBVHja7Z1bV+JYEIVJgyB3gRGExkbsNMqgdAAjFwPpmExM4P//n3mZR/fudWodjvQs69XVnaRIzvmya1clkzEb1tdd10J/qzdzmf9jtOIJujBrEA+sP/W6rNptFf2t6Hll9LeL0IE/9Kknw+rvbXSOuXHUhvl43lTQ32q+c9o3fjOZFVA+rpMhzMckasJ8uDgfJxHFjQ9PsBnBH8zqxzcwH/fR5Ulfc26876K/5d1fdXgD7+bwBu5G8HmxmpcncN939nB1zo5Tkg+f5GOBnpdMO7Q//qJr4QqfYDqG+bCTPvox8w7OR3UzL5han8/QXwqLGK5G1WBdwIsfvj8GUQ/l4+xhWzdzydneNVyNhnu8Oj+84nxsl+d48cM00w/7ZjbwwsYvwRv4gFfnYUp2qxDmo7Rew8M1wzHOx0bjPZB3UogXJW9XluxWQ7Z74/ujtFzCw9V3k6y+x/n6ALePM5KPoudL8NPqR3j3HvuYZhbPZX0/dCNZQtz6ehjjE/wH52P1AmnmIsD56ITw9SRn+22NuPWCcYvlo5vifPxIuppx3OoEtr4FLjc5wBM83wTw3aoZz/ANnODXk1EM8fP8yauSBxoerqTMMl8PI7ziHHpwwV+GNXh/BHO46/fiW5wP/LpWmG9gPmre45naNdcjjFu9wzgLH+i0A0+Q4GfdX+TR366i7/BwdoDzMV0rvq4VVlFdgp+ddELwE+P4guCn52DaDWyszfiKr2vW6PAV38BxA+djiU8wuYMneBvD5+Vsuq1JcLzl3youcN0DXh7swzX63wozjOOV7Rri52U8wj8YxvHcZFfHNOOcq11zycf42UyE+Bm14OE2G3y4V4KfAcTx7MiD6beU8bO4xbjVjLF4NJSJR6XluizZrfo+ycd7r2sUPydpTyIeNaInkXg0+oXT767KZLeCh7vy36M7KX5O8G5V3GwxfoZQPLKIeMTwszhzS2r5EOJnprsnOK4dPzOdEItpN3i3ej8fuTHZrcju3UhcnI+E4HiMd+/ZFuOW/xPm49K/UcwHwa0sy8czoZmA7d42PJwd4Xw4LzAf5fWU7N7v5YPhVu9AcGuP1T73FefDJ/mIRlhMC2FpMD/Fz8v7+Si4TO3b4BPcOzgfaR9rEcEFPNwOPy9MPBr4V3jv8d5L//VhiOXZpE3yAfmnlT7IxCOSj9UTFhd9+HYId+8mPkFZPkq7TRHTHanlRtcS8ajyPCsK8oFu4JTg5wGrOQ7GrcrLCp/gK1ODuyIcd3E+1HG8nTp5jOM4H48hfF2jarDPcBy+nmTvvYbaNTP1s0RwvBVN8Q0sVoNhPho7nI+er1gtYDiem+7bEhxvStXggKnB8HB1b6IomTUxbtF8PKZY7VsyHMf56EVEDQ7w4QiOI/wkal+M8aKXYnHxDi/4hcUOHq62nSK1z+oE8Hmxbv2W2jVnhTguFI+yNsFxB+O4XvGI1OqyTDxy4wsJfjbjkaiW+3MjwvELZdwS1i7PHFLL9VxSy2W7VVcRP//bDOqKuFUJXnA+0qkMP0OSD4KfwZ1MPPIudOLnDi6XrURkJWT4WXLdkj4cL5HdiuVj+kZq2yIroXVNcPyO5GOB84F277yodsmthC2ZeIRf17q4lvtltCU0o7p7czEN3x9MPCK1OmYlJOKRxcSj263i7s3ENKEanOnGRP3E4lHRXeF8YDWYiWkgqBlBZiUkanCGqsEhFJ/zpHbJ8gFOMCL4uR+RWi7GzyXGz4sA4memE4rwszBdK5pVGH7Wo2eYj6sU17Z/JFfwcLMdxs8X+DovUIMZjjP8PB0rYWmNa9vq4hFRg63RHhdX569QvajK1GBrGHZgPh69miQfAD/9Fyg3dfe4eEbU4JwTwteTygbj+GV4L1GDcwTH0ftTgtU+H6ufrTemBmPcmmI1uLJysbgYYPz85ncVxSOifubnyaUEx5kXdhAxHMfiorvAh9uOvqj90JfJHKqfgwPxBv+DzQirDdw+GgF+XnrYG0xx3FXFT4vgJxXT0u/4B4tFnSx1huPYnGERHMc/NRHTcC03JviZ/MC4hcWjgkNwfPdTI34KcbzgRqLapRDH845MPFIPVss9RicLqeXaAcFxnZ1fcishruXOfVy79OZCKyHcvfPKFlpe28b4ScSj7E3cl+AnU4OZeDQYK14zF49iLC4SK2GT9OVS8WhHSmEOq20rXrS4k0VoJYy0WwnVd++yv4U82H7DtZhhwmq58IEubwh++kwNxm9D96o4nndk+NmKHkVq8CPBz6XL8DMryAf4F8athAMzVkIWDD+ZGvw3vj+YGlz3pxI12LKJGqxcy6WdLKSxvJeMSCcL/MHOXdLJ4uMFv+0P9NVyMwP9VkIxfsqshBIcrxErIcFP/VZCqgarWgmlcRQr4eIIVsKqvmuuhhtJY7llJ6STheRDZkawBjpbFwsLmZh2meB83JBOlgf8ulYh+NnyNbYuWt/31/qthDgf30xZCekDnToYP2VWwvJ6+fFWQha0lss6WVgf6ivrZJGIR6CTRSoeSTt7widRJ8uI4CexEqrjJwtay8XiEW0sJ3OeaC0Xi0fq+CkVj4SN5b/pQ8WdPYGtr3ZJdytiraxHuFOhhztZGI4X5h6xEv6Etdy2zgc6OyaN5UQNrvsubqSObUx30RXGcawGVzZTeDh1Li1S8YjhJxYXWScLFo+yA6GV0FW/BSzIP0QNtuykJ6nlVr0noRrcxrDgaXwFEeMnVoMpfj4viJhmW4LXE/X4jZWwJNitjmQl1Dgmp5/i7fSBWAlJLZfXLg1ZCVlwK6Ft0kpI8POLspWQLurCxnKzVkJLcy0Xi0dsDMoRrIQFrVZCFsLGcoafNQ+LR8LGcnO1XDaVkOH4zNfdyaIZx4mVkKnBUish6exh6mdTubOH7VbESnhGrIQ1uZUQ/TNmJdSrBnf0WwlZZ89lODJjJaTBapdv0sZyUR8qsxL2fb1TK/ETtvMwH+u3EpZdguPKVkLp7s2shMSMcBJWQukCx8SjOyl+iqYSWlrxk0UzdkRq8H30lwQ/2ZwnrWowi/M1rm03WCO1bCrh+XxVJe+TZuZK545iJbTJVEJDVkK6e8ushFwN1m4l1HsDVMM/w0qocfIunUpYPYKVkDZSMyvhQONuJbYSPhOaOYKVcHau76Kb8Swvws9INCRcPpWwqe+a2VBs6Sctxr9EQ7HJbqV59+69abcS9k7BSsijZPAbNRYTjwh+6q3lsmCN5ayTZeYZmkp4hDhKJ4s5K6Fs9xYOxe5GQ1zbDtlQbLjAsVqu1sjep1cSHK/vZpJv1JhTg1kIpxJSK6F4KuGVmZu7EhD8TGT4ycbC8E4WM9fMape8k0X0jZrcnXcC4hHHcdlQbFLLpTiuEz9ZSK2EZCohHYp9CuIRq+Ve/MlWQqF4JPxGTaYbnoCVkGKJ1Eq4qwtw3JyV8HeXjXFc1FgunUpoDD+lON6WTSU011gujFOyEl4ZumaKn6yzR/9UwtxkZei+P8JUwsrzQuuQcO3BrYT6G8tdQ1ZCuns/MhxfYRz/pb2TxRyO9/+nVkIWTA2+Jg80x3HJUGyr638zheNHGIodKn6T5bf50I3jZCi2i6fw0aHY4qmEhnC8nRAroewbNSdhJaThyYaEU/yUfqPm1hiOw/pkdUusldFE8o2aM2Et11jwodhkSDj7wLEvquUai6NYCU8BP1mw3Ur4jRrJUGyjUVy94CHhgWgMCrMSmhOP2AN9FCvh4OOthCyoeERql7c2XPCNTSWUBmksZ7VcFoUp/cDxxz/QUiuh9HDGapfsgSZDsZkaLN0cTarBEvEoe+M3dB/OWO2SBRuKXWloN+YXJs7Hq8GZdnQC24f5Z9rKfMZnfMZnfMZnfIbB+BekuwFk9aexhgAAAABJRU5ErkJggg==";
// Общий отрисовщик: разметка, классы и геометрия оригинального PlayerInteraction
function _ahkPI(box, items, o) {
    var P = 'data-v-96e76c6f', L = 'data-v-cf224ad7', open = -1, hover = null, lhover = null, page = 0;
    var favs = []; try { favs = JSON.parse(localStorage.getItem('ahkRadialFav')) || []; } catch (e) {}
    function E(p, cls, v, css, text) {
        var e = document.createElement(cls === 'style' ? 'style' : /__sector|favorite__icon/.test(cls) ? 'img' : 'div');
        e.className = cls; if (v) e.setAttribute(v, ''); e.style.cssText = css || '';
        if (text !== undefined) e.textContent = text;
        p.appendChild(e); return e;
    }
    function icon(p, name, cls) {
        var i = _PI_ICONS[name] || _PI_ICONS.Menu, ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
        s.setAttribute('viewBox', '0 0 ' + i[0] + ' ' + i[1]); s.setAttribute('width', i[0]); s.setAttribute('height', i[1]);
        s.setAttribute('class', cls); s.setAttribute(P, '');
        s.setAttribute({ Menu: 'data-v-b32c2421', Organization: 'data-v-6129fd03', Family: 'data-v-369dac62', Character: 'data-v-6f9a0bc2', Vehicle: 'data-v-824e2dd9', Buildings: 'data-v-62a1b58a', Other: 'data-v-6fe03e6a', Favorite: 'data-v-4e0b4c3d' }[name] || 'data-v-b32c2421', '');
        i[2].forEach(function(d) { var q = document.createElementNS(ns, 'path'); q.setAttribute('d', d); q.setAttribute('fill-rule', 'evenodd'); s.appendChild(q); });
        p.appendChild(s);
    }
    function at(r, deg) { var a = deg * Math.PI / 180; return { x: r * Math.sin(a), y: -r * Math.cos(a) }; }
    function tr(c, rot) { return 'transform:translate(' + c.x + 'vh,' + c.y + 'vh)' + (rot === undefined ? '' : ' rotate(' + rot + 'deg)') + ';'; }
    function sound(n) { if (window.playSound) window.playSound('player_interaction/' + n + '.mp3'); }
    function saveFav() { try { localStorage.setItem('ahkRadialFav', JSON.stringify(favs)); } catch (e) {} draw(); }
    function img(p, cls, v, name, css) { E(p, cls, v, css).src = o.img(name); }
    function draw() {
        box.textContent = '';
        E(box, 'style').textContent = _PI_CSS.replace(/url\(["']?\.\/([^)"']+)["']?\)/g, function(m, n) { return 'url("' + o.img(n) + '")'; });
        var root = E(box, 'iface-container player-interaction', P), c = E(root, 'player-interaction__container', P);
        var folder = open >= 0 ? items[open] : null;
        [[-32.5,-7.5],[-43.5,15],[-47.5,37.5],[-45.5,60],[-37,82.5],[116.75,-7.5],[128,15],[132,37.5],[130,60],[121.25,82.5]].forEach(function(q, i) {
            var f = E(c, 'player-interaction-favorite', P, 'left:' + (window.innerWidth > 1200 ? q[0] : q[0] + (q[0] > 0 ? -5 : 5)) + '%;top:' + q[1] + '%');
            if (!favs[i]) return img(f, 'player-interaction-favorite__icon', P, 'favorite_disable.svg');
            E(f, 'player-interaction-favorite__title', P, '', favs[i].name);
            var h = E(f, 'player-interaction-favorite__container', P);
            icon(h, 'Favorite', 'player-interaction-favorite__like');
            h.onclick = function(e) { e.stopPropagation(); favs[i] = null; sound('favourite'); saveFav(); };
            f.onclick = function() { o.pick(favs[i].action); };
        });
        if (folder) {
            var layer = E(c, 'player-interaction-layer', L), list = folder.items.slice(page * 16, page * 16 + 16);
            if (o.edit && list.length < 16) list.push({ name: '+', add: true });
            list.forEach(function(it, i) {
                var deg = open * 45 - 11.25 + i * 22.5, pos = at(33.23, deg), sec = 22.5 * (i + 2 * open) - 180 / 7;
                var b = E(layer, 'player-interaction-layer__item', L, tr({ x: pos.x * 1.02, y: pos.y * 1.02 }), it.name);
                var s = null;
                b.onmouseenter = function() { lhover = it; sound('wheel'); s = E(layer, 'player-interaction-layer__sector', L, tr(pos, sec)); s.src = o.img('layer_option_hover.svg'); };
                b.onmouseleave = function() { if (s) s.remove(); };
                b.onclick = function() { sound('click-fast'); if (o.edit) o.select(folder.items, page * 16 + i, it.add); else o.pick(it.action); };
            });
        }
        var sel = null;
        if (folder) img(c, 'player-interaction__sector', P, 'option_active.svg', tr(at(20.5, open * 45), open * 45));
        for (var n = 0; n < 8; n++) (function(n) {
            var it = items[n], pos = at(21.5, n * 45);
            if (!it) {
                E(c, 'player-interaction__sector', P, 'height:16vh;' + tr(at(20.76, n * 45), -45 * n)).src = _PI_FREE;
                if (o.edit) { var plus = E(c, 'player-interaction__item', P, tr(pos)); E(plus, 'player-interaction__title', P, '', '+'); plus.onclick = function() { o.select(items, items.length, true); }; }
                return;
            }
            var on = n === open, b = E(c, 'player-interaction__item' + (open >= 0 && !on ? ' player-interaction__item_disable' : ''), P, tr(pos));
            icon(b, it.icon, 'player-interaction__icon' + (on ? ' player-interaction__icon_active' : ''));
            E(b, 'player-interaction__title' + (on ? ' player-interaction__title_active' : ''), P, '', it.name);
            var s = null;
            b.onmouseenter = function() { sound('wheel'); if (!on) { s = E(c, 'player-interaction__sector', P, tr(at(20.5, n * 45), n * 45)); s.src = o.img('option_hover.svg'); } };
            b.onmouseleave = function() { if (s) s.remove(); };
            b.onclick = function() {
                sound('click'); if (o.edit) o.select(items, n);
                if (it.items) { open = n; page = 0; lhover = null; draw(); } else if (!o.edit) o.pick(it.action);
            };
        })(n);
        var mid = E(c, 'player-interaction__inner', P), pages = folder ? Math.max(1, Math.ceil(folder.items.length / 16)) : 1;
        if (folder) { E(mid, 'player-interaction__subtitle', P, '', 'Страница ' + (page + 1) + '/' + pages); E(mid, 'player-interaction__option', P, '', folder.name); }
        var bar = E(mid, 'player-interaction__buttons', P);
        function key(k, text, fn, parent, css) {
            var V = 'data-v-58221727', C = 'data-v-3910a859', W = 'data-v-a190be37';
            function r(n) { return 'border-radius:' + (8 - n) / 10.8 + 'vh;border-width:' + 1 / 10.8 + 'vh;'; }
            var w = E(parent || bar, 'controls-button__container player-interaction__buttons-container', C, 'cursor:pointer;' + (css || ''));
            w.setAttribute(P, '');
            var b = E(w, 'controls-button controls-button_length-' + k.length, V);
            var c = E(b, 'widget-wrapper widget-wrapper_theme-inner-dim-gray-black-border controls-button-content', W, r(0)); c.setAttribute(V, '');
            E(E(E(c, 'widget-wrapper__borders', W, r(0)), 'widget-wrapper__inner-bg', W, r(1)), 'widget-wrapper__inner-bg', W, r(2));
            E(E(E(c, 'widget-wrapper__icon', W), 'controls-button--text-wrapper', V), 'controls-button--text', V, '', k);
            E(w, 'controls-button__container-text', C, '', text);
            w.onclick = function(e) { e.stopPropagation(); fn(); };
        }
        key('Esc', folder ? 'Назад' : 'Закрыть', api.back);
        if (pages > 1) key('E', 'ДАЛЕЕ', api.next, bar, 'margin-left:1.48vh;');
        if (folder && !o.edit) key('H', 'В ИЗБРАННОЕ', api.fav, mid, 'margin-top:1.48vh;');
    }
    var api = {
        draw: draw,
        back: function() { if (page > 0) page--; else if (open >= 0) open = -1; else return o.close(); draw(); },
        next: function() { if (open >= 0 && (page + 1) * 16 < items[open].items.length) { page++; draw(); } },
        fav: function() {
            if (open < 0 || !lhover || lhover.add) return;
            for (var i = 0; i < 10; i++) if (!favs[i]) { favs[i] = { name: lhover.name, action: lhover.action }; sound('add-favourite'); return saveFav(); }
        }
    };
    draw(); return api;
}
(function() {
    if (window.__ahkRadialOff) window.__ahkRadialOff();
    var cfg = RADIAL_MENU, root = null, pi = null;
    if (!cfg || !cfg.key || !cfg.items || !cfg.items.length) return;
    function cursor(on) { try { window.setCursorStatus('AhkRadial', on); window.setChatIsInactive(on); } catch (e) {} }
    function close() { if (!root) return; root.remove(); root = null; cursor(false); if (window.playSound) window.playSound('player_interaction/close.mp3'); }
    function show() {
        root = document.createElement('div');
        root.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:99999;display:flex;align-items:center;justify-content:center;user-select:none;font-family:'Hassle Open Sans','Open Sans',sans-serif;";
        document.body.appendChild(root);
        pi = _ahkPI(root, cfg.items, {
            img: function(n) { return 'assets/' + n; },
            close: close,
            pick: function(a) { close(); setTimeout(function() { _runMenuAction(a); }, 100); }
        });
        cursor(true); if (window.playSound) window.playSound('player_interaction/open.mp3');
    }
    function onInput(e) {
        if (root && e.type === 'keydown') {
            var f = { Escape: 'back', KeyE: 'next', KeyH: 'fav' }[e.code];
            if (f) { e.preventDefault(); e.stopImmediatePropagation(); pi[f](); return; }
        }
        if (e.repeat || (e.type === 'keydown' && _hkTyping(e)) || !_hkMatch(e, cfg.key)) return;
        e.preventDefault();
        if (root) close(); else show();
    }
    var events = ['keydown', 'mouseup', 'wheel'];
    events.forEach(function(t) { window.addEventListener(t, onInput, true); });
    window.__ahkRadialOff = function() { close(); events.forEach(function(t) { window.removeEventListener(t, onInput, true); }); };
})();

// Обработчик горячих клавиш
window.addEventListener('keydown', function(e) {
    if (MENU_KEY && !e.repeat && !_hkTyping(e) && _hkMatch(e, MENU_KEY)) {
        sendChatInput('/dahk');
    }
    // Прямые биндинги пунктов меню — теперь обрабатываются в _menuBindsDispatch (capture, клавиатура + мышь)

    // Хоткей свапа тазер ↔ дигл теперь регистрируется в LoadAhk.js
    // на основе настройки SWAP_KEY из установщика.
    // Прямые хоткеи здесь убраны — не дублируем.

}, true); // HK-CAPTURE: хоткеи ловим в фазе перехвата — диалог/поле не может съесть событие через stopPropagation

window.addEventListener('keydown', function(e) {
    // ==================== ALT — ПОКАЗАТЬ/СКРЫТЬ КУРСОР ПРИ ОТКРЫТОЙ КОНСОЛИ ====================
    if (e.keyCode === window.KEY_CODE_ALT) {
        const consoleRef = window.App && window.App.$refs && window.App.$refs.console;
        if (consoleRef && consoleRef.isOpened) {
            window.cursorStatus = !window.cursorStatus;
            window.setCursorStatus('Console', window.cursorStatus);
        }
    }
});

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

// ── Поиск ника по ID из актуального списка игроков ────────────────────────
// Возвращает строку-ник или null. Список живёт в window._mvdPlayerList и
// обновляется движком через onUpdatePlayersList (каждые ~30с + по запросу).
function getNickByIdFromList(id) {
    try {
        const list = window._mvdPlayerList;
        if (!list) return null;
        const strId = String(id);
        if (list.local && String(list.local.id) === strId) return list.local.name;
        if (Array.isArray(list.players)) {
            const found = list.players.find(p => String(p.id) === strId);
            return found ? found.name : null;
        }
        return null;
    } catch (e) { return null; }
}

// ── Поиск ID по нику из актуального списка игроков ────────────────────────
// Возвращает числовой/строковый ID или null. Используется там, где раньше
// отправлялась команда /id <ник> ради получения ID через ответ чата.
function getIdByNickFromList(nick) {
    try {
        const list = window._mvdPlayerList;
        if (!list || !nick) return null;
        if (list.local && list.local.name === nick) return list.local.id;
        if (Array.isArray(list.players)) {
            const found = list.players.find(p => p.name === nick);
            return found ? found.id : null;
        }
        return null;
    } catch (e) { return null; }
}

// ── Полная информация об игроке по ID из списка ────────────────────────────
// Возвращает { nick, level, device } где device = 'Radmir' (ПК) или 'Hassle' (телефон).
// Все поля null если игрок не найден в списке.
function getPlayerInfoFromList(id) {
    try {
        const list = window._mvdPlayerList;
        if (!list) return { nick: null, level: null, device: null };
        const strId = String(id);
        let player = null;
        if (list.local && String(list.local.id) === strId) {
            player = list.local;
        } else if (Array.isArray(list.players)) {
            player = list.players.find(p => String(p.id) === strId) || null;
        }
        if (!player) return { nick: null, level: null, device: null };
        return {
            nick:   player.name   || null,
            level:  player.level  != null ? player.level : null,
            device: player.mobile ? 'Hassle' : 'Radmir'
        };
    } catch (e) { return { nick: null, level: null, device: null }; }
}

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
                if (message.includes('отказался от Вашего предложения') ||
                    message.includes('Игрок слишком далеко') ||
                    message.includes('Такого игрока нет')) {

                    if (_docCheckActive) {
                        console.log('[MVD] 🚫 Проверка документов отменена (отказ/далеко/нет игрока)');
                        _docCheckCleanup();
                        _docCheckHideNotif();
                    }

                    // Гонка: сервер может ответить "слишком далеко" / "такого игрока нет" РАНЬШЕ, чем showDocCheckPrompt() успеет выставить docCheckActive = tr...
                    _docCheckAbortedTargetId = (_docCheckTargetId !== -1)
                        ? _docCheckTargetId
                        : (giveLicenseTo || -1);
                    _docCheckAbortedAt = Date.now();
                }
            }
            // КОНЕЦ ОТМЕНЫ ПОДТВЕРЖДЕНИЯ ОБНОВЛЕНИЕ ID НАПАРНИКА ПО НИКУ (/id ник) Ловим ответ /id partnerNick при авто-обновлении, скрываем из чата.
            if (_partnerNickSearch && _partnerNickSearchTarget && typeof message === 'string') {
                // Формат: "1. {COLOR}Nick{COLOR}, ID: X, ..." или "1. Nick, ID: X, ..."
                const _pNickMatch = message.match(
                    /^\d+\.\s*(?:\{[A-Fa-f0-9]{6,8}\})*([A-Za-z0-9_]+)(?:\{[A-Fa-f0-9]{6,8}\})?,\s*ID:\s*(\d+),/
                );
                if (_pNickMatch) {
                    const _foundNick = _pNickMatch[1];
                    const _foundId   = _pNickMatch[2];
                    if (_foundNick === _partnerNickSearchTarget) {
                        // Это наш напарник — обновляем ID если изменился после рекоша
                        _partnerNickSearch = false;
                        _partnerNickSearchTarget = null;
                        if (String(_foundId) !== String(partnerId)) {
                            const _oldId = partnerId;
                            partnerId = _foundId;
                            console.log(`[PARTNER] 🔄 ID напарника обновлён: ${_oldId} → ${_foundId} (${partnerNick})`);
                            snAdd(`[1, "Напарник", "${partnerNick}: ID ${_oldId}→${_foundId}", "00FF00", 3000]`);
                        } else {
                            console.log(`[PARTNER] ✅ Напарник в сети: ${partnerNick}[${partnerId}]`);
                        }
                    } else {
                        // Другой игрок с похожим ником — ждём дальше (может прийти несколько строк)
                        console.log(`[PARTNER] /id ник — пропуск: ${_foundNick} ≠ ${_partnerNickSearchTarget}`);
                    }
                    return; // Блокируем строку numbered-list из чата (любую, пока ищем)
                }
                // "Совпадений не найдено" — напарник вышел из игры
                if (message.includes('Совпадений не найдено')) {
                    _partnerNickSearch = false;
                    _partnerNickSearchTarget = null;
                    console.log(`[PARTNER] ⚠️ Не удалось определить напарника: "${partnerNick}" не найден`);
                    snAdd('[1, "Напарник", "Не удалось определить напарника", "FF4400", 5000]');
                    return; // Блокируем "Совпадений не найдено" из чата
                }
            }
            // ==================== КОНЕЦ ОБНОВЛЕНИЯ ID ПО НИКУ ====================
            // ========== ФИЛЬТРАЦИЯ СООБЩЕНИЙ ==========
            if (shouldBlockMessage(message)) {
                console.log('[FILTER] ✋ Сообщение заблокировано');
                return;
            }
            // ==================== ОТСЛЕЖИВАНИЕ ПОГОНИ ====================
            if (typeof message === 'string' && currentScanId) {
                // Погоня началась или присоединились
                if (message.includes('Вы начали погоню за игроком') ||
                    message.includes('Вы присоединились к погоне')) {
                  
                    isInActiveChase = true;
                    console.log('[CHASE] 🚨 Погоня активна - /pg отключен');
                  
                    // Открываем синее уведомление
                    openChaseNotification(currentScanId);
                }
              
                // Преступник ушел от погони
                if (message.includes('Разыскиваемый ушел от погони!')) {
                    isInActiveChase = false;
                    console.log('[CHASE] ⚠️ Преступник ушел - /pg возобновлен');
                  
                    // Возвращаем красное уведомление
                    openTrackingNotification(currentScanId);
                }

                // ── Игрок вышел из игры во время погони: показываем обратный отсчёт ──
                // Сообщение сервера: "Игрок за которым Вы вели погоню вышел из игры.
                //                    У него есть X секунд, чтобы вернуться в игру."
                const exitChaseMatch = message.match(
                    /Игрок за которым Вы вели погоню вышел из игры[^.]*\.\s*У него есть (\d+) секунд/
                );
                if (exitChaseMatch) {
                    const returnSecs = parseInt(exitChaseMatch[1]);
                    const exitLabel  = trackingNickname
                        ? `${trackingNickname} — вернётся через`
                        : `Подозреваемый — вернётся через`;
                    console.log(`[CHASE] ⚠️ Игрок вышел из игры — ${returnSecs} сек на возвращение`);
                    try {
                        const _snExit = getZkmSN();
                        if (_snExit && typeof _snExit.addTimer === 'function') {
                            _snExit.addTimer(`[1, "Вышел из игры", "${exitLabel}", "FF6729", ${returnSecs}]`);
                        }
                    } catch(_e) {}
                }
            }
            // ==================== КОНЕЦ ОТСЛЕЖИВАНИЯ ПОГОНИ ====================

            // ==================== ПИК НИКА ИЗ /id ====================
            // Ловим ответ сервера на /id: "Ник, ID: 43, уровень: 44, PING: 59, клиент: RADMIR (PC)"
            // Поддержка CLEO-префикса времени: "[17:59:42:606]: Ник, ID: ..."
            if (typeof message === 'string' && currentScanId) {
                const idInfoMatch = message.match(/(?:^\[\d{2}:\d{2}:\d{2}(?::\d+)?\]:\s*)?([A-Za-z0-9_]+),\s*ID:\s*(\d+),/);
                if (idInfoMatch && idInfoMatch[2] === String(currentScanId)) {
                    const nick = idInfoMatch[1];
                    if (nick !== trackingNickname) {
                        trackingNickname = nick;
                        trackingName = `Отслеживание | {00FF00}${nick}[${currentScanId}]`;
                        console.log(`[TRACKING] 👤 Ник получен: ${nick}`);
                        // Если уведомление уже открыто без ника — обновляем
                        if (trackingNotificationOpen || chaseNotificationOpen) {
                            openTrackingNotification(currentScanId);
                        }
                    }
                }
            }
            // ==================== КОНЕЦ ПИКА НИКА ====================

            // ==================== ПИК НИКА НАПАРНИКА ИЗ /id ====================
            if (typeof message === 'string' && _awaitingPartnerId && window._pendingPartnerId) {
                const idPartnerMatch = message.match(/(?:^\[\d{2}:\d{2}:\d{2}(?::\d+)?\]:\s*)?([A-Za-z0-9_]+),\s*ID:\s*(\d+),/);
                if (idPartnerMatch && idPartnerMatch[2] === String(window._pendingPartnerId)) {
                    const nick = idPartnerMatch[1];
                    partnerNick = nick;
                    partnerTrackingEnabled = true;
                    _awaitingPartnerId = false;
                    window._pendingPartnerId = null;
                    snAdd(`[1, "Напарник", "Напарник: ${nick}[${partnerId}]", "00FF00", 3000]`);
                    console.log(`[PARTNER] ✅ Напарник установлен: ${nick}[${partnerId}]`);
                }
            }
            // ==================== КОНЕЦ ПИКА НИКА НАПАРНИКА ====================

            // ОБНАРУЖЕНИЕ FM-СООБЩЕНИЙ <Интерпол> Ловим /fm от любого члена семьи <Интерпол>: {FFCF00}<Интерпол> NickName [ID]: Отслеживаю жетон 232 Ни...
            if (typeof message === 'string' && partnerTrackingEnabled) {
                const _fmRaw = String(message);
                const _fmM   = _fmRaw.match(/<Интерпол>\s+([A-Za-z0-9_]+)\s*\[(\d+)\]:\s*([\s\S]+)/);
                if (_fmM) {
                    const _fmNick = _fmM[1];
                    const _fmId   = _fmM[2];
                    const _fmBody = _fmM[3];

                    // Тихая синхронизация ID напарника если ник совпадает с сохранённым
                    if (partnerNick && _fmNick === partnerNick && String(_fmId) !== String(partnerId)) {
                        const _oldFmId = partnerId;
                        partnerId = _fmId;
                        console.log(`[PARTNER-FM] ID обновлён из <Интерпол> /fm: ${_oldFmId} -> ${_fmId} (${_fmNick})`);
                        snAdd(`[1, "Напарник", "${_fmNick}: ID ${_oldFmId ?? '?'}->${_fmId}", "00FF00", 3000]`);
                    }

                    const _fmTrack = _fmBody.match(/Отслеживаю жетон\s+(\d+)/);
                    if (_fmTrack) {
                        const _fmSid    = _fmTrack[1];
                        const _fmSInfo  = getPlayerInfoFromList(_fmSid);
                        const _fmSLabel = _fmSInfo.nick ? `${_fmSInfo.nick}[${_fmSid}]` : `ID ${_fmSid}`;
                        const _fmSExtra = _fmSInfo.nick ? ` | Лвл ${_fmSInfo.level ?? '?'} | ${_fmSInfo.device}` : '';
                        console.log(`[PARTNER-FM] <Интерпол> ${_fmNick}[${_fmId}] -> отслеживание ${_fmSLabel}${_fmSExtra}`);
                        snAdd(`[1, "Напарник отслеживает", "${_fmSLabel}${_fmSExtra}", "00AAFF", 5000]`);
                        if (currentScanId === _fmSid || currentScanId === String(_fmSid)) {
                            console.log('[PARTNER-FM] Уже отслеживаем эту же цель — перезапуск пропущен');
                        } else {
                            setTimeout(() => startTracking(_fmSid), 600);
                        }
                        console.log('[FILTER] ℹ️ /fm отслеживание — показываем в чате семьи');
                        // return; // ОТКЛЮЧЕНО: больше не скрываем "Отслеживаю жетон X" из семейного чата
                    }

                    const _fmStop = _fmBody.match(/Закончил отслеживание за жетоном\s+(\d+)/);
                    if (_fmStop) {
                        const _fmSid = _fmStop[1];
                        console.log(`[PARTNER-FM] <Интерпол> ${_fmNick}[${_fmId}] закончил отслеживание ID: ${_fmSid}`);
                        snAdd(`[1, "Напарник", "${_fmNick}[${_fmId}]: закончил отслеживание ${_fmSid}", "FF4444", 3000]`);
                        if (currentScanId === _fmSid || currentScanId === String(_fmSid)) {
                            stopTracking();
                        }
                        console.log('[FILTER] ℹ️ /fm конец отслеживания — показываем в чате семьи');
                        // return; // ОТКЛЮЧЕНО: больше не скрываем "Закончил отслеживание за жетоном X" из семейного чата
                    }
                }
            }
            // ==================== КОНЕЦ FM-СООБЩЕНИЙ <Интерпол> ====================

            // РЕЗЕРВНЫЙ ФИЛЬТР /FM ОТСЛЕЖИВАНИЯ (ОТКЛЮЧЁН) ОТКЛЮЧЕНО: сообщения об отслеживании теперь показываются в чате семьи.

            // ОБНАРУЖЕНИЕ СООБЩЕНИЯ НАПАРНИКА Реальный формат в консоли: [CLOSE|#CECECE] - Отслеживаю 395 {0000FF}({v:Calvin_Miller})[294] Сервер сам д...
            if (typeof message === 'string' && partnerTrackingEnabled && partnerNick && !String(message).includes('<Интерпол>')) {
                const msgStr = String(message);
                const _escNick = escapeRegex(partnerNick);

                // Ник напарника + любой ID рядом: ({v:NICK})[ID] / {v:NICK}[ID] / NICK[ID] / NICK [ID]
                // \\s* — позволяет ловить FM-формат "<Семья> Nick [ID]: сообщение" (пробел перед [ID])
                const partnerTagRe = new RegExp(
                    `(?:\\(\\{v:${_escNick}\\}\\)|\\{v:${_escNick}\\}|\\b${_escNick})\\s*\\[(\\d+)\\]`
                );
                const partnerTagMatch = msgStr.match(partnerTagRe);

                // Маска: ник скрыт (Mask_XXXXX), но ID в [] совпадает с последним
                // известным partnerId — такие сообщения тоже считаем напарниковыми
                // (по нику в этом случае сматчить нельзя, т.к. ника не видно).
                const hasMaskedPartner = !!partnerId && (
                    (new RegExp(`\\{v:Mask_[^}]+\\}\\s*\\[${partnerId}\\]`)).test(msgStr) ||
                    (new RegExp(`\\bMask_[A-Za-z0-9_]+\\s*\\[${partnerId}\\]`)).test(msgStr)
                );

                const hasPartnerTag = !!partnerTagMatch || hasMaskedPartner;

                if (hasPartnerTag) {
                    // ── Тихая синхронизация ID напарника прямо из сообщения чата ──
                    // (без /id-запроса и без открытия меню МВД)
                    if (partnerTagMatch) {
                        const seenId = partnerTagMatch[1];
                        if (String(seenId) !== String(partnerId)) {
                            const _oldId = partnerId;
                            partnerId = seenId;
                            console.log(`[PARTNER] 🔄 ID напарника обновлён из чата: ${_oldId} → ${seenId} (${partnerNick})`);
                            snAdd(`[1, "Напарник", "${partnerNick}: ID ${_oldId == null ? '?' : _oldId}→${seenId}", "00FF00", 3000]`);
                        }
                    }

                    const trackMatch = msgStr.match(/Отслеживаю жетон\s+(\d+)/);
                    if (trackMatch) {
                        const suspectId = trackMatch[1];
                        // Берём полную инфу из списка игроков — ник, уровень, устройство
                        const _spInfo   = getPlayerInfoFromList(suspectId);
                        const _spNick   = _spInfo.nick;
                        const _spLabel  = _spNick ? `${_spNick}[${suspectId}]` : `ID ${suspectId}`;
                        const _spExtra  = _spNick
                            ? ` | Лвл ${_spInfo.level ?? '?'} | ${_spInfo.device}`
                            : '';
                        console.log(`[PARTNER] 🔔 Напарник ${partnerNick}[${partnerId}] начал отслеживание: ${_spLabel}${_spExtra}`);
                        snAdd(`[1, "Напарник отслеживает", "${_spLabel}${_spExtra}", "00AAFF", 5000]`);
                        // Если мы УЖЕ отслеживаем именно этого подозреваемого (например, сами выбрали его из /WANTED и ник уже известен) — НЕ перезапускаем startTr...
                        if (currentScanId === suspectId || currentScanId === String(suspectId)) {
                            console.log('[PARTNER] ⏭️ Уже отслеживаем эту же цель — перезапуск пропущен (ник сохранён)');
                        } else {
                            setTimeout(() => startTracking(suspectId), 600);
                        }
                    }
                    const stopMatch = msgStr.match(/Закончил отслеживание за жетоном\s+(\d+)/);
                    if (stopMatch) {
                        const suspectId = stopMatch[1];
                        console.log(`[PARTNER] 🔔 Напарник ${partnerNick}[${partnerId}] закончил отслеживание ID: ${suspectId}`);
                        snAdd(`[1, "Напарник", "${partnerNick}: закончил отслеживание ${suspectId}", "FF4444", 3000]`);
                        if (currentScanId === suspectId || currentScanId === String(suspectId)) {
                            stopTracking();
                        }
                    }
                }
            }
            // ==================== КОНЕЦ ОБНАРУЖЕНИЯ СООБЩЕНИЯ НАПАРНИКА ====================

            // ==================== АВТО-СТОП: НЕВОЗМОЖНО ОПРЕДЕЛИТЬ / ТАКОГО ИГРОКА НЕТ ====================
            if (typeof message === 'string' && currentScanId && !window._trackingStopPending) {
                const isNoLocation = message.includes('Невозможно определить местоположение игрока');
                const isNoPlayer   = message.includes('Такого игрока нет');

                if (isNoLocation || isNoPlayer) {
                    const reason = isNoPlayer
                        ? 'Такого игрока нет'
                        : 'Невозможно определить местоположение';
                    console.log(`[TRACKING] ⚠️ ${reason} — стоп немедленно`);
                    window._trackingStopPending = true;

                    // Останавливаем всё сразу (интервалы, флаги) — но БЕЗ hideAll
                    // чтобы серое уведомление успело показаться и догореть само
                    if (scanInterval)    { clearInterval(scanInterval);    scanInterval    = null; }
                    if (setmarkInterval) { clearTimeout(setmarkInterval);  setmarkInterval = null; } // setTimeout-цепочка
                    if (pgInterval)      { clearInterval(pgInterval);      pgInterval      = null; }
                    _cdTimerActive = false;
                    trackingNotificationOpen = false;
                    chaseNotificationOpen    = false;
                    currentScanId            = null;
                    trackingNickname         = null;
                    trackingName             = `Отслеживание | {FF0000}Выкл`;
                    isInActiveChase          = false;
                    lastSetmarkSentAt        = 0;

                    // Показываем серое уведомление синхронно — без setTimeout,
                    // чтобы никакой другой snAdd не успел сделать hideAll между hideAll и add
                    try {
                        const sn = getZkmSN();
                        if (sn) {
                            if (typeof sn.hideAll === 'function') sn.hideAll();
                            hideTrackingTimer();   // гасим таймер-уведомление отслеживания (timerQueue)
                            clearSetmarkCdTimer(); // и КД-таймер, если он был активен
                            sn.add(`[1, "Отслеживание", "${reason}", "CECECE", 5000]`);
                        }
                    } catch(e) {}

                    setTimeout(() => { window._trackingStopPending = false; }, 3000);
                    console.log(`[TRACKING] 🛑 Авто-стоп: ${reason}`);
                }
            }
            // ==================== КОНЕЦ АВТО-СТОП ====================

            // ==================== АВТО-СТОП: ИГРОК НЕ В РОЗЫСКЕ ====================
            // "Этот игрок не в розыске" с цветом #CECECE (CLOSE) — отменяем погоню и закрываем меню
            if (typeof message === 'string' && currentScanId &&
                message.includes('Этот игрок не в розыске')) {
                const _wantedColor = normalizeColor(args[0]);
                if (_wantedColor === '0xCECECE') {
                    console.log('[TRACKING] ⚠️ Игрок не в розыске (#CECECE) — стоп отслеживания + закрытие меню');
                    stopTracking();
                    // Закрываем открытые серверные диалоги МВД
                    try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                    snAdd('[1, "Погоня", "Игрок не в розыске — погоня отменена", "FF4400", 5000]');
                }
            }
            // ==================== КОНЕЦ АВТО-СТОП: ИГРОК НЕ В РОЗЫСКЕ ====================

            // ==================== КД /setmark: ПОВТОР ЧЕРЕЗ N СЕКУНД ====================
            if (typeof message === 'string' && currentScanId) {
                // Сервер пишет на /setmark: "Система отслеживания ещё загружает актуальное местоположение подозреваемого. Подождите X сек."
                const cdMatch = message.match(/[Пп]одождите\s+(\d+)\s*сек/);
                if (cdMatch) {
                    const waitSec = parseInt(cdMatch[1]);
                    console.log(`[TRACKING] ⏳ КД /setmark: ${waitSec} сек`);
                    // Блокируем восстановление красного таймера пока идёт жёлтый КД
                    _cdTimerActive = true;
                    // Прячем таймер обычного отслеживания и показываем жёлтый
                    // таймер-уведомление с реальным обратным отсчётом КД
                    hideTrackingTimer();
                    try {
                        const sn = getZkmSN();
                        if (sn && typeof sn.hideAll === 'function') sn.hideAll();
                    } catch(e) {}
                    setTimeout(() => {
                        try {
                            clearSetmarkCdTimer();
                            setmarkCdTimerId = getZkmSN()?.addTimer(
                                `[1, "Система загружает", "Обновление /setmark через", "FFAA00", ${waitSec}]`
                            );
                        } catch(e) {}
                    }, 100);
                    // Приостанавливаем setmarkInterval на время КД чтобы не спамить
                    if (setmarkInterval) {
                        clearTimeout(setmarkInterval); // setTimeout-цепочка → clearTimeout
                        setmarkInterval = null;
                        console.log('[TRACKING] setmarkInterval приостановлен на время КД');
                    }
                    // Через waitSec секунд повторяем /setmark, прячем КД-таймер
                    // и возвращаем обычный таймер отслеживания (31с)
                    setTimeout(() => {
                        _cdTimerActive = false; // разрешаем восстановление красного таймера
                        clearSetmarkCdTimer();
                        if (currentScanId) {
                            console.log(`[TRACKING] 🔄 Повтор /setmark после КД (${waitSec}с)`);
                            sendSetmarkCommand(currentScanId);
                            // Возобновляем цепочку /setmark
                            if (!setmarkInterval) {
                                scheduleSetmark();
                            }
                        }
                    }, waitSec * 1000);
                }
            }
            // ==================== КОНЕЦ КД /setmark ====================

            // Auto-cuff logic
            if (autoCuffEnabled && typeof message === 'string') {
                const stunMatch = message.match(/Вы оглушили (\w+) на \d+ секунд/);
                if (stunMatch) {
                    const nickname = stunMatch[1];
                    // Ищем ID оглушённого напрямую из списка игроков
                    const foundId = getIdByNickFromList(nickname);
                    if (foundId !== null) {
                        console.log(`[AUTO-CUFF] ✅ ID из списка: ${nickname} → ${foundId}`);
                        setTimeout(() => {
                            sendMessagesWithDelay([`/cuff ${foundId}`, `/escort ${foundId}`], [0, 700]);
                        }, 1000);
                    } else {
                        // Фолбэк — запрашиваем через /id (ответ поймает блок ниже)
                        setTimeout(() => { sendChatInput(`/id ${nickname}`); }, 500);
                    }
                }
         
                // Фолбэк: разбираем ответ сервера на /id когда ID не нашёлся в списке
                const idMatch = message.match(/\d+\. {[A-F0-9]{6}}(\w+){ffffff}, ID: (\d+),/);
                if (idMatch && idMatch[2]) {
                    const id = idMatch[2];
                    setTimeout(() => {
                        sendMessagesWithDelay([
                            `/cuff ${id}`,
                            `/escort ${id}`
                        ], [0, 700]);
                    }, 1000);
                }
            }
            // ==================== ОТСЛЕЖИВАНИЕ ШТРАФОВ ====================
            if (typeof message === 'string') {
                if (message.includes('выписал штраф')) {
                    console.log('[FINE-LOG] ✅ Нашли "выписал штраф"!');
                    try {
                        const ownNick = window.App?.$store?.getters?.['player/nickName'];

                        // Извлекаем НИК ИМЕННО ТОГО, КТО ВЫПИСАЛ штраф — он стоит в формате {v:НИК}[ID] выписал штраф ПОЛУЧАТЕЛЬ.
                        const issuerMatch = message.match(/\{v:([^}]+)\}\s*\[\d+\]\s*выписал штраф/);
                        const issuerNick = issuerMatch ? issuerMatch[1] : null;

                        console.log(`[FINE-LOG] ownNick из store: "${ownNick}"`);
                        console.log(`[FINE-LOG] issuerNick из сообщения: "${issuerNick}"`);

                        if (ownNick && issuerNick && issuerNick === ownNick) {
                            const now = Date.now();
                            if (now - lastFineTimerOpenAt < 3000) {
                                // Это дубль того же события (например, радио-эхо "{v:...}"),
                                // пришедший в течение 3с после первого срабатывания — пропускаем
                                console.log('[FINE-LOG] ⏭ Пропускаем дубль сообщения о штрафе (повтор < 3с)');
                            } else {
                                lastFineTimerOpenAt = now;
                                runPostActionTimer('fine');
                                if (FINE_CD_TIMER_ENABLED) {
                                    console.log('[FINE-LOG] 🚀 Показываем таймер-уведомление КД штрафа...');
                                    try {
                                        const sn = getZkmSN();
                                        if (sn && typeof sn.addTimer === 'function') {
                                            fineTimerSnId = sn.addTimer('[2, "ШТРАФ К/Д", "Повторная выдача будет доступна через", "f9b701", 300]');
                                            console.log(`[FINE] ZKM-таймер запущен ✅ (id=${fineTimerSnId})`);
                                        } else {
                                            console.warn('[FINE] ZKM ScreenNotification.addTimer ещё не загружен — fallback на InformationTimer');
                                            window.openInterface('InformationTimer', ['К/Д Выдача штрафа', 300, false]);
                                        }
                                    } catch (snErr) {
                                        console.error('[FINE] Ошибка ZKM addTimer:', snErr);
                                    }
                                } else {
                                    console.log('[FINE-LOG] ⏭ Таймер КД штрафа отключён (FINE_CD_TIMER_ENABLED=false)');
                                }
                                // ── Разъяснение причин штрафа после успешного подтверждения сервером ──
                                // Данные сохранены в zkm.js → window._mvdLastFineArts / _mvdLastFineTotal
                                try {
                                    const _fineArts  = window._mvdLastFineArts;
                                    const _fineTotal = window._mvdLastFineTotal;
                                    if (_fineArts && _fineArts.length) {
                                        // Собираем текст одним блоком (как в C++ хелпере) и режем по 83 символа
                                        const _codes = _fineArts.map(a => a.num).join(', ');
                                        let _citeText = `Выписан штраф по: ${_codes} КоАП\n`;
                                        _fineArts.forEach((art) => {
                                            _citeText += `${art.num} КоАП - ${art.title} - ${art.fine.toLocaleString()} руб.\n`;
                                        });
                                        // Строка лишения ВУ — если галочка была включена
                                        const _revokeStr = window._mvdLastFineRevokeCodes;
                                        if (_revokeStr) {
                                            _citeText += `Аннулирование ВУ по: ${_revokeStr}\n`;
                                        }
                                        _citeText += `Итого: ${_fineTotal.toLocaleString()} руб.`;
                                        // 83 символа в строке, 500 мс начальная пауза, 1500 мс между строками
                                        const _msgs   = _splitCitation83(_citeText);
                                        const _delays = _msgs.map((_, i) => i === 0 ? 500 : 1500);
                                        showCiteOffer('Цитировать штраф?', _msgs, _delays);
                                        console.log(`[FINE-LOG] 💬 Предложение цитирования штрафа: ${_fineArts.length} ст.`);
                                    }
                                    // Очищаем — не повторять при радио-дубле
                                    window._mvdLastFineArts  = null;
                                    window._mvdLastFineTotal = null;
                                } catch (_fe) {
                                    console.warn('[FINE-LOG] Ошибка разъяснения штрафа:', _fe);
                                }
                            }
                            // ── Авто-изъятие прав: если ZKM выставил pending ID — запускаем /takelic
                            // сразу после подтверждения штрафа (диалог уже закрыт)
                            if (window._mvdPendingTakeLicId) {
                                const _pendingId = window._mvdPendingTakeLicId;
                                window._mvdPendingTakeLicId = null;
                                console.log(`[AUTO-TAKELIC] ✅ Штраф подтверждён — запускаем /takelic для ID ${_pendingId}`);
                                setTimeout(() => { executePovsednevAction('takeLicense', _pendingId); }, 600);
                            }
                        } else {
                            console.log(`[FINE-LOG] ⏭ Штраф выписан не нами (issuer="${issuerNick}", ownNick="${ownNick}") — таймер не запускаем`);
                        }
                    } catch (err) {
                        console.error('[FINE] Ошибка InformationTimer:', err);
                    }
                }

                if (message.includes('Вы недавно выдавали штраф')) {
                    snAdd('[1, "Выдача штрафа", "У вас еще к/д на выдачу штрафа", "FF0000", 5000]');
                    console.log('[FINE] ScreenNotification: кулдаун штрафа');
                }
            }
            // ==================== КОНЕЦ ОТСЛЕЖИВАНИЯ ====================

            // ==================== ОТСЛЕЖИВАНИЕ РОЗЫСКА (ЦИТИРОВАНИЕ) ====================
            // Ловим серверное подтверждение: "Капитан Nick[ID] объявил Nick[ID] в розыск [N/6], причина: X УК"
            // Работает аналогично блоку "выписал штраф" — проверяем что это МЫ выдали розыск.
            if (typeof message === 'string' && message.includes('объявил') && message.includes('в розыск')) {
                try {
                    const ownNick = window.App?.$store?.getters?.['player/nickName'];
                    // Снимаем цветовые теги (вида {RRGGBB} и {v:Nick}) перед разбором
                    const cleanMsg = message
                        .replace(/\{[0-9A-Fa-f]{6}\}/g, '')
                        .replace(/\{v:[^}]+\}/g, '');
                    // Формат: "Звание OfficerNick[OfficerID] объявил CriminalNick[CriminalID] в розыск [N/6], причина: X.X УК, ..."
                    const wantedMatch = cleanMsg.match(
                        /([A-Za-z0-9_]+)\[(\d+)\]\s+объявил\s+([A-Za-z0-9_]+)\[(\d+)\]\s+в розыск\s+\[(\d+)\/6\](?:,\s*причина:\s*(.+))?/
                    );
                    if (wantedMatch) {
                        const officerNick  = wantedMatch[1];
                        const criminalNick = wantedMatch[3];
                        const wantedLevel  = wantedMatch[5];
                        const articlesStr  = (wantedMatch[6] || '').trim();

                        console.log(`[WANTED-LOG] officer="${officerNick}", own="${ownNick}", criminal="${criminalNick}", level=${wantedLevel}, причина="${articlesStr}"`);

                        if (ownNick && officerNick === ownNick) {
                            const now = Date.now();
                            if (now - _lastWantedChatAt < 3000) {
                                // Дубль того же события (радио-эхо) — пропускаем
                                console.log('[WANTED-LOG] ⏭ Пропускаем дубль сообщения о розыске (повтор < 3с)');
                            } else {
                                _lastWantedChatAt = now;
                                // ── Цитирование причин розыска после подтверждения сервером ──
                                // Данные сохранены в zkm.js → window._mvdLastWantedArts (num, title, term)
                                try {
                                    const wantedArts = window._mvdLastWantedArts;
                                    if (wantedArts && wantedArts.length) {
                                        // Собираем текст одним блоком (как в C++ хелпере) и режем по 83 символа
                                        function _yearLabel(n) {
                                            if (n === 1) return `${n} год лишения свободы`;
                                            if (n >= 2 && n <= 4) return `${n} года лишения свободы`;
                                            return `${n} лет лишения свободы`;
                                        }
                                        let _totalTerm = 0;
                                        const _wCodes = wantedArts.map(a => a.num).join(', ');
                                        let _citeText = `Объявлены в розыск по: ${_wCodes} УК\n`;
                                        wantedArts.forEach((art) => {
                                            _citeText += `${art.num} УК - ${art.title} - ${_yearLabel(art.term)}.\n`;
                                            _totalTerm += (art.term || 0);
                                        });
                                        _citeText += `Суммарно ${_yearLabel(_totalTerm)}.`;
                                        // 83 символа в строке, 500 мс начальная пауза, 1500 мс между строками
                                        const _msgs   = _splitCitation83(_citeText);
                                        const _delays = _msgs.map((_, i) => i === 0 ? 500 : 1500);
                                        showCiteOffer('Цитировать розыск?', _msgs, _delays);
                                        console.log(`[WANTED-LOG] 💬 Предложение цитирования розыска: ${wantedArts.length} ст.`);
                                        // Очищаем — не повторять при радио-дубле
                                        window._mvdLastWantedArts = null;
                                    } else if (articlesStr) {
                                        // Фолбэк: розыск выдан не через ZKM (напр. ручной /su) —
                                        // берём коды прямо из чата, без названий
                                        const artCodes = articlesStr.split(',').map(a => a.trim()).filter(Boolean);
                                        const _fbText  = artCodes.map(code => `Объявлен в розыск по: ${code}.`).join('\n');
                                        const _msgs    = _splitCitation83(_fbText);
                                        const _delays  = _msgs.map((_, i) => i === 0 ? 500 : 1500);
                                        showCiteOffer('Цитировать розыск?', _msgs, _delays);
                                        console.log(`[WANTED-LOG] 💬 Предложение цитирования розыска (фолбэк): ${artCodes.length} ст.`);
                                    }
                                } catch (_we) {
                                    console.warn('[WANTED-LOG] Ошибка цитирования розыска:', _we);
                                }
                            }
                        } else {
                            console.log(`[WANTED-LOG] ⏭ Розыск выдан не нами (officer="${officerNick}", own="${ownNick}") — цитирование пропущено`);
                        }
                    }
                } catch (err) {
                    console.error('[WANTED-LOG] Ошибка обработки розыска:', err);
                }
            }
            // ==================== КОНЕЦ ОТСЛЕЖИВАНИЯ РОЗЫСКА ====================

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
            // текст из уведомления: проверки пройдены, в чат не пишем
            if (window.__ahkNotice) { window.__ahkNotice.passed = true; return; }
            return originalAddFunction.apply(this, [message, ...args]);
        };
        console.log('[Auto-cuff] Обработчик чата успешно установлен');
        console.log('[CHASE] Отслеживание погони активировано');
        console.log('[FINE] Отслеживание штрафов активировано');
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
        console.log('[MVD-CHAT] window.onChatMessage не найден — раннее логирование не установлено');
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
    console.log('[MVD-CHAT] Раннее логирование чата установлено (onChatMessage)');
})();
// ==================== КОНЕЦ РАННЕГО ЛОГИРОВАНИЯ ====================

// ФУНКЦИИ SCREENNOTIFICATION ВАЖНО: используем ТОЛЬКО изолированный window.AhkNotify (см.
const getZkmSN = () => window.AhkNotify || null;

// ТАЙМЕР-УВЕДОМЛЕНИЕ ОТСЛЕЖИВАНИЯ Основное уведомление "Идет отслеживание/Начата погоня" теперь живёт как addTimer() (timerQueue), а не как...
const SETMARK_INTERVAL_SEC = 31;
let trackingTimerId   = null;  // id addTimer() для "Идет отслеживание/Начата погоня"
let setmarkCdTimerId  = null;  // id addTimer() для жёлтого КД /setmark
let lastSetmarkSentAt = 0;     // Date.now() последней реальной отправки /setmark
let _cdTimerActive    = false; // true пока активен жёлтый КД-таймер — блокирует восстановление красного таймера

const getSetmarkRemainingSec = () => {
    if (!lastSetmarkSentAt) return SETMARK_INTERVAL_SEC;
    const elapsed   = Math.floor((Date.now() - lastSetmarkSentAt) / 1000);
    const remaining = SETMARK_INTERVAL_SEC - elapsed;
    return remaining > 0 ? remaining : SETMARK_INTERVAL_SEC;
};

const hideTrackingTimer = () => {
    if (trackingTimerId !== null) {
        try { getZkmSN()?.hideTimer(trackingTimerId); } catch(e) {}
        trackingTimerId = null;
    }
};

const clearSetmarkCdTimer = () => {
    if (setmarkCdTimerId !== null) {
        try { getZkmSN()?.hideTimer(setmarkCdTimerId); } catch(e) {}
        setmarkCdTimerId = null;
    }
};

// Показывает/обновляет таймер-уведомление, используя АКТУАЛЬНОЕ состояние
// на момент вызова (а не закэшированное на момент постановки в setTimeout)
const showTrackingTimer = () => {
    if (!currentScanId) return;
    if (!(trackingNotificationOpen || chaseNotificationOpen)) return;
    if (_cdTimerActive) return; // жёлтый КД-таймер активен — не перекрываем его

    // Строка с ником/ID + уровень + устройство + суффикс "через"
    // Пример: "Ivan_Petrov [42] | Лвл 35 | Hassle — метка через MM:SS"
    let _extraTrkInfo = '';
    if (trackingNickname) {
        if (trackingLevel != null) _extraTrkInfo += ` | Лвл ${trackingLevel}`;
        if (trackingDevice)        _extraTrkInfo += ` | ${trackingDevice}`;
    }
    const label   = trackingNickname
        ? `${trackingNickname} [${currentScanId}]${_extraTrkInfo} — метка через`
        : `[${currentScanId}] — метка через`;
    const isChase = chaseNotificationOpen;
    const title   = isChase ? 'Начата погоня' : 'Идет отслеживание';
    const accent  = isChase ? '0000FF' : 'FF0000';
    const secs    = Math.max(2, getSetmarkRemainingSec());
    // 6-й параметр — полная длительность цикла /setmark (31с).
    const payload = `[1, "${title}", "${label}", "${accent}", ${secs}, ${SETMARK_INTERVAL_SEC}]`;

    try {
        const sn = getZkmSN();

        // Если уведомление уже висит на экране — просто обновляем текст/
        // таймер в существующем DOM-узле, БЕЗ leave+enter анимации.
        if (trackingTimerId !== null && sn?.updateTimer(trackingTimerId, payload) !== null) {
            return;
        }

        // Узла ещё нет (или он уже был закрыт) — создаём заново, тут
        // анимация появления оправдана.
        hideTrackingTimer();
        trackingTimerId = sn?.addTimer(payload);
    } catch(e) {}
};

// Отложенное восстановление таймер-уведомления после показа мелкого snAdd
const restoreTrackingTimer = (delay = 150) => {
    setTimeout(showTrackingTimer, delay);
};

const snAdd = (payload) => {
    try {
        // Если показывается финальное уведомление (серое) — не трогаем его через hideAll
        if (window._trackingStopPending) return;
        const sn = getZkmSN();
        if (sn && typeof sn.hideAll === 'function') sn.hideAll();

        // ZkmScreenNotification.js теперь сам стекует уведомления в одной точке экрана (см.
        setTimeout(() => {
            try { getZkmSN()?.add(payload); } catch(e) {}
        }, 100);
    } catch(e) {}
};
let currentNotificationId = 0;
let isInActiveChase = false; // Флаг активной погони
const openTrackingNotification = (id) => {
    currentNotificationId++;
    trackingNotificationOpen = true;
    chaseNotificationOpen = false;
    if (!lastSetmarkSentAt) lastSetmarkSentAt = Date.now();
    // Скрываем любые временные уведомления (например "Напарник: отслеживает")
    // чтобы они не перекрывали таймер-уведомление отслеживания
    try { getZkmSN()?.hideAll(); } catch(e) {}
    showTrackingTimer();
    console.log('[TRACKING] Таймер-уведомление открыто (красное)');
};
const openChaseNotification = (id) => {
    currentNotificationId++;
    trackingNotificationOpen = false;
    chaseNotificationOpen = true;
    if (!lastSetmarkSentAt) lastSetmarkSentAt = Date.now();
    try { getZkmSN()?.hideAll(); } catch(e) {}
    showTrackingTimer();
    console.log('[CHASE] Таймер-уведомление открыто (синее)');
};
const closeTrackingNotifications = () => {
    try {
        const screenNotif = getZkmSN();
        if (screenNotif && typeof screenNotif.hideAll === 'function') {
            screenNotif.hideAll();
        }
        hideTrackingTimer();
        clearSetmarkCdTimer();
        trackingNotificationOpen = false;
        chaseNotificationOpen = false;
        console.log('[TRACKING] Все уведомления закрыты (включая таймер)');
    } catch (err) {
        console.error('[TRACKING] Ошибка закрытия ScreenNotification:', err);
    }
};

// Обёртка над отправкой /setmark: фиксирует момент отправки (для точного
// обратного отсчёта в showTrackingTimer) и, если сейчас не идёт КД-таймер,
// сразу обновляет таймер-уведомление на свежие 31с
const sendSetmarkCommand = (id) => {
    if (!id) return; // защита от гонки: отслеживание уже остановлено к моменту вызова
    lastSetmarkSentAt = Date.now();
    sendChatInput(`/setmark ${id}`);
    if (setmarkCdTimerId === null) {
        showTrackingTimer();
    }
};

// scheduleSetmark: цепочка setTimeout вместо setInterval.
const scheduleSetmark = () => {
    setmarkInterval = setTimeout(() => {
        if (!currentScanId) return;
        sendSetmarkCommand(currentScanId);
        scheduleSetmark(); // следующий через 31с
    }, SETMARK_INTERVAL_SEC * 1000);
};

const startTracking = (id, knownNick = null) => {
    // Очищаем старые таймеры
    if (scanInterval) {
        clearInterval(scanInterval);
        scanInterval = null;
    }
    if (setmarkInterval) {
        clearTimeout(setmarkInterval); // setTimeout-цепочка → clearTimeout
        setmarkInterval = null;
    }
    if (pgInterval) {
        clearInterval(pgInterval);
        pgInterval = null;
    }
    _cdTimerActive = false; // сброс флага КД при перезапуске отслеживания
 
    // Немедленно гасим старое уведомление погони openTrackingNotification сбросит chaseNotificationOpen только через 800мс, из-за чего синий та...
    if (chaseNotificationOpen || trackingNotificationOpen) {
        chaseNotificationOpen    = false;
        trackingNotificationOpen = false;
        isInActiveChase          = false;
        hideTrackingTimer();
        clearSetmarkCdTimer();
        console.log('[TRACKING] 🔄 Старое уведомление погони закрыто (смена цели)');
    }
 
    currentScanId = id;
    // Ник, уровень и устройство берём из списка игроков — /id в чат не отправляем.
    // Приоритет knownNick (явно передан из /WANTED-диалога и т.п.), затем список.
    const _pInfo    = getPlayerInfoFromList(id);
    const nickFromList = knownNick || _pInfo.nick;
    trackingNickname = nickFromList || null;
    trackingLevel    = _pInfo.level;
    trackingDevice   = _pInfo.device;
    trackingName = nickFromList
        ? `Отслеживание | {00FF00}${nickFromList}[${id}]`
        : `Отслеживание | {00FF00}ID: ${id}`;
    if (nickFromList) {
        const _devStr = trackingDevice ? ` | ${trackingDevice}` : '';
        const _lvlStr = trackingLevel != null ? ` | Лвл ${trackingLevel}` : '';
        console.log(`[TRACKING] ✅ Игрок из списка: ${nickFromList}[${id}]${_lvlStr}${_devStr}`);
    }
    isInActiveChase = false; // Сброс флага погони
    lastSetmarkSentAt = 0;
    setTimeout(() => {
        openTrackingNotification(id);
    }, 800);

    // СООБЩЕНИЕ НАПАРНИКУ (через /fm — семейное радио) Если включено "Сообщение для напарника" — шлём в семью (/fm), чтобы напарник получил соб...
    if (partnerMessageEnabled) {
        setTimeout(() => {
            if (!currentScanId) {
                console.log(`[PARTNER] ⛔ Сообщение не отправлено — отслеживание уже остановлено`);
                return;
            }
            sendChatInput(`/fm Отслеживаю жетон ${id}`);
            console.log(`[PARTNER] 📡 Отправлено в /fm: Отслеживаю жетон ${id}`);
        }, 1200);
    }
    // ==================== КОНЕЦ СООБЩЕНИЯ НАПАРНИКУ ====================
 
    // Начальные команды (без /id — обработан выше) /setmark идёт через sendSetmarkCommand, чтобы зафиксировать время отправки.
    setTimeout(() => {
        if (!currentScanId) return; // защита от гонки: отслеживание уже остановлено (например "невозможно определить местоположение")
        sendSetmarkCommand(currentScanId);
        scheduleSetmark(); // следующий /setmark ровно через 31с (синхронно с таймером)
        setTimeout(() => {
            if (currentScanId) {                 // повторная проверка — стоп мог произойти за эту секунду
                sendChatInput(`/pg ${currentScanId}`);
            }
        }, 1000);
    }, 500);
 
    // Интервал /pg каждые 2 секунды (только если НЕ в активной погоне)
    pgInterval = setInterval(() => {
        if (currentScanId && !isInActiveChase) {
            sendChatInput(`/pg ${currentScanId}`);
        }
    }, 2000);
 
};
const stopTracking = () => {
    // Очищаем все таймеры
    if (scanInterval) {
        clearInterval(scanInterval);
        scanInterval = null;
    }
    if (setmarkInterval) {
        clearTimeout(setmarkInterval); // setTimeout-цепочка → clearTimeout
        setmarkInterval = null;
    }
    if (pgInterval) {
        clearInterval(pgInterval);
        pgInterval = null;
    }
    _cdTimerActive = false; // сброс флага КД
 
    // Закрываем все уведомления (включая таймер-уведомление и КД-таймер)
    closeTrackingNotifications();

    // ==================== СООБЩЕНИЕ НАПАРНИКУ О КОНЦЕ ОТСЛЕЖИВАНИЯ (через /fm) ====================
    if (partnerMessageEnabled && currentScanId) {
        const stoppedId = currentScanId;
        sendChatInput(`/fm Закончил отслеживание за жетоном ${stoppedId}`);
        console.log(`[PARTNER] 📡 Отправлено в /fm: Закончил отслеживание за жетоном ${stoppedId}`);
    }
    // ==================== КОНЕЦ СООБЩЕНИЯ О КОНЦЕ ОТСЛЕЖИВАНИЯ ====================
 
    currentScanId    = null;
    trackingNickname = null;
    trackingLevel    = null;
    trackingDevice   = null;
    trackingName     = `Отслеживание | {FF0000}Выкл`;
    isInActiveChase  = false;
    lastSetmarkSentAt = 0;
 
    console.log('[TRACKING] Отслеживание остановлено');
};
const toggleAutoCuff = () => {
    autoCuffEnabled = !autoCuffEnabled;
    autoCuffName = `Auto-cuff | ${autoCuffEnabled ? "{00FF00}Вкл" : "{FF0000}Выкл"}`;
};
const toggleAutoGrab = () => {
    autoGrabEnabled = !autoGrabEnabled;
    autoGrabName = `Авто-снаряжение | ${autoGrabEnabled ? "{00FF00}Вкл" : "{FF0000}Выкл"}`;
    try {
        if (autoGrabEnabled) {
            const skipList = (typeof AUTO_GRAB_SKIP !== 'undefined' && AUTO_GRAB_SKIP.length)
                ? AUTO_GRAB_SKIP
                : ((typeof window._mvdGrabSkip !== 'undefined') ? window._mvdGrabSkip : []);
            const skip = (key) => skipList.includes(key);
            const allItems = [
                { key: 'medkit',     label: 'Аптечка' },
                { key: 'painkiller', label: 'Обезболивающее' },
                { key: 'baton',      label: 'Дубинка' },
                { key: 'baton2',     label: 'Жезл' },
                { key: 'vest',       label: 'Бронежилет' },
                { key: 'taumeter',   label: 'Тауметр' },
                { key: 'diag',       label: 'Диагностика' },
                { key: 'taser',      label: 'Тазер' },
                { key: 'deagle',     label: 'Desert Eagle' },
                { key: 'magnum',     label: 'Патроны .44' },
                { key: 'akm',        label: 'АКМ' },
                { key: 'ammo762',    label: 'Патроны 7.62' },
                { key: 'aks74u',     label: 'АКС-74У' },
                { key: 'ammo545',    label: 'Патроны 5.45' },
                { key: 'remington',  label: 'Remington 870' },
                { key: 'ammo12x70',  label: 'Патроны 12x70' },
                { key: 'repairkit',  label: 'Ремонтный комплект' },
            ];
            const takenItems = allItems.filter(i => !skip(i.key)).map(i => i.label);
            snAdd(`[1, "Авто-снаряжение", "Берётся: ${takenItems.join(', ')}", "00FF00", 5000]`);
        } else {
            snAdd(`[1, "Авто-снаряжение", "Выключено", "FF4444", 3000]`);
        }
    } catch(e) {
        console.warn('[MVD-GRAB] toggleAutoGrab notify error:', e);
    }
};
// ── Публичные флаги состояния для MvdMenu ─────────────────────────────────────
// MvdMenu читает эти свойства при каждом открытии mainMenuItems
Object.defineProperty(window, '_mvdCurrentScanId',   { get: () => currentScanId,   configurable: true });
Object.defineProperty(window, '_mvdTrackingNick',    { get: () => trackingNickname, configurable: true });
Object.defineProperty(window, '_mvdAutoCuffEnabled', { get: () => autoCuffEnabled, configurable: true });
Object.defineProperty(window, '_mvdAutoGrabEnabled', { get: () => autoGrabEnabled, configurable: true });
// Геттер метки напарника
window._mvdGetPartnerLabel = function() {
    if (partnerTrackingEnabled && partnerNick && partnerId) {
        return 'Напарник: ' + partnerNick + '[' + partnerId + ']';
    }
    return 'Напарник | Выкл';
};
// Toggle-обёртки для MvdMenu
window._mvdToggleAutoCuff = () => { toggleAutoCuff(); };
window._mvdToggleAutoGrab = () => { toggleAutoGrab(); };
// Отслеживание: если активно — останавливает; иначе открывает диалог ввода
window._mvdToggleTracking = () => {
    if (currentScanId) {
        stopTracking();
    } else {
        setTimeout(() => showTrackingInputDialog(giveLicenseTo), 50);
    }
};
// Запуск отслеживания по ID напрямую (для кастомного экрана MvdMenu)
window._mvdStartTracking = (id) => { startTracking(id); };

// ── Публичные API напарника для MvdMenu (кастомный интерфейс) ────────────────
window._mvdPartnerGetState = function() {
    return {
        tracking: partnerTrackingEnabled,
        message:  partnerMessageEnabled,
        nick:     partnerNick,
        id:       partnerId,
    };
};
window._mvdPartnerDisable = function() {
    partnerNick = null;
    partnerId = null;
    partnerTrackingEnabled = false;
    _awaitingPartnerId = false;
    snAdd('[1, "Напарник", "Слежка за напарником отключена", "FF0000", 2500]');
};
window._mvdPartnerSetId = function(rawId) {
    partnerId = rawId;
    partnerNick = null;
    partnerTrackingEnabled = true;

    // Пробуем найти ник из актуального списка игроков — без /id в чат
    const nickFromList = getNickByIdFromList(rawId);
    if (nickFromList) {
        partnerNick = nickFromList;
        _awaitingPartnerId = false;
        window._pendingPartnerId = null;
        snAdd(`[1, "Напарник", "Напарник: ${nickFromList}[${rawId}]", "00FF00", 3000]`);
        console.log(`[PARTNER] ✅ Напарник из списка: ${nickFromList}[${rawId}]`);
    } else {
        // Игрок с таким ID не найден в списке — возможно, не в сети
        snAdd(`[1, "Напарник", "ID ${rawId} — не найден в списке", "FF4444", 3000]`);
        console.log(`[PARTNER] ⚠️ ID ${rawId} не найден в списке игроков`);
    }
};
window._mvdPartnerSetMessage = function(val) {
    partnerMessageEnabled = val;
    partnerMessageName = `Сообщение для напарника | ${val ? '{00FF00}Вкл' : '{FF0000}Выкл'}`;
    snAdd(`[1, "Напарник", "Сообщение: ${val ? 'Вкл' : 'Выкл'}", "${val ? '00FF00' : 'FF0000'}", 2500]`);
};
// ── END публичные флаги ───────────────────────────────────────────────────────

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
        const isOmonSkin = skinId === 15340;
        const needsIdForThis = option.needsId && !(option.action === "greeting" && isOmonSkin);
  
        if (needsIdForThis) {
            setTimeout(() => {
                showIdInputDialog(giveLicenseTo);
            }, 50);
        } else if (option.action === "fine") {
            setTimeout(() => {
                showKoapTypeMenu(giveLicenseTo);
            }, 50);
        } else if (option.action === "wantedFine") {
            setTimeout(() => {
                showUkInputDialog(giveLicenseTo);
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
        case "tracking":
            if (currentScanId) {
                stopTracking();
                setTimeout(() => {
                    showMvdSubMenu(giveLicenseTo);
                }, 50);
            } else {
                setTimeout(() => {
                    showTrackingInputDialog(giveLicenseTo);
                }, 100);
            }
            break;
        case "autocuff":
            toggleAutoCuff();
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
        case "naparnick":
            setTimeout(() => showPartnerMenu(giveLicenseTo), 50);
            break;
        case "advmenu":
            window.openInterface('AdvMenu');
            break;
        case "laws":
            window._duranOpenMode = 'laws';
            window.openInterface('Zkm');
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
        console.log('[MVD] 🚫 Проверка документов пропущена (недавняя отмена по этой цели)');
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
        console.warn('[MVD] AhkNotify.addOfferChoice недоступен — fallback на обычное уведомление');
        snAdd(`[2, "Проверка документов", "Alt (1 раз) — Нет<br>Alt (2 раза) — Да", "f9b701", ${DOC_CHECK_PROMPT_SEC * 1000}]`);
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

// ==================== ЦИТИРОВАНИЕ ШТРАФА / РОЗЫСКА (Alt×1 — отмена, Alt×2 — цитировать) ====================
let _citeOfferSnId         = null;   // id addOfferChoice в ZKM
let _citeOfferActive       = false;  // слушатель Alt активен
let _citeOfferAltPressedAt = 0;      // время первого Alt
let _citeOfferSingleTimer  = null;   // таймер ожидания второго Alt
let _pendingCiteMsgs       = null;   // { msgs, delays } — что отправить при подтверждении

function showCiteOffer(title, msgs, delays) {
    // Если предыдущее предложение ещё открыто — закрываем его молча
    if (_citeOfferSnId !== null) {
        try { getZkmSN()?.hideOfferChoice(_citeOfferSnId); } catch(e) {}
        _citeOfferSnId = null;
    }
    if (_citeOfferSingleTimer) { clearTimeout(_citeOfferSingleTimer); _citeOfferSingleTimer = null; }

    _citeOfferActive       = true;
    _citeOfferAltPressedAt = 0;
    _pendingCiteMsgs       = { msgs, delays };

    const sn = getZkmSN();
    if (sn && typeof sn.addOfferChoice === 'function') {
        _citeOfferSnId = sn.addOfferChoice(
            JSON.stringify([title, 'Alt ×1 — отмена, Alt ×2 — процитировать', 10]),
            function(id, result) {
                _citeOfferSnId   = null;
                _citeOfferActive = false;
                if (result === 'yes' && _pendingCiteMsgs) {
                    sendMessagesWithDelay(_pendingCiteMsgs.msgs, _pendingCiteMsgs.delays);
                }
                _pendingCiteMsgs = null;
            }
        );
    } else {
        // Fallback — обычное уведомление без интерактива
        snAdd(`[2, "${title}", "Alt (1 раз) — Нет<br>Alt (2 раза) — Цитировать", "f9b701", 10000]`);
        _citeOfferActive = false;
        _pendingCiteMsgs = null;
    }
}

window.addEventListener('keydown', function(e) {
    if (!_citeOfferActive) return;
    if (e.keyCode !== window.KEY_CODE_ALT) return;

    const sn  = getZkmSN();
    const now = Date.now();

    if (_citeOfferAltPressedAt && (now - _citeOfferAltPressedAt) <= DOC_CHECK_DBLTAP_MS) {
        // Alt ×2 — подтвердить
        if (_citeOfferSingleTimer) { clearTimeout(_citeOfferSingleTimer); _citeOfferSingleTimer = null; }
        if (sn && _citeOfferSnId !== null) sn.highlightOfferChoice(_citeOfferSnId, 'yes', true);
        setTimeout(function() {
            if (sn && _citeOfferSnId !== null) sn.resolveOfferChoice(_citeOfferSnId, 'yes');
        }, 90);
        return;
    }

    // Первое нажатие — подсвечиваем "Нет", ждём второго
    _citeOfferAltPressedAt = now;
    if (sn && _citeOfferSnId !== null) sn.highlightOfferChoice(_citeOfferSnId, 'no', true);
    if (_citeOfferSingleTimer) clearTimeout(_citeOfferSingleTimer);
    _citeOfferSingleTimer = setTimeout(function() {
        // Второй Alt не пришёл — одиночное нажатие = отмена
        if (sn && _citeOfferSnId !== null) {
            sn.highlightOfferChoice(_citeOfferSnId, 'no', false);
            sn.resolveOfferChoice(_citeOfferSnId, 'no');
        }
        _citeOfferActive       = false;
        _citeOfferAltPressedAt = 0;
        _pendingCiteMsgs       = null;
    }, DOC_CHECK_DBLTAP_MS);
});
// ==================== КОНЕЦ ЦИТИРОВАНИЯ (Alt-оффер) ====================

const executePovsednevAction = (action, targetId) => {
    if (!targetId) targetId = giveLicenseTo;
    const isOmonSkin = skinId === 15340;
    switch (action) {
	case "greeting":
		const _rank = window._mvdRank || '';
		const _firstName = window._mvdFirstName || '';
		const _lastName = window._mvdLastName || '';
		const _callsign = CALLSIGN || window._mvdCallsign || '';

		if (isOmonSkin) {
			sendMessagesWithDelay([
				`Работает сотрудник СОБР | Мой позывной ${_callsign}`,
				"Предъявите, пожалуйста, Ваши документы, удостоверяющие Вашу личность.",
				"Если Вы в течение 10 секунд не предъявите мне документы, я сочту это за 15.2 УК.",
				"Если Вы убежите или попробуете это сделать, я сочту это за 15.2 УК."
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
                 "/s Работает СОБР, руки за голову!",
                 "/s Если Вы убежите или попробуете это сделать, я сочту это за 15.2 УК",
                 "/s Готовим свои документы!"
             ], [750, 1000, 1000]);
         } else {
             // ── Определяем скины ГУВД ──
             const guvdSkins = [190, 148, 15341, 15342, 15343, 15344, 15348, 15351];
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
      
        case "wantedFine":
            sendChatInput(`/su ${targetId}`);
            runPostActionTimer('wantedFine');
            break;

        case "wanted":
            sendMessagesWithDelay([
                "/me взял рацию в руки",
                "/me сообщил данные о нарушителе диспетчеру",
                "/do Данные сообщены.",
                "/do Нарушитель объявлен в розыск.",
                `/su ${targetId}`
            ], [0, 1000, 1000, 1000, 1000]);
            setTimeout(() => runPostActionTimer('wanted'), 4000);
            break;
      
        case "uncuffing":
            sendMessagesWithDelay([
                "/me снял наручники с преступника",
                "/me повесил наручники на пояс",
                "/do Наручники на поясе.",
                `/uncuff ${targetId}`,
                "/me отпустил преступника",
                "/do Человек свободен.",
                `/escort ${targetId}`
            ], [0, 600, 600, 600, 600, 600, 600]);
            break;
      
        case "chase":
            sendMessagesWithDelay([
                "/me взял рацию в руки",
                "/do Рация в руках.",
                "/me сообщил диспетчеру, о погоне за нарушителем",
                `/Pg ${targetId}`
            ], [0, 500, 500, 500]);
            break;
      
        case "search":
            sendMessagesWithDelay([
                "Сейчас я проведу у вас обыск.",
                "Повернитесь спиной и поднимите руки.",
                "/me достал резиновые перчатки",
                "/me надел перчатки на руки",
                "/me провёл руками по верхним частям тела",
                "/me провёл руками по нижним частям тела",
                `/search ${targetId}`
            ], [0, 1000, 1004, 1007, 1010, 1000, 1000]);
            break;
      
        case "escort":
            sendMessagesWithDelay([
                "/me схватил задержанного за руки",
                "/me заломал задержанного и повёл задержанного",
                `/escort ${targetId}`
            ], [0, 300, 300]);
            break;
      
        case "clearWanted":
            sendMessagesWithDelay([
                "/me взял рацию в руки, затем зажал кнопку",
                "/do Кнопка зажата.",
                "/me сообщил данные подозреваемого диспетчеру",
                "/do Данные сообщены диспетчеру.",
                "/do Диспетчер: С подозреваемого снят розыск.",
                `/clear ${targetId}`
            ], [0, 700, 700, 700, 700, 700]);
            break;
      
        case "confiscate":
            sendMessagesWithDelay([
                "Я нащупал что то.",
                "/me аккуратно нащупал и достал запрещенный предмет/вещество",
                "/do Пакет для вещественных докозательств в кармане.",
                "/me достал этот пакет и положил туда запрещенную вещь/вещество и закрыл пакет",
                `/remove ${targetId}`
            ], [0, 500, 500, 500, 500]);
            break;
      
        case "breakGlass":
            sendMessagesWithDelay([
                "/me открыл дверь авто.",
                "/me вытащил человека с авто",
                `/ejectout ${targetId}`
            ], [0, 300, 300]);
            break;
      
        case "removeMask":
            sendMessagesWithDelay([
                "/do Человек напротив находится в маске.",
                "/me протянув правую руку вперёд, сорвал маску с лица у человека напротив",
                "/do Маска сорвана, человек находится без маски на лице.",
                "/n Команда для снятие маски: /reset или /maskoff"
            ], [0, 400, 400, 400]);
            break;
      
        case "fingerprint":
            sendMessagesWithDelay([
                "/do Аппарат 'CТОЛ' в кармане.",
                "/me резким движением достал Аппарат",
                "/do Аппарат 'СТОЛ' в руке.",
                "/me резким движением потянул руку гражданина напротив и приложил его палец к аппарату",
                "/do Процесс сканирования начат.",
                "/do Процесс завершен.",
                "/do Личность установлена."
            ], [0, 700, 700, 700, 700, 700, 700]);
            break;
      
        case "takeLicense":
            sendMessagesWithDelay([
                /* Отыгровка изъятия прав — временно отключена
                "/me взял права, затем переложил их в левую руку",
                "/me взял блокнот и ручку в правую руку",
                "/do Блокнот и ручка в руке.",
                "/me записал данные о нарушении и нарушителе в блокнот",
                "/do Данные заполнены.",
                "/me забрал водительские права",
                "/do Водительские права изъяты.",
                */
                `/takelic ${targetId}`
            ], [0]);
            break;
        case "miranda":
            sendMessagesWithDelay([
                "Вы задержаны. Вам необходимо знать ваши права.",
                "Вы имеете право хранить молчание.",
                "Вы имеете право на получение адвокатской помощи.",
                "Вы имеете право на обжалование действий сотрудника силовой структуры.",
                "Вам ясны ваши права?"
            ], [0, 1500, 1500, 1500, 1500]);
            break;
    }
};
window.showGiveLicenseDialog = (e) => {
    giveLicenseTo = e;
    currentMenu = null;
    let availableTypes = [];
    if (mvdSkins.includes(skinId)) {
        availableTypes.push({ name: "МВД", id: "mvd_main" });
    }
    shownLicenseTypes = availableTypes;
    let licenseList = '';
    availableTypes.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[666,2,"АХК tg:ZaharKonst | P: ${giveLicenseTo}","","Выбрать","Отмена",0,0]`, licenseList, 0);
};
window.showPovsednevMenuPage = (e) => {
    giveLicenseTo = e;
    currentMenu = "povsednev";
    currentPage = 0; // всегда одна страница — сбрасываем
    const _visible = povsednevOptions.filter(function(o) { return !MENU_HIDDEN_ITEMS.includes(o.action); });
    // Стиль 4 = list_title → TYPES[4] = "list_title":
    //   первая строка → серый нон-кликабельный заголовок ("AHK by konstt"),
    //   остальные строки кликабельны. Индексы ответа считаются БЕЗ заголовка (0 = первый пункт).
    let _content = 'AHK by konstt<n>';
    _visible.forEach(function(opt) {
        _content += opt.name + '<n>';
    });
    window.addDialogInQueue(
        '[667,4,"МВД | Повседневная","","Выбрать","Назад",0,0]',
        _content,
        0
    );
};

// Открыть главное меню МВД — теперь сразу показывает серверный диалог 677 (showMvdSubMenu)
window.showMvdMainMenuPage = (e) => {
    showMvdSubMenu(e);
};

// Публичный API для MvdMenu — выполнить действие Повседневной напрямую
window._mvdExecuteAction = function(action, id) {
    giveLicenseTo = (id !== undefined && id !== null && id !== -1) ? id : giveLicenseTo;
    currentAction = action;
    currentMenu = "povsednev";
    // FIX: если профиль ещё не загружен (бинд нажат раньше открытия меню) —
    // сначала загружаем rank/firstName/lastName, потом выполняем действие.
    var doExecute = function() { executePovsednevAction(action, giveLicenseTo); };
    if (!window._mvdFirstName || !window._mvdLastName || !window._mvdRank) {
        if (typeof window._mvdLoadPlayerProfile === 'function') {
            window._mvdLoadPlayerProfile(doExecute);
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
        const _rank = window._mvdRank || '';
        const _lastName = window._mvdLastName || '';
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
    if (!window._mvdLastName || !window._mvdRank) {
        if (typeof window._mvdLoadPlayerProfile === 'function') {
            window._mvdLoadPlayerProfile(doSend);
        } else {
            doSend();
        }
    } else {
        doSend();
    }
};
// Публичный API для LawsHelper — передаёт статью КоАП и активирует авто-подстановку в серверный диалог /takelic
window._mvdSetTakeLicReason = function(reason) {
    lastTakeLicCode = reason;
    _autoTakeLicActive = true;
    setTimeout(() => { _autoTakeLicActive = false; }, 10000);
    console.log(`[AUTO-TAKELIC] Причина установлена через LawsHelper: "${reason}"`);
};
window.showMvdSubMenu = (e) => {
    giveLicenseTo = e;
    currentMenu = "mvd_sub";
    let availableSub = [
        { name: "Повседневная", id: "povsednev" }
    ];
    availableSub.push({ name: trackingName, id: "tracking" });
    availableSub.push({ name: autoCuffName, id: "autocuff" });
    if (window.AUTO_GRAB === true) {
        availableSub.push({ name: autoGrabName, id: "autograb" });
    }
    availableSub.push({ name: getPartnerMenuLabel(), id: "naparnick" });
    availableSub.push({ name: "Вызов адвоката", id: "advmenu" });
    availableSub.push({ name: "Законы", id: "laws" });
    shownMvdSubTypes = availableSub;
    let licenseList = 'AHK by konstt<n>';
    availableSub.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[677,4,"МВД","","Выбрать","Отмена",0,0]`, licenseList, 0);
};
// ==================== МЕНЮ НАПАРНИКА ====================
window.showPartnerMenu = (e) => {
    giveLicenseTo = e;
    // Тихо обновляем ник напарника каждый раз при открытии раздела
    refreshPartnerNickSilent();
    const trackLabel = getPartnerTrackingLabel();
    const menuList =
        `1. ${trackLabel}<n>` +
        `2. ${partnerMessageName}`;
    window.addDialogInQueue(`[682,2,"Напарник","","Выбрать","Назад",0,0]`, menuList, 0);
};
window.showPartnerIdInputDialog = (e) => {
    giveLicenseTo = e;
    const cur = (partnerNick && partnerId) ? `Текущий: ${partnerNick}[${partnerId}]` : `Не задан`;
    window.addDialogInQueue(
        `[683,1,"Напарник — Ввод ID","Введите ID напарника (${cur}):","Подтвердить","Отмена",0,0]`,
        "", 0
    );
};
// ==================== КОНЕЦ МЕНЮ НАПАРНИКА ====================
window.showKoapTypeMenu = (e) => {
    giveLicenseTo = e;
    window._duranOpenMode = 'fine';
    window._duranFineTargetId = (e !== undefined && e !== null) ? e : -1;
    window.openInterface('Zkm');
};
window.showUkInputDialog = (e) => {
    giveLicenseTo = e;
    window._duranOpenMode = 'wanted';
    window._duranWantedTargetId = (e !== undefined && e !== null) ? e : -1;
    window.openInterface('Zkm');
};
window.showTakeLicReasonDialog = (e) => {
    giveLicenseTo = e;
    window.addDialogInQueue(`[684,1,"Причина изъятия прав","Введите статью КоАП (пр.: 3.1):","Подтвердить","Отмена",0,0]`, "", 0);
};
window.showIdInputDialog = (e) => {
    giveLicenseTo = e;
    window.addDialogInQueue(`[668,1,"Ввод ID","Введите ID игрока:","Подтвердить","Отмена",0,0]`, "", 0);
};
window.showTrackingInputDialog = (e) => {
    giveLicenseTo = e;
    window.addDialogInQueue(`[669,1,"Отслеживание","Введите ID для отслеживания:","Начать","Отмена",0,0]`, "", 0);
};
window.sendClientEventCustom = (event, ...args) => {
    console.log(`[EVENT] Событие: ${event}, Аргументы:`, args);

    // Alt+Q — авто-тазер (своп тазер ↔ дигл) перехватывается через keydown (браузерный уровень)

    if (args[0] === "OnDialogResponse" && (args[1] >= 666 && args[1] <= 684)) {
        if (args[1] === 666) { // Главное меню
            const listitem = args[3];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                SendGiveLicenseCommand(giveLicenseTo, listitem);
            } else {
                lastMenuType = null;
                currentMenu = null;
                restoreTrackingTimer();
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
                restoreTrackingTimer();
                return;
            }
        }
        else if (args[1] === 668) { // Диалог ввода ID
            const inputId = args[4];
            // Читаем action из currentAction (биндинги) или window._mvdMenuPendingAction (MvdMenu — fallback)
            const resolvedAction = currentAction || window._mvdMenuPendingAction || null;
            if (args[2] === 1 && resolvedAction) {
                giveLicenseTo = inputId;
                if (resolvedAction === 'takeLicense') {
                    // Перед выполнением изъятия — запросить статью КоАП (причина для серверного диалога)
                    currentAction = null;
                    window._mvdMenuPendingAction = null;
                    setTimeout(() => showTakeLicReasonDialog(giveLicenseTo), 50);
                    return;
                }
                executePovsednevAction(resolvedAction, inputId);
            }
            currentAction = null;
            window._mvdMenuPendingAction = null;
        }
        else if (args[1] === 669) { // Диалог ввода ID для отслеживания
            const inputId = args[4];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                startTracking(inputId);
            } else {
                stopTracking();
                setTimeout(() => {
                    showMvdSubMenu(giveLicenseTo);
                }, 50);
            }
        }
        else if (args[1] === 677) { // Меню МВД sub
            const listitem = args[3];
            if (args[2] === 1 && giveLicenseTo !== -1) {
                HandleMvdSubCommand(listitem);
            } else if (args[2] === 0) {
                // Отмена / ESC — закрываем меню, восстанавливаем уведомление
                restoreTrackingTimer();
            }
        }
        // ==================== НАПАРНИК ДИАЛОГИ ====================
        else if (args[1] === 682) { // Меню Напарник
            const listitem = args[3];
            if (args[2] === 1) {
                if (listitem === 0) {
                    // "Следить за напарником" — если уже включено, отключаем; иначе запрашиваем ID
                    if (partnerTrackingEnabled) {
                        partnerNick = null;
                        partnerId = null;
                        partnerTrackingEnabled = false;
                        _awaitingPartnerId = false;
                        snAdd('[1, "Напарник", "Слежка за напарником отключена", "FF0000", 2500]');
                        console.log('[PARTNER] Слежка отключена');
                        setTimeout(() => showPartnerMenu(giveLicenseTo), 50);
                    } else {
                        setTimeout(() => showPartnerIdInputDialog(giveLicenseTo), 50);
                    }
                } else if (listitem === 1) {
                    // "Сообщение для напарника" — переключатель
                    partnerMessageEnabled = !partnerMessageEnabled;
                    partnerMessageName = `Сообщение для напарника | ${partnerMessageEnabled ? '{00FF00}Вкл' : '{FF0000}Выкл'}`;
                    snAdd(`[1, "Напарник", "Сообщение: ${partnerMessageEnabled ? 'Вкл' : 'Выкл'}", "${partnerMessageEnabled ? '00FF00' : 'FF0000'}", 2500]`);
                    console.log(`[PARTNER] Сообщение для напарника: ${partnerMessageEnabled ? 'вкл' : 'выкл'}`);
                    setTimeout(() => showPartnerMenu(giveLicenseTo), 50);
                }
            } else if (args[2] === 0) {
                // Назад — в МВД подменю
                setTimeout(() => showMvdSubMenu(giveLicenseTo), 50);
            }
        }
        else if (args[1] === 683) { // Ввод ID напарника
            const inputId = args[4];
            if (args[2] === 1 && inputId && inputId.trim()) {
                const rawId = inputId.trim();
                partnerId = rawId;
                partnerNick = null;
                partnerTrackingEnabled = true;

                // Пробуем найти ник из актуального списка игроков — без /id в чат
                const nickFromList = getNickByIdFromList(rawId);
                if (nickFromList) {
                    partnerNick = nickFromList;
                    _awaitingPartnerId = false;
                    window._pendingPartnerId = null;
                    snAdd(`[1, "Напарник", "Напарник: ${nickFromList}[${rawId}]", "00FF00", 3000]`);
                    console.log(`[PARTNER] ✅ Напарник из списка: ${nickFromList}[${rawId}]`);
                } else {
                    // Игрок с таким ID не найден в списке — возможно, не в сети
                    snAdd(`[1, "Напарник", "ID ${rawId} — не найден в списке", "FF4444", 3000]`);
                    console.log(`[PARTNER] ⚠️ ID ${rawId} не найден в списке игроков`);
                }
            } else {
                // Отмена — возврат в меню напарника
                setTimeout(() => showPartnerMenu(giveLicenseTo), 50);
            }
        }
        // ==================== КОНЕЦ НАПАРНИК ДИАЛОГИ ====================
        else if (args[1] === 684) { // Причина изъятия прав (статья КоАП)
            const reason = args[4];
            if (args[2] === 1 && reason && reason.trim()) {
                const trimmed = reason.trim();
                // Добавить " КоАП" если ещё не указан тип
                lastTakeLicCode = /КоАП|УК/i.test(trimmed) ? trimmed : trimmed + ' КоАП';
                _autoTakeLicActive = true;
                setTimeout(() => { _autoTakeLicActive = false; }, 10000);
                console.log(`[AUTO-TAKELIC] Причина установлена: "${lastTakeLicCode}" — запускаем изъятие`);
                executePovsednevAction('takeLicense', giveLicenseTo);
            }
            // Отмена — ничего не делаем (закрываем без действия)
        }
    } else if (args[0] === "OnDialogResponse" && _wantedDialogId !== null && args[1] === _wantedDialogId) {
        // ==================== /WANTED: ВЫБОР ИГРОКА → АВТО-ОТСЛЕЖИВАНИЕ ====================
        if (args[2] === 1) {
            const listitem = parseInt(args[3]);
            const player = _wantedPlayers[listitem];
            if (player) {
                console.log(`[WANTED] ✅ Выбран: ${player.nick}[${player.id}] — запускаем отслеживание`);
                _wantedDialogId = null;
                setTimeout(() => startTracking(player.id, player.nick), 100);
            } else {
                console.log(`[WANTED] ⚠️ Не найден игрок с listitem=${listitem}, всего=${_wantedPlayers.length}`);
                _wantedDialogId = null;
            }
        } else {
            _wantedDialogId = null;
        }
        window.sendClientEventHandle(event, ...args);
        // ==================== КОНЕЦ /WANTED ====================
    } else {
        window.sendClientEventHandle(event, ...args);
    }
};
var __mvdPrevSendChatInput = window.sendChatInput;
window.sendChatInputCustom = e => {
    const args = e.split(" ");
    if (args[0] == "/dahk") {
    targetId = args[1];
    const freshSkin = getSkinIdFromStore();
    if (freshSkin !== null) skinId = Number(freshSkin);
    window._mvdSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
    if (mvdSkins.includes(skinId)) {
        
        const openMenu = () => {
            try {
                const gt = window.interface && window.interface("GameText");
                if (gt && typeof gt.add === 'function') {
                    gt.add('[3, "АНК <span style=\\"color:#0000FF\\">МВД</span>&nbsp;by konstt", 5000, 0, 0, false, false, 2.0]');
                }
            } catch(e) {}
            restoreTrackingTimer();
            refreshPartnerNickSilent();
            showMvdMainMenuPage(args[1]);
        };

        // FIX: меню открываем ВСЕГДА мгновенно — списку диалога 677 профиль не нужен.
        // Профиль (ник/звание) догружаем фоном, не чаще раза в 30 с, чтобы не долбить сервер при неудаче.
        openMenu();
        if (!window._mvdProfileChecked && !(window._mvdFirstName && window._mvdLastName && window._mvdRank)
            && typeof window._mvdLoadPlayerProfile === 'function'
            && Date.now() - (window.__mvdProfileTryAt || 0) > 30000) {
            window.__mvdProfileTryAt = Date.now();
            setTimeout(function() { window._mvdLoadPlayerProfile(); }, 300);
        }
    } else {
        snAdd('[0, "AHK by TG: ZaharKonst", "Не удалось определить фракцию попробуйте ещё раз", "FFFFFF", 5000]');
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
        stopTracking();
        autoCuffEnabled = false;
        trackingName = `Отслеживание | {FF0000}Выкл`;
        autoCuffName = `Auto-cuff | {FF0000}Выкл`;
        // Сброс напарника
        partnerNick = null;
        partnerId = null;
        partnerTrackingEnabled = false;
        partnerMessageEnabled = false;
        _awaitingPartnerId = false;
        partnerMessageName = `Сообщение для напарника | {FF0000}Выкл`;
        sendChatInput("Настройки МВД сброшены. Следующее /mvd откроет главное меню.");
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
const _CHAT_MAX_LEN = 120;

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

// Разбивает длинный текст на части по границам слов
function _splitChatMessage(text) {
    if (!text || text.length <= _CHAT_MAX_LEN) return [text];
    const parts = [];
    let s = text;
    while (s.length > _CHAT_MAX_LEN) {
        let cut = s.lastIndexOf(' ', _CHAT_MAX_LEN);
        if (cut <= 0) cut = _CHAT_MAX_LEN; // нет пробела — жёсткий обрез
        parts.push(s.slice(0, cut));
        s = s.slice(cut).replace(/^\s+/, '');
    }
    if (s) parts.push(s);
    return parts;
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

// Флаг: ожидаем INPUT диалог розыска после выбора "ввести вручную"
let _awaitingRoziskInput = false;

// ── /wanted список: сохраняем ID игроков при открытии диалога ──
let _wantedDialogId = null;      // ID серверного диалога /wanted
let _wantedPlayers = [];         // [ { nick, id }, ... ] — в порядке строк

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
            if (style === 2 && dialogId === 0 && title.includes('Полицейская служба') && window.AUTO_GRAB && typeof window.autoGrab === 'function') {
                if (!window._mvdGrabProcessing) {
                    console.log('[MVD-GRAB] === v2.1 🎯 ТРИГГЕР СРАБОТАЛ — Полицейская служба ===');
                    setTimeout(() => window.autoGrab(), 150);
                }
            }

            // ── /wanted: TABLIST_HEADERS "Список разыскиваемых" — сохраняем игроков ──
            if ((style === 4 || style === 5) && title.includes('разыскиваемых')) {
                _wantedDialogId = dialogId;
                _wantedPlayers = [];
                if (content) {
                    const raw = Array.isArray(content) ? content.join('') : String(content);
                    // Строки разделены <n>, каждая строка: "Ник[ID]<t>Дистанция" или "Ник[ID]	Дистанция"
                    const rows = raw.split('<n>');
                    rows.forEach(row => {
                        // Извлекаем Ник[ID] из строки — формат "Nick_Name[123]"
                        const m = row.match(/([A-Za-z0-9_]+)\[(\d+)\]/);
                        if (m) _wantedPlayers.push({ nick: m[1], id: m[2] });
                    });
                }
                console.log(`[WANTED] Диалог id=${dialogId}, игроков: ${_wantedPlayers.length}`, _wantedPlayers.map(p => p.nick + '[' + p.id + ']').join(', '));
            }

            // ── Авто-"Да" при смене цели погони: MSGBOX "Подтверждение → хотите окончить погоню за X?" ──
            // Если ник в диалоге НЕ совпадает с текущим trackingNickname → авто-подтверждаем смену
            if (style === 0 && title.includes('Подтверждение') && contentText.includes('хотите окончить погоню за')) {
                const _chaseMsgNickM = contentText.match(/погоню за ([A-Za-z0-9_]+)/);
                if (_chaseMsgNickM && currentScanId) {
                    const _chaseMsgNick = _chaseMsgNickM[1];
                    const _isCurrentNick = trackingNickname && _chaseMsgNick === trackingNickname;
                    if (!_isCurrentNick) {
                        console.log(`[CHASE-MSGBOX] ✅ Авто-"Да": диалог для "${_chaseMsgNick}", наш ник="${trackingNickname||'ещё нет'}" (id=${currentScanId}) — подтверждаем`);
                        const _chaseMsgDlgId = dialogId;
                        setTimeout(() => {
                            sendClientEvent(
                                (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined) ? window.gm.EVENT_EXECUTE_PUBLIC : 0,
                                'OnDialogResponse', _chaseMsgDlgId, 1, -1, ''
                            );
                            console.log('[CHASE-MSGBOX] "Да" отправлен — старая погоня прекращена');
                            try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                        }, 150);
                    } else {
                        console.log(`[CHASE-MSGBOX] Ник совпадает (${_chaseMsgNick}) — не трогаем`);
                    }
                }
            }

            // ── Авто-розыск: LIST "Причина выдачи розыска" → выбрать "Ввести вручную" ──
            // Срабатывает ТОЛЬКО если /su был отправлен через наш диалог (пункт 14 меню)
            // [ОБНОВЛЕНО] Сервер поменял меню: заголовок теперь "Выберите действие",
            // пункты "1. Выбрать причину из списка" / "2. Ввести причину в ручную".
            // Старый заголовок "Причина выдачи розыска" оставлен для совместимости.
            const _isWantedListDlg = style === 2 && _autoWantedActive && (
                title.includes('Причина выдачи розыска') ||
                (title.includes('Выберите действие') &&
                 (contentText.includes('Выбрать причину из списка') || contentText.includes('Ввести причину')))
            );
            if (_isWantedListDlg) {
                _autoWantedActive = false; // сбрасываем — чтоб следующий ручной /su не сработал
                console.log('[AUTO-РОЗЫСК] Обнаружен диалог выбора причины — авто-выбор "Ввести в ручную"');
                _awaitingRoziskInput = true;
                // Страховка: если INPUT-диалог не пришёл за 8 сек — снимаем флаг
                setTimeout(() => { _awaitingRoziskInput = false; }, 8000);
                setTimeout(() => {
                    // listitem=1 — второй пункт ("Ввести причину в ручную"), response=1
                    sendClientEvent(
                        (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
                            ? window.gm.EVENT_EXECUTE_PUBLIC
                            : 'server',
                        'OnDialogResponse', dialogId, 1, 1, ''
                    );
                    console.log('[AUTO-РОЗЫСК] Отправлен выбор пункта 2 (ввести вручную)');
                }, 200);
            }

            // ── Авто-изъятие: LIST "Выберите лицензию" → авто-выбор "Водительские права" (listitem=1) ──
            if (style === 2 && title.includes('Выберите лицензию') && _autoTakeLicActive) {
                _autoTakeLicActive = false;
                _awaitingTakeLicInput = true;
                const _takeLicListDlgId = dialogId;
                console.log('[AUTO-TAKELIC] Обнаружен диалог выбора лицензии — авто-выбор "Водительские права"');
                setTimeout(() => {
                    sendClientEvent(
                        (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
                            ? window.gm.EVENT_EXECUTE_PUBLIC
                            : 'server',
                        'OnDialogResponse', _takeLicListDlgId, 1, 1, ''
                    );
                    console.log('[AUTO-TAKELIC] Отправлен выбор "Водительские права" (listitem=1)');
                }, 200);
            }

            // ── Авто-изъятие: INPUT "Укажите причину" → авто-ввод статьи КоАП ──
            if (style === 1 && title.includes('Укажите причину') && _awaitingTakeLicInput) {
                _awaitingTakeLicInput = false;
                const reason = lastTakeLicCode || '3.1 КоАП';
                const _takeLicInputDlgId = dialogId;
                console.log(`[AUTO-TAKELIC] Обнаружен диалог ввода причины — авто-ввод "${reason}"`);
                setTimeout(() => {
                    _origSendClientEventHandle.call(
                        window,
                        (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
                            ? window.gm.EVENT_EXECUTE_PUBLIC
                            : 'server',
                        'OnDialogResponse', _takeLicInputDlgId, 1, 0, reason
                    );
                    console.log(`[AUTO-TAKELIC] Причина "${reason}" отправлена`);
                    lastTakeLicCode = null;
                    setTimeout(() => {
                        try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                        console.log('[AUTO-TAKELIC] Диалог закрыт');
                    }, 100);
                }, 300);
            }

            // ── Авто-розыск: INPUT "Причина выдачи розыска" → вставить причину и закрыть диалог ──
            // [ОБНОВЛЕНО] Заголовок INPUT-диалога теперь просто "Причина выдачи"
            // (текст: "Введите причину, по которой вы хотите обвинить человека").
            // includes('Причина выдачи') покрывает и старый вариант "...розыска".
            if (style === 1 && _awaitingRoziskInput &&
                (title.includes('Причина выдачи') || contentText.includes('обвинить человека'))) {
                _awaitingRoziskInput = false;
                const reason = lastWantedCode || '1.1 УК';
                const _roziskDialogId = dialogId;
                console.log(`[AUTO-РОЗЫСК] Обнаружен INPUT диалог — авто-ввод причины "${reason}"`);
                setTimeout(() => {
                    // Отправляем ответ серверу напрямую через оригинальный обработчик
                    _origSendClientEventHandle.call(
                        window,
                        (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
                            ? window.gm.EVENT_EXECUTE_PUBLIC
                            : 'server',
                        'OnDialogResponse', _roziskDialogId, 1, -1, reason
                    );
                    console.log(`[AUTO-РОЗЫСК] Причина "${reason}" отправлена`);
                    lastWantedCode = null;
                    // Закрываем UI диалога
                    setTimeout(() => {
                        try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                        console.log('[AUTO-РОЗЫСК] Диалог закрыт');
                        runPostActionTimer('wantedFine');
                    }, 100);
                }, 300);
            }
            // ── Перехват серверного диалога 667 стиля 5 (TABLIST_HEADERS) ──
            // Сервер шлёт 667 со стилем 5: первая строка = "Выбор|Действие" (нон-кликабельный заголовок),
            // пункты с задвоенной нумерацией. Заменяем нашим стилем 4, где заголовок = "AHK by konstt".
            // Стиль 4 (наш) НЕ перехватываем — иначе бесконечная рекурсия.
            if (dialogId === 667 && style === 5) {
                console.log('[DIALOG] Перехват серверного 667 стиля 5 → заменяем нашим меню (стиль 4)');
                setTimeout(() => window.showPovsednevMenuPage(giveLicenseTo), 50);
                return; // не передаём в оригинальный обработчик
            }
        }
    } catch (err) {
        console.error('[DIALOG] Ошибка перехвата:', err.message);
    }
    return _dlgOrigAddDialogInQueue.call(this, dialogParams, content, priority);
};

console.log('[DIALOG MONITOR] Загружен. Все диалоги выводятся в консоль.');
// ==================== END DIALOG MONITOR ====================

// АВТОБРАНИЕ МВД Авто-снаряжение — включается только если AUTO_GRAB === true (LoadAhk патчит константы ниже перед eval) Используем var чтоб...
var AUTO_GRAB = false;
var AUTO_GRAB_SKIP = [];
// Явно пишем в window чтобы showMvdSubMenu (загруженный ДО eval) видел значение
window.AUTO_GRAB = AUTO_GRAB;
window.AUTO_GRAB_SKIP = AUTO_GRAB_SKIP;
// Проверяем и локальную переменную и window (на случай если патч LoadAhk сработал через window)
if (AUTO_GRAB || window.AUTO_GRAB === true) {
(function() {
console.log('[MVD-GRAB] === v2.2 🔫 БЛОК AUTO_GRAB ЗАПУЩЕН (МОМЕНТАЛЬНЫЙ) ===');
window.AUTO_GRAB = true; // гарантируем что window.AUTO_GRAB = true внутри блока

// ==================== ID ПРЕДМЕТОВ ====================
 const ITEM = {
     DEAGLE:      19,   // Desert Eagle
     AMMO_MAGNUM: 363,  // Патроны .44 Magnum
     AKM:         21,   // АКМ
     AMMO_762:    368,  // Патроны 7.62x39
     BATON:       32,   // Дубинка
     MEDKIT:      2,    // Аптечка
     PAINKILLERS: 379,  // Обезболивающее
     RADAR_GUN:   276,  // Тауметр
     DIAGNOSTICS: 254,  // Набор диагностики
     TASER:       13,   // Тазер
     AKS74U:      18,   // АКС-74У
     REMINGTON:   14,   // Remington 870
     AMMO_545:    366,  // Патроны 5.45x39
     AMMO_1270:   365,  // Патроны 12x70
     REPAIRKIT:   44,   // Ремонтный комплект
 };

 // ==================== ПОРОГИ ПАТРОНОВ ====================
 const AMMO_THRESHOLD = { MAGNUM: 30, AK762: 60, AKS545: 60, REM1270: 20 };

 // ==================== ПОЗИЦИИ В МЕНЮ МВД (0-based) ====================
 const MENU = {
     PAINKILLERS:  0,
     MEDKIT:       1,
     BATON:        2,
     WAND:         3,
     VEST:         4,
     RADAR_GUN:    5,
     DIAGNOSTICS:  6,
     TASER:        7,
     DEAGLE:       8,
     AKM:          9,
     AKS74U:      10,
     REMINGTON:   11,
     AMMO_MAGNUM: 12,
     AMMO_762:    13,
     AMMO_545:    14,
     AMMO_1270:   15,
     REPAIRKIT:   16,
 };

 const DIALOG_ID = 0;
 const CT = { ACC: 0, INV: 1, BACK: 2, EXTRA: 3 };

 let isProcessing = false;

 function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

 function notify(title, text, color = "FFFFFF") {
     snAdd(`[1, "${title}", "${text}", "${color}", 2500]`);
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
     if (isProcessing) return;
     isProcessing = true;

     // ── ПАТЧИ: скрываем визуал инвентаря на ВЕСЬ авто-граб ──
     const _grabOrigPlaySound         = window.playSound;
     const _grabOrigSetHudStatus      = window.setHudStatus;
     const _grabOrigSetDrawLabel      = window.setDrawLabelStatus;
     let _grabPatchesActive = true;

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
         window.setDrawLabelStatus = function(status) {
             if (_grabPatchesActive) return;
             return _grabOrigSetDrawLabel.apply(this, arguments);
         };
     }

     function restoreGrabPatches() {
         _grabPatchesActive = false;
         window.playSound          = _grabOrigPlaySound;
         window.setHudStatus       = _grabOrigSetHudStatus;
         window.setDrawLabelStatus = _grabOrigSetDrawLabel;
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
         const skipList = (typeof AUTO_GRAB_SKIP !== 'undefined' && AUTO_GRAB_SKIP.length) ? AUTO_GRAB_SKIP : ((typeof window._mvdGrabSkip !== 'undefined') ? window._mvdGrabSkip : []);
         const skip = (key) => skipList.includes(key);

         const has = {
             medkit:      skip('medkit')      ? 999 : (findItemInInv(ITEM.MEDKIT)  ? 1 : 0),
             baton:       skip('baton')       ? 1   : (findItem(ITEM.BATON)       ? 1 : 0),
             vest:        skip('vest') ? 100 : armourVal,
             deagle:      skip('deagle')      ? 1   : (findItem(ITEM.DEAGLE)      ? 1 : 0),
             magnum:      skip('magnum')      ? 999 : countItem(ITEM.AMMO_MAGNUM),
             akm:         skip('akm')         ? 1   : (findItem(ITEM.AKM)         ? 1 : 0),
             ammo762:     skip('ammo762')     ? 999 : countItem(ITEM.AMMO_762),
             painkillers: skip('painkiller')  ? 1   : (findItem(ITEM.PAINKILLERS) ? 1 : 0),
             radarGun:    skip('taumeter')    ? 1   : (findItem(ITEM.RADAR_GUN)   ? 1 : 0),
             diagnostics: skip('diag')        ? 1   : (findItem(ITEM.DIAGNOSTICS) ? 1 : 0),
             taser:       skip('taser')       ? 1   : (findItem(ITEM.TASER)       ? 1 : 0),
             aks74u:      skip('aks74u')      ? 1   : (findItem(ITEM.AKS74U)      ? 1 : 0),
             ammo545:     skip('ammo545')     ? 999 : countItem(ITEM.AMMO_545),
             remington:   skip('remington')   ? 1   : (findItem(ITEM.REMINGTON)   ? 1 : 0),
             ammo1270:    skip('ammo12x70')   ? 999 : countItem(ITEM.AMMO_1270),
             wand:        skip('baton2')      ? 1   : 0,
             repairkit:   skip('repairkit')   ? 1   : (ITEM.REPAIRKIT == null ? 1 : (findItem(ITEM.REPAIRKIT) ? 1 : 0)),
         };

         const need = {
             painkillers: !has.painkillers,
             medkit:      has.medkit < 1,
             baton:       !has.baton,
             wand:        !has.wand,
             vest:        has.vest < 10,
             radarGun:    !has.radarGun,
             diagnostics: !has.diagnostics,
             taser:       !has.taser,
             deagle:      !has.deagle,
             magnum:      has.magnum < AMMO_THRESHOLD.MAGNUM,
             akm:         !has.akm,
             ammo762:     has.ammo762 < AMMO_THRESHOLD.AK762,
             aks74u:      !has.aks74u,
             ammo545:     has.ammo545 < AMMO_THRESHOLD.AKS545,
             remington:   !has.remington,
             ammo1270:    has.ammo1270 < AMMO_THRESHOLD.REM1270,
             repairkit:   !has.repairkit,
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
             notify("МВД", "Всё снаряжение есть ✓", "00FF00");
             return; 
         }

         // ── Шаг 4: МОМЕНТАЛЬНО берём предметы из меню ──
         const toTake = [];
         if (need.painkillers) toTake.push({ name: "Обезболивающее",                          idx: MENU.PAINKILLERS });
         if (need.medkit)      toTake.push({ name: "Аптечка",                                 idx: MENU.MEDKIT });
         if (need.baton)       toTake.push({ name: "Дубинка",                                 idx: MENU.BATON });
         if (need.wand)        toTake.push({ name: "Жезл",                                    idx: MENU.WAND });
         if (need.vest)        toTake.push({ name: `Бронежилет (${armourVal}%)`,              idx: MENU.VEST });
         if (need.radarGun)    toTake.push({ name: "Тауметр",                                 idx: MENU.RADAR_GUN });
         if (need.diagnostics) toTake.push({ name: "Диагностика",                             idx: MENU.DIAGNOSTICS });
         if (need.deagle)      toTake.push({ name: "Desert Eagle",                            idx: MENU.DEAGLE });
         if (need.taser)       toTake.push({ name: "Тазер",                                   idx: MENU.TASER });
         if (need.magnum)      toTake.push({ name: `Патроны .44 (есть: ${has.magnum})`,       idx: MENU.AMMO_MAGNUM });
         if (need.akm)         toTake.push({ name: "АКМ",                                     idx: MENU.AKM });
         if (need.ammo762)     toTake.push({ name: `Патроны 7.62 (есть: ${has.ammo762})`,     idx: MENU.AMMO_762 });
         if (need.aks74u)      toTake.push({ name: "АКС-74У",                                 idx: MENU.AKS74U });
         if (need.ammo545)     toTake.push({ name: `Патроны 5.45 (есть: ${has.ammo545})`,     idx: MENU.AMMO_545 });
         if (need.remington)   toTake.push({ name: "Remington 870",                           idx: MENU.REMINGTON });
         if (need.ammo1270)    toTake.push({ name: `Патроны 12x70 (есть: ${has.ammo1270})`,   idx: MENU.AMMO_1270 });
         if (need.repairkit)   toTake.push({ name: "Ремонтный комплект",                      idx: MENU.REPAIRKIT });

         for (let i = 0; i < toTake.length; i++) {
             console.log(`[MVD-GRAB] → беру: ${toTake[i].name} (idx=${toTake[i].idx}) [МОМЕНТАЛЬНО]`);
             take(toTake[i].idx);
             // Микро-задержка 20мс на случай жесткого анти-флуда на сервере.
             // Для глаза это выглядит как мгновенное выполнение.
             await sleep(20); 
         }

         // ⚠️ ВАЖНО: Закрываем меню принудительно, чтобы сервер не переоткрывал диалог
         closeMenu();

         const notifyNames = toTake.map(t => t.name.replace(/ \(есть: \d+\)/, ''));
         notify("МВД", notifyNames.join(", "), "00FF00");
         window.playSound("inventory/take_light.mp3");

     } catch (err) {
         console.error('[MVD-GRAB] Ошибка:', err);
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
         console.log('[MVD-GRAB] готов (моментальный + закрытие меню)');
     }
 }

 // ==================== ТРИГГЕР ====================
 window.autoGrab = autoGrab;
 Object.defineProperty(window, '_mvdGrabProcessing', {
     get: () => isProcessing,
     configurable: true
 });
 console.log('[MVD-GRAB] === v2.2 ✅ ГОТОВ — жду диалог Полицейская служба ===');
})();
} // end if (AUTO_GRAB)
// ==================== END АВТОБРАНИЕ МВД ====================

// ==================== АВТО-ТАЗЕР v19 — USE ACTION (без рюкзака) ====================
// Вместо физического перемещения между контейнерами — симулируем ПКМ "Использовать".
// Не нужен рюкзак. Первое нажатие → Использовать Тазер. Повторное → Использовать Дигл.
(function() {
    const ITEM_DEAGLE = 19;
    const ITEM_TASER  = 13;
    const CT = { ACC: 0, INV: 1, BACK: 2, EXTRA: 3 };
    const CT_NAMES = { 0: 'ACC', 1: 'INV', 2: 'BACK', 3: 'EXTRA' };

    let _busy        = false;
    let _busyTimer   = null;
    let _swapActive  = false;
    // false = дигл активен → следующее нажатие: "Использовать" тазер
    // true  = тазер активен → следующее нажатие: "Использовать" дигл
    let _taserEquipped = false;

    const _origSetCursorStatus = window.setCursorStatus;

    function applyPatches() {
        _swapActive = true;
        // Скрываем курсор инвентаря, но оставляем движение персонажа
        window.setCursorStatus = function(name, status, allowMovement) {
            if (_swapActive && name === 'InventoryNew') {
                try {
                    if (typeof engine !== 'undefined' && engine.trigger) {
                        engine.trigger("SetCursorStatus", false, true);
                    }
                } catch(e) {}
                return;
            }
            return _origSetCursorStatus.apply(this, arguments);
        };
    }

    function restoreOriginals() {
        window.setCursorStatus = _origSetCursorStatus;
    }

    function clearBusy() {
        clearTimeout(_busyTimer);
        _busy       = false;
        _swapActive = false;
        restoreOriginals();
        console.log('[АВТО-ТАЗЕР] готов');
    }

    // Ищем предмет во всех контейнерах инвентаря
    function findItemAnywhere(items, itemId) {
        for (const cid of [CT.INV, CT.BACK, CT.ACC, CT.EXTRA]) {
            const c = items[cid];
            if (!c) continue;
            for (const [slot, item] of Object.entries(c)) {
                if (item?.id === itemId) {
                    const loc = { cid, slot: parseInt(slot), count: item.count || 1 };
                    console.log(`[АВТО-ТАЗЕР] findItem(id=${itemId}): ${CT_NAMES[cid]} slot${loc.slot}`);
                    return loc;
                }
            }
        }
        return null;
    }

    function tryGetItems() {
        try {
            const inv   = window.interface('InventoryNew');
            const items = inv?.items;
            if (!items) return null;
            if (items[CT.INV] !== undefined || items[CT.BACK] !== undefined) return items;
        } catch(e) {}
        return null;
    }

    // GameText-уведомление для авто-тазера (bottom-type, тип 3)
    // text — строка с ~X~ тегами (~r~ красный, ~g~ зелёный, ~b~ синий, ~o~ оранжевый, ~w~ белый)
    // ~n~ — перенос строки внутри GameText
    function _swapGtNotify(text, duration) {
        try {
            var gt = window.interface && window.interface('GameText');
            if (gt && typeof gt.add === 'function') {
                // [type, text, duration, offset, keyCode, forceShow, playSound, fontSize]
                gt.add(JSON.stringify([3, text, duration, 0, 0, true, false, 2]));
                return true;
            }
        } catch(e) {}
        return false; // фоллбэк — вызывающий позовёт snAdd
    }

    function swapTaserDeagle() {
        if (!mvdSkins.includes(skinId)) {
            console.log('[АВТО-ТАЗЕР] не МВД форма, пропуск');
            return;
        }
        if (_busy) {
            console.log('[АВТО-ТАЗЕР] занят, пропуск');
            return;
        }
        _busy = true;
        _busyTimer = setTimeout(() => {
            if (_busy) {
                _busy       = false;
                _swapActive = false;
                restoreOriginals();
                console.log('[АВТО-ТАЗЕР] таймаут сброса');
            }
        }, 5000);

        // Если тазер одет — следующее нажатие даёт дигл, и наоборот
        const targetItemId = _taserEquipped ? ITEM_DEAGLE : ITEM_TASER;
        const targetName   = _taserEquipped ? 'Дигл'      : 'Тазер';

        const clientThinksOpen = !!(
            window.getInterfaceStatus &&
            window.getInterfaceStatus('InventoryNew')
        );

        function doOpenAndUse() {
            applyPatches();
            console.log('[АВТО-ТАЗЕР] открываем инвентарь (USE mode)...');
            sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInventoryDisplayChange');

            let attempts    = 0;
            const maxAttempts = 40; // 40 × 50мс = 2 секунды
            const poll = setInterval(() => {
                attempts++;
                const items = tryGetItems();

                if (!items) {
                    if (attempts >= maxAttempts) {
                        clearInterval(poll);
                        console.log('[АВТО-ТАЗЕР] items не появились, отмена');
                        sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInventoryDisplayChange');
                        if (!_swapGtNotify('~r~АВТО-ТАЗЕР~n~~w~Ошибка: инвентарь не открылся', 3000))
                            snAdd('[1, "АВТО-ТАЗЕР", "Ошибка: инвентарь не открылся", "FF0000", 3000]');
                        clearBusy();
                    }
                    return;
                }

                clearInterval(poll);
                console.log(`[АВТО-ТАЗЕР] items получены (попытка ${attempts})`);

                const itemLoc = findItemAnywhere(items, targetItemId);
                if (!itemLoc) {
                    console.log(`[АВТО-ТАЗЕР] ${targetName} не найден`);
                    sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInventoryDisplayChange');
                    if (!_swapGtNotify('~o~АВТО-ТАЗЕР~n~~w~' + targetName + ' не найден в инвентаре', 3000))
                        snAdd(`[1, "АВТО-ТАЗЕР", "${targetName} не найден в инвентаре", "FF4400", 3000]`);
                    clearBusy();
                    return;
                }

                // Симулируем ПКМ "Использовать" — точно как движок: OnInventoryItemUse, cid, slot
                sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInventoryItemUse',
                    itemLoc.cid, itemLoc.slot);
                console.log(`[АВТО-ТАЗЕР] OnInventoryItemUse: cid=${itemLoc.cid} slot=${itemLoc.slot}`);

                setTimeout(() => {
                    // ── 1. Восстанавливаем оригинальный setCursorStatus ──
                    clearBusy();

                    // ── 2. Принудительно убираем курсор (мог застрять из-за патча) ──
                    try { window.setCursorStatus('InventoryNew', false); } catch(e) {}

                    // ── 3. Закрываем инвентарь ТОЛЬКО на клиенте, БЕЗ серверного события ──
                    // ВАЖНО: НЕ отправляем OnInventoryDisplayChange на сервер!
                    // После OnInventoryItemUse сервер сам закрывает инвентарь (CloseInterface).
                    // Если отправить DisplayChange когда сервер уже закрыл — он снова ОТКРОЕТ
                    // (race condition: toggle-событие переключает закрытый инвентарь в открытый).
                    // Вместо этого — даём серверу 200мс и закрываем только клиентски если нужно.
                    setTimeout(() => {
                        try {
                            if (window.getInterfaceStatus && window.getInterfaceStatus('InventoryNew')) {
                                console.log('[АВТО-ТАЗЕР] сервер не закрыл инвентарь — клиентское закрытие');
                                window.closeInterface('InventoryNew');
                            } else {
                                console.log('[АВТО-ТАЗЕР] инвентарь уже закрыт сервером');
                            }
                        } catch(e) {}
                    }, 200);

                    // ── 4. Переключаем состояние и уведомление ──
                    _taserEquipped = !_taserEquipped;
                    const label   = _taserEquipped ? 'Тазер активен' : 'Дигл активен';
                    const gtColor = _taserEquipped ? '~g~'            : '~b~';
                    if (!_swapGtNotify('~w~АВТО-ТАЗЕР~n~' + gtColor + label, 2000))
                        snAdd(`[1, "АВТО-ТАЗЕР", "${label}", "00CC44", 2000]`);
                }, 300);
            }, 50);
        }

        if (clientThinksOpen) {
            // Клиент считает инвентарь открытым — сначала синхронизируем
            console.log('[АВТО-ТАЗЕР] ⚠️ Клиент считает инвентарь открытым — синхронизация');
            sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnInventoryDisplayChange');
            try { window.closeInterface('InventoryNew'); } catch(e) {}
            setTimeout(() => { doOpenAndUse(); }, 300);
        } else {
            doOpenAndUse();
        }
    }

    window._mvdSwapTaserDeagle = swapTaserDeagle;
    console.log('[АВТО-ТАЗЕР] v20 готов (USE action — без рюкзака, race-condition fix)');
})();
// ==================== END АВТО-ТАЗЕР: USE ACTION ====================

// ==================== АВТО-ВЫБРОС ИЗ АВТО (Alt+U — /ejectout каждую секунду) ====================
(function() {
    var _ejectActive = false;   // флаг: выброс сейчас работает
    var _ejectTimer  = null;    // setInterval id
    var _ejectTick   = 0;       // счётчик тиков (для лога)

    function startEject() {
        if (_ejectActive) {
            // Повторное нажатие — останавливаем
            stopEject();
            return;
        }
        _ejectActive = true;
        _ejectTick   = 0;

        // Уведомление: выброс начат
        snAdd('[1, "АВТО-ВЫБРОС", "Выбрасываем из авто...", "FF8800", 2000]');
        console.log('[АВТО-ВЫБРОС] запущен');

        // Первый /ejectout немедленно
        sendChatInput('/ejectout');
        _ejectTick++;

        // Далее каждую секунду
        _ejectTimer = setInterval(function() {
            if (!_ejectActive) {
                clearInterval(_ejectTimer);
                _ejectTimer = null;
                return;
            }
            sendChatInput('/ejectout');
            _ejectTick++;
            console.log('[АВТО-ВЫБРОС] тик #' + _ejectTick);
        }, 1000);
    }

    function stopEject() {
        if (!_ejectActive) return;
        _ejectActive = false;
        if (_ejectTimer) {
            clearInterval(_ejectTimer);
            _ejectTimer = null;
        }
        snAdd('[1, "АВТО-ВЫБРОС", "Остановлен", "FF4444", 2000]');
        console.log('[АВТО-ВЫБРОС] остановлен после ' + _ejectTick + ' тиков');
    }

    function toggleEject() {
        if (_ejectActive) {
            stopEject();
        } else {
            startEject();
        }
    }

    // Экспортируем — LoadAhk.js вызывает через window._mvdAutoEject()
    window._mvdAutoEject    = toggleEject;
    window._mvdStopEject    = stopEject;   // на случай принудительной остановки снаружи

    console.log('[АВТО-ВЫБРОС] v1 готов (Alt+U → /ejectout каждую секунду)');
})();
// ==================== END АВТО-ВЫБРОС ИЗ АВТО ====================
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

// ЗАГРУЗЧИК ПРОФИЛЯ ИГРОКА (ник + звание): «тихое» чтение без открытия MainMenu.
// На событие MainMenu_OnPlayerChangeTab(Statistics) сервер шлёт статистику в
// interface('MainMenu').onServerResponse(0, json). Окно открывать не нужно: на время ответа вместо окна
// подставляется «приёмник», забираем ник и звание и сразу сообщаем серверу, что меню «закрыто».
(function() {
'use strict';
var _fetching = false;

// ── Кэш профиля (ник + звание) между запусками игры ──────────────────────────
// Звание есть только на сервере, поэтому раньше каждое первое /dahk ждало ответа сервера.
// Теперь прошлый результат лежит в localStorage и применяется сразу, как только известен ник;
// актуальность проверяется фоновой тихой сверкой (без окон и мерцания) — как в ПРАВО.
var _PROFILE_CACHE_KEY = 'mvd_profile_v1';
function _currentNick() {
    try { return window.App.$store.getters['player/nickName'] || ''; } catch(e) { return ''; }
}
function _cacheRead() {
    try { var raw = localStorage.getItem(_PROFILE_CACHE_KEY); return raw ? JSON.parse(raw) : null; } catch(e) { return null; }
}
function _cacheWrite(nick, rank) {
    try { if (nick) localStorage.setItem(_PROFILE_CACHE_KEY, JSON.stringify({ nick: nick, rank: rank || '', ts: Date.now() })); } catch(e) {}
}

// Аварийная очистка стилей/оверлея от прошлых версий скрипта
try {
    var _leftoverStyle = document.getElementById('mvd-profile-styles');
    if (_leftoverStyle && _leftoverStyle.parentNode) _leftoverStyle.parentNode.removeChild(_leftoverStyle);
    var _leftoverOverlay = document.getElementById('mvd-profile-scan-overlay');
    if (_leftoverOverlay && _leftoverOverlay.parentNode) _leftoverOverlay.parentNode.removeChild(_leftoverOverlay);
} catch(e) {}

function applyProfileResult(nick, rank, fromCache) {
    window._mvdProfileChecked = true;
    if (!fromCache) _cacheWrite(nick, rank);
    window._mvdCallsign = nick || '';
    window._mvdRank = rank || '';
    var nickParts = (nick || '').split(/[_\s]+/);
    window._mvdFirstName = nickParts[0] || '';
    window._mvdLastName = nickParts[1] || '';
}

// Индексы ответа как в MainMenu.js (updateMainStats): [0] — ник, [9] — [rang, rangName, title].
function silentReadProfile(cb) {
    var origInterface = window.interface;
    var alreadyOpen = false;
    try { alreadyOpen = !!window.getInterfaceStatus('MainMenu'); } catch(e) {}
    if (alreadyOpen || typeof origInterface !== 'function' || typeof window.sendClientEventHandle !== 'function') {
        cb(null); // меню уже открыто игроком / нет нужных функций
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
        if (name === 'MainMenu' && !settled) return sink; // FIX: закрытый MainMenu тоже возвращает объект (!r было всегда false → ответ шёл мимо и ждали таймаут)
        return r;
    };

    window.interface = wrapper;
    timer = setTimeout(function() { finish(null); }, 2000);
    try {
        // Сервер при совпадении вкладки возвращает false без данных —
        // поэтому сначала сброс «текущей вкладки», затем запрос Statistics.
        window.sendClientEventHandle(EVT, 'MainMenu_OnPlayerCloseInterface');
        window.sendClientEventHandle(EVT, 'MainMenu_OnPlayerChangeTab', 1); // 1 = «Персонаж»
    } catch(e) {
        finish(null);
    }
}

// ── Основная функция: считывает ОДИН РАЗ, дальше возвращает сохранённые данные ──
function loadPlayerProfile(callback, force) {
    // Если профиль уже считан (в т.ч. из кэша; даже без звания) — повторно не читаем.
    // force=true — фоновая сверка: идём на сервер, даже если данные уже есть.
    if (!force && (window._mvdProfileChecked || (window._mvdFirstName && window._mvdLastName && window._mvdRank))) {
        console.log('[Profile] Данные уже загружены — использую сохранённые');
        if (callback) callback({
            nickname: window._mvdCallsign,
            orgRangName: window._mvdRank
        });
        return;
    }

    if (_fetching) {
        // Уже идёт загрузка — ждём завершения
        var waitPoll = setInterval(function() {
            if (!_fetching) {
                clearInterval(waitPoll);
                if (callback) callback({
                    nickname: window._mvdCallsign,
                    orgRangName: window._mvdRank
                });
            }
        }, 100);
        return;
    }

    _fetching = true;
    window._mvdProfileLoading = true; // блокируем патч вкладки пока читаем профиль
    console.log('[Profile] Загрузка данных персонажа (тихое чтение)...');

    silentReadProfile(function(data) {
        _fetching = false;
        window._mvdProfileLoading = false;
        if (data && data.nickname && data.orgRangName) {
            applyProfileResult(data.nickname, data.orgRangName);
            console.log('[Profile] ✅ Запомнено: ' + window._mvdRank + ' ' + window._mvdFirstName + ' ' + window._mvdLastName);
        } else if (data) {
            applyProfileResult(data.nickname, '');
            console.log('[Profile] Звания нет (не в организации)');
        } else {
            console.warn('[Profile] ⚠️ Данные не получены (меню открыто игроком / нет ответа сервера)');
        }
        if (callback) callback({
            nickname: window._mvdCallsign,
            orgRangName: window._mvdRank
        });
    });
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
                window._mvdFirstName = null;
                window._mvdLastName = null;
                window._mvdRank = null;
                window._mvdCallsign = null;
                window._mvdProfileChecked = false;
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

    // ── Мгновенная подгрузка из кэша, как только стал известен ник ───────────
    (function _hydrateProfile(n) {
        if (window._mvdProfileChecked) return;
        var nick = _currentNick();
        if (nick && nick !== 'Name_Surname') {
            var c = _cacheRead();
            if (c && c.nick === nick) {
                applyProfileResult(nick, c.rank, true);
                console.log('[Profile] ⚡ Профиль из кэша: ' + (c.rank || 'без звания') + ' ' + nick);
            }
            return;
        }
        if ((n || 0) < 300) setTimeout(function() { _hydrateProfile((n || 0) + 1); }, 100);
    })(0);

    // ── Фоновая предзагрузка/сверка профиля ──────────────────────────────────
    // Ждём, пока игрок реально подключится к серверу (иначе сервер не ответит на запрос),
    // затем читаем профиль тихо. Есть кэш — спешить некуда (данные уже применены);
    // нет кэша — стартуем быстрее.
    function _waitConnected(cb, n) {
        var ok = false;
        try { ok = !!window.App.$store.getters['player/isPlayerConnected']; } catch(e) {}
        if (ok) { setTimeout(cb, window._mvdProfileChecked ? 1500 : 600); return; }
        if ((n || 0) < 600) setTimeout(function() { _waitConnected(cb, (n || 0) + 1); }, 1000);
    }
    _waitConnected(function() {
        var _hadCache = !!window._mvdProfileChecked;
        console.log('[Profile] 🔄 Фоновая ' + (_hadCache ? 'сверка' : 'предзагрузка') + ' профиля после входа в игру...');
        loadPlayerProfile(function(data) {
            if (data && data.orgRangName) {
                console.log('[Profile] ✅ Профиль актуален: ' + data.orgRangName + ' ' + (window._mvdFirstName||'') + ' ' + (window._mvdLastName||''));
            } else if (!_hadCache) {
                console.warn('[Profile] ⚠️ Предзагрузка: данные не получены — при первом /dahk будет повторная попытка');
            }
        }, true);
    });
});

// ── Пассивный сбор звания: когда сервер сам открывает MainMenu (M, /menu), в params уже лежит ──
// статистика персонажа [0, вкладка, json] (тип 0 = UPDATE_MAIN_STATS, [9] = [ранг, звание, орг.]).
// Берём оттуда ник и звание бесплатно: без запросов, окон и ожидания; заодно обновляется кэш.
window._mvdHarvestMainMenuParams = function(params) {
    try {
        if (!params || _fetching) return;
        var p = typeof params === 'string' ? JSON.parse(params.replace(/\n/, '\\n')) : params;
        if (!Array.isArray(p) || Number(p[0]) !== 0 || p[2] === undefined || p[2] === null) return;
        var arr = typeof p[2] === 'string' ? JSON.parse(p[2]) : p[2];
        if (!Array.isArray(arr)) return;
        var nick = _currentNick() || arr[0] || '';
        if (!nick) return;
        var org = Array.isArray(arr[9]) ? arr[9] : [];
        applyProfileResult(nick, org[1] || '');
        console.log('[Profile] 🔁 Звание обновлено из открытия меню: ' + (org[1] || 'без звания'));
    } catch(e) {}
};

window._mvdLoadPlayerProfile = loadPlayerProfile;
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
function _isBareClientOpen(p) {
    try {
        if (p === undefined || p === null || p === '') return true;
        if (typeof p === 'string') p = JSON.parse(p.replace(/\n/, '\\n'));
        return Array.isArray(p) && p[0] === 'not_from_server' && Number(p[1]) === 0;
    } catch(e) { return false; }
}
function applyMainMenuTabPatch() {
    var _origOI = window.openInterface;
    window.openInterface = function(name, params) {
        if (name === 'MainMenu' && typeof window._mvdHarvestMainMenuParams === 'function') {
            window._mvdHarvestMainMenuParams(params);
        }
        var result = _origOI.apply(this, arguments);
        if (name === 'MainMenu' && !window._mvdProfileLoading && _isBareClientOpen(params)) {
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
    console.log('[MVD] Патч MainMenu→Персонаж активен');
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

// ==================== /SCC — БЛОК АРЕСТОВАННЫХ ПРЕСТУПНИКОВ ====================
// /scc         → выбор периода → таблица TOP-20 с A/D навигацией (как серверная)
// /scc <число> → то же самое, но в список вставляется свой ник с указанным числом
(function () {

    // ── Dialog ID (уникальные, не пересекаются с основными диалогами) ──────────
    var SCC_PERIOD_DLG = 695;   // список выбора временного периода
    var SCC_TABLE_DLG  = 696;   // таблица TABLIST_HEADERS

    // ── Временные периоды (копия с сервера) ─────────────────────────────────────
    var SCC_PERIODS = [
        'За последний час',
        'За сегодня',
        'За последние 3 дня',
        'За последние 7 дней',
        'За последние 30 дней',
        'За всё время'
    ];

    // ── Базовые данные (из скриншота, строка за строкой) ────────────────────────
    var SCC_BASE = [
        { nick: 'Stepa_Bambino',       count: 50 },
        { nick: 'Don_Royale',          count: 44 },
        { nick: 'Shine_Reinhartz',     count: 43 },
        { nick: 'Ilyha_Prime',         count: 37 },
        { nick: 'Kasper_Winston',      count: 32 },
        { nick: 'Finter_Danter',       count: 29 },
        { nick: 'Vadim_Berkutov',      count: 28 },
        { nick: 'Exstazzy_Freimovich', count: 27 },
        { nick: 'Hamallian_Nagasaki',  count: 24 },
        { nick: 'Dmitry_Chipkin',      count: 23 },
        { nick: 'Skovel_Bartosh',      count: 21 },
        { nick: 'Luis_Janvier',        count: 21 },
        { nick: 'Miko_Hasanov',        count: 20 },
        { nick: 'Bonaparte_Syncrage',  count: 19 },
        { nick: 'Loker_Jerkmeoff',     count: 19 },
        { nick: 'Sarkis_Manucharov',   count: 18 },
        { nick: 'Denis_Veratti',       count: 18 },
        { nick: 'Adusik_Ponal',        count: 18 },
        { nick: 'Bodya_Shevchenky',    count: 18 },
        { nick: 'Aekas_Blesses',       count: 17 }
    ];

    // ── Состояние ────────────────────────────────────────────────────────────────
    var _sccMyCount = null;   // число из /scc N (null = не задано)
    var _sccOpen    = false;  // true пока диалог /scc активен (блокирует посторонние ID)

    // ── Получить свой ник из стора ───────────────────────────────────────────────
    function _sccGetMyNick() {
        try {
            var n = window.App && window.App.$store &&
                    window.App.$store.getters &&
                    window.App.$store.getters['player/nickName'];
            if (n && n !== 'Name_Surname') return n;
        } catch (e) {}
        return null;
    }

    // ── Построить список для таблицы ────────────────────────────────────────────
    // Если задан _sccMyCount — вставляем себя в нужную позицию после сортировки.
    function _sccBuildList() {
        var list = SCC_BASE.map(function (e) { return { nick: e.nick, count: e.count }; });
        if (_sccMyCount !== null) {
            var myNick = _sccGetMyNick();
            if (myNick) {
                // Убираем свой ник, если случайно уже есть в базе
                list = list.filter(function (e) { return e.nick !== myNick; });
                list.push({ nick: myNick, count: _sccMyCount });
                // Сортируем по убыванию (как на сервере)
                list.sort(function (a, b) { return b.count - a.count; });
            }
        }
        return list;
    }

    // ── Показать диалог выбора периода ──────────────────────────────────────────
    function _sccShowPeriod() {
        _sccOpen = true;
        var content = SCC_PERIODS.map(function (p, i) {
            return (i + 1) + '. ' + p;
        }).join('<n>');
        // style 2 = LIST, кнопки "Далее" / "Назад" — точно как на сервере
        window.addDialogInQueue(
            '[' + SCC_PERIOD_DLG + ',2,"МВД | Арестованные преступники","","Далее","Назад",0,0]',
            content,
            0
        );
        console.log('[SCC] Диалог выбора периода открыт');
    }

    // ── Показать таблицу арестованных ───────────────────────────────────────────
    function _sccShowTable() {
        var list = _sccBuildList();
        // style 5 = TABLIST_HEADERS
        // Первая строка — заголовки (разделитель колонок <t>), дальше строки данных (<n>)
        // Одна кнопка "Назад" — как в оригинале
        var content = 'Имя<t>Количество';
        list.forEach(function (e, i) {
            content += '<n>' + (i + 1) + '. ' + e.nick + '<t>' + e.count;
        });
        window.addDialogInQueue(
            '[' + SCC_TABLE_DLG + ',5,"Количество арестованных преступников","","Назад","",0,0]',
            content,
            0
        );
        console.log('[SCC] Таблица арестованных открыта (своё число: ' + _sccMyCount + ')');
    }

    // ── Перехват sendChatInput ───────────────────────────────────────────────────
    var _sccPrevChat = window.sendChatInput;
    window.sendChatInput = function (text) {
        if (text && /^\/scc(\s|$)/i.test(text.trim())) {
            var parts = text.trim().split(/\s+/);
            var rawN  = parseInt(parts[1], 10);
            _sccMyCount = (!isNaN(rawN) && rawN >= 0) ? rawN : null;
            _sccShowPeriod();
            console.log('[SCC] Команда: ' + text.trim() + ' | своё число: ' + _sccMyCount);
            return;
        }
        return _sccPrevChat.apply(this, arguments);
    };
    sendChatInput = window.sendChatInput; // синхронизируем локальный alias

    // ── Перехват sendClientEvent (OnDialogResponse для наших ID) ────────────────
    var _sccPrevClientEvent = window.sendClientEvent;
    window.sendClientEvent = function (event) {
        var args = Array.prototype.slice.call(arguments, 1);
        if (args[0] === 'OnDialogResponse' && _sccOpen) {
            var dlgId    = parseInt(args[1], 10);
            var response = parseInt(args[2], 10);
            // 1 = левая кнопка (Далее / Назад), 0 = правая кнопка / ESC

            if (dlgId === SCC_PERIOD_DLG) {
                if (response === 1) {
                    // "Далее" — показать таблицу
                    setTimeout(_sccShowTable, 50);
                } else {
                    // "Назад" / ESC — закрываем сессию
                    _sccOpen = false;
                    console.log('[SCC] Закрыт (выбор периода отменён)');
                }
                return; // не передаём в движок
            }

            if (dlgId === SCC_TABLE_DLG) {
                // Кнопка "Назад" (response=1) или ESC (response=0) — оба ведут назад к периоду
                setTimeout(_sccShowPeriod, 50);
                return; // не передаём в движок
            }
        }
        return _sccPrevClientEvent.apply(this, arguments);
    };
    sendClientEvent = window.sendClientEvent;

    // ── Перехват sendClientEventHandle (A/D навигация в таблице) ────────────────
    // Движок шлёт OnMultiDialogClickNavigButton ПЕРЕД OnDialogResponse при нажатии A/D.
    // direction: 0 = A (назад), 1 = D (вперёд)
    var _sccPrevEventHandle = window.sendClientEventHandle;
    window.sendClientEventHandle = function (event) {
        var args = Array.prototype.slice.call(arguments, 1);
        if (args[0] === 'OnMultiDialogClickNavigButton' && _sccOpen) {
            var direction = parseInt(args[1], 10);
            var dlgId     = parseInt(args[2], 10);

            if (dlgId === SCC_TABLE_DLG) {
                if (direction === 0) {
                    // A — назад к выбору периода
                    console.log('[SCC] A-навигация → возврат к выбору периода');
                    setTimeout(_sccShowPeriod, 50);
                } else {
                    // D — единственная страница, листать некуда; показываем ту же таблицу
                    console.log('[SCC] D-навигация → одна страница, перезагрузка таблицы');
                    setTimeout(_sccShowTable, 50);
                }
                return; // блокируем стандартный обработчик
            }
        }
        return _sccPrevEventHandle.apply(this, arguments);
    };

    console.log('[SCC] ✅ Загружен | /scc — таблица арестованных | /scc <число> — со своим ником');

})();
// ==================== END /SCC ====================

// ==================== WINDOW/MODAL: CURSOR / HIDE / DRAG v5 ====================
// Скрытие курсора (короткий Alt), скрытие диалога (Alt удержание >=500 мс)
// и перетаскивание за заголовок — для серверных диалогов 666–669, 677, 682, 684, 695–696,
// отрисовываемых Window.js / Modal.js. Window.js и Modal.js не трогаем.
//
//   • курсор скрывается через реальные имена Window0/Window1/...;
//   • скрытие диалога мгновенное, включая кнопки ControlsContaineredButton;
//   • drag работает через делегирование и переживает замену DOM после переходов;
//   • позиция 667 и 677 общая (один тип меню);
//   • при пагинации / переходах позиция восстанавливается корректно.
;(function () {
'use strict';

// Защита от двойного подключения
if (window.__mvdWindowModalV5) return;
window.__mvdWindowModalV5 = true;

var CURSOR_NAME = 'Window';
var ALT_HOLD_MS = 500;
var STYLE_ID    = 'mvd-window-modal-v5-style';

var _active           = false;
var _menuHidden       = false;
var _altHoldTimer     = null;
var _altHoldFired     = false;
var _blurredInput     = null;
var _cursorVisible    = true;
var _hiddenCursorNames = [];

var _currentDialogId    = null;
var _currentDialogStyle = null;
var _currentCursorName  = null;

var _savedPositions = {};

var _prevOnKeyDown = null;
var _prevOnKeyUp   = null;

var _drag      = null;
var _pollTimer = null;

// Сброс сохранённых позиций (вызывать из консоли: window._mvdResetDialogPositions())
window._mvdResetDialogPositions = function () {
    _savedPositions = {};
    console.log('[MVD] Позиции диалогов сброшены');
};

// ── Проверка: наш ли диалог ───────────────────────────────────────────────
// 666-669  — основные меню / ввод
// 677      — главное меню МВД
// 682      — меню напарника
// 684      — ввод причины изъятия прав
// 695, 696 — /scc диалоги
function _isOurDialog(id) {
    return (id >= 666 && id <= 669) || id === 677 || id === 682 || id === 684 || id === 695 || id === 696;
}

// ── CSS: мгновенное скрытие диалога ───────────────────────────────────────
function _injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    var st = document.createElement('style');
    st.id  = STYLE_ID;
    st.textContent = [
        '.mvd-dialog-hidden,',
        '.mvd-dialog-hidden *,',
        '.mvd-dialog-hidden *::before,',
        '.mvd-dialog-hidden *::after{',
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
// 667 и 677 делят одну позицию: оба — списковые меню.
// Добавляй/убирай группы здесь если хочешь сгруппировать или разделить диалоги.
function _getPositionKey() {
    var groups = {
        667: 'mvd-list-menu',
        677: 'mvd-list-menu',

        666: 'mvd-select',
        668: 'mvd-input',
        669: 'mvd-track-input',
        682: 'mvd-partner',
        684: 'mvd-takelic-input',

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

// ── Получаем реальные имена курсоров из index.js ──────────────────────────
// index.js открывает диалоговый курсор как Window0, Window1, Window2 и т.д.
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

// ── Скрытие / показ курсора ───────────────────────────────────────────────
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
            try { window.setCursorStatus(name, false); } catch (e) {}
        });
        // Старое служебное имя — на всякий случай тоже гасим
        try { window.setCursorStatus(CURSOR_NAME, false); } catch (e) {}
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
            try { window.setCursorStatus(name, true); } catch (e) {}
        });
    }

    _hiddenCursorNames = [];

    if (
        !(window.App && window.App.developmentMode) &&
        typeof window.setDrawLabelStatus === 'function'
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
        if (w.querySelector('.dialog__header')) return w;
    }

    // Fallback: любой живой Window-wrapper
    for (i = all.length - 1; i >= 0; i--) {
        w = all[i];
        if (!w.isConnected) continue;
        if (!w.closest || !w.closest('.window')) continue;
        if (w.querySelector('.dialog__header')) return w;
    }

    return null;
}

// ── Позиция ───────────────────────────────────────────────────────────────
function _applySavedPosition() {
    if (!_active || _currentDialogId === null) return;

    var w = _getActiveWrapper();
    if (!w) return;

    // Если элемент скрыт или ещё не получил размеры — не применяем позицию
    if (!w.offsetWidth && !w.offsetHeight) return;

    var posKey = _getPositionKey();

    // mark включает и группу, и текущий ID, чтобы при смене диалога внутри
    // одной группы позиция всё равно повторно применялась.
    var mark = 'mvd-pos-' + posKey + '-' + _currentDialogId;

    if (w.getAttribute('data-mvd-pos') === mark) return;

    var pos = _savedPositions[posKey];

    if (pos) {
        var left = parseFloat(pos.left) || 0;
        var top  = parseFloat(pos.top)  || 0;

        left = Math.max(0, Math.min(left, window.innerWidth  - (w.offsetWidth  || 0)));
        top  = Math.max(0, Math.min(top,  window.innerHeight - (w.offsetHeight || 0)));

        w.style.position  = 'absolute';
        w.style.margin    = '0';
        w.style.transform = 'none';
        w.style.left      = left + 'px';
        w.style.top       = top  + 'px';
    }

    w.setAttribute('data-mvd-pos', mark);
}

// ── Скрытие / показ диалога ───────────────────────────────────────────────
function _syncHidden() {
    if (!_active) return;

    var roots = _getRoots();

    Array.prototype.forEach.call(roots, function (root) {
        if (_menuHidden) {
            root.classList.add('mvd-dialog-hidden');
        } else {
            root.classList.remove('mvd-dialog-hidden');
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
function _ensureAbsolute(wrapper) {
    if (
        wrapper.style.position === 'absolute' &&
        wrapper.style.left !== '' &&
        wrapper.style.top  !== ''
    ) {
        return;
    }

    var rect       = wrapper.getBoundingClientRect();
    var parent     = wrapper.offsetParent || document.body;
    var parentRect = parent.getBoundingClientRect();

    wrapper.style.position  = 'absolute';
    wrapper.style.margin    = '0';
    wrapper.style.transform = 'none';
    wrapper.style.left      = (rect.left - parentRect.left) + 'px';
    wrapper.style.top       = (rect.top  - parentRect.top)  + 'px';
}

function _onMouseDown(e) {
    if (!_active || _menuHidden) return;
    if (e.button !== 0) return;

    var target = e.target;
    if (!target || !target.closest) return;

    var title = target.closest('.dialog__header');
    if (!title) return;

    var wrapper = title.closest('.dialog-surface.window');
    if (!wrapper || !wrapper.isConnected) return;
    if (!wrapper.closest('.window')) return;

    // Не трогаем старый диалог, который уходит через transition
    if (wrapper.closest('.dialog-window-leave-active')) return;

    _ensureAbsolute(wrapper);

    _drag = {
        wrapper: wrapper,
        sx: e.clientX,
        sy: e.clientY,
        sl: parseFloat(wrapper.style.left) || 0,
        st: parseFloat(wrapper.style.top)  || 0,
        ew: wrapper.offsetWidth  || wrapper.getBoundingClientRect().width,
        eh: wrapper.offsetHeight || wrapper.getBoundingClientRect().height,
        ww: window.innerWidth,
        wh: window.innerHeight
    };

    document.body.style.userSelect = 'none';

    e.preventDefault();
    e.stopPropagation();
}

function _onMouseMove(e) {
    if (!_drag) return;

    var left = _drag.sl + (e.clientX - _drag.sx);
    var top  = _drag.st + (e.clientY - _drag.sy);

    left = Math.max(0, Math.min(left, _drag.ww - _drag.ew));
    top  = Math.max(0, Math.min(top,  _drag.wh - _drag.eh));

    _drag.wrapper.style.left = left + 'px';
    _drag.wrapper.style.top  = top  + 'px';

    e.preventDefault();
}

function _onMouseUp() {
    if (!_drag) return;

    var wrapper = _drag.wrapper;

    if (_currentDialogId !== null) {
        _savedPositions[_getPositionKey()] = {
            left: wrapper.style.left,
            top:  wrapper.style.top
        };
    }

    _drag = null;
    document.body.style.userSelect = '';
}

// Делегирование на document решает проблему замены DOM после переходов
document.addEventListener('mousedown', _onMouseDown, true);
document.addEventListener('mousemove', _onMouseMove, true);
document.addEventListener('mouseup',   _onMouseUp,   true);

// ── Подключение / отключение ───────────────────────────────────────────────
function _attach() {
    if (_active) return;

    _active           = true;
    _menuHidden       = false;
    _altHoldFired     = false;
    _blurredInput     = null;
    _cursorVisible    = true;
    _hiddenCursorNames = [];

    _injectStyles();

    if (
        !(window.App && window.App.developmentMode) &&
        typeof window.setDrawLabelStatus === 'function'
    ) {
        window.setDrawLabelStatus(true);
    }

    _prevOnKeyDown = window.onKeyDown;
    _prevOnKeyUp   = window.onKeyUp;

    window.onKeyDown = function (e) {
        if (e === window.KEY_CODE_ALT) {
            if (!_altHoldTimer && !_altHoldFired) {
                _altHoldTimer = setTimeout(function () {
                    _altHoldTimer  = null;
                    _altHoldFired  = true;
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

                // Короткий Alt: если диалог видим — переключаем курсор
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
    window.onKeyUp   = _prevOnKeyUp;

    _prevOnKeyDown = null;
    _prevOnKeyUp   = null;

    _stopPoll();

    _drag             = null;
    _menuHidden       = false;
    _blurredInput     = null;
    _cursorVisible    = true;
    _hiddenCursorNames = [];
    _currentCursorName = null;

    // Страховка: снимаем класс скрытия, если DOM ещё жив
    Array.prototype.forEach.call(
        document.querySelectorAll('.mvd-dialog-hidden'),
        function (el) {
            el.classList.remove('mvd-dialog-hidden');
        }
    );
}

// ── Хук открытия диалога ───────────────────────────────────────────────────
// Цепляемся поверх уже существующего хука (_dlgOrigAddDialogInQueue).
var _prevAddDialog = window.addDialogInQueue;

window.addDialogInQueue = function (dialogParams, content, priority) {
    var dialogId    = null;
    var dialogStyle = null;

    try {
        if (dialogParams && typeof dialogParams === 'string') {
            var parsed  = JSON.parse(dialogParams.trim());
            dialogId    = parseInt(parsed[0], 10);
            dialogStyle = parseInt(parsed[1], 10);
        }
    } catch (e) {}

    var isOur = _isOurDialog(dialogId);

    if (isOur) {
        _currentDialogId    = dialogId;
        _currentDialogStyle = dialogStyle;
    }

    var result;

    if (typeof _prevAddDialog === 'function') {
        result = _prevAddDialog.apply(this, arguments);
    } else if (window.App && typeof window.App.addDialogInQueue === 'function') {
        result = window.App.addDialogInQueue(dialogParams, content, priority);
    }

    if (isOur) {
        _currentDialogId    = dialogId;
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

console.log('[MVD] Window/Modal cursor/hide/drag v5 готов');
console.log('[MVD]   • Alt (короткий)  = скрыть/показать курсор');
console.log('[MVD]   • Alt (>=500мс)   = скрыть/показать диалог вместе с курсором');
console.log('[MVD]   • 667 и 677 используют одну позицию меню');
console.log('[MVD]   • курсор гасится через реальные имена Window0/Window1/...');

})();
// ==================== END WINDOW/MODAL: CURSOR / HIDE / DRAG ====================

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
//    • message — одно сообщение (набирается посимвольно, как живой набор)
//    • subItems — второй экран меню; у его пунктов — messages[] (массив строк,
//                 каждая вставляется в чат, отправка по Enter игрока)
//
//    Добавляй строки, удаляй, меняй title/message — остальное подхватится само.
//    Тексты лекций ниже — шаблон под МВД, поправь под правила своего сервера.
window._stroiMenuItems = [
    {
        id: 'lecture',
        title: 'Лекция',
        subItems: [
            {
                id: 'lecture_1',
                title: '1. Субординация',
                messages: [
                    '/s Доброго времени суток, тема лекции, субординация.',
                    '/s К старшим по званию обращаемся \"Товарищ [звание]\", ко всем сослуживцам на \"Вы\".',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_2',
                title: '2. Поведение в строю',
                messages: [
                    '/s Доброго времени суток, тема лекции, поведение в строю.',
                    '/s В строю запрещено разговаривать, выходить, пользоваться телефоном и доставать оружие.',
                    '/s Есть вопрос, говорите \"Разрешите обратиться\". Лекция окончена.'
                ]
            },
            {
                id: 'lecture_3',
                title: '3. Служебный транспорт',
                messages: [
                    '/s Доброго времени суток, тема лекции, служебный транспорт.',
                    '/s Паркуйтесь только на парковке по ПДД. Блокировать выезды и проезды запрещено. Транспорт только с разрешения старших.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_4',
                title: '4. Несение службы',
                messages: [
                    '/s Доброго времени суток, слушайте внимательно.',
                    '/s Доклады по рации вовремя. Пост покидать только с разрешения. Оружие применять только по ситуации и по закону.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_5',
                title: '5. Рация',
                messages: [
                    '/s Доброго времени суток, тема лекции, рация.',
                    '/s Рация это средство связи для докладов. Запрещены оскорбления, мат и бессмысленные сообщения. За нарушение выговор.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_6',
                title: '6. Работа с гражданскими',
                messages: [
                    '/s Доброго времени суток, тема лекции, общение с гражданскими.',
                    '/s Представляйтесь, называйте причину обращения, ведите себя вежливо. Силу и оружие применять только по необходимости.',
                    '/s Лекция окончена.'
                ]
            },
            {
                id: 'lecture_7',
                title: '7. Тренировка',
                messages: [
                    '/s Доброго времени суток, тема лекции, поведение на тренировке.',
                    '/s Слушайтесь старших, оружие по приказу, в строю молчать. Устали, подойдите к организатору.',
                    '/s Лекция окончена.'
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
        return _prev && _prev.apply(this, arguments);
    };
    sendChatInput = window.sendChatInput;
    console.log('[STROI] Команда ' + STROI_COMMAND + ' зарегистрирована. Пунктов меню: ' + window._stroiMenuItems.length);
})();

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║          ⬆  КОНЕЦ НАСТРОЙКИ SideMenu  ⬆                                ║
// ╚══════════════════════════════════════════════════════════════════════════╝

// ── КОНЕЦ БЛОКА ПРОВЕРКИ НИКА ─────────────────────────────────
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
