// VK.js — тестовый транспорт «ВКонтакте вместо Telegram».
// Подключается из Load.js ТОЛЬКО если токен аккаунта начинается с "vk1.".
// Перехватывает XHR на api.telegram.org и переводит их в VK API, поэтому Code.js / Code2.js / Code3.js не меняются.
// Токен в лончере: vk1.a.XXXX@123456789  (после @ — peer_id того, кто управляет ботом).
// Без @peer_id сообщество просто ответит вам вашим ID и ничего выполнять не будет.
// Скрин и голос шлют сами моды клиента (нужна сборка с Mods/hm_vk.h); ключу нужны права: сообщения, фотографии, документы.
(function () {
    if (window.__hbVk) return;

    const V = '5.199';
    const TG_RE = /^https:\/\/api\.telegram\.org\/bot(vk1\.[^\/]+)\/(\w+)(?:\?(.*))?$/;
    const log = (...a) => console.log('[VK]', ...a);

    const P = XMLHttpRequest.prototype;
    const orig = { open: P.open, send: P.send, header: P.setRequestHeader, abort: P.abort, getHeader: P.getResponseHeader };

    let TOKEN = '', PEER = 0, GROUP = 0;
    let ready = null;          // промис инициализации
    let useXhr = false;        // api.vk.com через XHR (если webview не проверяет CORS), иначе JSONP
    let historyMode = false;   // long poll недоступен — читаем историю, кнопки обычные (text)

    // ── Транспорт ──────────────────────────────────────────────
    function http(method, url, body, timeout) {
        return new Promise((resolve, reject) => {
            const x = new XMLHttpRequest();
            orig.open.call(x, method, url, true);
            if (body) orig.header.call(x, 'Content-Type', 'application/x-www-form-urlencoded');
            x.timeout = timeout || 15000;
            x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch (e) { reject(e); } };
            x.onerror = x.ontimeout = () => reject(new Error('network'));
            orig.send.call(x, body || null);
        });
    }

    let cbSeq = 0;
    function jsonp(url) {
        return new Promise((resolve, reject) => {
            const name = '__vkcb' + (++cbSeq) + '_' + Date.now();
            const s = document.createElement('script');
            const done = () => { clearTimeout(timer); s.remove(); window[name] = () => {}; setTimeout(() => delete window[name], 60000); };
            const timer = setTimeout(() => { done(); reject(new Error('network')); }, 15000);
            window[name] = data => { done(); resolve(data); };
            s.onerror = () => { done(); reject(new Error('network')); };
            s.src = url + '&callback=' + name;
            (document.head || document.documentElement).appendChild(s);
        });
    }

    function encode(params) {
        return Object.keys(params).filter(k => params[k] !== undefined && params[k] !== null)
            .map(k => k + '=' + encodeURIComponent(params[k])).join('&');
    }

    async function api(method, params) {
        const body = encode(Object.assign({}, params, { access_token: TOKEN, v: V }));
        const url = 'https://api.vk.com/method/' + method;
        const data = useXhr ? await http('POST', url, body) : await jsonp(url + '?' + body);
        if (data.error) {
            const e = new Error(data.error.error_msg);
            e.code = data.error.error_code;
            throw e;
        }
        return data.response;
    }

    // ── Текст и клавиатуры ─────────────────────────────────────
    function plain(html) {
        return String(html == null ? '' : html)
            .replace(/<a\s+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
            .replace(/<\/?(b|i|u|s|code|pre|a|tg-spoiler|blockquote|em|strong)(\s[^>]*)?>/gi, '')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }

    // JSONP — это GET, длинный URL сервер не примет: режем по длине в закодированном виде
    function chunks(text) {
        const limit = useXhr ? 12000 * 6 : 6000;
        const out = [];
        let cur = '', len = 0;
        for (const ch of text) {
            const n = encodeURIComponent(ch).length;
            if (len + n > limit || cur.length >= 4000) { out.push(cur); cur = ''; len = 0; }
            cur += ch; len += n;
        }
        out.push(cur || ' ');
        return out;
    }

    const COLORS = { primary: 'primary', success: 'positive', danger: 'negative' };
    function button(b, m) {
        const label = Array.from(String(b.text)).slice(0, 40).join('');
        const link = b.url || (b.web_app && b.web_app.url);
        if (link) return { action: { type: 'open_link', link, label } };
        const payload = b._pg !== undefined ? { pg: b._pg, m } : b._cancel ? { x: 1, m } : { d: b.callback_data, m };
        return {
            action: { type: historyMode ? 'text' : 'callback', label, payload: JSON.stringify(payload) },
            color: COLORS[b.style] || 'secondary'
        };
    }

    // Лимит inline-клавиатуры VK: 6 рядов, 5 кнопок в ряду, 10 кнопок всего. Большие меню листаются.
    function paginate(rows) {
        let norm = [];
        rows.forEach(r => { for (let i = 0; i < r.length; i += 5) norm.push(r.slice(i, i + 5)); });
        const count = a => a.reduce((n, r) => n + r.length, 0);
        if (norm.length <= 6 && count(norm) <= 10) return [norm];
        const last = norm[norm.length - 1];
        const back = last.length === 1 && /назад/i.test(last[0].text) ? norm.pop() : null;
        const maxButtons = back ? 7 : 8, maxRows = back ? 4 : 5;
        const pages = [];
        let page = [];
        norm.forEach(r => {
            if (page.length && (page.length >= maxRows || count(page) + r.length > maxButtons)) { pages.push(page); page = []; }
            page.push(r);
        });
        if (page.length) pages.push(page);
        const total = pages.length;
        return pages.map((p, i) => {
            const nav = [
                { text: '◀️ ' + ((i - 1 + total) % total + 1) + '/' + total, _pg: (i - 1 + total) % total },
                { text: ((i + 1) % total + 1) + '/' + total + ' ▶️', _pg: (i + 1) % total }
            ];
            return p.concat([nav], back ? [back] : []);
        });
    }

    function keyboard(msg) {
        const mk = msg.markup;
        let rows = (mk && mk.inline_keyboard) || [];
        if (mk && mk.force_reply) rows = [[{ text: '✖️ Отмена', _cancel: true }]];
        const pages = paginate(rows.filter(r => r.length));
        msg.page = Math.min(msg.page || 0, pages.length - 1);
        return JSON.stringify({ inline: true, buttons: pages[msg.page].map(r => r.map(b => button(b, msg.m))) });
    }

    // ── Память об отправленных сообщениях (VK не умеет менять только кнопки) ──
    const byCmid = new Map(), byM = new Map();
    let mSeq = Date.now() % 1000000;
    function remember(msg) {
        byM.set(msg.m, msg);
        if (msg.cmid) byCmid.set(msg.cmid, msg);
        while (byM.size > 300) {
            const old = byM.values().next().value;
            byM.delete(old.m); byCmid.delete(old.cmid);
        }
    }
    // Картинки и голосовые шлют моды, не этот файл: такое сообщение читаем из VK. Вложение перечитываем каждый раз —
    // мод мог заменить кадр (Live), а messages.edit без attachment его бы стёр.
    function attStr(a) {
        const o = a[a.type];
        if (!o || o.id === undefined) return '';
        return (a.type === 'audio_message' ? 'doc' : a.type) + o.owner_id + '_' + o.id + (o.access_key ? '_' + o.access_key : '');
    }
    const STYLES = { primary: 'primary', positive: 'success', negative: 'danger' };
    // Клавиатура VK → telegram-клавиатура (нужна Code.js для «Назад»). null — нет кнопок или это страница большого меню.
    function fromVkKeyboard(kb) {
        if (!kb || !kb.buttons || !kb.buttons.length) return null;
        let paged = false;
        const rows = kb.buttons.map(row => row.map(b => {
            let p = b.action.payload || {};
            if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = {}; } }
            if (p.d === undefined) paged = true;
            return { text: b.action.label, callback_data: p.d, style: STYLES[b.color] };
        }));
        return paged ? null : { inline_keyboard: rows };
    }
    async function recall(cmid) {
        const cached = byCmid.get(cmid);
        if (cached && !cached.att && !cached.unknown) return cached;
        const msg = cached || { m: ++mSeq, cmid, text: '', markup: null };
        try {
            const r = await api('messages.getByConversationMessageId', { peer_id: PEER, conversation_message_ids: cmid });
            const it = r.items[0];
            if (it) {
                const list = it.attachments || [];
                msg.text = it.text;
                msg.att = list.map(attStr).filter(Boolean).join(',');
                msg.kind = list.some(a => a.type === 'photo') ? 'photo' : list.some(a => a.type === 'audio_message' || a.type === 'doc') ? 'voice' : '';
                msg.markup = fromVkKeyboard(it.keyboard) || msg.markup;
                msg.unknown = false;
            }
        } catch (e) {
            log('не удалось прочитать сообщение:', e.message);
            if (!cached) msg.unknown = true;
        }
        remember(msg);
        return msg;
    }

    async function send(text, markup, silent) {
        const msg = { m: ++mSeq, cmid: 0, text: '', markup };
        const parts = chunks(plain(text));
        for (let i = 0; i < parts.length; i++) {
            const last = i === parts.length - 1;
            msg.text = parts[i];
            const r = await api('messages.send', {
                peer_ids: PEER, message: parts[i], random_id: Math.floor(Math.random() * 2e9),
                keyboard: last && markup ? keyboard(msg) : undefined,
                disable_mentions: 1, dont_parse_links: 1,
                silent: silent ? 1 : undefined      // без звука; в документации messages.send параметра нет, но он работает (проверено на автовходе)
            });
            if (r[0].error) throw new Error(r[0].error.description || 'send error');
            msg.cmid = r[0].conversation_message_id;
        }
        remember(msg);
        return msg;
    }

    function edit(msg) {
        // не знаем, есть ли вложение, — лучше не править, чем стереть картинку или голосовое
        if (msg.unknown) return Promise.reject(new Error('сообщение не прочитано, правка отменена'));
        return api('messages.edit', {
            attachment: msg.att || undefined,
            peer_id: PEER, conversation_message_id: msg.cmid, message: msg.text || ' ',
            keyboard: msg.markup ? keyboard(msg) : JSON.stringify({ inline: true, buttons: [] }),
            dont_parse_links: 1
        });
    }

    // ── Входящие события → «updates» в формате Telegram ────────
    const queue = [];
    let updateSeq = 0, wake = [];
    let pendingPrompt = null;              // замена force_reply: следующее обычное сообщение = ответ
    const chatId = () => Number((window.CHAT_IDS || [])[0]) || PEER;

    function push(update) {
        update.update_id = ++updateSeq;
        queue.push(update);
        wake.splice(0).forEach(f => f());
    }

    // Запрос ввода отработал (пришёл ответ или нажата другая кнопка) — убираем под ним «✖️ Отмена»
    function closePrompt(cmid) {
        const msg = byCmid.get(cmid);
        if (!msg || !msg.markup || !msg.markup.force_reply) return;
        msg.markup = null;
        edit(msg).catch(e => log('кнопка отмены:', e.message));
    }

    // VK не даёт изменить слишком старое сообщение (ошибка 909), и меню на нём «не нажимается».
    // Тогда присылаем меню новым сообщением — но только в ответ на нажатие, чтобы фоновые обновления не плодили копии.
    let pressed = { cmid: 0, at: 0 };
    const moved = new Map();               // старое сообщение → новое, которое его заменило
    const actual = cmid => moved.get(cmid) || cmid;
    async function editOrResend(msg) {
        try { await edit(msg); }
        catch (e) {
            if (e.code !== 909 || !msg.markup || pressed.cmid !== msg.cmid || Date.now() - pressed.at > 30000) throw e;
            const fresh = await send(msg.text, msg.markup);
            moved.set(msg.cmid, fresh.cmid);
        }
    }

    async function onButton(payload, userId, cmid, eventId) {
        if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch (e) { return; } }
        if (!payload) return;
        if (cmid) pressed = { cmid, at: Date.now() };
        // Крутилку на кнопке снимаем сразу: даже если дальше что-то сломается, она не зависнет
        if (eventId) api('messages.sendMessageEventAnswer', { event_id: eventId, user_id: userId, peer_id: PEER })
            .catch(e => log('ответ на нажатие:', e.message));
        const msg = cmid ? await recall(cmid) : byM.get(payload.m);
        if (payload.d === undefined) {     // служебные кнопки самого VK.js
            if (!msg) return;
            if (payload.x) {
                pendingPrompt = null;
                await api('messages.delete', { peer_id: PEER, cmids: msg.cmid, delete_for_all: 1 }).catch(() => {});
            } else if (payload.pg !== undefined && msg.markup) {
                msg.page = payload.pg;
                await editOrResend(msg).catch(e => log('листание:', e.message));
            }
            return;
        }
        if (pendingPrompt) closePrompt(pendingPrompt.cmid);
        pendingPrompt = null;
        const id = eventId || 'h' + updateSeq + '_' + Date.now();
        const message = { message_id: msg ? msg.cmid : 0, chat: { id: chatId() }, reply_markup: (msg && msg.markup) || undefined };
        // как в Telegram: у фото и голосового подпись (caption), Screen.js и Voice.js смотрят на photo / voice
        if (msg && msg.att) {
            message.caption = msg.text;
            if (msg.kind === 'photo') message.photo = [{}];
            else if (msg.kind === 'voice') message.voice = {};
        } else message.text = msg ? msg.text : '';
        push({ callback_query: { id, data: payload.d, from: { id: userId }, message } });
    }

    // Команды самого бота не считаются ответом на запрос ввода. Всё остальное с «/» (например /report) уходит в игровой чат, как в Telegram.
    const BOT_CMD = /^\/(reload|dbg_on|dbg_off|p_on|p_off|soob_on|soob_off|mesto_on|mesto_off|list|register|start|afk_n\w*|chat\S+_\d+)(?![a-z_])/i;

    let toldIdAt = 0;
    async function onMessage(m) {
        if (m.out || m.from_id < 0) return;
        if (!PEER || m.peer_id !== PEER) {
            if (!PEER && Date.now() - toldIdAt > 3000) {
                toldIdAt = Date.now();
                api('messages.send', {
                    peer_id: m.peer_id, random_id: Math.floor(Math.random() * 2e9),
                    message: 'Ваш peer_id: ' + m.peer_id + '\nДобавьте его к токену в лончере: токен@' + m.peer_id + ' и переустановите код.'
                }).catch(e => log(e.message));
            }
            return;
        }
        if (m.payload) return onButton(m.payload, m.from_id, 0, null);

        const text = String(m.text || '').replace(/^\[club\d+\|[^\]]*\][\s,]*/, '');
        const update = { message: { message_id: m.conversation_message_id, chat: { id: chatId() }, from: { id: m.from_id, is_bot: false }, text } };
        const reply = m.reply_message;
        if (reply) {
            update.message.reply_to_message = { message_id: reply.conversation_message_id, text: reply.text };
        } else if (pendingPrompt && text && !BOT_CMD.test(text) && Date.now() - pendingPrompt.at < 10 * 60000) {
            update.message.reply_to_message = { message_id: pendingPrompt.cmid, text: pendingPrompt.text };
        }
        if (reply) closePrompt(reply.conversation_message_id);
        if (pendingPrompt) closePrompt(pendingPrompt.cmid);
        pendingPrompt = null;
        push(update);
    }

    async function onEvents(list) {
        for (const u of list) {
            try {
                if (u.type === 'message_new') await onMessage(u.object.message);
                else if (u.type === 'message_event' && u.object.peer_id === PEER) {
                    await onButton(u.object.payload, u.object.user_id, u.object.conversation_message_id, u.object.event_id);
                }
            } catch (e) { log('событие:', e.message); report(e.message); }
        }
    }

    // ── Long Poll ──────────────────────────────────────────────
    let lp = null;
    const getLp = async () => { lp = await api('groups.getLongPollServer', { group_id: GROUP }); };
    async function lpOnce(wait) {
        const r = await http('GET', lp.server + '?act=a_check&key=' + lp.key + '&ts=' + lp.ts + '&wait=' + wait, null, (wait + 10) * 1000);
        if (r.failed === 1) lp.ts = r.ts;
        else if (r.failed) await getLp();
        else { lp.ts = r.ts; await onEvents(r.updates || []); }
    }
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    async function lpLoop() {
        for (;;) {
            try { await lpOnce(25); }
            catch (e) { log('long poll:', e.message); await sleep(3000); try { await getLp(); } catch (e2) {} }
        }
    }

    // Запасной режим: читаем диалог через api (JSONP)
    async function historyLoop() {
        let lastCmid = -1;
        const startedAt = Math.floor(Date.now() / 1000);
        for (;;) {
            try {
                if (PEER) {
                    const items = (await api('messages.getHistory', { peer_id: PEER, count: 20 })).items.reverse();
                    const fresh = items.filter(m => lastCmid < 0 ? m.date >= startedAt : m.conversation_message_id > lastCmid);
                    if (items.length) lastCmid = items[items.length - 1].conversation_message_id;
                    else lastCmid = 0;
                    for (const m of fresh) await onMessage(m);
                } else {
                    const r = await api('messages.getConversations', { count: 5 });
                    for (const c of r.items) if (c.last_message.date >= startedAt) await onMessage(c.last_message);
                }
            } catch (e) { log('история:', e.message); await sleep(3000); }
            await sleep(1500);
        }
    }

    async function init() {
        try {
            const probe = await http('GET', 'https://api.vk.com/method/groups.getById?' + encode({ access_token: TOKEN, v: V }), null, 7000);
            useXhr = !!probe;
        } catch (e) { useXhr = false; }
        const g = await api('groups.getById', {});
        GROUP = (g.groups || g)[0].id;
        try {
            await api('groups.setLongPollSettings', { group_id: GROUP, enabled: 1, api_version: V, message_new: 1, message_event: 1 });
        } catch (e) { log('Long Poll включите вручную в настройках сообщества (' + e.message + ')'); }
        await getLp();
        try { await lpOnce(1); }
        catch (e) {
            try { await sleep(1000); await lpOnce(1); }
            catch (e2) { historyMode = true; }
        }
        log('подключено: сообщество ' + GROUP + ', api=' + (useXhr ? 'xhr' : 'jsonp') + ', события=' + (historyMode ? 'история' : 'long poll'));
        if (historyMode) historyLoop(); else lpLoop();
    }
    const ensureReady = () => ready || (ready = init().catch(e => { ready = null; throw e; }));

    // ── Методы Telegram ────────────────────────────────────────
    const parseMarkup = m => !m ? null : typeof m === 'string' ? JSON.parse(m) : m;
    const methods = {
        async sendMessage(p) {
            const markup = parseMarkup(p.reply_markup);
            const msg = await send(p.text, markup, p.disable_notification);
            if (markup && markup.force_reply) {
                pendingPrompt = { cmid: msg.cmid, text: msg.text, at: Date.now() };
                setTimeout(() => closePrompt(msg.cmid), 10 * 60000);   // через 10 минут запрос всё равно не действует
            }
            return { message_id: msg.cmid, chat: { id: p.chat_id } };
        },
        async editMessageText(p) {
            const msg = await recall(actual(p.message_id));
            msg.text = chunks(plain(p.text !== undefined ? p.text : p.caption))[0];
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await editOrResend(msg);
            return true;
        },
        editMessageCaption(p) { return methods.editMessageText(p); },
        async editMessageReplyMarkup(p) {
            const msg = await recall(actual(p.message_id));
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await editOrResend(msg);
            return true;
        },
        async deleteMessage(p) {
            const drop = () => api('messages.delete', { peer_id: PEER, cmids: p.message_id, delete_for_all: 1 });
            // Пинги «АДМИН! ОТВЕТЬ!» в Telegram удаляются через 1.5 с. В ВК удаление, по-видимому, убирает и уведомление,
            // поэтому держим их 40 секунд, чтобы их было видно.
            const msg = byCmid.get(p.message_id);
            if (msg && msg.text.includes('АДМИН! ОТВЕТЬ')) setTimeout(() => drop().catch(e => log('удаление пинга:', e.message)), 40000);
            else await drop();
            return true;
        },
        async answerCallbackQuery() { return true; },   // уже ответили в onButton
        async sendChatAction() {
            await api('messages.setActivity', { peer_id: PEER, type: 'typing' });
            return true;
        }
    };

    async function getUpdates(query) {
        // URLSearchParams в движке игры (Cohtml) может не быть — разбираем строку сами
        const num = name => Number((String(query || '').match(new RegExp('(?:^|&)' + name + '=(-?\\d+)')) || [])[1] || 0);
        const offset = num('offset'), wait = num('timeout');
        if (offset < 0) return [];                       // «пропустить старое»: очередь и так только новая
        while (queue.length && queue[0].update_id < offset) queue.shift();
        if (!queue.length && wait) {
            await new Promise(resolve => { wake.push(resolve); setTimeout(resolve, wait * 1000); });
        }
        return queue.slice();
    }

    // ── Перехват XHR ───────────────────────────────────────────
    function respond(xhr, status, data) {
        if (xhr.__hbVk.aborted) return;
        const set = (k, v) => Object.defineProperty(xhr, k, { value: v, configurable: true });
        set('readyState', 4); set('status', status); set('responseText', status ? JSON.stringify(data) : '');
        const handler = status ? xhr.onload : xhr.onerror;
        if (xhr.onreadystatechange) xhr.onreadystatechange();
        if (handler) handler.call(xhr, {});
    }

    let reportedAt = 0;
    function report(what) {
        if (!PEER || Date.now() - reportedAt < 10 * 60000) return;
        reportedAt = Date.now();
        api('messages.send', {
            peer_id: PEER, random_id: Math.floor(Math.random() * 2e9),
            message: '⚠️ VK: не получается принять команды: ' + String(what).slice(0, 200)
        }).catch(e => log(e.message));
    }

    async function handle(xhr, body) {
        const { token, method, query } = xhr.__hbVk;
        const [t, peer] = token.split('@');
        TOKEN = t; PEER = Number(peer) || 0;
        try {
            await ensureReady();
            let result;
            if (method === 'getUpdates') result = await getUpdates(query);
            else if (!methods[method]) return respond(xhr, 400, { ok: false, description: 'VK: метод ' + method + ' не поддерживается' });
            else if (!PEER) return respond(xhr, 400, { ok: false, description: 'VK: не задан peer_id (токен@peer_id)' });
            else result = await methods[method](body ? JSON.parse(body) : {});
            respond(xhr, 200, { ok: true, result });
        } catch (e) {
            if (e.message === 'network') return respond(xhr, 0);
            log(method + ':', e.code || '', e.message);
            if (method === 'getUpdates') report(e.message);
            if (e.code === 6 || e.code === 9) return respond(xhr, 429, { ok: false, parameters: { retry_after: 2 } });
            respond(xhr, e.code === 5 ? 401 : 400, { ok: false, description: 'VK: ' + e.message });
        }
    }

    // Моды скрина и голоса: кнопки переводим в формат VK. Токен отдаём только моду, который умеет VK ("vk":1 в статусе):
    // старая сборка клиента отправила бы его на серверы Telegram.
    const MOD_RE = /^(http:\/\/127\.0\.0\.1:\d+\/(?:screen|voice))\/(tg|cfg)\?(.*)$/;
    const vkMods = {};
    function modKeyboard(markup) {
        const rows = [];
        let total = 0;
        ((markup && markup.inline_keyboard) || []).forEach(r => {
            for (let i = 0; i < r.length && rows.length < 6 && total < 10; i += 5) {
                const row = r.slice(i, i + Math.min(5, 10 - total));
                total += row.length;
                rows.push(row.map(b => {
                    const x = button(b);
                    if (x.color === 'secondary') delete x.color;     // значение по умолчанию: URL короче
                    return x;
                }));
            }
        });
        return rows.length ? JSON.stringify({ inline: true, buttons: rows }) : '';
    }
    async function handleMod(xhr) {
        const [, base, action, query] = xhr.__hbVk.mod;
        const reply = data => respond(xhr, 200, data);
        try {
            if (!vkMods[base]) {
                const st = await http('GET', base + '/status', null, 2000);
                if (!st || st.vk !== 1) return reply({ ok: false, err: 'клиент старый: для VK нужна новая сборка модов (соберите и перезапустите игру)' });
                vkMods[base] = true;
            }
            if (TOKEN && /(^|&)kbp?=/.test(query)) await ensureReady();   // нужен historyMode: от него зависит вид кнопок
            const q = query.split('&').map(part => {
                const m = part.match(/^(kbp?)=(.+)$/);
                if (!m) return part;
                return m[1] + '=' + encodeURIComponent(modKeyboard(JSON.parse(decodeURIComponent(m[2]))));
            }).join('&');
            reply(await http('GET', base + '/' + action + '?' + q, null, 5000));
        } catch (e) {
            log('мод:', e.message);
            respond(xhr, 0);
        }
    }

    P.open = function (method, url) {
        const u = String(url);
        const tg = u.match(TG_RE);
        const mm = u.match(MOD_RE);
        const mod = mm && /(^|&)(k=vk1\.|kbp?=)/.test(mm[3]) ? mm : null;
        if (tg) this.__hbVk = { token: decodeURIComponent(tg[1]), method: tg[2], query: tg[3] };
        else if (mod) this.__hbVk = { mod };
        else { this.__hbVk = null; return orig.open.apply(this, arguments); }
    };
    P.setRequestHeader = function () { if (!this.__hbVk) return orig.header.apply(this, arguments); };
    P.getResponseHeader = function () { return this.__hbVk ? null : orig.getHeader.apply(this, arguments); };
    P.abort = function () { if (!this.__hbVk) return orig.abort.apply(this, arguments); this.__hbVk.aborted = true; };
    P.send = function (body) {
        if (!this.__hbVk) return orig.send.apply(this, arguments);
        if (this.__hbVk.mod) handleMod(this);
        else handle(this, body);
    };

    window.__hbVk = { version: 1 };
    log('перехват Telegram API включён');
})();
