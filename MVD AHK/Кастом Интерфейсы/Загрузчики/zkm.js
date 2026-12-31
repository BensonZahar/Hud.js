// zkm.js — загрузчик LawsHelper МВД. Префетч JS и CSS из window.__prefetch_zkm_*
//
// Загрузчик резолвит зависимости компонента из модульной системы игры
// и инжектирует их в eval-контекст через window.__zkm_rt.
// Это нужно потому что компонент на GitHub — ES-модуль с imports, которые
// loader стрипает перед eval. Без инжекции ModalComponent и Vue-функции
// (renderList, createVNode, …) были бы undefined → Invalid array length.
// Замечание: loader импортирует renderList как 'i' (текущий index.js), тогда
// как компонент пишет 'h as renderList' — инжекция исправляет это расхождение.
import{r as resolveComponent,o as openBlock,c as createElementBlock,b as createVNode,a as createBaseVNode,F as Fragment,q as renderList,n as normalizeClass,e as createTextVNode,t as toDisplayString,f as createCommentVNode,w as withCtx,T as Transition,_ as _export_sfc}from"./index.js";
import{M as ModalComponent,a as _modalA,b as _modalB}from"./Modal.js";
// Radmir: a = типы окна, b = цвета. Hassle Unreal: экспорт наоборот (a = цвета, b = типы).
// Определяем по содержимому, чтобы работало на обоих клиентах.
const MODAL_TYPES=("NO_OVERLAY" in _modalA)?_modalA:_modalB;
const MODAL_COLOR_TYPES=("ORANGE" in _modalA)?_modalA:_modalB;

const _GH_BASE = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/MVD%20AHK/' + encodeURIComponent('Кастом Интерфейсы') + '/';

function _ghAlt(u) { var i = u.indexOf('/main/'); return i < 0 ? u : u.slice(0, i + 6) + u.slice(i + 6).replace(/%/g, '%25'); }
// Radmir (CEF): путь как есть (%20). Unreal (Gameface): раскодирует путь один раз -> нужен %2520. Пробуем оба.
function _xhrGet(url, attempt, v) {
    v = v || 0;
    return new Promise(function(resolve, reject) {
        var idx = (((window.__ghEncVariant | 0) + v) % 2);
        var xhr = new XMLHttpRequest();
        xhr.open('GET', (idx ? _ghAlt(url) : url) + '?_=' + Date.now(), true);
        xhr.onload = function() {
            if (xhr.status >= 200 && xhr.status < 300) { window.__ghEncVariant = idx; resolve(xhr.responseText); }
            else if (v < 1) _xhrGet(url, attempt, v + 1).then(resolve, reject);
            else if (attempt < 8) setTimeout(function() { _xhrGet(url, attempt+1, 0).then(resolve, reject); }, Math.min(1000*Math.pow(2, attempt), 16000));
            else reject(new Error('HTTP ' + xhr.status));
        };
        xhr.onerror = function() {
            if (attempt < 8) setTimeout(function() { _xhrGet(url, attempt+1, 0).then(resolve, reject); }, Math.min(1000*Math.pow(2, attempt), 16000));
            else reject(new Error('Network'));
        };
        xhr.send();
    });
}

// JS — критичен
let _text = window.__prefetch_zkm_js;
if (!_text) {
    if (window.__prefetch_promise) { await window.__prefetch_promise; _text = window.__prefetch_zkm_js; }
    if (!_text) { console.warn('[zkm] XHR JS самому'); _text = await _xhrGet(_GH_BASE + 'zkm.js', 0); }
} else { console.log('[zkm] ✅ JS из префетча'); }

// CSS — опционален
let _cssText = window.__prefetch_zkm_css;
if (!_cssText && !window.__prefetch_zkm_css_failed) {
    if (window.__prefetch_promise) { await window.__prefetch_promise; _cssText = window.__prefetch_zkm_css; }
    if (!_cssText) {
        try { _cssText = await _xhrGet(_GH_BASE + 'zkm.css', 0); }
        catch (e) { console.warn('[zkm] CSS не загрузился:', e.message); }
    }
}

if (_cssText && !document.getElementById('zkm-style-remote')) {
    var s = document.createElement('style'); s.id = 'zkm-style-remote'; s.textContent = _cssText;
    document.head.appendChild(s);
}

// Данные законов (7 файлов: koap/uk/proc/kto/euss/euvs/zot; на сервере 12 ещё gostayna/terror/kontrol/neprik/ierarhiya) — опциональны
// для этого модуля, но нужны компоненту LawsHelper. Не блокируют загрузку/eval
// основного JS: компонент сам подождёт этот промис (window.__prefetch_zkm_lawdocs_promise)
// в фоне, когда откроет окно. Путь другой — это отдельный репозиторий "Законы AHK",
// подпапка выбирается по номеру текущего сервера игрока (12, 13, ...).
function _getServerId() {
    try {
        var id = window.App && window.App.$store &&
                 window.App.$store.getters['player/serverId'];
        id = parseInt(id, 10);
        return Number.isFinite(id) && id > 0 ? id : 12; // фолбэк на 12, если ещё не определён
    } catch (e) {
        return 12;
    }
}

var _SERVER_ID = _getServerId();
var _GH_BASE_LAWS = 'https://raw.githubusercontent.com/BensonZahar/Hud.js/main/' +
    encodeURIComponent('Законы AHK') + '/' + _SERVER_ID + '/';
var _LAW_DOC_FILES = ['koap', 'uk', 'proc', 'kto', 'euss', 'euvs', 'zot'];
// Сервер 6: свой набор законов
if (_SERVER_ID === 6) _LAW_DOC_FILES = ['koap', 'uk', 'proc', 'zot', 'neprik', 'mvd', 'etika'];
// Новые законы (гостайна, терроризм, проверки, неприкосновенность, иерархия) есть только в папке сервера 12.
// На других серверах не запрашиваем, иначе 404 + повторы задержат загрузку всех законов.
if (_SERVER_ID === 12) _LAW_DOC_FILES = _LAW_DOC_FILES.concat(['gostayna', 'terror', 'kontrol', 'neprik', 'ierarhiya']);
// КТО на сервере 12 отключён: не скачиваем. Вернуть — убрать эту строку.
if (_SERVER_ID === 12) _LAW_DOC_FILES = _LAW_DOC_FILES.filter(function(id) { return id !== 'kto'; });

if (!window.__prefetch_zkm_lawdocs && !window.__prefetch_zkm_lawdocs_promise) {
    window.__prefetch_zkm_lawdocs_promise = Promise.all(_LAW_DOC_FILES.map(function(id) {
        return _xhrGet(_GH_BASE_LAWS + id + '.json', 0)
            .catch(function(e) { console.warn('[zkm] ' + id + '.json (сервер ' + _SERVER_ID + ') не загрузился (загрузится лениво позже):', e.message); return null; });
    })).then(function(results) {
        var map = {};
        _LAW_DOC_FILES.forEach(function(id, i) { if (results[i]) map[id] = results[i]; });
        window.__prefetch_zkm_lawdocs = map;
        return map;
    });
}

// ── Инжектируем runtime-зависимости в window.__zkm_rt ────────────────────────
// Все нужные компоненту имена (Vue-функции + Modal) будут доступны в eval-scope
// через prepend-строку ниже. После eval чистим window, чтобы не засорять глобал.
window.__zkm_rt = {
    resolveComponent, openBlock, createElementBlock, createVNode, createBaseVNode,
    Fragment, renderList, normalizeClass, createTextVNode, toDisplayString,
    createCommentVNode, withCtx, Transition, _export_sfc,
    ModalComponent, MODAL_TYPES, MODAL_COLOR_TYPES
};

// 1. Стрипаем ES-импорты компонента (SyntaxError в eval + нам не нужны,
//    функции уже инжектированы через window.__zkm_rt)
_text = _text.replace(/^import\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?\n?/gm, '');

// 2. Трансформируем export { X as default } → window.__zkmComp = X
_text = _text.replace(/^export\s*\{\s*([^}]+)\s*\}[;\s]*$/m, function(_, exp) {
    return 'window.__zkmComp = ' + exp.split(' as ')[0].trim() + ';';
});

// 3. Препендим деструктуризацию — все имена теперь определены в eval-scope
const _rt_inject = 'const {resolveComponent,openBlock,createElementBlock,createVNode,' +
    'createBaseVNode,Fragment,renderList,normalizeClass,createTextVNode,toDisplayString,' +
    'createCommentVNode,withCtx,Transition,_export_sfc,' +
    'ModalComponent,MODAL_TYPES,MODAL_COLOR_TYPES}=window.__zkm_rt;\n';
_text = _rt_inject + _text;

try { eval(_text); } catch (e) { console.error('[zkm] eval упал:', e); delete window.__zkm_rt; throw e; }
delete window.__zkm_rt;

const Zkm = window.__zkmComp; delete window.__zkmComp;
if (!Zkm) throw new Error('[zkm] компонент не загружен');
console.log('[zkm] готов:', Zkm?.name);
export { Zkm as default };
