// DS.js — пробный транспорт «Discord вместо Telegram».
// Подключается из Load.js ТОЛЬКО если токен аккаунта начинается с "ds.".
// Перехватывает XHR на api.telegram.org и переводит запросы в Discord API, поэтому Code.js / Code2.js / Code3.js не меняются.
// Токен в лончере: ds.ТОКЕН_БОТА@ID_КАНАЛА. Без @ID — личные сообщения владельцу бота.
// Команды и кнопки принимаются только от владельца бота.
// Боту в Discord нужен переключатель «Message Content Intent» (Бот → Privileged Gateway Intents), если используется канал сервера.
// Скрины и голос (моды клиента) пока не поддерживаются.
(function () {
    if (window.__hbDs) return;

    const API = 'https://discord.com/api/v10';
    const TG_RE = /^https:\/\/api\.telegram\.org\/bot(ds\.[^\/]+)\/(\w+)(?:\?(.*))?$/;
    const MOD_RE = /^http:\/\/127\.0\.0\.1:\d+\/(?:screen|voice)\//;
    const SILENT = 4096, NO_EMBEDS = 4;
    const log = (...a) => console.log('[DS]', ...a);

    const P = XMLHttpRequest.prototype;
    const orig = { open: P.open, send: P.send, header: P.setRequestHeader, abort: P.abort, getHeader: P.getResponseHeader };

    let TOKEN = '', TARGET = '', CHANNEL = '', OWNER = '';
    let ready = null;

    function http(method, path, body) {
        return new Promise((resolve, reject) => {
            const x = new XMLHttpRequest();
            orig.open.call(x, method, API + path, true);
            orig.header.call(x, 'Authorization', 'Bot ' + TOKEN);
            if (body) orig.header.call(x, 'Content-Type', 'application/json');
            x.timeout = 15000;
            x.onload = () => {
                let data = {};
                try { if (x.responseText) data = JSON.parse(x.responseText); } catch (e) {}
                if (x.status >= 200 && x.status < 300) return resolve(data);
                const err = new Error(data.message || 'HTTP ' + x.status);
                err.status = x.status; err.code = data.code; err.retry = data.retry_after;
                reject(err);
            };
            x.onerror = x.ontimeout = () => reject(new Error('network'));
            orig.send.call(x, body ? JSON.stringify(body) : null);
        });
    }

    // ── Оформление: HTML Telegram → разметка Discord ───────────
    const unent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const plain = html => unent(String(html == null ? '' : html)
        .replace(/<a\s+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
        .replace(/<\/?(b|i|u|s|code|pre|a|tg-spoiler|blockquote|em|strong)(\s[^>]*)?>/gi, ''));
    // звёздочки, подчёркивания и т.п. из игрового чата не должны менять оформление; ссылки не трогаем
    const escapeMd = s => s.split(/(https?:\/\/\S+)/).map((p, i) => i % 2 ? p : p.replace(/([\\*_~`|])/g, '\\$1')).join('');

    function md(html) {
        const MARK = { b: '**', strong: '**', i: '*', em: '*', u: '__', s: '~~', 'tg-spoiler': '||' };
        let out = '', code = 0, pre = false, quote = 0, href = '';
        String(html == null ? '' : html).split(/(<\/?[a-z-]+(?:\s[^<>]*)?>)/i).forEach((part, i) => {
            if (!(i % 2)) { out += code || pre ? unent(part) : escapeMd(unent(part)); return; }
            const [, close, name, attrs] = part.match(/^<(\/?)([a-z-]+)(\s[^<>]*)?>$/i);
            const tag = name.toLowerCase();
            if (tag === 'pre') { pre = !close; out += close ? '\n```' : '```\n'; }
            else if (tag === 'code') { if (!pre) { code = close ? 0 : 1; out += '`'; } }
            else if (MARK[tag]) out += MARK[tag];
            else if (tag === 'blockquote') {
                if (!close) quote = out.length;
                else out = out.slice(0, quote) + out.slice(quote).replace(/^/gm, '> ');
            } else if (tag === 'a') {
                if (!close) { href = unent(((attrs || '').match(/href="([^"]*)"/i) || [])[1] || ''); out += '['; }
                else out += '](' + href + ')';
            } else out += part;
        });
        return out;
    }
    // обратно в обычный текст — для сообщений, которых нет в памяти (отправлены до перезапуска игры)
    const unmd = s => String(s || '').replace(/^> /gm, '').replace(/\\(.)|\*\*|~~|\|\||```\n?|`/g, (m, c) => c || '');

    function split(text) {
        const out = [];
        let rest = text;
        while (rest.length > 1900) {
            let cut = rest.lastIndexOf('\n', 1900);
            if (cut < 500) cut = 1900;
            out.push(rest.slice(0, cut));
            rest = rest.slice(cut).replace(/^\n/, '');
        }
        out.push(rest || '\u200b');
        return out;
    }

    // ── Сообщения: Code.js ждёт числовые ID, у Discord они длиннее, чем вмещает число в JS ──
    let msgSeq = 0;
    const cache = new Map(), byId = new Map();
    function entry(id) {
        let n = byId.get(id);
        if (!n) {
            n = ++msgSeq;
            byId.set(id, n);
            cache.set(n, { num: n, id, text: '', markup: null, page: 0 });
            if (cache.size > 500) {
                const old = cache.keys().next().value;
                byId.delete(cache.get(old).id);
                cache.delete(old);
            }
        }
        return cache.get(n);
    }

    // ── Кнопки: у Discord максимум 5 рядов по 5, большие меню листаются ──
    function components(msg) {
        const m = msg.markup;
        if (!m) return [];
        if (m.force_reply) return [{ type: 1, components: [{ type: 2, style: 4, label: '✖️ Отмена', custom_id: 'x' }] }];
        let rows = [];
        (m.inline_keyboard || []).forEach(r => { for (let i = 0; i < r.length; i += 5) rows.push(r.slice(i, i + 5)); });
        if (rows.length > 5) {
            const pages = Math.ceil(rows.length / 4);
            msg.page = ((msg.page % pages) + pages) % pages;
            rows = rows.slice(msg.page * 4, msg.page * 4 + 4).concat([[
                { text: '◀️', pg: msg.page - 1 }, { text: (msg.page + 1) + '/' + pages, off: true }, { text: '▶️', pg: msg.page + 1 }
            ]]);
        }
        let n = 0;
        return rows.filter(r => r.length).map(r => ({
            type: 1,
            components: r.map(b => {
                const label = Array.from(String(b.text)).slice(0, 80).join('');
                const link = b.url || (b.web_app && b.web_app.url);
                if (link) return { type: 2, style: 5, label, url: link };
                n++;
                const style = /^✅/.test(label) ? 3 : /^(❌|✖|🚫|🔴)/.test(label) ? 4 : 2;
                const custom_id = b.off ? 'o' + n : b.pg !== undefined ? 'p' + n + '|' + b.pg : ('d' + n + '|' + (b.callback_data || '')).slice(0, 100);
                return { type: 2, style, label, custom_id, disabled: !!b.off };
            })
        }));
    }
    // клавиатура Discord → telegram-клавиатура (Code.js читает её для «Назад»)
    function fromComponents(rows) {
        const kb = (rows || []).map(r => (r.components || [])
            .filter(b => /^d\d+\|/.test(b.custom_id || ''))
            .map(b => ({ text: b.label, callback_data: b.custom_id.slice(b.custom_id.indexOf('|') + 1) })))
            .filter(r => r.length);
        return kb.length ? { inline_keyboard: kb } : null;
    }

    async function send(text, markup, silent) {
        const parts = split(md(text));
        let msg = null;
        for (let i = 0; i < parts.length; i++) {
            const last = i === parts.length - 1;
            const draft = { markup: last ? markup : null, page: 0 };
            const r = await http('POST', '/channels/' + CHANNEL + '/messages', {
                content: parts[i], components: components(draft),
                flags: (silent ? SILENT : 0) | NO_EMBEDS,
                allowed_mentions: { parse: [] }          // @everyone из игрового чата никого не пингует
            });
            if (last) {
                msg = entry(r.id);
                msg.text = plain(text); msg.markup = markup; msg.page = draft.page;
            }
        }
        return msg;
    }

    const patch = (msg, body) => http('PATCH', '/channels/' + CHANNEL + '/messages/' + msg.id,
        Object.assign({ allowed_mentions: { parse: [] } }, body));
    const remove = msg => http('DELETE', '/channels/' + CHANNEL + '/messages/' + msg.id);
    function known(num) {
        const msg = cache.get(Number(num));
        if (!msg) throw new Error('сообщение не найдено');
        return msg;
    }

    // ── Входящие события → «updates» в формате Telegram ────────
    const queue = [];
    let updateSeq = 0, wake = [];
    let pendingPrompt = null;              // замена force_reply: следующее обычное сообщение = ответ
    const chatId = () => Number((window.CHAT_IDS || [])[0]) || 1;
    // команды самого бота не считаются ответом на запрос ввода, остальное с «/» уходит в игровой чат
    const BOT_CMD = /^\/(reload|dbg_on|dbg_off|p_on|p_off|soob_on|soob_off|mesto_on|mesto_off|list|register|start|afk_n\w*|chat\S+_\d+)(?![a-z_])/i;

    function push(update) {
        update.update_id = ++updateSeq;
        queue.push(update);
        wake.splice(0).forEach(f => f());
    }

    function closePrompt(msg) {
        if (!msg || !msg.markup || !msg.markup.force_reply) return;
        msg.markup = null;
        patch(msg, { components: [] }).catch(e => log('кнопка отмены:', e.message));
    }
    function dropPrompt() {
        if (pendingPrompt) closePrompt(pendingPrompt);
        pendingPrompt = null;
    }

    async function onInteraction(d) {
        if (d.type !== 3 || d.channel_id !== CHANNEL) return;
        const user = (d.member && d.member.user) || d.user;
        // ответить на нажатие нужно за 3 секунды, иначе Discord покажет «Ошибка взаимодействия»
        const answer = body => http('POST', '/interactions/' + d.id + '/' + d.token + '/callback', body)
            .catch(e => log('ответ на нажатие:', e.message));
        if (!user || user.id !== OWNER) return answer({ type: 4, data: { content: 'Нет доступа', flags: 64 } });
        answer({ type: 6 });

        const msg = entry(d.message.id);
        if (!msg.text && !msg.markup) {
            msg.text = unmd(d.message.content);
            msg.markup = fromComponents(d.message.components);
        }
        const id = String(d.data.custom_id);
        const arg = id.slice(id.indexOf('|') + 1);
        if (id === 'x') { pendingPrompt = null; return remove(msg); }
        if (id[0] === 'p') { msg.page = Number(arg); return patch(msg, { components: components(msg) }); }
        dropPrompt();
        push({ callback_query: { id: d.id, data: arg, from: { id: chatId() }, message: {
            message_id: msg.num, chat: { id: chatId() }, text: msg.text, reply_markup: msg.markup || undefined
        } } });
    }

    let toldIntent = false;
    function onMessage(m) {
        if (m.channel_id !== CHANNEL || !m.author || m.author.bot || m.author.id !== OWNER) return;
        const text = String(m.content || '').trim();
        if (!text) {
            if (!toldIntent && !(m.attachments || []).length && !(m.sticker_items || []).length) {
                toldIntent = true;
                notify('⚠️ Не вижу текст сообщений: включите «Message Content Intent» у бота (раздел Бот) и перезапустите игру.');
            }
            return;
        }
        const update = { message: { message_id: entry(m.id).num, chat: { id: chatId() }, from: { id: chatId(), is_bot: false }, text } };
        const ref = m.referenced_message;
        if (ref) {
            const to = entry(ref.id);
            if (!to.text) to.text = unmd(ref.content);
            update.message.reply_to_message = { message_id: to.num, text: to.text };
            closePrompt(to);
        } else if (pendingPrompt && !BOT_CMD.test(text) && Date.now() - pendingPrompt.at < 10 * 60000) {
            update.message.reply_to_message = { message_id: pendingPrompt.num, text: pendingPrompt.text };
        }
        dropPrompt();
        push(update);
    }

    const notify = text => http('POST', '/channels/' + CHANNEL + '/messages', { content: text }).catch(e => log(e.message));

    // ── Gateway: постоянное соединение, по нему приходят нажатия и сообщения ──
    // 512 — сообщения сервера, 4096 — личные, 32768 — текст сообщений (нужен переключатель у бота)
    let intents = 512 | 4096 | 32768;
    let ws = null, seq = null, session = '', resumeUrl = '', beat = null, acked = true, delay = 1000;

    function connect() {
        ws = new WebSocket((resumeUrl || 'wss://gateway.discord.gg') + '/?v=10&encoding=json');
        const tx = o => { try { ws.send(JSON.stringify(o)); } catch (e) { log(e.message); } };
        ws.onmessage = ev => {
            let p;
            try { p = JSON.parse(ev.data); } catch (e) { return; }
            if (p.s) seq = p.s;
            if (p.op === 10) {
                acked = true;
                clearInterval(beat);
                beat = setInterval(() => {
                    if (!acked) return ws.close(4000);
                    acked = false;
                    tx({ op: 1, d: seq });
                }, p.d.heartbeat_interval);
                if (session) tx({ op: 6, d: { token: TOKEN, session_id: session, seq } });
                else tx({ op: 2, d: { token: TOKEN, intents, properties: { os: 'windows', browser: 'hb', device: 'hb' } } });
            } else if (p.op === 11) acked = true;
            else if (p.op === 1) tx({ op: 1, d: seq });
            else if (p.op === 7) ws.close(4000);
            else if (p.op === 9) { if (!p.d) { session = ''; resumeUrl = ''; } ws.close(4000); }
            else if (p.op === 0) {
                if (p.t === 'READY') { session = p.d.session_id; resumeUrl = p.d.resume_gateway_url; delay = 1000; log('Gateway подключён'); }
                else if (p.t === 'INTERACTION_CREATE') Promise.resolve(onInteraction(p.d)).catch(e => log('нажатие:', e.message));
                else if (p.t === 'MESSAGE_CREATE') { try { onMessage(p.d); } catch (e) { log('сообщение:', e.message); } }
            }
        };
        ws.onerror = () => log('Gateway: ошибка соединения');
        ws.onclose = e => {
            clearInterval(beat);
            if (e.code === 4004) return log('Gateway: токен отклонён');
            if (e.code === 4014 && intents & 32768) {
                intents &= ~32768;
                notify('⚠️ Включите «Message Content Intent» у бота (раздел Бот), иначе сообщения в канале сервера не читаются.');
            }
            setTimeout(connect, delay);
            delay = Math.min(delay * 2, 60000);
        };
    }

    async function init() {
        const app = await http('GET', '/oauth2/applications/@me');
        OWNER = app.team ? app.team.owner_user_id : app.owner.id;
        if (TARGET) { await http('GET', '/channels/' + TARGET); CHANNEL = TARGET; }
        else CHANNEL = (await http('POST', '/users/@me/channels', { recipient_id: OWNER })).id;
        if (typeof WebSocket === 'undefined') notify('⚠️ В игре нет WebSocket: уведомления приходят, но кнопки и команды не работают.');
        else connect();
        log('подключено, канал ' + CHANNEL);
    }
    const ensureReady = () => ready || (ready = init().catch(e => { ready = null; throw e; }));

    // ── Методы Telegram ────────────────────────────────────────
    const parseMarkup = m => !m ? null : typeof m === 'string' ? JSON.parse(m) : m;
    const methods = {
        async sendMessage(p) {
            const markup = parseMarkup(p.reply_markup);
            const msg = await send(p.text, markup, p.disable_notification);
            if (markup && markup.force_reply) {
                msg.at = Date.now();
                pendingPrompt = msg;
                setTimeout(() => closePrompt(msg), 10 * 60000);
            }
            return { message_id: msg.num, chat: { id: p.chat_id } };
        },
        async editMessageText(p) {
            const msg = known(p.message_id);
            const html = p.text !== undefined ? p.text : p.caption;
            msg.text = plain(html);
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await patch(msg, { content: split(md(html))[0], components: components(msg) });
            return true;
        },
        editMessageCaption(p) { return methods.editMessageText(p); },
        async editMessageReplyMarkup(p) {
            const msg = known(p.message_id);
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await patch(msg, { components: components(msg) });
            return true;
        },
        async deleteMessage(p) {
            const msg = known(p.message_id);
            // пинги «АДМИН! ОТВЕТЬ!» держим 40 секунд, чтобы уведомление успели увидеть (как в VK)
            if (msg.text.includes('АДМИН! ОТВЕТЬ')) setTimeout(() => remove(msg).catch(e => log('удаление пинга:', e.message)), 40000);
            else await remove(msg);
            return true;
        },
        async answerCallbackQuery() { return true; },   // уже ответили в onInteraction
        async sendChatAction() {
            await http('POST', '/channels/' + CHANNEL + '/typing');
            return true;
        }
    };

    async function getUpdates(query) {
        const num = name => Number((String(query || '').match(new RegExp('(?:^|&)' + name + '=(-?\\d+)')) || [])[1] || 0);
        const offset = num('offset'), wait = num('timeout');
        if (offset < 0) return [];
        while (queue.length && queue[0].update_id < offset) queue.shift();
        if (!queue.length && wait) {
            await new Promise(resolve => { wake.push(resolve); setTimeout(resolve, wait * 1000); });
        }
        return queue.slice();
    }

    // ── Перехват XHR ───────────────────────────────────────────
    function respond(xhr, status, data) {
        if (xhr.__hbDs.aborted) return;
        const set = (k, v) => Object.defineProperty(xhr, k, { value: v, configurable: true });
        set('readyState', 4); set('status', status); set('responseText', status ? JSON.stringify(data) : '');
        const handler = status ? xhr.onload : xhr.onerror;
        if (xhr.onreadystatechange) xhr.onreadystatechange();
        if (handler) handler.call(xhr, {});
    }

    async function handle(xhr, body) {
        const { token, method, query } = xhr.__hbDs;
        const [t, target] = token.slice(3).split('@');     // убираем «ds.»
        TOKEN = t; TARGET = target || '';
        try {
            await ensureReady();
            let result;
            if (method === 'getUpdates') result = await getUpdates(query);
            else if (!methods[method]) return respond(xhr, 400, { ok: false, description: 'Discord: метод ' + method + ' не поддерживается' });
            else result = await methods[method](body ? JSON.parse(body) : {});
            respond(xhr, 200, { ok: true, result });
        } catch (e) {
            if (e.message === 'network') return respond(xhr, 0);
            log(method + ':', e.status || '', e.code || '', e.message);
            if (e.status === 429) return respond(xhr, 429, { ok: false, parameters: { retry_after: Math.ceil(e.retry || 2) } });
            respond(xhr, e.status === 401 ? 401 : 400, { ok: false, description: 'Discord: ' + e.message });
        }
    }

    P.open = function (method, url) {
        const u = String(url);
        const tg = u.match(TG_RE);
        if (tg) this.__hbDs = { token: decodeURIComponent(tg[1]), method: tg[2], query: tg[3] };
        // моды скрина и голоса умеют только Telegram и VK: токен Discord им не отдаём, иначе он уйдёт на чужой сервер
        else if (MOD_RE.test(u) && /[?&]k=ds\./.test(u)) this.__hbDs = { mod: true };
        else { this.__hbDs = null; return orig.open.apply(this, arguments); }
    };
    P.setRequestHeader = function () { if (!this.__hbDs) return orig.header.apply(this, arguments); };
    P.getResponseHeader = function () { return this.__hbDs ? null : orig.getHeader.apply(this, arguments); };
    P.abort = function () { if (!this.__hbDs) return orig.abort.apply(this, arguments); this.__hbDs.aborted = true; };
    P.send = function (body) {
        if (!this.__hbDs) return orig.send.apply(this, arguments);
        if (this.__hbDs.mod) setTimeout(() => respond(this, 200, { ok: false, err: 'Discord: скрины и голос пока не поддерживаются' }), 0);
        else handle(this, body);
    };

    window.__hbDs = { version: 1 };
    log('перехват Telegram API включён (Discord)');
})();
