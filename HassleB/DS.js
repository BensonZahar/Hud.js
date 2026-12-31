// DS.js — пробный транспорт «Discord вместо Telegram».
// Подключается из Load.js ТОЛЬКО если токен аккаунта начинается с "ds.".
// Перехватывает XHR на api.telegram.org и переводит запросы в Discord API, поэтому Code.js / Code2.js / Code3.js не меняются.
// Токен в лончере: ds.ТОКЕН_БОТА@ID_КАНАЛА. Без @ID — личные сообщения владельцу бота.
// Команды и кнопки принимаются только от владельца бота.
// Боту в Discord нужен переключатель «Message Content Intent» (Бот → Privileged Gateway Intents), если используется канал сервера.
// Скрины и голос шлют сами моды клиента (hm_ds.h): нужна сборка, у которой в статусе есть "ds":1.
// Боту в канале нужны права «Прикреплять файлы» и «Отправлять голосовые сообщения».
// Сообщения идут в формате Components V2 (до 40 компонентов вместо 5 рядов кнопок), поэтому меню Telegram помещаются целиком.
(function () {
    if (window.__hbDs) return;

    const API = 'https://discord.com/api/v10';
    const TG_RE = /^https:\/\/api\.telegram\.org\/bot(ds\.[^\/]+)\/(\w+)(?:\?(.*))?$/;
    const MOD_RE = /^(http:\/\/127\.0\.0\.1:\d+\/(?:screen|voice))\/(tg|cfg|tgstatus)(?:\?(.*))?$/;
    const SILENT = 4096, NO_EMBEDS = 4, V2 = 32768;
    const MAX_V2 = 3900, MAX_V1 = 1900;     // текст в Components V2 — до 4000 знаков, в обычном сообщении — до 2000
    let SPACERS = true;                      // пустые кнопки-подложки для креста движения (отключаются сами, если Discord их не примет)
    const log = (...a) => console.log('[DS]', ...a);

    const P = XMLHttpRequest.prototype;
    const orig = { open: P.open, send: P.send, header: P.setRequestHeader, abort: P.abort, getHeader: P.getResponseHeader };

    let TOKEN = '', TARGET = '', CHANNEL = '', OWNER = '';
    let ready = null;

    // Лимит Discord (429) пережидаем здесь: если отдать его в Code.js, тот замораживает ВСЕ запросы бота
    async function http(method, path, body) {
        for (let attempt = 0; ; attempt++) {
            try { return await request(method, path, body); }
            catch (e) {
                if (e.status !== 429 || attempt >= 4) throw e;
                log('лимит Discord, жду', e.retry, 'с:', method, path.replace(/\/interactions\/.*/, '/interactions/…'));
                await new Promise(r => setTimeout(r, Math.min((Number(e.retry) || 1) * 1000 + 100, 15000)));
            }
        }
    }

    function request(method, path, body) {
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
                err.detail = data.errors ? JSON.stringify(data.errors).slice(0, 300) : '';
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

    function split(text, max) {
        max = max || MAX_V2;
        const out = [];
        let rest = text;
        while (rest.length > max) {
            let cut = rest.lastIndexOf('\n', max);
            if (cut < max / 4) cut = max;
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
            cache.set(n, { num: n, id, text: '', md: '', markup: null, page: 0, v2: true });
            if (cache.size > 500) {
                const old = cache.keys().next().value;
                byId.delete(cache.get(old).id);
                cache.delete(old);
            }
        }
        return touch(cache.get(n));
    }
    // переносим в конец очереди на вытеснение: основное сообщение не должно выпадать из-за тысячи уведомлений
    function touch(msg) {
        cache.delete(msg.num);
        cache.set(msg.num, msg);
        return msg;
    }

    // ── Кнопки ──
    // Сообщения уходят в формате Components V2: до 40 компонентов (текст + ряды + кнопки), а не 5 рядов,
    // поэтому меню Telegram помещаются целиком и в том же порядке. Если не помещается (длинные списки) — листается.
    // Сообщения, отправленные до обновления (v2 === false), остаются на старой схеме: 5 рядов.
    const cd = b => String(b.callback_data || '');
    // примерная ширина подписи в «em»: эмодзи шире букв
    const emWidth = s => Array.from(String(s)).reduce((w, ch) => w + (/[\u200b-\u200d\ufe00-\ufe0f]/.test(ch) ? 0 : /\s/.test(ch) ? 0.3 : ch.codePointAt(0) > 0x2000 ? 1.2 : 0.6), 0);
    const FILL = '\u3164';                   // «пустая» буква: единственный способ сделать кнопку без видимой подписи
    let usedSpacer = false;

    // Крест движения (вперёд сверху по центру, влево/назад/вправо под ним) и ряд «прыжок/удар/сесть».
    // У Discord кнопки не растягиваются на всю ширину, как в Telegram, поэтому одиночные кнопки жмутся влево.
    function arrange(rows) {
        const kinds = { f: /^move_forward_/, l: /^move_left_/, r: /^move_right_/, b: /^move_back_/,
                        j: /^move_jump_/, p: /^move_punch_/, s: /^move_(?:sit|stand)_/ };
        const got = {};
        rows.forEach(r => r.forEach(b => { for (const k in kinds) if (!got[k] && kinds[k].test(cd(b))) got[k] = b; }));
        if (!(got.f && got.l && got.r && got.b)) return rows;
        const acts = got.j && got.p && got.s ? [got.j, got.p, got.s] : [];
        const mine = new Set([got.f, got.l, got.r, got.b].concat(acts));
        const out = [];
        rows.forEach(r => {
            const keep = r.filter(b => !mine.has(b));
            if (r.includes(got.f)) {
                out.push([{ spacer: emWidth(got.l.text) }, got.f, { spacer: emWidth(got.r.text) }], [got.l, got.b, got.r]);
                if (acts.length) out.push(acts);
            }
            if (keep.length) out.push(keep);
        });
        return out;
    }

    function layout(msg) {
        const m = msg.markup;
        if (!m || m.force_reply) return [];
        let rows = [];
        arrange(m.inline_keyboard || []).forEach(r => { for (let i = 0; i < r.length; i += 5) rows.push(r.slice(i, i + 5)); });
        rows = rows.filter(r => r.length);
        const v2 = msg.v2 !== false;
        const cost = r => v2 ? 1 + r.length : 1;          // в V2 считаются и ряды, и кнопки
        const budget = v2 ? 39 : 5;                        // 40 минус текстовый блок
        if (rows.reduce((n, r) => n + cost(r), 0) <= budget) { msg.page = 0; return rows; }
        const room = budget - (v2 ? 4 : 1);                // место под ряд «◀️ 1/3 ▶️»
        const pages = [];
        let cur = [], used = 0;
        rows.forEach(r => {
            if (cur.length && used + cost(r) > room) { pages.push(cur); cur = []; used = 0; }
            cur.push(r); used += cost(r);
        });
        if (cur.length) pages.push(cur);
        msg.page = ((msg.page % pages.length) + pages.length) % pages.length;
        return pages[msg.page].concat([[
            { text: '◀️', pg: msg.page - 1 }, { text: (msg.page + 1) + '/' + pages.length, off: true }, { text: '▶️', pg: msg.page + 1 }
        ]]);
    }

    function components(msg) {
        usedSpacer = false;
        if (msg.markup && msg.markup.force_reply) return [{ type: 1, components: [{ type: 2, style: 4, label: '✖️ Отмена', custom_id: 'x' }] }];
        let n = 0, k = 0;
        return layout(msg).map(r => ({
            type: 1,
            components: r.map(b => {
                if (b.spacer !== undefined) {
                    if (!SPACERS) return null;
                    usedSpacer = true;
                    return { type: 2, style: 2, label: FILL.repeat(Math.max(1, Math.round(b.spacer))), custom_id: 's' + (++k), disabled: true };
                }
                const label = Array.from(String(b.text)).slice(0, 80).join('') || '\u200b';
                const link = b.url || (b.web_app && b.web_app.url);
                if (link) return { type: 2, style: 5, label, url: link };
                n++;
                // цвет: как задан кнопке в боте (success/danger/primary), иначе по значку в начале подписи
                const style = { primary: 1, success: 3, danger: 4 }[b.style] || (/^✅/.test(label) ? 3 : /^(❌|✖|🚫|🔴)/.test(label) ? 4 : 2);
                const custom_id = b.off ? 'o' + n : b.pg !== undefined ? 'p' + n + '|' + b.pg : ('d' + n + '|' + (b.callback_data || '')).slice(0, 100);
                return { type: 2, style, label, custom_id, disabled: !!b.off };
            }).filter(Boolean)
        })).filter(r => r.components.length);
    }

    // тело запроса: V2 — текст внутри компонентов, обычное — текст в content
    function payload(msg, flags) {
        const rows = components(msg);
        if (msg.v2 === false) return msg.md ? { content: msg.md, components: rows } : { components: rows };   // без content подпись под фото не меняется
        return { flags: V2 | (flags || 0), components: [{ type: 10, content: msg.md || '\u200b' }].concat(rows) };
    }
    async function deliver(method, path, msg, flags) {
        const go = () => http(method, path, Object.assign(payload(msg, flags), { allowed_mentions: { parse: [] } }));
        try { return await go(); }
        catch (e) {
            // если Discord не принял пустые кнопки — дальше работаем без них (крест превращается в обычные ряды)
            if (!(SPACERS && usedSpacer && e.status === 400 && e.code === 50035)) throw e;
            SPACERS = false;
            log('Discord не принял кнопки-подложки, выключаю их:', e.detail);
            return go();
        }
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
            const draft = { markup: last ? markup : null, page: 0, md: parts[i], v2: true };
            const r = await deliver('POST', '/channels/' + CHANNEL + '/messages', draft, silent ? SILENT : 0);
            if (last) {
                msg = entry(r.id);
                msg.text = plain(text); msg.md = parts[i]; msg.markup = markup; msg.page = draft.page; msg.v2 = true;
            }
        }
        return msg;
    }

    function edit(msg) {
        msg.mod = false;
        const ver = msg.ver = (msg.ver || 0) + 1;
        const next = (msg.chain || Promise.resolve()).catch(() => {}).then(() =>
            ver === msg.ver ? deliver('PATCH', '/channels/' + CHANNEL + '/messages/' + msg.id, msg) : null);
        msg.chain = next;
        return next;
    }
    const remove = msg => http('DELETE', '/channels/' + CHANNEL + '/messages/' + msg.id);
    function known(num) {
        const msg = cache.get(Number(num));
        if (!msg) throw new Error('сообщение не найдено');
        return touch(msg);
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
        edit(msg).catch(e => log('кнопка отмены:', e.message));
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
        const file = (d.message.attachments || [])[0];
        if (file) msg.kind = /^image\//.test(file.content_type || '') ? 'photo' : 'file';
        // сообщение прислал или изменил мод (скрин, подпись голосового) — берём то, что сейчас в Discord
        if (msg.mod || (!msg.text && !msg.markup)) {
            msg.mod = false;
            msg.v2 = ((d.message.flags || 0) & V2) !== 0;
            msg.md = msg.v2 ? (d.message.components || []).filter(c => c.type === 10).map(c => c.content).join('\n') : (d.message.content || '');
            msg.text = unmd(msg.md);
            msg.markup = fromComponents(d.message.components);
        }
        const id = String(d.data.custom_id);
        const arg = id.slice(id.indexOf('|') + 1);
        if (id === 'x') { pendingPrompt = null; return remove(msg); }
        if (id[0] === 'p') { msg.page = Number(arg); return edit(msg); }
        if (id[0] === 's' || id[0] === 'o') return;
        dropPrompt();
        const message = { message_id: msg.num, chat: { id: chatId() }, reply_markup: msg.markup || undefined };
        // как в Telegram: у фото подпись (caption), а не текст — по message.photo Screen.js заменяет картинку на месте
        if (msg.kind === 'photo') { message.photo = [{}]; message.caption = msg.text; }
        else message.text = msg.text;
        push({ callback_query: { id: d.id, data: arg, from: { id: chatId() }, message } });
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
    const longLink = m => ((parseMarkup(m) || {}).inline_keyboard || []).some(r => r.some(b =>
        String(b.url || (b.web_app && b.web_app.url) || '').length > 512));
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
            msg.md = split(md(html), msg.v2 === false ? MAX_V1 : MAX_V2)[0];
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await edit(msg);
            return true;
        },
        editMessageCaption(p) { return methods.editMessageText(p); },
        async editMessageReplyMarkup(p) {
            const msg = known(p.message_id);
            msg.markup = parseMarkup(p.reply_markup);
            msg.page = 0;
            await edit(msg);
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

    // ── Моды скрина и голоса ───────────────────────────────────
    // Токен отдаём только моду, который умеет Discord ("ds":1): старая сборка отправила бы его на серверы Telegram.
    const dsMods = {};
    function local(url, timeout) {
        return new Promise((resolve, reject) => {
            const x = new XMLHttpRequest();
            orig.open.call(x, 'GET', url, true);
            x.timeout = timeout;
            x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch (e) { reject(new Error('мод ответил не JSON')); } };
            x.onerror = x.ontimeout = () => reject(new Error('мод не отвечает'));
            orig.send.call(x, null);
        });
    }
    // клавиатура Telegram → {"components":[…]}, мод вставляет это в сообщение как есть
    function modKeyboard(markup) {
        const rows = components({ markup, page: 0, v2: false });
        return rows.length ? JSON.stringify({ components: rows }) : '';
    }
    async function modQuery(query) {
        const parts = query.split('&').map(p => {
            const i = p.indexOf('=');
            return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
        });
        const key = parts.find(p => p[0] === 'k');
        if (key && !TOKEN) [TOKEN, TARGET = ''] = key[1].slice(3).split('@');
        if (key) await ensureReady();                   // моду нужен готовый ID канала (в том числе для личных сообщений)
        const out = [];
        parts.forEach(([name, value]) => {
            if (name === 'k') value = 'ds.' + TOKEN + '@' + CHANNEL;
            else if ((name === 'kb' || name === 'kbp') && value) value = modKeyboard(JSON.parse(value));
            else if (name === 'm') {                    // номер сообщения → настоящий ID Discord
                const msg = cache.get(Number(value));
                if (msg) out.push('dsm=' + msg.id);
            }
            out.push(name + '=' + encodeURIComponent(value));
        });
        return out.join('&');
    }
    async function handleMod(xhr) {
        const [, base, action, query] = xhr.__hbDs.mod;
        const reply = data => respond(xhr, 200, data);
        try {
            if (action === 'tgstatus') {
                const st = await local(base + '/tgstatus', 2000);
                if (st.dsmid) {                         // мод отправил фото: выдаём скрипту обычный номер сообщения
                    const msg = entry(st.dsmid);
                    if (st.state === 2) { msg.kind = 'photo'; msg.mod = true; msg.v2 = false; msg.page = 0; }
                    st.mid = msg.num;
                }
                return reply(st);
            }
            if (!dsMods[base]) {
                const st = await local(base + '/status', 2000);
                if (st.ds !== 1) return reply({ ok: false, err: 'клиент старый: для Discord нужна новая сборка модов (соберите и перезапустите игру)' });
                dsMods[base] = true;
            }
            reply(await local(base + '/' + action + '?' + await modQuery(query || ''), 5000));
        } catch (e) {
            log('мод:', e.message);
            respond(xhr, 0);
        }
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
            else {
                const p = body ? JSON.parse(body) : {};
                // Discord не принимает в кнопке ссылку длиннее 512 знаков и отклоняет всё сообщение целиком. Отвечаем той же
                // ошибкой кнопки, что и Telegram: мини-аппы (MiniApp/*.js) по ней возвращают обычную callback-кнопку
                if (longLink(p.reply_markup)) return respond(xhr, 400, { ok: false, description: 'Discord: BUTTON_URL_INVALID (ссылка длиннее 512 знаков)' });
                result = await methods[method](p);
            }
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
        else {
            const mm = u.match(MOD_RE);
            // моды: всё, где есть наш токен или кнопки, и статус отправки снимка (в нём ID сообщения Discord)
            if (mm && (/(^|&)(k=ds\.|kbp?=)/.test(mm[3] || '') || (mm[2] === 'tgstatus' && /\/screen$/.test(mm[1])))) this.__hbDs = { mod: mm };
            else { this.__hbDs = null; return orig.open.apply(this, arguments); }
        }
    };
    P.setRequestHeader = function () { if (!this.__hbDs) return orig.header.apply(this, arguments); };
    P.getResponseHeader = function () { return this.__hbDs ? null : orig.getHeader.apply(this, arguments); };
    P.abort = function () { if (!this.__hbDs) return orig.abort.apply(this, arguments); this.__hbDs.aborted = true; };
    P.send = function (body) {
        if (!this.__hbDs) return orig.send.apply(this, arguments);
        if (this.__hbDs.mod) handleMod(this);
        else handle(this, body);
    };

    window.__hbDs = { version: 1 };
    log('перехват Telegram API включён (Discord)');
})();
