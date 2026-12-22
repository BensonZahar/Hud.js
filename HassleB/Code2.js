// Code2.js — продолжение Code.js в отдельном файле
// eval'ится изнутри Code.js — имеет доступ ко всем его переменным напрямую

// Устаревшая копия (после /reload запущена новая Code.js) — её хуки/таймеры ничего не обрабатывают.
// __hassleStale() объявлена в Code.js (Code2 eval'ится изнутри него); без неё — поведение как раньше.
const __c2Stale = function () {
    try { return typeof __hassleStale === 'function' && __hassleStale(); } catch (e) { return false; }
};

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: DIALOG MONITOR v2.1                             ║
// ║  Описание: Перехват серверных диалогов игры и управление ║
// ║             ими через Telegram.                          ║
// ║             Типы: LIST, TABLIST, INPUT, PASSWORD, MSGBOX ║
// ║  Зависимости: config, displayName, uniqueId, debugLog,   ║
// ║               sendToTelegram, deleteMessage,             ║
// ║               answerCallbackQuery, createButton,         ║
// ║               processUpdates, setSharedLastUpdateId      ║
// ║                                                          ║
// ║  НОВОЕ в v2.1:                                           ║
// ║  1. Захват parsed[6/7] → paginate[0/1] (серв. пагинация)║
// ║  2. Захват priority (3-й аргумент addDialogInQueue)      ║
// ║  3. Захват parsed[8] → prefillValue (для INPUT)          ║
// ║  4. dlgBuildText: ID, priority, кнопки, prefill,        ║
// ║     subtitle/info, статус серверной пагинации            ║
// ║  5. dlgBuildKeyboard: кнопки ◀️/▶️ серверной пагинации  ║
// ║  6. dlgSrvPaginate: OnMultiDialogClickNavigButton        ║
// ║  7. Полный debugLog: все поля + каждый item по строке   ║
// ╚══════════════════════════════════════════════════════════╝


// ==================== Все режимы ====================
/* // ==================== TEST COMMANDS (ScreenNotification + GameText) ====================
const originalSendChatInput = window.sendChatInputCustom || sendChatInput;
window.sendChatInputCustom = function(e) {
    const args = e.trim().split(" ");
    // ===================== /test — ScreenNotification =====================
    if (args[0] === "/test") {
        try {
            window.interface('ScreenNotification').add(
                '[0, "Тест уведомления", "Это тестовый текст с переносом строки", "FF66FF", 5000]'
            );
            console.log('[TEST] ScreenNotification отправлен');
        } catch (err) {
            console.error('[TEST] Ошибка ScreenNotification:', err);
        }
        return;
    }
    // ===================== /test2 — GameText =====================
    if (args[0] === "/test2") {
        try {
            window.interface('GameText').add(
                '[0, "Большой GameText~n~~r~Красный~w~ и ~g~зелёный~w~ текст", 6000, 0, 0, 1, 1, 3.5]'
            );
            console.log('[TEST2] GameText отправлен');
        } catch (err) {
            console.error('[TEST2] Ошибка GameText:', err);
        }
        return;
    }
    // Для всех остальных команд — передаём дальше
    if (typeof originalSendChatInput === 'function') {
        originalSendChatInput(e);
    }
};
sendChatInput = window.sendChatInputCustom;
console.log('[TEST COMMANDS] /test и /test2 успешно загружены!');
// ScreenNotification:
// Формат: [позиция, "Заголовок", "Текст перенос", "ЦветHEX", время_мс]
// Позиции:
// 0 — Сверху (top)
// 1 — Слева (left)
// 2 — Снизу (bottom)
// GameText:
// Формат: [тип, "Текст~n~перенос~~r~цвет", длительность, offset, keyCode, force, звук, размер]
// Типы (0-4):
// 0 — Центр экрана (center-type)
// 1 — Верх экрана (top-type)
// 2 — Справа внизу (right-type)
// 3 — Низ экрана (bottom-type)
// 4 — Центр + ожидание клавиши (key-type)
// Цвета: ~r~красный ~y~жёлтый ~g~зелёный ~b~синий ~p~фиолетовый ~w~белый ~o~оранжевый
*/

// ==================== DIALOG MONITOR MODULE v2.1 ====================
// Перехват серверных диалогов игры и управление ими через Telegram
// Расположение: в самом конце Code.js (после // END HB MENU SYSTEM)
//
// ИСПРАВЛЕНИЯ v2:
// 1. TABLIST_HEADERS (style=5): первая строка — заголовок, не кнопка
// 2. <t> (разделитель колонок) → " │ " для читаемого отображения
// 3. HTML-теги в тексте диалога — текст сохраняется, тег удаляется
// 4. Защита от краша: проверка dlg.active перед dlgRespond
// 5. Пустой info для INPUT-диалогов — исправлен парсинг HTML
//
// НОВОЕ v2.1:
// 6. Захват paginate[0/1] из parsed[6/7] — серверная навигация
// 7. Захват priority из аргумента addDialogInQueue
// 8. Захват prefillValue из parsed[8] (предзаполнение INPUT)
// 9. Полный текст сообщения: ID, приоритет, subtitle, кнопки, prefill
// 10. Кнопки ◀️/▶️ серверной пагинации в клавиатуре Telegram
// 11. dlgSrvPaginate() → OnMultiDialogClickNavigButton
// 12. Подробный debugLog: все поля + items построчно
// ==================================================================

// ── Константы ──────────────────────────────────────────────────
const DIALOG_STYLE = {
    MSGBOX:          0,
    INPUT:           1,
    LIST:            2,
    PASSWORD:        3,
    TABLIST:         4,
    TABLIST_HEADERS: 5
};

// Window.js TYPES: ["text","input","list_normal","input_private","list_title","list_title","image"]
// Соответствие style → имя типа как в Window.js
const DLG_WINDOW_TYPE_NAMES = {
    0: 'text',
    1: 'input',
    2: 'list_normal',
    3: 'input_private',
    4: 'list_title',
    5: 'list_title',
    6: 'image'
};

const DLG_ITEMS_PER_PAGE = 8;  // Элементов списка на одну страницу (клиентская пагинация)
const DLG_LABEL_MAX_LEN  = 24; // Макс. длина подписи кнопки

// Диапазон HB-диалогов — не трогаем
const DLG_HB_MIN = 900;
const DLG_HB_MAX = 913;

// ── Состояние диалога ─────────────────────────────────────────
const dlg = {
    active:        false,
    dialogId:      null,
    style:         null,
    title:         '',
    info:          '',         // subtitle / подзаголовок (parsed[3])
    contentText:   '',         // FIX v2: текст для INPUT/MSGBOX/PASSWORD (из content)
    headers:       [],         // заголовки колонок TABLIST_HEADERS
    items:         [],         // строки списка
    button1:       '',         // parsed[4]
    button2:       '',         // parsed[5]
    tgMsgs:        [],         // [{chatId, messageId}]
    page:          0,          // текущая страница клиентской пагинации
    awaitingInput: false,

    // ── v2.1: новые поля ───────────────────────────────────────
    paginate:      [false, false],  // [canPrev, canNext] — сервер-сайд навигация (parsed[6/7])
    priority:      0,               // приоритет диалога (3-й аргумент addDialogInQueue)
    prefillValue:  '',              // предзаполнение для INPUT/PASSWORD (parsed[8])
};
// Для Code.js (тихий скан /find для званий): пока открыт любой другой диалог — свой /find не запускаем, чтобы его не перебить
window._hassleDlgBusy = function () { return !!dlg.active; };

// ── Вспомогательные функции ───────────────────────────────────

/**
 * Очищает текст от цветовых кодов игры и HTML-тегов,
 * сохраняя текстовое содержимое.
 * FIX v2: <t> → " │ ", <br>/<p> → перенос строки, текст из тегов сохраняется
 */
function dlgStripColors(text) {
    return (text || '')
        .replace(/<t>/gi, ' │ ')              // Разделитель колонок tablist
        .replace(/\{[A-Fa-f0-9]{6}\}/g, '')   // {RRGGBB} цветовые коды игры
        .replace(/<br\s*\/?>/gi, '\n')         // <br> → перенос
        .replace(/<\/p>/gi, '\n')              // </p> → перенос
        .replace(/<p[^>]*>/gi, '')             // Убираем открывающий <p ...>
        .replace(/<[^>]+>/g, '')               // Все остальные HTML-теги
        .replace(/\n{3,}/g, '\n\n')            // Схлопываем лишние переносы
        .trim();
}

/** Экранирует HTML для Telegram HTML-разметки */
function dlgHtml(text) {
    return (text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Иконка типа диалога */
function dlgStyleIcon(style) {
    const MAP = { 0: '📋', 1: '✏️', 2: '📜', 3: '🔐', 4: '📊', 5: '📊' };
    return MAP[style] || '💬';
}
function dlgStyleName(style) {
    const MAP = {
        0: 'Сообщение', 1: 'Ввод текста', 2: 'Список',
        3: 'Ввод пароля', 4: 'Таблица', 5: 'Таблица+Загол.'
    };
    return MAP[style] || 'Диалог';
}

// ── Формирование текста и клавиатуры ─────────────────────────

function dlgBuildText() {
    const totalPages = Math.ceil(dlg.items.length / DLG_ITEMS_PER_PAGE);
    const startIdx   = dlg.page * DLG_ITEMS_PER_PAGE;
    const endIdx     = Math.min(startIdx + DLG_ITEMS_PER_PAGE, dlg.items.length);

    // ── Заголовок блока ───────────────────────────────────────
    let text = `🗔 <b>Диалог — ${displayName}</b>\n`;
    text += `<i>${dlgStyleIcon(dlg.style)} ${dlgStyleName(dlg.style)}</i>`;
    text += ` <code>style=${dlg.style} (${DLG_WINDOW_TYPE_NAMES[dlg.style] || '?'})</code>\n`;

    // ── ID + приоритет ────────────────────────────────────────
    text += `🆔 ID: <code>${dlg.dialogId}</code>`;
    if (dlg.priority) text += `  📊 Приоритет: <code>${dlg.priority}</code>`;
    text += `\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;

    // ── Заголовок диалога ─────────────────────────────────────
    if (dlg.title)  text += `📌 <b>${dlgHtml(dlg.title)}</b>\n`;

    // ── Подзаголовок (info / subtitle) ───────────────────────
    if (dlg.info)   text += `ℹ️ <i>${dlgHtml(dlg.info)}</i>\n`;

    // ── Текст диалога (INPUT / MSGBOX / PASSWORD — из content) ─
    if (dlg.contentText) {
        text += `\n📝 ${dlgHtml(dlg.contentText)}\n`;
    }

    // ── Предзаполнение для INPUT / PASSWORD ───────────────────
    if (dlg.prefillValue &&
        (dlg.style === DIALOG_STYLE.INPUT || dlg.style === DIALOG_STYLE.PASSWORD)) {
        text += `✏️ Предзаполнение: <code>${dlgHtml(dlg.prefillValue)}</code>\n`;
    }

    // ── Кнопки (названия) ─────────────────────────────────────
    if (dlg.button1 || dlg.button2) {
        text += `\n🔘 `;
        if (dlg.button1) text += `[${dlgHtml(dlg.button1)}]`;
        if (dlg.button1 && dlg.button2) text += ` / `;
        if (dlg.button2) text += `[${dlgHtml(dlg.button2)}]`;
        text += `\n`;
    }

    // ── Статус серверной пагинации ────────────────────────────
    if (dlg.paginate[0] || dlg.paginate[1]) {
        const prev = dlg.paginate[0] ? '◀️ есть' : '— нет';
        const next = dlg.paginate[1] ? '▶️ есть' : '— нет';
        text += `📄 Серв. страницы: пред. ${prev} / след. ${next}\n`;
    }

    // ── Заголовки колонок (только для TABLIST_HEADERS) ────────
    if (dlg.headers.length > 0) {
        text += `\n📊 <b>${dlgHtml(dlg.headers.join(' │ '))}</b>\n`;
    }

    // ── Элементы списка с клиентской пагинацией ───────────────
    if (dlg.items.length > 0) {
        const pageLabel = totalPages > 1
            ? ` (стр. ${dlg.page + 1}/${totalPages})`
            : '';
        text += `\n<b>Пункты [${dlg.items.length}]${pageLabel}:</b>\n`;
        for (let i = startIdx; i < endIdx; i++) {
            text += `${i + 1}. ${dlgHtml(dlg.items[i])}\n`;
        }
    }

    // ── Подсказка для ввода ───────────────────────────────────
    if (dlg.style === DIALOG_STYLE.INPUT || dlg.style === DIALOG_STYLE.PASSWORD) {
        text += `\n💡 <i>Нажмите «Ввести», введите текст в ответном сообщении — он будет отправлен в диалог</i>`;
    }

    return text;
}

function dlgBuildKeyboard() {
    const uid = uniqueId;
    const kb  = [];
    const startIdx = dlg.page * DLG_ITEMS_PER_PAGE;
    const endIdx   = Math.min(startIdx + DLG_ITEMS_PER_PAGE, dlg.items.length);

    // ── LIST / TABLIST / TABLIST_HEADERS ───────────────────────
    // FIX v2: dlg.items уже НЕ содержит строку заголовков — индексы верные
    if (dlg.style === DIALOG_STYLE.LIST ||
        dlg.style === DIALOG_STYLE.TABLIST ||
        dlg.style === DIALOG_STYLE.TABLIST_HEADERS) {

        for (let i = startIdx; i < endIdx; i += 2) {
            const lbl1 = `${i + 1}. ${dlg.items[i].substring(0, DLG_LABEL_MAX_LEN)}`;
            const row  = [createButton(lbl1, `dlg_item_${i}_${uid}`)];
            if (i + 1 < endIdx) {
                const lbl2 = `${i + 2}. ${dlg.items[i + 1].substring(0, DLG_LABEL_MAX_LEN)}`;
                row.push(createButton(lbl2, `dlg_item_${i + 1}_${uid}`));
            }
            kb.push(row);
        }

        // ── Клиентская пагинация (по DLG_ITEMS_PER_PAGE) ──────
        const totalPages = Math.ceil(dlg.items.length / DLG_ITEMS_PER_PAGE);
        if (totalPages > 1) {
            const nav = [];
            if (dlg.page > 0)
                nav.push(createButton('⬅️ Пред.', `dlg_page_${dlg.page - 1}_${uid}`, 'primary'));
            nav.push(createButton(`📄 ${dlg.page + 1}/${totalPages}`, `dlg_noop_${uid}`));
            if (dlg.page < totalPages - 1)
                nav.push(createButton('➡️ След.', `dlg_page_${dlg.page + 1}_${uid}`, 'primary'));
            kb.push(nav);
        }

        // ── v2.1: Серверная пагинация (OnMultiDialogClickNavigButton) ──
        // Отдельный ряд, только если сервер сообщил о наличии страниц
        if (dlg.paginate[0] || dlg.paginate[1]) {
            const srvNav = [];
            if (dlg.paginate[0])
                srvNav.push(createButton('◀️ Пред. стр. (серв.)', `dlg_srv_prev_${uid}`, 'primary'));
            if (dlg.paginate[0] && dlg.paginate[1])
                srvNav.push(createButton('📋', `dlg_noop_${uid}`));
            if (dlg.paginate[1])
                srvNav.push(createButton('▶️ След. стр. (серв.)', `dlg_srv_next_${uid}`, 'primary'));
            kb.push(srvNav);
        }

        // FIX: если button2 пустая — сервер всё равно показывает "Назад", добавляем fallback
        const b2label = dlg.button2 || 'Назад';
        kb.push([createButton(`❌ ${b2label}`, `dlg_btn2_${uid}`, 'danger')]);

    // ── INPUT / PASSWORD ────────────────────────────────────────
    } else if (dlg.style === DIALOG_STYLE.INPUT ||
               dlg.style === DIALOG_STYLE.PASSWORD) {

        const icon = dlg.style === DIALOG_STYLE.PASSWORD ? '🔐' : '✏️';
        kb.push([createButton(`${icon} Ввести текст`, `dlg_input_${uid}`, 'primary')]);

        // FIX: всегда показываем кнопку отмены, даже если button2 пустая
        const cancelLabel = dlg.button2 || 'Назад';
        kb.push([createButton(`❌ ${cancelLabel}`, `dlg_btn2_${uid}`, 'danger')]);

    // ── MSGBOX ──────────────────────────────────────────────────
    } else {
        const btnRow = [];
        if (dlg.button1) btnRow.push(createButton(`✅ ${dlg.button1}`, `dlg_btn1_${uid}`, 'success'));
        // FIX: всегда показываем кнопку отмены, даже если button2 пустая
        const cancelLabel = dlg.button2 || 'Закрыть';
        btnRow.push(createButton(`❌ ${cancelLabel}`, `dlg_btn2_${uid}`, 'danger'));
        if (btnRow.length) kb.push(btnRow);
    }

    return { inline_keyboard: kb };
}

// ── Telegram-операции ────────────────────────────────────────

function dlgSendToTelegram() {
    dlg.tgMsgs.forEach(({ chatId, messageId }) => deleteMessage(chatId, messageId));
    dlg.tgMsgs = [];

    const text     = dlgBuildText();
    const keyboard = dlgBuildKeyboard();

    // FIX: раньше был «голый» XHR в обход tgApi — без обработки 429 и общего backoff
    config.chatIds.forEach(chatId => {
        tgApi('sendMessage', {
            chat_id:      chatId,
            text:         text,
            parse_mode:   'HTML',
            reply_markup: JSON.stringify(keyboard)
        }, data => {
            try {
                dlg.tgMsgs.push({ chatId, messageId: data.result.message_id });
                debugLog(`[DLG] Отправлено в чат ${chatId}: msg ${data.result.message_id}`);
            } catch (e) {}
        });
    });
}

function dlgUpdateTelegram() {
    const text     = dlgBuildText();
    const keyboard = dlgBuildKeyboard();
    dlg.tgMsgs.forEach(({ chatId, messageId }) => {
        editMessageText(chatId, messageId, text, keyboard);
    });
}

function dlgClose(showClosedMsg = true) {
    if (!dlg.active) return;
    dlg.active        = false;
    dlg.awaitingInput = false;
    if (showClosedMsg) {
        // Закрыто из Telegram — редактируем сообщение в уведомление
        dlg.tgMsgs.forEach(({ chatId, messageId }) => {
            editMessageText(chatId, messageId,
                `✅ <b>Диалог закрыт — ${displayName}</b>`, null);
        });
    } else {
        // Закрыто в игре — удаляем сообщение из Telegram
        dlg.tgMsgs.forEach(({ chatId, messageId }) => {
            deleteMessage(chatId, messageId);
        });
    }
    dlg.tgMsgs = [];
    // FIX: закрываем Vue-компонент диалога в игре (иначе игра крашит)
    try { window.closeLastDialog(); } catch(e) {}
    debugLog('[DLG] Диалог завершён');
}

/**
 * Отправляет ответ на диалог через sendClientEvent.
 * FIX v2: Защита — проверяем dlg.active перед вызовом
 */
function dlgRespond(dialogId, response, listitem, inputText) {
    // Если диалог уже закрыт — не отправляем
    if (!dlg.active && response !== 0) {
        debugLog(`[DLG] dlgRespond: диалог ${dialogId} уже не активен, пропускаем`);
        sendToTelegram(
            `⚠️ <b>Диалог уже закрыт, ответ не отправлен (${displayName})</b>`,
            false, null);
        return;
    }
    try {
        // Используем gm.EVENT_EXECUTE_PUBLIC как в Window.js, с fallback
        const evtType = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
            ? window.gm.EVENT_EXECUTE_PUBLIC
            : 'server';
        _dlgOrigSendClientEvent(evtType, 'OnDialogResponse',
            dialogId, response, listitem, inputText || '');
        debugLog(`[DLG] Ответ: id=${dialogId} resp=${response} item=${listitem} input="${inputText}"`);
    } catch (err) {
        debugLog(`[DLG] Ошибка ответа: ${err.message}`);
        sendToTelegram(
            `❌ <b>Ошибка ответа на диалог (${displayName}):</b>\n` +
            `<code>${err.message.replace(/</g, '&lt;')}</code>`,
            false, null);
    }
}

/**
 * v2.1: Отправляет серверную навигацию (◀️/▶️ страницы от сервера).
 * Соответствует Window.js onPaginateButton():
 *   sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'OnMultiDialogClickNavigButton', direction, dialogId, priority)
 * @param {number} direction — 0 = назад, 1 = вперёд
 */
function dlgSrvPaginate(direction) {
    if (!dlg.active) {
        debugLog('[DLG] dlgSrvPaginate: диалог не активен');
        return;
    }
    try {
        const evtType = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
            ? window.gm.EVENT_EXECUTE_PUBLIC
            : 'server';
        _dlgOrigSendClientEvent(evtType, 'OnMultiDialogClickNavigButton',
            direction, dlg.dialogId, dlg.priority);
        debugLog(
            `[DLG] Серв. пагинация: direction=${direction}, ` +
            `id=${dlg.dialogId}, priority=${dlg.priority}`
        );
        sendToTelegram(
            `📄 <b>${direction === 0 ? '◀️ Предыдущая' : '▶️ Следующая'} страница — ${displayName}</b>\n` +
            `<i>Сервер пришлёт обновлённый диалог...</i>`,
            false, null
        );
    } catch (err) {
        debugLog(`[DLG] Ошибка серв. пагинации: ${err.message}`);
        sendToTelegram(
            `❌ <b>Ошибка серверной пагинации (${displayName}):</b>\n` +
            `<code>${err.message.replace(/</g, '&lt;')}</code>`,
            false, null
        );
    }
}

// ── Хук addDialogInQueue ─────────────────────────────────────

// FIX: сохраняем оригинал до первого патча.
// hassleCleanupHooks() восстановит его перед каждой перезагрузкой,
// поэтому здесь всегда будет «чистый» оригинал игры.
if (typeof window.addDialogInQueue === 'function' && !window._hassleOrig_addDialogInQueue) {
    window._hassleOrig_addDialogInQueue = window.addDialogInQueue;
}
const _dlgOrigAddDialogInQueue = window._hassleOrig_addDialogInQueue || window.addDialogInQueue;
window.addDialogInQueue = function(dialogParams, content, priority) {
    try {
        // Bug fix: dialogParams может быть false (дефолтный параметр)
        if (!dialogParams || typeof dialogParams !== 'string') {
            return _dlgOrigAddDialogInQueue.call(this, dialogParams, content, priority);
        }

        const parsed   = JSON.parse(dialogParams.trim());
        const dialogId = parseInt(parsed[0]);
        const style    = parseInt(parsed[1]);

        // HB-диалоги (900–913) — не трогаем
        if (dialogId >= DLG_HB_MIN && dialogId <= DLG_HB_MAX) {
            return _dlgOrigAddDialogInQueue.call(this, dialogParams, content, priority);
        }

        const title   = dlgStripColors(parsed[2] || '');
        const info    = dlgStripColors(parsed[3] || '');
        const button1 = dlgStripColors(parsed[4] || '');
        const button2 = dlgStripColors(parsed[5] || '');

        // v2.1: parsed[6/7] = paginate флаги от сервера (как в Window.js openParams[6/7])
        const paginatePrev = !!(parsed[6]);
        const paginateNext = !!(parsed[7]);

        // v2.1: parsed[8] = prefillValue для INPUT (как в Window.js openParams[8])
        const prefillValue = dlgStripColors(parsed[8] || '');

        // v2.1: priority — третий аргумент addDialogInQueue (как в Window.js props.priority)
        const dlgPriority = (typeof priority !== 'undefined' && priority !== null)
            ? Number(priority) : 0;

        // FIX: для INPUT/MSGBOX/PASSWORD — текст диалога хранится в content/stringParam
        let contentText = '';
        if (style === DIALOG_STYLE.INPUT ||
            style === DIALOG_STYLE.MSGBOX ||
            style === DIALOG_STYLE.PASSWORD) {
            const rawContent = Array.isArray(content) ? content.join('') : String(content || '');
            contentText = dlgStripColors(rawContent.split('<n>').join('\n')).trim();
        }

        // ── FIX v2: Разделяем заголовок и данные для TABLIST_HEADERS ──
        let items   = [];
        let headers = [];

        if (content && (style === DIALOG_STYLE.LIST ||
                        style === DIALOG_STYLE.TABLIST ||
                        style === DIALOG_STYLE.TABLIST_HEADERS)) {

            // Bug fix: content может быть массивом [], а не строкой
            const contentStr = Array.isArray(content) ? content.join('<n>') : String(content);
            const allItems = contentStr.split('<n>')
                .map(dlgStripColors)
                .filter(s => s.length > 0);

            if (style === DIALOG_STYLE.TABLIST_HEADERS && allItems.length > 0) {
                // Первая строка — заголовки колонок, НЕ делаем её кнопкой
                headers = allItems[0]
                    .split(' │ ')
                    .map(h => h.trim())
                    .filter(h => h.length > 0);
                items = allItems.slice(1); // Данные начинаются со второй строки
            } else {
                items = allItems;
            }
        }

        // ── Проверка выговоров (/find): диалог забирает модуль из Code.js и игре НЕ отдаётся ──
        // Раньше здесь вызывался оригинал игры → /find рисовался в Vue (fade, курсор, скрытые ники),
        // а затем откатывался — отсюда мерцание и «залипший» диалог. Стоит ДО обновления состояния dlg
        // и до отправки в Telegram: ни то, ни другое для служебного /find не нужно.
        if (window._warnCheckActive && typeof window._hassleWarnIntercept === 'function') {
            let _warnConsumed = false;
            try {
                _warnConsumed = window._hassleWarnIntercept(dialogParams, content, priority);
            } catch (e) {
                debugLog('[DLG] Ошибка перехвата диалога выговоров: ' + e.message);
            }
            if (_warnConsumed) {
                debugLog('[DLG] Диалог проверки выговоров обработан модулем — Vue/Telegram пропущены');
                return; // НЕ вызываем _dlgOrigAddDialogInQueue — диалог не попадает в Vue
            }
        }
        // ── END проверка выговоров ──────────────────────────────────────────────

        // Если диалог содержит сообщение об авторизации/отключении — ставим флаг,
        // чтобы подавить дублирующее уведомление "Вы были отключены от сервера"
        const _dlgAllText = (title + ' ' + info + ' ' + contentText).toLowerCase();
        // Блокировка аккаунта: сервер показывает диалог-сообщение и отключает. Шлём то же уведомление, что и при обычном отключении,
        // но с текстом причины из диалога. Точный текст — new.pwn (LOGIN_STATE_CHECK_BAN), bans.pwn сам диалог не показывает; условие оставлено общим на случай других версий.
        if (style === DIALOG_STYLE.MSGBOX &&
            /(аккаунт[^.]{0,80}(заблокирован|забанен)|(заблокирован|забанен)[^.]{0,80}аккаунт|ip[-\s]?адрес[^.]{0,40}заблокирован)/i.test(_dlgAllText) &&
            Date.now() - (window.__banNotifiedAt || 0) > 60000) {
            window.__banNotifiedAt = Date.now();
            window.__afterAuthDialog = true; window.__afterAuthDialogAt = Date.now(); // следующее «Вы были отключены от сервера» — следствие бана, второе уведомление не нужно
            debugLog('[DLG] Обнаружена блокировка аккаунта');
            // Текст диалога из new.pwn (LOGIN_STATE_CHECK_BAN): «Этот аккаунт заблокирован[ на N дней]», «Ник администратора: …», «Причина блокировки: …», «Дата и время: …»
            const _banPlain = String(contentText || info || '');
            const _banAdmin  = (_banPlain.match(/Ник администратора:\s*(.+)/i) || [])[1];
            const _banReason = (_banPlain.match(/Причина блокировки:\s*(.+)/i) || [])[1];
            const _banDate   = (_banPlain.match(/Дата (?:и время|блокировки):\s*(.+)/i) || [])[1];
            const _banDur    = (_banPlain.match(/Длительность блокировки:\s*(.+)/i) || [])[1]; // только у блокировки по IP (authorization.pwn)
            const _banIsIp   = /ip[-\s]?адрес[^.]{0,40}заблокирован/i.test(_banPlain);
            const _banDays   = (_banPlain.match(/заблокирован\s+на\s+(\d+)\s+дн/i) || [])[1];
            const _banInfo = (_banAdmin || _banReason)
                ? `Срок: ${_banDur ? _banDur.trim() : (_banDays ? _banDays + ' дн.' : 'навсегда')}\n` +
                  `Админ: ${(_banAdmin || '—').trim().replace(/</g, '&lt;')}\n` +
                  `Причина: ${(_banReason || '—').trim().replace(/</g, '&lt;')}\n` +
                  (_banDate ? `Дата и время: ${_banDate.trim()}\n` : '')
                : '';
            sendToTelegram(
                `⛔ <b>${_banIsIp ? 'IP-адрес заблокирован' : 'Аккаунт заблокирован'} — отключение от сервера (${displayName})</b>\n` + _banInfo +
                `<code>${(title + '\n' + (contentText || info)).trim().slice(0, 800).replace(/</g, '&lt;')}</code>`,
                false,
                { inline_keyboard: [
                    [createButton("🔄 Отправить /rec 5", `send_rec_cmd_${uniqueId}`)],
                    [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
                ] }
            );
        }
        if (_dlgAllText.includes('авторизац') || _dlgAllText.includes('отключены от сервера')) {
            window.__afterAuthDialog = true; window.__afterAuthDialogAt = Date.now();
            debugLog('[DLG] Диалог авторизации/отключения — флаг __afterAuthDialog установлен');
        }

        // Обновляем состояние
        dlg.active        = true;
        dlg.dialogId      = dialogId;
        dlg.style         = style;
        dlg.title         = title;
        dlg.info          = info;
        dlg.contentText   = contentText;
        dlg.headers       = headers;
        dlg.items         = items;
        dlg.button1       = button1;
        dlg.button2       = button2;
        dlg.page          = 0;
        dlg.awaitingInput = false;
        // v2.1
        dlg.paginate      = [paginatePrev, paginateNext];
        dlg.priority      = dlgPriority;
        dlg.prefillValue  = prefillValue;

        // ── v2.1: Подробный debugLog — ВСЕ поля диалога ──────────────
        debugLog(
            `[DLG] ═══════════════ Диалог перехвачен ═══════════════\n` +
            `  ID:          ${dialogId}\n` +
            `  Style:       ${style} → ${dlgStyleName(style)} (${DLG_WINDOW_TYPE_NAMES[style] || '?'})\n` +
            `  Priority:    ${dlgPriority}\n` +
            `  Title:       "${title}"\n` +
            `  Info/Sub:    "${info}"\n` +
            `  ContentText: "${contentText.replace(/\n/g, '\\n')}"\n` +
            `  Button1:     "${button1}"\n` +
            `  Button2:     "${button2}"\n` +
            `  Paginate:    prev=${paginatePrev}  next=${paginateNext}\n` +
            `  PrefillVal:  "${prefillValue}"\n` +
            `  Headers[${headers.length}]:  [${headers.join(' | ')}]\n` +
            `  Items[${items.length}]: (следующие строки)`
        );
        // Логируем каждый item отдельной строкой
        items.forEach((item, idx) => {
            debugLog(`  [DLG]   item[${idx}]: "${item}"`);
        });
        debugLog(`[DLG] ════════════════════════════════════════════════`);

        // ── Диалог "Точное время" от /c 60 — не даём попасть в Vue вообще ──────
        if (title === "Точное время" && window._awaitC60Dialog) {
            window._awaitC60Dialog = false;

            // ── Режим «Отыгровка 27 мин»: извлекаем «Время в игре за час» ──
            if (globalState.otygrovkaMode) {
                try {
                    // Собираем все строки: info, contentText, items
                    const allLines = [];
                    if (info)        allLines.push(...info.split('\n'));
                    if (contentText) allLines.push(...contentText.split('\n'));
                    if (items && items.length > 0) allLines.push(...items);

                    // ── Парсим «Время в игре за час» ────────────────────────
                    let timeInHour = null;
                    let initialMinutes = 0;
                    for (const line of allLines) {
                        if (line.includes('Время в игре за час')) {
                            // Строка вида «Время в игре за час: │  │ 0 мин» или «Время в игре за час │ 0 мин»
                            const parts = line.split('│');
                            if (parts.length > 1) {
                                timeInHour = parts[parts.length - 1].trim();
                            } else {
                                const colonIdx = line.indexOf(':');
                                if (colonIdx !== -1) timeInHour = line.substring(colonIdx + 1).trim();
                            }
                            if (timeInHour !== null) {
                                const mMatch = timeInHour.match(/(\d+)/);
                                if (mMatch) initialMinutes = parseInt(mMatch[1], 10);
                            }
                            break;
                        }
                    }

                    // ── Парсим «Текущее время» (реальное, напр. «0:43») ─────
                    let currentRealTime = null;
                    for (const line of allLines) {
                        if (line.includes('Текущее время') && !line.includes('Время в игре')) {
                            const parts = line.split('│');
                            if (parts.length > 1) {
                                currentRealTime = parts[parts.length - 1].trim();
                            } else {
                                const colonIdx = line.indexOf(':');
                                if (colonIdx !== -1) currentRealTime = line.substring(colonIdx + 1).trim();
                            }
                            break;
                        }
                    }

                    globalState.otygrovkaTimeInHour  = timeInHour;
                    globalState.otygrovkaCurrentTime = currentRealTime;

                    const msgParts = [
                        `🎭 <b>Отыгровка 27 мин — ${displayName}</b>`,
                        `🕐 Текущее время: <b>${currentRealTime || '—'}</b>`,
                        `⏱ Время в игре за час: <b>${timeInHour !== null ? timeInHour : 'не определено'}</b>`,
                    ];

                    // Если авто-режим — запускаем трекинг
                    if (globalState.otygrovkaAuto) {
                        const remaining = 27 - initialMinutes;
                        if (remaining <= 0) {
                            msgParts.push(`✅ Уже ≥27 мин — планируем выход в :59:20`);
                        } else {
                            msgParts.push(`▶️ Трекинг запущен: нужно ещё ~${remaining} мин`);
                        }
                        sendToTelegram(msgParts.join('\n'), false, null);
                        // Запускаем трекинг с начальным значением из диалога
                        startOtygrovkaTracking(initialMinutes);
                    } else {
                        // Просто информационный режим (без авто-цикла)
                        sendToTelegram(msgParts.join('\n'), false, null);
                    }

                    debugLog(`[OTYGROVKA] Время за час: ${timeInHour} (${initialMinutes} мин), реальное время: ${currentRealTime}`);
                } catch (e) {
                    debugLog(`[OTYGROVKA] Ошибка парсинга времени: ${e.message}`);
                }
                // После считывания флаг ожидания диалога сбрасывается — c 60 был один раз
                globalState.otygrovkaMode = false;
            }
            // ── END Отыгровка ──────────────────────────────────────────────────

            // Отвечаем серверу напрямую (response=0 = закрыть)
            dlgRespond(dialogId, 0, -1, '');
            dlgClose(false);
            debugLog('[DLG] "Точное время" — ответ серверу без показа диалога');
            return; // НЕ вызываем _dlgOrigAddDialogInQueue — диалог не попадает в Vue
        }
        // ── END ────────────────────────────────────────────────────────────────

        // ── Авто-закрытие диалога "Время на авторизацию ограничено" ───────────
        // Появляется когда висим на экране авторизации и время истекло.
        // Закрываем ТОЛЬКО если autoLoginConfig.enabled=false — т.е. мы сами
        // намеренно ушли на авторизацию (строй, отыгровка, ручной выход и т.д.)
        // Если autoLogin включён — диалог пришёл в неожиданный момент, не трогаем.
        if (style === DIALOG_STYLE.MSGBOX &&
            _dlgAllText.includes('авторизацию ограничено') &&
            !autoLoginConfig.enabled) {
            debugLog('[DLG] ⚡ Авто-закрытие: диалог авторизации (тайм-аут, autoLogin=ВЫКЛ) — Vue/Telegram пропущены');
            try { dlgRespond(dialogId, 1, -1, ''); } catch(e) {}  // Симулируем нажатие "Закрыть"
            dlg.active = false;
            dlg.tgMsgs = [];
            try { window.closeLastDialog(); } catch(e) {}
            return; // НЕ вызываем _dlgOrigAddDialogInQueue — диалог не попадает в Vue
        }
        // ── END авто-закрытие авторизации ─────────────────────────────────────

        dlgSendToTelegram();

    } catch (err) {
        debugLog(`[DLG] Ошибка перехвата addDialogInQueue: ${err.message}`);
    }

    return _dlgOrigAddDialogInQueue.call(this, dialogParams, content, priority);
};

// ── Хук sendClientEvent — фиксируем закрытие диалогов из игры ─
// Сохраняем ОРИГИНАЛЬНЫЙ sendClientEvent ДО любых замен
const _dlgOrigSendClientEvent = sendClientEvent;

// FIX: сохраняем оригинал sendClientEventCustom до первого патча.
// hassleCleanupHooks() восстановит его перед каждой перезагрузкой.
if (typeof window.sendClientEventCustom === 'function' && !window._hassleOrig_sendClientEventCustom) {
    window._hassleOrig_sendClientEventCustom = window.sendClientEventCustom;
}
const _dlgOrigSCE = window._hassleOrig_sendClientEventCustom || window.sendClientEventCustom;
window.sendClientEventCustom = function(event, ...args) {
    if (args[0] === 'OnDialogResponse') {
        const respondedId = parseInt(args[1]);
        if ((respondedId < DLG_HB_MIN || respondedId > DLG_HB_MAX) &&
            dlg.active && dlg.dialogId === respondedId) {
            // Игрок сам ответил в игре — закрываем без Telegram-уведомления
            dlgClose(false);
        }
    }
    // Безопасный вызов оригинала — используем сохранённый sendClientEvent
    if (typeof _dlgOrigSCE === 'function') {
        return _dlgOrigSCE.call(this, event, ...args);
    }
    return _dlgOrigSendClientEvent.call(this, event, ...args);
};
// FIX: обновляем глобальный sendClientEvent чтобы хук закрытия диалога работал.
// Рекурсии нет — внутри хука используется _dlgOrigSendClientEvent, а не sendClientEvent.
sendClientEvent = window.sendClientEventCustom;

// ── Обработчик Telegram-коллбэков ────────────────────────────

function handleDialogTgCallback(data, chatId, messageId, callbackQueryId) {
    const uid = uniqueId;

    if (!dlg.active && !data.startsWith(`dlg_noop_`)) {
        sendToTelegram(
            `⚠️ <b>Нет активного диалога (${displayName})</b>\n` +
            `<i>Диалог уже закрыт или ещё не открыт</i>`,
            false, null);
        return; // answerCallbackQuery уже вызван выше в processUpdates
    }

    // ── Button1 ───────────────────────────────────────────────
    if (data.startsWith(`dlg_btn1_${uid}`)) {
        const btn = dlg.button1;
        // FIX: listitem=-1 для не-списочных диалогов (как делает Window.js)
        dlgRespond(dlg.dialogId, 1, -1, '');
        sendToTelegram(`✅ <b>«${dlgHtml(btn)}» нажата (${displayName})</b>`, false, null);
        dlgClose();

    // ── Button2 (отмена) ──────────────────────────────────────
    } else if (data.startsWith(`dlg_btn2_${uid}`)) {
        const btn = dlg.button2 || 'Назад';
        // FIX: listitem=-1 для отмены (как делает Window.js)
        dlgRespond(dlg.dialogId, 0, -1, '');
        sendToTelegram(`❌ <b>«${dlgHtml(btn)}» нажата (${displayName})</b>`, false, null);
        dlgClose();

    // ── Выбор элемента списка ─────────────────────────────────
    } else if (data.startsWith(`dlg_item_`)) {
        const match = data.match(/^dlg_item_(\d+)_/);
        if (match) {
            const idx      = parseInt(match[1]);
            const itemName = dlg.items[idx] || '';
            // FIX v2: idx уже правильный listitem (заголовок отделён при парсинге)
            dlgRespond(dlg.dialogId, 1, idx, itemName);
            sendToTelegram(
                `✅ <b>Выбран пункт ${idx + 1}: «${dlgHtml(itemName.substring(0, 60))}» (${displayName})</b>`,
                false, null);
            dlgClose();
        }

    // ── Клиентская пагинация (внутри одного вызова диалога) ───
    } else if (data.startsWith(`dlg_page_`)) {
        const match = data.match(/^dlg_page_(\d+)_/);
        if (match) {
            dlg.page = parseInt(match[1]);
            dlgUpdateTelegram();
        }

    // ── v2.1: Серверная пагинация ◀️ — предыдущая страница ───
    } else if (data.startsWith(`dlg_srv_prev_${uid}`)) {
        dlgSrvPaginate(0);
        dlgClose(false); // сервер пришлёт новый диалог через addDialogInQueue

    // ── v2.1: Серверная пагинация ▶️ — следующая страница ────
    } else if (data.startsWith(`dlg_srv_next_${uid}`)) {
        dlgSrvPaginate(1);
        dlgClose(false); // сервер пришлёт новый диалог через addDialogInQueue

    // ── Запрос ввода текста (INPUT / PASSWORD) ────────────────
    } else if (data.startsWith(`dlg_input_${uid}`)) {
        // FIX v2: Проверяем активность диалога
        if (!dlg.active) {
            sendToTelegram(
                `⚠️ <b>Диалог уже закрыт, ввод недоступен (${displayName})</b>`,
                false, null);
            return; // answerCallbackQuery уже вызван выше в processUpdates
        }

        dlg.awaitingInput = true;
        const isPass = dlg.style === DIALOG_STYLE.PASSWORD;
        const prompt =
            `✉️ ${isPass ? 'Введите пароль' : 'Введите текст'} для диалога ` +
            `<b>"${dlgHtml(dlg.title)}"</b> (${displayName}):\n` +
            `🔑 DLG_UID: ${uid}`;

        sendToTelegram(prompt, false, { force_reply: true });

    // ── Noop (счётчик страниц) ────────────────────────────────
    } else if (data.startsWith(`dlg_noop_${uid}`)) {
        // Ничего не делаем
    }
    // answerCallbackQuery уже вызван выше в processUpdates
}

// ── Обёртка processUpdates ────────────────────────────────────

const _dlgOrigProcessUpdates = processUpdates;

processUpdates = function(updates) {
    const passThrough = [];

    for (const update of updates) {
        let consumed = false;

        let updateChatId = null;
        if (update.message)             updateChatId = update.message.chat.id;
        else if (update.callback_query) updateChatId = update.callback_query.message.chat.id;

        if (updateChatId && !config.chatIds.includes(String(updateChatId))) {
            passThrough.push(update);
            continue;
        }

        // ── Текстовые сообщения: ввод для диалога ──────────────
        if (update.message && !consumed) {
            const msgText   = update.message.text ? update.message.text.trim() : '';
            const msgChatId = update.message.chat.id;

            /** Вспомогательная функция отправки ввода в диалог */
            function processDlgInput(text) {
                dlg.awaitingInput = false;

                // FIX v2: Проверяем активность диалога перед ответом
                if (dlg.active && dlg.dialogId !== null) {
                    dlgRespond(dlg.dialogId, 1, 0, text);
                    sendToTelegram(
                        `✅ <b>Текст отправлен в диалог (${displayName}):</b>\n` +
                        `<code>${dlgHtml(text)}</code>`,
                        false, null);
                    dlgClose();
                } else {
                    sendToTelegram(
                        `⚠️ <b>Диалог уже закрыт, текст не отправлен (${displayName})</b>\n` +
                        `<i>Возможно, диалог закрылся до получения ответа</i>`,
                        false, null);
                    dlg.awaitingInput = false;
                    dlgClose(false);
                }

                config.lastUpdateId = update.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
            }

            // Вариант 1: стандартный reply (Android/Desktop)
            if (update.message.reply_to_message && msgText && dlg.awaitingInput) {
                const replyText = update.message.reply_to_message.text || '';
                if (replyText.includes(`DLG_UID: ${uniqueId}`)) {
                    processDlgInput(msgText);
                    consumed = true;
                }
            }

        }

        // ── Callback-query: dlg_* ───────────────────────────────
        if (!consumed && update.callback_query) {
            const cbData      = update.callback_query.data;
            const cbChatId    = update.callback_query.message.chat.id;
            const cbMessageId = update.callback_query.message.message_id;
            const cbQueryId   = update.callback_query.id;

            if (cbData.startsWith('dlg_')) {
                const isOurs =
                    cbData.endsWith(`_${uniqueId}`) ||
                    cbData.includes(`_${uniqueId}_`);

                answerCallbackQuery(cbQueryId); // FIX: подтверждаем сразу (дубли отсекаются внутри)
                if (isOurs) {
                    handleDialogTgCallback(cbData, cbChatId, cbMessageId, cbQueryId);
                } else {
                    answerCallbackQuery(cbQueryId);
                }

                config.lastUpdateId = update.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
                consumed = true;
            }
        }

        if (!consumed) passThrough.push(update);
    }

    if (passThrough.length > 0) {
        _dlgOrigProcessUpdates(passThrough);
    }
};

debugLog('[DLG] Dialog Monitor v2.1 загружен. Полный лог + серверная пагинация ◀️/▶️.');
// ==================== END DIALOG MONITOR MODULE v2 ====================
// ==================== END DIALOG MONITOR MODULE v2 ====================

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: ЗАВОД — авто-производство на заводе             ║
// ║  Описание: Перехватывает команды /zon и /zoff в чате     ║
// ║             игры (не Telegram). В режиме ВКЛ:            ║
// ║             1) автоматически нажимает кнопку             ║
// ║                «Начать производство» при её появлении     ║
// ║             2) автоматически заполняет интерфейс         ║
// ║                токарного станка (Turner) по максимуму    ║
// ║  Зависимости: debugLog, window.openInterface,            ║
// ║               window.sendChatInput                       ║
// ╚══════════════════════════════════════════════════════════╝
// START ZAVOD MODULE //
(function () {
    'use strict';

    // ── Состояние модуля ───────────────────────────────────────
    const zavod = {
        active: false,        // Режим включён?
        prodInterval: null,   // Таймер поиска кнопки «Начать производство»
        turnerInterval: null, // Таймер заполнения Turner
        domObserver: null,    // MutationObserver для появления Turner в DOM
    };

    // ── Хук sendChatInput — перехват /zon и /zoff ─────────────
    // Команды набираются в чате игры (не в Telegram):
    //   /zon  → включить авто-завод
    //   /zoff → выключить авто-завод
    const _origChat = window.sendChatInput;
    window.sendChatInput = function (input) {
        if (typeof input === 'string') {
            const cmd = input.trim().toLowerCase();
            if (cmd === '/zon')  { _zavodOn();  return; } // не отправляем в игру
            if (cmd === '/zoff') { _zavodOff(); return; }
        }
        return typeof _origChat === 'function' ? _origChat.apply(this, arguments) : undefined;
    };

    // ── Хук openInterface — ловим открытие Turner и Interactions ─
    const _origOpen         = window.openInterface;
    const _origSetCursor    = window.setCursorStatus; // сохраняем заранее, один раз
    window.openInterface = function (name) {

        // ════════════════════════════════════════════════════════════
        //  PRE-CALL БЛОК — всё ниже выполняется ДО _origOpen(),
        //  потому что именно во время его выполнения движок скрывает
        //  HUD и блокирует движение игрока.
        // ════════════════════════════════════════════════════════════
        let _hudVm                = null;
        let _savedHideHud         = null;
        let _savedHideChat        = null;
        let _cursorPatched        = false;

        if (zavod.active && name === 'Turner') {

            // ── 1. Перехватываем setCursorStatus ─────────────────────
            // Движок вызывает setCursorStatus(X, true) при открытии
            // интерфейса — это блокирует WASD/мышь/камеру игрока.
            // Временно подменяем: пропускаем любой вызов с true,
            // чтобы игра не знала, что у нас открыт UI с курсором.
            window.setCursorStatus = function (type, status) {
                if (status === true || status === 1) {
                    debugLog('[ЗАВОД] 🛡️ setCursorStatus("' + type + '", true) — заблокирован');
                    return; // не передаём в игру — движение сохраняется
                }
                return typeof _origSetCursor === 'function'
                    ? _origSetCursor.apply(this, arguments)
                    : undefined;
            };
            _cursorPatched = true;
            debugLog('[ЗАВОД] 🛡️ setCursorStatus патч активен');

            // ── 2. Перехватываем manualHideHud / manualHideChat ──────
            // Движок (или его JS-обёртка) вызывает эти методы прямо на
            // Vue-прокси HUD-компонента, добавляя класс hud-iface-hidden
            // (opacity:0; visibility:hidden; pointer-events:none).
            // Подменяем методы на no-op до вызова _origOpen.
            try {
                _hudVm = typeof window.interface === 'function'
                    ? window.interface('Hud')
                    : null;
                if (_hudVm) {
                    _savedHideHud  = _hudVm.manualHideHud;
                    _savedHideChat = _hudVm.manualHideChat;

                    _hudVm.manualHideHud  = function () {
                        debugLog('[ЗАВОД] 🛡️ manualHideHud() заблокирован');
                    };
                    _hudVm.manualHideChat = function () {
                        debugLog('[ЗАВОД] 🛡️ manualHideChat() заблокирован');
                    };
                    debugLog('[ЗАВОД] 🛡️ HUD-методы патч активен');
                }
            } catch (e) {
                debugLog('[ЗАВОД] Ошибка патча HUD-методов: ' + e.message);
            }

            // ── 3. Восстанавливаем всё через 600ms ───────────────────
            // Turner к этому моменту уже закрыт (150-200ms).
            // Восстановление нужно чтобы Chat/другие интерфейсы
            // продолжали работать корректно.
            setTimeout(function () {
                // Cursor
                if (_cursorPatched) {
                    window.setCursorStatus = _origSetCursor;
                    _cursorPatched = false;
                    debugLog('[ЗАВОД] ✅ setCursorStatus восстановлен');
                }
                // HUD-методы
                try {
                    const hudNow = typeof window.interface === 'function'
                        ? window.interface('Hud')
                        : null;
                    if (hudNow) {
                        if (_savedHideHud)  hudNow.manualHideHud  = _savedHideHud;
                        if (_savedHideChat) hudNow.manualHideChat = _savedHideChat;
                        debugLog('[ЗАВОД] ✅ HUD-методы восстановлены');
                    }
                } catch (e) {}
            }, 600);
        }
        // ════════════════════════════════════════════════════════════
        //  END PRE-CALL БЛОК
        // ════════════════════════════════════════════════════════════

        const result = typeof _origOpen === 'function' ? _origOpen.apply(this, arguments) : undefined;

        if (zavod.active && name === 'Turner') {
            debugLog('[ЗАВОД] openInterface("Turner") → невидимый, HUD/чат/движение сохранены');

            // ── 4. Скрываем .turner через opacity ────────────────────
            // Используем opacity (не display:none) — Vue-компонент должен
            // оставаться живым для корректной эмиссии событий прогресса.
            // Серия попыток: DOM рендерится асинхронно.
            var _turnerHidden = false;
            [0, 16, 32, 80, 150].forEach(function (delay) {
                setTimeout(function () {
                    if (_turnerHidden) return;
                    const el = document.querySelector('.turner');
                    if (el) {
                        el.style.setProperty('opacity',        '0',    'important');
                        el.style.setProperty('pointer-events', 'none', 'important');
                        el.style.setProperty('background',     'none', 'important');
                        _turnerHidden = true;
                        debugLog('[ЗАВОД] 🙈 .turner скрыт (opacity:0)');
                    }
                }, delay);
            });

            // ── 5. Turner_OnPlayerEnd → следующий тик (~1ms) ─────────
            // Turner.js watch: { progress(t) { t>=100 && sendClientEvent(...,"Turner_OnPlayerEnd") } }
            // Стреляем напрямую — не ждём Vue-watcher.
            setTimeout(function () {
                try {
                    if (typeof sendClientEvent === 'function' && typeof gm !== 'undefined') {
                        sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'Turner_OnPlayerEnd');
                        debugLog('[ЗАВОД] ✅ Turner_OnPlayerEnd → мгновенно (~1ms)');
                    }
                } catch (e) {
                    debugLog('[ЗАВОД] Ошибка Turner_OnPlayerEnd: ' + e.message);
                    _scheduleTurnerFill(0); // резерв: найти компонент и заполнить
                }
            }, 0);

            // ── 6. Принудительное закрытие если сервер не закрыл ─────
            setTimeout(function () {
                try {
                    const stillOpen = typeof window.getInterfaceStatus === 'function'
                        ? window.getInterfaceStatus('Turner')
                        : document.querySelector('.turner');
                    if (stillOpen) {
                        window.closeInterface('Turner');
                        debugLog('[ЗАВОД] 🔒 Turner закрыт принудительно');
                    }
                } catch (e) {}
            }, 200);
        }

        // ── Авто-клик «Начать производство» (тип 399) при /zon ───────
        // Работает точно так же, как авто-клик «Выключить анимацию» (тип 75):
        // получаем Vue-прокси Interactions и вызываем onClick(idx).
        if (zavod.active && name === 'Interactions') {
            const params = arguments[1];
            try {
                let list = [];
                if (params) {
                    const parsed = (typeof params === 'object') ? params : JSON.parse(params);
                    for (const key in parsed) {
                        list.push({ type: parsed[key][0], title: parsed[key][1] });
                    }
                }
                const prodItem = list.find(function (item) { return item.type === 399; });
                if (prodItem) {
                    const prodIdx = list.indexOf(prodItem);
                    debugLog('[ЗАВОД] 🔘 Авто-клик "' + prodItem.title + '" (тип 399)');
                    setTimeout(function () {
                        try {
                            const iface = window.interface('Interactions');
                            if (iface && typeof iface.onClick === 'function') {
                                iface.onClick(prodIdx);
                                debugLog('[ЗАВОД] ✅ onClick("Начать производство") выполнен');
                            } else {
                                sendClientEvent(
                                    window.gm ? window.gm.EVENT_EXECUTE_PUBLIC : 0,
                                    'OnInteractionsClick', prodItem.type
                                );
                                debugLog('[ЗАВОД] ✅ sendClientEvent (fallback) выполнен');
                            }
                        } catch (e2) {
                            debugLog('[ЗАВОД] Ошибка авто-клика: ' + e2.message);
                        }
                    }, 80);
                }
            } catch (e) {
                debugLog('[ЗАВОД] Ошибка парсинга Interactions params: ' + e.message);
            }
        }
        // ── END Авто-клик «Начать производство» ──────────────────────

        return result;
    };

    // ─────────────────────────────────────────────────────────
    //  ВКЛ / ВЫКЛ
    // ─────────────────────────────────────────────────────────

    // Уведомление в чат + автоудаление через 3 сек (как _notifyToggle в fkonst.js)
    function _notifyZavod(on) {
        if (typeof window.onChatMessage !== 'function') return;
        if (on) {
            window.onChatMessage('{999999}ЗАВОД — {33DD77}Включён', '0x999999');
        } else {
            window.onChatMessage('{999999}ЗАВОД — {EE4444}Выключён', '0x999999');
        }
        setTimeout(function () {
            try {
                const hud = window.interface('Hud');
                if (!hud || !hud.$refs || !hud.$refs.chat) return;
                const chat = hud.$refs.chat;
                if (!Array.isArray(chat.messages)) return;
                chat.messages = chat.messages.filter(function (m) {
                    if (!m.content) return true;
                    return !m.content.some(function (c) {
                        return c.text && c.text.includes('ЗАВОД —');
                    });
                });
            } catch (_) { /* тихо */ }
        }, 3000);
    }

    function _zavodOn() {
        if (zavod.active) { debugLog('[ЗАВОД] уже включён'); return; }
        zavod.active = true;
        debugLog('[ЗАВОД] ✅ Авто-завод ВКЛЮЧЁН  (выключить: /zoff)');
        _notifyZavod(true);
        _startProductionPoller(); // поиск кнопки «Начать производство»
        _startDOMObserver();      // слежение за появлением Turner в DOM
    }

    function _zavodOff() {
        zavod.active = false;
        if (zavod.prodInterval)   { clearInterval(zavod.prodInterval);   zavod.prodInterval = null; }
        if (zavod.turnerInterval) { clearInterval(zavod.turnerInterval); zavod.turnerInterval = null; }
        if (zavod.domObserver)    { zavod.domObserver.disconnect();       zavod.domObserver = null; }
        debugLog('[ЗАВОД] ⛔ Авто-завод ВЫКЛЮЧЕН');
        _notifyZavod(false);
    }

    // ─────────────────────────────────────────────────────────
    //  1) АВТО-НАЖАТИЕ «Начать производство»
    // ─────────────────────────────────────────────────────────
    function _startProductionPoller() {
        if (zavod.prodInterval) clearInterval(zavod.prodInterval);
        zavod.prodInterval = setInterval(function () {
            if (!zavod.active) return;
            _tryClickProduction();
        }, 600);
    }

    function _tryClickProduction() {
        // Ищем листовой DOM-элемент с нужным текстом (без вложенных тегов)
        const all = document.querySelectorAll('*');
        for (const el of all) {
            if (el.childElementCount === 0 &&
                el.textContent.trim() === 'Начать производство' &&
                _isVisible(el)) {
                debugLog('[ЗАВОД] 🔘 Нажимаем "Начать производство"');
                // Кликаем сам элемент и несколько его родителей (на случай обёрток)
                let cur = el;
                for (let i = 0; i < 6; i++) {
                    cur.click();
                    cur.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                    if (!cur.parentElement || cur.parentElement === document.body) break;
                    cur = cur.parentElement;
                }
                return;
            }
        }
    }

    function _isVisible(el) {
        if (!el) return false;
        try {
            const r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) return false;
            const s = getComputedStyle(el);
            return s.display !== 'none' &&
                   s.visibility !== 'hidden' &&
                   parseFloat(s.opacity || '1') > 0;
        } catch (e) { return false; }
    }

    // ─────────────────────────────────────────────────────────
    //  2) DOM OBSERVER — Turner появился в DOM
    // ─────────────────────────────────────────────────────────
    function _startDOMObserver() {
        if (zavod.domObserver) zavod.domObserver.disconnect();
        zavod.domObserver = new MutationObserver(function (mutations) {
            if (!zavod.active) return;
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    // Сам узел — turner или его потомок
                    const hasTurner =
                        (node.classList && (node.classList.contains('turner') ||
                                            node.classList.contains('turner-machine'))) ||
                        (node.querySelector && (node.querySelector('.turner-machine') ||
                                                node.querySelector('.turner')));
                    if (hasTurner) {
                        debugLog('[ЗАВОД] Turner обнаружен в DOM → запускаем заполнение');
                        _scheduleTurnerFill(80);
                        return;
                    }
                }
            }
        });
        zavod.domObserver.observe(document.body, { childList: true, subtree: true });
    }

    // ─────────────────────────────────────────────────────────
    //  3) АВТО-ЗАПОЛНЕНИЕ TURNER
    // ─────────────────────────────────────────────────────────
    function _scheduleTurnerFill(delayMs) {
        setTimeout(function () {
            if (!zavod.active) return;
            if (zavod.turnerInterval) clearInterval(zavod.turnerInterval);
            let tries = 0;
            zavod.turnerInterval = setInterval(function () {
                tries++;
                if (!zavod.active || tries > 30) {
                    clearInterval(zavod.turnerInterval);
                    zavod.turnerInterval = null;
                    if (tries > 30) debugLog('[ЗАВОД] ⚠️ Turner: компонент не найден за 3 сек');
                    return;
                }
                if (_tryFillTurner()) {
                    clearInterval(zavod.turnerInterval);
                    zavod.turnerInterval = null;
                    debugLog('[ЗАВОД] ✅ Turner успешно заполнен!');
                }
            }, 80);
        }, delayMs);
    }

    function _tryFillTurner() {
        // ── Способ A: div.turner-machine → Vue-прокси компонента ──
        const machineEl = document.querySelector('.turner-machine');
        if (machineEl) {
            const vm = _getVueProxy(machineEl);
            if (vm) {
                if (_isTurnerMachineVm(vm)) { _fillTurnerMachine(vm); return true; }
                // Ищем дочерний TurnerMachine во vnode-дереве (Vue 3)
                const child = vm.$ && vm.$.subTree
                    ? _findVmInVnodes(vm.$.subTree, _isTurnerMachineVm)
                    : null;
                if (child) { _fillTurnerMachine(child); return true; }
            }
        }

        // ── Способ B: window.interface('Turner') ──────────────────
        try {
            const ti = typeof window.interface === 'function' && window.interface('Turner');
            if (ti) {
                if (_isTurnerMachineVm(ti)) { _fillTurnerMachine(ti); return true; }
                const child = ti.$ && ti.$.subTree
                    ? _findVmInVnodes(ti.$.subTree, _isTurnerMachineVm)
                    : null;
                if (child) { _fillTurnerMachine(child); return true; }
            }
        } catch (e) {}

        // ── Способ C: через canvas-элементы → ищем .turner-machine ─
        const canvases = document.querySelectorAll('canvas.turner-machine-canvas');
        for (const c of canvases) {
            let ancestor = c.parentElement;
            while (ancestor && !ancestor.classList.contains('turner-machine')) {
                ancestor = ancestor.parentElement;
            }
            if (ancestor) {
                const vm = _getVueProxy(ancestor);
                if (vm && _isTurnerMachineVm(vm)) {
                    _fillTurnerMachine(vm);
                    return true;
                }
            }
        }

        return false; // компонент ещё не готов — retry
    }

    // Получаем публичный прокси Vue-компонента по DOM-элементу
    function _getVueProxy(el) {
        if (!el) return null;
        // Vue 3: __vueParentComponent установлен на корневом элементе компонента
        if (el.__vueParentComponent) {
            return el.__vueParentComponent.proxy || el.__vueParentComponent.ctx || null;
        }
        // Vue 2 / некоторые сборки Vue 3
        if (el.__vue__) return el.__vue__;
        return null;
    }

    // Является ли vm компонентом TurnerMachine?
    function _isTurnerMachineVm(vm) {
        return !!(vm &&
                  vm.currentFigure &&
                  Array.isArray(vm.currentFigure.rects) &&
                  typeof vm.changeProgress === 'function');
    }

    // Рекурсивный обход vnode-дерева Vue 3
    function _findVmInVnodes(vnode, predicate) {
        if (!vnode) return null;
        // Vnode — компонент
        if (vnode.component) {
            const proxy = vnode.component.proxy || vnode.component.ctx;
            if (predicate(proxy)) return proxy;
            // Углубляемся в subTree компонента
            const r = _findVmInVnodes(vnode.component.subTree, predicate);
            if (r) return r;
        }
        // Дочерние vnode (статические и динамические)
        const children = vnode.children;
        if (Array.isArray(children)) {
            for (const ch of children) {
                if (ch && typeof ch === 'object') {
                    const r = _findVmInVnodes(ch, predicate);
                    if (r) return r;
                }
            }
        }
        if (Array.isArray(vnode.dynamicChildren)) {
            for (const ch of vnode.dynamicChildren) {
                const r = _findVmInVnodes(ch, predicate);
                if (r) return r;
            }
        }
        return null;
    }

    // Заполняем все прямоугольники TurnerMachine
    function _fillTurnerMachine(vm) {
        const rects = vm.currentFigure.rects;
        debugLog('[ЗАВОД] 🎨 Заполняем ' + rects.length + ' прямоугольников токарного станка...');

        // 1) Устанавливаем прогресс всех секций = 1 через Vue-метод
        //    (обновляет vm.progress[] и эмитит total% в outer Turner)
        for (let i = 0; i < rects.length; i++) {
            try {
                vm.changeProgress(i, 1);
            } catch (e) {
                debugLog('[ЗАВОД] Ошибка changeProgress(' + i + '): ' + e.message);
            }
        }

        // 2) Мгновенная визуальная заливка canvas белым
        document.querySelectorAll('canvas.turner-machine-canvas').forEach(function (c) {
            try {
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, c.width, c.height);
            } catch (e) {}
        });

        // 3) Напрямую отправляем Turner_OnPlayerEnd — не ждём Vue-watcher.
        //    Turner.js: watch { progress(t) { t>=100 && sendClientEvent(...,"Turner_OnPlayerEnd") } }
        //    Этот watcher — flush:'pre' (асинхронный). Обходим его, стреляем сами.
        setTimeout(function () {
            try {
                if (typeof sendClientEvent === 'function' && typeof gm !== 'undefined') {
                    sendClientEvent(gm.EVENT_EXECUTE_PUBLIC, 'Turner_OnPlayerEnd');
                    debugLog('[ЗАВОД] ✅ Turner_OnPlayerEnd отправлен напрямую');
                }
            } catch (e) {
                debugLog('[ЗАВОД] Ошибка Turner_OnPlayerEnd: ' + e.message);
            }
        }, 80);

        // 4) Закрываем интерфейс, если сервер не закрыл сам
        //    Turner.js close(): sendClientEvent(...,"Turner_OnPlayerClose") + closeInterface("Turner")
        //    После Turner_OnPlayerEnd сервер обычно закрывает сам, но на всякий случай — страховка
        setTimeout(function () {
            try {
                const stillOpen = typeof window.getInterfaceStatus === 'function'
                    ? window.getInterfaceStatus('Turner')
                    : document.querySelector('.turner');
                if (stillOpen) {
                    window.closeInterface('Turner');
                    debugLog('[ЗАВОД] 🔒 Turner принудительно закрыт (сервер не закрыл)');
                }
            } catch (e) {}
        }, 500);
    }

    debugLog('[ЗАВОД] Модуль загружен | /zon — включить | /zoff — выключить');

})();
// ==================== END ZAVOD MODULE ====================
// Code2.js — продолжение Code.js в отдельном файле
// eval'ится изнутри Code.js — имеет доступ ко всем его переменным напрямую


// Code2.js — продолжение Code.js в отдельном файле
// eval'ится изнутри Code.js — имеет доступ ко всем его переменным напрямую


// Code2.js — продолжение Code.js в отдельном файле
// eval'ится изнутри Code.js — имеет доступ ко всем его переменным напрямую


// ╔══════════════════════════════════════════════════════════════╗
// ║  MODULE: FRIEND TRACKER v2                                   ║
// ║  Описание: Отслеживание входа друзей.                       ║
// ║             При появлении ника в списке онлайн —            ║
// ║             уведомление в Telegram.                          ║
// ║                                                              ║
// ║  Команды в ЧАТЕ ИГРЫ:                                       ║
// ║    /check <ник>   — добавить в слежение                     ║
// ║    /uncheck <ник> — убрать из слежения                      ║
// ║    /checklist     — список онлайн → Telegram                ║
// ║                                                              ║
// ║  Команды в TELEGRAM:                                        ║
// ║    /check_Иван_Петров  или  /check Иван Петров              ║
// ║    /uncheck_Иван_Петров или  /uncheck Иван Петров           ║
// ║    /checklist                                                ║
// ║                                                              ║
// ║  КАНАЛЫ ДАННЫХ (все три работают одновременно):             ║
// ║                                                              ║
// ║  1. window.onUpdatePlayersList                              ║
// ║     Глобальный колбэк движка. Срабатывает когда кто-то     ║
// ║     вызывает window.updatePlayerList(). Данные приходят     ║
// ║     БЕЗ поля level на Hassle. Ловит присутствие/отсутствие.║
// ║                                                              ║
// ║  2. window.interface('PlayersOnline') Proxy                 ║
// ║     Перехватывает setPlayersOnlineData / setInterfaceParams  ║
// ║     на уровне window.interface(). Данные приходят С полем   ║
// ║     level — это единственный источник level на Hassle.      ║
// ║                                                              ║
// ║  FIX (Hassle mobile): раньше прокси возвращал inst=false   ║
// ║  (компонент не смонтирован) и крашился на false.method.     ║
// ║  Теперь прокси ВСЕГДА возвращает валидный объект — даже     ║
// ║  когда PlayersOnline не открыт. Движок вызывает             ║
// ║  setPlayersOnlineData() напрямую, мы перехватываем.         ║
// ║                                                              ║
// ║  3. Авто-опрос window.updatePlayerList()                    ║
// ║     Вызываем каждые 1 сек пока watchList не пуст.           ║
// ║     Даёт быстрое обнаружение входа/выхода через Канал 1     ║
// ║     (без level, но с именем — этого достаточно для выхода). ║
// ║                                                              ║
// ║  Зависимости: sendToTelegram, debugLog, config,             ║
// ║               displayName, processUpdates,                  ║
// ║               setSharedLastUpdateId                         ║
// ║                                                              ║
// ║  Детект авторизации: lastLevel (level 0 → >0)              ║
// ║  Level поступает только через Канал 2 (PlayersOnline Proxy).║
// ╚══════════════════════════════════════════════════════════════╝

// ==================== FRIEND TRACKER MODULE ====================
(function () {
    'use strict';

    // ── Состояние модуля ───────────────────────────────────────
    const ft = {
        watchList:    new Set(), // нормализованные ники под наблюдением
        onlineNow:    new Set(), // кто из них сейчас онлайн (de-dup)
        lastLevel:    {},        // { [watched]: number } — последний известный level (0 = авторизация)
        lastNotifyTs: {},        // когда последний раз слали уведомление
        lastSeenNick: {},        // оригинальный регистр ника (для уведомления о выходе)
        pollTimer:    null,      // ID интервала авто-опроса (канал 3)
    };

    // Cooldown между повторными уведомлениями (защита от флуда)
    const FT_COOLDOWN_MS = 60 * 1000; // 1 минута

    // Частота авто-опроса updatePlayerList() — канал 3.
    // 1 сек: мгновенная реакция на вход/выход друга.
    const FT_POLL_MS = 1 * 1000;


    // ── Нормализация ника ──────────────────────────────────────
    // "Иван_Петров" → "иван петров", "Иван Петров" → "иван петров"
    function _ftNorm(nick) {
        return (nick || '').replace(/_/g, ' ').trim().toLowerCase();
    }

    // ── Сравнение ников (поддерживает частичный ввод) ─────────
    function _ftMatch(playerNick, watched) {
        const pn = _ftNorm(playerNick);
        return pn === watched
            || pn.includes(watched)
            || watched.includes(pn);
    }

    // ── Уведомление в чат игры ────────────────────────────────
    function _ftChatNotify(msg) {
        try {
            if (typeof window.onChatMessage === 'function') {
                window.onChatMessage(
                    `{9999FF}[TRACKER] {FFFFFF}${msg}`,
                    '0xFFFFFF'
                );
            }
        } catch (e) { /* тихо */ }
    }

    // ── Добавить в слежение ───────────────────────────────────
    function _ftAdd(rawNick) {
        const norm = _ftNorm(rawNick);
        if (!norm) return;
        const isNew = !ft.watchList.has(norm);
        ft.watchList.add(norm);

        // Запустить авто-опрос (канал 3) если ещё не запущен
        _ftEnsurePoll();

        const listStr = [...ft.watchList].join(', ') || '—';
        _ftChatNotify(`Слежение: +${rawNick}`);
        sendToTelegram(
            `👁 <b>Слежение добавлено — ${displayName}</b>\n` +
            `🎯 Ник: <code>${rawNick}</code>\n` +
            `📋 Список [${ft.watchList.size}]: ${listStr}`,
            false, null
        );
        debugLog(`[TRACKER] Добавлен: "${norm}" (${isNew ? 'новый' : 'уже был в списке'})`);
    }

    // ── Убрать из слежения ────────────────────────────────────
    function _ftRemove(rawNick) {
        const norm    = _ftNorm(rawNick);
        const existed = ft.watchList.delete(norm);
        ft.onlineNow.delete(norm);
        delete ft.lastNotifyTs[norm];
        delete ft.lastLevel[norm];
        delete ft.lastSeenNick[norm];

        // Если список опустел — останавливаем авто-опрос
        if (!ft.watchList.size) _ftStopPoll();

        if (existed) {
            _ftChatNotify(`Слежение: −${rawNick}`);
            sendToTelegram(
                `🗑 <b>Слежение удалено — ${displayName}</b>\n` +
                `❌ Ник: <code>${rawNick}</code>`,
                false, null
            );
        } else {
            _ftChatNotify(`Не найден в списке: ${rawNick}`);
        }
        debugLog(`[TRACKER] Удалён: "${norm}" (был в списке: ${existed})`);
    }

    // ── Показать список → Telegram ────────────────────────────
    function _ftList() {
        const list = [...ft.watchList];
        if (!list.length) {
            sendToTelegram(
                `👁 <b>Список слежения пуст — ${displayName}</b>\n` +
                `<i>Добавьте ник командой /check Имя_Фамилия</i>`,
                false, null
            );
        } else {
            const rows = list.map((n, i) => {
                const status = ft.onlineNow.has(n) ? ' 🟢 онлайн' : ' ⚫ офлайн';
                return `${i + 1}. <code>${n}</code>${status}`;
            });
            sendToTelegram(
                `👁 <b>Список слежения [${list.length}] — ${displayName}</b>\n` +
                rows.join('\n'),
                false, null
            );
        }
        _ftChatNotify('Список → Telegram');
        debugLog(`[TRACKER] /checklist отправлен (${ft.watchList.size} ников)`);
    }

    // ── Анализ входящих данных ────────────────────────────────
    // Принимает данные из любого канала.
    // Формат (из PlayersOnline.js / onUpdatePlayersList):
    //   JSON-строка или объект:
    //   {
    //     count?: number, serverName?: string,
    //     local:   { id, name, ping, level?, ... },
    //     players: [{ id, name, ping, level?, ... }, ...]
    //   }
    function _ftCheck(rawData) {
        if (!ft.watchList.size) return;

        try {
            const data = (typeof rawData === 'string')
                ? JSON.parse(rawData)
                : rawData;
            if (!data) return;

            // ── Собираем всех игроков из снимка (имя + уровень) ──
            const allPlayers = [];
            if (data.local && data.local.name) {
                allPlayers.push({
                    name:  data.local.name,
                    level: Number(data.local.level) || 0
                });
            }
            if (Array.isArray(data.players)) {
                data.players.forEach(p => {
                    if (p && p.name) allPlayers.push({
                        name:  p.name,
                        level: Number(p.level) || 0
                    });
                });
            }

            const now = Date.now();
            for (const watched of ft.watchList) {
                const matchedPlayer = allPlayers.find(p => _ftMatch(p.name, watched));
                const wasOnline     = ft.onlineNow.has(watched);

                if (matchedPlayer) {
                    // ── Игрок в списке — обновляем регистр ника ──────
                    ft.lastSeenNick[watched] = matchedPlayer.name;
                    const displayNick = matchedPlayer.name.replace(/_/g, ' ');
                    const currLevel   = Number(matchedPlayer.level) || 0;

                    if (!wasOnline) {
                        // ── Новый заход ───────────────────────────────
                        ft.onlineNow.add(watched);
                        ft.lastLevel[watched] = currLevel;
                        const lastTs = ft.lastNotifyTs[watched] || 0;
                        if ((now - lastTs) > FT_COOLDOWN_MS) {
                            ft.lastNotifyTs[watched] = now;
                            if (currLevel === 0) {
                                debugLog(`[TRACKER] 🔐 "${displayNick}" зашёл — авторизация`);
                                _ftChatNotify(`🔐 ${displayNick} зашёл (авторизация)`);
                                sendToTelegram(
                                    `🔐 <b>Игрок зашёл — ${displayName}</b>\n` +
                                    `👤 <code>${displayNick}</code> находится на авторизации`,
                                    false, null
                                );
                            } else {
                                // Редкий случай: появился сразу авторизованным
                                debugLog(`[TRACKER] ✅ "${displayNick}" зашёл — сразу на сервере (level ${currLevel})`);
                                _ftChatNotify(`✅ ${displayNick} зашёл в игру`);
                                sendToTelegram(
                                    `✅ <b>Игрок зашёл — ${displayName}</b>\n` +
                                    `👤 <code>${displayNick}</code> находится на сервере`,
                                    false, null
                                );
                            }
                        } else {
                            debugLog(`[TRACKER] "${watched}" онлайн, но cooldown — не спамим`);
                        }

                    } else {
                        // ── Игрок уже онлайн — проверяем переход level 0 → >0 ──
                        const prevLevel = ft.lastLevel[watched] ?? 0;
                        if (prevLevel === 0 && currLevel > 0) {
                            // ── Авторизовался (level 0 → level > 0) ──
                            ft.lastLevel[watched] = currLevel;
                            debugLog(`[TRACKER] ✅ "${displayNick}" авторизовался на сервере (level ${currLevel})`);
                            _ftChatNotify(`✅ ${displayNick} авторизовался`);
                            sendToTelegram(
                                `✅ <b>Игрок авторизовался — ${displayName}</b>\n` +
                                `👤 <code>${displayNick}</code> находится на сервере`,
                                false, null
                            );
                        } else {
                            // Просто обновляем уровень (без уведомления)
                            // FIX: не перезаписываем level > 0 нулём — Канал 1 на Hassle не несёт level
                            if (currLevel > 0) {
                                ft.lastLevel[watched] = currLevel;
                            }
                            // Если currLevel === 0 — это Канал 1 без данных, не трогаем
                        }
                    }
                    // level > 0 → 0 в норме невозможно, игнорируем

                } else if (wasOnline) {
                    // ── Игрок вышел ──────────────────────────────────
                    ft.onlineNow.delete(watched);
                    delete ft.lastLevel[watched];
                    delete ft.lastNotifyTs[watched]; // сбрасываем cooldown — следующий вход всегда уведомит
                    const rawLeave = ft.lastSeenNick[watched] || watched;
                    delete ft.lastSeenNick[watched];
                    const leaveNick = rawLeave.replace(/_/g, ' ');
                    debugLog(`[TRACKER] 💤 "${leaveNick}" покинул игру`);
                    _ftChatNotify(`💤 ${leaveNick} покинул игру`);
                    sendToTelegram(
                        `💤 <b>Игрок вышел — ${displayName}</b>\n` +
                        `👤 <code>${leaveNick}</code> покинул игру`,
                        false, null
                    );
                }
            }

        } catch (e) {
            debugLog(`[TRACKER] Ошибка _ftCheck: ${e.message}`);
        }
    }


    // ═══════════════════════════════════════════════════════════
    //  КАНАЛ 3: Авто-опрос window.updatePlayerList()
    //
    //  Вызываем updatePlayerList() каждую секунду пока watchList
    //  не пуст. Это даёт быстрое срабатывание Канала 1 (вход/
    //  выход без level). Level приходит отдельно через Канал 2.
    //
    //  Таймер запускается при первом /check и останавливается
    //  когда watchList становится пустым.
    // ═══════════════════════════════════════════════════════════
    function _ftEnsurePoll() {
        if (ft.pollTimer !== null) return; // уже запущен
        ft.pollTimer = setInterval(() => {
            if (!ft.watchList.size) {
                _ftStopPoll();
                return;
            }
            try {
                if (typeof window.updatePlayerList === 'function') {
                    window.updatePlayerList();
                }
            } catch (e) {
                debugLog(`[TRACKER] poll err: ${e.message}`);
            }
        }, FT_POLL_MS);
        debugLog(`[TRACKER] Авто-опрос запущен (каждые ${FT_POLL_MS / 1000} сек)`);
    }

    function _ftStopPoll() {
        if (ft.pollTimer === null) return;
        clearInterval(ft.pollTimer);
        ft.pollTimer = null;
        debugLog('[TRACKER] Авто-опрос остановлен (watchList пуст)');
        // getInterfaceStatus-хук сам перестанет подделывать статус,
        // т.к. проверяет ft.watchList.size > 0
    }


    // ═══════════════════════════════════════════════════════════
    //  КАНАЛ 1: window.onUpdatePlayersList
    //
    //  Движок вызывает этот глобальный колбэк каждый раз когда
    //  кто-то дёрнул window.updatePlayerList():
    //    • PlayersOnline.vue — раз в 1 сек (когда открыт)
    //    • mvdF.js           — раз в 30 сек (всегда)
    //    • Наш авто-опрос   — раз в 1 сек (Канал 3, когда watchList не пуст)
    //
    //  На Hassle: данные приходят БЕЗ поля level.
    //  Level детектируется только через Канал 2.
    // ═══════════════════════════════════════════════════════════
    const _ftOrigOnUpdatePlayers = window.onUpdatePlayersList;
    window.onUpdatePlayersList = function (e) {
        try { if (!__c2Stale()) _ftCheck(e); } catch (err) {
            debugLog(`[TRACKER] onUpdatePlayersList err: ${err.message}`);
        }
        if (typeof _ftOrigOnUpdatePlayers === 'function') {
            return _ftOrigOnUpdatePlayers.apply(this, arguments);
        }
    };


    // ═══════════════════════════════════════════════════════════
    //  КАНАЛ 2: window.interface('PlayersOnline') Proxy  [FIXED]
    //
    //  КАК РАБОТАЕТ:
    //  Оборачиваем window.interface() в Proxy. При любом вызове
    //  window.interface('PlayersOnline') — независимо от того,
    //  смонтирован компонент или нет — возвращаем прокси-объект,
    //  который перехватывает setPlayersOnlineData и
    //  setInterfaceParams и прогоняет данные через _ftCheck().
    //
    //  ПОЧЕМУ БЫЛ БАГ НА HASSLE MOBILE:
    //  Когда PlayersOnline не открыт, window.interface('PlayersOnline')
    //  возвращает false (не null). Старый код проверял inst == null,
    //  что не ловило false, и следующая строка
    //    typeof inst.setPlayersOnlineData
    //  бросала TypeError — движок замолкал и переставал слать данные.
    //
    //  ЧТО ИСПРАВЛЕНО:
    //  Теперь прокси возвращается ВСЕГДА:
    //    • Если компонент смонтирован (inst — Vue-объект) →
    //      target = inst, методы перехватываются + форвардятся.
    //    • Если не смонтирован (inst = false/null/undefined) →
    //      target = {}, создаём виртуальный таргет.
    //      Hassle-движок вызывает setPlayersOnlineData() на нём,
    //      мы перехватываем данные с level и зовём _ftCheck().
    //
    //  КОГДА РАБОТАЕТ:
    //  • Hassle mobile — PlayersOnline НЕ открыт (основной кейс).
    //  • Hassle/Legacy — PlayersOnline открыт пользователем.
    //  • Любой движок, когда другой скрипт дёргает interface().
    //
    //  КОГДА НЕ РАБОТАЕТ:
    //  • Legacy PC — кэширует ссылку на компонент при старте,
    //    не вызывает window.interface() повторно. Там достаточно
    //    Канала 1 + 3.
    //
    //  PlayersOnline.js expose():
    //    { setPlayersOnlineData(json), setInterfaceParams(json) }
    //  Формат данных: JSON-строка или объект
    //    { count, serverName, local: {name, level, ...}, players: [{name, level, ...}] }
    // ═══════════════════════════════════════════════════════════
    (function _ftSetupInterfaceProxy() {
        try {
            // FIX: оригинал запоминаем ОДИН раз на window, а Load.js (hassleCleanupHooks) возвращает его перед перезагрузкой.
            // Раньше каждый /reload наслаивал ещё одну обёртку поверх прежней: window.interface() вызывается игрой постоянно,
            // цепочка росла с каждой перезагрузкой (тормоза), а чтение профиля MainMenu шло через стопку старых обёрток.
            if (typeof window._hassleOrig_interface !== 'function' && typeof window.interface === 'function') {
                window._hassleOrig_interface = window.interface;
            }
            const _origIface = window._hassleOrig_interface;
            if (typeof _origIface !== 'function') {
                debugLog('[TRACKER] window.interface не найден — Proxy пропущен');
                return;
            }

            window.interface = function (name) {
                const inst = _origIface.apply(this, arguments);

                // Перехватываем только PlayersOnline
                if (name !== 'PlayersOnline') return inst;

                // ── FIX: раньше здесь был `inst == null` — не ловило false.
                // Теперь: если компонент смонтирован — используем его как таргет,
                // иначе создаём пустой объект-заглушку. Прокси возвращается ВСЕГДА.
                const realInst = (inst !== null && inst !== undefined && inst !== false)
                    ? inst
                    : null;

                return new Proxy(realInst || {}, {
                    get(target, prop) {
                        if (
                            prop === 'setPlayersOnlineData' ||
                            prop === 'setInterfaceParams'
                        ) {
                            return function () {
                                // Прогоняем данные через трекер (здесь есть level!)
                                try { if (!__c2Stale()) _ftCheck(arguments[0]); } catch (e) {
                                    debugLog(`[TRACKER] PO Proxy err: ${e.message}`);
                                }
                                // Если компонент реально смонтирован — зовём оригинал
                                // чтобы Vue-компонент тоже обновил UI
                                if (realInst) {
                                    const fn = realInst[prop];
                                    if (typeof fn === 'function') {
                                        return fn.apply(realInst, arguments);
                                    }
                                }
                            };
                        }
                        // Остальные свойства — из реального компонента или undefined
                        return realInst ? realInst[prop] : undefined;
                    }
                });
            };

            debugLog('[TRACKER] Канал 2: window.interface Proxy установлен (PlayersOnline, Hassle-ready)');
        } catch (e) {
            debugLog(`[TRACKER] Ошибка установки interface Proxy: ${e.message}`);
        }
    })();


    // ═══════════════════════════════════════════════════════════
    //  ХУК getInterfaceStatus — говорим движку Hassle, что
    //  PlayersOnline «открыт», пока watchList не пуст.
    //  Это заставляет движок слать setPlayersOnlineData (с level)
    //  даже когда вкладка физически закрыта.
    // ═══════════════════════════════════════════════════════════
    (function _ftHookInterfaceStatus() {
        try {
            // FIX: то же, что и для window.interface — оригинал один раз на window, чтобы хуки не копились при /reload
            if (typeof window._hassleOrig_getInterfaceStatus !== 'function' && typeof window.getInterfaceStatus === 'function') {
                window._hassleOrig_getInterfaceStatus = window.getInterfaceStatus;
            }
            const _origStatus = window._hassleOrig_getInterfaceStatus;
            if (typeof _origStatus !== 'function') {
                debugLog('[TRACKER] getInterfaceStatus не найден — хук пропущен');
                return;
            }
            window.getInterfaceStatus = function (name) {
                if (name === 'PlayersOnline' && ft.watchList.size > 0) {
                    return true; // движок будет слать level-данные через Канал 2
                }
                return _origStatus.apply(this, arguments);
            };
            debugLog('[TRACKER] getInterfaceStatus hook установлен (PlayersOnline always-open trick)');
        } catch (e) {
            debugLog(`[TRACKER] Ошибка хука getInterfaceStatus: ${e.message}`);
        }
    })();


    // ═══════════════════════════════════════════════════════════
    //  ХУК: window.sendChatInput — команды в чате игры
    //  Цепочка: этот хук → ZAVOD-хук → оригинал sendChatInput
    // ═══════════════════════════════════════════════════════════
    const _ftOrigChat = window.sendChatInput;
    window.sendChatInput = function (input) {
        if (typeof input === 'string') {
            const raw   = input.trim();
            const parts = raw.split(/\s+/);
            const cmd   = (parts[0] || '').toLowerCase();

            if (cmd === '/check' && parts.length >= 2) {
                _ftAdd(parts.slice(1).join(' '));
                return; // не передаём в игру
            }
            if (cmd === '/uncheck' && parts.length >= 2) {
                _ftRemove(parts.slice(1).join(' '));
                return;
            }
            if (cmd === '/checklist') {
                _ftList();
                return;
            }
        }
        return (typeof _ftOrigChat === 'function')
            ? _ftOrigChat.apply(this, arguments)
            : undefined;
    };


    // ═══════════════════════════════════════════════════════════
    //  ХУК: processUpdates — команды из Telegram
    //  /check Иван Петров      /check_Иван_Петров
    //  /uncheck Иван Петров    /uncheck_Иван_Петров
    //  /checklist
    // ═══════════════════════════════════════════════════════════
    const _ftOrigProcUpd = processUpdates;
    processUpdates = function (updates) {
        const pass = [];

        for (const upd of updates) {
            let consumed = false;

            if (upd.message && upd.message.text) {
                const msgText   = upd.message.text.trim();
                const msgChatId = String(upd.message.chat.id);

                if (config.chatIds.includes(msgChatId)) {

                    // /check Иван Петров  или  /check_Иван_Петров
                    // Отрицательный lookahead: не матчить /checklist
                    const addM = msgText.match(/^\/check(?!list)[_ ](.+)$/i);
                    if (addM) {
                        _ftAdd(addM[1].trim().replace(/_/g, ' '));
                        config.lastUpdateId = upd.update_id;
                        setSharedLastUpdateId(config.lastUpdateId);
                        consumed = true;
                    }

                    // /uncheck Иван Петров  или  /uncheck_Иван_Петров
                    if (!consumed) {
                        const remM = msgText.match(/^\/uncheck[_ ](.+)$/i);
                        if (remM) {
                            _ftRemove(remM[1].trim().replace(/_/g, ' '));
                            config.lastUpdateId = upd.update_id;
                            setSharedLastUpdateId(config.lastUpdateId);
                            consumed = true;
                        }
                    }

                    // /checklist
                    if (!consumed && /^\/checklist$/i.test(msgText)) {
                        _ftList();
                        config.lastUpdateId = upd.update_id;
                        setSharedLastUpdateId(config.lastUpdateId);
                        consumed = true;
                    }
                }
            }

            if (!consumed) pass.push(upd);
        }

        if (pass.length > 0) _ftOrigProcUpd(pass);
    };


    debugLog(
        '[TRACKER] Friend Tracker v2 загружен.\n' +
        '  Каналы: [1] onUpdatePlayersList  [2] interface Proxy (fixed)  [3] авто-опрос\n' +
        '  Команды: /check <ник> | /uncheck <ник> | /checklist\n' +
        '  Детект авторизации: lastLevel (level 0 → >0) via Канал 2'
    );

})();
// ==================== END FRIEND TRACKER MODULE ====================
// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: SOBESED (уведомления о собеседованиях/наборах)   ║
// ║  • Жёлтое SMS (FFFF00): точные шаблоны из мода (7 орг.)    ║
// ║        → "Планируется собеседование: ..."                 ║
// ║  • Синяя гос-волна (4466CC)                               ║
// ║        → "Обнаружено собеседование: ..."                  ║
// ║        несколько сообщений от одного ника в течение       ║
// ║        1 минуты → редактируем одно сообщение в TG         ║
// ║  • Кнопка "Увед. о собесе" в Функции (TG + /hb)           ║
// ║        с выбором: этот аккаунт / все аккаунты             ║
// ║  • Выбор организации: все / одна / несколько (TG-меню)    ║
// ║    Правительство, МВД, ФСИН, МО, МЗ, ТРК, МЧС             ║
// ║  • По умолчанию — ВЫКЛ (организации: все)                 ║
// ║  • После ВКЛ/ВЫКЛ — возврат сообщения к исходному         ║
// ║    виду (текст welcome + кнопки Управление и т.д.)        ║
// ╚══════════════════════════════════════════════════════════╝
// START SOBESED MODULE //
const SOBESED_SMS_COLOR = '0xFFFF00';   // жёлтые SMS
const SOBESED_GOV_COLOR = '0x4466CC';   // синяя гос-волна
const SOBESED_AGG_WINDOW_MS = 60 * 1000; // 1 минута — окно склейки по нику

if (config.sobesNotifications === undefined) config.sobesNotifications = false; // ← изначально ВЫКЛ
// Какие организации отслеживаем: 'all' или массив ключей из SOBES_ORGS
if (config.sobesOrgs === undefined) config.sobesOrgs = 'all';

// ТОЧНЫЕ тексты из мода (user_13 → events.pwn). Ничего «примерного» не ловим: строка должна
// совпасть с одной из зашитых в моде. Если сервер поменяет текст — обновить таблицы ниже.
const SOBES_ORGS = [
    { key: "gov", label: "Правительство" },
    { key: "mvd", label: "МВД" },
    { key: "fsin", label: "ФСИН" },
    { key: "mo", label: "МО" },
    { key: "mz", label: "МЗ" },
    { key: "trk", label: "ТРК" },
    { key: "mchs", label: "МЧС" }
];
const SOBES_ORG_KEYS = SOBES_ORGS.map(function (o) { return o.key; });

// Синяя гос-волна: Events:AddAlerts → Events:SendAlert. Строка в чате: «<Ранг> <Ник>: <текст>»,
// start = объявление набора, replay = напоминание, finish = завершение.
// МО = армия и Нац. гвардия (общий шаблон); у ФСБ шаблона нет.
const SOBES_ALERTS = {
    gov: [
        ["start", "Уважаемые граждане! Правительство Нижегородской области объявляет набор сотрудников."],
        ["start", "Мы гарантируем стабильную зарплату, карьерный рост и участие в развитии региона."],
        ["start", "Критерии: высшее образование, водительские права и медицинская карта."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что в данный момент проходит собеседование в Правительство Нижегородской области."],
        ["replay", "Желающим присоединиться просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в Правительство Нижегородской области завершено."],
        ["finish", "Благодарим всех, кто проявил интерес к государственной службе."]
    ],
    mvd: [
        ["start", "Уважаемые граждане! Министерство внутренних дел объявляет набор сотрудников."],
        ["start", "Служба в полиции - это гарантия стабильной работы, уважения и возможности внести вклад в общественную безопасность."],
        ["start", "Критерии: водительские права, медицинская карта, военный билет и лицензия на оружие."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что в данный момент проходит собеседование в Министерство внутренних дел."],
        ["replay", "Желающим присоединиться просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в Министерство внутренних дел завершено."],
        ["finish", "Благодарим всех, кто проявил интерес к службе в органах правопорядка."]
    ],
    fsin: [
        ["start", "Уважаемые граждане! Федеральная служба исполнения наказаний объявляет набор на службу."],
        ["start", "Работа в ФСИН - это стабильность, дисциплина и участие в обеспечении правопорядка."],
        ["start", "Критерии: водительские права, медицинская карта, военный билет и лицензия на оружие."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что проходит собеседование в ФСИН."],
        ["replay", "Желающим поступить на службу прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в ФСИН завершено. Благодарим за интерес к службе в системе исполнения наказаний."]
    ],
    mo: [
        ["start", "Уважаемые граждане! Министерство обороны объявляет набор добровольцев."],
        ["start", "Служба в армии — это долг, честь и гарантия достойного будущего."],
        ["start", "Критерии: хорошая физическая подготовка, медицинская карта и водительские права."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что в данный момент проходит собеседование в Министерство обороны."],
        ["replay", "Желающим пройти отбор просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в Министерство обороны завершено. Благодарим всех, кто готов служить на благо Родины."]
    ],
    mz: [
        ["start", "Уважаемые граждане! Министерство здравоохранения объявляет набор сотрудников."],
        ["start", "Работа в системе здравоохранения — это помощь людям, стабильность и развитие профессиональных навыков."],
        ["start", "Критерии: медицинская карта и водительские права."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что в данный момент проходит собеседование в Министерство здравоохранения."],
        ["replay", "Желающим присоединиться просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в Министерство здравоохранения завершено. Благодарим за интерес к медицинской службе."]
    ],
    trk: [
        ["start", "Телерадиокомпания 'Ритм' приглашает творческих и инициативных людей присоединиться к нашему коллективу."],
        ["start", "Работа у нас - это возможность реализовать себя в сфере медиа, стабильный доход..."],
        ["start", "... и участие в создании информационного контента."],
        ["start", "Критерии: прописка от 4 лет, грамотная речь, медицинская карта и водительские права."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Напоминаем, что в данный момент проходит собеседование в телерадиокомпанию 'Ритм'."],
        ["replay", "Желающим присоединиться просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в ТРК 'Ритм' завершено. Благодарим всех, кто хочет внести вклад в развитие региональных СМИ."]
    ],
    mchs: [
        ["start", "Уважаемые граждане! Министерство по чрезвычайным ситуациям объявляет набор спасателей."],
        ["start", "Служба в МЧС — это готовность прийти на помощь, стабильность и работа в сплочённой команде."],
        ["start", "Критерии: физическая подготовка, медицинская карта и водительские права."],
        ["start", "Ждём всех желающих в месте проведения собеседования."],
        ["replay", "Уважаемые граждане! Напоминаем, что проходит собеседование в Министерство по чрезвычайным ситуациям."],
        ["replay", "Желающим присоединиться просьба прибыть к месту проведения собеседования."],
        ["finish", "Собеседование в МЧС завершено. Благодарим всех, кто готов защищать жизни и помогать в экстренных ситуациях."]
    ]
};
// Жёлтое SMS при СОЗДАНИИ собеседования: Events:SendSMSOfCreation, получают только игроки
// без организации. Строка: «SMS: <текст>. Отправитель: <Ник> [т. N]»; %02d:%02d = время начала.
const SOBES_SMS_TPL = [
    ["gov", "Правительство Нижегородской области проводит собеседование сегодня в %02d:%02d. Подробнее по телефону."],
    ["mvd", "МВД объявляет набор. Собеседование сегодня в %02d:%02d. Подробнее по телефону"],
    ["fsin", "ФСИН проводит набор. Приходите сегодня в %02d:%02d. к зданию ФСИН. Подробнее по телефону"],
    ["mo", "Минобороны ждёт добровольцев сегодня в %02d:%02d. в военкомате. Подробнее по телефону"],
    ["mz", "Мин. здрав. ищет сотрудников! Собеседование сегодня в %02d:%02d. в больнице. Подробнее по телефону"],
    ["trk", "ТРК Ритм ищет кадры! Собеседование сегодня в %02d:%02d. в редакции. Подробнее по телефону"],
    ["mchs", "МЧС набирает спасателей. Собеседование сегодня в %02d:%02d. в здании МЧС. Подробнее по телефону"]
];

function _sobesNorm(str) { return String(str).replace(/\s+/g, ' ').trim(); }
// плоская таблица шаблонов гос-волны
const _SOBES_ALERT_FLAT = [];
Object.keys(SOBES_ALERTS).forEach(function (org) {
    SOBES_ALERTS[org].forEach(function (pr) { _SOBES_ALERT_FLAT.push({ org: org, type: pr[0], text: _sobesNorm(pr[1]) }); });
});
// регэкспы SMS строятся из тех же шаблонов: спецсимволы экранируем, %02d:%02d → (\d{2}):(\d{2})
const _SOBES_SMS_RE = SOBES_SMS_TPL.map(function (pr) {
    const body = _sobesNorm(pr[1]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').split('%02d').join('(\\d{2})');
    return { org: pr[0], re: new RegExp('^SMS: ' + body + '\\. Отправитель: (.+?) \\[т\\. (\\d+)\\]') };
});

function _sobesOrgLabel(key) {
    const o = SOBES_ORGS.find(function (x) { return x.key === key; });
    return o ? o.label : null;
}
// Строка гос-волны → { orgs: [организации с таким текстом], type } или null (текст не из шаблонов).
// Часть строк общая для нескольких организаций («Ждём всех желающих…», «Желающим присоединиться…»,
// «Критерии…» у МВД и ФСИН) — тогда organizations несколько, а какая именно, решает пачка.
function _sobesMatchAlert(text) {
    const t = _sobesNorm(text);
    let c = _SOBES_ALERT_FLAT.filter(function (x) { return x.text === t; });
    // строка могла прийти обрезанной (лимит длины сообщения) — принимаем начало известной строки
    if (!c.length && t.length >= 30) c = _SOBES_ALERT_FLAT.filter(function (x) { return x.text.indexOf(t) === 0; });
    if (!c.length) return null;
    const type = c[0].type;
    if (c.some(function (x) { return x.type !== type; })) return null;
    const orgs = [];
    c.forEach(function (x) { if (orgs.indexOf(x.org) === -1) orgs.push(x.org); });
    return { orgs: orgs, type: type };
}
// SMS → ключ организации или null (обычная SMS от игрока)
function _sobesMatchSms(clean) {
    const t = _sobesNorm(clean);
    for (const x of _SOBES_SMS_RE) { if (x.re.test(t)) return x.org; }
    return null;
}

function _sobesOrgAllowed(key) {
    if (config.sobesOrgs === 'all' || !Array.isArray(config.sobesOrgs) || !config.sobesOrgs.length) return true;
    return config.sobesOrgs.indexOf(key) !== -1;
}
function _sobesOrgsText() {
    if (config.sobesOrgs === 'all' || !Array.isArray(config.sobesOrgs) || !config.sobesOrgs.length) return 'все';
    return config.sobesOrgs.map(_sobesOrgLabel).filter(Boolean).join(', ');
}
// Для рассылки: приёмник #HBGLOBAL разбирает значение как \w+ → разделитель '_' (запятые нельзя)
function _sobesOrgsToVal() {
    return (config.sobesOrgs === 'all' || !Array.isArray(config.sobesOrgs) || !config.sobesOrgs.length)
        ? 'all' : config.sobesOrgs.join('_');
}
function _sobesOrgsFromVal(val) {
    if (!val || val === 'all') return 'all';
    const arr = String(val).split('_').filter(function (k) { return SOBES_ORG_KEYS.indexOf(k) !== -1; });
    return arr.length ? arr : 'all';
}
// Клик по организации в меню: из режима «все» → выбрана только она; снятие последней → снова «все»
function _sobesToggleOrg(key) {
    if (key === 'all') { config.sobesOrgs = 'all'; return; }
    let cur = Array.isArray(config.sobesOrgs) ? config.sobesOrgs.slice() : [];
    const i = cur.indexOf(key);
    if (i === -1) cur.push(key); else cur.splice(i, 1);
    cur = SOBES_ORG_KEYS.filter(function (k) { return cur.indexOf(k) !== -1; }); // стабильный порядок
    config.sobesOrgs = cur.length ? cur : 'all';
}

const _sobesGovAgg = {}; // nick -> { lastTime, sender, lines[], ids[{chatId,messageId}] }

function _sobesEsc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function _sobesBuildGovMsg(entry) {
    const orgLbl = _sobesOrgLabel(entry.org);
    const head = entry.type === 'finish' ? '🏁 Собеседование завершено'
               : entry.type === 'replay' ? '🔁 Идёт собеседование'
               :                           '🏛 Обнаружено собеседование';
    return '<b>' + head + (orgLbl ? ' — ' + _sobesEsc(orgLbl) : '') + ' (' + displayName + '):</b>\n' +
           '👤 ' + _sobesEsc(entry.sender) + '\n' +
           entry.lines.map(_sobesEsc).join('\n');
}

// ── Обработка чата ───────────────────────────────────────────
function _sobesOnChat(msg, colorArg) {
    if (!config.sobesNotifications) return;
    const color = normalizeColor(colorArg);
    // {RRGGBB} — цвета; {btn:a:b:c} — кнопка-маршрут, которую мод дописывает к строкам «Ждём всех желающих…»
    const clean = _sobesNorm(String(msg).replace(/\{[0-9A-Fa-f]{6}\}/g, '').replace(/\{btn:[^}]*\}/g, ''));
    if (!clean) return;

    // 1) Жёлтое SMS — только точные шаблоны Events:SendSMSOfCreation
    if (color === SOBESED_SMS_COLOR && clean.indexOf('SMS:') === 0) {
        const smsOrg = _sobesMatchSms(clean);
        if (!smsOrg) return; // обычная SMS от игрока
        if (!_sobesOrgAllowed(smsOrg)) {
            debugLog('[SOBESED] SMS: организация ' + smsOrg + ' не выбрана → пропуск');
            return;
        }
        debugLog('[SOBESED] SMS о собеседовании (' + smsOrg + ') → уведомление');
        sendToTelegram('📅 <b>Планируется собеседование — ' + _sobesEsc(_sobesOrgLabel(smsOrg)) + ' (' + displayName + '):</b>\n' + _sobesEsc(clean), false, null);
        return;
    }

    // 2) Синяя гос-волна — только точные шаблоны Events:AddAlerts, склейка по нику в течение 1 минуты
    if (color === SOBESED_GOV_COLOR) {
        const m = clean.match(/^([^:]+?):\s*([\s\S]+)$/);
        if (!m) return;
        const senderFull = m[1].trim();
        const text       = m[2].trim();
        const nickM = senderFull.match(/([A-Za-z]+_[A-Za-z]+)/);
        const nick  = nickM ? nickM[1] : null;
        // FIX: игнорируем сообщения без ника (свалка, системные и т.д.)
        if (!nick) {
            debugLog('[SOBESED] Гос-волна без ника → игнорируем');
            return;
        }
        const hit = _sobesMatchAlert(text);
        if (!hit) {
            debugLog('[SOBESED] Гос-волна от ' + nick + ': текст не из шаблонов собеседований → игнорируем');
            return;
        }

        const now = Date.now();
        let entry = _sobesGovAgg[nick];
        const inWin = !!(entry && (now - entry.lastTime) <= SOBESED_AGG_WINDOW_MS);

        // Организация: если текст есть только у одной — она; если текст общий — из пачки этого же ника
        // (первая строка пачки всегда содержит название организации). Нет контекста → неизвестна.
        let org = null;
        if (hit.orgs.length === 1) org = hit.orgs[0];
        else if (inWin && hit.orgs.indexOf(entry.org) !== -1) org = entry.org;

        if (!_sobesOrgAllowed(org)) {
            // запоминаем пачку, чтобы её общие строки тоже глушились
            _sobesGovAgg[nick] = { lastTime: now, sender: senderFull, lines: [], ids: [], org: org, type: hit.type, skipped: true };
            debugLog('[SOBESED] Гос-волна от ' + nick + ': организация ' + (org || '?') + ' не выбрана → пропуск');
            return;
        }

        // FIX: убрали проверку entry.ids.length из условия.
        // Причина: три части собеседования приходят за доли секунды. sendToTelegram
        // асинхронный (XHR), поэтому callback с messageId ещё не вернулся когда
        // приходят 2-е и 3-е сообщения → entry.ids пуст → старый код шёл в else
        // и отправлял новое сообщение вместо редактирования существующего.
        // Теперь: проверяем только окно времени; если IDs ещё нет — буферизуем
        // строки, а callback сам сделает editMessageText после получения ID.
        if (inWin && !entry.skipped && entry.org === org && entry.type === hit.type) {
            // Пришло ещё сообщение той же пачки (тот же ник, организация и тип) в окне 1 мин
            entry.lastTime = now;
            entry.lines.push(text);
            if (entry.ids.length) {
                // ID уже есть → редактируем сразу
                const full = _sobesBuildGovMsg(entry);
                entry.ids.forEach(function (id) { editMessageText(id.chatId, id.messageId, full); });
                debugLog('[SOBESED] Гос-волна от ' + nick + ' → редактируем сообщение');
            } else {
                // Callback ещё не вернул ID — строки уже в entry.lines,
                // callback сам отредактирует когда получит ID
                debugLog('[SOBESED] Гос-волна от ' + nick + ' → буферизуем (ID ещё не получен)');
            }
        } else {
            entry = { lastTime: now, sender: senderFull, lines: [text], ids: [], org: org, type: hit.type };
            _sobesGovAgg[nick] = entry;
            debugLog('[SOBESED] Гос-волна от ' + nick + ' (' + (org || '?') + ', ' + hit.type + ') → новое сообщение');
            sendToTelegram(_sobesBuildGovMsg(entry), false, null, function (chatId, messageId) {
                entry.ids.push({ chatId: chatId, messageId: messageId });
                // FIX: если пока ждали callback накопились ещё строки → редактируем
                if (entry.lines.length > 1) {
                    editMessageText(chatId, messageId, _sobesBuildGovMsg(entry));
                    debugLog('[SOBESED] Callback: редактируем после получения ID (строк: ' + entry.lines.length + ')');
                }
            });
        }
    }
}

// ── Встраиваемся в цепочку OnChatAddMessage ──────────────────
// ⚠️ FIX для Load.js (WAIT_CODE2): Code2.js eval'ится РАНЬШЕ, чем
// Load.js вызовет __botInit() → initializeChatMonitor(), которая
// делает `window.OnChatAddMessage = function(...)` и перезаписывает
// обёртку, поставленную при eval. Поэтому ставим обёртку сразу
// (если обработчик уже есть) И патчим initializeChatMonitor, чтобы
// восстанавливать обёртку после каждого её вызова (включая retry).
function _sobesInstallChatHook() {
    const cur = window.OnChatAddMessage;
    if (typeof cur === 'function' && !cur.__sobesWrapped) {
        const wrapped = function (e, colorArg, t) {
            cur.call(this, e, colorArg, t);
            try { if (!__c2Stale()) _sobesOnChat(String(e), colorArg); } catch (err) { debugLog('[SOBESED] Ошибка: ' + err.message); }
        };
        wrapped.__sobesWrapped = true;
        window.OnChatAddMessage = wrapped;
        debugLog('[SOBESED] ✅ Хук OnChatAddMessage установлен');
    }
}
// 1) Бот уже инициализирован (запуск без WAIT_CODE2) — wrap сразу
_sobesInstallChatHook();
// 2) Инициализация впереди (Load.js) — перехватываем момент
if (typeof initializeChatMonitor === 'function' && !initializeChatMonitor.__sobesPatched) {
    const _sobesOrigInitMonitor = initializeChatMonitor;
    const patchedInitMonitor = function () {
        const res = _sobesOrigInitMonitor.apply(this, arguments);
        _sobesInstallChatHook(); // восстанавливаем обёртку после перезаписи
        return res;
    };
    patchedInitMonitor.__sobesPatched = true;
    initializeChatMonitor = patchedInitMonitor;
    debugLog('[SOBESED] ✅ initializeChatMonitor пропатчена — хук переживёт перезапись');
}

// ── Глобальный broadcast toggle_sobes ────────────────────────
const _sobesOrigHandleGlobal = handleGlobalBroadcastCommand;
handleGlobalBroadcastCommand = function (cmd, val, fromBroadcast) {
    if (cmd === 'toggle_sobes') {
        const isOn = val === 'on';
        config.sobesNotifications = isOn;
        showScreenNotification("Hassle", '[Global] Собес ' + (isOn ? 'ВКЛ' : 'ВЫКЛ'));
        sendToTelegram((isOn ? '🔔' : '🔕') + ' <b>Увед. о собесе ' + (isOn ? 'ВКЛ' : 'ВЫКЛ') + ' (' + displayName + ')</b>', true, null);
        if (fromBroadcast) sendWelcomeMessage(true); // получатели тоже возвращаются к welcome
        debugLog('[GLOBAL] Применена команда: toggle_sobes = ' + val);
        return;
    }
    if (cmd === 'sobes_orgs') {
        config.sobesOrgs = _sobesOrgsFromVal(val);
        showScreenNotification("Hassle", '[Global] Собес: ' + _sobesOrgsText());
        debugLog('[GLOBAL] Применена команда: sobes_orgs = ' + val);
        return; // тихо: без сообщения в TG, чтобы N аккаунтов не спамили на каждый клик
    }
    return _sobesOrigHandleGlobal(cmd, val, fromBroadcast);
};

// ── Telegram-меню: кнопка в "Функции" + выбор скоупа ─────────
showFunctionsMenu = function (chatId, messageId, uniqueIdParam) {
    const uid = uniqueIdParam || uniqueId;
    if (!config.accountInfo.nickname) {
        sendToTelegram('❌ <b>Ошибка ' + displayName + '</b>\nНик не определен', false, null);
        return;
    }
    const isPaused = !!window.getInterfaceStatus("PauseMenu");
    const isAutoLoginDisabled = hbOfflineByButton();
    const pauseLabel     = isPaused ? "▶️ Выйти с паузы" : "⏸️ Уйти на паузу";
    const pauseStyle     = isPaused ? 'success' : 'danger';
    const autoLoginLabel = isAutoLoginDisabled ? "✅ Зайти" : "🔌 Отключиться";
    const autoLoginStyle = isAutoLoginDisabled ? 'success' : 'danger';
    const kacStyle       = config.kacAutoReply ? 'success' : 'danger';
    const afkActive      = !!(config.afkCycle && config.afkCycle.active);
    const afkStyle       = afkActive ? 'success' : 'danger';
    const otygrovkaStyle = globalState.otygrovkaAuto ? 'success' : 'danger';
    const sobesStyle     = config.sobesNotifications ? 'success' : 'danger';
    const replyMarkup = {
        inline_keyboard: [
            [createButton("🚶 Движение", `func_action_movement_local_${uid}`)],
            [createButton(`🛡️ КАЧ/ЗП автоответ ${config.kacAutoReply ? '🟢' : '🔴'}`, `func_select_kac_${uid}`, kacStyle)],
            [createButton(`🌙 AFK Ночь ${afkActive ? '🟢' : '🔴'}`, `func_select_afk_${uid}`, afkStyle)],
            [createButton(`🎭 Отыгровка 27 мин ${globalState.otygrovkaAuto ? '🟢' : '🔴'}`, `func_select_otygrovka_${uid}`, otygrovkaStyle)],
            [createButton(`🏛 Увед. о собесе ${config.sobesNotifications ? '🟢' : '🔴'}`, `sobes_scope_${uid}`, sobesStyle)],
            [createButton("📝 Написать в чат", `request_chat_message_${uid}`)],
            [createButton(pauseLabel, `func_select_pause_${uid}`, pauseStyle), createButton(autoLoginLabel, `func_select_autologin_${uid}`, autoLoginStyle)],
            [createButton(`🔑 Автовход ${autoLoginConfig.enabled ? '🟢' : '🔴'}`, `func_select_alogin_${uid}`, autoLoginConfig.enabled ? 'success' : 'danger')],
            [createButton("⬅️ Вернуться назад", `show_controls_${uid}`)]
        ]
    };
    // текст возвращается, если до этого его перезаписало другое меню (собес, настройки, отыгровка...)
    if (typeof _ctlShowMenu === 'function') _ctlShowMenu(chatId, messageId, replyMarkup);
    else editMessageReplyMarkup(chatId, messageId, replyMarkup);
};

function showSobesScopeMenu(chatId, messageId, uid) {
    editMessageText(chatId, messageId, '🏛 <b>Увед. о собесе</b>\n\nДля кого применить изменения?', {
        inline_keyboard: [
            [createButton("👤 Для этого аккаунта", `sobes_action_local_${uid}`, 'primary'),
             createButton("👥 Для всех аккаунтов", `sobes_action_global_${uid}`, 'primary')],
            [createButton("⬅️ Вернуться назад", `show_functions_${uid}`)]
        ]
    });
}
function showSobesToggleMenu(chatId, messageId, scope, uid) {
    const on = config.sobesNotifications;
    editMessageText(chatId, messageId,
        '🏛 <b>Увед. о собесе</b>\nСейчас: ' + (on ? '🟢 ВКЛ' : '🔴 ВЫКЛ') +
        '\nОрганизации: ' + _sobesEsc(_sobesOrgsText()) +
        '\nСкоуп: ' + (scope === 'global' ? '👥 все аккаунты' : '👤 ' + displayName), {
        inline_keyboard: [
            [createButton("🔔 ВКЛ", `sobes_on_${scope}_${uid}`, 'success'),
             createButton("🔕 ВЫКЛ", `sobes_off_${scope}_${uid}`, 'danger')],
            [createButton("🏢 Организации: " + _sobesOrgsText(), `sobes_orgs_${scope}_${uid}`, 'primary')],
            [createButton("⬅️ Вернуться назад", `sobes_scope_${uid}`)]
        ]
    });
}
function showSobesOrgsMenu(chatId, messageId, scope, uid) {
    const isAll = _sobesOrgsText() === 'все';
    const sel = function (k) { return Array.isArray(config.sobesOrgs) && config.sobesOrgs.indexOf(k) !== -1; };
    const rows = [[createButton((isAll ? '✅ ' : '⬜ ') + 'Все организации', `sobes_ot_${scope}_all_${uid}`, isAll ? 'success' : undefined)]];
    for (let i = 0; i < SOBES_ORGS.length; i += 2) {
        rows.push(SOBES_ORGS.slice(i, i + 2).map(function (o) {
            const on = !isAll && sel(o.key);
            return createButton((on ? '✅ ' : '⬜ ') + o.label, `sobes_ot_${scope}_${o.key}_${uid}`, on ? 'success' : undefined);
        }));
    }
    rows.push([createButton("⬅️ Назад", `sobes_action_${scope}_${uid}`)]);
    editMessageText(chatId, messageId,
        '🏢 <b>Организации для собеседований</b>\nВыбрано: ' + _sobesEsc(_sobesOrgsText()) +
        '\nСкоуп: ' + (scope === 'global' ? '👥 все аккаунты' : '👤 ' + displayName) +
        '\n\nНажимайте на организации, чтобы включать/выключать. Снять все = «Все организации».',
        { inline_keyboard: rows });
}

// ── Перехват callback'ов sobes_* в processUpdates ────────────
function _sobesParseUid(data) {
    let mm = data.match(/^sobes_ot_(?:local|global)_(?:all|gov|mvd|fsin|mo|mz|trk|mchs)_(.+)$/);
    if (mm) return mm[1];
    mm = data.match(/^sobes_orgs_(?:local|global)_(.+)$/);
    if (mm) return mm[1];
    const prefixes = ['sobes_scope_', 'sobes_action_local_', 'sobes_action_global_',
                      'sobes_on_local_', 'sobes_on_global_', 'sobes_off_local_', 'sobes_off_global_'];
    for (const p of prefixes) {
        if (data.startsWith(p)) return data.slice(p.length);
    }
    return null;
}
function _sobesHandleCallback(cq) {
    const data = cq.data;
    const chatId = cq.message.chat.id;
    const messageId = cq.message.message_id;
    const uid = _sobesParseUid(data);
    answerCallbackQuery(cq.id);
    if (typeof _ctlOnCallback === 'function') _ctlOnCallback(cq);   // исходное сообщение для «Назад»
    if (data.startsWith('sobes_scope_')) { showSobesScopeMenu(chatId, messageId, uid); return; }
    if (data.startsWith('sobes_orgs_')) {
        showSobesOrgsMenu(chatId, messageId, data.startsWith('sobes_orgs_global_') ? 'global' : 'local', uid);
        return;
    }
    if (data.startsWith('sobes_ot_')) {
        const om = data.match(/^sobes_ot_(local|global)_(all|gov|mvd|fsin|mo|mz|trk|mchs)_/);
        if (!om) return;
        _sobesToggleOrg(om[2]);
        if (om[1] === 'global') broadcastGlobalCommand('sobes_orgs', _sobesOrgsToVal()); // остальным аккаунтам
        showSobesOrgsMenu(chatId, messageId, om[1], uid); // остаёмся в меню — можно выбрать несколько
        return;
    }
    if (data.startsWith('sobes_action_')) {
        const scope = data.startsWith('sobes_action_local_') ? 'local' : 'global';
        showSobesToggleMenu(chatId, messageId, scope, uid);
        return;
    }
    // ── ВКЛ / ВЫКЛ ──
    const isOn  = data.startsWith('sobes_on_');
    const scope = data.includes('_global_') ? 'global' : 'local';
    config.sobesNotifications = isOn;
    if (scope === 'global') {
        handleGlobalBroadcastCommand('toggle_sobes', isOn ? 'on' : 'off'); // применяем у себя
        broadcastGlobalCommand('toggle_sobes', isOn ? 'on' : 'off');       // остальным
    } else {
        sendToTelegram((isOn ? '🔔' : '🔕') + ' <b>Увед. о собесе ' + (isOn ? 'ВКЛ' : 'ВЫКЛ') + ' для ' + displayName + '</b>', false, null);
    }
    // ✅ Как остальные функции: возвращаем сообщение к исходному виду —
    // текст welcome + клавиатура с "⚙️ Управление", "💰 Инфо", "🔔 Настройки"
    sendWelcomeMessage(true);
}
const _sobesOrigProcessUpdates = processUpdates;
processUpdates = function (updates) {
    const rest = [];
    for (const u of updates) {
        const cq = u.callback_query;
        if (cq && typeof cq.data === 'string' && cq.data.startsWith('sobes_') && _sobesParseUid(cq.data) === uniqueId) {
            config.lastUpdateId = u.update_id;
            setSharedLastUpdateId(config.lastUpdateId);
            try { _sobesHandleCallback(cq); } catch (e) { debugLog('[SOBESED] callback error: ' + e.message); }
            continue;
        }
        rest.push(u);
    }
    if (rest.length) _sobesOrigProcessUpdates(rest);
};

// ── /hb меню: переключатели в "Функции" и "Общие функции" ────
showHBLocalFunctionsMenu = function () {
    currentHBMenu = "local_functions";
    currentHBPage = 0;
    const statusOn = "{00FF00}[ВКЛ]";
    const statusOff = "{FF0000}[ВЫКЛ]";
    const menuItems = [
        { name: "{FFD700} > {FFFFFF}Движение", action: "movement" },
        { name: `{FFFFFF}Увед. правик ${config.govMessagesEnabled ? statusOn : statusOff}`, action: "toggle_soob_local" },
        { name: `{FFFFFF}Отслеживание ${config.trackLocationRequests ? statusOn : statusOff}`, action: "toggle_mesto_local" },
        { name: `{FFFFFF}Рация все ${config.radioOfficialNotifications ? statusOn : statusOff}`, action: "toggle_radio_local" },
        { name: `{FFFFFF}Рация фильтр ${config.radioImportantFilter ? statusOn : statusOff}`, action: "toggle_radio_filter_local" },
        { name: `{FFFFFF}Выговоры ${config.warningNotifications ? statusOn : statusOff}`, action: "toggle_warning_local" },
        { name: `{FFFFFF}Автоответ КАЧ/ЗП ${config.kacAutoReply ? statusOn : statusOff}`, action: "toggle_kac_local" },
        { name: `{FFFFFF}Увед. о собесе ${config.sobesNotifications ? statusOn : statusOff}`, action: "toggle_sobes_local" }
    ];
    let menuList = "{FFA500} < Назад <n>";
    menuItems.forEach((item) => { menuList += `${item.name}<n>`; });
    window.addDialogInQueue(`[${HB_DIALOG_IDS.LOCAL_FUNCTIONS},2,"{00BFFF}Функции","","Выбрать","Закрыть",0,0]`, menuList, 0);
};
showHBGlobalFunctionsMenu = function () {
    currentHBMenu = "global_functions";
    currentHBPage = 0;
    const statusOn = "{00FF00}[ВКЛ]";
    const statusOff = "{FF0000}[ВЫКЛ]";
    const menuItems = [
        { name: `{FFFFFF}PayDay ${config.paydayNotifications ? statusOn : statusOff}`, action: "toggle_payday" },
        { name: `{FFFFFF}Сообщ. ${config.govMessagesEnabled ? statusOn : statusOff}`, action: "toggle_soob" },
        { name: `{FFFFFF}Место ${config.trackLocationRequests ? statusOn : statusOff}`, action: "toggle_mesto" },
        { name: `{FFFFFF}Рация все ${config.radioOfficialNotifications ? statusOn : statusOff}`, action: "toggle_radio" },
        { name: `{FFFFFF}Рация фильтр ${config.radioImportantFilter ? statusOn : statusOff}`, action: "toggle_radio_filter" },
        { name: `{FFFFFF}Выговоры ${config.warningNotifications ? statusOn : statusOff}`, action: "toggle_warning" },
        { name: `{FFFFFF}Автоответ КАЧ/ЗП ${config.kacAutoReply ? statusOn : statusOff}`, action: "toggle_kac_global" },
        { name: "{FFD700} > {FFFFFF}AFK Ночь", action: "afk_night" },
        { name: `{FFFFFF}Увед. о собесе ${config.sobesNotifications ? statusOn : statusOff}`, action: "toggle_sobes_global" }
    ];
    let menuList = "{FFA500} < Назад <n>";
    menuItems.forEach((item) => { menuList += `${item.name}<n>`; });
    window.addDialogInQueue(`[${HB_DIALOG_IDS.GLOBAL_FUNCTIONS},2,"{00BFFF}Общие функции","","Выбрать","Закрыть",0,0]`, menuList, 0);
};
const _sobesOrigHBSelection = handleHBMenuSelection;
handleHBMenuSelection = function (dialogId, button, listitem) {
    if (button === 1 && dialogId === HB_DIALOG_IDS.LOCAL_FUNCTIONS && listitem === 8) {
        config.sobesNotifications = !config.sobesNotifications;
        showScreenNotification("Hassle", `Увед. о собесе ${config.sobesNotifications ? 'включены' : 'отключены'}`);
        sendToTelegram(`${config.sobesNotifications ? '🔔' : '🔕'} <b>Увед. о собесе ${config.sobesNotifications ? 'ВКЛ' : 'ВЫКЛ'} для ${displayName}</b>`, false, null);
        setTimeout(() => showHBLocalFunctionsMenu(), 100);
        return;
    }
    if (button === 1 && dialogId === HB_DIALOG_IDS.GLOBAL_FUNCTIONS && listitem === 9) {
        const val = !config.sobesNotifications;
        handleGlobalBroadcastCommand('toggle_sobes', val ? 'on' : 'off');
        broadcastGlobalCommand('toggle_sobes', val ? 'on' : 'off');
        setTimeout(() => showHBGlobalFunctionsMenu(), 100);
        return;
    }
    return _sobesOrigHBSelection(dialogId, button, listitem);
};
debugLog('[SOBESED] Модуль собеседований загружен. Статус: ' + (config.sobesNotifications ? 'ВКЛ' : 'ВЫКЛ'));
// END SOBESED MODULE //


// ==================== START INVITE AUTO-FILL v4 / ЗАПОЛНЕНИЕ ЗАЯВЛЕНИЯ ====================
(function () {
'use strict';
if (window.__inviteAutofillV4__) return;
window.__inviteAutofillV4__ = true;

// ── Пресеты вариантов ─────────────────────────────────────────────────
// Оба варианта написаны от лица персонажа (RP) под Radmir CRMP.
// Лимиты сервера: биография 50-255, качества/причина/судимость до 127, деятельность до 255.
// Нельзя символы: " ' \\ < > [ ] { } ( )
var INVITE_PRESETS = {
    1: {
        biography:      'Родился в обычной семье в городе Арзамас. С детства занимался спортом и хорошо учился. После школы окончил колледж, затем работал в нескольких организациях штата и научился общаться с людьми. Добрый и отзывчивый, всегда готов помочь. Вредных привычек нет.',
        posQualities:   'Доброта, отзывчивость, трудолюбие',
        negQualities:   'Злость, зависть, ливость',   // дословно с фото (если опечатка — поправь на "лживость")
        reasons:        'Интерес с детства, отзывчивые сотрудники, начальство',
        criminalRecord: 'Нет',
        activity:       'Трудовая, игровая, блогерская'
    },
    2: {
        biography:      'Родился в семье рабочих, детство провёл в Нижегородске. Окончил школу с хорошими оценками, отслужил в армии. Позже переехал в Арзамас, сменил несколько профессий и решил связать жизнь со службой в организации. Дисциплинирован, без вредных привычек.',
        posQualities:   'Ответственность, пунктуальность, стрессоустойчивость',
        negQualities:   'Излишняя прямолинейность, упрямство',
        reasons:        'С детства мечтаю служить обществу, хочу расти по службе и приносить пользу штату',
        criminalRecord: 'Не судим',
        activity:       'Предприниматель, владею собственным бизнесом, в свободное время занимаюсь спортом'
    }
};
var INVITE_FIELDS = ['biography', 'posQualities', 'negQualities', 'reasons', 'criminalRecord', 'activity'];

var invLeafEl     = null;
var invStatusEl   = null;
var invFormProxy  = null;
var invBtnEls     = {};   // { 1: el, 2: el }
var selectedVariant = 0;  // 0 = ничего не выбрано
var _invVisible   = false;

// ── Открыт ли Invite в режиме формы ───────────────────────────────────
function isInviteFormOpen() {
    var open = false;
    try {
        if (typeof window.getInterfaceStatus === 'function') {
            open = !!window.getInterfaceStatus('Invite');
        }
    } catch (e) {}
    if (!open) open = !!document.querySelector('.invite');
    return open && !!document.querySelector('.create-form');
}

// ── Валидация Vue-прокси CreateForm ───────────────────────────────────
function isValidFormProxy(p) {
    try {
        if (!p || !p.form || typeof p.form !== 'object') return false;
        if (typeof p.checkForm !== 'function' || typeof p.sendStatement !== 'function') return false;
        for (var i = 0; i < INVITE_FIELDS.length; i++) {
            if (!(INVITE_FIELDS[i] in p.form)) return false;
        }
        if (p.$ && p.$.isUnmounted) return false;
        return true;
    } catch (e) { return false; }
}

function searchVnode(vnode, seen, depth) {
    if (!vnode || typeof vnode !== 'object' || depth > 100) return null;
    if (seen.has(vnode)) return null;
    seen.add(vnode);
    if (vnode.component) {
        var comp = vnode.component;
        if (!seen.has(comp)) {
            seen.add(comp);
            try { if (isValidFormProxy(comp.proxy)) return comp.proxy; } catch (e) {}
            if (comp.subTree) {
                var f = searchVnode(comp.subTree, seen, depth + 1);
                if (f) return f;
            }
        }
    }
    if (Array.isArray(vnode.children)) {
        for (var i = 0; i < vnode.children.length; i++) {
            var c = vnode.children[i];
            if (c && typeof c === 'object') {
                var f2 = searchVnode(c, seen, depth + 1);
                if (f2) return f2;
            }
        }
    }
    return null;
}

function getFormProxy() {
    if (isValidFormProxy(invFormProxy)) return invFormProxy;
    invFormProxy = null;
    try {
        var invite = (typeof window.interface === 'function') ? window.interface('Invite') : null;
        if (invite && invite.$ && invite.$.subTree) {
            invFormProxy = searchVnode(invite.$.subTree, new WeakSet(), 0);
        }
    } catch (e) { invFormProxy = null; }
    return invFormProxy;
}

// ── Статус ────────────────────────────────────────────────────────────
function setStatus(text, mode) {
    if (!invStatusEl) return;
    invStatusEl.textContent = text;
    invStatusEl.className = 'inv-leaf__status' +
        (mode === 'ok'  ? ' inv-leaf__status--ok'  :
         mode === 'err' ? ' inv-leaf__status--err' : '');
}

// ── Подсветка выбранного варианта ─────────────────────────────────────
function setButtonsActive() {
    for (var k in invBtnEls) {
        if (invBtnEls[k]) {
            invBtnEls[k].classList.toggle('inv-leaf__btn--active', Number(k) === selectedVariant);
        }
    }
}

function clearForm(proxy) {
    for (var i = 0; i < INVITE_FIELDS.length; i++) {
        proxy.form[INVITE_FIELDS[i]] = '';
    }
}

// ── Клик по варианту: заполнить / снять выбор (БЕЗ авто-подачи) ───────
function applyVariant(num) {
    var preset = INVITE_PRESETS[num];
    if (!preset) {
        setStatus('Вариант ' + num + ': пока пусто', 'err');
        return;
    }
    var proxy = getFormProxy();
    if (!proxy) {
        setStatus('Форма не найдена (proxy)', 'err');
        return;
    }
    if (selectedVariant === num) {
        // повторный клик → снять выбор и стереть всё
        clearForm(proxy);
        selectedVariant = 0;
        setButtonsActive();
        setStatus('Выбор снят — форма очищена', '');
        return;
    }
    for (var i = 0; i < INVITE_FIELDS.length; i++) {
        proxy.form[INVITE_FIELDS[i]] = String(preset[INVITE_FIELDS[i]] || '');
    }
    selectedVariant = num;
    setButtonsActive();
    setStatus('Вариант ' + num + ': заполнено. Подача — кнопкой в бланке', 'ok');
}

// ── Стили: ОБЕ кнопки одинаковые (контурные), активная — зелёная ──────
function injectStyles() {
    var old = document.getElementById('invite-autofill-style');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var st = document.createElement('style');
    st.id = 'invite-autofill-style';
    st.textContent = [
        '.inv-leaf{',
        '  position:absolute; z-index:60;', /* внутри stacking-context .invite — наружу не вылезает */
        '  width:26vh; min-width:200px;',
        '  display:flex; flex-direction:column;',
        '  background:linear-gradient(160deg,#f7f3e6 0%,#f4f1e1 55%,#ece7d6 100%);',
        '  border-radius:0.4vh;',
        '  box-shadow:0 1vh 3vh rgba(1,1,6,0.35),0 0.2vh 0.8vh rgba(1,1,6,0.2);',
        '  transform:rotate(-1.5deg); transform-origin:top center;',
        '  font-family:"Open Sans",var(--fallback-font),sans-serif;',
        '  opacity:0; visibility:hidden; pointer-events:none;',
        '  transition:opacity 0.25s ease, visibility 0s linear 0.25s;',
        '}',
        '.inv-leaf--visible{opacity:1; visibility:visible; pointer-events:auto; transition:opacity 0.25s ease, visibility 0s;}',

        '.inv-leaf__header{padding:1.6vh 1.6vh 1vh; border-bottom:0.09vh solid rgba(20,20,20,0.12); text-align:center;}',
        '.inv-leaf__title{color:#141414; font-size:2.22vh; font-weight:700; line-height:2vh;}',
        '.inv-leaf__subtitle{color:#141414; font-size:1.48vh; font-style:italic; font-weight:600; opacity:0.6; white-space:nowrap;}',
        '.inv-leaf__header::after{content:""; display:block; margin:0.8vh auto 0; width:55%; height:0.19vh; background:#ea4f3d; border-radius:0.1vh; opacity:0.7;}',

        /* кнопки — div, шрифт ЯВНО (в CEF <button> без кириллицы), обе ОДИНАКОВЫЕ */
        '.inv-leaf__buttons{padding:1.4vh 1.6vh 0.6vh; display:flex; flex-direction:column; gap:0.9vh;}',
        '.inv-leaf__btn{',
        '  background:transparent; color:#141414; cursor:pointer;',
        '  border:0.09vh solid rgba(20,20,20,0.4);',
        '  font-family:"Open Sans",var(--fallback-font),sans-serif;',
        '  font-size:1.48vh; font-weight:700; letter-spacing:0.04em;',
        '  padding:1.6vh 0; text-align:center; opacity:0.85;',
        '  user-select:none; -webkit-user-select:none;',
        '  transition:opacity 0.25s, background 0.25s, color 0.25s, border-color 0.25s;',
        '}',
        '.inv-leaf__btn:hover{opacity:1;}',
        '.inv-leaf__btn:active{opacity:0.6;}',
        /* выбранный вариант — зелёный, как invite__button_green */
        '.inv-leaf__btn--active{background:#65c466; color:#141414; border-color:#65c466; opacity:1;}',
        '.inv-leaf__btn--active:hover{background:#65c466; opacity:0.85;}',

        '.inv-leaf__status{padding:0.8vh 1.6vh 1.4vh; font-family:"Open Sans",var(--fallback-font),sans-serif; font-size:1.3vh; font-weight:600; color:rgba(20,20,20,0.55); text-align:center; min-height:1.3vh;}',
        '.inv-leaf__status--ok{color:#65c466;}',
        '.inv-leaf__status--err{color:#ea4f3d;}',

        '@media (platform:mobile){',
        '  .inv-leaf{width:32vh;}',
        '}',
    ].join('');
    document.head.appendChild(st);
}

// ── Создание листика (в DOM не вешаем — это делает ensureAttached) ────
function buildLeaf() {
    if (invLeafEl) return invLeafEl;
    injectStyles();

    var el = document.createElement('div');
    el.className = 'inv-leaf';

    var header = document.createElement('div');
    header.className = 'inv-leaf__header';
    var title = document.createElement('div');
    title.className = 'inv-leaf__title';
    title.textContent = 'Заявление';
    var subtitle = document.createElement('div');
    subtitle.className = 'inv-leaf__subtitle';
    subtitle.textContent = 'авто-подача by konst';
    header.appendChild(title);
    header.appendChild(subtitle);
    el.appendChild(header);

    var buttons = document.createElement('div');
    buttons.className = 'inv-leaf__buttons';

    // div, а не <button>: в CEF кнопки рендерят кириллицу квадратами
    var btn1 = document.createElement('div');
    btn1.className = 'inv-leaf__btn';
    btn1.textContent = 'Вариант 1';
    btn1.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        applyVariant(1);
    });

    var btn2 = document.createElement('div');
    btn2.className = 'inv-leaf__btn';
    btn2.textContent = 'Вариант 2';
    btn2.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        applyVariant(2);
    });

    invBtnEls[1] = btn1;
    invBtnEls[2] = btn2;
    buttons.appendChild(btn1);
    buttons.appendChild(btn2);
    el.appendChild(buttons);

    invStatusEl = document.createElement('div');
    invStatusEl.className = 'inv-leaf__status';
    invStatusEl.textContent = 'Клик по варианту — заполнить форму';
    el.appendChild(invStatusEl);

    invLeafEl = el;
    return el;
}

// ── Прикрепление ВНУТРЬ интерфейса Invite ─────────────────────────────
// Листик становится частью DOM .invite → всё, что накрывает Invite
// (клавиатура, диалоги, другие интерфейсы), накрывает и листик.
// isolation:isolate создаёт stacking-context: наш z-index:60 остаётся
// ВНУТРИ и не конкурирует с клавиатурой/диалогами.
function ensureAttached() {
    var host = document.querySelector('.invite');
    if (!host) return false;
    if (!invLeafEl) buildLeaf();
    try {
        var cs = getComputedStyle(host);
        if (cs.position === 'static') host.style.position = 'relative'; // containing block для absolute
        host.style.isolation = 'isolate';                                // stacking-context
    } catch (e) {}
    if (invLeafEl.parentNode !== host) host.appendChild(invLeafEl);
    return true;
}

// ── Удаление листиков старых версий модуля (если остались в DOM) ──────
function killForeignLeafs() {
    var nodes = document.querySelectorAll('.inv-leaf');
    for (var i = 0; i < nodes.length; i++) {
        if (nodes[i] !== invLeafEl && nodes[i].parentNode) {
            nodes[i].parentNode.removeChild(nodes[i]);
        }
    }
}

// ── Позиционирование справа от бланка (координаты относительно хоста) ──
function positionLeaf() {
    if (!invLeafEl || !invLeafEl.parentNode) return;
    var host   = invLeafEl.parentNode;
    var anchor = document.querySelector('.invite__container') || document.querySelector('.invite__wrapper');
    if (!anchor) return;
    var hr    = host.getBoundingClientRect();
    var rect  = anchor.getBoundingClientRect();
    var gap   = window.innerHeight * 0.02;
    var leafW = invLeafEl.offsetWidth;
    var leafH = invLeafEl.offsetHeight;
    var left  = rect.right + gap;
    if (left + leafW > window.innerWidth - 8) {
        left = rect.left - gap - leafW;
    }
    if (left < 8) left = 8;
    var top = rect.top + rect.height * 0.08;
    if (top + leafH > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - leafH - 8);
    }
    invLeafEl.style.left = (left - hr.left) + 'px';
    invLeafEl.style.top  = (top  - hr.top)  + 'px';
}

function showLeaf() {
    if (_invVisible) return;
    if (!ensureAttached()) return; // Invite ещё не в DOM — попробуем в следующем тике
    selectedVariant = 0;
    setButtonsActive();
    setStatus('Клик по варианту — заполнить форму', '');
    _invVisible = true;
    requestAnimationFrame(function () {
        positionLeaf();
        invLeafEl.classList.add('inv-leaf--visible');
    });
}

function hideLeaf() {
    if (!_invVisible || !invLeafEl) return;
    invLeafEl.classList.remove('inv-leaf--visible');
    _invVisible = false;
    selectedVariant = 0;
    invFormProxy = null;
    // элемент НЕ отцепляем: он уйдёт вместе с DOM .invite при размонтировании
}

// ── Цикл видимости ────────────────────────────────────────────────────
function tick() {
    try {
        if (isInviteFormOpen()) {
            showLeaf();
            killForeignLeafs();
            positionLeaf();
        } else if (_invVisible) {
            hideLeaf();
        }
    } catch (e) {}
}

function init() {
    // убираем остатки старых версий листика (висели на body или в .invite)
    try {
        document.querySelectorAll('.inv-leaf').forEach(function (n) {
            if (n.parentNode) n.parentNode.removeChild(n);
        });
    } catch (e) {}
    window.addEventListener('resize', function () {
        if (__c2Stale()) return;
        if (_invVisible) positionLeaf();
    });
    const _invTimer = setInterval(function () {
        if (__c2Stale()) { clearInterval(_invTimer); return; }
        tick();
    }, 300);
    tick();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
})();
// ==================== END INVITE AUTO-FILL v4 / ЗАПОЛНЕНИЕ ЗАЯВЛЕНИЯ ====================


// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: PHONE & OFFERS (звонки, SMS, предложения)       ║
// ║  Формат строк взят из серверных phone.pwn / offer.pwn.   ║
// ║  • Входящий звонок  → кнопки «Ответить (/p)» «Сбросить (/h)»
// ║  • После ответа сообщение остаётся: «Положить трубку (/h)»,
// ║    реплики собеседника «[Тел]» пересылаются, реплаем можно ответить
// ║  • Ответ/сброс в игре сам обновляет сообщение в Telegram
// ║  • SMS от игрока    → кнопка «Ответить SMS» (/sms номер текст)
// ║  • SMS банка/оператора → тихо, без кнопок                ║
// ║  • Предложения (рукопожатие, документы, сделки, свадьба, ║
// ║    приглашения…)   → кнопки «Принять (/yes)» «Отклонить (/no)»
// ║  • Кнопки в Telegram: Функции → «Звонки / SMS» и         ║
// ║    «Предложения» (этот аккаунт / все аккаунты)           ║
// ║  • По умолчанию — ВКЛ                                    ║
// ║  Вставляется в КОНЕЦ Code2.js (после остальных модулей). ║
// ╚══════════════════════════════════════════════════════════╝
// START PHONE & OFFERS MODULE //
(function () {
    'use strict';

    if (config.phoneNotifications === undefined) config.phoneNotifications = true;
    if (config.offerNotifications === undefined) config.offerNotifications = true;

    const FLAGS = {
        phone: { cfg: 'phoneNotifications', title: '📞 Звонки / SMS',  bcast: 'toggle_phone' },
        offer: { cfg: 'offerNotifications', title: '🤝 Предложения',   bcast: 'toggle_offer' }
    };

    // ── утилиты ─────────────────────────────────────────────────
    function clean(s) {
        return String(s)
            .replace(/\{btn:[^}]*\}/g, '')          // кнопки чата
            .replace(/\{v:([^}]*)\}/g, '$1')        // «безопасное» имя
            .replace(/\{[0-9A-Fa-f]{6}\}/g, '')     // цвета
            .replace(/\s+/g, ' ')
            .trim();
    }
    function sessionLog(s) {
        try { if (typeof addSessionLog === 'function') addSessionLog(s); } catch (e) {}
    }
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    const _recent = {};
    function once(key) {
        const now = Date.now();
        if (_recent[key] && now - _recent[key] < 3000) return false;
        _recent[key] = now;
        return true;
    }
    function btn(text, data) { return { text: text, callback_data: data }; }
    function baseRows() {
        try {
            const m = getNotificationReplyMarkup();
            return (m && m.inline_keyboard) || [];
        } catch (e) { return []; }
    }

    // Отправить сообщение с кнопками и запомнить его id (чтобы потом снять кнопки)
    function sendWithButtons(html, keyboard, silent) {
        const rec = { html: html, msgs: [], done: false };
        config.chatIds.forEach(function (chatId) {
            tgApi('sendMessage', {
                chat_id: chatId, text: html, parse_mode: 'HTML',
                disable_notification: !!silent,
                reply_markup: JSON.stringify(keyboard)
            }, function (data) {
                if (data && data.result) rec.msgs.push({ chatId: chatId, messageId: data.result.message_id });
            });
        });
        return rec;
    }
    function finish(rec, note, keyboard) {
        if (!rec || rec.done) return;
        rec.done = true;
        rec.msgs.forEach(function (m) { editMessageText(m.chatId, m.messageId, rec.html + '\n\n' + note, keyboard || null); });
    }

    // ── Звонки и SMS ────────────────────────────────────────────
    //  phone.pwn:1471  «Входящий звонок | Номер: %d {FFCD00}| Вызывает %s …»  (цвет 3399FF)
    //  phone.pwn:2214  «SMS: %s | Отправитель: %s [т.%d] …»                   (цвет FFFF00)
    //  phone.pwn:2247  «SMS: … | Получатель: …» — наше собственное, пропускаем
    //  phone.pwn:1690  «Вы ответили на звонок %s»            (0xDD90FF) — ответили (кнопкой, /p или в телефоне)
    //  phone.pwn:1693  «%s ответил на Ваш звонок»            (0xDD90FF) — ответили на наш звонок
    //  phone.pwn:2627  «[Тел] %s: %s»                        (0xFFFF00) — реплика собеседника во время разговора
    //  phone.pwn:1725+ «Звонок окончен» / «Вы отклонили входящий вызов» — конец (кто бы ни сбросил)
    //  new.pwn:17552   пока идёт разговор, ЛЮБОЙ обычный текст из чата уходит собеседнику как «[Тел]»
    // activeCall = { rec, state:'ringing'|'talking', caller, number, outgoing, hanging, lines[], lastLine }
    let activeCall = null;
    const TEL_COLOR = '0xFFFF00';
    const MAX_TEL_LEN = 83;            // new.pwn:17541 — длиннее сервер не принимает

    function ownNick() {
        try { return String((config.accountInfo && config.accountInfo.nickname) || '').replace(/_/g, ' ').trim().toLowerCase(); }
        catch (e) { return ''; }
    }
    function callTitle(c) { return c.outgoing ? 'Исходящий звонок' : (c.state === 'ringing' ? 'Входящий звонок' : 'Звонок'); }
    function callHtml(c, status) {
        return '📞 <b>' + callTitle(c) + ' (' + displayName + ')</b>\n👤 ' + esc(c.caller) +
               (c.number ? '\n📱 Номер: <code>' + esc(c.number) + '</code>' : '') + (status ? '\n' + status : '');
    }
    function talkKeyboard(withReply) {
        const row = withReply
            ? [btn('✍️ Ответить', 'phn_r_' + uniqueId), btn('📵 Положить (/h)', 'phn_h_' + uniqueId)]
            : [btn('📵 Положить трубку (/h)', 'phn_h_' + uniqueId)];
        return { inline_keyboard: [row].concat(baseRows()) };
    }
    // сменить текст/кнопки уже отправленного сообщения (keyboard = null — убрать кнопки)
    function editCard(rec, html, keyboard) {
        if (!rec) return;
        rec.html = html;
        rec.msgs.forEach(function (m) { editMessageText(m.chatId, m.messageId, html, keyboard); });
    }
    function stripButtons(rec) {
        if (!rec) return;
        rec.msgs.forEach(function (m) { editMessageText(m.chatId, m.messageId, rec.html, null); });
    }
    // «Перезвонить»: номер берём из карточки; если бот не видел начала звонка — из «телефонной книги» (имя → номер)
    //  phone.pwn: /call работает только для служебных номеров, обычные набираются из телефона событием
    //  Phone_OnPlayerCall(number) — его и шлёт кнопка «Набор номера» (та же проверка баланса/занятости на сервере)
    const phoneBook = {};
    function rememberNumber(name, number) {
        if (name && number) phoneBook[String(name).replace(/_/g, ' ').toLowerCase()] = String(number);
    }
    function lookupNumber(name) {
        return (name && phoneBook[String(name).replace(/_/g, ' ').toLowerCase()]) || '';
    }
    function redialKeyboard(number, label) {
        return { inline_keyboard: [[btn(label || '📞 Перезвонить', 'phn_cb_' + number + '_' + uniqueId)]].concat(baseRows()) };
    }
    function sendDial(number) {
        const n = parseInt(number, 10);
        if (!n || n < 1) return false;
        const evt = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined) ? window.gm.EVENT_EXECUTE_PUBLIC : 0;
        // «сырой» путь — игровой sendClientEvent теряет события при открытом чате
        try {
            if (typeof window.sendClientEventHandle === 'function') { window.sendClientEventHandle(evt, 'Phone_OnPlayerCall', n); return true; }
        } catch (e) { debugLog('[PHONE] sendClientEventHandle: ' + e.message); }
        try {
            if (typeof window.sendClientEvent === 'function') { window.sendClientEvent(evt, { ignoreChat: true }, 'Phone_OnPlayerCall', n); return true; }
        } catch (e) { debugLog('[PHONE] sendClientEvent: ' + e.message); }
        return false;
    }
    let redialPending = null;   // { number, at } — ждём реакцию сервера на перезвон (ошибки приходят строками чата)
    const REDIAL_ERR_RE = /^(Абонент занят|Набранный Вами номер не обслуживается|Данный номер не обслуживается|Телефон абонента вне зоны доступа|Ваш телефон отключен|Закончите текущий разговор|На счету недостаточно средств|В данный момент человек не может вам ответить|Нельзя звонить человеку, который находится в AFK|У Вас нет телефона|В данный момент Вы не можете использовать это|Вы не можете пользоваться этим когда сидите в тюрьме)/;

    // note — подпись под карточкой; noRedial — не предлагать перезвонить (звонок заменён новым)
    function endCall(note, noRedial) {
        const c = activeCall;
        if (!c) return;
        activeCall = null;
        if (c.timer) clearTimeout(c.timer);
        stripButtons(c.lastLine);
        const number = c.number || lookupNumber(c.caller);
        finish(c.rec, note, (number && !noRedial) ? redialKeyboard(number) : null);
    }
    // звонок принят → то же сообщение остаётся с кнопкой «Положить трубку»
    function startTalking(name, outgoing) {
        let c = activeCall;
        if (!c) {   // бот не видел начала звонка (перезапуск и т.п.) — создаём карточку разговора
            c = activeCall = { rec: null, state: 'talking', caller: name, number: lookupNumber(name), outgoing: !!outgoing, hanging: false, lines: [], lastLine: null };
            sessionLog('📞 Разговор с ' + name);
            c.rec = sendWithButtons(callHtml(c, '🟢 <i>Идёт разговор</i>'), talkKeyboard(false), true);
            return;
        }
        c.state = 'talking';
        c.hanging = false;
        if (c.timer) { clearTimeout(c.timer); c.timer = null; }
        if (name) c.caller = name;
        sessionLog('📞 Разговор с ' + c.caller);
        editCard(c.rec, callHtml(c, '🟢 <i>Идёт разговор — отвечайте реплаем на сообщения собеседника</i>'), talkKeyboard(false));
    }
    // реплика собеседника → отдельное сообщение (приходит уведомлением) с кнопками
    function addLine(c, sender, text) {
        const key = sender + ':' + text, now = Date.now();
        if (c.lastKey === key && now - c.lastKeyAt < 1500) return;   // защита от двойного вызова хука
        c.lastKey = key; c.lastKeyAt = now;
        stripButtons(c.lastLine);
        const rec = sendWithButtons('💬 <b>' + esc(sender) + '</b> (' + esc(displayName) + ')\n<code>' + esc(text) + '</code>', talkKeyboard(true), false);
        c.lastLine = rec;
        c.lines.push(rec);
        sessionLog('💬 [Тел] ' + sender + ': ' + text.slice(0, 40));
    }
    function isCallMessage(c, chatId, messageId) {
        if (!c) return false;
        const all = [c.rec].concat(c.lines);
        return all.some(function (r) {
            return r && r.msgs.some(function (m) { return String(m.chatId) === String(chatId) && m.messageId === messageId; });
        });
    }
    // текст из Telegram → собеседнику (обычное сообщение в чат игры, мод превратит его в «[Тел]»)
    function sendCallText(text) {
        const c = activeCall;
        if (!c || c.state !== 'talking') {
            sendToTelegram('⚠️ <b>Сейчас нет разговора (' + esc(displayName) + ')</b> — сообщение не отправлено', false, null);
            return;
        }
        if (!text) return;
        if (/^[\/!]/.test(text)) {
            sendToTelegram('⚠️ <b>Не отправлено (' + esc(displayName) + ')</b>: текст не должен начинаться с / или !', false, null);
            return;
        }
        if (text.length > MAX_TEL_LEN) {
            sendToTelegram('⚠️ <b>Слишком длинно (' + esc(displayName) + ')</b>: ' + text.length + ' из ' + MAX_TEL_LEN + ' символов — сократите', false, null);
            return;
        }
        try {
            sendChatInput(text);
            sendToTelegram('➡️ <b>Вы (' + esc(displayName) + '):</b> <code>' + esc(text) + '</code>', true, null);
        } catch (e) {
            sendToTelegram('❌ <b>Не удалось отправить (' + esc(displayName) + '):</b>\n<code>' + esc(e.message) + '</code>', false, null);
        }
    }

    function handlePhone(msg, colorArg) {
        if (!config.phoneNotifications) return;

        let m = msg.match(/^Входящий звонок \| Номер: (\d+) \| Вызывает (.+)$/);
        if (m) {
            if (!once('call:' + m[1])) return;
            const caller = m[2].trim();
            sessionLog('📞 Звонок от ' + caller + ' (т.' + m[1] + ')');
            if (activeCall) endCall('⏭ <i>Новый звонок</i>', true);
            rememberNumber(caller, m[1]);
            const c = activeCall = { rec: null, state: 'ringing', caller: caller, number: m[1], outgoing: false, hanging: false, lines: [], lastLine: null };
            c.rec = sendWithButtons(
                callHtml(c, ''),
                { inline_keyboard: [[btn('📞 Ответить (/p)', 'phn_p_' + uniqueId), btn('📵 Сбросить (/h)', 'phn_h_' + uniqueId)]].concat(baseRows()) },
                false
            );
            return;
        }

        // мы позвонили (вручную в игре или кнопкой «Перезвонить») — карточка исходящего с кнопкой «Отменить»
        //  phone.pwn:1494  «Исходящий звонок | Номер: %d {FFCD00}| Ожидание ответа от %s...»  (0x66CC00)
        m = msg.match(/^Исходящий звонок \| Номер: (\d+) \| Ожидание ответа от (.+?)\.*$/);
        if (m) {
            if (!once('out:' + m[1])) return;
            const callee = m[2].trim();
            redialPending = null;
            sessionLog('📞 Звоним ' + callee + ' (т.' + m[1] + ')');
            if (activeCall) endCall('⏭ <i>Новый звонок</i>', true);
            rememberNumber(callee, m[1]);
            const c = activeCall = { rec: null, state: 'ringing', caller: callee, number: m[1], outgoing: true, hanging: false, lines: [], lastLine: null };
            c.rec = sendWithButtons(
                callHtml(c, '⏳ <i>Ожидание ответа…</i>'),
                { inline_keyboard: [[btn('📵 Отменить (/h)', 'phn_h_' + uniqueId)]].concat(baseRows()) },
                true
            );
            // страховка: если сервер так и не сообщил об ответе/конце — не оставляем карточку «висеть»
            c.timer = setTimeout(function () { if (activeCall === c && c.state === 'ringing') endCall('⌛ <i>Нет ответа</i>'); }, 60000);
            return;
        }

        // перезвон не удался (занят / вне зоны / нет денег …) — серверная строка приходит сразу после нашего события
        if (redialPending && Date.now() - redialPending.at < 6000 && REDIAL_ERR_RE.test(msg)) {
            const num = redialPending.number;
            redialPending = null;
            sendWithButtons(
                '⚠️ <b>Перезвонить не получилось (' + esc(displayName) + ')</b>\n📱 Номер: <code>' + esc(num) + '</code>\n<i>' + esc(msg) + '</i>',
                redialKeyboard(num, '🔁 Повторить'), false
            );
            return;
        }

        // ответили (кнопкой в Telegram, /p или прямо в телефоне в игре) — сообщение остаётся, появляется «Положить трубку»
        if (normalizeColor(colorArg) === '0xDD90FF') {
            m = msg.match(/^Вы ответили на звонок (.+)$/);
            if (m) { startTalking(m[1].trim(), false); return; }
            m = msg.match(/^(.+) ответил на Ваш звонок$/);
            if (m) { startTalking(m[1].trim(), true); return; }
        }

        // конец звонка: сбросил я (в игре или кнопкой), сбросил собеседник, отклонили
        if (activeCall && /^(Звонок окончен|Вы отклонили входящий вызов)/.test(msg)) {
            endCall(activeCall.state === 'talking' ? '☎️ <i>Звонок окончен</i>' : '☎️ <i>' + esc(msg) + '</i>');
            return;
        }
        if (activeCall && activeCall.state === 'ringing' && /^Нет входящих вызовов/.test(msg)) {
            endCall('⌛ <i>Звонок уже завершён</i>');
            return;
        }

        // реплика собеседника во время разговора (жёлтая; серая — это эхо моих слов и чужие разговоры рядом)
        m = msg.match(/^\[Тел\] (.+?): (.*)$/);
        if (m && normalizeColor(colorArg) === TEL_COLOR) {
            const sender = m[1].trim();
            if (sender.replace(/_/g, ' ').toLowerCase() === ownNick()) return;
            if (!activeCall) startTalking(sender, false);
            else if (activeCall.state !== 'talking') startTalking(activeCall.caller, activeCall.outgoing);
            addLine(activeCall, sender, m[2]);
            return;
        }

        if (/^SMS: /.test(msg) && !/\| Получатель:/.test(msg)) {
            m = msg.match(/^SMS: (.*) \| Отправитель: (.+?) \[т\.(\d+)\]$/);
            if (m) {
                const text = m[1], sender = m[2].trim(), phone = m[3];
                const isService = /^(Оператор|Банк)$/i.test(sender);
                if (!isService) rememberNumber(sender, phone);
                // «набор» в жёлтых SMS ловит модуль SOBESED — не дублируем
                if (config.sobesNotifications && /набор/i.test(text)) return;
                if (!once('sms:' + phone + ':' + text)) return;
                sessionLog('✉️ SMS от ' + sender);
                const html = (isService ? '🏦' : '✉️') + ' <b>SMS (' + displayName + ')</b>\n👤 ' + esc(sender) +
                             '  📱 <code>' + esc(phone) + '</code>\n💬 <code>' + esc(text) + '</code>';
                if (isService) {
                    sendToTelegram(html, true, null);
                } else {
                    sendWithButtons(html,
                        { inline_keyboard: [[btn('✉️ Ответить SMS', 'phn_sms_' + phone + '_' + uniqueId)]].concat(baseRows()) },
                        false);
                }
                return;
            }
            m = msg.match(/^SMS: (.*) \| Отправитель: (.+)$/);   // банк / оператор без номера
            if (m && once('sms:' + m[2] + ':' + m[1])) {
                sendToTelegram('🏦 <b>SMS (' + displayName + ')</b>\n👤 ' + esc(m[2]) + '\n💬 <code>' + esc(m[1]) + '</code>', true, null);
            }
        }
    }

    // ── Предложения ─────────────────────────────────────────────
    //  offer.pwn: SendClientMessage(to_player, 0x3399FFFF, fmt_str); принять — /yes, отказать — /no.
    //  Время на решение 15 с, покупка личного ТС — 40 с.
    const OFFER_COLOR = '0x3399FF';
    const OFFER_RE = /(предлагает|протягивает|просит вас о помощи|хочет показать|хочет продать|хочет записать|попросил вас предъявить|запрашивает разрешение)/i;
    const OFFER_SKIP_RE = /^(Вы |Входящий звонок|Ставка )/;
    const OFFER_RISKY_RE = /(руб|рублей|жениться|замуж|руку и сердце|вступить|лидером|на контроль|смен\w* пол|на свободу|наркотик)/i;
    let pendingOffer = null;

    function offerTimeoutMs(text) { return /купить транспорт/i.test(text) ? 40000 : 15000; }

    function closeOffer(note) {
        if (!pendingOffer) return;
        const p = pendingOffer; pendingOffer = null;
        if (p.timer) clearTimeout(p.timer);
        finish(p.rec, note);
    }

    function showOffer(text) {
        if (!once('offer:' + text)) return;
        closeOffer('⏭ <i>Заменено новым предложением</i>');
        const risky = OFFER_RISKY_RE.test(text);
        const html =
            '🤝 <b>Вам предлагают (' + displayName + ')</b>\n<code>' + esc(text) + '</code>\n' +
            (risky ? '⚠️ <i>В предложении деньги или важные последствия — подумайте</i>\n' : '') +
            '⏱ <i>На решение ' + Math.round(offerTimeoutMs(text) / 1000) + ' сек</i>';
        const cur = { text: text, rec: null, timer: null };
        cur.rec = sendWithButtons(html, {
            inline_keyboard: [[btn('✅ Принять (/yes)', 'offer_yes_' + uniqueId), btn('❌ Отклонить (/no)', 'offer_no_' + uniqueId)]].concat(baseRows())
        }, false);
        pendingOffer = cur;
        sessionLog('🤝 Предложение: ' + text.slice(0, 60));
        cur.timer = setTimeout(function () {
            if (pendingOffer === cur) closeOffer('⌛ <i>Время на решение истекло</i>');
        }, offerTimeoutMs(text) + 500);
    }

    function handleOffer(msg, colorArg) {
        if (!config.offerNotifications) return;
        if (pendingOffer && /Время на принятие решения истекло|отозвал свое предложение/i.test(msg)) {
            closeOffer('⌛ <i>' + esc(msg) + '</i>');
            return;
        }
        if (normalizeColor(colorArg) !== OFFER_COLOR) return;
        if (OFFER_SKIP_RE.test(msg) || !OFFER_RE.test(msg)) return;
        showOffer(msg);
    }

    // ── Хук чата (переживает перезапись в initializeChatMonitor — как в SOBESED) ──
    function onChat(raw, colorArg) {
        const msg = clean(raw);
        try { handlePhone(msg, colorArg); } catch (e) { debugLog('[PHONE] ошибка: ' + e.message); }
        try { handleOffer(msg, colorArg); } catch (e) { debugLog('[OFFER] ошибка: ' + e.message); }
    }
    function installChatHook() {
        const cur = window.OnChatAddMessage;
        if (typeof cur === 'function' && !cur.__phnWrapped) {
            const wrapped = function (e, colorArg, t) {
                cur.call(this, e, colorArg, t);
                if (!__c2Stale()) onChat(String(e), colorArg);
            };
            wrapped.__phnWrapped = true;
            window.OnChatAddMessage = wrapped;
            debugLog('[PHONE/OFFER] ✅ Хук OnChatAddMessage установлен');
        }
    }
    installChatHook();
    if (typeof initializeChatMonitor === 'function' && !initializeChatMonitor.__phnPatched) {
        const origInit = initializeChatMonitor;
        const patched = function () {
            const res = origInit.apply(this, arguments);
            installChatHook();
            return res;
        };
        patched.__phnPatched = true;
        initializeChatMonitor = patched;
    }

    // ── Нажатия кнопок ──────────────────────────────────────────
    function handleButton(cq) {
        const data = cq.data, chatId = cq.message.chat.id, messageId = cq.message.message_id;
        answerCallbackQuery(cq.id);
        if (typeof _ctlOnCallback === 'function') _ctlOnCallback(cq);   // исходное сообщение для «Назад»

        // предложения
        if (data.indexOf('offer_yes_') === 0 || data.indexOf('offer_no_') === 0) {
            const accept = data.indexOf('offer_yes_') === 0;
            if (!pendingOffer) {
                editMessageText(chatId, messageId, '⌛ <b>Предложение уже неактуально</b> (' + esc(displayName) + ')', null);
                return;
            }
            const p = pendingOffer;
            sendChatInput(accept ? '/yes' : '/no');
            closeOffer(accept ? '✅ <b>Принято</b> — отправлено /yes' : '❌ <b>Отклонено</b> — отправлено /no');
            if (accept && OFFER_RISKY_RE.test(p.text)) {
                sendToTelegram('ℹ️ <i>Если игра попросит подтверждение — диалог придёт отдельным сообщением (' + displayName + ')</i>', true, null);
            }
            return;
        }

        // звонок: ответить / положить трубку
        if (data.indexOf('phn_p_') === 0 || data.indexOf('phn_h_') === 0) {
            const answer = data.indexOf('phn_p_') === 0;
            const c = activeCall;
            sendChatInput(answer ? '/p' : '/h');
            if (!c) {   // бот потерял состояние (перезапуск) — команда всё равно ушла
                editMessageText(chatId, messageId, (answer ? '✅ Отправлено /p' : '📵 Отправлено /h') + ' (' + esc(displayName) + ')', null);
                return;
            }
            if (answer) {
                // не убираем кнопки: сервер ответит «Вы ответили на звонок …» → startTalking()
                if (c.state === 'ringing') editCard(c.rec, callHtml(c, '⏳ <i>Отправлено /p — жду соединения…</i>'), talkKeyboard(false));
            } else {
                c.hanging = true;
                stripButtons(c.lastLine);
                editCard(c.rec, callHtml(c, '📵 <i>Отправлено /h…</i>'), null);
                if (c.timer) clearTimeout(c.timer);
                // обычно раньше придёт «Звонок окончен» из чата; это — страховка
                c.timer = setTimeout(function () { if (activeCall === c) endCall('📵 <b>Сброшено</b> — отправлено /h'); }, 4000);
            }
            return;
        }

        // «📞 Перезвонить» / «🔁 Повторить»: phn_cb_<номер>_<uid>
        if (data.indexOf('phn_cb_') === 0) {
            const number = data.slice('phn_cb_'.length).split('_')[0];
            if (!/^\d{1,9}$/.test(number)) {
                sendToTelegram('⚠️ <b>Не удалось перезвонить (' + esc(displayName) + ')</b>: некорректный номер', false, null);
                return;
            }
            if (!once('phn_cb:' + number)) return;   // двойное нажатие
            if (activeCall && activeCall.state === 'talking') {
                sendToTelegram('⚠️ <b>Сначала завершите текущий разговор (' + esc(displayName) + ')</b>', false, null);
                return;
            }
            redialPending = { number: number, at: Date.now() };
            if (!sendDial(number)) {
                redialPending = null;
                sendToTelegram('❌ <b>Не удалось набрать (' + esc(displayName) + ')</b>: нет связи с игрой', false, null);
                return;
            }
            sessionLog('📞 Перезвон на т.' + number);
            // кнопка с карточки уходит (повторное нажатие не нужно); текст оставляем как есть
            editMessageReplyMarkup(chatId, messageId, { inline_keyboard: baseRows() });
            // карточка «Исходящий звонок» появится сама, когда сервер ответит строкой «Исходящий звонок | Номер: …»;
            // если сервер промолчит (напр. служебный номер), подсказываем через 6 с
            setTimeout(function () {
                if (redialPending && redialPending.number === number) {
                    redialPending = null;
                    if (!activeCall) sendToTelegram('ℹ️ <i>Ответа от игры на набор т.' + esc(number) + ' нет (' + esc(displayName) + ')</i>', true, null);
                }
            }, 6000);
            return;
        }

        // «✍️ Ответить» собеседнику: просим ввести текст (force_reply)
        if (data.indexOf('phn_r_') === 0) {
            _abortPollSafe();
            sendToTelegram(
                '✍️ <b>Ответ собеседнику (' + esc(displayName) + ')</b>\n' +
                '<i>до ' + MAX_TEL_LEN + ' символов — уйдёт в телефонный разговор. Можно и просто ответить реплаем на любое сообщение звонка.</i>\n' +
                '🔑 TEL_UID: ' + uniqueId, false, { force_reply: true });
            return;
        }

        // ответ на SMS: просим ввести текст (force_reply)
        if (data.indexOf('phn_sms_') === 0) {
            const rest = data.slice('phn_sms_'.length);           // «номер_uid»
            const phone = rest.split('_')[0];
            _abortPollSafe();
            sendToTelegram(
                '✉️ <b>Введите SMS для т.' + esc(phone) + '</b> (' + esc(displayName) + '):\n' +
                '<i>до 66 символов — уйдёт как /sms ' + esc(phone) + ' ваш_текст</i>\n' +
                '🔑 PHN_UID: ' + uniqueId, false, { force_reply: true });
            return;
        }

        // меню включения/выключения: ntf_<ключ>_<шаг>_<uid>
        const m = data.match(/^ntf_(phone|offer)_(scope|action_local|action_global|on_local|on_global|off_local|off_global)_(.+)$/);
        if (m) handleToggleMenu(m[1], m[2], m[3], chatId, messageId);
    }
    function _abortPollSafe() {
        try { if (typeof _abortPollAndRestartFast === 'function') _abortPollAndRestartFast(); } catch (e) {}
    }

    function isMine(data) {
        if (data.indexOf('offer_') === 0 || data.indexOf('phn_') === 0) return data.endsWith('_' + uniqueId);
        const m = data.match(/^ntf_(?:phone|offer)_(?:scope|action_local|action_global|on_local|on_global|off_local|off_global)_(.+)$/);
        return !!m && m[1] === uniqueId;
    }
    function isOurCallback(data) {
        return typeof data === 'string' && /^(offer_(yes|no)_|phn_(p|h|r|sms|cb)_|ntf_(phone|offer)_)/.test(data);
    }

    // ── Меню «Функции» → тумблеры ───────────────────────────────
    function handleToggleMenu(key, step, uid, chatId, messageId) {
        const f = FLAGS[key];
        if (step === 'scope') {
            editMessageText(chatId, messageId, '<b>' + f.title + '</b>\n\nДля кого применить изменения?', {
                inline_keyboard: [
                    [createButton('👤 Для этого аккаунта', 'ntf_' + key + '_action_local_' + uid, 'primary'),
                     createButton('👥 Для всех аккаунтов', 'ntf_' + key + '_action_global_' + uid, 'primary')],
                    [createButton('⬅️ Вернуться назад', 'show_functions_' + uid)]
                ]
            });
            return;
        }
        if (step === 'action_local' || step === 'action_global') {
            const scope = step === 'action_global' ? 'global' : 'local';
            const on = config[f.cfg];
            editMessageText(chatId, messageId,
                '<b>' + f.title + '</b>\nСейчас: ' + (on ? '🟢 ВКЛ' : '🔴 ВЫКЛ') +
                '\nСкоуп: ' + (scope === 'global' ? '👥 все аккаунты' : '👤 ' + displayName), {
                inline_keyboard: [
                    [createButton('🔔 ВКЛ', 'ntf_' + key + '_on_' + scope + '_' + uid, 'success'),
                     createButton('🔕 ВЫКЛ', 'ntf_' + key + '_off_' + scope + '_' + uid, 'danger')],
                    [createButton('⬅️ Вернуться назад', 'ntf_' + key + '_scope_' + uid)]
                ]
            });
            return;
        }
        const isOn = step.indexOf('on_') === 0;
        const scope = step.slice(step.indexOf('_') + 1);
        config[f.cfg] = isOn;
        if (scope === 'global') {
            handleGlobalBroadcastCommand(f.bcast, isOn ? 'on' : 'off');
            broadcastGlobalCommand(f.bcast, isOn ? 'on' : 'off');
        } else {
            sendToTelegram((isOn ? '🔔' : '🔕') + ' <b>' + f.title + ' ' + (isOn ? 'ВКЛ' : 'ВЫКЛ') + ' для ' + displayName + '</b>', false, null);
        }
        sendWelcomeMessage(true);
    }

    // Кнопки в меню «Функции» (вставляем строки перед «Вернуться назад»)
    if (typeof showFunctionsMenu === 'function' && !showFunctionsMenu.__phnPatched) {
        const origShow = showFunctionsMenu;
        const patchedShow = function () {
            const origEdit = editMessageReplyMarkup, origEditText = editMessageText;
            const inject = function (markup) {
                try {
                    if (markup && Array.isArray(markup.inline_keyboard)) {
                        const uid = uniqueId;
                        const rows = markup.inline_keyboard;
                        const add = [
                            [createButton(FLAGS.phone.title + ' ' + (config.phoneNotifications ? '🟢' : '🔴'), 'ntf_phone_scope_' + uid, config.phoneNotifications ? 'success' : 'danger')],
                            [createButton(FLAGS.offer.title + ' ' + (config.offerNotifications ? '🟢' : '🔴'), 'ntf_offer_scope_' + uid, config.offerNotifications ? 'success' : 'danger')]
                        ];
                        rows.splice(Math.max(0, rows.length - 1), 0, ...add);
                    }
                } catch (e) {}
            };
            // меню «Функции» может уйти и через editMessageReplyMarkup, и через editMessageText (когда возвращается текст сообщения)
            editMessageReplyMarkup = function (chatId, messageId, markup) { inject(markup); return origEdit.apply(this, arguments); };
            editMessageText = function (chatId, messageId, text, markup) { inject(markup); return origEditText.apply(this, arguments); };
            try { return origShow.apply(this, arguments); }
            finally { editMessageReplyMarkup = origEdit; editMessageText = origEditText; }
        };
        patchedShow.__phnPatched = true;
        showFunctionsMenu = patchedShow;
    }

    // Глобальные команды broadcast (как toggle_sobes)
    const origGlobal = handleGlobalBroadcastCommand;
    handleGlobalBroadcastCommand = function (cmd, val, fromBroadcast) {
        for (const key in FLAGS) {
            if (cmd === FLAGS[key].bcast) {
                const isOn = val === 'on';
                config[FLAGS[key].cfg] = isOn;
                showScreenNotification('Hassle', '[Global] ' + FLAGS[key].title.replace(/^\S+\s/, '') + ' ' + (isOn ? 'ВКЛ' : 'ВЫКЛ'));
                sendToTelegram((isOn ? '🔔' : '🔕') + ' <b>' + FLAGS[key].title + ' ' + (isOn ? 'ВКЛ' : 'ВЫКЛ') + ' (' + displayName + ')</b>', true, null);
                if (fromBroadcast) sendWelcomeMessage(true);
                return;
            }
        }
        return origGlobal(cmd, val, fromBroadcast);
    };

    // ── processUpdates: наши кнопки и ответ на SMS ──────────────
    const origProcess = processUpdates;
    processUpdates = function (updates) {
        const rest = [];
        for (const u of updates) {
            const cq = u.callback_query;
            if (cq && isOurCallback(cq.data) && config.chatIds.includes(String(cq.message.chat.id))) {
                config.lastUpdateId = u.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
                if (isMine(cq.data)) {
                    try { handleButton(cq); } catch (e) { debugLog('[PHONE/OFFER] callback error: ' + e.message); }
                } else {
                    answerCallbackQuery(cq.id);
                }
                continue;
            }
            // реплай в разговор: на «✍️ Ответить» или на любое сообщение текущего звонка → собеседнику
            const tm = u.message;
            if (tm && tm.reply_to_message && tm.text && config.chatIds.includes(String(tm.chat.id))) {
                const isPrompt = (tm.reply_to_message.text || '').indexOf('TEL_UID: ' + uniqueId) !== -1;
                if (isPrompt || isCallMessage(activeCall, tm.chat.id, tm.reply_to_message.message_id)) {
                    config.lastUpdateId = u.update_id;
                    setSharedLastUpdateId(config.lastUpdateId);
                    sendCallText(tm.text.trim());
                    continue;
                }
            }
            // ответ (reply) на запрос «Введите SMS…»
            const mm = u.message;
            if (mm && mm.reply_to_message && mm.text && config.chatIds.includes(String(mm.chat.id))) {
                const rt = mm.reply_to_message.text || '';
                if (rt.indexOf('PHN_UID: ' + uniqueId) !== -1) {
                    config.lastUpdateId = u.update_id;
                    setSharedLastUpdateId(config.lastUpdateId);
                    const pm = rt.match(/т\.(\d+)/);
                    const text = mm.text.trim().slice(0, 66);
                    if (pm && text) {
                        try {
                            sendChatInput('/sms ' + pm[1] + ' ' + text);
                            sendToTelegram('✅ <b>SMS отправлено (' + displayName + ')</b>\n📱 <code>' + esc(pm[1]) + '</code>\n💬 <code>' + esc(text) + '</code>', false, null);
                        } catch (e) {
                            sendToTelegram('❌ <b>Не удалось отправить SMS (' + displayName + '):</b>\n<code>' + esc(e.message) + '</code>', false, null);
                        }
                    }
                    continue;
                }
            }
            rest.push(u);
        }
        if (rest.length) origProcess(rest);
    };

    debugLog('[PHONE/OFFER] Загружен. Звонки/SMS: ' + (config.phoneNotifications ? 'ВКЛ' : 'ВЫКЛ') +
             ' | Предложения: ' + (config.offerNotifications ? 'ВКЛ' : 'ВЫКЛ'));
})();
// END PHONE & OFFERS MODULE //
// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: ITEMS TRADE (обмен предметами из Telegram)      ║
// ║  Клиент: TradeItems.js (Vue-компонент window.interface    ║
// ║  ('TradeItems')), сервер: ItemsTrade:* в new.pwn.        ║
// ║  Как работает:                                           ║
// ║  • Предложение «… предлагает Вам начать обмен            ║
// ║    предметами» уже приходит кнопками «Принять/Отклонить» ║
// ║    (модуль PHONE & OFFERS). После принятия сервер        ║
// ║    открывает интерфейс TradeItems — модуль видит это и   ║
// ║    присылает карточку обмена с кнопками.                 ║
// ║  • Карточка сама обновляется (предметы, доплата,         ║
// ║    готовность обеих сторон); о действиях партнёра        ║
// ║    приходит отдельное уведомление.                       ║
// ║  • Кнопки: ➕ Положить предмет (в т.ч. «Деньги» из       ║
// ║    инвентаря) · ➖ Забрать предмет · 💰 Доплата (ответом  ║
// ║    числом: 50000, 50к, 2кк) · 🧹 Убрать доплату ·        ║
// ║    ✅ Готов / ❌ Снять готовность · 🤝 Совершить обмен   ║
// ║    (с подтверждением) · 🚫 Прекратить обмен              ║
// ║  События — те же, что шлёт сам интерфейс:                ║
// ║    OnTradeItemsMove(из_конт, из_слот, в_конт, в_слот, N) ║
// ║    OnTradeItemsSetReady(0|1, доплата)                    ║
// ║    OnTradeItemsStart(доплата) · OnTradeItemsCancel()     ║
// ║  Контейнеры: 0 — инвентарь, 1 — «Вы отдаёте» (12 слотов),║
// ║              2 — «Вы получаете» (только чтение).         ║
// ║  Вставляется в КОНЕЦ Code2.js (после PHONE & OFFERS).    ║
// ╚══════════════════════════════════════════════════════════╝
// START ITEMS TRADE MODULE //
(function () {
    'use strict';

    if (config.tradeControl === undefined) config.tradeControl = true;

    const C_INV = 0, C_MY = 1, C_THEM = 2;
    const MY_SLOTS = 12;                 // TradeItems.js: slots:12 у «Вы отдаёте»
    const INV_SLOTS = 20;                // slots:20 у «Инвентаря» (если мало — ищем дальше)
    const PAGE_SIZE = 8;
    const POLL_MS = 700;
    const EDIT_MIN_MS = 1000;
    const CLOSE_MISSES = 3;              // сколько тиков подряд окно должно отсутствовать, чтобы считать обмен завершённым

    // ── утилиты ─────────────────────────────────────────────────
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function btn(text, data) { return { text: text, callback_data: data }; }
    function cb(action) { return 'trd_' + action + '_' + uniqueId; }
    function fmt(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
    function sessionLog(s) { try { if (typeof addSessionLog === 'function') addSessionLog(s); } catch (e) {} }
    function log(s) { try { debugLog('[TRADE] ' + s); } catch (e) {} }
    function short(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

    function sendRaw(html, keyboard, silent) {
        const rec = { html: html, kb: keyboard || null, msgs: [] };
        config.chatIds.forEach(function (chatId) {
            const p = { chat_id: chatId, text: html, parse_mode: 'HTML', disable_notification: !!silent };
            if (keyboard) p.reply_markup = JSON.stringify(keyboard);
            tgApi('sendMessage', p, function (data) {
                if (data && data.result) rec.msgs.push({ chatId: chatId, messageId: data.result.message_id });
            });
        });
        return rec;
    }
    function editRec(rec, html, keyboard) {
        if (!rec) return;
        rec.html = html; rec.kb = keyboard || null;
        rec.msgs.forEach(function (m) { editMessageText(m.chatId, m.messageId, html, keyboard || null); });
    }
    function deleteRec(rec) {
        if (!rec) return;
        rec.msgs.forEach(function (m) { try { deleteMessage(m.chatId, m.messageId); } catch (e) {} });
        rec.msgs = [];
    }
    function say(html, silent) { sendToTelegram(html, silent !== false, null); }

    // отправка события серверу «сырым» способом — игровой sendClientEvent молча теряет события при открытом чате
    function srv(name) {
        const args = Array.prototype.slice.call(arguments, 1);
        const evt = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined) ? window.gm.EVENT_EXECUTE_PUBLIC : 0;
        log('→ ' + name + '(' + args.join(', ') + ')');
        try {
            if (typeof window.sendClientEventHandle === 'function') {
                window.sendClientEventHandle.apply(window, [evt, name].concat(args));
                return true;
            }
        } catch (e) { log('sendClientEventHandle: ' + e.message); }
        try {
            if (typeof window.sendClientEvent === 'function') {
                window.sendClientEvent.apply(window, [evt, { ignoreChat: true }, name].concat(args));
                return true;
            }
        } catch (e) { log('sendClientEvent: ' + e.message); }
        return false;
    }

    // ── доступ к интерфейсу обмена ──────────────────────────────
    // window.interface(name) вернёт компонент, только если окно открыто (иначе false) — вызываем лишь при открытом.
    function getComp() {
        try {
            if (typeof window.getInterfaceStatus !== 'function' || !window.getInterfaceStatus('TradeItems')) return null;
            const c = window.interface('TradeItems');
            return (c && c.items && c.params) ? c : null;
        } catch (e) { return null; }
    }
    function cnt(it) { return (it.count === undefined || it.count === null) ? 1 : Number(it.count) || 0; }

    const FISH = ['Красноперка', 'Щука', 'Сом', 'Карась', 'Тунец', 'Лосось', 'Карп', 'Мальма', 'Осетр', 'Угорь'];
    const BAIT = ['Кусочки хлеба', 'Лягушка', 'Кузнечик', 'Червь', 'Мотыль', 'Опарыш'];
    const LINE = ['Леска 0.15мм', 'Леска 0.3мм', 'Леска 0.85мм'];

    // то же, что getItemName() в PressButton.js
    function itemName(comp, it) {
        const T = comp.itemTypes || {}, info = comp.itemInfo || [];
        const id = Number(it.id), inf = info[id] || {};
        const ex = (it.extraName === undefined || it.extraName === null) ? '' : it.extraName;
        const eid = Number(it.extraID);
        try {
            if (id === T.ITEM_TYPE_SKIN) return 'Одежда (ID: ' + it.extraID + ')';
            const typeKey = Object.keys(T).find(function (k) { return T[k] === id; }) || '';
            if (/^ITEM_TYPE_CASES_/.test(typeKey) || id === T.ITEM_TYPE_NY_2026 || id === T.ITEM_TYPE_CIRCUS) return 'Кейс ' + inf.name;
            if (id === T.ITEM_TYPE_FERTILIZER) return ex + ' удобрение';
            if (id === T.ITEM_TYPE_SEEDS) return 'Семена ' + ex;
            if (id === T.ITEM_TYPE_HARVEST) return String(ex);
            if (id === T.ITEM_TYPE_WATER_CANISTER) return 'Канистра воды (' + ex + 'л)';
            if (id === T.ITEM_TYPE_DRINKS) return "Напиток '" + ex + "'";
            if (id === T.ITEM_TYPE_MEDICAMENT) return "Лекарство '" + ex + "'";
            if (id === T.ITEM_TYPE_CERTIFICATES) return "Сертификат '" + ex + "'";
            if (id === T.ITEM_TYPE_STOLEN_DEVICE) return 'Украденная техника: ' + ex;
            if (id === T.ITEM_TYPE_FISH && FISH[eid] !== undefined) return FISH[eid];
            if (id === T.ITEM_TYPE_FISHING_BAIT && BAIT[eid] !== undefined) return BAIT[eid];
            if (id === T.ITEM_TYPE_FISHING_LINE && LINE[eid] !== undefined) return LINE[eid];
            if (typeof inf.name === 'function') return String(inf.name(ex));
            if (typeof inf.name === 'string') {
                const parts = inf.name.split('{name}');
                return parts.length > 1 ? parts.join(String(ex)) : inf.name;
            }
        } catch (e) {}
        return 'Предмет #' + id;
    }
    function isCombinable(comp, it) {
        const inf = (comp.itemInfo || [])[Number(it.id)] || {};
        return !!inf.combination;
    }
    function itemLine(comp, it) {
        const n = cnt(it);
        let s = '<b>' + esc(itemName(comp, it)) + '</b>';
        if (Number(it.id) === 0) s += ' — ' + fmt(n) + ' руб';
        else if (n > 1) s += ' ×' + fmt(n);
        if (it.wear) s += ' 🔧' + it.wear + '%';
        if (it.tradeBanTime) s += ' 🔒';
        return s;
    }

    // ── снимок состояния обмена ─────────────────────────────────
    function listContainer(comp, c) {
        const o = (comp.items && comp.items[c]) || {};
        return Object.keys(o).map(Number).sort(function (a, b) { return a - b; }).map(function (s) {
            const it = o[s];
            return { slot: s, id: Number(it.id), name: itemName(comp, it), count: cnt(it), line: itemLine(comp, it) };
        });
    }
    function snapshot(comp) {
        const P = comp.params || {}, cur = P.currentPlayer || {}, tg = P.targetPlayer || {};
        return {
            who: String(comp.playerName || '').replace(/_/g, ' '),
            mine: listContainer(comp, C_MY),
            theirs: listContainer(comp, C_THEM),
            myCost: Number(cur.cost) || 0, myReady: !!cur.isReady,
            tCost: Number(tg.cost) || 0, tReady: !!tg.isReady,
            limit: Number(comp.amountLimit) || 0
        };
    }

    // ── карточка обмена ─────────────────────────────────────────
    let session = null;   // { rec, aux, pending, snap, key, lastEdit, lastLine, lastLineAt, confirmGo, misses, startedByMe }

    function cardHtml(snap, note) {
        const L = [];
        L.push('🔄 <b>Обмен предметами (' + esc(displayName) + ')</b>');
        L.push('👤 Партнёр: <b>' + esc(snap.who || '—') + '</b>');
        L.push('');
        L.push('📤 <b>Вы отдаёте</b>');
        if (snap.mine.length) snap.mine.forEach(function (x, i) { L.push((i + 1) + '. ' + x.line); });
        else L.push('<i>пока пусто</i>');
        L.push('💰 Ваша доплата: ' + (snap.myCost ? '<b>' + fmt(snap.myCost) + ' руб</b>' : '<i>нет</i>'));
        L.push(snap.myReady ? '✅ Вы готовы' : '⏳ Вы не готовы');
        L.push('');
        L.push('📥 <b>Вы получаете</b>');
        if (snap.theirs.length) snap.theirs.forEach(function (x, i) { L.push((i + 1) + '. ' + x.line); });
        else L.push('<i>пока пусто</i>');
        L.push('💰 Доплата партнёра: ' + (snap.tCost ? '<b>' + fmt(snap.tCost) + ' руб</b>' : '<i>нет</i>'));
        L.push(snap.tReady ? '✅ Партнёр готов' : '⏳ Партнёр не готов');
        if (snap.myReady && snap.tReady) {
            L.push('');
            L.push('🟢 <b>Оба готовы — можно совершить обмен</b>');
        }
        if (session && session.confirmGo && snap.myReady && snap.tReady) {
            L.push('');
            L.push('⚠️ <b>Подтвердите обмен</b> — после этого предметы и деньги перейдут сразу.');
        }
        if (session && session.lastLine && Date.now() - session.lastLineAt < 60000) {
            L.push('');
            L.push('💬 Сервер: <i>' + esc(session.lastLine) + '</i>');
        }
        if (note) { L.push(''); L.push(note); }
        return L.join('\n');
    }
    function cardKeyboard(snap) {
        const both = snap.myReady && snap.tReady;
        const rows = [];
        rows.push([btn('➕ Положить предмет', cb('put')), btn('➖ Забрать предмет', cb('take'))]);
        rows.push([btn('💰 Доплата', cb('cost')), btn('🧹 Убрать доплату', cb('nocost'))]);
        rows.push([snap.myReady ? btn('❌ Снять готовность', cb('rdy')) : btn('✅ Готов', cb('rdy'))]);
        if (both) {
            if (session && session.confirmGo) rows.push([btn('✅ Да, обменяться', cb('go2')), btn('↩️ Нет', cb('goback'))]);
            else rows.push([btn('🤝 Совершить обмен', cb('go'))]);
        }
        rows.push([btn('🚫 Прекратить обмен', cb('stop')), btn('🔄 Обновить', cb('ref'))]);
        return { inline_keyboard: rows };
    }

    function refreshCard(force) {
        if (!session) return;
        const comp = getComp();
        if (!comp) return;
        const snap = snapshot(comp);
        if (!(snap.myReady && snap.tReady)) session.confirmGo = false;
        const html = cardHtml(snap), kb = cardKeyboard(snap);
        const key = html + JSON.stringify(kb);
        if (key === session.key) return;
        if (!force && Date.now() - session.lastEdit < EDIT_MIN_MS) return;   // следующий тик повторит
        session.key = key; session.lastEdit = Date.now();
        editRec(session.rec, html, kb);
    }
    function refreshSoon() { setTimeout(function () { if (!__c2Stale()) refreshCard(true); }, 450); }

    // уведомление о том, что сделал партнёр
    function diffNotes(prev, snap) {
        const out = [];
        function toMap(a) { const m = {}; a.forEach(function (x) { m[x.slot] = x; }); return m; }
        const pm = toMap(prev.theirs), nm = toMap(snap.theirs);
        Object.keys(nm).forEach(function (s) {
            const n = nm[s], p = pm[s];
            if (!p || p.id !== n.id) out.push('📥 Партнёр положил: ' + n.line);
            else if (p.count !== n.count) out.push('📥 Партнёр изменил количество: ' + n.line);
        });
        Object.keys(pm).forEach(function (s) {
            if (!nm[s] || nm[s].id !== pm[s].id) out.push('↩️ Партнёр убрал: <b>' + esc(pm[s].name) + '</b>');
        });
        if (snap.tCost !== prev.tCost) out.push(snap.tCost ? '💰 Партнёр указал доплату: <b>' + fmt(snap.tCost) + ' руб</b>' : '💰 Партнёр убрал доплату');
        if (snap.tReady !== prev.tReady) out.push(snap.tReady ? '✅ Партнёр готов к обмену' : '⏳ Партнёр снял готовность');
        if (snap.myReady && snap.tReady && !(prev.myReady && prev.tReady)) out.push('🟢 Оба готовы — можно совершить обмен');
        return out.slice(0, 8);
    }

    // ── жизненный цикл ──────────────────────────────────────────
    function openSession(comp) {
        const snap = snapshot(comp);
        session = { rec: null, aux: null, pending: null, snap: snap, key: '', lastEdit: Date.now(), lastLine: '', lastLineAt: 0, confirmGo: false, misses: 0, startedByMe: false };
        const html = cardHtml(snap), kb = cardKeyboard(snap);
        session.key = html + JSON.stringify(kb);
        session.rec = sendRaw(html, kb, false);
        sessionLog('🔄 Обмен предметами с ' + snap.who);
        log('обмен открыт: ' + snap.who);
    }
    function closeSession() {
        const s = session;
        if (!s) return;
        session = null;
        deleteRec(s.aux);
        const recent = s.lastLine && Date.now() - s.lastLineAt < 8000;
        let note = s.startedByMe
            ? '🏁 <b>Обмен отправлен на завершение</b> — окно закрыто, проверьте инвентарь'
            : '🔚 <b>Окно обмена закрыто</b>';
        if (recent) note += '\n💬 <i>' + esc(s.lastLine) + '</i>';
        editRec(s.rec, cardHtml(s.snap, note), null);
        sessionLog('🔄 Обмен закрыт');
        log('обмен закрыт');
    }
    function tick() {
        if (__c2Stale() || !config.tradeControl) return;
        let comp = null;
        try { comp = getComp(); } catch (e) {}
        if (comp) {
            if (!session) { openSession(comp); return; }
            session.misses = 0;
            const snap = snapshot(comp);
            const notes = diffNotes(session.snap, snap);
            session.snap = snap;
            if (notes.length) say('🔄 <b>Обмен (' + esc(displayName) + ')</b>\n' + notes.join('\n'), false);
            refreshCard(false);
        } else if (session) {
            if (++session.misses >= CLOSE_MISSES) closeSession();
        }
    }
    setInterval(tick, POLL_MS);

    // ── действия ────────────────────────────────────────────────
    function costOf(comp) { return Number((comp.params.currentPlayer || {}).cost) || 0; }

    function setReady(comp, on) {
        const cur = comp.params.currentPlayer;
        cur.isReady = !!on;
        return srv('OnTradeItemsSetReady', on ? 1 : 0, costOf(comp));
    }

    // перенос предмета — как drop в интерфейсе (onDrop → onItemChanged / окно количества → OnTradeItemsMove)
    function moveItem(comp, fromC, fromS, toC, wantCount) {
        const items = comp.items;
        const src = items[fromC] && items[fromC][fromS];
        if (!src) return { ok: false, err: 'предмета уже нет в этой ячейке' };
        if (src.tradeBanTime) return { ok: false, err: 'предмет под запретом передачи 🔒' };
        const total = cnt(src);
        const combinable = isCombinable(comp, src);
        let n = combinable ? Math.max(1, Math.min(Number(wantCount) || 1, total)) : total;
        if (src.count === undefined || src.count === null) n = 1;

        const tItems = items[toC] || (items[toC] = {});
        let toS = -1;
        if (combinable) {
            Object.keys(tItems).forEach(function (k) {
                const t = tItems[k];
                if (toS < 0 && t && t.id === src.id && String(t.extraID) === String(src.extraID) && String(t.extraName) === String(src.extraName)) toS = Number(k);
            });
        }
        if (toS < 0) {
            const limit = toC === C_MY ? MY_SLOTS : INV_SLOTS + 40;
            for (let s = 0; s < limit; s++) if (!tItems[s]) { toS = s; break; }
        }
        if (toS < 0) return { ok: false, err: toC === C_MY ? 'в «Вы отдаёте» нет свободных ячеек (максимум ' + MY_SLOTS + ')' : 'в инвентаре нет свободных ячеек' };

        const wasReady = !!comp.params.currentPlayer.isReady;
        const name = itemName(comp, src);
        if (!srv('OnTradeItemsMove', fromC, fromS, toC, toS, n)) return { ok: false, err: 'не удалось отправить событие серверу' };

        // локальное состояние — ровно как делает интерфейс
        const dst = tItems[toS];
        if (n >= total) {
            delete items[fromC][fromS];
            if (dst) dst.count = cnt(dst) + n; else tItems[toS] = src;
        } else {
            src.count = total - n;
            if (dst) dst.count = cnt(dst) + n; else tItems[toS] = Object.assign({}, src, { count: n });
        }
        comp.items = Object.assign({}, comp.items);
        comp.params.currentPlayer.isReady = false;
        if (wasReady) srv('OnTradeItemsSetReady', 0, costOf(comp));
        return { ok: true, name: name, n: n, toS: toS };
    }

    function setCost(comp, amount) {
        const limit = Number(comp.amountLimit) || 0;
        amount = Math.max(0, Math.floor(Number(amount) || 0));
        if (limit && amount > limit) amount = limit;
        const cur = comp.params.currentPlayer;
        const wasReady = !!cur.isReady;
        cur.cost = amount ? String(amount) : '';
        if (wasReady) { cur.isReady = false; srv('OnTradeItemsSetReady', 0, amount); }
        return { amount: amount, wasReady: wasReady };
    }

    function parseAmount(text) {
        const m = String(text).toLowerCase().replace(/[\s_,.']/g, '').match(/^(\d+)(к{1,2}|k{1,2})?$/);
        if (!m) return null;
        let v = Number(m[1]);
        if (m[2]) v *= Math.pow(1000, m[2].length);
        return Number.isFinite(v) ? v : null;
    }

    // ── вспомогательное окно: выбор предмета / количества ──────
    function closeAux() { if (session) { deleteRec(session.aux); session.aux = null; session.pending = null; } }
    function showAux(html, kb) {
        if (!session) return;
        if (session.aux && session.aux.msgs.length) editRec(session.aux, html, kb);
        else session.aux = sendRaw(html, kb, true);
    }
    function showPicker(mode, page) {
        const comp = getComp();
        if (!comp || !session) return;
        const from = mode === 'put' ? C_INV : C_MY;
        const items = (comp.items && comp.items[from]) || {};
        const slots = Object.keys(items).map(Number).sort(function (a, b) { return a - b; });
        if (!slots.length) {
            closeAux();
            say(mode === 'put' ? '⚠️ <b>В инвентаре нечего класть</b> (' + esc(displayName) + ')' : '⚠️ <b>В «Вы отдаёте» пусто</b> (' + esc(displayName) + ')');
            return;
        }
        const pages = Math.ceil(slots.length / PAGE_SIZE);
        page = Math.max(0, Math.min(page || 0, pages - 1));
        const part = slots.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
        const map = {};
        const rows = [];
        part.forEach(function (s) {
            const it = items[s];
            map[s] = Number(it.id);
            const n = cnt(it);
            const label = (it.tradeBanTime ? '🔒 ' : '') + short(itemName(comp, it), 26) + (Number(it.id) === 0 ? ' — ' + fmt(n) : (n > 1 ? ' ×' + fmt(n) : ''));
            rows.push([btn(label, cb('s' + s))]);
        });
        if (pages > 1) {
            const nav = [];
            if (page > 0) nav.push(btn('◀️', cb('pg' + (page - 1))));
            nav.push(btn((page + 1) + '/' + pages, cb('ref')));
            if (page < pages - 1) nav.push(btn('▶️', cb('pg' + (page + 1))));
            rows.push(nav);
        }
        rows.push([btn('✖️ Закрыть', cb('x'))]);
        session.pending = { mode: mode, page: page, map: map, stage: 'pick' };
        showAux((mode === 'put' ? '➕ <b>Что положить в обмен?</b>' : '➖ <b>Что забрать из обмена?</b>') + ' (' + esc(displayName) + ')\n<i>Выберите предмет из списка</i>', { inline_keyboard: rows });
    }
    function showQty(slot) {
        const comp = getComp();
        if (!comp || !session || !session.pending) return;
        const p = session.pending;
        const from = p.mode === 'put' ? C_INV : C_MY;
        const it = comp.items[from] && comp.items[from][slot];
        if (!it || Number(it.id) !== p.map[slot]) { showPicker(p.mode, p.page); return; }
        if (it.tradeBanTime) { say('⚠️ <b>Предмет под запретом передачи 🔒</b> (' + esc(displayName) + ')'); return; }
        const total = cnt(it);
        if (!isCombinable(comp, it) || total <= 1 || (it.count === undefined || it.count === null)) {
            doMove(p.mode, slot, total);         // нельзя дробить — переносим целиком, как в игре
            return;
        }
        p.stage = 'qty'; p.slot = slot; p.total = total;
        const quick = [1, 5, 10, 50, 100, 1000, 10000].filter(function (q) { return q < total; });
        const rows = [];
        for (let i = 0; i < quick.length; i += 3) rows.push(quick.slice(i, i + 3).map(function (q) { return btn(String(fmt(q)), cb('q' + q)); }));
        rows.push([btn('Все (' + fmt(total) + ')', cb('qall')), btn('✍️ Своё число', cb('qin'))]);
        rows.push([btn('⬅️ К списку', cb('pg' + p.page)), btn('✖️ Закрыть', cb('x'))]);
        showAux('🔢 <b>' + esc(itemName(comp, it)) + '</b>\nВсего: <b>' + fmt(total) + '</b>' + (Number(it.id) === 0 ? ' руб' : '') + '\nСколько ' + (p.mode === 'put' ? 'положить' : 'забрать') + '?', { inline_keyboard: rows });
    }
    function doMove(mode, slot, n) {
        const comp = getComp();
        if (!comp) { say('⌛ <b>Обмен уже закрыт</b>'); return; }
        const from = mode === 'put' ? C_INV : C_MY;
        const to = mode === 'put' ? C_MY : C_INV;
        const r = moveItem(comp, from, slot, to, n);
        closeAux();
        if (!r.ok) { say('⚠️ <b>Не получилось (' + esc(displayName) + '):</b> ' + esc(r.err)); return; }
        log((mode === 'put' ? 'положил ' : 'забрал ') + r.name + ' ×' + r.n);
        say((mode === 'put' ? '📤 Положил: ' : '↩️ Забрал: ') + '<b>' + esc(r.name) + '</b> ×' + fmt(r.n) + ' (' + esc(displayName) + ')');
        refreshSoon();
    }

    // ── кнопки ──────────────────────────────────────────────────
    function handleButton(cq) {
        const data = cq.data, chatId = cq.message.chat.id, messageId = cq.message.message_id;
        answerCallbackQuery(cq.id);
        const act = data.slice(4, data.length - uniqueId.length - 1);
        const comp = getComp();
        if (!session || !comp) {
            editMessageText(chatId, messageId, '⌛ <b>Обмен уже закрыт</b> (' + esc(displayName) + ')', null);
            return;
        }
        let m;
        switch (act) {
            case 'ref': refreshCard(true); if (session.pending && session.pending.stage === 'pick') showPicker(session.pending.mode, session.pending.page); return;
            case 'put': case 'take': showPicker(act, 0); return;
            case 'x': closeAux(); return;
            case 'cost': {
                const lim = Number(comp.amountLimit) || 0;
                sendRaw('💰 <b>Доплата за обмен (' + esc(displayName) + ')</b>\nОтветьте числом' + (lim ? ' (до ' + fmt(lim) + ' руб)' : '') + ': <code>50000</code>, <code>50к</code>, <code>2кк</code>. <code>0</code> — убрать доплату.\n<i>Доплата уходит партнёру вместе с «Готов» (если вы уже были готовы — готовность снимется).</i>\n🔑 TRD_UID: ' + uniqueId + '\n🔑 TRD_MODE: cost',
                    { force_reply: true }, false);
                return;
            }
            case 'nocost': {
                const r = setCost(comp, 0);
                say('🧹 <b>Доплата убрана (' + esc(displayName) + ')</b>' + (r.wasReady ? '\n<i>Готовность снята — нажмите «Готов» снова</i>' : ''));
                refreshSoon();
                return;
            }
            case 'rdy': {
                const on = !comp.params.currentPlayer.isReady;
                setReady(comp, on);
                log(on ? 'готов' : 'снял готовность');
                refreshSoon();
                return;
            }
            case 'go': {
                if (!(comp.params.currentPlayer.isReady && comp.params.targetPlayer.isReady)) { say('⚠️ <b>Обмен невозможен — готовы не оба</b> (' + esc(displayName) + ')'); refreshCard(true); return; }
                session.confirmGo = true; refreshCard(true); return;
            }
            case 'goback': session.confirmGo = false; refreshCard(true); return;
            case 'go2': {
                if (!(comp.params.currentPlayer.isReady && comp.params.targetPlayer.isReady)) { session.confirmGo = false; say('⚠️ <b>Обмен невозможен — готовы не оба</b> (' + esc(displayName) + ')'); refreshCard(true); return; }
                session.confirmGo = false;
                session.startedByMe = true;
                srv('OnTradeItemsStart', costOf(comp));
                say('🤝 <b>Обмен подтверждён (' + esc(displayName) + ')</b> — отправлено на сервер');
                refreshSoon();
                return;
            }
            case 'stop': {
                session.startedByMe = false;
                srv('OnTradeItemsCancel');
                say('🚫 <b>Обмен прекращён (' + esc(displayName) + ')</b>');
                return;
            }
            case 'qall': {
                const p = session.pending;
                if (p && p.stage === 'qty') doMove(p.mode, p.slot, p.total);
                return;
            }
            case 'qin': {
                const p = session.pending;
                if (!p || p.stage !== 'qty') return;
                sendRaw('🔢 <b>Сколько ' + (p.mode === 'put' ? 'положить' : 'забрать') + '? (' + esc(displayName) + ')</b>\nОтветьте числом от 1 до ' + fmt(p.total) + ' (можно <code>50к</code>, <code>2кк</code>).\n🔑 TRD_UID: ' + uniqueId + '\n🔑 TRD_MODE: qty',
                    { force_reply: true }, false);
                return;
            }
        }
        if ((m = act.match(/^pg(\d+)$/))) { if (session.pending) showPicker(session.pending.mode, Number(m[1])); return; }
        if ((m = act.match(/^s(\d+)$/))) { if (session.pending && session.pending.stage === 'pick') showQty(Number(m[1])); return; }
        if ((m = act.match(/^q(\d+)$/))) {
            const p = session.pending;
            if (p && p.stage === 'qty') doMove(p.mode, p.slot, Number(m[1]));
            return;
        }
    }

    // ответ (reply) на запрос доплаты / количества
    function handleReply(tm) {
        const rt = tm.reply_to_message.text || '';
        const text = String(tm.text || '').trim();
        const comp = getComp();
        if (!session || !comp) { say('⌛ <b>Обмен уже закрыт (' + esc(displayName) + ')</b> — ответ не принят'); return; }
        const v = parseAmount(text);
        if (v === null) { say('⚠️ <b>Не понял число (' + esc(displayName) + '):</b> <code>' + esc(short(text, 30)) + '</code> — нужно например 50000, 50к, 2кк'); return; }
        if (rt.indexOf('TRD_MODE: cost') !== -1) {
            const r = setCost(comp, v);
            say(r.amount ? '💰 <b>Доплата ' + fmt(r.amount) + ' руб (' + esc(displayName) + ')</b>' + (r.wasReady ? '\n<i>Готовность снята — нажмите «Готов» (доплата уйдёт вместе с ней)</i>' : '\n<i>Уйдёт партнёру, когда нажмёте «Готов»</i>') : '🧹 <b>Доплата убрана (' + esc(displayName) + ')</b>');
            if ((Number(comp.amountLimit) || 0) && v > Number(comp.amountLimit)) say('ℹ️ Ограничено лимитом: ' + fmt(comp.amountLimit) + ' руб');
            refreshSoon();
        } else if (rt.indexOf('TRD_MODE: qty') !== -1) {
            const p = session.pending;
            if (!p || p.stage !== 'qty') { say('⚠️ <b>Выбор предмета уже закрыт (' + esc(displayName) + ')</b> — откройте список заново'); return; }
            if (v < 1) { say('⚠️ <b>Количество должно быть ≥ 1</b>'); return; }
            doMove(p.mode, p.slot, Math.min(v, p.total));
        }
    }

    // ── последняя строка сервера про обмен (показывается в карточке) ──
    function onChat(raw) {
        if (!session) return;
        const msg = String(raw).replace(/\{btn:[^}]*\}/g, '').replace(/\{v:([^}]*)\}/g, '$1').replace(/\{[0-9A-Fa-f]{6}\}/g, '').replace(/\s+/g, ' ').trim();
        if (msg.length > 200 || !/обмен|доплат|перевес|слот|нет места|нельзя/i.test(msg)) return;
        if (/^\S+\s*\[\d+\]\s*:/.test(msg) || /^\[[^\]]+\]\s/.test(msg)) return;   // обычная речь игроков
        session.lastLine = msg; session.lastLineAt = Date.now();
        refreshSoon();
    }
    function installChatHook() {
        const cur = window.OnChatAddMessage;
        if (typeof cur === 'function' && !cur.__trdWrapped) {
            const wrapped = function (e, colorArg, t) {
                cur.call(this, e, colorArg, t);
                if (!__c2Stale()) { try { onChat(String(e)); } catch (err) {} }
            };
            Object.keys(cur).forEach(function (k) { if (k.indexOf('__') === 0) wrapped[k] = cur[k]; });   // чтобы другие модули не обернули повторно
            wrapped.__trdWrapped = true;
            window.OnChatAddMessage = wrapped;
        }
    }
    installChatHook();
    if (typeof initializeChatMonitor === 'function' && !initializeChatMonitor.__trdPatched) {
        const origInit = initializeChatMonitor;
        const patched = function () {
            const res = origInit.apply(this, arguments);
            installChatHook();
            return res;
        };
        patched.__trdPatched = true;
        initializeChatMonitor = patched;
    }

    // ── processUpdates: наши кнопки и ответы ────────────────────
    function isOurCallback(d) { return typeof d === 'string' && d.indexOf('trd_') === 0; }
    function isMine(d) { return d.endsWith('_' + uniqueId); }
    function isOurReply(tm) {
        const rt = (tm.reply_to_message && tm.reply_to_message.text) || '';
        return rt.split('\n').some(function (l) { return l.indexOf('TRD_UID: ') !== -1 && l.trim().endsWith('TRD_UID: ' + uniqueId); });
    }
    const origProcess = processUpdates;
    processUpdates = function (updates) {
        const rest = [];
        for (const u of updates) {
            const q = u.callback_query;
            if (q && isOurCallback(q.data) && config.chatIds.includes(String(q.message.chat.id))) {
                config.lastUpdateId = u.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
                if (isMine(q.data) && !__c2Stale()) {
                    try { handleButton(q); } catch (e) { log('callback error: ' + e.message); say('❌ <b>Ошибка обмена (' + esc(displayName) + '):</b>\n<code>' + esc(e.message) + '</code>'); }
                } else {
                    answerCallbackQuery(q.id);
                }
                continue;
            }
            const tm = u.message;
            if (tm && tm.reply_to_message && tm.text && config.chatIds.includes(String(tm.chat.id)) && isOurReply(tm)) {
                config.lastUpdateId = u.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
                if (!__c2Stale()) {
                    try { handleReply(tm); } catch (e) { log('reply error: ' + e.message); say('❌ <b>Ошибка обмена (' + esc(displayName) + '):</b>\n<code>' + esc(e.message) + '</code>'); }
                }
                continue;
            }
            rest.push(u);
        }
        if (rest.length) origProcess(rest);
    };

    debugLog('[TRADE] Загружен. Управление обменом из Telegram: ' + (config.tradeControl ? 'ВКЛ' : 'ВЫКЛ'));
})();
// END ITEMS TRADE MODULE //
