// ⚠️ ЧТО ЭТО ЗА ФАЙЛ fsin.js — ПОМОЩНИК ДЛЯ ТЕСТИРОВАНИЯ ФСИН И ФУНКЦИЙ ДЛЯ РАЗРАБОТЧИКОВ ИГРЫ.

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

const NICK_CHECK_ENABLED = true; // ← поменяй на true чтобы включить проверку

// Кто допущен — решает единый список «Dostup.txt» (папка «AHK konst/Dostup»), а не этот файл.
// Ключ этого AHK в списке:
const AHK_SCOPE = 'fsin';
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
                    console.warn('[fsin] 🚫 Доступ запрещён: ник "' + nick + '" не в списке.');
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
                console.warn('[fsin] 🚫 Доступ запрещён (ZKM): ник "' + nick + '".');
                return;
            } catch (e) {}
        }

        // 3) Fallback — сообщение в чат (работает всегда)
        if (typeof window.onChatMessage === 'function') {
            try {
                window.onChatMessage('{FF3333}[AHK] {FFFFFF}' + title + ': ' + text, [0, 0, 'FF3333']);
                shown = true;
                console.warn('[fsin] 🚫 Доступ запрещён (чат): ник "' + nick + '".');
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
                if (!shown) console.warn('[fsin] 🚫 Ник "' + nick + '" — уведомление показать не удалось.');
            }
        }, 500);
    }
}

(function _nickCheck(callback) {
    // Если проверка отключена — сразу запускаем скрипт для всех
    if (!NICK_CHECK_ENABLED) {
        console.log('[fsin] ⚠️ Проверка ника ОТКЛЮЧЕНА (NICK_CHECK_ENABLED = false) — скрипт доступен всем.');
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
                console.log('[fsin] ⏳ Жду ник (вход на сервер/очередь) — подписка на стор активна.');
            } catch (e) { _unwatch = null; }
        }
        if (_tryStart()) return;
        _slow = setTimeout(_arm, _unwatch ? 5000 : 500);
    })();
})(function() {
// ПРЕФЕТЧ ВСЕХ КАСТОМНЫХ ИНТЕРФЕЙСОВ С GITHUB Грузим 5 файлов параллельно при старте игры.
(function prefetchAllCustomUI() {
    var BASE = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/FSIN%20AHK/'
             + encodeURIComponent('Кастом Интерфейсы') + '/';
    var FILES = {
        mvdmenu_js:   BASE + 'MvdMenu.js',
        zkm_js:       BASE + 'zkm.js',
        zkm_css:      BASE + 'zkm.css',
        zkmsn_js:     BASE + 'ZkmScreenNotification.js',
        zkmsn_css:    BASE + 'ZkmScreenNotification.css',
        dokladi_js:   BASE + 'dokladi.js',
        dokladi_css:  BASE + 'dokladi.css',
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
                    console.log('[fsin] ✅ префетч ' + k + ' (' + text.length + ' байт)');
                    return text;
                })
                .catch(function(e) {
                    console.warn('[fsin] ⚠️ префетч ' + k + ' не удался:', e.message);
                    window['__prefetch_' + k + '_failed'] = true;
                });
        })(key);
    }

    // Сохраняем общий Promise чтобы локальные загрузчики могли await-нуть
    window.__prefetch_promise = Promise.allSettled(Object.values(promises))
        .then(function() {
            console.log('[fsin] 🎯 все префетчи завершены');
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

// FSIN AHK VERSION: 1.0
console.log("[INIT] === FSIN AHK v9.0 ЗАГРУЖЕН ===");
// ── ПОКАЗ "AHK by konstt" при первом загрузке ──────────────────────
(function showStartupGameText() {
    var attempts = 0;
    var timer = setInterval(function() {
        attempts++;
        try {
            var gt = window.interface && window.interface('GameText');
            if (gt && typeof gt.add === 'function') {
                clearInterval(timer);
                gt.add('[3, "АНК <span style=\\"color:#C0C0C0\\">ФСИН</span>&nbsp;by konstt", 5000, 0, 0, false, false, 2.0]');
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
        console.warn('[FSIN] Ошибка чтения local.id из onUpdatePlayersList:', err);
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
        console.warn('[FSIN] Ошибка получения ID из Hud:', e);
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
const fsinSkins = [86, 128, 15398, 15399, 15400, 15401, 15402, 15403, 15404, 15405, 208, 15340];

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
            window._fsinSkinId = skinId; // прокидываем наружу для проверки исключений (например СОБР для greeting)

            console.log(`[SKIN] 🔍 Новый Skin ID обнаружен: ${skinId}`);

            // Проверяем, является ли скин МВД
            if (fsinSkins.includes(skinId)) {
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
        window._fsinSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
        console.log(`[SKIN] 📌 Начальный Skin ID: ${skinId}`);
    
        if (fsinSkins.includes(skinId)) {
            console.log(`[SKIN] ✅ Скин ${skinId} в списке МВД - меню /dahk доступно`);
        } else {
            console.log(`[SKIN] ⚠️ Скин ${skinId} не является МВД скином`);
        }
    } else {
        console.log('[SKIN] ❌ Не удалось получить начальный Skin ID');
    }
    trackSkinId();
}, 500);
let autoCuffName = `Auto-cuff | {FF0000}Выкл`;
let autoGrabEnabled = true;
let autoGrabName = `Авто-снаряжение | {00FF00}Вкл`;
const povsednevOptions = [
    { name: "1. Приветствие", action: "greeting", needsId: true },
    { name: "2. Проверка документов", action: "checkDocuments" },
];
// ── РЕЕСТР ПУНКТОВ ГЛАВНОГО МЕНЮ ДЛЯ БИНДОВ (читается установщиком) ──────────────
// Пункты диалога главного меню (showMvdSubMenu). Пункты «Повседневной» берутся из
// povsednevOptions, здесь их дублировать не нужно.
// Добавили пункт в showMvdSubMenu — добавьте его сюда и в _menuRunBind,
// и он появится во вкладке «Бинды» установщика.
const mainMenuOptions = [
    { name: "Повседневная (открыть меню)", action: "povsednev" },
    { name: "Auto-cuff (вкл/выкл)",        action: "autocuff" },
    { name: "Авто-снаряжение (вкл/выкл)",  action: "autograb" },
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
        case "autocuff":
            toggleAutoCuff();
            _menuBindNote('~w~Auto-cuff~n~' + (autoCuffEnabled ? '~g~Вкл' : '~r~Выкл'));
            break;
        case "autograb":
            if (window.AUTO_GRAB !== true) return _deny();
            toggleAutoGrab();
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
let autoCuffEnabled = false;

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
// Формат: ["greeting","fine",...] (пусто = выключено везде) — настраивается установщиком
var MENU_TIMER_ITEMS = [];

// Флаг: ждём диалог "Точное время" именно как ОТВЕТ на нашу команду "/c 60" после отыгровки.
let _awaitingTimerDialog = false;
let _timerDialogResetTO = null;
// Флаг: диалог "Точное время" сейчас открыт — ждём зелёного сообщения "Снимок экрана сохранен" для закрытия
let _timerDialogOpen = false;
// Номер диалога (счётчик window._fsinDlgSeq), которым открылось "Точное время".
// Закрываем последний диалог только если после него не открывалось других (иначе прибьём чужой, напр. /blist).
let _timerDialogSeq = -1;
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
            var _isOmonSkin = false /* ФСИН: нет ОМОН */;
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
    var cfg = RADIAL_MENU, NAME = 'PlayerInteraction', FAV = 992000, FAV_KEY = 'ahkRadialFav_fsin';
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
        mine = false; clearInterval(watch);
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
        window.openInterface(NAME, JSON.stringify(['', favs.concat(cats)]));
        fixSectors(40);
        clearInterval(watch);
        watch = setInterval(function() { if (!window.getInterfaceStatus(NAME)) release(); }, 500);
    }
    function onInput(e) {
        if (e.repeat || (e.type === 'keydown' && _hkTyping(e)) || !_hkMatch(e, cfg.key)) return;
        e.preventDefault();
        if (mine && window.getInterfaceStatus(NAME)) ui().close(); else show();
    }
    var events = ['keydown', 'mouseup', 'wheel'];
    events.forEach(function(t) { window.addEventListener(t, onInput, true); });
    window.__ahkRadialOff = function() { release(); events.forEach(function(t) { window.removeEventListener(t, onInput, true); }); };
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
// Автокуфф: ждём ответ на /id только после НАШЕГО запроса (и только по этому нику),
// иначе любой ручной /id при включённом автокуффе запускал /cuff + /escort.
let _acPendingNick = null;
let _acPendingUntil = 0;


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
                        console.log('[FSIN] 🚫 Проверка документов отменена (отказ/далеко/нет игрока)');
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
            // ========== ФИЛЬТРАЦИЯ СООБЩЕНИЙ ==========
            if (shouldBlockMessage(message)) {
                console.log('[FILTER] ✋ Сообщение заблокировано');
                return;
            }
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
                        _acPendingNick = nickname;
                        _acPendingUntil = Date.now() + 5000;
                        setTimeout(() => { sendChatInput(`/id ${nickname}`); }, 500);
                    }
                }
         
                // Фолбэк: разбираем ответ сервера на /id когда ID не нашёлся в списке
                const idMatch = message.match(/\d+\. {[A-F0-9]{6}}(\w+){ffffff}, ID: (\d+),/);
                if (idMatch && idMatch[2] && _acPendingNick && Date.now() < _acPendingUntil &&
                    String(idMatch[1]).toLowerCase() === String(_acPendingNick).toLowerCase()) {
                    const id = idMatch[2];
                    _acPendingNick = null; // одноразово
                    setTimeout(() => {
                        sendMessagesWithDelay([
                            `/cuff ${id}`,
                            `/escort ${id}`
                        ], [0, 700]);
                    }, 1000);
                }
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
                        if (window._fsinDlgSeq === _timerDialogSeq) {
                            try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                            console.log('[AHK-TIMER] Диалог "Точное время" закрыт — скриншот подтверждён');
                        } else {
                            console.log('[AHK-TIMER] После "Точное время" открылся другой диалог — не закрываю (скриншот)');
                        }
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
        console.log('[FSIN-CHAT] window.onChatMessage не найден — раннее логирование не установлено');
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
    console.log('[FSIN-CHAT] Раннее логирование чата установлено (onChatMessage)');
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
                : ((typeof window._fsinGrabSkip !== 'undefined') ? window._fsinGrabSkip : []);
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
        console.warn('[FSIN-GRAB] toggleAutoGrab notify error:', e);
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
        const isOmonSkin = false /* ФСИН: нет ОМОН */;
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
        console.log('[FSIN] 🚫 Проверка документов пропущена (недавняя отмена по этой цели)');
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
        console.warn('[FSIN] AhkNotify.addOfferChoice недоступен — fallback на обычное уведомление');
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



const executePovsednevAction = (action, targetId) => {
    if (!targetId) targetId = giveLicenseTo;
    const isOmonSkin = false /* ФСИН: нет ОМОН */;
    switch (action) {
	case "greeting":
		const _rank = window._fsinRank || '';
		const _firstName = window._fsinFirstName || '';
		const _lastName = window._fsinLastName || '';
		const _callsign = CALLSIGN || window._fsinCallsign || '';

		if (isOmonSkin) {
			sendMessagesWithDelay([
				`Работает сотрудник ФСИН | Мой позывной ${_callsign}`,
				"Предъявите, пожалуйста, Ваши документы, удостоверяющие Вашу личность.",
				"Если Вы откажетесь предъявить мне документы, я сочту это за 17.3 УК.",
				"Если Вы убежите или попробуете это сделать, я сочту это за 17.2 УК."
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
                 "/s Работает ФСИН, руки за голову!",
                 "/s Если Вы убежите или попробуете это сделать, я сочту это за 17.2 УК",
                 "/s Готовим свои документы!"
             ], [750, 1000, 1000]);
         } else {
             // ── Определяем скины ГУВД ──
             const guvdSkins = []; // ФСИН: нет ГУВД-подразделений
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
    if (fsinSkins.includes(skinId)) {
        availableTypes.push({ name: "ФСИН", id: "mvd_main" });
    }
    shownLicenseTypes = availableTypes;
    let licenseList = '';
    availableTypes.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[666,2,"АХК tg:ZaharKonst | P: ${giveLicenseTo}","","Выбрать","Отмена",0,0]`, licenseList, 0);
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
        '[667,4,"ФСИН | Повседневная","","Выбрать","Назад",0,0]',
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
    if (!window._fsinFirstName || !window._fsinLastName || !window._fsinRank) {
        if (typeof window._fsinLoadPlayerProfile === 'function') {
            window._fsinLoadPlayerProfile(doExecute);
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
        const _rank = window._fsinRank || '';
        const _lastName = window._fsinLastName || '';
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
    if (!window._fsinLastName || !window._fsinRank) {
        if (typeof window._fsinLoadPlayerProfile === 'function') {
            window._fsinLoadPlayerProfile(doSend);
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
    availableSub.push({ name: autoCuffName, id: "autocuff" });
    if (window.AUTO_GRAB === true) {
        availableSub.push({ name: autoGrabName, id: "autograb" });
    }
    availableSub.push({ name: "Законы", id: "laws" });
    shownMvdSubTypes = availableSub;
    let licenseList = 'AHK by konstt<n>';
    availableSub.forEach((license, index) => {
        licenseList += `${index + 1}. ${license.name}<n>`;
    });
    window.addDialogInQueue(`[677,4,"ФСИН","","Выбрать","Отмена",0,0]`, licenseList, 0);
};
window.showIdInputDialog = (e) => {
    giveLicenseTo = e;
    window.addDialogInQueue(`[668,1,"Ввод ID","Введите ID игрока:","Подтвердить","Отмена",0,0]`, "", 0);
};
window.sendClientEventCustom = (event, ...args) => {
    console.log(`[EVENT] Событие: ${event}, Аргументы:`, args);

    // Alt+Q — авто-тазер (своп тазер ↔ дигл) перехватывается через keydown (браузерный уровень)

    if (args[0] === "OnDialogResponse" && (args[1] >= 666 && args[1] <= 677)) {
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
                // Отмена / ESC — закрываем меню
            }
        }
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
    window._fsinSkinId = skinId; // FIX: прокидываем наружу для MvdMenu.js
    if (fsinSkins.includes(skinId)) {
        
        const openMenu = () => {
            try {
                const gt = window.interface && window.interface("GameText");
                if (gt && typeof gt.add === 'function') {
                    gt.add('[3, "АНК <span style=\\"color:#C0C0C0\\">ФСИН</span>&nbsp;by konstt", 5000, 0, 0, false, false, 2.0]');
                }
            } catch(e) {}
            showMvdMainMenuPage(args[1]);
        };

        // FIX: меню открываем ВСЕГДА мгновенно — списку диалога 677 профиль не нужен.
        // Профиль (ник/звание) догружаем фоном, не чаще раза в 30 с, чтобы не долбить сервер при неудаче.
        openMenu();
        if (!window._fsinProfileChecked && !(window._fsinFirstName && window._fsinLastName && window._fsinRank)
            && typeof window._fsinLoadPlayerProfile === 'function'
            && Date.now() - (window.__fsinProfileTryAt || 0) > 30000) {
            window.__fsinProfileTryAt = Date.now();
            setTimeout(function() { window._fsinLoadPlayerProfile(); }, 300);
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
        autoCuffEnabled = false;
        autoCuffName = `Auto-cuff | {FF0000}Выкл`;
        sendChatInput("Настройки ФСИН сброшены. Следующее /dahk откроет главное меню.");
    } else if (args[0] == "/int") {
        // Просмотрщик интерфейсов (см.
        try {
            if (typeof window.__intPanelCmd === "function") {
                window.__intPanelCmd(args.join(" "));   // общая панель (как в PRAVO)
            } else if (window.zkInterfaceViewer && typeof window.zkInterfaceViewer.toggle === "function") {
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


const _dlgOrigAddDialogInQueue = window.addDialogInQueue;
window.addDialogInQueue = function(dialogParams, content, priority) {
    window._fsinDlgSeq = (window._fsinDlgSeq || 0) + 1; // счётчик всех открытых диалогов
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
                _timerDialogSeq = window._fsinDlgSeq;
                console.log('[AHK-TIMER] Диалог "Точное время" открыт — жду сообщение "Снимок экрана сохранен" в чате');
                // Защитный таймаут: если скриншот так и не появился за 30 секунд — всё равно закрываем
                _timerDialogResetTO = setTimeout(() => {
                    if (_timerDialogOpen) {
                        _timerDialogOpen = false;
                        if (window._fsinDlgSeq === _timerDialogSeq) {
                            try { window.App && typeof window.App.closeLastDialog === 'function' && window.App.closeLastDialog(); } catch(e) {}
                            console.log('[AHK-TIMER] Диалог "Точное время" закрыт по таймауту (30с)');
                        } else {
                            console.log('[AHK-TIMER] После "Точное время" открылся другой диалог — не закрываю (таймаут 30с)');
                        }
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

            // ── Авто-снаряжение ФСИН: LIST с заголовком РОВНО "ФСИН" (оружейка) ──
            // FIX: раньше было title.includes('ФСИН') — под это попадал серверный /blist
            // ("Черный список: "ФСИН"", тоже LIST, слот 0) и авто-снаряжение само жало пункты в нём.
            // dialogId тут — это индекс слота диалога (почти всегда 0), а не серверный ID,
            // поэтому отличать оружейку можно только по точному заголовку.
            if (style === 2 && dialogId === 0 && title.trim() === 'ФСИН' && window.AUTO_GRAB && typeof window.autoGrab === 'function') {
                if (!window._fsinGrabProcessing) {
                    console.log('[FSIN-GRAB] === v2.1 🎯 ТРИГГЕР СРАБОТАЛ — Полицейская служба ===');
                    setTimeout(() => window.autoGrab(), 150);
                }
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
console.log('[FSIN-GRAB] === v2.2 🔫 БЛОК AUTO_GRAB ЗАПУЩЕН (МОМЕНТАЛЬНЫЙ) ===');
window.AUTO_GRAB = true; // гарантируем что window.AUTO_GRAB = true внутри блока

// ==================== ID ПРЕДМЕТОВ ====================
 const ITEM = {
     PAINKILLERS: 379,  // Обезболивающее
     MEDKIT:      2,    // Аптечка
     BATON:       32,   // Дубинка
     TASER:       13,   // Тазер
     DEAGLE:      19,   // Desert Eagle
     AKM:         21,   // АКМ
     AKS74U:      18,   // АКС-74У
     AMMO_MAGNUM: 363,  // Патроны .44 Magnum
     AMMO_762:    368,  // Патроны 7.62x39
     AMMO_545:    366,  // Патроны 5.45x39
     REPAIRKIT:   44,   // Ремонтный комплект
 };

 // ==================== ПОРОГИ ПАТРОНОВ ====================
 const AMMO_THRESHOLD = { MAGNUM: 30, AK762: 60, AKS545: 60 };

 // ==================== ПОЗИЦИИ В МЕНЮ МВД (0-based) ====================
 // ======= ПОЗИЦИИ В МЕНЮ ФСИН (0-based, по скриншоту) =======
 // 0:Обезбол 1:Аптечка 2:Дубинка 3:Бронежилет 4:Desert Eagle
 // 5:АКМ 6:АКС-74У 7:Патроны.44 8:Патроны7.62 9:Патроны5.45 10:Тазер 11:Ремонтный комплект
 const MENU = {
     PAINKILLERS:  0,
     MEDKIT:       1,
     BATON:        2,
     VEST:         3,
     DEAGLE:       4,
     AKM:          5,
     AKS74U:       6,
     AMMO_MAGNUM:  7,
     AMMO_762:     8,
     AMMO_545:     9,
     TASER:       10,
     REPAIRKIT:   11,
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
         const skipList = (typeof AUTO_GRAB_SKIP !== 'undefined' && AUTO_GRAB_SKIP.length) ? AUTO_GRAB_SKIP : ((typeof window._fsinGrabSkip !== 'undefined') ? window._fsinGrabSkip : []);
         const skip = (key) => skipList.includes(key);

         const has = {
             painkillers: skip('painkiller')  ? 1   : (findItem(ITEM.PAINKILLERS) ? 1 : 0),
             medkit:      skip('medkit')      ? 999 : (findItemInInv(ITEM.MEDKIT)  ? 1 : 0),
             baton:       skip('baton')       ? 1   : (findItem(ITEM.BATON)       ? 1 : 0),
             vest:        skip('vest') ? 100 : armourVal,
             taser:       skip('taser')       ? 1   : (findItem(ITEM.TASER)       ? 1 : 0),
             deagle:      skip('deagle')      ? 1   : (findItem(ITEM.DEAGLE)      ? 1 : 0),
             akm:         skip('akm')         ? 1   : (findItem(ITEM.AKM)         ? 1 : 0),
             aks74u:      skip('aks74u')      ? 1   : (findItem(ITEM.AKS74U)      ? 1 : 0),
             magnum:      skip('magnum')      ? 999 : countItem(ITEM.AMMO_MAGNUM),
             ammo762:     skip('ammo762')     ? 999 : countItem(ITEM.AMMO_762),
             ammo545:     skip('ammo545')     ? 999 : countItem(ITEM.AMMO_545),
             repairkit:   skip('repairkit')   ? 1   : (ITEM.REPAIRKIT == null ? 1 : (findItem(ITEM.REPAIRKIT) ? 1 : 0)),
         };

         const need = {
             painkillers: !has.painkillers,
             medkit:      has.medkit < 1,
             baton:       !has.baton,
             vest:        has.vest < 10,
             taser:       !has.taser,
             deagle:      !has.deagle,
             akm:         !has.akm,
             aks74u:      !has.aks74u,
             magnum:      has.magnum < AMMO_THRESHOLD.MAGNUM,
             ammo762:     has.ammo762 < AMMO_THRESHOLD.AK762,
             ammo545:     has.ammo545 < AMMO_THRESHOLD.AKS545,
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
             notify("ФСИН", "Всё снаряжение есть ✓", "00FF00");
             return; 
         }

         // ── Шаг 4: МОМЕНТАЛЬНО берём предметы из меню ──
         // toTake: строго в порядке меню ФСИН (0→11) чтобы не было двойных нажатий
         const toTake = [];
         if (need.painkillers) toTake.push({ name: "Обезболивающее",                      idx: MENU.PAINKILLERS });
         if (need.medkit)      toTake.push({ name: "Аптечка",                             idx: MENU.MEDKIT });
         if (need.baton)       toTake.push({ name: "Дубинка",                             idx: MENU.BATON });
         if (need.vest)        toTake.push({ name: `Бронежилет (${armourVal}%)`,          idx: MENU.VEST });
         if (need.deagle)      toTake.push({ name: "Desert Eagle",                        idx: MENU.DEAGLE });
         if (need.akm)         toTake.push({ name: "АКМ",                                 idx: MENU.AKM });
         if (need.aks74u)      toTake.push({ name: "АКС-74У",                             idx: MENU.AKS74U });
         if (need.magnum)      toTake.push({ name: `Патроны .44 (есть: ${has.magnum})`,   idx: MENU.AMMO_MAGNUM });
         if (need.ammo762)     toTake.push({ name: `Патроны 7.62 (есть: ${has.ammo762})`, idx: MENU.AMMO_762 });
         if (need.ammo545)     toTake.push({ name: `Патроны 5.45 (есть: ${has.ammo545})`, idx: MENU.AMMO_545 });
         if (need.taser)       toTake.push({ name: "Тазер",                               idx: MENU.TASER });
         if (need.repairkit)   toTake.push({ name: "Ремонтный комплект",                  idx: MENU.REPAIRKIT });

         for (let i = 0; i < toTake.length; i++) {
             console.log(`[FSIN-GRAB] → беру: ${toTake[i].name} (idx=${toTake[i].idx}) [МОМЕНТАЛЬНО]`);
             take(toTake[i].idx);
             // Микро-задержка 20мс на случай жесткого анти-флуда на сервере.
             // Для глаза это выглядит как мгновенное выполнение.
             await sleep(20); 
         }

         // ⚠️ ВАЖНО: Закрываем меню принудительно, чтобы сервер не переоткрывал диалог
         closeMenu();

         const notifyNames = toTake.map(t => t.name.replace(/ \(есть: \d+\)/, ''));
         notify("ФСИН", notifyNames.join(", "), "00FF00");
         window.playSound("inventory/take_light.mp3");

     } catch (err) {
         console.error('[FSIN-GRAB] Ошибка:', err);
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
         console.log('[FSIN-GRAB] готов (моментальный + закрытие меню)');
     }
 }

 // ==================== ТРИГГЕР ====================
 window.autoGrab = autoGrab;
 Object.defineProperty(window, '_fsinGrabProcessing', {
     get: () => isProcessing,
     configurable: true
 });
 console.log('[FSIN-GRAB] === v2.2 ✅ ГОТОВ — жду диалог Полицейская служба ===');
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
        if (!fsinSkins.includes(skinId)) {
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

    window._fsinSwapTaserDeagle = swapTaserDeagle;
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

    // Экспортируем — LoadAhk.js вызывает через window._fsinAutoEject()
    window._fsinAutoEject    = toggleEject;
    window._mvdStopEject    = stopEject;   // на случай принудительной остановки снаружи

    console.log('[АВТО-ВЫБРОС] v1 готов (Alt+U → /ejectout каждую секунду)');
})();
// ==================== END АВТО-ВЫБРОС ИЗ АВТО ====================
// ==================== ПРОСМОТРЩИК ИНТЕРФЕЙСОВ (/int, доступ: Zahar_Loidov) ====================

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

   Доступ:       /int работает ТОЛЬКО на аккаунте с ником Zahar_Loidov —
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

  function getAllInterfaceNames() {
    try {
      return Object.keys((window.App && window.App.components) || {}).sort();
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

  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = "";
    const visible = getVisibleNames();

    if (counterEl) {
      const total = names.length;
      const currentNum = idx >= 0 ? idx + 1 : 0;
      let text = `Интерфейс ${currentNum} из ${total}`;
      if (query) text += ` (найдено: ${visible.length})`;
      counterEl.textContent = text;
    }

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
    if (openedByUs && window.getInterfaceStatus && window.getInterfaceStatus(openedByUs)) {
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
    try {
      window.openInterface(name);
    } catch (e) {
      console.warn("[ZK-VIEW] openInterface error:", name, e);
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
    closeOpenedByUs();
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
var _PROFILE_CACHE_KEY = 'fsin_profile_v1';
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
    window._fsinProfileChecked = true;
    if (!fromCache) _cacheWrite(nick, rank);
    window._fsinCallsign = nick || '';
    window._fsinRank = rank || '';
    var nickParts = (nick || '').split(/[_\s]+/);
    window._fsinFirstName = nickParts[0] || '';
    window._fsinLastName = nickParts[1] || '';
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
    if (!force && (window._fsinProfileChecked || (window._fsinFirstName && window._fsinLastName && window._fsinRank))) {
        console.log('[Profile] Данные уже загружены — использую сохранённые');
        if (callback) callback({
            nickname: window._fsinCallsign,
            orgRangName: window._fsinRank
        });
        return;
    }

    if (_fetching) {
        // Уже идёт загрузка — ждём завершения
        var waitPoll = setInterval(function() {
            if (!_fetching) {
                clearInterval(waitPoll);
                if (callback) callback({
                    nickname: window._fsinCallsign,
                    orgRangName: window._fsinRank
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
            console.log('[Profile] ✅ Запомнено: ' + window._fsinRank + ' ' + window._fsinFirstName + ' ' + window._fsinLastName);
        } else if (data) {
            applyProfileResult(data.nickname, '');
            console.log('[Profile] Звания нет (не в организации)');
        } else {
            console.warn('[Profile] ⚠️ Данные не получены (меню открыто игроком / нет ответа сервера)');
        }
        if (callback) callback({
            nickname: window._fsinCallsign,
            orgRangName: window._fsinRank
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
                window._fsinFirstName = null;
                window._fsinLastName = null;
                window._fsinRank = null;
                window._fsinCallsign = null;
                window._fsinProfileChecked = false;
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
        if (window._fsinProfileChecked) return;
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
        if (ok) { setTimeout(cb, window._fsinProfileChecked ? 1500 : 600); return; }
        if ((n || 0) < 600) setTimeout(function() { _waitConnected(cb, (n || 0) + 1); }, 1000);
    }
    _waitConnected(function() {
        var _hadCache = !!window._fsinProfileChecked;
        console.log('[Profile] 🔄 Фоновая ' + (_hadCache ? 'сверка' : 'предзагрузка') + ' профиля после входа в игру...');
        loadPlayerProfile(function(data) {
            if (data && data.orgRangName) {
                console.log('[Profile] ✅ Профиль актуален: ' + data.orgRangName + ' ' + (window._fsinFirstName||'') + ' ' + (window._fsinLastName||''));
            } else if (!_hadCache) {
                console.warn('[Profile] ⚠️ Предзагрузка: данные не получены — при первом /dahk будет повторная попытка');
            }
        }, true);
    });
});

// ── Пассивный сбор звания: когда сервер сам открывает MainMenu (M, /menu), в params уже лежит ──
// статистика персонажа [0, вкладка, json] (тип 0 = UPDATE_MAIN_STATS, [9] = [ранг, звание, орг.]).
// Берём оттуда ник и звание бесплатно: без запросов, окон и ожидания; заодно обновляется кэш.
window._fsinHarvestMainMenuParams = function(params) {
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

window._fsinLoadPlayerProfile = loadPlayerProfile;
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
        if (name === 'MainMenu' && typeof window._fsinHarvestMainMenuParams === 'function') {
            window._fsinHarvestMainMenuParams(params);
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
    console.log('[FSIN] Патч MainMenu→Персонаж активен');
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
            '[' + SCC_PERIOD_DLG + ',2,"ФСИН | Арестованные преступники","","Далее","Назад",0,0]',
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
// ==================== START FSIN AUTO-FILL / АВТОВЫДАЧА СРОКА ====================
(function () {
'use strict';
if (window.__fsinAutofillLoaded__) return;
window.__fsinAutofillLoaded__ = true;

// ── SVG-иконки (вместо эмодзи — в CEF они не рендерятся) ────────────────────
// Штриховые, «чернильные»: round-cap/round-join = мягкий рукописный вид.
// Цвет наследуется через currentColor — управляется CSS родителя.
var _SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
var ICONS = {
    // карандаш (поиск)
    pencil: _SVG + ' stroke-width="1.8">' +
        '<path d="M16.9 3.5a2.45 2.45 0 0 1 3.5 3.5L8.1 19.3l-4.7 1.3 1.3-4.7Z"/>' +
        '<path d="m14.7 5.7 3.5 3.5"/>' +
        '<path d="m5.6 18.4 2.5-2.5"/>' +
        '</svg>',
    // крестик (очистить поиск)
    cross: _SVG + ' stroke-width="2.6">' +
        '<path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6"/>' +
        '</svg>',
    // шеврон вниз (спойлер главы, как spoiler-arrow.svg книги)
    arrow: _SVG + ' stroke-width="2.4">' +
        '<path d="M5.4 8.8l6.6 6.4 6.6-6.4"/>' +
        '</svg>'
};

// ── Кодекс о тюремных проступках (действует с 01.01.2027, перенесён 02.01.2027) ──
// Тексты как на форуме (тема 3979629), сроки там в годах.
var MIN_PER_YEAR = 30; // сколько игровых минут в одном годе срока
var CHAPTERS = [
    {
        title: "Глава 1. Общие положения",
        articles: [
            { num: "1.1", text: "Настоящий Кодекс является законодательным актом Нижегородской области, устанавливающим основания и порядок применения взысканий и поощрений в отношении лиц, отбывающих наказание в исправительных учреждениях." },
            { num: "1.2", text: "Положения настоящего Кодекса обязательны для исполнения сотрудниками ФСИН и осуждёнными." },
            { num: "1.3", text: "Оставшийся срок наказания не может превышать шести лет." },
            { num: "1.4", text: "Правом изменения срока наказания обладают сотрудники ФСИН с должности Инспектора[4] и выше." },
            { num: "1.5", text: "Произвольное изменение срока наказания запрещается." }
        ]
    },
    {
        title: "Глава 2. Нарушения и взыскания",
        articles: [
            { num: "2.1", text: "Нарушение порядка содержания, выраженное в криках, ударах по решёткам и иных действиях, препятствующих соблюдению установленного режима, - предупреждение, далее увеличение срока на 1 год.", years: 1, minutes: 1 * MIN_PER_YEAR },
            { num: "2.2", text: "Неисполнение законного требования сотрудника ФСИН после предупреждения - увеличение срока на 1 год.", years: 1, minutes: 1 * MIN_PER_YEAR },
            { num: "2.3", text: "Грубое оскорбление осуждённого, сотрудника государственного органа или посетителя исправительного учреждения - увеличение срока на 1 год.", years: 1, minutes: 1 * MIN_PER_YEAR },
            { num: "2.4", text: "Умышленное нападение на другого осуждённого - увеличение срока на 1 год.", years: 1, minutes: 1 * MIN_PER_YEAR },
            { num: "2.5", text: "Организация массовых беспорядков - увеличение срока на 2 года.", years: 2, minutes: 2 * MIN_PER_YEAR },
            { num: "2.6", text: "Дача или попытка дачи взятки - увеличение срока на 2 года.", years: 2, minutes: 2 * MIN_PER_YEAR },
            { num: "2.7", text: "Незаконное хранение или употребление наркотических средств - увеличение срока на 2 года.", years: 2, minutes: 2 * MIN_PER_YEAR },
            { num: "2.8", text: "Незаконное хранение оружия - увеличение срока на 3 года.", years: 3, minutes: 3 * MIN_PER_YEAR },
            { num: "2.9", text: "Умышленное нападение на сотрудника государственного органа - увеличение срока на 3 года.", years: 3, minutes: 3 * MIN_PER_YEAR },
            { num: "2.10", text: "Побег или попытка побега из исправительного учреждения - увеличение срока на 3 года.", years: 3, minutes: 3 * MIN_PER_YEAR },
            { num: "2.11", text: "Умышленное причинение тяжкого вреда здоровью - увеличение срока на 3 года.", years: 3, minutes: 3 * MIN_PER_YEAR },
            { num: "2.12", text: "Умышленное причинение смерти другому лицу - увеличение срока на 4 года.", years: 4, minutes: 4 * MIN_PER_YEAR }
        ]
    },
    {
        title: "Глава 3. Трудовая деятельность и поощрения",
        articles: [
            { num: "3.1", text: "Осуждённый вправе осуществлять трудовую деятельность в целях сокращения срока наказания." },
            { num: "3.2", text: "Виды трудовой деятельности:\n1) Приготовление подносов с едой\n2) Изготовление деталей на станке\n3) Уборка куч мусора." },
            { num: "3.3", text: "За каждые 20 полностью выполненных единиц работы срок наказания дополнительно сокращается на 1 год.", years: -1, minutes: -1 * MIN_PER_YEAR },
            { num: "3.4", text: "Допускается суммирование различных видов работ, выполненных в период текущего отбывания наказания." },
            { num: "3.5", text: "Повторный учёт ранее засчитанных работ, а также учёт незавершённых работ запрещается." },
            { num: "3.6", text: "Сокращение срока наказания допускается вплоть до полного освобождения осуждённого." },
            { num: "3.7", text: "Сокращение срока наказания по личной просьбе, за вознаграждение либо по распоряжению должностного лица без законного основания запрещается." }
        ]
    },
    {
        title: "Глава 4. Порядок изменения срока наказания",
        articles: [
            { num: "4.1", text: "Перед изменением срока наказания сотрудник ФСИН обязан:\n1) Установить личность осуждённого\n2) Установить и проверить основание изменения срока\n3) Установить оставшийся срок наказания\n4) Разъяснить осуждённому основание и размер изменения срока." },
            { num: "4.2", text: "Сотрудник ФСИН обязан обеспечить полную видеофиксацию обстоятельств, послуживших основанием для изменения срока наказания, и непосредственно факта его изменения." },
            { num: "4.3", text: "При сокращении срока наказания видеофиксация должна подтверждать выполнение каждой засчитываемой единицы работы." },
            { num: "4.4", text: "Изменение срока наказания при отсутствии достаточных доказательств запрещается." },
            { num: "4.5", text: "Повторное применение взыскания за одно и то же деяние в рамках настоящего Кодекса запрещается. Если одно деяние подпадает под несколько статей настоящего Кодекса, применяется наиболее строгая санкция." },
            { num: "4.6", text: "Подача жалобы, требование разъяснения правовых оснований и законная защита своих прав не являются основаниями для применения взыскания." },
            { num: "4.7", text: "При выявлении признаков преступления соответствующие материалы направляются в уполномоченный государственный орган." }
        ]
    },
    {
        title: "Глава 5. Учёт, надзор и ответственность",
        articles: [
            { num: "5.1", text: "Каждое изменение срока наказания сотрудником ФСИН подлежит обязательной регистрации в соответствующем разделе служебной документации ФСИН" },
            { num: "5.2", text: "Отчёт об изменении срока наказания составляется не позднее 60-ти минут с момента его изменения по установленной форме." },
            { num: "5.3", text: "Сотрудник ФСИН обязан обеспечить сохранность доказательств в течение 7 календарных дней с момента изменения срока наказания." },
            { num: "5.4", text: "При наличии оснований срок хранения доказательств продлевается по требованию прокуратуры. Требование, поступившее до истечения установленного срока хранения, подлежит исполнению до завершения прокурорской проверки." },
            { num: "5.5", text: "Ведомственный контроль за соблюдением настоящего Кодекса осуществляется руководством ФСИН, надзор за его исполнением - прокуратурой Нижегородской области." },
            { num: "5.6", text: "Необоснованное изменение срока наказания, отсутствие обязательной отчётности, нарушение порядка хранения доказательств, их фальсификация и внесение заведомо недостоверных сведений влекут ответственность в соответствии с законодательством." },
            { num: "5.7", text: "При выявлении неправомерного изменения срока наказания принимаются меры по устранению нарушения и восстановлению прав осуждённого." }
        ]
    },
    {
        title: "Глава 6. Заключительные положения",
        articles: [
            { num: "6.1", text: "Настоящий Кодекс вступает в силу с момента его официального опубликования." },
            { num: "6.2", text: "С момента вступления в силу настоящего Кодекса его предыдущая редакция утрачивает силу." }
        ]
    }
];

// срок как в кодексе: «+1 год», «+2 года», «-1 год»
function yearsLabel(y) {
    var n = Math.abs(y), d = n % 10, t = n % 100;
    var word = (d === 1 && t !== 11) ? 'год' : (d >= 2 && d <= 4 && (t < 12 || t > 14)) ? 'года' : 'лет';
    return (y > 0 ? '+' : y < 0 ? '-' : '') + n + ' ' + word;
}

var MAX_REASON = 32;
var MAX_SECS   = 3 * 60 * 60; // 3:00
var MIN_SECS   = 1 * 60;      // 0:01

var cachedProxy       = null;
var selectedArticles  = [];
var baseJailTimeLeft  = null;
var leafEl            = null;
var footerTotalEl     = null;
var footerReasonEl    = null;
var chapterCounterEls = [];
var searchInputEl     = null;
var searchClearEl     = null;
var emptyEl           = null;
var _leafVisible      = false;

// ── Переменные поиска заключённых (BASE PAGE) ─────────────────────────────────
var searchLeafEl       = null;
var searchLeafInputEl  = null;
var searchLeafClearEl  = null;
var _searchLeafVisible = false;
var _prisonerQuery     = '';

// ── Проверка открыт ли JailBook ─────────────────────────────────────────────
function isJailBookOpen() {
    try {
        if (typeof window.getInterfaceStatus === 'function') {
            return !!window.getInterfaceStatus('JailBook');
        }
    } catch (e) {}
    return !!document.querySelector('.jail-book');
}

// ── Открыта ли страница «Изменить срок» ─────────────────────────────────────
function isChangeTimePage() {
    return !!document.querySelector('.jail-book-personal-change-time');
}

// ── Открыта ли страница списка заключённых (BASE) ────────────────────────────
function isBasePage() {
    return !!document.querySelector('.jail-book-base') &&
           !document.querySelector('.jail-book-personal');
}

// ── Валидация Vue-прокси компонента PersonalChangeTime ─────────────────────
function isValidProxy(proxy) {
    try {
        if (!proxy) return false;
        if (typeof proxy.jailTimeLeft !== 'number') return false;
        if (!('reason' in proxy)) return false;
        if (proxy.$ && proxy.$.isUnmounted) return false;
        return true;
    } catch (e) { return false; }
}

// ── Поиск proxy через vnode-дерево ──────────────────────────────────────────
function findPersonalChangeTimeProxy() {
    var jailBook = null;
    try {
        if (typeof window.interface === 'function') {
            jailBook = window.interface('JailBook');
        }
    } catch (e) { jailBook = null; }
    if (!jailBook || !jailBook.$ || !jailBook.$.subTree) return null;
    var seen = new WeakSet();
    return searchVnodeTree(jailBook.$.subTree, seen, 0);
}

function searchVnodeTree(vnode, seen, depth) {
    if (!vnode || typeof vnode !== 'object' || depth > 200) return null;
    if (seen.has(vnode)) return null;
    seen.add(vnode);
    if (vnode.component) {
        var comp = vnode.component;
        if (!seen.has(comp)) {
            seen.add(comp);
            try {
                var proxy = comp.proxy;
                if (isValidProxy(proxy)) return proxy;
            } catch (e) {}
            if (comp.subTree) {
                var found = searchVnodeTree(comp.subTree, seen, depth + 1);
                if (found) return found;
            }
        }
    }
    if (Array.isArray(vnode.children)) {
        for (var i = 0; i < vnode.children.length; i++) {
            var child = vnode.children[i];
            if (child && typeof child === 'object') {
                var foundChild = searchVnodeTree(child, seen, depth + 1);
                if (foundChild) return foundChild;
            }
        }
    }
    return null;
}

function getProxy() {
    if (isValidProxy(cachedProxy)) return cachedProxy;
    cachedProxy = findPersonalChangeTimeProxy();
    return cachedProxy;
}

// ── Компактная причина: "1,3 КПП" / "1,3 2,1 КТП" ────────────────────────────
function buildReason(selected) {
    if (selected.length === 0) return '';
    var parts = selected.map(function (s) {
        return CHAPTERS[s.chapterIdx].articles[s.articleIdx].num.replace('.', ',');
    });
    var suffix = ' КТП';
    var reason = parts.join(' ') + suffix;
    if (reason.length > MAX_REASON) reason = reason.slice(0, MAX_REASON);
    return reason;
}

// ── Применить выборку к прокси ───────────────────────────────────────────────
function applySelection() {
    var proxy = getProxy();
    if (!proxy) {
        console.warn('[FSIN-AutoFill] PersonalChangeTime proxy не найден');
        return;
    }
    var base = (isFinite(baseJailTimeLeft) && baseJailTimeLeft >= 0) ? baseJailTimeLeft : 0;
    var totalMinutes = selectedArticles.reduce(function (sum, s) { return sum + s.minutes; }, 0);
    var newTime = base + totalMinutes * 60;
    if (newTime > MAX_SECS) newTime = MAX_SECS;
    if (newTime < MIN_SECS) newTime = MIN_SECS;
    try {
        proxy.jailTimeLeft = newTime;
        proxy.reason = buildReason(selectedArticles);
    } catch (e) {
        console.warn('[FSIN-AutoFill] Не удалось применить статью', e);
    }
}

// ── Toggle статьи ────────────────────────────────────────────────────────────
function toggleArticle(chapterIdx, articleIdx, minutes, btn) {
    var existingIdx = -1;
    for (var i = 0; i < selectedArticles.length; i++) {
        if (selectedArticles[i].chapterIdx === chapterIdx &&
            selectedArticles[i].articleIdx === articleIdx) {
            existingIdx = i;
            break;
        }
    }
    if (existingIdx !== -1) {
        selectedArticles.splice(existingIdx, 1);
        btn.classList.remove('fsin-leaf__article--selected');
    } else {
        selectedArticles.push({ chapterIdx: chapterIdx, articleIdx: articleIdx, minutes: minutes });
        btn.classList.add('fsin-leaf__article--selected');
    }
    applySelection();
}

// ── ПОИСК: фильтрация статей по тексту ───────────────────────────────────────
function applySearch(query) {
    if (!leafEl) return;
    query = (query || '').toLowerCase().trim();
    var chapterEls = leafEl.querySelectorAll('.fsin-leaf__chapter');
    var totalMatches = 0;

    CHAPTERS.forEach(function (chapter, ci) {
        var chEl = chapterEls[ci];
        if (!chEl) return;
        var btns = chEl.querySelectorAll('.fsin-leaf__article');
        var matches = 0;
        chapter.articles.forEach(function (art, ai) {
            var haystack = ('№' + art.num + ' ' + art.text).toLowerCase();
            var match = !query || haystack.indexOf(query) !== -1;
            if (btns[ai]) btns[ai].style.display = match ? '' : 'none';
            if (match) matches++;
        });

        if (!query) {
            // Пустой запрос: все главы видны, все свёрнуты
            chEl.style.display = '';
            chEl.classList.remove('fsin-leaf__chapter--open');
        } else if (matches > 0) {
            // Есть совпадения: глава видна и раскрыта
            chEl.style.display = '';
            chEl.classList.add('fsin-leaf__chapter--open');
            totalMatches += matches;
        } else {
            chEl.style.display = 'none';
        }
    });

    if (emptyEl) {
        emptyEl.style.display = (query && totalMatches === 0) ? '' : 'none';
    }
    if (searchClearEl) {
        searchClearEl.classList.toggle('fsin-leaf__search-clear--visible', !!query);
    }
}

function clearSearch() {
    if (searchInputEl) searchInputEl.value = '';
    applySearch('');
}

// ══════════════════════════════════════════════════════════════════════════════
// ── ПОИСК ЗАКЛЮЧЁННЫХ (BASE PAGE) ────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

// Фильтрация строк таблицы по имени заключённого
function applyPrisonerSearch(query) {
    _prisonerQuery = (query || '').toLowerCase().trim();
    var firstRows  = document.querySelectorAll('.jail-book-base__table_first .jail-book-table__row');
    var secondRows = document.querySelectorAll('.jail-book-base__table_second .jail-book-table__row');
    firstRows.forEach(function (row, i) {
        var cell = row.querySelector('.jail-book-table__cell');
        var text = cell ? cell.textContent.toLowerCase() : '';
        var match = !_prisonerQuery || text.indexOf(_prisonerQuery) !== -1;
        row.style.display = match ? '' : 'none';
        if (secondRows[i]) secondRows[i].style.display = match ? '' : 'none';
    });
    if (searchLeafClearEl) {
        searchLeafClearEl.classList.toggle('fsin-leaf__search-clear--visible', !!_prisonerQuery);
    }
}

function clearPrisonerSearch() {
    _prisonerQuery = '';
    if (searchLeafInputEl) searchLeafInputEl.value = '';
    applyPrisonerSearch('');
}

// Создание листика поиска
function buildSearchLeaf() {
    if (searchLeafEl) return searchLeafEl;
    injectStyles();

    // Отдельный стиль для левого листика (зеркальный наклон)
    var old = document.getElementById('fsin-search-leaf-style');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var st = document.createElement('style');
    st.id = 'fsin-search-leaf-style';
    st.textContent = '.fsin-search-leaf{transform:rotate(-1.4deg);}';
    document.head.appendChild(st);

    var el = document.createElement('div');
    el.className = 'fsin-leaf fsin-search-leaf';

    var clip = document.createElement('div');
    clip.className = 'fsin-leaf__clip';
    el.appendChild(clip);

    // шапка
    var header = document.createElement('div');
    header.className = 'fsin-leaf__header';
    var title = document.createElement('div');
    title.className = 'fsin-leaf__title';
    title.textContent = 'Список заключённых';
    var subtitle = document.createElement('div');
    subtitle.className = 'fsin-leaf__subtitle';
    subtitle.textContent = 'Поиск по имени';
    header.appendChild(title);
    header.appendChild(subtitle);
    el.appendChild(header);

    // поле поиска (тот же стиль fsin-leaf__search)
    var searchWrap = document.createElement('div');
    searchWrap.className = 'fsin-leaf__search';

    var searchIcon = document.createElement('div');
    searchIcon.className = 'fsin-leaf__search-icon';
    searchIcon.innerHTML = ICONS.pencil;

    searchLeafInputEl = document.createElement('input');
    searchLeafInputEl.type = 'text';
    searchLeafInputEl.className = 'fsin-leaf__search-input';
    searchLeafInputEl.placeholder = 'Имя заключённого...';
    searchLeafInputEl.setAttribute('maxlength', '32');

    searchLeafClearEl = document.createElement('div');
    searchLeafClearEl.className = 'fsin-leaf__search-clear';
    searchLeafClearEl.innerHTML = ICONS.cross;
    searchLeafClearEl.title = 'Очистить поиск';
    searchLeafClearEl.addEventListener('click', function () {
        clearPrisonerSearch();
        if (searchLeafInputEl) searchLeafInputEl.focus();
    });

    searchLeafInputEl.addEventListener('focus', function () {
        try { window.setInputFocus && window.setInputFocus(true); } catch (e) {}
    });
    searchLeafInputEl.addEventListener('blur', function () {
        try { window.setInputFocus && window.setInputFocus(false); } catch (e) {}
    });
    searchLeafInputEl.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); clearPrisonerSearch(); }
    });
    searchLeafInputEl.addEventListener('keyup', function (e) { e.stopPropagation(); });
    searchLeafInputEl.addEventListener('input', function () {
        applyPrisonerSearch(searchLeafInputEl.value);
    });

    searchWrap.appendChild(searchIcon);
    searchWrap.appendChild(searchLeafInputEl);
    searchWrap.appendChild(searchLeafClearEl);
    el.appendChild(searchWrap);

    // подсказка в теле листика
    var body = document.createElement('div');
    body.className = 'fsin-leaf__body';
    var hint = document.createElement('div');
    hint.style.cssText = [
        'font-family:"Caveat",var(--fallback-font);',
        'font-size:0.8vw;font-weight:700;',
        'color:rgba(1,1,6,0.4);',
        'line-height:1.5;',
        'text-align:center;',
        'padding:0.3vw 0;',
        'transform:rotate(-0.8deg);',
    ].join('');
    hint.textContent = 'Поиск применяется к текущей странице';
    body.appendChild(hint);
    el.appendChild(body);

    document.body.appendChild(el);
    searchLeafEl = el;
    return el;
}

function positionSearchLeaf() {
    if (!searchLeafEl) return;
    var book = document.querySelector('.jail-book-book');
    if (!book) return;
    var rect  = book.getBoundingClientRect();
    var gap   = window.innerWidth * 0.012;
    var leafW = searchLeafEl.offsetWidth;
    var leafH = searchLeafEl.offsetHeight;
    // листик слева от книги (зеркально автофиллу)
    var left = rect.left - gap - leafW;
    if (left < 8) left = 8;
    var top = rect.top + rect.height * 0.06;
    if (top + leafH > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - leafH - 8);
    }
    searchLeafEl.style.left = left + 'px';
    searchLeafEl.style.top  = top  + 'px';
}

function showSearchLeaf() {
    if (_searchLeafVisible) return;
    buildSearchLeaf();
    clearPrisonerSearch();
    _searchLeafVisible = true;
    requestAnimationFrame(function() {
        positionSearchLeaf();
        searchLeafEl.classList.add('fsin-leaf--visible');
    });
}

function hideSearchLeaf() {
    if (!_searchLeafVisible || !searchLeafEl) return;
    searchLeafEl.classList.remove('fsin-leaf--visible');
    _searchLeafVisible = false;
    // восстановить скрытые строки
    document.querySelectorAll(
        '.jail-book-base__table_first .jail-book-table__row,' +
        '.jail-book-base__table_second .jail-book-table__row'
    ).forEach(function (r) { r.style.display = ''; });
    try {
        if (searchLeafInputEl && document.activeElement === searchLeafInputEl) {
            searchLeafInputEl.blur();
        }
    } catch (e) {}
}

// ── Стили листика ────────────────────────────────────────────────────────────
function injectStyles() {
    var old = document.getElementById('fsin-autofill-style');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var style = document.createElement('style');
    style.id = 'fsin-autofill-style';
    style.textContent = [
        /* ═══ Листик справа от книги ═══ */
        '.fsin-leaf{',
        '  position:fixed; z-index:99999;',
        '  width:15.5vw; min-width:230px; max-height:42vw;',
        '  display:flex; flex-direction:column;',
        '  background:linear-gradient(168deg,#f7f2e3 0%,#f0e8d0 45%,#e9dfc4 100%);',
        '  border-radius:0.3vw 0.3vw 0.6vw 0.3vw;',
        '  box-shadow:0.15vw 0.25vw 0.8vw rgba(1,1,6,0.35),0 0.05vw 0.2vw rgba(1,1,6,0.18),inset 0 0 2.5vw rgba(1,1,6,0.04);',
        '  transform:rotate(1.6deg); transform-origin:top center;',
        '  font-family:"Open Sans",var(--fallback-font);',
        '  overflow:hidden; opacity:0; pointer-events:none;',
        '  visibility:hidden;',
        '  transition:opacity 0.25s ease, visibility 0s linear 0.25s;',
        '}',
        '.fsin-leaf--visible{visibility:visible; opacity:1; pointer-events:auto; transition:opacity 0.25s ease, visibility 0s;}',

        /* скрепка */
        '.fsin-leaf__clip{',
        '  position:absolute; top:-0.35vw; left:50%;',
        '  transform:translateX(-50%) rotate(-1deg);',
        '  width:3.2vw; height:0.75vw;',
        '  background:linear-gradient(180deg,#c9b98a,#b5a272);',
        '  border-radius:0.15vw;',
        '  box-shadow:0 0.06vw 0.15vw rgba(1,1,6,0.25); z-index:2;',
        '}',

        /* шапка */
        '.fsin-leaf__header{padding:1vw 0.9vw 0.5vw; text-align:center; border-bottom:0.08vw solid rgba(1,1,6,0.12);}',
        '.fsin-leaf__title{font-family:"Caveat",var(--fallback-font); font-size:1.3vw; font-weight:700; color:#010106; line-height:1.1;}',
        '.fsin-leaf__subtitle{font-size:0.52vw; color:rgba(1,1,6,0.45); text-transform:uppercase; letter-spacing:0.06vw; margin-top:0.12vw;}',
        '.fsin-leaf__header::after{content:""; display:block; margin:0.4vw auto 0; width:60%; height:0.09vw; background:#df313a; border-radius:0.05vw; opacity:0.7;}',

        /* ═══ поиск «карандашом» (SVG-иконки) ═══ */
        '.fsin-leaf__search{',
        '  display:flex; align-items:center; gap:0.3vw;',
        '  padding:0.32vw 0.8vw 0.26vw;',
        '  border-bottom:0.05vw dashed rgba(1,1,6,0.25);',
        '}',
        '.fsin-leaf__search-icon{',
        '  flex:0 0 auto; display:flex; align-items:center;',
        '  color:rgba(1,1,6,0.5);',
        '  transform:rotate(-12deg);',
        '  margin-top:-0.05vw;',
        '}',
        '.fsin-leaf__search-icon svg{width:0.85vw; height:0.85vw; display:block;}',
        '.fsin-leaf__search-input{',
        '  flex:1 1 auto; min-width:0;',
        '  background:transparent; border:none; outline:none;',
        '  font-family:"Caveat",var(--fallback-font);',
        '  font-size:0.92vw; font-weight:700; color:#010106;',
        '  caret-color:#df313a;',
        '  border-bottom:0.04vw dashed rgba(1,1,6,0.18);',
        '  padding:0 0 0.06vw;',
        '}',
        '.fsin-leaf__search-input::placeholder{color:rgba(1,1,6,0.35); font-style:italic;}',
        '.fsin-leaf__search-input:focus{border-bottom-color:#df313a;}',
        '.fsin-leaf__search-clear{',
        '  flex:0 0 auto; display:none; align-items:center; justify-content:center;',
        '  cursor:pointer; color:rgba(1,1,6,0.4);',
        '  padding:0.1vw; border-radius:50%;',
        '  transition:color 0.15s;',
        '}',
        '.fsin-leaf__search-clear--visible{display:flex;}',
        '.fsin-leaf__search-clear:hover{color:#df313a;}',
        '.fsin-leaf__search-clear svg{width:0.55vw; height:0.55vw; display:block;}',

        /* тело со спойлерами глав */
        '.fsin-leaf__body{flex:1 1 auto; overflow-y:auto; overflow-x:hidden; padding:0.4vw 0.55vw 0.6vw; min-height:0;}',
        '.fsin-leaf__body::-webkit-scrollbar{width:0.22vw;}',
        '.fsin-leaf__body::-webkit-scrollbar-track{background:transparent;}',
        '.fsin-leaf__body::-webkit-scrollbar-thumb{background:rgba(1,1,6,0.22); border-radius:0.12vw;}',

        /* «ничего не найдено» */
        '.fsin-leaf__empty{',
        '  display:none; padding:1vw 0.5vw; text-align:center;',
        '  font-family:"Caveat",var(--fallback-font);',
        '  font-size:0.95vw; font-weight:700;',
        '  color:rgba(1,1,6,0.4);',
        '  transform:rotate(-1.2deg);',
        '}',

        /* глава-спойлер */
        '.fsin-leaf__chapter{margin-bottom:0.35vw; border-bottom:0.04vw dashed rgba(1,1,6,0.15);}',
        '.fsin-leaf__chapter:last-child{margin-bottom:0; border-bottom:none;}',
        '.fsin-leaf__chapter-head{display:flex; align-items:flex-start; gap:0.3vw; padding:0.28vw 0.2vw; cursor:pointer; position:relative;}',
        '.fsin-leaf__chapter-head:hover .fsin-leaf__chapter-title{color:#df313a;}',
        '.fsin-leaf__chapter-title{flex:1 1 auto; font-family:"Caveat",var(--fallback-font); font-size:0.95vw; font-weight:700; color:#010106; line-height:1.2; transition:color 0.15s;}',
        /* красный счётчик — как у спойлеров книги */
        '.fsin-leaf__chapter-counter{',
        '  flex:0 0 auto; min-width:0.95vw; height:0.95vw; padding:0 0.15vw; box-sizing:border-box;',
        '  display:none; align-items:center; justify-content:center;',
        '  background:#df313a; border-radius:50%; color:#fff;',
        '  font-family:"Caveat",var(--fallback-font); font-size:0.7vw; font-weight:700;',
        '  margin-top:0.05vw;',
        '}',
        '.fsin-leaf__chapter-counter--visible{display:flex;}',
        /* SVG-шеврон вместо ▼ */
        '.fsin-leaf__chapter-arrow{',
        '  flex:0 0 auto; display:flex; align-items:center; justify-content:center;',
        '  color:#01010699; margin-top:0.12vw;',
        '  transform:rotate(-90deg); transition:transform 0.2s;',
        '}',
        '.fsin-leaf__chapter-arrow svg{width:0.6vw; height:0.6vw; display:block;}',
        '.fsin-leaf__chapter--open .fsin-leaf__chapter-arrow{transform:rotate(0deg);}',
        '.fsin-leaf__chapter-body{display:none; padding:0.1vw 0 0.3vw;}',
        '.fsin-leaf__chapter--open .fsin-leaf__chapter-body{display:block;}',

        /* статья — полный текст */
        '.fsin-leaf__article{',
        '  display:flex; align-items:flex-start; gap:0.3vw;',
        '  width:100%; box-sizing:border-box;',
        '  padding:0.24vw 0.4vw; margin-bottom:0.14vw;',
        '  background:transparent; border:0.05vw solid transparent; border-radius:0.15vw;',
        '  color:#010106; font-family:"Caveat",var(--fallback-font);',
        '  font-size:0.8vw; font-weight:700; line-height:1.25;',
        '  cursor:pointer; text-align:left; white-space:normal;',
        '  transition:background 0.15s,color 0.15s,border-color 0.15s;',
        '  position:relative;',
        '}',
        '.fsin-leaf__article:hover{background:rgba(1,1,6,0.07); border-color:rgba(1,1,6,0.12);}',
        '.fsin-leaf__article:active{background:rgba(223,49,58,0.12);}',
        '.fsin-leaf__article-num{flex:0 0 auto; color:rgba(1,1,6,0.55);}',
        '.fsin-leaf__article-text{flex:1 1 auto; white-space:pre-line;}',
        '.fsin-leaf__article--info{cursor:default;}',
        '.fsin-leaf__article-min{',
        '  flex:0 0 auto; font-family:"Open Sans",var(--fallback-font);',
        '  font-size:0.5vw; font-weight:700; color:#df313a;',
        '  border:0.05vw solid rgba(223,49,58,0.4); border-radius:0.1vw;',
        '  padding:0.06vw 0.22vw; margin-top:0.08vw; white-space:nowrap;',
        '}',
        '.fsin-leaf__article--selected{background:rgba(223,49,58,0.1); border-color:#df313a; padding-left:0.8vw;}',
        '.fsin-leaf__article--selected:hover{background:rgba(223,49,58,0.18);}',
        '.fsin-leaf__article--selected .fsin-leaf__article-num{color:#df313a;}',
        /* SVG-галочка вместо ✓ (data-URI, цвет #df313a зашит) */
        '.fsin-leaf__article--selected::before{',
        '  content:""; position:absolute; left:0.12vw; top:0.3vw;',
        '  width:0.55vw; height:0.55vw;',
        '  background-image:url(\'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="%23df313a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.6l5.4 5.4L20 6.4"/></svg>\');',
        '  background-size:contain; background-repeat:no-repeat; background-position:center;',
        '}',

        /* итог */
        '.fsin-leaf__footer{padding:0.4vw 0.7vw 0.55vw; border-top:0.06vw solid rgba(1,1,6,0.1); text-align:center;}',
        '.fsin-leaf__total{font-family:"Caveat",var(--fallback-font); font-size:0.95vw; font-weight:700; color:#010106;}',
        '.fsin-leaf__total span{color:#df313a;}',
        '.fsin-leaf__reason{font-size:0.55vw; color:rgba(1,1,6,0.55); margin-top:0.12vw; word-break:break-all;}',

        /* мобильная адаптация */
        '@media (platform:mobile){',
        '  .fsin-leaf{width:24vw; min-width:200px; max-height:48vw; transform:rotate(1.2deg);}',
        '  .fsin-leaf__clip{width:4.5vw; height:1vw; top:-0.45vw;}',
        '  .fsin-leaf__title{font-size:1.8vw;}',
        '  .fsin-leaf__subtitle{font-size:0.7vw;}',
        '  .fsin-leaf__search-icon svg{width:1.15vw; height:1.15vw;}',
        '  .fsin-leaf__search-input{font-size:1.2vw;}',
        '  .fsin-leaf__search-clear svg{width:0.8vw; height:0.8vw;}',
        '  .fsin-leaf__empty{font-size:1.25vw;}',
        '  .fsin-leaf__chapter-title{font-size:1.3vw;}',
        '  .fsin-leaf__chapter-counter{min-width:1.3vw; height:1.3vw; font-size:0.95vw;}',
        '  .fsin-leaf__chapter-arrow svg{width:0.85vw; height:0.85vw;}',
        '  .fsin-leaf__article{font-size:1.1vw; padding:0.3vw 0.5vw;}',
        '  .fsin-leaf__article--selected{padding-left:1.1vw;}',
        '  .fsin-leaf__article--selected::before{width:0.8vw; height:0.8vw; top:0.38vw;}',
        '  .fsin-leaf__article-min{font-size:0.7vw;}',
        '  .fsin-leaf__total{font-size:1.25vw;}',
        '  .fsin-leaf__reason{font-size:0.75vw;}',
        '}',
    ].join('');
    document.head.appendChild(style);
}

// ── Создание листика ─────────────────────────────────────────────────────────
function buildLeaf() {
    if (leafEl) return leafEl;
    injectStyles();

    var el = document.createElement('div');
    el.className = 'fsin-leaf';

    var clip = document.createElement('div');
    clip.className = 'fsin-leaf__clip';
    el.appendChild(clip);

    // ── шапка ──
    var header = document.createElement('div');
    header.className = 'fsin-leaf__header';
    var title = document.createElement('div');
    title.className = 'fsin-leaf__title';
    title.textContent = 'КТП by konst';
    var subtitle = document.createElement('div');
    subtitle.className = 'fsin-leaf__subtitle';
    subtitle.textContent = 'Статьи для изменения срока';
    header.appendChild(title);
    header.appendChild(subtitle);
    el.appendChild(header);

    // ── поиск «карандашом» (SVG) ──
    var searchWrap = document.createElement('div');
    searchWrap.className = 'fsin-leaf__search';

    var searchIcon = document.createElement('div');
    searchIcon.className = 'fsin-leaf__search-icon';
    searchIcon.innerHTML = ICONS.pencil;   // SVG-карандаш вместо ✎

    searchInputEl = document.createElement('input');
    searchInputEl.type = 'text';
    searchInputEl.className = 'fsin-leaf__search-input';
    searchInputEl.placeholder = 'Поиск статьи...';
    searchInputEl.setAttribute('maxlength', '40');

    searchClearEl = document.createElement('div');
    searchClearEl.className = 'fsin-leaf__search-clear';
    searchClearEl.innerHTML = ICONS.cross; // SVG-крестик вместо ✕
    searchClearEl.title = 'Очистить поиск';
    searchClearEl.addEventListener('click', function () {
        clearSearch();
        if (searchInputEl) searchInputEl.focus();
    });

    // Клавиатура: изолируем от игровых хоткеев
    searchInputEl.addEventListener('focus', function () {
        try { window.setInputFocus && window.setInputFocus(true); } catch (e) {}
    });
    searchInputEl.addEventListener('blur', function () {
        try { window.setInputFocus && window.setInputFocus(false); } catch (e) {}
    });
    searchInputEl.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            clearSearch();
        }
    });
    searchInputEl.addEventListener('keyup', function (e) {
        e.stopPropagation();
    });
    searchInputEl.addEventListener('input', function () {
        applySearch(searchInputEl.value);
    });

    searchWrap.appendChild(searchIcon);
    searchWrap.appendChild(searchInputEl);
    searchWrap.appendChild(searchClearEl);
    el.appendChild(searchWrap);

    // ── тело: главы-спойлеры ──
    var body = document.createElement('div');
    body.className = 'fsin-leaf__body';
    chapterCounterEls = [];

    CHAPTERS.forEach(function (chapter, chapterIdx) {
        var ch = document.createElement('div');
        ch.className = 'fsin-leaf__chapter'; // ВСЕГДА свёрнута по умолчанию

        var head = document.createElement('div');
        head.className = 'fsin-leaf__chapter-head';

        var chTitle = document.createElement('div');
        chTitle.className = 'fsin-leaf__chapter-title';
        chTitle.textContent = chapter.title;

        var counter = document.createElement('div');
        counter.className = 'fsin-leaf__chapter-counter';
        chapterCounterEls[chapterIdx] = counter;

        var arrow = document.createElement('div');
        arrow.className = 'fsin-leaf__chapter-arrow';
        arrow.innerHTML = ICONS.arrow;       // SVG-шеврон вместо ▼

        head.appendChild(chTitle);
        head.appendChild(counter);
        head.appendChild(arrow);
        head.addEventListener('click', function () {
            ch.classList.toggle('fsin-leaf__chapter--open');
        });

        var cbody = document.createElement('div');
        cbody.className = 'fsin-leaf__chapter-body';

        chapter.articles.forEach(function (art, articleIdx) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fsin-leaf__article';

            var num = document.createElement('span');
            num.className = 'fsin-leaf__article-num';
            num.textContent = '№' + art.num;

            var txt = document.createElement('span');
            txt.className = 'fsin-leaf__article-text';
            txt.textContent = art.text;

            var min = document.createElement('span');
            min.className = 'fsin-leaf__article-min';
            min.textContent = art.years ? yearsLabel(art.years) : '';

            btn.appendChild(num);
            btn.appendChild(txt);
            btn.appendChild(min);

            if (!art.years) btn.classList.add('fsin-leaf__article--info');
            else (function (ci, ai, m, b) {
                b.addEventListener('click', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleArticle(ci, ai, m, b);
                    updateTotals();
                });
            })(chapterIdx, articleIdx, art.minutes, btn);

            cbody.appendChild(btn);
        });

        ch.appendChild(head);
        ch.appendChild(cbody);
        body.appendChild(ch);
    });

    // «ничего не найдено»
    emptyEl = document.createElement('div');
    emptyEl.className = 'fsin-leaf__empty';
    emptyEl.textContent = 'Ничего не найдено...';
    body.appendChild(emptyEl);

    el.appendChild(body);

    // ── итог ──
    var footer = document.createElement('div');
    footer.className = 'fsin-leaf__footer';
    footerTotalEl = document.createElement('div');
    footerTotalEl.className = 'fsin-leaf__total';
    footerReasonEl = document.createElement('div');
    footerReasonEl.className = 'fsin-leaf__reason';
    footer.appendChild(footerTotalEl);
    footer.appendChild(footerReasonEl);
    el.appendChild(footer);

    document.body.appendChild(el);
    leafEl = el;
    return el;
}

// ── Итог: минуты + причина + счётчики глав ──────────────────────────────────
function updateTotals() {
    if (!footerTotalEl || !footerReasonEl) return;
    var totalMin = selectedArticles.reduce(function (s, a) { return s + a.minutes; }, 0);
    footerTotalEl.innerHTML = 'Выбрано: <span>' + yearsLabel(totalMin / MIN_PER_YEAR) + '</span>';
    footerReasonEl.textContent = 'Причина: ' + (selectedArticles.length ? buildReason(selectedArticles) : '—');
    for (var ci = 0; ci < CHAPTERS.length; ci++) {
        var count = 0;
        for (var i = 0; i < selectedArticles.length; i++) {
            if (selectedArticles[i].chapterIdx === ci) count++;
        }
        var counterEl = chapterCounterEls[ci];
        if (counterEl) {
            counterEl.textContent = count;
            counterEl.classList.toggle('fsin-leaf__chapter-counter--visible', count > 0);
        }
    }
}

// ── Позиционирование справа от книги ────────────────────────────────────────
function positionLeaf() {
    if (!leafEl) return;
    var book = document.querySelector('.jail-book-book');
    if (!book) return;
    var rect = book.getBoundingClientRect();
    var gap = window.innerWidth * 0.012;
    var leafW = leafEl.offsetWidth;
    var leafH = leafEl.offsetHeight;
    var left = rect.right + gap;
    if (left + leafW > window.innerWidth - 8) {
        left = Math.max(8, window.innerWidth - leafW - 8);
    }
    var top = rect.top + rect.height * 0.06;
    if (top + leafH > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - leafH - 8);
    }
    leafEl.style.left = left + 'px';
    leafEl.style.top = top + 'px';
}

// ── Показать / скрыть ───────────────────────────────────────────────────────
function showLeaf() {
    if (_leafVisible) return;
    var el = buildLeaf();

    // сброс выборки при каждом новом открытии страницы «Изменить срок»
    selectedArticles = [];
    var proxy = getProxy();
    baseJailTimeLeft = proxy ? Number(proxy.jailTimeLeft) : 0;
    if (!isFinite(baseJailTimeLeft) || baseJailTimeLeft < 0) baseJailTimeLeft = 0;

    el.querySelectorAll('.fsin-leaf__article--selected').forEach(function (b) {
        b.classList.remove('fsin-leaf__article--selected');
    });

    // ВСЕ главы свёрнуты, видимость восстановлена
    el.querySelectorAll('.fsin-leaf__chapter').forEach(function (ch) {
        ch.classList.remove('fsin-leaf__chapter--open');
        ch.style.display = '';
    });
    el.querySelectorAll('.fsin-leaf__article').forEach(function (b) {
        b.style.display = '';
    });

    // сброс поиска
    clearSearch();
    if (emptyEl) emptyEl.style.display = 'none';

    updateTotals();

    _leafVisible = true;
    requestAnimationFrame(function() {
        positionLeaf();
        el.classList.add('fsin-leaf--visible');
    });
}

function hideLeaf() {
    if (!_leafVisible || !leafEl) return;
    leafEl.classList.remove('fsin-leaf--visible');
    _leafVisible = false;
    try {
        if (searchInputEl && document.activeElement === searchInputEl) searchInputEl.blur();
    } catch (e) {}
}

// ── Цикл видимости ──────────────────────────────────────────────────────────
function tick() {
    try {
        var bookOpen   = isJailBookOpen();
        var changePage = bookOpen && isChangeTimePage();
        var basePage   = bookOpen && isBasePage();

        if (changePage) {
            // Страница «Изменить срок»: показываем автофилл, прячем поиск
            showLeaf();
            positionLeaf();
            if (_searchLeafVisible) hideSearchLeaf();
        } else if (basePage) {
            // Страница списка заключённых: показываем поиск, прячем автофилл
            if (_leafVisible) hideLeaf();
            showSearchLeaf();
            positionSearchLeaf();
            // Повторно применяем фильтр после смены страницы (Vue заменяет строки)
            if (_prisonerQuery) applyPrisonerSearch(_prisonerQuery);
        } else {
            // JailBook закрыт или страница личного дела — всё прячем
            if (_leafVisible) hideLeaf();
            if (_searchLeafVisible) hideSearchLeaf();
        }
    } catch (e) {}
}

// ── Инициализация ────────────────────────────────────────────────────────────
function init() {
    window.addEventListener('resize', function () {
        if (_leafVisible) positionLeaf();
        if (_searchLeafVisible) positionSearchLeaf();
    });
    setInterval(tick, 300);
    tick();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
})();
// ==================== END FSIN AUTO-FILL / АВТОВЫДАЧА СРОКА ====================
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
                    '/s Если гражданин нарушает, попросите отойти на 30 метров. Не подчиняется, досчитайте до 10 и применяйте силу. Бить и стрелять без причины, увольнение и ЧС ФСИН.',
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
if (window.__fsinWindowModalV5) return;
window.__fsinWindowModalV5 = true;

var CURSOR_NAME = 'Window';
var ALT_HOLD_MS = 500;
var STYLE_ID = 'fsin-window-modal-v5-style';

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

var _drag = null;
var _pollTimer = null;

// ── Определение движка / платформы ────────────────────────────────────────
// PC (Radmir) : window.App.engine === 'legacy'  → мышь
// Мобилка (Hassle) : window.App.isMobile        → тач + клик
function _isMobile() {
    return !!(window.App && window.App.isMobile);
}

// Флаг: палец сдвинулся после touchstart — нужен для отличия drag от тапа
var _touchMoved = false;

// Сброс сохранённых позиций
window._fsinResetDialogPositions = function () {
    _savedPositions = {};
    console.log('[FSIN] Позиции диалогов сброшены');
};

function _isOurDialog(id) {
    return (id >= 666 && id <= 677) || id === 695 || id === 696 || id === 698;
}

// ── CSS: мгновенное скрытие диалога ───────────────────────────────────────
function _injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
        '.fsin-dialog-hidden,',
        '.fsin-dialog-hidden *,',
        '.fsin-dialog-hidden *::before,',
        '.fsin-dialog-hidden *::after{',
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
// Если хочешь, чтобы вообще все ФСИН-диалоги 666–677 имели одну позицию,
// поставь им всем одну группу, например 'fsin-common'.
function _getPositionKey() {
    var groups = {
        667: 'fsin-list-menu',
        677: 'fsin-list-menu',

        666: 'fsin-select',
        668: 'fsin-input',

        695: 'scc-period',
    698: 'fwarn',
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
        if (!w.closest || !w.closest('.window') || w.closest('[data-fsin-picker]')) continue;
        if (w.closest('.dialog-window-leave-active')) continue;

        if (w.querySelector('.dialog__header')) {
            return w;
        }
    }

    // Fallback: любой живой Window-wrapper
    for (i = all.length - 1; i >= 0; i--) {
        w = all[i];

        if (!w.isConnected) continue;
        if (!w.closest || !w.closest('.window') || w.closest('[data-fsin-picker]')) continue;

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

    // Если элемент скрыт или ещё не получил размеры — не применяем позицию,
    // чтобы не записать/не пересчитать её в нулевой размер.
    if (!w.offsetWidth && !w.offsetHeight) return;

    var posKey = _getPositionKey();

    // mark включает и группу, и текущий ID, чтобы при смене диалога внутри
    // одной группы позиция всё равно повторно применялась.
    var mark = 'fsin-pos-' + posKey + '-' + _currentDialogId;

    if (w.getAttribute('data-fsin-pos') === mark) return;

    var pos = _savedPositions[posKey];

    if (pos) {
        var left = parseFloat(pos.left) || 0;
        var top = parseFloat(pos.top) || 0;

        left = Math.max(0, Math.min(left, window.innerWidth - (w.offsetWidth || 0)));
        top = Math.max(0, Math.min(top, window.innerHeight - (w.offsetHeight || 0)));

        w.style.position = 'absolute';
        w.style.margin = '0';
        w.style.transform = 'none';
        w.style.left = left + 'px';
        w.style.top = top + 'px';
    }

    w.setAttribute('data-fsin-pos', mark);
}

// ── Скрытие / показ диалога ───────────────────────────────────────────────
function _syncHidden() {
    if (!_active) return;

    var roots = _getRoots();

    Array.prototype.forEach.call(roots, function (root) {
        if (_menuHidden) {
            root.classList.add('fsin-dialog-hidden');
        } else {
            root.classList.remove('fsin-dialog-hidden');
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
        wrapper.style.top !== ''
    ) {
        return;
    }

    var rect = wrapper.getBoundingClientRect();
    var parent = wrapper.offsetParent || document.body;
    var parentRect = parent.getBoundingClientRect();

    wrapper.style.position = 'absolute';
    wrapper.style.margin = '0';
    wrapper.style.transform = 'none';
    var tr = String(wrapper.style.translate || '').split(' ');
    wrapper.style.left = (rect.left - parentRect.left - (parseFloat(tr[0]) || 0)) + 'px';
    wrapper.style.top = (rect.top - parentRect.top - (parseFloat(tr[1]) || 0)) + 'px';
}

function _onMouseDown(e) {
    if (_isMobile()) return;           // Мобилка (Hassle) — только тач, мышь не используем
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
        st: parseFloat(wrapper.style.top) || 0,
        ew: wrapper.offsetWidth || wrapper.getBoundingClientRect().width,
        eh: wrapper.offsetHeight || wrapper.getBoundingClientRect().height,
        ww: window.innerWidth,
        wh: window.innerHeight
    };

    document.body.style.userSelect = 'none';

    e.preventDefault();
    e.stopPropagation();
}

function _onMouseMove(e) {
    if (_isMobile()) return;           // Мобилка (Hassle) — игнорируем mousemove
    if (!_drag) return;

    var left = _drag.sl + (e.clientX - _drag.sx);
    var top = _drag.st + (e.clientY - _drag.sy);

    left = Math.max(0, Math.min(left, _drag.ww - _drag.ew));
    top = Math.max(0, Math.min(top, _drag.wh - _drag.eh));

    _drag.wrapper.style.left = left + 'px';
    _drag.wrapper.style.top = top + 'px';

    e.preventDefault();
}

function _onMouseUp() {
    if (_isMobile()) return;           // Мобилка (Hassle) — игнорируем mouseup
    if (!_drag) return;

    var wrapper = _drag.wrapper;

    if (_currentDialogId !== null) {
        if (!wrapper.closest('[data-fsin-picker]')) _savedPositions[_getPositionKey()] = {
            left: wrapper.style.left,
            top: wrapper.style.top
        };
    }

    _drag = null;
    document.body.style.userSelect = '';
}

// ── Touch-drag (мобилка / Hassle) ─────────────────────────────────────────
function _onTouchStart(e) {
    if (!_isMobile()) return;          // ПК (Radmir) — только мышь, тач не используем
    if (!_active || _menuHidden) return;

    _touchMoved = false;               // Сбрасываем флаг для определения тапа

    var touch = e.touches[0];
    if (!touch) return;

    var target = touch.target;
    if (!target || !target.closest) return;

    var title = target.closest('.dialog__header');
    if (!title) return;

    var wrapper = title.closest('.dialog-surface.window');
    if (!wrapper || !wrapper.isConnected) return;
    if (!wrapper.closest('.window')) return;

    if (wrapper.closest('.dialog-window-leave-active')) return;

    _ensureAbsolute(wrapper);

    _drag = {
        wrapper: wrapper,
        sx: touch.clientX,
        sy: touch.clientY,
        sl: parseFloat(wrapper.style.left) || 0,
        st: parseFloat(wrapper.style.top) || 0,
        ew: wrapper.offsetWidth || wrapper.getBoundingClientRect().width,
        eh: wrapper.offsetHeight || wrapper.getBoundingClientRect().height,
        ww: window.innerWidth,
        wh: window.innerHeight
    };

    document.body.style.userSelect = 'none';

    e.preventDefault();
    e.stopPropagation();
}

function _onTouchMove(e) {
    if (!_isMobile()) return;          // ПК (Radmir) — игнорируем touchmove
    _touchMoved = true;                // Палец двигается — это drag, не тап
    if (!_drag) return;

    var touch = e.touches[0];
    if (!touch) return;

    var left = _drag.sl + (touch.clientX - _drag.sx);
    var top  = _drag.st + (touch.clientY - _drag.sy);

    left = Math.max(0, Math.min(left, _drag.ww - _drag.ew));
    top  = Math.max(0, Math.min(top,  _drag.wh - _drag.eh));

    _drag.wrapper.style.left = left + 'px';
    _drag.wrapper.style.top  = top  + 'px';

    e.preventDefault();
}

function _onTouchEnd() {
    if (!_isMobile()) return;          // ПК (Radmir) — игнорируем touchend
    if (!_drag) return;

    var wrapper = _drag.wrapper;

    if (_currentDialogId !== null) {
        if (!wrapper.closest('[data-fsin-picker]')) _savedPositions[_getPositionKey()] = {
            left: wrapper.style.left,
            top: wrapper.style.top
        };
    }

    _drag = null;
    document.body.style.userSelect = '';
}

// ── Клик / тап по заголовку (Hassle / мобилка) ───────────────────────────
// Одиночный тап (без перетаскивания) центрирует диалог на экране.
// _touchMoved исключает срабатывание после drag-жеста.
function _onTitleTap(e) {
    if (!_isMobile() || !_active || _menuHidden) return;
    if (_touchMoved) return;           // Это был drag — клик не обрабатываем

    var target = e.target;
    if (!target || !target.closest) return;

    var title = target.closest('.dialog__header');
    if (!title) return;

    var wrapper = title.closest('.dialog-surface.window');
    if (!wrapper || !wrapper.isConnected) return;
    if (!wrapper.closest('.window')) return;
    if (wrapper.closest('.dialog-window-leave-active')) return;

    // Центрируем диалог по экрану
    _ensureAbsolute(wrapper);
    var left = Math.max(0, Math.round((window.innerWidth  - (wrapper.offsetWidth  || 0)) / 2));
    var top  = Math.max(0, Math.round((window.innerHeight - (wrapper.offsetHeight || 0)) / 2));
    wrapper.style.left = left + 'px';
    wrapper.style.top  = top  + 'px';

    if (_currentDialogId !== null) {
        if (!wrapper.closest('[data-fsin-picker]')) _savedPositions[_getPositionKey()] = {
            left: wrapper.style.left,
            top:  wrapper.style.top
        };
    }
}

// ── Делегирование на document ─────────────────────────────────────────────
// Решает проблему замены DOM после переходов между диалогами.
//
// PC (Radmir)  → engine === 'legacy'  → только мышь (mouse*)
// Мобилка (Hassle) → isMobile = true  → тач (touch*) + клик
//
// Каждый обработчик самостоятельно проверяет платформу через _isMobile(),
// поэтому лишние события просто «проваливаются» на первой строке.

document.addEventListener('mousedown', _onMouseDown, true);
document.addEventListener('mousemove', _onMouseMove, true);
document.addEventListener('mouseup',   _onMouseUp,   true);

// Touch-drag: passive:false обязателен, иначе preventDefault() выбросит ошибку
document.addEventListener('touchstart', _onTouchStart, { capture: true, passive: false });
document.addEventListener('touchmove',  _onTouchMove,  { capture: true, passive: false });
document.addEventListener('touchend',   _onTouchEnd,   { capture: true, passive: true  });

// Клик / тап — Hassle: одиночный тап по заголовку = центрировать диалог
document.addEventListener('click', _onTitleTap, true);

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
        typeof window.setDrawLabelStatus === 'function'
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

    _drag = null;
    _menuHidden = false;
    _blurredInput = null;
    _cursorVisible = true;
    _hiddenCursorNames = [];
    _currentCursorName = null;

    // Страховка: снимаем класс скрытия, если DOM ещё жив
    Array.prototype.forEach.call(
        document.querySelectorAll('.fsin-dialog-hidden'),
        function (el) {
            el.classList.remove('fsin-dialog-hidden');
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

console.log('[FSIN] Window/Modal cursor/hide/drag v5 готов (engine detection: PC=mouse / Hassle=touch+tap)');
console.log('[FSIN]   • Alt (короткий) = скрыть/показать курсор');
console.log('[FSIN]   • Alt (>=500мс)  = скрыть/показать диалог вместе с курсором');
console.log('[FSIN]   • 677 и 667 используют одну позицию меню');
console.log('[FSIN]   • курсор гасится через реальные имена Window0/Window1/...');

})();
// ==================== END WINDOW/MODAL: CURSOR / HIDE / DRAG ====================

// ==================== ZKM / SIDEMENU: DRAG ====================
// Перетаскивание для кастомных интерфейсов ZKM и SideMenu.
// Работает независимо от Window/Modal drag (не требует _active —
// тот взводится только для серверных диалогов через addDialogInQueue,
// а ZKM/SideMenu открываются через openInterface).
//
// PC (Radmir): мышь. Hassle (мобилка): тач.
// Позиционирование: absolute left/top — идентично Window/Modal drag.
// Позиция сохраняется в _savedPos и восстанавливается при повторном
// открытии через setInterval-поллинг (200 мс).
;(function () {
'use strict';

if (window.__fsinCustomIfaceDragV1) return;
window.__fsinCustomIfaceDragV1 = true;

// ── Описание интерфейсов ──────────────────────────────────────────────────
// rootSel    — CSS-селектор корневого .modal элемента интерфейса
// dragZone   — зоны за которые можно тащить (inside card)
// noInteract — элементы внутри dragZone, по которым клик НЕ начинает drag
// posKey     — ключ для _savedPos
var IFACES = [
    {
        rootSel:    '.modal.zkm',
        dragZone:   '.modal__title, .zkm__subheader',
        noInteract: '.laws-helper__icon-btn, .laws-helper__tab',
        posKey:     'zkm'
    },
    {
        rootSel:    '.modal.side-menu',
        dragZone:   '.modal__title',
        noInteract: null,
        posKey:     'side-menu'
    }
];

var _savedPos   = {};       // сохранённые позиции по posKey
var _drag       = null;     // активный drag-стейт
var _touchMoved = false;    // true = палец двигался → это drag, не тап

function _isMobile() {
    return !!(window.App && window.App.isMobile);
}

// Находит wrapper и конфиг по целевому элементу; null — не наша зона
function _resolve(target) {
    if (!target || !target.closest) return null;
    for (var i = 0; i < IFACES.length; i++) {
        var cfg  = IFACES[i];
        var zone = target.closest(cfg.dragZone);
        if (!zone) continue;
        if (cfg.noInteract && target.closest(cfg.noInteract)) return null;
        var wrapper = zone.closest('.modal-container-wrapper');
        if (!wrapper || !wrapper.isConnected) return null;
        if (!wrapper.closest(cfg.rootSel)) return null;
        // Не трогаем карточку, которая уходит через transition
        if (String(wrapper.className || '').indexOf('leave-active') !== -1) return null;
        return { wrapper: wrapper, cfg: cfg };
    }
    return null;
}

// Переводим wrapper в absolute-позиционирование, сохраняя видимую позицию.
// Сбрасываем transform — ZKM ранее использовал translate(), теперь left/top.
function _ensureAbsolute(wrapper) {
    if (
        wrapper.style.position === 'absolute' &&
        wrapper.style.left !== '' &&
        wrapper.style.top  !== ''
    ) return;

    var rect   = wrapper.getBoundingClientRect();
    var parent = wrapper.offsetParent || document.body;
    var pRect  = parent.getBoundingClientRect();

    wrapper.style.position  = 'absolute';
    wrapper.style.margin    = '0';
    wrapper.style.transform = 'none';   // убираем translate() если был
    wrapper.style.left = (rect.left - pRect.left) + 'px';
    wrapper.style.top  = (rect.top  - pRect.top ) + 'px';
}

// Ограничиваем позицию границами экрана
function _clamp(wrapper, left, top) {
    var ew = wrapper.offsetWidth  || wrapper.getBoundingClientRect().width;
    var eh = wrapper.offsetHeight || wrapper.getBoundingClientRect().height;
    return {
        left: Math.max(0, Math.min(left, window.innerWidth  - ew)),
        top:  Math.max(0, Math.min(top,  window.innerHeight - eh))
    };
}

// Применяем сохранённую позицию к wrapper (один раз на жизнь элемента,
// пока тот не будет пересоздан — тогда атрибут data-cif-pos сбросится)
function _applyPos(wrapper, posKey) {
    var pos  = _savedPos[posKey];
    if (!pos) return;
    var mark = 'cif-' + posKey;
    if (wrapper.getAttribute('data-cif-pos') === mark) return;
    if (!wrapper.offsetWidth && !wrapper.offsetHeight) return; // ещё не в DOM

    _ensureAbsolute(wrapper);
    var c = _clamp(wrapper, parseFloat(pos.left) || 0, parseFloat(pos.top) || 0);
    wrapper.style.left = c.left + 'px';
    wrapper.style.top  = c.top  + 'px';
    wrapper.setAttribute('data-cif-pos', mark);
}

// Поллинг: 200 мс — восстанавливаем позицию при повторном открытии интерфейса
setInterval(function () {
    for (var i = 0; i < IFACES.length; i++) {
        var cfg  = IFACES[i];
        var root = document.querySelector(cfg.rootSel);
        if (!root) continue;
        var wrapper = root.querySelector('.modal-container-wrapper');
        if (!wrapper || !wrapper.isConnected) continue;
        if (String(wrapper.className || '').indexOf('leave-active') !== -1) continue;
        _applyPos(wrapper, cfg.posKey);
    }
}, 200);

// ── Мышь (PC / Radmir) ─────────────────────────────────────────────────────

function _onMouseDown(e) {
    if (_isMobile()) return;
    if (e.button !== 0) return;
    var found = _resolve(e.target);
    if (!found) return;

    _ensureAbsolute(found.wrapper);
    _drag = {
        wrapper: found.wrapper,
        posKey:  found.cfg.posKey,
        sx: e.clientX,
        sy: e.clientY,
        sl: parseFloat(found.wrapper.style.left) || 0,
        st: parseFloat(found.wrapper.style.top)  || 0
    };
    document.body.style.userSelect = 'none';
    e.preventDefault();
    e.stopPropagation();
}

function _onMouseMove(e) {
    if (_isMobile()) return;
    if (!_drag) return;
    var c = _clamp(
        _drag.wrapper,
        _drag.sl + (e.clientX - _drag.sx),
        _drag.st + (e.clientY - _drag.sy)
    );
    _drag.wrapper.style.left = c.left + 'px';
    _drag.wrapper.style.top  = c.top  + 'px';
    e.preventDefault();
}

function _onMouseUp() {
    if (_isMobile()) return;
    if (!_drag) return;
    _savedPos[_drag.posKey] = {
        left: _drag.wrapper.style.left,
        top:  _drag.wrapper.style.top
    };
    _drag.wrapper.setAttribute('data-cif-pos', 'cif-' + _drag.posKey);
    _drag = null;
    document.body.style.userSelect = '';
}

// ── Тач (Hassle / мобилка) ─────────────────────────────────────────────────

function _onTouchStart(e) {
    if (!_isMobile()) return;
    _touchMoved = false;
    var touch = e.touches[0];
    if (!touch) return;
    var found = _resolve(touch.target);
    if (!found) return;

    _ensureAbsolute(found.wrapper);
    _drag = {
        wrapper: found.wrapper,
        posKey:  found.cfg.posKey,
        sx: touch.clientX,
        sy: touch.clientY,
        sl: parseFloat(found.wrapper.style.left) || 0,
        st: parseFloat(found.wrapper.style.top)  || 0
    };
    document.body.style.userSelect = 'none';
    e.preventDefault();
    e.stopPropagation();
}

function _onTouchMove(e) {
    if (!_isMobile()) return;
    _touchMoved = true;
    if (!_drag) return;
    var touch = e.touches[0];
    if (!touch) return;
    var c = _clamp(
        _drag.wrapper,
        _drag.sl + (touch.clientX - _drag.sx),
        _drag.st + (touch.clientY - _drag.sy)
    );
    _drag.wrapper.style.left = c.left + 'px';
    _drag.wrapper.style.top  = c.top  + 'px';
    e.preventDefault();
}

function _onTouchEnd() {
    if (!_isMobile()) return;
    if (!_drag) return;
    _savedPos[_drag.posKey] = {
        left: _drag.wrapper.style.left,
        top:  _drag.wrapper.style.top
    };
    _drag.wrapper.setAttribute('data-cif-pos', 'cif-' + _drag.posKey);
    _drag = null;
    document.body.style.userSelect = '';
}

// ── Регистрация событий (delegation на document, capture-фаза) ─────────────
// Capture — чтобы перехватить раньше vue-обработчиков внутри карточки.
// touchstart/move — passive:false обязателен для preventDefault().

document.addEventListener('mousedown', _onMouseDown, true);
document.addEventListener('mousemove', _onMouseMove, true);
document.addEventListener('mouseup',   _onMouseUp,   true);

document.addEventListener('touchstart', _onTouchStart, { capture: true, passive: false });
document.addEventListener('touchmove',  _onTouchMove,  { capture: true, passive: false });
document.addEventListener('touchend',   _onTouchEnd,   { capture: true, passive: true  });

// Утилита для сброса позиций через консоль браузера
window._fsinResetCustomIfacePos = function () {
    _savedPos = {};
    console.log('[FSIN] Позиции ZKM/SideMenu сброшены');
};

console.log('[FSIN] ZKM/SideMenu drag v1 готов  (PC=mouse / Hassle=touch)');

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
// ==================== ПРИЧИНЫ СПРАВА (НАСТОЯЩИЙ второй диалог Window) ====================
// Когда в /blist открыт диалог «Добавление игрока в черный список» с полем
// «Введите ник игрока и причину добавления», справа от него открывается ВТОРОЙ настоящий
// игровой диалог (Window, тип «список») со списком причин. Это тот же компонент, что и любой
// серверный диалог, поэтому вид, шрифты, кнопки, прокрутка и hover — родные, без копий CSS.
//
//   /hint                      — открыть / закрыть окно причин вручную (для проверки)
//   window.fsinReasons.set([{code:'2.1', text:'...', term:'7 суток'}])  — заменить список причин
//   window.fsinReasons.show() / .hide()
//
// Как это устроено (index.js клиента):
//  • addDialogInQueue(params, content, priority=true) НЕ закрывает уже открытый диалог →
//    второй Window попадает в App.dialogsQueue рядом с основным;
//  • рисуется только dialogsQueue.slice(0,1) → подменяем slice у самого массива очереди:
//    пока окно причин открыто, он отдаёт [основной, причины]. Больше ничего в index.js не трогаем;
//  • closeLastDialog() убирает ГОЛОВУ очереди → окно причин держим в конце очереди,
//    тогда «Далее» / «Отмена» / ESC основного диалога закрывают именно его;
//  • ответы окна причин (OnDialogResponse с нашим ID) на сервер НЕ уходят:
//      клик по строке → пункт отмечается (подсветка остаётся, можно отметить несколько) и сразу
//      вписывается в поле основного диалога: «ник, 2.1 Правила ЧС» / «ник, 1.3, 2.5 Правила ЧС»;
//      повторный клик по отмеченной строке снимает отметку; «Выбрать» просто вписывает отмеченное ещё раз,
//      «Закрыть» → закрывается только окно причин;
//      родной выбор списка (одна строка, второй клик = «открыть») перехватываем и не используем;
//  • ответ основного диалога / ESC / исчезновение основного → окно причин закрывается само;
//  • Enter в поле основного диалога нажимает и «Выбрать» (горячая клавиша второго окна) —
//    такие нажатия игнорируем (окно причин по Enter ничего не вписывает);
//  • пока в поле основного диалога нет ника (вид Имя_Фамилия, 3–20 символов), окно причин серое и не нажимается
//    (кроме «Закрыть»); как только ник вписан — оживает;
//  • окно ставится справа от основного (если места нет — слева), следует за ним при перетаскивании.
//    Если нет места ни справа, ни слева (окно причин широкое) — основное окно сдвигается влево, чтобы оба
//    стояли рядом по центру экрана и НЕ перекрывали друг друга (при закрытии причин основное возвращается);
//    если и так не помещаются — окно причин уменьшается.
//    Само окно причин можно тащить за шапку (dialog_drag.js), пока основное стоит на месте.
(function () {
    'use strict';
    if (window.__fsinReasonPickerLoaded__) return;
    window.__fsinReasonPickerLoaded__ = true;

    // ── Настройки ─────────────────────────────────────────────────────────────
    var TITLE     = 'Причина';
    var BTN_PICK  = 'Выбрать';
    var BTN_CLOSE = 'Закрыть';
    var PICKER_ID = 697;                          // свой ID диалога (не пересекается с 666–677, 695, 696)

    // Причины из форума «Правила занесения в ЧС государственных организаций» (разделы 2 и 3.1).
    //   code — пункт правил (1-я колонка)
    //   text — как называется нарушение (2-я колонка)
    //   term — срок по правилам (3-я колонка, жёлтым)
    // В поле вписывается только номер(а) пункта + REASON_SUFFIX, например «2.1 Правила ЧС» или «1.3, 2.5 Правила ЧС».
    // Сервер (new.pwn, DIALOG_TEAM_BLACK_LIST_ADD) берёт «ник, причина»: причина максимум 30 символов (s[31]), минимум 3.
    var HEADS = ['Пункт', 'Текст пункта', 'Срок'];
    var SEARCH_PH = 'Поиск: номер, слово, срок';
    var SUBTITLE = 'Можно выбрать несколько. Нужны док-ва. Срок — на следующем шаге';   // подсказка, пока ник вписан ('' — без подзаголовка)
    var SUBTITLE_OFF = 'Сначала впишите ник игрока';                                // подсказка, пока ника нет (окно серое)
    var NICK_MIN = 3, NICK_MAX = 20;              // длина ника, как проверяет сервер
    var OFF_OPACITY = '0.38';                     // насколько гасим окно, пока ника нет
    var TERM_COLOR = 'FFCD00';                    // цвет колонки «Срок» (как заголовки серверных диалогов)
    var REASON_SUFFIX = 'Правила ЧС';             // что дописывается после номеров пунктов
    var REASON_SEP = ', ';                        // разделитель между несколькими пунктами («1.3, 2.5»).
                                                  // Если в игре причина обрезается по первой запятой — поставь '/' или ' '
    var MAX_REASON = 30;                          // лимит сервера на причину (s[31])
    var SEL_CLASS = 'window-table__item_selected';   // родной класс подсветки выбранной строки (Window.js)
    var REASONS = [
        { code: '2.1',  text: 'Уход по СЖ менее чем за 5 дней',        term: '7 суток' },
        { code: '2.2',  text: 'Неадекватное поведение сотрудника',     term: '15-30 суток' },
        { code: '2.3',  text: 'Увольнение за 3/3 выговора',            term: '7-30 суток' },
        { code: '2.4',  text: 'Уход по СЖ с выговорами (1/3 или 2/3)', term: '3 / 5 суток' },
        { code: '2.5',  text: 'Уход по СЖ 8-9 ранга',                  term: '7 суток' },
        { code: '2.6',  text: 'Нападение на сотрудников организации',  term: '30 суток' },
        { code: '2.7',  text: 'Невыполнение должностных обязанностей', term: '15 суток' },
        { code: '2.8',  text: 'Намеренный слив состава',               term: '15 суток' },
        { code: '2.9',  text: 'Выговоры/увольнения без причины (ФСБ)', term: 'Вечный' },
        { code: '2.10', text: 'Увольнение по уставу',                  term: 'до 7 суток' },
        { code: '2.11', text: 'Увольнение по уставу + УК',             term: 'до 30 суток' },
        { code: '2.12', text: 'Попытка обмана на форуме',              term: '7-30 суток' },
        { code: '2.15', text: 'Грубое/многократное нарушение правил',  term: '10-30 суток' },
        { code: '3.1',  text: 'Оскорбления фракции (не в организации)', term: '5 суток' }
    ];

    // ── Окно с информацией о пункте (появляется справа на шаге «Введите срок пребывания») ──
    // Какой пункт выбран — берём из текста, который ушёл на сервер на 1-м шаге («ник, 2.1 Уход …»):
    // по номеру пункта или по тексту insert. Свои тексты пишешь в INFO ниже: ключ — номер пункта.
    // Перенос строк: \n — новая строка, \n\n — пустая строка. Длинные строки переносятся сами.
    var INFO_BTN   = 'Закрыть';
    var INFO_WRAP  = 44;                          // ширина строки в символах (длиннее — переносим)
    var INFO_TTL   = 120000;                      // сколько мс помним выбранный пункт после 1-го шага
    var STEP2_RE   = /срок/i;                     // «Введите срок пребывания в списке»
    var INFO = {
        '2.1':  'Уход по собственному желанию, проработав в организации менее 5 дней.\nЧС организации на 7 суток.',
        '2.2':  'Неадекватное поведение сотрудника (оскорбления ст. состава в IC чат, неподчинение).\nЧС организации от 15 до 30 суток, в зависимости от тяжести нарушений.',
        '2.3':  'Увольнение игрока за 3 из 3 выговоров.\nЧС организации от 7 до 30 суток, в зависимости от тяжести нарушений.',
        '2.4':  'Увольнение по собственному желанию, имея выговоры.\nЧС на 3 дня за 1 из 3 выговоров, на 5 дней за 2 из 3.',
        '2.5':  'Увольнение 8-9 ранга по собственному желанию.\nЧС организации на 7 суток.',
        '2.6':  'Нападение на сотрудников своей организации.\nЧС организации на 30 суток.',
        '2.7':  'Невыполнение своих должностных обязанностей.\nЧС организации на 15 суток.',
        '2.8':  'Намеренный слив состава (подстава своих сотрудников, обрезание видео и т.д.).\nЧастые жалобы за нарушения от состава, которые действительно были, сливом не являются.\nЧС на 15 дней.',
        '2.9':  'Выдача выговоров/увольнений без причины со стороны ФСБ.\nВечный черный список организации.\n\nВ диалоге срок можно поставить максимум 30 суток.',
        '2.10': 'Увольнение из организации по причине нарушения устава.\nЧС организации до 7 суток.\n\nСюда же попадают лицензеры и адвокаты, которые не выполняют норму или получили 3/3: при снятии с должности их тоже можно занести в ЧС фракции.',
        '2.11': 'Увольнение сотрудника по уставу, при котором помимо увольнения есть уголовная ответственность.\nЧС организации до 30 суток, в зависимости от нарушения.',
        '2.12': 'Попытка обмана на форуме (для вступления в организацию, повышения, перевода и т.д.).\nЧС от 7 до 30 суток.',
        '2.15': 'Грубое или многократное нарушение правил организации/законодательства.\nОт 10 до 30 суток черного списка.',
        '3.1':  'Если игрок не состоит во фракции, вносить его в ЧС организации запрещено.\nИсключение: многочисленные оскорбления фракции, ЧС на 5 дней.'
    };

    // ── /fwarn: свой диалог ввода + то же боковое окно ───────────────────────
    var FW_ID      = 698;
    var FW_TITLE   = '{FF9933}Выдача выговора';
    var FW_BODY    = '{FFFFFF}Введите ID или ник игрока и причину выговора:<n><n>{999999}Пример: 15 2.1 ЕУСС<n>Пример: Ivan_Ivanov 2.1 ЕУСС';
    var FW_BTN_OK  = 'Выдать';
    var FW_BTN_NO  = 'Отмена';
    var FW_MAX     = 31;                          // лимит сервера на причину: MAX_TEAM_REASON_LENGTH 32 → s[32] = 31 символ
    var FW_SUB     = 'Можно выбрать несколько';
    var FW_SUB_OFF = 'Сначала впишите ID или ник игрока';
    var FW_HEADS   = ['Пункт', 'Текст пункта', 'Наказание'];
    var FW_SUFFIX  = 'ЕУСС';                      // что дописывается после номеров пунктов: «2.1 ЕУСС» / «2.1, 2.5 ЕУСС»
    var FW_TERM_COLOR = 'FFCD00';                 // цвет колонки «Наказание»
    var FW_BAD_COLOR  = 'FF6347';                 // наказание без выговора (только увольнение) — красным
    var FW_DIM        = '#eeeee699';              // приглушённый цвет (примечания, исключения, метка фракции)
    var FW_SEARCH_PH  = 'Поиск: номер, слово, фракция';
    var fwQuery = '', fwShown = 0, fwFilterKey = '';
    // ЕУСС для /fwarn лежит ОТДЕЛЬНЫМ файлом в репозитории: Законы AHK/<сервер>/FWARN/euss.json
    // (формат как у euss.json законов + поля short / term / penalty / fwarn, список глав меню — menuChapters).
    // Меняешь файл на GitHub → при следующем /fwarn список обновится сам, перезапускать игру не нужно.
    var FW_REPO    = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/';
    var FW_FOLDER  = 'Законы AHK';
    var FW_SUBDIR  = 'FWARN';
    var FW_FILE    = 'euss.json';
    var FW_REASONS = [];                          // заполняется из euss.json: { code, text, term }
    var fwState    = 'idle';                      // idle | loading | ok | fail
    var fwLoadedAt = 0, fwFailNotified = false;
    var FW_TTL     = 60000;                       // не качать файл чаще раза в минуту

    function fwServerId() {
        try {
            var id = parseInt(window.App.$store.getters['player/serverId'], 10);
            return (isFinite(id) && id > 0) ? id : 12;
        } catch (e) { return 12; }
    }
    function fwUrl(variant) {
        var enc = function (x) { return variant ? encodeURIComponent(encodeURIComponent(x)) : encodeURIComponent(x); };   // Radmir CEF — %20, Unreal — %2520
        return FW_REPO + enc(FW_FOLDER) + '/' + fwServerId() + '/' + FW_SUBDIR + '/' + FW_FILE + '?_=' + Date.now();
    }
    function fwGet(v, cb) {
        var idx = (((window.__ghEncVariant | 0) + v) % 2), xhr = new XMLHttpRequest();
        xhr.open('GET', fwUrl(idx), true);
        xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) { window.__ghEncVariant = idx; cb(null, xhr.responseText); }
            else if (v < 1) fwGet(v + 1, cb);
            else cb(new Error('HTTP ' + xhr.status));
        };
        xhr.onerror = function () { if (v < 1) fwGet(v + 1, cb); else cb(new Error('Network')); };
        xhr.send();
    }
    function fwNorm(x) { return String(x == null ? '' : x).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(); }
    function fwParse(text) {
        var d = JSON.parse(String(text).replace(/^\uFEFF/, ''));
        var chapters = Array.isArray(d.menuChapters) ? d.menuChapters : null;
        var tags = d.chapterTags || {};
        var out = [];
        (d.articles || []).forEach(function (a) {
            if (!a || a.num == null || !a.penalty) return;                                // нет наказания — это не нарушение (общие положения)
            if (chapters && chapters.indexOf(a.chapterNum) < 0) return;                    // какие главы показывать — menuChapters в файле
            var tag = tags[String(a.chapterNum)] ? String(tags[String(a.chapterNum)]) : '';
            var code = String(a.num);
            // абзацы пункта по отдельности; всё начиная с «Примечание / Исключение» — в extra (приглушённым)
            var lines = String(a.text == null ? '' : a.text).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
            var cut = lines.length;
            for (var i = 0; i < lines.length; i++) if (/^(Примечание|Исключение)/i.test(lines[i])) { cut = i; break; }
            out.push({
                code: code,
                tag: tag,
                main: lines.slice(0, cut),
                extra: lines.slice(cut),
                text: lines.join(' '),
                term: String(a.penalty).replace(/\s+/g, ' ').trim(),
                bad: a.fwarn === false,
                hay: fwNorm(code + ' ' + a.text + ' ' + a.penalty + ' ' + (a.chapter || '') + ' ' + tag)
            });
        });
        return out;
    }
    function fwLoad(force) {
        if (fwState === 'loading') return;
        if (!force && fwState === 'ok' && Date.now() - fwLoadedAt < FW_TTL) return;
        fwState = 'loading';
        fwGet(0, function (err, text) {
            var list = null;
            if (!err) { try { list = fwParse(text); } catch (e) { err = e; } }
            if (!err && list && list.length) {
                FW_REASONS = list; fwState = 'ok'; fwLoadedAt = Date.now(); fwFailNotified = false;
                log('ЕУСС для /fwarn загружен: ' + list.length + ' пунктов (сервер ' + fwServerId() + ')');
            } else {
                fwState = FW_REASONS.length ? 'ok' : 'fail';                             // старый список лучше, чем никакого
                fwLoadedAt = Date.now();
                log('ЕУСС для /fwarn не загрузился:', err ? err.message : 'пустой список');
                if (!FW_REASONS.length && !fwFailNotified) {
                    fwFailNotified = true;
                    try { window.AhkNotify && window.AhkNotify.add(['bl', 'ЕУСС', 'Не удалось загрузить список пунктов для /fwarn (сервер ' + fwServerId() + '). Причину можно вписать вручную.', 'FF9933', 5000]); } catch (e2) {}
                }
            }
        });
    }
    var fw = false;                               // боковое окно сейчас относится к /fwarn
    function list() { return fw ? FW_REASONS : REASONS; }

    var CLOSE_AFTER_PICK = false;                 // true — закрывать окно причин сразу после выбора
    var GAP       = 1.6;                          // зазор между окнами, vh
    var MARGIN    = 1.5;                          // отступ от краёв экрана, vh
    var TITLE_RE  = /(черн|чёрн)\S*\s+списо/i;    // заголовок основного диалога
    var BODY_RE   = /причин/i;                    // «...и причину добавления»
    var ENTER_GUARD_MS = 400;                     // «Выбрать» в пределах этого времени после Enter — игнор

    // ── Состояние ─────────────────────────────────────────────────────────────
    var pickerIdx = null;        // N в Window{N} у бокового окна (причины или информация; null — не открыто)
    var mode = 'reasons';        // 'reasons' — список причин (шаг 1), 'info' — информация о пункте (шаг 2, срок)
    var step1Id = null;          // ID серверного диалога шага 1 (чтобы узнать, что в нём ответили)
    var pendingCodes = [];       // пункты, выбранные на шаге 1 (для окна информации)
    var pendingTs = 0;
    var mainIdx = null;          // N в Window{N} у основного диалога
    var dismissedMain = null;    // основной диалог, для которого окно причин закрыли руками
    var ignoreClose = null;      // 'keep' | 'close' — ответ окна причин пришёл, ждём его closeLastDialog()
    var enterTs = 0;             // время последнего Enter
    var closedTs = 0;            // когда окно причин закрыли (чтобы погасить запоздалый closeLastDialog() второго окна)
    var raf = 0, lastKey = '', layoutKey = '', shiftX = 0, shiftY = 0, placed = false, openedAt = 0;
    var mShiftX = 0, mShiftY = 0;  // наш сдвиг ОСНОВНОГО окна (когда рядом не хватает места), px
    var pScale = 1;                // масштаб окна причин (только если не помещается даже сдвигом)
    var picked = {};               // отмеченные пункты: { '2.1': true, ... }
    var limitUntil = 0;            // до какого времени показываем «не помещается в поле»
    var lastValue = null, lastNick = '';
    var HAS_TRANSLATE = false;
    try { HAS_TRANSLATE = ('translate' in document.documentElement.style); } catch (e0) {}

    function log() {
        try { console.log.apply(console, ['[FSIN-REASON]'].concat([].slice.call(arguments))); } catch (e) {}
    }
    function qid(v) { return Array.isArray(v) ? v[0] : v; }
    function app() { return window.App; }

    function queueHas(idx) {
        var A = app(), q = A && A.dialogsQueue;
        if (!q) return false;
        for (var i = 0; i < q.length; i++) if (qid(q[i]) === idx) return true;
        return false;
    }

    // ── Поиск основного диалога в очереди (по параметрам, а не по DOM) ────────
    function findDialog(bodyRe) {
        var A = app(), q = A && A.dialogsQueue;
        if (!q || !A.components) return null;
        for (var i = 0; i < q.length; i++) {
            var idx = qid(q[i]);
            if (idx === pickerIdx) continue;
            var comp = A.components['Window' + idx];
            var prm = comp && comp.open && comp.open.params;
            if (!prm || !prm.length) continue;
            var style = parseInt(prm[1], 10);
            if (style !== 1 && style !== 3) continue;                     // нужен диалог с полем ввода
            var title = String(prm[2] || '').replace(/\{[A-Fa-f0-9]{6}\}/g, '');
            var sp = comp.stringParam;
            var body = String(prm[3] || '') + ' ' + (Array.isArray(sp) ? sp.join('') : String(sp == null ? '' : sp));
            if (TITLE_RE.test(title) && bodyRe.test(body)) return idx;
        }
        return null;
    }

    function findFwarn() {
        var A = app(), q = A && A.dialogsQueue;
        if (!q || !A.components) return null;
        for (var i = 0; i < q.length; i++) {
            var idx = qid(q[i]);
            if (idx !== pickerIdx && dialogIdOf(idx) === FW_ID) return idx;
        }
        return null;
    }
    function findMain() { var f = findFwarn(); return f !== null ? f : findDialog(BODY_RE); }
    function findStep2() { return findDialog(STEP2_RE); }
    function dialogIdOf(idx) {
        var A = app(), comp = A && A.components && A.components['Window' + idx];
        var prm = comp && comp.open && comp.open.params;
        return prm ? parseInt(prm[0], 10) : null;
    }

    // ── Подмена slice у массива очереди: рисуем [основной, причины] ───────────
    function sliceHook(a, b) {
        if (pickerIdx !== null && a === 0 && b === 1) {
            var all = Array.prototype.slice.call(this), main = null, pk = null;
            for (var i = 0; i < all.length; i++) {
                if (qid(all[i]) === pickerIdx) pk = all[i];
                else if (!main) main = all[i];
            }
            if (main && pk) return [main, pk];
        }
        return Array.prototype.slice.apply(this, arguments);
    }

    function ensureSlice() {
        var A = app(), q = A && A.dialogsQueue;
        if (!q || q.slice === sliceHook) return;
        try { q.slice = sliceHook; } catch (e) { log('slice:', e && e.message); }
    }

    function restoreSlice() {
        var A = app(), q = A && A.dialogsQueue;
        if (q && q.slice === sliceHook) { try { delete q.slice; } catch (e) {} }
    }

    // ── DOM окон ──────────────────────────────────────────────────────────────
    function rootOfIdx(idx) {
        var inst = null;
        try { inst = window.getInterface && window.getInterface('Window' + idx); } catch (e) {}
        return inst && inst.$el ? inst.$el : null;
    }
    function surfaceOf(root) {
        if (!root || !root.querySelector) return null;
        if (root.classList && root.classList.contains('dialog-surface')) return root;
        return root.querySelector('.dialog-surface');
    }

    // ── Запись текста в поле основного диалога ────────────────────────────────
    function fire(input, type) {
        var ev;
        try { ev = new Event(type, { bubbles: true }); }
        catch (e) { ev = document.createEvent('Event'); ev.initEvent(type, true, false); }
        input.dispatchEvent(ev);
    }
    function setNative(input, value) {
        var d = null;
        try { d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value'); } catch (e) {}
        if (!d || !d.set) {
            try { d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value'); } catch (e2) {}
        }
        if (d && d.set) d.set.call(input, value); else input.value = value;
    }
    function writeValue(input, value) {
        var ok = false;
        try { input.focus(); } catch (e) {}
        try {
            input.select();
            ok = !!(document.execCommand && document.execCommand('insertText', false, value)) && input.value === value;
        } catch (e2) { ok = false; }
        if (!ok) {
            setNative(input, value);
            fire(input, 'input');
            fire(input, 'change');
        }
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (e3) {}
    }

    // «ник, причина»: ник берём из поля (запятая не нужна), всё остальное заменяем выбранной причиной
    function compose(cur, reason) {
        cur = String(cur == null ? '' : cur);
        var nick = (lastValue !== null && cur === lastValue) ? lastNick : nickOf(cur);   // поле не менялось с прошлого выбора
        lastNick = nick;
        return nick ? (reason ? nick + (fw ? ' ' : ', ') + reason : nick) : reason;
    }

    // ── Ник в поле основного диалога: пока его нет, окно причин серое и не нажимается ──
    function mainInput() {
        var root = mainIdx === null ? null : rootOfIdx(mainIdx);
        return root && root.querySelector ? root.querySelector('input') : null;
    }
    // Ник = первое «слово» поля до запятой/пробела. Ник всегда вида Имя_Фамилия (есть «_» с буквами по обе стороны),
    // поэтому запятую ставить не нужно: «Hardy_Blesses» или «Hardy_Blesses что-то» → ник «Hardy_Blesses».
    function nickOf(v) {
        v = String(v == null ? '' : v).replace(/^\s+/, '');
        var m = /^[^\s,]+/.exec(v);
        return m ? m[0] : '';
    }
    function nickOk() {
        var input = mainInput();
        if (!input) return false;
        var n = nickOf(input.value);
        if (fw) return /^\d+$/.test(n) ? n.length <= 4 : (n.length >= 3 && n.length <= 23);   // ID (число) или ник (сервер: s[24] → до 23 символов)
        return n.length >= NICK_MIN && n.length <= NICK_MAX && /^[^_\s,]+_[^_\s,]+/.test(n);
    }
    function setOff(el, off) {
        if (!el || !el.style) return;
        var st = el.style;
        st.pointerEvents = off ? 'none' : '';
        st.opacity = off ? OFF_OPACITY : '';
        st.filter = off ? 'grayscale(1)' : '';
        st.transition = 'opacity .15s';
        if (el.setAttribute) { if (off) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled'); }
    }
    function syncEnabled() {
        if (mode !== 'reasons') return;                                  // у окна информации серого состояния нет
        var pr = pickerIdx === null ? null : rootOfIdx(pickerIdx);
        if (!pr || !pr.querySelector) return;
        var off = !nickOk();
        setOff(pr.querySelector('.window-list__container'), off);        // список причин
        setOff(pr.querySelector('.dialog-actions__button'), off);        // «Выбрать» (первая кнопка); «Закрыть» всегда доступна
        var sub = pr.querySelector('.window__subtitle');
        if (sub && SUBTITLE) {
            var want = wantSubtitle(off);
            if (sub.textContent !== want) sub.textContent = want;
        }
        syncPickClasses(pr);
    }

    function wantSubtitle(off) {
        if (off) return fw ? FW_SUB_OFF : SUBTITLE_OFF;
        if (Date.now() < limitUntil) return 'Не помещается в поле (макс. ' + (fw ? FW_MAX : MAX_REASON) + ' симв.)';
        var c = selectedCodes();
        if (c.length) return 'Выбрано: ' + c.join(REASON_SEP);
        if (fwQuery.replace(/\s/g, '')) return fwShown ? 'Найдено: ' + fwShown + ' из ' + list().length : 'Ничего не найдено';
        return fw ? FW_SUB : SUBTITLE;
    }

    // Подсветка отмеченных строк: родной класс выбранной строки на ВСЕХ отмеченных.
    // Родной выбор списка одиночный (selected = одно число) и всегда подсвечивает 1-ю строку — снимаем её, если она не отмечена нами.
    // Vue трогает class строки только когда меняется его собственное selected, поэтому наши классы держатся; если сбросит — вернём в следующем кадре.
    function syncPickClasses(pr) {
        var rows = pr.querySelectorAll ? pr.querySelectorAll('.window-table__item') : [];
        for (var i = 0; i < rows.length; i++) {
            var on = i < list().length && !!picked[list()[i].code];
            var has = rows[i].classList.contains(SEL_CLASS);
            if (on && !has) rows[i].classList.add(SEL_CLASS);
            else if (!on && has) rows[i].classList.remove(SEL_CLASS);
        }
    }

    function selectedCodes() {                      // отмеченные пункты в порядке таблицы
        var out = [];
        for (var i = 0; i < list().length; i++) if (picked[list()[i].code]) out.push(list()[i].code);
        return out;
    }
    function reasonText(codes) {                    // «2.1 Правила ЧС» / «1.3, 2.5 Правила ЧС»
        if (fw) return codes.length ? codes.join(', ') + ' ' + FW_SUFFIX : '';
        return codes.length ? codes.join(REASON_SEP) + ' ' + REASON_SUFFIX : '';
    }

    // Вписать отмеченное в поле основного диалога (clearIfEmpty — если ничего не отмечено, оставить только ник)
    function applySelection(clearIfEmpty) {
        if (mainIdx === null) return false;
        var root = rootOfIdx(mainIdx);
        var input = root && root.querySelector('input');
        if (!input) return false;
        if (!nickOk()) { log('сначала впишите ник'); return false; }
        var codes = selectedCodes();
        if (!codes.length && !clearIfEmpty) return false;
        writeValue(input, compose(input.value, reasonText(codes)));
        lastValue = input.value;
        log('отмечено: ' + (codes.join(', ') || '—') + ' → «' + input.value + '»');
        return true;
    }

    // Клик по строке: отметить / снять отметку (остальные отметки остаются)
    function toggle(i) {
        var r = list()[i];
        if (!r || mainIdx === null) return false;
        if (!nickOk()) { log('сначала впишите ник'); return false; }
        if (picked[r.code]) delete picked[r.code];
        else {
            picked[r.code] = true;
            if (reasonText(selectedCodes()).length > (fw ? FW_MAX : MAX_REASON)) {   // не влезет в лимит сервера
                delete picked[r.code];
                limitUntil = Date.now() + 2500;
                log('пункт ' + r.code + ' не помещается в поле (' + (fw ? FW_MAX : MAX_REASON) + ' симв.)');
                return false;
            }
        }
        applySelection(true);
        var pr = pickerIdx === null ? null : rootOfIdx(pickerIdx);
        if (pr) syncPickClasses(pr);
        return true;
    }

    // ── Позиция: справа от основного окна, следует за ним ─────────────────────
    function setShift(el, dx, dy) {                                        // только сдвиг (основное окно)
        if (HAS_TRANSLATE) el.style.translate = (dx || dy) ? dx + 'px ' + dy + 'px' : '';   // не мешает transform-анимациям и dialog_drag (left/top)
        else el.style.transform = (dx || dy) ? 'translate(' + dx + 'px,' + dy + 'px)' : '';
    }
    function setXform(el, dx, dy, s) {                                     // сдвиг + масштаб (окно причин)
        var st = el.style, sc1 = s !== 1;
        if (HAS_TRANSLATE) {
            st.translate = (dx || dy) ? dx + 'px ' + dy + 'px' : '';
            st.scale = sc1 ? String(s) : '';
        } else {
            st.transform = ((dx || dy) ? 'translate(' + dx + 'px,' + dy + 'px)' : '') + (sc1 ? ' scale(' + s + ')' : '');
        }
        st.transformOrigin = sc1 ? '0 0' : '';                             // левый верх на месте — масштаб не «уезжает»
        shiftX = dx; shiftY = dy;
    }

    // Раскладка двух окон так, чтобы НЕ перекрывались:
    //   1) справа от основного, 2) слева от основного,
    //   3) нет места ни там, ни там → основное сдвигаем, оба стоят рядом по центру экрана,
    //   4) и так не влезают → окно причин уменьшаем (scale).
    // Шаг 3–4 решаем один раз (пока не изменились размеры окон / экрана), чтобы основное окно можно было таскать (dialog_drag).
    function place() {
        var mr = rootOfIdx(mainIdx), pr = rootOfIdx(pickerIdx);
        var ms = surfaceOf(mr), ps = surfaceOf(pr);
        if (!ms || !ps) return;
        if (!pr.__fsinBound) bindPicker(pr);
        if (!placed && pr.style) pr.style.visibility = 'hidden';          // пока не поставили — не мигаем по центру
        var rM = ms.getBoundingClientRect(), rP = ps.getBoundingClientRect();
        if (!rM.width || !rM.height || !rP.width || !rP.height) return;

        var vw = window.innerWidth, vh = window.innerHeight, u = vh / 100;
        var sc = ms.offsetWidth ? rM.width / ms.offsetWidth : 1;           // вдруг интерфейс масштабируется transform
        if (!(sc > 0.2 && sc < 5)) sc = 1;
        var gap = GAP * u * sc, mg = MARGIN * u;

        var mw = rM.width, mh = rM.height;
        var pw = rP.width / pScale, ph = rP.height / pScale;               // размер окна причин без нашего масштаба
        var bML = rM.left - mShiftX * sc, bMT = rM.top - mShiftY * sc;     // где основное стояло бы без нашего сдвига
        var bPL = rP.left - shiftX * sc, bPT = rP.top - shiftY * sc;       // то же для окна причин

        // шаг A: решаем про сдвиг основного окна и масштаб причин
        var layout = [mw, mh, pw, ph, vw, vh].map(Math.round).join(',');
        if (layout !== layoutKey) {
            layoutKey = layout;
            var s = 1, dxm = 0;
            var fitsRight = bML + mw + gap + pw <= vw - mg;
            var fitsLeft = bML - gap - pw >= mg;
            if (!fitsRight && !fitsLeft) {
                var avail = vw - 2 * mg, total = mw + gap + pw;
                if (total > avail) {
                    s = Math.max(0.5, (avail - mw - gap) / pw);
                    total = mw + gap + pw * s;
                }
                dxm = Math.max(mg, (vw - total) / 2) - bML;                // оба окна — группой по центру
            }
            mShiftX = Math.round(dxm / sc * 10) / 10;
            pScale = Math.round(s * 1000) / 1000;
            setShift(ms, mShiftX, mShiftY);
        }

        // шаг Б: окно причин рядом с основным (с учётом его фактического положения)
        var pws = pw * pScale, phs = ph * pScale;
        var mL = bML + mShiftX * sc, mT = bMT + mShiftY * sc;
        // перетаскивание за шапку не должно «отпружинивать» назад: пересчитываем только если сдвинулось ОСНОВНОЕ окно
        var key = [bML, bMT, mShiftX, pws, phs, vw, vh].map(Math.round).join(',');
        if (key === lastKey) return;
        lastKey = key;

        var x = mL + mw + gap;
        if (x + pws > vw - mg) {                                           // справа нет места — слева
            var xl = mL - gap - pws;
            x = xl >= mg ? xl : Math.max(mg, vw - mg - pws);
        }
        var y = mT;
        if (y + phs > vh - mg) y = vh - mg - phs;
        if (y < mg) y = mg;

        setXform(ps, Math.round((x - bPL) / sc * 10) / 10, Math.round((y - bPT) / sc * 10) / 10, pScale);
        if (!placed) { placed = true; pr.style.visibility = ''; }
    }

    // вернуть основное окно на место (когда окно причин закрыли)
    function resetMainShift() {
        try {
            var ms = (mainIdx !== null) ? surfaceOf(rootOfIdx(mainIdx)) : null;
            if (ms && (mShiftX || mShiftY)) setShift(ms, 0, 0);
        } catch (e) {}
        mShiftX = 0; mShiftY = 0; pScale = 1; layoutKey = '';
    }

    // ── Стили списка причин (/blist и /fwarn) ──
    // Движок интерфейса игры не умеет обычный текстовый поток: <br>, <span> и display:block у него встают В ОДИН РЯД.
    // Поэтому каждый абзац — отдельный блок в колонке (flex-direction:column), а все ширины заданы явно.
    function injectFwCss() {
        if (document.getElementById('fsin-fw-css')) return;
        var st = document.createElement('style');
        st.id = 'fsin-fw-css';
        st.textContent =
            '.fsin-fw.dialog-surface,.fsin-fw .dialog-surface{box-sizing:border-box !important;width:86.7vh !important;min-width:0 !important;max-width:86.7vh !important}' +
            '.fsin-fw .dialog__header,.fsin-fw .dialog__body,.fsin-fw .dialog__actions{width:82vh !important}' +
            '.fsin-fw .window-list__container{width:82vh !important;min-width:0 !important;max-width:82vh !important;max-height:56vh !important}' +
            '.fsin-fw .window-table{display:flex;flex-direction:column;width:80vh !important;min-width:0 !important}' +
            '.fsin-fw .window-table__items{display:flex;flex-direction:column;width:80vh}' +
            '.fsin-fw .window-table__head,.fsin-fw .window-table__item{display:flex;flex-direction:row;flex-shrink:0;width:80vh;box-sizing:border-box}' +
            '.fsin-fw .window-table__item{height:auto !important;min-height:4.26vh;padding-top:0.5vh;padding-bottom:0.5vh}' +
            '.fsin-fw .window-table__col{display:flex;flex-direction:column !important;justify-content:center;align-items:stretch;flex-grow:0 !important;flex-shrink:0 !important;height:auto !important;min-width:0;box-sizing:border-box;padding-top:0.4vh;padding-bottom:0.4vh}' +
            '.fsin-fw .window-table__col:nth-child(1){flex-basis:9vh !important;width:9vh !important}' +
            '.fsin-fw .window-table__col:nth-child(2){flex-basis:47vh !important;width:47vh !important}' +
            '.fsin-fw .window-table__col:nth-child(3){flex-basis:22vh !important;width:22vh !important}' +
            '.fsin-fw .fw-lines{display:flex;flex-direction:column;width:100%}' +
            '.fsin-fw .fw-line{display:flex;width:100%;white-space:normal;word-break:break-word;line-height:1.3}' +
            '.fsin-fw .fsin-search{display:flex;width:80vh;margin:0 0 1.1vh 0}' +
            '.fsin-fw .fsin-search .input-field{width:80vh;margin:0}';
        document.head.appendChild(st);
    }

    // ── Текст ячеек: строим блоки сами (без HTML-разметки в строке диалога) ──
    function fillCell(cell, key, lines) {
        if (cell.firstChild && cell.firstChild.__fwKey === key) return;      // уже нарисовано
        var box = document.createElement('div');
        box.className = 'fw-lines';
        box.__fwKey = key;
        lines.forEach(function (l) {
            var el = document.createElement('div');
            el.className = 'fw-line';
            el.textContent = l.t;
            if (l.color) el.style.color = l.color;
            if (l.size) el.style.fontSize = l.size;
            box.appendChild(el);
        });
        cell.textContent = '';
        cell.appendChild(box);
    }
    // Что показывать в строке: у /fwarn всё уже разобрано из euss.json,
    // у /blist полный текст пункта берётся из INFO (первая строка — белым, пояснения под ней — приглушённо).
    function rowView(r) {
        if (!r || fw) return r;
        var lines = String(INFO[r.code] != null ? INFO[r.code] : r.text).replace(/<n>|<t>/gi, ' ')
                        .split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        return {
            code: r.code, tag: '', main: lines.slice(0, 1), extra: lines.slice(1), term: r.term, bad: false,
            hay: fwNorm(r.code + ' ' + r.text + ' ' + lines.join(' ') + ' ' + r.term)
        };
    }
    function paintRows(rows) {
        for (var i = 0; i < rows.length; i++) {
            var r = rowView(list()[i]), cells = rows[i].children;
            if (!r || cells.length < 3) continue;
            var key = r.code + '@' + (fw ? fwLoadedAt : 'bl');
            fillCell(cells[0], key, [{ t: r.code }].concat(r.tag ? [{ t: r.tag, color: FW_DIM, size: '1.1vh' }] : []));
            fillCell(cells[1], key, r.main.map(function (t) { return { t: t }; })
                                     .concat(r.extra.map(function (t) { return { t: t, color: FW_DIM }; })));
            fillCell(cells[2], key, [{ t: r.term, color: '#' + (fw ? (r.bad ? FW_BAD_COLOR : FW_TERM_COLOR) : TERM_COLOR) }]);
        }
    }

    // ── Поиск над списком: то же поле ввода, что в игре (клон родного .input-field из основного диалога) ──
    function ensureSearch() {
        var pr = pickerIdx === null ? null : rootOfIdx(pickerIdx);
        if (!pr || !pr.querySelector) return;
        if (!pr.__fsinSearch) {
            var cont = pr.querySelector('.window-list__container');
            if (!cont || !cont.parentNode) return;
            pr.__fsinSearch = buildSearch(cont);
        }
        var rows = pr.querySelectorAll('.window-table__item');
        paintRows(rows);
        var key = fwQuery + '|' + rows.length + '|' + list().length;
        if (key !== fwFilterKey) { fwFilterKey = key; applyFilter(rows); }
    }
    // Копия только внешнего вида (теги, классы, стили) — НОВЫМИ элементами. cloneNode родного поля не используем:
    // в игре набранное в таком клоне попадало и в поле основного диалога.
    function copyLook(src) {
        var el = document.createElement(src.tagName.toLowerCase()), i;
        for (i = 0; i < src.attributes.length; i++) {
            var a = src.attributes[i];
            if (a.name !== 'id' && a.name !== 'value' && a.name !== 'autofocus') el.setAttribute(a.name, a.value);
        }
        for (i = 0; i < src.children.length; i++) el.appendChild(copyLook(src.children[i]));
        return el;
    }
    var searchInput = null, heldValue = null;     // что было в основном поле, когда курсор перешёл в поиск
    function holdMain() {
        if (!searchInput || heldValue === null || document.activeElement !== searchInput) return;
        var mi = mainInput();
        if (mi && mi !== searchInput && mi.value !== heldValue) { setNative(mi, heldValue); fire(mi, 'input'); }
    }
    function buildSearch(cont) {
        var tpl = null, mi = mainInput();
        for (var n = mi; n && n.nodeType === 1; n = n.parentNode) if (n.classList && n.classList.contains('input-field')) { tpl = n; break; }
        var field;
        if (tpl) field = copyLook(tpl);
        else {
            field = document.createElement('div');
            field.className = 'input-field size-type-s hoverable';
            field.innerHTML = '<input type="text"><div class="input-field__placeholder"></div>';
        }
        ['focused', 'failure', 'left-icon', 'right-one-icon', 'right-two-icons'].forEach(function (c) { field.classList.remove(c); });
        [].slice.call(field.querySelectorAll('.input-field__fast-enter-hint,.input-field__icon,.input-field__right-icon-wrapper > *')).forEach(function (x) { x.parentNode.removeChild(x); });
        var input = field.querySelector('input');
        if (!input) return null;
        input.value = ''; input.type = 'text';
        input.removeAttribute('maxlength');
        input.setAttribute('autocomplete', 'off'); input.setAttribute('spellcheck', 'false');
        var ph = field.querySelector('.input-field__placeholder');
        if (!ph) { ph = document.createElement('div'); ph.className = 'input-field__placeholder'; input.parentNode.insertBefore(ph, input.nextSibling); }
        ph.textContent = fw ? FW_SEARCH_PH : SEARCH_PH;
        ph.style.display = '';

        searchInput = input; heldValue = null;
        input.addEventListener('input', function (e) {
            e.stopPropagation();
            fwQuery = input.value;
            ph.style.display = input.value ? 'none' : '';
            holdMain();
        });
        input.addEventListener('focus', function () {
            field.classList.add('focused');
            var mi = mainInput();
            heldValue = mi ? mi.value : null;
            if (mi) try { mi.blur(); } catch (e) {}
        });
        input.addEventListener('blur', function () { field.classList.remove('focused'); });
        // Клавиши поля поиска не должны доходить до диалогов: Enter нажал бы «Далее» основного окна и отправил /fwarn,
        // стрелки двигали бы выбор в списке. Esc: сначала очищает поиск, с пустым полем закрывает окна как обычно.
        ['keydown', 'keyup', 'keypress'].forEach(function (type) {
            input.addEventListener(type, function (e) {
                var k = e.keyCode;
                if (k === 27) {
                    if (!input.value) return;
                    if (type === 'keydown') { input.value = ''; fwQuery = ''; ph.style.display = ''; }
                    e.stopPropagation(); e.preventDefault();
                    return;
                }
                e.stopPropagation();
                if (type === 'keydown' && k === 13) { e.preventDefault(); try { input.blur(); } catch (e1) {} }
            });
        });
        // клик по рамке поля (не по самому <input>) тоже ставит курсор — mousedown у окна иначе гасится
        field.addEventListener('mousedown', function (e) {
            if (e.target === input) return;
            e.preventDefault(); e.stopPropagation();
            try { input.focus(); } catch (e2) {}
        });

        var wrap = document.createElement('div');
        wrap.className = 'fsin-search';
        wrap.appendChild(field);
        cont.parentNode.insertBefore(wrap, cont);
        return wrap;
    }
    // Токены запроса: «2.1» — именно пункт 2.1 (и 2.1.x), другие слова — подстрока в тексте / наказании / названии главы
    function matchRow(r, toks) {
        for (var i = 0; i < toks.length; i++) {
            var t = toks[i];
            if (/^\d+(\.\d+)*$/.test(t)) {
                if (r.code === t || r.code.indexOf(t + '.') === 0) continue;
                if (new RegExp('(^|[^0-9.])' + t.replace(/\./g, '\\.') + '([^0-9.]|$)').test(r.hay)) continue;
                return false;
            }
            if (r.hay.indexOf(t) < 0) return false;
        }
        return true;
    }
    function applyFilter(rows) {
        var q = fwNorm(fwQuery), toks = q ? q.split(' ') : [], shown = 0;
        for (var i = 0; i < rows.length; i++) {
            var r = rowView(list()[i]), ok = !r || !toks.length || matchRow(r, toks);
            var want = ok ? '' : 'none';
            if (rows[i].style.display !== want) rows[i].style.display = want;
            if (ok) shown++;
        }
        fwShown = shown;
    }

    function loop() {
        raf = 0;
        if (pickerIdx === null) return;
        try { if (mode === 'reasons') { ensureSearch(); holdMain(); } } catch (e0) { log('search:', e0 && e0.message); }
        try { place(); } catch (e) { log('place:', e && e.message); }
        try { syncEnabled(); } catch (e1) { log('sync:', e1 && e1.message); }
        raf = window.requestAnimationFrame(loop);
    }

    // Мышь по окну причин не должна забирать фокус у поля основного диалога;
    // клик по строке = отметить/снять (множественный выбор), родной одиночный выбор списка не пропускаем
    function bindPicker(root) {
        root.__fsinBound = true;
        root.setAttribute('data-fsin-picker', '1');
        // Каждый диалог лежит в своём слое .interface--dialog на весь экран: слой бокового окна накрывал основное,
        // и его кнопки не нажимались. Мышь ловит только само окно, пустое место слоя пропускает клики дальше.
        root.style.pointerEvents = 'none';
        var surface = surfaceOf(root);
        if (surface && surface !== root) surface.style.pointerEvents = 'auto';
        if (mode === 'reasons') { injectFwCss(); root.classList.add('fsin-fw'); }
        root.addEventListener('mousedown', function (e) {
            var t = e.target;
            if (t && t.tagName === 'INPUT') return;
            e.preventDefault();
        });
        root.addEventListener('click', function (e) {
            var n = e.target;
            while (n && n !== root && !(n.classList && n.classList.contains('window-table__item'))) n = n.parentNode;
            if (!n || n === root) return;
            e.stopPropagation();                                           // родной selectItem: одна строка, а второй клик по ней = «открыть»
            e.preventDefault();
            var rows = root.querySelectorAll('.window-table__item');
            for (var i = 0; i < rows.length; i++) {
                if (rows[i] === n) { toggle(i); break; }
            }
        }, true);
    }

    // ── Открыть / закрыть окно причин ─────────────────────────────────────────
    function clean(s) { return String(s).replace(/<n>|<t>/gi, ' '); }

    function reasonByCode(code) {
        for (var i = 0; i < REASONS.length; i++) if (REASONS[i].code === code) return REASONS[i];
        return null;
    }

    // Перенос длинных строк по словам: \n — новая строка, пустая строка остаётся пустой
    function wrapText(text, width) {
        var out = [];
        String(text).split('\n').forEach(function (par) {
            par = par.replace(/^\s+|\s+$/g, '');
            if (!par) { out.push(''); return; }
            var line = '';
            par.split(/\s+/).forEach(function (w) {
                if (line && (line + ' ' + w).length > width) { out.push(line); line = w; }
                else line = line ? line + ' ' + w : w;
            });
            if (line) out.push(line);
        });
        return out;
    }

    // Строки окна информации: «Срок: …» жёлтым + текст пункта из INFO (если пунктов несколько — блок на каждый)
    function infoRows(codes) {
        var rows = [], multi = codes.length > 1;
        codes.forEach(function (code, n) {
            var r = reasonByCode(code);
            var term = r && r.term ? clean(r.term) : '';
            var head = multi ? code + (term ? ' — срок: ' + term : '') : (term ? 'Срок: ' + term : '');
            var txt = INFO[code] != null ? INFO[code] : (r ? r.text : '');
            var lines = wrapText(String(txt).replace(/<n>|<t>/gi, ' '), INFO_WRAP);
            if (n > 0) rows.push('');
            if (head) { rows.push((TERM_COLOR ? '{' + TERM_COLOR + '}' : '') + head); if (lines.length) rows.push(''); }
            lines.forEach(function (l) { rows.push(l ? '{FFFFFF}' + l : ''); });
        });
        return rows;
    }

    function openPicker(m, kind) {
        var A = app();
        kind = kind || 'reasons';
        if (pickerIdx !== null || !A || typeof A.addDialogInQueue !== 'function') return false;
        fw = dialogIdOf(m) === FW_ID;
        try {
            var params, rows;
            if (kind === 'info') {
                var codes = pendingCodes.slice(), multi = codes.length > 1;
                var rr = reasonByCode(codes[0]);
                params = '[' + PICKER_ID + ',0,' + JSON.stringify((multi ? 'Пункты ' : 'Пункт ') + codes.join(REASON_SEP)) + ',' +
                         JSON.stringify(multi ? 'Выбрано пунктов: ' + codes.length : (rr ? clean(rr.text) : '')) + ',' + JSON.stringify(INFO_BTN) + ',\"\",0,0]';   // 0 = text, одна кнопка
                rows = infoRows(codes).join('<n>');
            } else {
                params = '[' + PICKER_ID + ',4,' + JSON.stringify(TITLE) + ',' + JSON.stringify(fw ? FW_SUB_OFF : (SUBTITLE ? SUBTITLE_OFF : '')) + ',' +
                         JSON.stringify(BTN_PICK) + ',' + JSON.stringify(BTN_CLOSE) + ',0,0]';   // 4 = list_title (шапка + колонки)
                var rowsArr = [(fw ? FW_HEADS : HEADS).map(clean).join('<t>')];
                list().forEach(function (r) {
                    rowsArr.push([clean(r.code), '…', '…'].join('<t>'));          // текст дорисовывает paintRows()
                });
                rows = rowsArr.join('<n>');
            }
            A.addDialogInQueue(params, rows, true);                  // priority=true → основной диалог не закрывается
            var idx = A.dialogIdx - 1;
            var q = A.dialogsQueue;
            if (q.length > 1 && qid(q[0]) === idx) q.push(q.shift());   // голова очереди остаётся у основного диалога
            pickerIdx = idx;
            mode = kind;
            mainIdx = m;
            lastValue = null; lastNick = ''; lastKey = ''; layoutKey = ''; shiftX = 0; shiftY = 0; mShiftX = 0; mShiftY = 0; pScale = 1; placed = false;
            picked = {}; limitUntil = 0;
            fwQuery = ''; fwShown = 0; fwFilterKey = '';
            openedAt = Date.now();
            ensureSlice();
            if (typeof A.$forceUpdate === 'function') A.$forceUpdate();
            if (!raf) raf = window.requestAnimationFrame(loop);
            log((kind === 'info' ? 'окно информации о пунктах ' + pendingCodes.join(', ') : 'окно причин') + ' открыто (Window' + idx + ' рядом с Window' + m + ')');
            return true;
        } catch (e) {
            log('не удалось открыть:', e && e.message);
            pickerIdx = null;
            restoreSlice();
            return false;
        }
    }

    function closePicker(dismiss) {
        if (pickerIdx === null) return;
        var idx = pickerIdx, A = app(), name = 'Window' + idx;
        if (dismiss) dismissedMain = mainIdx;                          // для этого диалога больше не открываем
        resetMainShift();                                              // основное окно — на прежнее место
        pickerIdx = null;
        closedTs = Date.now();
        if (raf) { try { window.cancelAnimationFrame(raf); } catch (e) {} raf = 0; }
        try {
            if (A) {
                var q = A.dialogsQueue;
                if (q) for (var i = q.length - 1; i >= 0; i--) if (qid(q[i]) === idx) q.splice(i, 1);
                restoreSlice();
                if (A.components) delete A.components[name];
                if (typeof A.$forceUpdate === 'function') A.$forceUpdate();
            }
        } catch (e2) {}
        setTimeout(function () {
            try { window.setCursorStatus(name, false); } catch (e) {}
            try {
                var q2 = window.App && window.App.dialogsQueue;
                if (q2 && !q2.length) window.getInterface('Hud').isShowRadar = false;
            } catch (e) {}
        }, 200);
        log('окно причин закрыто');
    }

    // Опрос: открыть, когда появился основной диалог; закрыть, когда он пропал
    function check() {
        var A = app();
        if (!A || !Array.isArray(A.dialogsQueue)) return;
        var m = findMain();                                        // шаг 1: ник и причина
        var m2 = m === null ? findStep2() : null;                  // шаг 2: срок
        if (m !== null) { var sid = dialogIdOf(m); if (sid !== null && !isNaN(sid) && sid !== FW_ID) step1Id = sid; }
        if (pickerIdx !== null) {
            if (!queueHas(pickerIdx)) {                            // очередь очистили (clearAllDialogs) — сброс
                pickerIdx = null; mainIdx = null; restoreSlice();
                if (raf) { try { window.cancelAnimationFrame(raf); } catch (e) {} raf = 0; }
                return;
            }
            var cur = mode === 'info' ? m2 : m;
            if (cur === null) { closePicker(false); return; }
            mainIdx = cur;
            if (mode === 'info') pendingTs = Date.now();           // шаг 2 ещё открыт — пункт помним
            ensureSlice();                                         // массив очереди мог быть заменён
            // страховка: если за 1.5 с окно так и не нарисовалось — убираем, чтобы не оставлять «призрак» в очереди
            if (!placed && Date.now() - openedAt > 1500 && !surfaceOf(rootOfIdx(pickerIdx))) {
                log('окно не отрисовалось (slice не сработал?) — закрываю');
                closePicker(true);
            }
            return;
        }
        if (m !== null) {
            if (dialogIdOf(m) === FW_ID) {                           // /fwarn: ждём, пока подтянется ЕУСС с GitHub
                if (!FW_REASONS.length) { if (fwState !== 'loading' && fwState !== 'fail') fwLoad(true); return; }
                fwLoad(false);
            }
            if (m !== dismissedMain) openPicker(m, 'reasons');
            return;
        }
        if (m2 === null) {
            dismissedMain = null;
            if (pendingCodes.length && Date.now() - pendingTs > INFO_TTL) pendingCodes = [];
            return;
        }
        // шаг 2 открыт: показываем информацию о пункте, выбранном на шаге 1
        if (pendingCodes.length && m2 !== dismissedMain) openPicker(m2, 'info');
    }
    setInterval(check, 250);

    // ── Какие пункты выбраны на шаге 1: разбираем отправленный текст «ник, 1.3, 2.5 Правила ЧС» ──
    function codesFrom(str) {
        var out = [], re = /\d+(?:\.\d+)+/g, m;
        while ((m = re.exec(String(str == null ? '' : str)))) {
            if (reasonByCode(m[0]) && out.indexOf(m[0]) < 0) out.push(m[0]);
        }
        return out;
    }
    function noteStep1(text) {
        text = String(text == null ? '' : text);
        var c = text.indexOf(',');                                        // после ника
        pendingCodes = c === -1 ? [] : codesFrom(text.slice(c + 1));
        pendingTs = Date.now();
        log('шаг 1 отправлен, пункты: ' + (pendingCodes.join(', ') || 'не распознаны'));
    }

    // ── Перехват ответов диалогов ─────────────────────────────────────────────
    var _prevSend = window.sendClientEvent;
    if (typeof _prevSend === 'function') {
        var wrappedSend = function () {
            try {
                if (arguments[1] === 'OnDialogResponse') {
                    if (parseInt(arguments[2], 10) === PICKER_ID) {
                        var btn = parseInt(arguments[3], 10);
                        if (mode === 'info') {                         // окно информации: любая кнопка / ESC = закрыть
                            ignoreClose = 'close';
                            dismissedMain = mainIdx;
                        } else if (btn === 1) {                        // «Выбрать»: просто вписать отмеченное ещё раз (индекс родной строки не нужен)
                            var viaEnter = (Date.now() - enterTs) < ENTER_GUARD_MS;
                            if (!viaEnter) applySelection(false);
                            ignoreClose = (CLOSE_AFTER_PICK && !viaEnter) ? 'close' : 'keep';
                        } else {                                       // «Закрыть» / ESC
                            ignoreClose = 'close';
                            dismissedMain = mainIdx;
                        }
                        setTimeout(function () { ignoreClose = null; }, 0);
                        return;                                        // серверу ответ окна причин не нужен
                    }
                    if (parseInt(arguments[2], 10) === FW_ID) {        // /fwarn: серверу этот ID не шлём
                        if (pickerIdx !== null) closePicker(false);
                        if (parseInt(arguments[3], 10) === 1) submitFwarn(arguments[5]);
                        return;
                    }
                    if (step1Id !== null && parseInt(arguments[2], 10) === step1Id && parseInt(arguments[3], 10) === 1) noteStep1(arguments[5]);
                    if (pickerIdx !== null) closePicker(false);        // ответил основной диалог — боковое окно больше не нужно
                }
            } catch (e) { log('sendClientEvent:', e && e.message); }
            return _prevSend.apply(this, arguments);
        };
        window.sendClientEvent = wrappedSend;
        try { sendClientEvent = wrappedSend; } catch (e) {}
    }

    // Окно причин зовёт closeLastDialog() ПОСЛЕ своего ответа — он убрал бы голову очереди (основной диалог).
    var _prevCloseLast = window.closeLastDialog;
    if (typeof _prevCloseLast === 'function') {
        window.closeLastDialog = function () {
            if (ignoreClose) {
                var how = ignoreClose;
                ignoreClose = null;
                if (how === 'close') closePicker(false);               // закрыть только окно причин
                return;                                                // 'keep' — окно остаётся, основной не трогаем
            }
            if (pickerIdx !== null || Date.now() - closedTs < 150) {
                var q0 = window.App && window.App.dialogsQueue;
                if (!q0 || !q0.length) return;                         // ESC: первое окно уже всё закрыло, второе зовёт по пустой очереди
            }
            var res = _prevCloseLast.apply(this, arguments);
            if (pickerIdx !== null) {                                  // основной закрыт, окно причин осталось одно
                var q = window.App && window.App.dialogsQueue, rest = 0;
                if (q) for (var i = 0; i < q.length; i++) if (qid(q[i]) !== pickerIdx) rest++;
                if (!rest) closePicker(false);
            }
            return res;
        };
    }

    // Enter: горячая клавиша «Выбрать» во втором окне сработает вместе с «Далее» основного — это не выбор
    function onKey(e) { if (e && (e.keyCode === 13 || e.key === 'Enter')) enterTs = Date.now(); }
    try { window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true); } catch (e) {}

    // Новый диалог появился — не ждём опроса
    var _prevAdd = window.addDialogInQueue;
    if (typeof _prevAdd === 'function') {
        window.addDialogInQueue = function () {
            var res = _prevAdd.apply(this, arguments);
            setTimeout(check, 30);
            return res;
        };
    }

    // ── /fwarn: открыть диалог и отправить команду ───────────────────────────
    function openFwarn(error) {
        if (findFwarn() !== null) return;
        if (fwState === 'fail') fwState = 'idle';                    // прошлая попытка не удалась — пробуем снова
        fwLoad(false);
        var body = (error ? '{FF6347}' + error + '<n><n>' : '') + FW_BODY;
        window.addDialogInQueue('[' + FW_ID + ',1,' + JSON.stringify(FW_TITLE) + ',"",' +
            JSON.stringify(FW_BTN_OK) + ',' + JSON.stringify(FW_BTN_NO) + ',0,0]', body, 0);
    }
    function submitFwarn(text) {
        var m = /^\s*([^\s,]+)[\s,]+([\s\S]*\S)\s*$/.exec(String(text == null ? '' : text));   // ник/ID + причина
        if (!m) { setTimeout(function () { openFwarn('Нужно указать и игрока, и причину!'); }, 200); return; }
        var cmd = '/fwarn ' + m[1] + ' ' + m[2].slice(0, FW_MAX);
        setTimeout(function () {
            if (typeof window.sendChatInput === 'function') window.sendChatInput(cmd);
            else window.engine.trigger('SendChatInput', cmd);
        }, 100);
    }

    // ── API и команда /hint ───────────────────────────────────────────────────
    function show() {
        var m = findMain(), kind = 'reasons';
        if (m === null && pendingCodes.length) { m = findStep2(); kind = 'info'; }
        if (m === null) { log('нет подходящего диалога (/blist → «Добавить игрока в список»)'); return false; }
        dismissedMain = null;
        if (pickerIdx !== null) closePicker(false);
        return openPicker(m, kind);
    }

    window.fsinReasons = {
        show: show,
        hide: function () { closePicker(true); },
        toggle: function () { return pickerIdx !== null ? (closePicker(true), false) : show(); },
        set: function (list) {
            if (!Array.isArray(list) || !list.length) return;
            REASONS = list.map(function (x) {
                return { code: String(x.code), text: String(x.text), term: x.term == null ? '' : String(x.term) };
            });
            if (pickerIdx !== null) { var m = mainIdx, k = mode; closePicker(false); if (m !== null) openPicker(m, k); }
        },
        // текст информации о пункте: fsinReasons.setInfo('2.1', 'Свой текст\nвторая строка')
        setInfo: function (code, text) { INFO[String(code)] = String(text); },
        info: function (code) {
            pendingCodes = [].concat(code).map(String).filter(function (c) { return !!reasonByCode(c); });
            pendingTs = Date.now();
            return pendingCodes.length ? show() : false;
        }
    };

    var eng = window.engine;
    if (eng && eng.trigger) {
        var _orig = eng.trigger.bind(eng);
        eng.trigger = function (name) {
            if (name === 'SendChatInput') {
                var msg = ((arguments[1]) || '').trim();
                if (/^\/fwarn$/i.test(msg)) {                     // только без аргументов; «/fwarn 15 причина» идёт на сервер
                    setTimeout(openFwarn, 150);                   // пауза, чтобы Enter из чата не нажал «Выдать»
                    return;
                }
                if (/^\/hint(\s|$)/i.test(msg)) {
                    var arg = msg.slice(5).trim();
                    if (/^(off|hide|close)$/i.test(arg)) window.fsinReasons.hide();
                    else window.fsinReasons.toggle();
                    return;
                }
            }
            return _orig.apply(eng, arguments);
        };
    }

    setTimeout(function () { fwLoad(true); }, 3000);                // прогрев: к первому /fwarn ЕУСС уже скачан
    log('Окно причин (настоящий второй Window) готово | /hint — открыть/закрыть вручную');
})();
// ==================== END ПРИЧИНЫ СПРАВА ====================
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
