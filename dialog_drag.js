// ══════════════════════════════════════════════════════════════════
//  dialog_drag.js — перетаскивание нативных диалогов Hassle Unreal
//  (диалог АХК «МВД / АНК by konstt» и любые окна на Dialog:
//  Window.js, text-window и т.п.). Тащить за шапку (.dialog__header).
//
//  Без import, без Pointer Events (в Gameface их может не быть) —
//  только mouse + touch. Повторный запуск игнорируется.
//  Вставить в конец LoadAhk.js / LoadFsin.js / LoadPravo.js / LoadFsb.js
//  или грузить отдельным файлом. Окно законов (.zkm) не трогаем —
//  у него свой drag в zkm.js.
//
//  Сдвиг делаем через left/top (корень диалога position:relative),
//  а не через transform — чтобы не ломать анимацию modal-scale.
// ══════════════════════════════════════════════════════════════════
(function () {
    if (window.__ahkDialogDrag) return;
    window.__ahkDialogDrag = true;

    var SAVED = window.__ahkDialogPos = window.__ahkDialogPos || {};
    function clamp(v, a, b) { return Math.max(a, Math.min(v, b)); }
    function inZkm(el) {
        for (var n = el; n; n = n.parentNode) {
            if (n.classList && n.classList.contains('zkm')) return true;
        }
        return false;
    }

    function attach(surface) {
        if (surface.__ddAttached || inZkm(surface)) return;
        var head = surface.querySelector('.dialog__header') || surface.querySelector('.dialog-title');
        if (!head) return;                        // шапка ещё не отрисована — подхватим при след. скане
        surface.__ddAttached = true;

        var key = (head.textContent || '').replace(/^\s+|\s+$/g, '').slice(0, 40) || 'dialog';
        var offX = 0, offY = 0, sx = 0, sy = 0, baseX = 0, baseY = 0;
        var minDx = 0, maxDx = 0, minDy = 0, maxDy = 0;
        var dragging = false, raf = 0, nx = 0, ny = 0;

        function apply() { surface.style.left = offX + 'px'; surface.style.top = offY + 'px'; }

        if (SAVED[key]) {
            offX = SAVED[key].x; offY = SAVED[key].y; apply();
            var r0 = surface.getBoundingClientRect();
            if (r0.left < 0) offX -= r0.left;
            if (r0.top < 0) offY -= r0.top;
            if (r0.right > window.innerWidth) offX -= (r0.right - window.innerWidth);
            if (r0.bottom > window.innerHeight) offY -= (r0.bottom - window.innerHeight);
            apply();
        }

        head.style.cursor = 'grab';

        function start(x, y, target) {
            var t = target;
            while (t && t !== head) {
                var tg = t.tagName;
                if (tg === 'BUTTON' || tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT' || tg === 'A') return false;
                t = t.parentNode;
            }
            dragging = true;
            sx = x; sy = y; baseX = offX; baseY = offY; nx = offX; ny = offY;
            var r = surface.getBoundingClientRect();
            minDx = -r.left;  maxDx = window.innerWidth - r.right;
            minDy = -r.top;   maxDy = window.innerHeight - r.bottom;
            head.style.cursor = 'grabbing';
            return true;
        }
        function move(x, y) {
            if (!dragging) return;
            nx = baseX + clamp(x - sx, minDx, maxDx);
            ny = baseY + clamp(y - sy, minDy, maxDy);
            if (!raf) raf = requestAnimationFrame(function () { raf = 0; offX = nx; offY = ny; apply(); });
        }
        function end() {
            if (!dragging) return;
            dragging = false;
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            offX = nx; offY = ny; apply();
            head.style.cursor = 'grab';
            SAVED[key] = { x: offX, y: offY };
        }

        // мышь
        head.addEventListener('mousedown', function (e) {
            if (e.button !== undefined && e.button !== 0) return;
            if (start(e.clientX, e.clientY, e.target)) e.preventDefault();
        });
        document.addEventListener('mousemove', function (e) { move(e.clientX, e.clientY); });
        document.addEventListener('mouseup', end);

        // касание (телефон)
        head.addEventListener('touchstart', function (e) {
            var t = e.touches && e.touches[0]; if (!t) return;
            start(t.clientX, t.clientY, e.target);
        });
        document.addEventListener('touchmove', function (e) {
            if (!dragging) return;
            var t = e.touches && e.touches[0]; if (!t) return;
            move(t.clientX, t.clientY);
        });
        document.addEventListener('touchend', end);
        document.addEventListener('touchcancel', end);
    }

    function scan() {
        var list = document.querySelectorAll('.dialog-surface');
        for (var i = 0; i < list.length; i++) attach(list[i]);
    }

    // MutationObserver + страховочный опрос (на случай, если в клиенте его нет)
    try {
        if (typeof MutationObserver !== 'undefined') {
            var t = 0;
            new MutationObserver(function () { if (!t) t = setTimeout(function () { t = 0; scan(); }, 50); })
                .observe(document.documentElement, { childList: true, subtree: true });
        }
    } catch (e) {}
    setInterval(scan, 700);
    scan();
})();
