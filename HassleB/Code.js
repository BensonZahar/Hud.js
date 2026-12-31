// ┌──────────────────────────────────────────────────────────┐
// │  НАСТРОЙКИ — меняй здесь                                │
// └──────────────────────────────────────────────────────────┘
const BOT_NAME = 'Hassle | BotЗ'; // Имя бота в приветственном сообщении

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: ПОКОЛЕНИЕ КОПИИ СКРИПТА (защита от дублей /reload)║
// ║  Раньше при /reload старая копия не останавливалась: её    ║
// ║  таймеры, long-poll Telegram, store.watch и обёртки чата   ║
// ║  жили рядом с новой → каждое событие обрабатывалось N раз  ║
// ║  (двоились сообщения в Telegram и в игре).                 ║
// ║  Теперь каждая копия знает свой номер; как только стартует ║
// ║  новая — старая становится «устаревшей» и молчит.          ║
// ╚══════════════════════════════════════════════════════════╝
const __HASSLE_GEN = (window.__hassleGen = (window.__hassleGen || 0) + 1);
function __hassleStale() { return window.__hassleGen !== __HASSLE_GEN; }
// Таймеры этой копии: после появления новой копии они сами себя гасят.
// (перекрываем setTimeout/setInterval только внутри Code.js и eval'нутого из него Code2.js)
const setTimeout = function (fn, ms) {
    if (typeof fn !== 'function') return window.setTimeout.apply(window, arguments);
    const extra = Array.prototype.slice.call(arguments, 2);
    return window.setTimeout(function () {
        if (__hassleStale()) return;
        return fn.apply(this, extra);
    }, ms);
};
const setInterval = function (fn, ms) {
    if (typeof fn !== 'function') return window.setInterval.apply(window, arguments);
    const extra = Array.prototype.slice.call(arguments, 2);
    const id = window.setInterval(function () {
        if (__hassleStale()) { window.clearInterval(id); return; }
        return fn.apply(this, extra);
    }, ms);
    return id;
};

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: ОПРЕДЕЛЕНИЕ КЛИЕНТА (наш клиент konstt или нет)  ║
// ║  Наш клиент отдаёт константу «KONSTT-CLIENT <сборка>» по ║
// ║  GET http://127.0.0.1:17771..17780/konstt. Обычный или   ║
// ║  чужой клиент там ничего не слушает.                     ║
// ║  Пока ТОЛЬКО сообщаем: функционал не отключается. Если   ║
// ║  константы нет — строка в консоль и одно сообщение в     ║
// ║  Telegram за запуск игры.                                ║
// ║  Результат для других скриптов (Code2, Code3, Near…):    ║
// ║    window.KONSTT_CLIENT = { ours: null|true|false,       ║
// ║                             build, port, checked, ms }   ║
// ║    window.konsttWhenChecked() — Promise до результата    ║
// ║  Сервер мода стартует после готовности игры, поэтому     ║
// ║  опрашиваем раз в 3 с, до 90 с.                          ║
// ╚══════════════════════════════════════════════════════════╝
window.KONSTT_CLIENT = window.KONSTT_CLIENT || { ours: null, port: 0, build: '', checked: false, ms: 0, denied: false, hwid: '' };
function konsttGet(port, path) {
    return new Promise(resolve => {
        let done = false;
        const fin = v => { if (!done) { done = true; resolve(v); } };
        try {
            const x = new XMLHttpRequest();
            x.open('GET', 'http://127.0.0.1:' + port + path + '?t=' + Date.now(), true);
            x.timeout = 1500;
            x.onload = () => fin(x.status === 200 ? String(x.responseText || '').trim() : null);
            x.onerror = () => fin(null);
            x.ontimeout = () => fin(null);
            x.send();
        } catch (e) { fin(null); }
    });
}
// Клиент наш, но доступа к модам нет: загрузчик в APK (порты 17760..17762) отвечает на /hmstatus «Нет доступа…», а мод (17771+) не стартует.
// Возвращает { hwid } (ID устройства, 16 hex, может быть пустым) или null, если загрузчик молчит / доступ есть.
async function konsttProbeDenied() {
    for (let p = 17760; p <= 17762; p++) {
        const s = await konsttGet(p, '/hmstatus');
        if (s && s.indexOf('Нет доступа') === 0) {
            let id = await konsttGet(p, '/hwid');
            if (!id || !/^[0-9a-fA-F]{8,32}$/.test(id)) { const m = /Ваш ID:\s*([0-9a-fA-F]{8,32})/.exec(s); id = m ? m[1] : ''; }
            return { hwid: id || '' };
        }
    }
    return null;
}
async function konsttProbePort(port) {
    const id = await konsttGet(port, '/konstt');
    return (id && id.indexOf('KONSTT-CLIENT') === 0) ? { build: id.slice(13).trim() || '?' } : null;
}
function konsttDetectClient() {
    const st = window.KONSTT_CLIENT;
    if (st.checked && st.ours) return Promise.resolve(st);                         // наш клиент в рамках запуска игры не меняется
    if (st.__running && st.__gen === __HASSLE_GEN && window.__konsttWait) return window.__konsttWait;   // эта копия уже проверяет
    st.__running = true; st.__gen = __HASSLE_GEN;                                  // /reload: прошлая копия остановилась — начинаем заново
    st.ours = null; st.port = 0; st.build = ''; st.checked = false; st.denied = false; st.hwid = '';
    const t0 = Date.now();
    const GIVE_UP_MS = 90000, EVERY_MS = 3000;
    window.__konsttWait = new Promise(resolve => {
        const attempt = async () => {
            let found = 0, info = null;
            for (let p = 17771; p <= 17780 && !found; p++) {
                info = await konsttProbePort(p);
                if (info) found = p;
            }
            let dn = null;
            if (!found) dn = await konsttProbeDenied();                                // мода нет — может, у нашего клиента просто нет доступа
            if (found) {
                st.ours = true; st.port = found; st.build = info.build;
            } else if (dn) {
                st.ours = false; st.denied = true; st.hwid = dn.hwid;                  // отказ не изменится до перезапуска игры — ждать 90 с незачем
            } else if (Date.now() - t0 >= GIVE_UP_MS) {
                st.ours = false;
            } else {
                setTimeout(attempt, EVERY_MS);
                return;
            }
            st.checked = true; st.ms = Date.now() - t0; st.__running = false;
            console.log(st.ours ? `🧩 Клиент: НАШ (сборка ${st.build}, порт ${st.port}, ${st.ms} мс)` : st.denied ? `🧩 Клиент: НАШ, но нет доступа к модам (ID ${st.hwid || '?'})` : `🧩 Клиент: обычный/чужой (мод не найден за ${st.ms} мс)`);
            if (st.denied && !window.__konsttWarned) {
                window.__konsttWarned = true;
                console.warn('🚫 Нет доступа к модам: клиент наш, но ID устройства не в списке ключей');
                console.warn('🔑 ID: ' + (st.hwid || '?'));                              // ключ отдельной строкой — его удобно найти и скопировать
                try {
                    if (typeof sendToTelegram === 'function') {
                        sendToTelegram(`🚫 <b>Нет доступа к модам</b> — аккаунт #${window.ACCOUNT_NUMBER || '?'} (${window.CURRENT_USER || '—'}): клиент наш, но ID устройства не в списке ключей.\nID: <code>${st.hwid || '?'}</code>`, true);
                    }
                } catch (e) { console.warn('[KONSTT] не удалось отправить в Telegram:', e && e.message); }
            }
            if (!st.ours && !st.denied && !window.__konsttWarned) {
                window.__konsttWarned = true;
                console.warn('⚠️ Клиент не наш: константа KONSTT-CLIENT не получена — функционал, завязанный на наш клиент, работать не будет');
                try {
                    if (typeof sendToTelegram === 'function') {
                        sendToTelegram(`⚠️ <b>Клиент не наш</b> — аккаунт #${window.ACCOUNT_NUMBER || '?'} (${window.CURRENT_USER || '—'}): константа KONSTT-CLIENT не получена за ${Math.round(st.ms / 1000)} с`, true);
                    }
                } catch (e) { console.warn('[KONSTT] не удалось отправить в Telegram:', e && e.message); }
            }
            resolve(st);
        };
        attempt();
    });
    return window.__konsttWait;
}
window.konsttDetectClient = konsttDetectClient;
window.konsttWhenChecked = function () { return window.__konsttWait || konsttDetectClient(); };
konsttDetectClient();

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: GLOBAL STATE                                    ║
// ║  Описание: Глобальные флаги состояния                    ║
// ║             (AFK, тюрьма, ID последних сообщений)        ║
// ║  Зависимости: нет                                        ║
// ╚══════════════════════════════════════════════════════════╝
// START GLOBAL STATE MODULE //
const globalState = {
    lastWelcomeMessageId: null,
    lastPaydayMessageIds: [],
    isPrison: false,       // Флаг для игнора /rec при кике после посадки
    inPrison: false,       // Активный режим тюрьмы (скин 50)
    prisonTimeRequested: false, // Флаг: уже запросили /time
    prisonTimeTimer: null,  // Таймер периодического опроса /time
    sessionStartTime: null,
    // HP alert state
    hpAlertMessageIds: [],   // { chatId, messageId }
    hpLastHitTime: null,     // Время последнего удара
    hpLastValue: null,       // Предыдущее значение HP
    _hpSendPending: false,   // Флаг ожидания callback sendMessage (защита от дублей)
    _hpGraceUntil: null,     // Время окончания grace period после спавна (игнорируем изменения HP)

    welcomeShowSettings: false, // Флаг показа блока настроек в приветственном сообщении
    otygrovkaMode: false,       // Режим «Отыгровка 27 мин» — ждём /c 60 и считываем время
    otygrovkaTimeInHour: null,  // Последнее считанное «Время в игре за час»
    // ── Авто-цикл отыгровки ────────────────────────────────────
    otygrovkaAuto: false,          // Полный автоматический 27-мин цикл активен
    otygrovkaInitialSec: 0,        // Секунды «Время в игре за час» из /c 60 (начальная точка)
    otygrovkaPlaySec: 0,           // Накопленное время IN-GAME (spawned + не пауза), секунды
    otygrovkaTrackInterval: null,  // setInterval — тикает каждую секунду
    otygrovkaExitTimer: null,      // setTimeout — выход в :59:20
    otygrovkaCurrentTime: null,    // «Текущее время» из последнего /c 60
    scriptLoadTime: null, // не используется (версия берётся из CODE_COMMIT_INFO)
    pendingPromptIds: {}  // { message_id: 'reply' | 'message' } — для определения типа промпта без текста
};
// END GLOBAL STATE MODULE //



// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: CHAT RADIUS                                     ║
// ║  Описание: Определение радиуса чата по цвету сообщения   ║
// ║             SELF / CLOSE / MEDIUM / FAR / RADIO          ║
// ║  Зависимости: нет                                        ║
// ╚══════════════════════════════════════════════════════════╝
// START CHAT RADIUS MODULE //
const CHAT_RADIUS = {
    SELF: 0,
    CLOSE: 1,
    MEDIUM: 2,
    FAR: 3,
    RADIO: 4,
    UNKNOWN: -1
};
function normalizeColor(color) {
    // FIX: защита от undefined/null — системные сообщения иногда приходят без цвета
    if (color === undefined || color === null) return '0x000000';
    // FIX: если цвет пришёл как число (например 16420864 = 0xF68C00) — конвертируем через toString(16)
    if (typeof color === 'number') {
        return '0x' + color.toString(16).toUpperCase().padStart(6, '0').slice(-6);
    }
    let normalized = color.toString().toUpperCase();
    if (normalized.startsWith('#')) normalized = normalized.slice(1);
    if (normalized.startsWith('0X')) normalized = normalized.slice(2);
    if (normalized.length === 8) normalized = normalized.slice(0, 6);
    return '0x' + normalized;
}
// Проверка цвета строки чата «как в оригинале».
// Клиент (index.js → window.onChatMessage) получает цвет строкой «0xRRGGBB», а Hud.js красит ею всё сообщение (#RRGGBB),
// поэтому сервер задаёт цвет в SendClientMessage(...), и по нему можно отличать системные строки от RP-чата.
// Если цвета нет вообще (undefined / 000000 — так бывает у системных строк) — судить нельзя, возвращаем true и остаётся проверка по тексту.
function colorOk(color, ...allowed) {
    const c = normalizeColor(color);
    if (!/^0x[0-9A-F]{6}$/.test(c) || c === '0x000000') return true;
    return allowed.some(a => c === '0x' + a.toUpperCase());
}
// Форматирует число с точками как разделителем тысяч: 1000 → 1.000, 100000 → 100.000
function fmtMoney(n) {
    if (n === null || n === undefined) return '—';
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function getChatRadius(color) {
    const normalizedColor = normalizeColor(color);
    switch (normalizedColor) {
        case '0xEEEEEE': return CHAT_RADIUS.SELF;
        case '0xCECECE': return CHAT_RADIUS.CLOSE;
        case '0x999999': return CHAT_RADIUS.MEDIUM;
        case '0x6B6B6B': return CHAT_RADIUS.FAR;
        case '0x33CC66': return CHAT_RADIUS.RADIO;
        default: return CHAT_RADIUS.UNKNOWN;
    }
}
// END CHAT RADIUS MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: FACTIONS                                        ║
// ║  Описание: Данные фракций — цвета, скины, ранги          ║
// ║             (government, mz, trk, mo, mchs, mvd, fsb,   ║
// ║              fsin, ng); звания генерирует gen_factions.py║
// ║  Зависимости: нет                                        ║
// ╚══════════════════════════════════════════════════════════╝
// START FACTIONS MODULE //
// >>> FACTION_RANKS (AUTO-GENERATED gen_factions.py из g_rank_data мода — не править руками)
const FACTION_RANKS = {
    government: {
        1: 'водитель', 2: 'охранник', 3: 'нач. охраны',
        4: 'секретарь', 5: 'старший секретарь', 6: 'лицензёр',
        7: 'адвокат', 8: 'депутат', 9: 'вице-губернатор',
        10: 'губернатор'
    },
    mo: {
        1: 'рядовой', 2: 'ефрейтор', 3: 'сержант',
        4: 'прапорщик', 5: 'лейтенант', 6: 'капитан',
        7: 'майор', 8: 'подполковник', 9: 'полковник',
        10: 'генерал'
    },
    mz: {
        1: 'интерн', 2: 'фельдшер', 3: 'участковый врач',
        4: 'терапевт', 5: 'проктолог', 6: 'нарколог',
        7: 'хирург', 8: 'зав. отделом', 9: 'зам глав врача',
        10: 'глав врач'
    },
    trk: {
        1: 'стажер', 2: 'светотехник', 3: 'монтажер',
        4: 'оператор', 5: 'дизайнер', 6: 'репортер',
        7: 'ведущий', 8: 'режиссер', 9: 'редактор',
        10: 'гл. редактор'
    },
    mvd: {
        1: 'рядовой', 2: 'сержант', 3: 'старшина',
        4: 'прапорщик', 5: 'лейтенант', 6: 'капитан',
        7: 'майор', 8: 'подполковник', 9: 'полковник',
        10: 'генерал'
    },
    fsb: {
        1: 'старший лейтенант', 2: 'капитан', 3: 'майор',
        4: 'подполковник', 5: 'полковник', 6: 'генерал'
    },
    mchs: {
        1: 'рядовой', 2: 'сержант', 3: 'старшина',
        4: 'прапорщик', 5: 'лейтенант', 6: 'капитан',
        7: 'майор', 8: 'подполковник', 9: 'полковник',
        10: 'генерал'
    },
    fsin: {
        1: 'охранник', 2: 'конвоир', 3: 'надзиратель',
        4: 'инспектор', 5: 'зам. нач. тюрьмы', 6: 'начальник тюрьмы'
    },
    ng: {
        1: 'рядовой', 2: 'ефрейтор', 3: 'сержант',
        4: 'прапорщик', 5: 'лейтенант', 6: 'капитан',
        7: 'майор', 8: 'подполковник', 9: 'полковник',
        10: 'генерал'
    }
};
// <<< FACTION_RANKS
// Цвета/скины/пороги ниже — «живые» данные сервера, скрипт их не трогает. Звания берутся из FACTION_RANKS.
// rankAliases — дополнительные написания звания, которые видел живой сервер (искать в тексте тоже).
const factions = {
    government: {
        color: 'CCFF00',
        skins: [57, 141, 147, 164, 165, 187, 208, 227],
        ranks: FACTION_RANKS.government
    },
    mz: {
        color: 'FF6666',
        skins: [276, 15379, 15381, 15382, 15383, 15384, 15385, 15386, 15387, 15388, 15389], // 15379 — женская форма (uniforms.pwn)
        ranks: FACTION_RANKS.mz,
        rankAliases: { 9: 'заместитель глав врача' } // в моде «Зам Глав Врача»
    },
    trk: {
        color: 'FF6600',
        skins: [15438, 15439, 15440, 15441, 15442, 15443, 15444, 15445, 15446, 15447],
        ranks: FACTION_RANKS.trk
    },
    mo: {
        color: '996633',
        skins: [30, 61, 179, 191, 253, 255, 287, 162, 218, 220],
        ranks: FACTION_RANKS.mo
    },
    mchs: {
        color: '009999',
        colorAlt: ['007575'], // в моде user_13 у МЧС 0x007575 — принимаем оба варианта
        skins: [15316, 15365, 15366, 15367, 15368, 15369, 15370, 15371, 15372, 15373, 15374, 15375, 15376, 15377, 15378, 15396, 15397],
        ranks: FACTION_RANKS.mchs
    },
    mvd: {
        color: '0000FF',
        skins: [15321, 15323, 15325, 15330, 15332, 15334, 15335, 190, 148, 15340, 15341, 15342, 15343, 15344, 15348, 15351],
        ranks: FACTION_RANKS.mvd
    },
    fsb: {
        color: '7F7F7F',
        skins: [15346, 15349, 17034, 17035, 17036, 17037, 17082, 17083, 17084],
        highRankThreshold: 4, // Строй/рация: учитываем с 4 ранга (подполковник, полковник, генерал)
        ranks: FACTION_RANKS.fsb
    },
    // НОВОЕ (цвет и скины взяты из мода, на живом сервере не проверены):
    fsin: {
        color: 'C0C0C0',
        skins: [15398, 15399, 15400, 15401, 15402, 15403, 15404, 15405], // 15398/15399 — женская форма
        ranks: FACTION_RANKS.fsin // порог высокого ранга по умолчанию (6 = только начальник тюрьмы)
    },
    ng: {
        color: '996633',
        skins: [], // скины совпадают с МО → по скину от МО не отличить; нужна фракция по orgTitle
        ranks: FACTION_RANKS.ng
    }
};
// Все написания званий фракции: [[номер, звание_нижним_регистром], ...] с учётом rankAliases
function getFactionRankEntries(f) {
    const out = [];
    for (const num in f.ranks) {
        out.push([parseInt(num), f.ranks[num].toLowerCase()]);
        const al = f.rankAliases && f.rankAliases[num];
        if (al) (Array.isArray(al) ? al : [al]).forEach(a => out.push([parseInt(num), a.toLowerCase()]));
    }
    return out;
}
// Короткие русские названия фракций для отображения в Telegram
const FACTION_NAMES = {
    government: 'Правительство',
    mz:         'МЗ',
    trk:        'ТРК',
    mo:         'МО',
    mchs:       'МЧС',
    mvd:        'МВД',
    fsb:        'ФСБ',
    fsin:       'ФСИН',
    ng:         'Нацгвардия'
};
function getFactionLabel(factionKey) {
    return factionKey ? (FACTION_NAMES[factionKey] || factionKey.toUpperCase()) : null;
}
// ── Автоопределение фракции ────────────────────────────────────────────────
// Главный источник — профиль (MainMenu → «Персонаж»): сервер сам присылает название фракции (orgTitle =
// GetPlayerTeamName, т.е. настоящая фракция, а не маска ФСБ). Скин — только быстрая подсказка до загрузки профиля.
// Названия из мода (g_team): «Правительство», «Мин. Обороны», «Мин. Здравоохранения», «ТРК `Ритм`»,
// «Мин. внутренних дел», «ФСБ», «Мин. чрезв. ситуаций», «ФСИН», «Национальная гвардия».
// Шаблоны нестрогие — переживут «Министерство обороны» и т.п.
const FACTION_ORG_PATTERNS = {
    government: /правительств/,
    mo:         /оборон|(^| )мо( |$)/,
    mz:         /здравоохран|(^| )мз( |$)/,
    trk:        /(^| )трк( |$)|ритм/,
    mvd:        /внутрен|(^| )мвд( |$)/,
    fsb:        /(^| )фсб( |$)/,
    mchs:       /чрезв|(^| )мчс( |$)/,
    fsin:       /(^| )фсин( |$)|исправит/,
    ng:         /национальн.*гвард|нацгвард|(^| )нг( |$)/
};
function normalizeOrgTitle(title) {
    return String(title || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
}
function detectFactionByOrgTitle(title) {
    const n = normalizeOrgTitle(title);
    if (!n) return null;
    for (const key in FACTION_ORG_PATTERNS) {
        if (factions[key] && FACTION_ORG_PATTERNS[key].test(n)) return key;
    }
    return null;
}
function detectFactionBySkin(skinId) {
    if (!skinId) return null;
    for (const faction in factions) {
        if (factions[faction].skins.includes(skinId)) return faction;
    }
    return null;
}
// Цвета фракции в чате ({RRGGBB} у ника коллеги в рабочей форме): основной + запасные
function getFactionColors(key) {
    const f = key && factions[key];
    if (!f || !f.color) return ['CCFF00'];
    return [f.color].concat(f.colorAlt || []);
}
// Ставит config.currentFaction по загруженному профилю. true — профиль был загружен (решение принято).
function applyFactionFromProfile(reason) {
    const p = config.accountInfo && config.accountInfo.profile;
    if (!p || !p.loaded) return false;
    let key = null;
    if (p.orgTitle) {
        key = detectFactionByOrgTitle(p.orgTitle);
        if (!key) {
            // Фракция есть, но название незнакомое (сервер переименовал/новая фракция) — запасной путь по скину
            key = detectFactionBySkin(Number(config.accountInfo.skinId));
            debugLog(`[Faction] ⚠️ Незнакомое название фракции «${p.orgTitle}», по скину: ${key || 'не определена'}`);
        }
    }
    config.factionSource = 'profile';
    if (config.currentFaction !== key) {
        config.currentFaction = key;
        debugLog(`[Faction] ✅ Фракция по профилю (${reason || '-'}): ${key || 'нет'} («${p.orgTitle || '—'}»)`);
    }
    return true;
}
// END FACTIONS MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: CONFIG                                          ║
// ║  Описание: Основной конфиг бота, настройки и состояние   ║
// ║             аккаунта (ник, сервер, скин, фракция)        ║
// ║  Зависимости: CHAT_IDS, DEFAULT_TOKEN, ACCOUNT_TOKEN,    ║
// ║               PASSWORD, RECONNECT_ENABLED_DEFAULT        ║
// ║               (инжектируются из List.js через Load.js)   ║
// ╚══════════════════════════════════════════════════════════╝
// START CONFIG MODULE //
const config = {
    chatIds: CHAT_IDS,
    keywords: [],
    clearDelay: 3000,
    maxAttempts: 15,
    checkInterval: 2000, // пауза перед retry только при ошибке сети
    debug: true,
    podbrosCooldown: 30000,
    afkSettings: {},
    lastSalaryInfo: null,
    paydayNotifications: true,
    trackPlayerId: true,
    idCheckInterval: 10000,
    govMessagesEnabled: true,
    govMessageCooldown: 360000,
    govMessageThreshold: 10,
    govMessageKeywords: ["тут", "здесь"],
    trackLocationRequests: false,
    locationKeywords: ["местоположение", "место", "позиция", "координаты"],
    radioOfficialNotifications: false,  // Все сообщения рации — изначально ВЫКЛ
    radioImportantFilter: true,         // Фильтр важных сообщений рации (строй/место/ID) — изначально ВКЛ
    warningNotifications: true,
    trackSkinId: true,
    skinCheckInterval: 5000,
    locationLogging: false,        // Логировать координаты персонажа в консоль
    locationLogInterval: 3000,    // Интервал логирования координат (мс)
    moneyLogging: false,           // Логировать Нал и Банк персонажа в консоль
    moneyLogInterval: 5000,       // Интервал логирования денег (мс)
    autoReconnectEnabled: RECONNECT_ENABLED_DEFAULT,
    hpTracking: true,              // Отслеживание HP и уведомление об уроне
    kacAutoReply: false,           // Автоответ КАЧ/ЗП
    botToken: window.ACCOUNT_TOKEN || DEFAULT_TOKEN, // FIX: botToken был undefined — AFK-статус и диалоги не отправлялись
    lastUpdateId: 0,
    activeUsers: {},
    lastPodbrosTime: 0,
    podbrosCounter: 0,
    initialized: false,
    accountInfo: {
        nickname: null,
        server: null,
        skinId: null,
        profile: {
            loaded:      false,
            rank:        null,   // organization.rangName  — название звания
            rankNum:     null,   // organization.rang      — номер звания
            orgTitle:    null,   // organization.title     — название фракции
            status:      null,   // info.status            — должность/статус
            level:       null,   // level.value            — уровень
            xpCurrent:   null,   // level.score.current    — текущий опыт
            xpTarget:    null,   // level.score.target     — опыт до след. уровня
            cash:        null,   // Vuex player/money     — наличные (не из MainMenu)
            bank:        null,   // Vuex player/bankMoney — банковский счёт (не из MainMenu)
            phone:       null,   // contacts.phone.value   — номер телефона
            simBalance:  null,   // contacts.simBalance    — баланс SIM
            stamina:     null,   // physicalStats.stamina  — выносливость %
            strength:    null,   // physicalStats.strength — сила %
            housesCount: null,   // property.houses        — кол-во домов
            bizCount:    null,   // property.businesses    — кол-во бизнесов
            carsCount:   null,   // property.cars          — кол-во машин
            subscribe:   null,   // info.subscribe.type    — VIP-статус (silver/gold/platinum)
            lawLevel:    null,   // statistics.about[0].value — законопослушность
            buffs:       [],     // активные баффы
            jobs:        [],     // работы
        }
    },
    currentFaction: null,
    factionSource: null, // 'profile' (из orgTitle) | 'skin' (временно, до загрузки профиля)
    lastPlayerId: null,
    govMessageTrackers: {},
    isSitting: false,
    ignoredStroiNicknames: ['Denis_Bymer'], // <-- ДОБАВЬТЕ ЭТУ СТРОКУ
    afkCycle: {
        active: false,
        startTime: null,
        totalPlayTime: 0,
        currentPlayTime: 0,
        currentPauseTime: 0,
        cycleTimer: null,
        playTimer: null,
        pauseTimer: null,
        mainTimer: null,
        mode: 'fixed',
        playHistory: [],
        pauseHistory: [],
        statusMessageIds: [],
        totalSalary: 0,
        reconnectEnabled: RECONNECT_ENABLED_DEFAULT, // <-- по умолчанию включён
        restartAction: 'q' // Новый параметр: 'q' или 'rec' для действия при рестарте сервера
    },
    nicknameLogged: false
};
const accountToken = window.ACCOUNT_TOKEN || DEFAULT_TOKEN;
let displayName = `User [S${config.accountInfo.server || 'Не указан'}]`;
let uniqueId = `${config.accountInfo.nickname}_${config.accountInfo.server}`;
// ┌─────────────────────────────────────────────────────────┐
// │  Флаг подавления "потеряно соединение" после /rec 5     │
// └─────────────────────────────────────────────────────────┘
(function() {
    const _orig = window.sendChatInput;
    let _recInFlight = false;
    let _recWatch = null;
    const REC_INFLIGHT_EXTRA_MS = 20000; // запас сверх задержки аргумента /rec: подключение + вход (максимум, потом блокировка снимается сама)
    const REC_DISC_GRACE_MS     = 2000;  // запас на «хвост» сообщений о разрыве после окончания задержки
    const REC_DEFER_MS          = 150;   // задержка перед реальным вызовом (мс)
    const REC_OFF_GRACE_MS      = 8000;  // «/rec off»: сколько после него глушим «Вы были отключены / Потеряно соединение» (дальше — по окну, см. stroiGoOffline)

    // Мод Hassle (libHassleExtended.so): /rec <секунды 5-600> → NetworkClient.OnApplicationQuit (рвёт связь СРАЗУ) →
    // Game.Reset → NetworkClient.DelayedConnect (подключается заново через <секунды>). Без числа 5..600 мод только пишет подсказку.
    // Пока идёт задержка, мы сами оффлайн, поэтому любые «Потеряно соединение / Вы были отключены» в этом окне — следствие нашего /rec.
    // Окно считается по времени (а не одноразовым флагом): если мод сообщений не прислал, флаг не «залипает» и не съедает настоящий разрыв позже.
    // КАК ЭТО РАБОТАЕТ (по hassle_rec.c): «/rec N» → OnApplicationQuit (шлёт серверу уведомление) → локальный разрыв RakNet (ждёт до ~1,1 с) →
    // игре приходит РОВНО ОДИН пакет 21 = «Вы были отключены от сервера» → пауза N с, соединения НЕТ вообще, сообщений быть не может →
    // DelayedConnect: новое подключение. Значит свой обрыв от /rec — одно сообщение сразу после команды. Любое отключение/«Потеряно соединение»
    // позже (старое соединение отвалилось по таймауту, сервер сбросил новое, rate-limit) — реконнект не удался, об этом надо писать.
    // Поэтому для Telegram глушится только ЭТО одно сообщение, а не всё окно реконнекта.
    window.__recDisconnectUntil = window.__recDisconnectUntil || 0;   // «намеренно оффлайн» (/rec off, строй, Dress.js): тут события не ждём
    window.__recReconnectUntil = 0;                                   // окно «/rec N»: заведомо оффлайн — только для запросов без аргумента (Dress.js)
    const REC_FIRST_DISC_MS = 4000;   // сколько после команды ждём единственное «Вы были отключены» от самого /rec (мод ждёт разрыв до ~1,1 с)
    window.__recState = window.__recState || { id: 0, active: false, startedAt: 0, sec: 0, upAt: 0, expectDisc: false, discUntil: 0 };
    // note не передан — «мы сейчас оффлайн по своей воле?» (Dress.js). note передан — решение для Telegram: подавить ли это сообщение.
    window.__recOwnDisconnect = function(note) {
        const now = Date.now();
        const hold = now < (window.__recDisconnectUntil || 0);
        if (!note) return hold || now < (window.__recReconnectUntil || 0);
        const st = window.__recState || {};
        let why = '';
        if (hold) why = 'намеренно оффлайн (/rec off / строй)';
        else if (st.expectDisc && now <= st.discUntil && /^Вы были отключены/.test(note)) { st.expectDisc = false; why = 'единственное отключение от самого /rec'; }
        try {
            const dt = st.startedAt ? ((now - st.startedAt) / 1000).toFixed(1) : '?';
            debugLog('[REC] «' + note + '» ' + (why ? 'подавлено (' + why + ')' : 'НЕ от /rec — уходит в Telegram') + ', ' + dt + ' с после /rec');
        } catch (e) {}
        return !!why;
    };
    // Приписка к настоящему уведомлению: во время реконнекта = он не удался; после — просто сколько прошло от /rec
    window.__recAgoText = function() {
        const st = window.__recState || {};
        if (!st.startedAt) return '';
        const sec = Math.round((Date.now() - st.startedAt) / 1000);
        if (st.active) return ' · ⚠️ во время реконнекта (/rec ' + st.sec + ', прошло ' + sec + ' с) — реконнект не завершился';
        return sec >= 0 && sec <= 120 ? ' · ' + sec + ' с после /rec' : '';
    };
    let _recId = 0;

    function _recStoreConnected() {
        try { return !!window.App.$store.getters['player/isPlayerConnected']; } catch (e) { return null; }
    }
    // reason: 'up' — вернулись в игру (реконнект завершён); иначе снято по таймауту
    function _recRelease(reason) {
        _recInFlight = false;
        if (_recWatch) { clearInterval(_recWatch); _recWatch = null; }
        const st = window.__recState;
        if (st && st.id === _recId) {   // только своя сессия (после повторных eval обёрток несколько слоёв)
            st.active = false;
            if (reason === 'up') st.upAt = Date.now();
        }
    }
    // Сбрасываем HP-стейт — следующий тик после спавна только запишет baseline; отменяем отложенный таймер урона
    function _recResetHp() {
        if (typeof globalState === 'undefined') return;
        globalState.hpLastValue    = null;
        globalState._hpGraceUntil  = null;
        globalState._hpGraceActive = false;
        if (globalState._dmgTimer) { clearTimeout(globalState._dmgTimer); globalState._dmgTimer = null; }
        globalState._dmgAccum = null;
    }

    window.sendChatInput = function(cmd) {
        if (__hassleStale()) return typeof _orig === 'function' ? _orig.apply(this, arguments) : undefined;
        // «/rec off» (нативный мод hassle_rec.c): ТОЛЬКО отключиться от сервера и увести камеру, без переподключения.
        // Автовход не трогаем. _recInFlight не ставим — «/rec 5», которым потом возвращаемся, не должен глушиться как «повторный».
        if (typeof cmd === 'string' && /^\/rec\s+off\s*$/i.test(cmd.trim())) {
            window.__lastRecAt = Date.now();
            window.__recDisconnectUntil = Math.max(window.__recDisconnectUntil || 0, Date.now() + REC_DEFER_MS + REC_OFF_GRACE_MS);
            _recResetHp();
            const _selfOff = this, _argsOff = arguments;
            setTimeout(function() {   // тот же отложенный вызов, что и у /rec N (см. ниже про дедлок)
                try { if (typeof _orig === 'function') _orig.apply(_selfOff, _argsOff); }
                catch (e) { debugLog('[REC] Ошибка при отправке /rec off: ' + e.message); }
            }, REC_DEFER_MS);
            return undefined;
        }
        // Нативный /rec (hassle_rec.c): «/rec» без числа = 5 с, допустимо 0–600. Раньше обёртка ловила только 5–600, и «/rec» / «/rec 2»
        // реконнектили через мод БЕЗ подавления — свой «Вы были отключены от сервера» уходил в Telegram как настоящий обрыв.
        const recMatch = typeof cmd === 'string' ? cmd.trim().match(/^\/rec(?:\s+(\d{1,3}))?\s*$/i) : null;
        const recSec = recMatch ? (recMatch[1] ? parseInt(recMatch[1], 10) : 5) : NaN;

        // Не /rec, «/rec diag», «/rec off» или число вне 0–600 (мод только выведет подсказку, соединение не трогает) — обычный вызов
        if (!recMatch || !(recSec >= 0 && recSec <= 600)) {
            return typeof _orig === 'function' ? _orig.apply(this, arguments) : undefined;
        }

        // Защита: второй /rec, пока первый ещё не завершился, запустил бы второе отложенное подключение (двойной вход → «Ник недоступен» / «Подождите 15 секунд»)
        if (_recInFlight) {
            debugLog('[REC] Повторный /rec во время реконнекта — проигнорирован');
            return undefined;
        }

        _recInFlight = true;
        window.__hbOffAt = 0; window.__hbOffSawDown = false;   // любой /rec N (кнопка, команда, Dress.js) = возвращаемся: метка «отключили кнопкой» снимается
        window.__lastRecAt = Date.now();   // для подавления «кика» сразу после нашего /rec
        window.__recDisconnectUntil = 0;   // метка «намеренно оффлайн» (/rec off, строй) снимается: мы возвращаемся
        window.__recReconnectUntil = Date.now() + REC_DEFER_MS + recSec * 1000 + REC_DISC_GRACE_MS;
        _recId = (window.__recSeq = (window.__recSeq || 0) + 1);
        window.__recState = { id: _recId, active: true, startedAt: Date.now(), sec: recSec, upAt: 0,
                              expectDisc: true, discUntil: Date.now() + REC_DEFER_MS + REC_FIRST_DISC_MS };

        // Сбрасываем HP-стейт — следующий тик после спавна только запишет baseline
        if (typeof globalState !== 'undefined') {
            globalState.hpLastValue    = null;
            globalState._hpGraceUntil  = null;
            globalState._hpGraceActive = false;
            // FIX: отменяем отложенный таймер урона — без этого уведомление
            // об уроне, накопленное ДО /rec, всё равно уходило через 1500мс после реконнекта
            if (globalState._dmgTimer) { clearTimeout(globalState._dmgTimer); globalState._dmgTimer = null; }
            globalState._dmgAccum = null;
        }

        // ⚠️ КЛЮЧЕВОЕ ИСПРАВЛЕНИЕ: откладываем реальный вызов на REC_DEFER_MS.
        // Синхронный _orig() внутри обработчика события (чат, HP-трекер,
        // колбэк Telegram) → движок получает "разорвать соединение" пока
        // ещё выполняет другую операцию → дедлок / зависание / вылет.
        // setTimeout даёт call stack время завершиться до того как движок
        // получит команду.
        var _self = this;
        var _args = arguments;
        setTimeout(function() {
            try {
                if (typeof _orig === 'function') _orig.apply(_self, _args);
            } catch (e) {
                debugLog('[REC] Ошибка при отправке /rec: ' + e.message);
            }
            // Блокировку снимаем, когда игрок снова в игре (isPlayerConnected: true → был false после Game.Reset),
            // иначе — по таймауту: задержка аргумента + REC_INFLIGHT_EXTRA_MS. finally-логика: блокировка не залипает навсегда.
            const _until = Date.now() + recSec * 1000 + REC_INFLIGHT_EXTRA_MS;
            let _sawDown = false;
            if (_recWatch) clearInterval(_recWatch);
            _recWatch = setInterval(function() {
                const c = _recStoreConnected();
                if (c === false) _sawDown = true;
                const _up = _sawDown && c === true;
                if (_up || Date.now() > _until) _recRelease(_up ? 'up' : 'timeout');
            }, 1000);
        }, REC_DEFER_MS);

        return undefined; // call sites не используют возврат /rec
    };
})();

const reconnectionCommand = RECONNECT_ENABLED_DEFAULT ? "/rec 5" : "/q";
// END CONFIG MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: PLAYER PROFILE LOADER                           ║
// ║  Описание: При входе в игру один раз тихо запрашивает у  ║
// ║             сервера Statistics (без открытия MainMenu)  ║
// ║             и считывает все данные                       ║
// ║             профиля: звание, фракция, уровень, деньги,   ║
// ║             телефон, физ. хар-ки, имущество, баффы.      ║
// ║  Зависимости: config, debugLog, sendToTelegram,          ║
// ║               displayName, tgApi, uniqueId               ║
// ╚══════════════════════════════════════════════════════════╝
// START PLAYER PROFILE LOADER MODULE //
(function() {
    'use strict';
    var _fetching = false;
    // Счётчик повторов хранится в globalState — доступен снаружи IIFE
    if (!globalState.profileRetry) globalState.profileRetry = 0;

    // ── Лечим «залипший» патч/стиль от прошлой версии скрипта (если она ещё работала в этой странице) ──
    try { if (typeof window.__hassleProfileUnwrap === 'function') window.__hassleProfileUnwrap(); } catch(e) {}
    try {
        if (window._hassleOrig_setCursorStatus)    { window.setCursorStatus    = window._hassleOrig_setCursorStatus;    delete window._hassleOrig_setCursorStatus; }
        if (window._hassleOrig_setDrawLabelStatus) { window.setDrawLabelStatus = window._hassleOrig_setDrawLabelStatus; delete window._hassleOrig_setDrawLabelStatus; }
        var _oldStyle = document.getElementById('hassle-mm-hide-style');
        if (_oldStyle && _oldStyle.parentNode) _oldStyle.parentNode.removeChild(_oldStyle);
    } catch(e) {}

    // ── Сервер хранит «меню открыто на вкладке N» (MAIN_MENU_CURRENT_TYPE_INTERFACE). ──
    // MainMenu:OnPlayerChangeTab (main_menu.pwn) при совпадении вкладки делает return false
    // и НЕ шлёт данные. Если прошлое закрытие меню не дошло до сервера (closeInterface без
    // sendCloseEvent), сервер «помнит» Statistics — и профиль не приходит НИКОГДА.
    // Поэтому перед своим открытием принудительно сбрасываем это состояние.
    // Игровой sendClientEvent молча ВЫБРАСЫВАЕТ событие, если открыт чат (isOpenedChat()).
    // Для обычных событий это нормально, но здесь потеря «закрытия» оставляет на сервере
    // MAIN_MENU_CURRENT_TYPE_INTERFACE выставленным: MainMenu:Open() потом всегда возвращает false,
    // и M, /menu, /gps и всё остальное, что открывает главное меню, перестаёт работать.
    // sendClientEventHandle — «сырая» отправка без этой проверки.
    function _srvSend(eventName, arg) {
        var args = (arg === undefined) ? [eventName] : [eventName, arg];
        try {
            if (typeof window.sendClientEventHandle === 'function') {
                window.sendClientEventHandle.apply(window, [0].concat(args));
                return true;
            }
        } catch(e) {}
        try {
            if (typeof window.sendClientEvent === 'function') {
                window.sendClientEvent.apply(window, [0, { ignoreChat: true }].concat(args));
                return true;
            }
        } catch(e) {}
        return false;
    }
    // ── Разбор сырого ответа сервера (UPDATE_MAIN_STATS = 0) ──
    // Формат — ровно как в MainMenu.js → updateMainStats(e):
    // [0 ник, 1 статус, 2 [тип_подписки, период], 3 [ур, опыт, цель], 4 [дома, бизнесы, машины],
    //  5 [выносл., сила, закон, ранг_преступн., телефон, баланс SIM], 6 имущество [[иконка, имя, дней, макс, опасность]],
    //  7 баффы [[текст, осталось, дебафф]], 8 ачивки, 9 [ранг, звание, фракция], 10 работы [[id, имя, иконка, ур]], ...]
    // Возвращает объект для config.accountInfo.profile.
    var _SUB_TYPES = ['none', 'silver', 'gold', 'platinum'];
    function _parseStats(arr) {
        try {
            if (!Array.isArray(arr) || arr.length < 10) return null;
            var sub   = Array.isArray(arr[2]) ? arr[2] : [];
            var lvl   = Array.isArray(arr[3]) ? arr[3] : [];
            var prop  = Array.isArray(arr[4]) ? arr[4] : [];
            var misc  = Array.isArray(arr[5]) ? arr[5] : [];
            var props = Array.isArray(arr[6]) ? arr[6] : [];
            var buffs = Array.isArray(arr[7]) ? arr[7] : [];
            var org   = Array.isArray(arr[9]) ? arr[9] : [];
            var jobs  = Array.isArray(arr[10]) ? arr[10] : [];

            // Та же сортировка, что в MainMenu.js: сначала «опасные», затем по возрастанию оставшихся дней
            var propsDetail = props.map(function(P) {
                return { icon: P[0], name: P[1], days: { current: P[2], max: P[3], isDanger: !!P[4] } };
            }).sort(function(a, b) {
                return a.days.isDanger === b.days.isDanger
                    ? a.days.current - b.days.current
                    : (a.days.isDanger ? -1 : 1);
            });

            var _money = { money: null, bankMoney: null };
            try { var _m = getPlayerMoneyFromStore(); if (_m) _money = _m; } catch(e) {}

            var subType = _SUB_TYPES[sub[0]];
            return {
                rank:        org[1] || null,
                rankNum:     org[0] || null,
                orgTitle:    org[2] || null,
                status:      arr[1] || null,
                level:       lvl[0] != null ? lvl[0] : null,
                xpCurrent:   lvl[1] != null ? lvl[1] : null,
                xpTarget:    lvl[2] || null,
                cash:        _money.money,
                bank:        _money.bankMoney,
                phone:       misc[4] || null,
                simBalance:  misc[5] || null,
                stamina:     misc[0] != null ? misc[0] : null,
                strength:    misc[1] != null ? misc[1] : null,
                housesCount: prop[0] || 0,
                bizCount:    prop[1] || 0,
                carsCount:   prop[2] || 0,
                propertiesDetail: propsDetail.map(function(pr) {
                    return {
                        name:        pr.name || '',
                        icon:        pr.icon || '',
                        days:        pr.days || null,
                        isApartment: !!(pr.name && (pr.name.indexOf('Квартира') !== -1 || pr.name.indexOf('квартира') !== -1)),
                    };
                }),
                subscribe:   (subType && subType !== 'none') ? subType : null,
                lawLevel:    misc[2] != null ? misc[2] : null,
                buffs:       buffs.map(function(b) { return { text: b[0], leftTime: b[1], debuff: !!b[2] }; }),
                jobs:        jobs.map(function(j) { return { id: j[0], title: j[1], lvl: j[3] }; }),
            };
        } catch(e) { return null; }
    }

    // ── ТИХОЕ чтение профиля (как в pravo.js) ──────────────────────────────────
    // Окно MainMenu НЕ открывается вообще: на событие MainMenu_OnPlayerChangeTab(Statistics)
    // сервер шлёт статистику в interface('MainMenu').onServerResponse(0, json). Пока ждём ответ,
    // window.interface('MainMenu') (если окна нет) возвращает «приёмник» — он забирает данные.
    // Нет мерцания, не нужно ждать закрытия других интерфейсов, не трогаем курсор/ники/HUD.
    // Если не вышло (меню уже открыто, нет нужных функций, таймаут) — cb(null) и работает старый путь через UI.
    //
    // FIX (статистика не читалась «иногда» и после /reload):
    //  1) Если /reload случался в момент чтения (до 4 с), таймер-страховка старой копии не срабатывал (setTimeout
    //     старой копии молчит), и window.interface оставался обёрнутым «приёмником» ПРОШЛОЙ копии: ответ сервера
    //     уходил в него, а новая копия получала null три раза подряд. Теперь обёртка прозрачна для устаревшей копии,
    //     а снять её можно извне — window.__hassleProfileUnwrap() (его зовёт Load.js перед перезагрузкой и новая копия при старте).
    //  2) Таймаут 4 с → 7 с: сразу после входа сервер и клиент заняты, на слабых клонах ответ приходил позже.
    //  3) Неполный ответ (уровень 0 / пустой ник — данные игрока ещё не подгрузились на сервере) считается неудачей и перечитывается.
    var _SILENT_TIMEOUT_MS = 7000;
    function _silentRead(cb) {
        // Остаток обёртки от прошлой копии/прошлого чтения — снимаем ДО того, как запомним «оригинал»
        try { if (typeof window.__hassleProfileUnwrap === 'function') window.__hassleProfileUnwrap(); } catch(e) {}

        var origInterface = window.interface;
        var alreadyOpen = false;
        try { alreadyOpen = !!window.getInterfaceStatus('MainMenu'); } catch(e) {}
        if (alreadyOpen || typeof origInterface !== 'function' || typeof window.sendClientEventHandle !== 'function') {
            debugLog('[Profile] ⏭ Чтение пропущено: ' + (alreadyOpen ? 'MainMenu уже открыт игроком' : 'нет window.interface / sendClientEventHandle'));
            cb(null);
            return;
        }

        var settled = false, timer = null;
        window._hassleProfileLoading = true; // пассивный режим для патча вкладки и проверки выговоров

        function finish(result) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (window.interface === wrapper) window.interface = origInterface;
            if (window.__hassleProfileUnwrap === unwrap) window.__hassleProfileUnwrap = null;
            // Сообщаем серверу «меню закрыто», иначе MainMenu:Open (M, /menu, /gps) будет игнорироваться
            _srvSend('MainMenu_OnPlayerCloseInterface');
            window._hassleProfileLoading = false;
            cb(result);
        }

        // Аварийное снятие обёртки (перезагрузка скрипта посреди чтения). Колбэк НЕ зовём — копия уже устарела.
        function unwrap() {
            if (settled) return;
            settled = true;
            try { clearTimeout(timer); } catch(e) {}
            try { if (window.interface === wrapper) window.interface = origInterface; } catch(e) {}
            if (window.__hassleProfileUnwrap === unwrap) window.__hassleProfileUnwrap = null;
            // сервер уже мог пометить «MainMenu открыт на Statistics» — сбрасываем, иначе M/menu перестанут открываться
            _srvSend('MainMenu_OnPlayerCloseInterface');
            window._hassleProfileLoading = false;
        }

        function onResponse(type, json) {
            if (Number(type) !== 0) return; // 0 = UPDATE_MAIN_STATS
            try {
                var arr = typeof json === 'string' ? JSON.parse(json) : json;
                var parsed = _parseStats(arr);
                // неполные данные (сервер ответил раньше, чем загрузил игрока) — как неудача, пойдёт повтор
                if (parsed && !(Number(parsed.level) > 0)) {
                    debugLog('[Profile] ⚠️ Ответ получен, но уровень не заполнен — считаем неполным');
                    parsed = null;
                }
                if (parsed) debugLog('[Profile] 📥 Ответ сервера получен за ' + (Date.now() - _t0) + ' мс');
                finish(parsed);
            } catch(e) {
                debugLog('[Profile] ⚠️ Ответ сервера не разобран: ' + (e && e.message));
                finish(null);
            }
        }

        // ВАЖНО: игровой window.interface(name) для НЕ открытого окна возвращает не false, а Proxy-очередь
        // (вызовы копятся 10 с и применяются, когда окно смонтируется). Раньше здесь стояла проверка «!r» —
        // она на такой версии игры не срабатывала НИКОГДА: ответ MainMenu.onServerResponse(0, …) уходил в очередь игры,
        // а не в наш приёмник, и каждая попытка заканчивалась таймаутом (в Telegram «Повтор загрузки (попытка N/11)»).
        // Теперь на время чтения для 'MainMenu' отдаём приёмник ВСЕГДА; все остальные вызовы приёмник пробрасывает
        // в оригинал (очередь игры / живое окно), поэтому ничего чужого не теряется.
        function makeSink(real) {
            return new Proxy({}, {
                get: function(_, prop) {
                    if (typeof prop === 'symbol') return undefined;
                    if (prop === 'onServerResponse') return onResponse;
                    if (prop === 'then') return undefined; // не «thenable»
                    if (real) {
                        try {
                            var v = real[prop];
                            return (typeof v === 'function') ? v.bind(real) : v;
                        } catch(e) {}
                    }
                    return function() {};
                },
                set: function(_, prop, val) { try { if (real) real[prop] = val; } catch(e) {} return true; }
            });
        }
        var _diagLogged = false, _t0 = Date.now();
        var wrapper = function(name) {
            var r = origInterface.apply(this, arguments);
            // устаревшая копия «приёмник» больше не отдаёт — иначе ответ уйдёт в никуда
            if (name === 'MainMenu' && !settled && !__hassleStale()) {
                if (!_diagLogged) {
                    _diagLogged = true;
                    try {
                        var _mounted = !!(window.getInterface && window.getInterface('MainMenu'));
                        debugLog('[Profile] interface("MainMenu") → ' + (!r ? 'false (окно не создано)' : (_mounted ? 'живое окно (смонтировано, скрыто)' : 'Proxy-очередь игры')) + ' — перехватываю ответ приёмником');
                    } catch(e) {}
                }
                return makeSink(r || null);
            }
            return r;
        };

        window.interface = wrapper;
        window.__hassleProfileUnwrap = unwrap;
        timer = setTimeout(function() {
            if (!settled) debugLog('[Profile] ⏱ Сервер не ответил за ' + (_SILENT_TIMEOUT_MS / 1000) + ' с (ответ не пришёл или обрезан — тогда игра не смогла выполнить JS)');
            finish(null);
        }, _SILENT_TIMEOUT_MS);
        try {
            // Сервер при совпадении вкладки возвращает false без данных —
            // поэтому сначала сброс «текущей вкладки», потом запрос Statistics.
            _srvSend('MainMenu_OnPlayerCloseInterface');
            _srvSend('MainMenu_OnPlayerChangeTab', 1); // 1 = MAIN_MENU_TAB_STATISTICS
        } catch(e) { finish(null); }
    }

    // Паузы между повторами чтения профиля, секунды. Раньше было 3 попытки (3/6/10 с) и после них профиль не читался
    // до конца сессии — стоило серверу один раз ответить с опозданием. Теперь ~11 попыток за 5 минут.
    var _RETRY_DELAYS = [3, 5, 8, 12, 15, 20, 30, 30, 60, 60, 60];
    globalState.profileRetryMax = _RETRY_DELAYS.length;

    // Последний удачный профиль живёт на window и переживает /reload: после перезагрузки приветствие и звание
    // (например, для помощника лицензёра) доступны сразу, а свежие данные дочитываются в фоне.
    // Подпись разбора: если вы правите _parseStats и перезагружаете скрипт, кэш в прежнем формате сам считается устаревшим
    var _CACHE_SIG = (function() { var h = 0, t = String(_parseStats); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; })();
    function _saveProfileCache(p) {
        try {
            window.__hassleProfileCache = {
                nick: config.accountInfo.nickname, server: config.accountInfo.server, sig: _CACHE_SIG,
                at: Date.now(), data: JSON.parse(JSON.stringify(p))
            };
        } catch(e) {}
    }
    function _applyProfileCache() {
        try {
            var c = window.__hassleProfileCache;
            if (!c || !c.data || c.sig !== _CACHE_SIG) return false;
            if (!config.accountInfo.nickname || c.nick !== config.accountInfo.nickname || c.server !== config.accountInfo.server) return false;
            if (Date.now() - c.at > 30 * 60 * 1000) return false;
            if (globalState._factionRecheckSkin) return false; // идёт перепроверка фракции — кэш устарел по определению
            Object.assign(config.accountInfo.profile, c.data);
            config.accountInfo.profile.loaded = true;
            config.accountInfo.profile.fromCache = true;
            debugLog('[Profile] ♻️ Профиль взят из кэша прошлой копии (обновится в фоне)');
            return true;
        } catch(e) { return false; }
    }

    // ── Главная функция: считывает профиль (тихо, без открытия MainMenu) ──
    // force=true — перечитать, даже если профиль уже есть (повторы и фоновое обновление кэша)
    function loadPlayerProfile(callback, force) {
        // Уже загружено (свежие данные)
        if (!force && config.accountInfo.profile && config.accountInfo.profile.loaded && !config.accountInfo.profile.fromCache) {
            if (callback) callback(config.accountInfo.profile);
            return;
        }
        // Уже идёт загрузка — встаём в очередь
        if (_fetching) {
            var wait = setInterval(function() {
                if (!_fetching) { clearInterval(wait); if (callback) callback(config.accountInfo.profile); }
            }, 100);
            return;
        }

        _fetching = true;
        debugLog('[Profile] 🔄 Загружаем профиль (тихое чтение)...');

        // После /reload — сразу отдаём данные из кэша, свежие подтянутся ниже
        if (!force && !config.accountInfo.profile.loaded && _applyProfileCache()) {
            try { applyFactionFromProfile('cache'); } catch(e) {}
            if (typeof sendWelcomeMessage === 'function') { try { sendWelcomeMessage(false, true); } catch(e) {} }
            if (callback) { try { callback(config.accountInfo.profile); } catch(e) {} callback = null; }
        }

        _silentRead(function(data) {
            _fetching = false;
            if (data) {
                Object.assign(config.accountInfo.profile, data);
                config.accountInfo.profile.loaded = true;
                config.accountInfo.profile.fromCache = false;
                globalState.profileRetry = 0; // сбрасываем счётчик — успех
                _saveProfileCache(config.accountInfo.profile);
                applyFactionFromProfile('profile'); // фракция по orgTitle — до приветственного сообщения
                debugLog('[Profile] ✅ Профиль загружен: ' + data.rank + ' / ' + data.orgTitle + ' / Ур.' + data.level);
                // Обновляем приветственное сообщение с полными данными профиля
                if (typeof sendWelcomeMessage === 'function') sendWelcomeMessage(false, true);
            } else {
                debugLog('[Profile] ⚠️ Профиль не получен (меню открыто игроком / нет ответа сервера / неполный ответ)');
                if (globalState.profileRetry < _RETRY_DELAYS.length) {
                    var retryDelaySec = _RETRY_DELAYS[globalState.profileRetry] || 60;
                    globalState.profileRetry++;
                    debugLog('[Profile] 🔄 Повтор через ' + retryDelaySec + 'с (попытка ' + globalState.profileRetry + '/' + _RETRY_DELAYS.length + ')');
                    // Обновляем сообщение — покажем частичные данные (фракция/скин уже известны)
                    if (typeof sendWelcomeMessage === 'function') sendWelcomeMessage(false, true);
                    globalState.profileRetryPending = true;
                    setTimeout(function() { globalState.profileRetryPending = false; loadPlayerProfile(callback, true); }, retryDelaySec * 1000);
                    return;
                }
                globalState.profileRetry = 0;
                debugLog('[Profile] ❌ Все попытки загрузки профиля исчерпаны');
                // Всё равно обновляем сообщение — хотя бы скин/фракция отобразятся
                if (typeof sendWelcomeMessage === 'function') sendWelcomeMessage(false, true);
            }
            if (callback) callback(config.accountInfo.profile.loaded ? config.accountInfo.profile : null);
        });
    }

    // ── Отправляем карточку профиля в Telegram после загрузки ──
    function _sendProfileNotification(p) {
        try {
            var _vipNames = { silver: '🥈 Silver VIP', gold: '🥇 Gold VIP', platinum: '💎 Platinum VIP' };
            var sub = (p.subscribe && _vipNames[p.subscribe]) ? _vipNames[p.subscribe] : '—';
            var lawLevelStr = p.lawLevel !== null ? String(p.lawLevel) : '—';
            // Нал и банк берём из Vuex store — там актуальные значения
            var _liveMoneyData = (function() { try { return getPlayerMoneyFromStore(); } catch(e) { return null; } })();
            var cash = (_liveMoneyData && _liveMoneyData.money !== null)
                ? fmtMoney(_liveMoneyData.money) + ' ₽'
                : (p.cash !== null ? fmtMoney(p.cash) + ' ₽' : '—');
            var bank = (_liveMoneyData && _liveMoneyData.bankMoney !== null)
                ? fmtMoney(_liveMoneyData.bankMoney) + ' ₽'
                : (p.bank !== null ? fmtMoney(p.bank) + ' ₽' : '—');
            var simB = p.simBalance !== null ? fmtMoney(p.simBalance) + ' ₽' : '—';
            var phone = p.phone  !== null ? String(p.phone) : '—';
            var lvlBar = (p.xpCurrent !== null && p.xpTarget) ? ' (' + p.xpCurrent + '/' + p.xpTarget + ' XP)' : '';
            var buffsLine = p.buffs && p.buffs.length
                ? p.buffs.filter(function(b){ return !b.debuff; }).map(function(b){ return b.text; }).join(', ') || '—'
                : '—';
            var debuffsLine = p.buffs && p.buffs.length
                ? p.buffs.filter(function(b){ return b.debuff; }).map(function(b){ return b.text; }).join(', ') || '—'
                : '—';
            var jobsLine = p.jobs && p.jobs.length
                ? p.jobs.map(function(j){ return j.title + ' (ур.' + j.lvl + ')'; }).join(', ')
                : '—';

            // Donate из Vuex store
            var donateLineNotif = '';
            try {
                var _sn = window.App && window.App.$store;
                if (_sn) {
                    var dn = _sn.getters['player/donate'];
                    if (dn !== undefined && dn !== null && dn > 0) donateLineNotif = '├ 💎 Donate: ' + fmtMoney(dn) + ' ₽\n';
                }
            } catch(e) {}

            // Детали имущества
            var propDetailLines = '';
            var _pList = p.propertiesDetail || [];
            if (_pList.length > 0) {
                _pList.forEach(function(pr, idx) {
                    var isLast = idx === _pList.length - 1;
                    var prefix = isLast ? '└' : '├';
                    var typeLabel = pr.isApartment ? 'Квартира' : pr.name;
                    var dDays = pr.days;
                    var daysStr = dDays ? (dDays.current + '/' + dDays.max + ' дн.') : '—';
                    var dangerIcon = dDays && dDays.isDanger ? ' ⚠️' : '';
                    propDetailLines += prefix + ' ' + typeLabel + ': оплачен ' + daysStr + dangerIcon + '\n';
                });
                propDetailLines += 'Итого: Домов ' + (p.housesCount || 0) + '  Бизнесов ' + (p.bizCount || 0) + '  Машин ' + (p.carsCount || 0);
            } else {
                propDetailLines =
                    '├ Домов: '    + (p.housesCount || 0) + '\n' +
                    '├ Бизнесов: ' + (p.bizCount    || 0) + '\n' +
                    '└ Машин: '    + (p.carsCount   || 0);
            }

            // Последняя зарплата
            var lastSalaryLine = '';
            if (config.lastSalaryInfo && config.lastSalaryInfo.salary) {
                var _ls = config.lastSalaryInfo;
                var _timeStr = _ls.time ? ' (' + _ls.time + ')' : '';
                lastSalaryLine = '├ Последняя зарплата: ' + _ls.salary + ' ₽' +
                    (_ls.balance ? '  |  Банк: ' + _ls.balance + ' ₽' : '') + _timeStr + '\n';
            }

            var msg =
                '📋 <b>Профиль загружен — ' + displayName + '</b>\n' +
                '\n<b>🏛 Фракция / Звание</b>\n' +
                '├ Фракция: ' + (p.orgTitle   || '—') + '\n' +
                '├ Звание: '  + (p.rank       || '—') + (p.rankNum !== null ? ' (#' + p.rankNum + ')' : '') + '\n' +
                '└ Статус: '  + (p.status     || '—') + '\n' +
                '\n<b>📊 Прогресс</b>\n' +
                '├ Уровень: ' + (p.level !== null ? p.level : '—') + lvlBar + '\n' +
                '├ Выносливость: ' + (p.stamina  !== null ? p.stamina  + '%' : '—') + '\n' +
                '└ Сила: '         + (p.strength !== null ? p.strength + '%' : '—') + '\n' +
                '\n<b>💰 Финансы</b>\n' +
                '├ Наличные: '  + cash  + '\n' +
                '├ Банк: '      + bank  + '\n' +
                lastSalaryLine +
                donateLineNotif +
                '├ Телефон: '         + phone       + '\n' +
                '├ Баланс SIM: '      + simB        + '\n' +
                '├ VIP: '             + sub         + '\n' +
                '└ Законопослушность: '+ lawLevelStr + '\n' +
                '\n<b>🏠 Имущество</b>\n' +
                propDetailLines + '\n' +
                '\n<b>⚡ Баффы:</b> ' + buffsLine  + '\n' +
                '<b>💀 Дебаффы:</b> ' + debuffsLine + '\n' +
                '\n<b>💼 Работы:</b> ' + jobsLine;

            sendToTelegram(msg, true, null);
        } catch(e) {
            debugLog('[Profile] Ошибка отправки профиля: ' + e.message);
        }
    }

    // ── Экспорт глобально — запуск через updateFaction() ──
    // Не используем waitForApp: на мобильном клиенте (Hassle mobile)
    // window.App готов раньше, чем сервер назначает скин.
    // Загружаем профиль только после того как подтверждён фракционный скин.
    // ── Обновление уже прочитанного профиля (без открытия MainMenu) ──────────────────────────────
    // Раньше профиль читался ОДИН раз при входе: уровень/опыт, выносливость/сила, дни оплаты имущества, баффы,
    // работы, звание, телефон и баланс SIM в «Инфо об аккаунте» и в мини-аппе замирали до перезахода.
    // Теперь тот же тихий запрос повторяется раз в PROFILE_REFRESH_MS, по кнопке «Инфо об аккаунте» в Telegram
    // и сам запускает чтение заново, если первое не удалось (раньше после 11 неудач чтение не возобновлялось).
    // Окно MainMenu при этом НЕ открывается, welcome-сообщение не перерисовывается: мини-апп сам подхватит
    // новые данные из живого снимка (Stats.js, каждые ~4 с).
    var PROFILE_REFRESH_MS = 5 * 60 * 1000;
    var _refreshFails = 0, _readToken = 0;
    function refreshProfile(callback) {
        var done = false;
        function fin(p) { if (done) return; done = true; if (callback) { try { callback(p); } catch(e) {} } }
        var p = config.accountInfo && config.accountInfo.profile;
        if (!p || window._hassleReloading || __hassleStale()) { fin(p || null); return; }
        // Профиля ещё нет (или он из кэша прошлой копии) — первое настоящее чтение запускаем в фоне, кнопку не задерживаем
        if (!p.loaded || p.fromCache) {
            if (!_fetching && !globalState.profileRetryPending) loadPlayerProfile(null, true);
            fin(p.loaded ? p : null);
            return;
        }
        if (_fetching) { fin(p); return; }
        _fetching = true;
        var tok = ++_readToken;
        // страховка: если приёмник снят извне (перезагрузка скрипта) и колбэк не придёт — не залипаем в «идёт чтение»
        setTimeout(function() { if (_readToken === tok && _fetching) { _fetching = false; fin(p); } }, _SILENT_TIMEOUT_MS + 3000);
        _silentRead(function(data) {
            if (_readToken !== tok) return;
            _fetching = false;
            if (data) {
                Object.assign(p, data);
                p.loaded = true;
                p.fromCache = false;
                _refreshFails = 0;
                _saveProfileCache(p);
                try { applyFactionFromProfile('refresh'); } catch(e) {}
                debugLog('[Profile] 🔁 Профиль обновлён: ' + data.rank + ' / Ур.' + data.level);
            } else {
                _refreshFails++;
                debugLog('[Profile] ⚠️ Обновление профиля не удалось (подряд: ' + _refreshFails + ') — старые данные остаются');
            }
            fin(p);
        });
    }
    try { if (window.__hassleProfileRefreshTimer) clearInterval(window.__hassleProfileRefreshTimer); } catch(e) {}
    window.__hassleProfileRefreshTimer = setInterval(function() {
        if (__hassleStale()) { clearInterval(window.__hassleProfileRefreshTimer); return; }
        if (window._hassleReloading || !globalState._spawnProfileLoaded) return; // ещё не вошли в игру
        refreshProfile(null);
    }, PROFILE_REFRESH_MS);
    window._hassleRefreshProfile = refreshProfile;
    window._hassleLoadPlayerProfile = loadPlayerProfile;
    window._hassleProfileNotification = _sendProfileNotification;  // экспорт для кнопки «Инфо об аккаунте»
    debugLog('[Profile] Модуль готов. Загрузка произойдёт при определении фракционного скина.');
})();
// END PLAYER PROFILE LOADER MODULE //


// ==================== ПАТЧ: MainMenu открывается сразу на «Персонаж» ====================
// Когда игрок нажимает M (или любой другой код открывает MainMenu напрямую),
// автоматически переключаем на вкладку Statistics («Персонаж»).
// Пока работает loadPlayerProfile (_hassleProfileLoading = true) — патч пассивен,
// чтобы не мешать невидимому считыванию данных.
(function() {
'use strict';
// FIX: сохраняем оригинал до первого патча — только при первой загрузке.
// hassleCleanupHooks() восстановит его перед каждой перезагрузкой,
// поэтому здесь всегда будет «чистый» оригинал игры.
if (typeof window.openInterface === 'function' && !window._hassleOrig_openInterface) {
    window._hassleOrig_openInterface = window.openInterface;
}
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
        var result = _origOI.apply(this, arguments);
        if (name === 'MainMenu' && !window._hassleProfileLoading && _isBareClientOpen(params)) {
            // openInterface асинхронная: переключаем вкладку сразу как только компонент смонтирован,
            // а не через фиксированные 80 мс (страховочный повтор остался).
            var _selectStats = function() {
                try {
                    var mm = window.interface && window.interface('MainMenu');
                    if (mm && typeof mm.selectTab === 'function') {
                        mm.selectTab('Statistics');
                        return true;
                    }
                } catch(e) {}
                return false;
            };
            Promise.resolve(result).then(function() {
                if (!_selectStats()) setTimeout(_selectStats, 60);
            }, function() {});
        }
        return result;
    };
    console.log('[Hassle] Патч MainMenu→Персонаж активен');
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


// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: GLOBAL BROADCAST                                ║
// ║  Описание: Рассылка команд всем аккаунтам через          ║
// ║             Telegram-чат. Нажатие в «Общие функции»      ║
// ║             меняет config сразу у всех аккаунтов.        ║
// ║  Зависимости: config, displayName, sendToTelegram,       ║
// ║               showScreenNotification, debugLog           ║
// ╚══════════════════════════════════════════════════════════╝
// START GLOBAL BROADCAST MODULE //

// Тег, по которому все аккаунты распознают broadcast-команду
const HBGLOBAL_TAG = '#HBGLOBAL';
// Через сколько мс удалять служебное сообщение с тегом из беседы (0 = не удалять).
// Удаление безопасно: апдейт уже в очереди у других ботов и доставится, даже если сообщение удалено.
const HBGLOBAL_DELETE_AFTER_MS = 10000;

// Отправить глобальную команду всем аккаунтам — через ту же Telegram-беседу (config.chatIds[0]).
// Начиная с Bot API 10.0 (май 2026) боты видят сообщения друг друга в группах, если у бота
// включён «Bot-to-Bot Communication Mode» в @BotFather и он админ группы (или privacy отключён).
// Отдельный broadcast-канал больше не нужен.
// BroadcastChannel (браузерный) оставлен как резерв для вкладок одного браузера;
// дубль от него и от Telegram гасится в handleGlobalBroadcastCommand.
function broadcastGlobalCommand(cmd, val) {
    const chatId = (config.chatIds && config.chatIds[0]) || null;
    if (chatId) {
        const tag = `${HBGLOBAL_TAG}:${cmd}:${val}`;
        const payload = { chat_id: chatId, text: tag, disable_notification: true };
        const onOk = (data) => {
            debugLog(`[GLOBAL] Broadcast в беседу OK → ${chatId}: ${tag}`);
            const mid = data && data.result && data.result.message_id;
            if (mid && HBGLOBAL_DELETE_AFTER_MS > 0) {
                setTimeout(() => deleteMessage(chatId, mid), HBGLOBAL_DELETE_AFTER_MS);
            }
        };
        // tgApi сам ретраит 429; при другой ошибке — один повтор через 3с
        tgApi('sendMessage', payload, onOk, (statusOrErr) => {
            debugLog(`[GLOBAL] ⚠️ Broadcast в беседу FAIL (${statusOrErr}) → ${tag}, повтор через 3с`);
            setTimeout(() => tgApi('sendMessage', payload, onOk,
                (s) => debugLog(`[GLOBAL] ❌ Broadcast в беседу не удался (${s}) → ${tag}`)
            ), 3000);
        });
    } else {
        debugLog('[GLOBAL] config.chatIds пуст — broadcast в беседу пропущен');
    }

    // Резерв: BroadcastChannel — вкладки одного браузера
    try {
        const _bc = new BroadcastChannel('hassle_global_v1');
        _bc.postMessage({ cmd, val, from: displayName });
        _bc.close();
        debugLog(`[GLOBAL] BroadcastChannel отправлен: ${cmd} = ${val}`);
    } catch(e) {
        debugLog(`[GLOBAL] BroadcastChannel недоступен: ${e.message}`);
    }

    debugLog(`[GLOBAL] Broadcast отправлен: ${cmd} = ${val}`);
}

// Перезагрузить ТЕКУЩИЙ аккаунт + broadcast для остальных
// (боты не получают свои собственные сообщения, поэтому текущий перезагружаем напрямую)
// FIX: broadcast только с аккаунта #1 (остальные получат /reload из чата напрямую).
//      skipBroadcast=true — когда /reload уже пришёл всем из беседы (broadcast не нужен, иначе двойная перезагрузка).
//      Стаггер N*800ms — аккаунты не стартуют одновременно и не создают rate-limit в канале.
// Задержка старта перезагрузки: аккаунт #N ждёт (N-1)*100 мс, максимум 400 мс. Раньше было (N-1)*300 без потолка
// (у #10 — 2,7 с), а получатели broadcast («Все аккаунты» с кнопки) стартовали сразу, без задержки — разные пути давали разное время.
// Теперь /reload из беседы, кнопки «Все аккаунты» и broadcast используют одну и ту же задержку.
function _hassleReloadDelay() {
    const n = parseInt(window.ACCOUNT_NUMBER) || 1;
    return Math.min(Math.max(n - 1, 0) * 100, 400);
}
// Перезагрузка уже идёт: либо ждём стартовый таймер (_hassleReloading), либо Load.js скачивает/меняет копии (__hassleInitRunning).
// Раньше проверялся только первый флаг: второй /reload во время скачивания слал ещё одно «🔄 Перезагрузка...», а Load.js его молча игнорировал.
function _hassleReloadBusy() {
    return !!window._hassleReloading ||
        (!!window.__hassleInitRunning && Date.now() - (window.__hassleInitStartedAt || 0) < 120000);
}
function reloadAllAccounts(skipBroadcast) {
    if (_hassleReloadBusy()) {
        debugLog(`[RELOAD] Уже выполняется, игнорируем`);
        if (!skipBroadcast) sendToTelegram(`⏳ <b>Перезагрузка уже идёт (${displayName})</b>`, true, null);
        return;
    }

    const myNum = parseInt(window.ACCOUNT_NUMBER) || 1;

    // FIX: раньше broadcast слал только аккаунт #1. Нажатие «Все аккаунты» на любом другом аккаунте
    // перезагружало лишь его самого — остальные не получали ничего (в чат /reload никто не писал).
    // Теперь рассылает тот аккаунт, на котором нажали кнопку. skipBroadcast=true — команда уже пришла
    // всем из беседы (/reload), рассылка не нужна (иначе двойная перезагрузка).
    if (!skipBroadcast) {
        broadcastGlobalCommand('reload', 'on');
    }

    window._hassleReloading = true;

    // Стаггер: аккаунт #N ждёт (N-1)*100 мс (максимум 400 мс) — не все 7 файлов × N аккаунтов летят в GitHub в одну миллисекунду
    // (раньше было 800 мс на аккаунт: у #10 перезагрузка стартовала только через 7,2 с — «срабатывает не моментально»)
    const delayMs = _hassleReloadDelay();
    sendToTelegram(`🔄 <b>Перезагрузка скриптов для ${displayName}...</b>`, false, null);
    setTimeout(() => {
        window._hassleReloading = false;
        try {
            if (typeof window.initializeScripts === 'function') {
                window.initializeScripts();
            } else {
                sendToTelegram(`❌ <b>Ошибка ${displayName}:</b> initializeScripts не найден`, false, null);
            }
        } catch (e) {
            window._hassleReloading = false;
            sendToTelegram(`❌ <b>Ошибка перезагрузки ${displayName}:</b>\n<code>${e.message}</code>`, false, null);
        }
    }, delayMs);
}

// Перезагрузить ТОЛЬКО текущий аккаунт (без broadcast остальным)
function reloadCurrentAccount() {
    if (_hassleReloadBusy()) {
        debugLog(`[RELOAD] Уже выполняется, игнорируем`);
        sendToTelegram(`⏳ <b>Перезагрузка уже идёт (${displayName})</b>`, true, null);
        return;
    }
    window._hassleReloading = true;
    sendToTelegram(`🔄 <b>Перезагрузка скрипта для ${displayName}...</b>`, false, null);
    setTimeout(() => {
        window._hassleReloading = false;
        try {
            if (typeof window.initializeScripts === 'function') {
                window.initializeScripts();
            } else {
                sendToTelegram(`❌ <b>Ошибка ${displayName}:</b> initializeScripts не найден`, false, null);
            }
        } catch (e) {
            window._hassleReloading = false;
            sendToTelegram(`❌ <b>Ошибка перезагрузки ${displayName}:</b>\n<code>${e.message}</code>`, false, null);
        }
    }, 0);
}

// Применить глобальную команду на текущем аккаунте
function handleGlobalBroadcastCommand(cmd, val, fromBroadcast = false) {
    // Дедуп: одна команда может прийти дважды (BroadcastChannel + беседа) — применяем один раз
    if (fromBroadcast) {
        const _now = Date.now();
        const _last = (window._hbGlobalLast = window._hbGlobalLast || {})[cmd];
        if (_last && _last.val === val && _now - _last.t < 4000) {
            debugLog(`[GLOBAL] Дубль ${cmd} = ${val} — пропущен`);
            return;
        }
        window._hbGlobalLast[cmd] = { val, t: _now };
    }
    const isOn = val === 'on';
    switch (cmd) {
        case 'toggle_payday':
            config.paydayNotifications = isOn;
            showScreenNotification("Hassle", `[Global] PayDay ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            // FIX: сообщаем в беседу что этот аккаунт принял команду
            sendToTelegram(`${isOn ? '🔔' : '🔕'} <b>PayDay ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_soob':
            config.govMessagesEnabled = isOn;
            showScreenNotification("Hassle", `[Global] Сообщ. ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '🔔' : '🔕'} <b>Сообщения фракции ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_mesto':
            config.trackLocationRequests = isOn;
            showScreenNotification("Hassle", `[Global] Место ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '📍' : '🔕'} <b>Место ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_radio':
            config.radioOfficialNotifications = isOn;
            showScreenNotification("Hassle", `[Global] Рация все ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '📡' : '🔕'} <b>Рация (все) ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_radio_filter':
            config.radioImportantFilter = isOn;
            showScreenNotification("Hassle", `[Global] Фильтр рации ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '🎯' : '🚫'} <b>Фильтр рации ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_warning':
            config.warningNotifications = isOn;
            showScreenNotification("Hassle", `[Global] Выговоры ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '⚠️' : '🔕'} <b>Выговоры ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_kac':
            config.kacAutoReply = isOn;
            showScreenNotification("Hassle", `[Global] КАЧ/ЗП автоответ ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`🛡️ <b>КАЧ/ЗП автоответ ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_pause':
            // Глобальное переключение паузы: 'on' = входим в паузу, 'off' = выходим
            try {
                if (isOn) openInterface("PauseMenu");
                else closeInterface("PauseMenu");
            } catch(e) { debugLog('[GLOBAL] Ошибка переключения паузы: ' + e.message); }
            showScreenNotification("Hassle", `[Global] Пауза ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`${isOn ? '⏸️' : '▶️'} <b>Пауза ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_autologin':
            // Глобальное переключение связи: 'on' = зайти (/rec 5), 'off' = отключиться (/rec off); автовход не трогаем
            try { if (isOn) hbComeBack(); else hbGoOffline(); } catch(e) { debugLog('[GLOBAL] Ошибка /rec: ' + e.message); }
            showScreenNotification("Hassle", `[Global] ${isOn ? 'Зашли (/rec 5)' : 'Отключились (/rec off)'}`);
            sendToTelegram(`${isOn ? '✅' : '🔌'} <b>${isOn ? 'Заходим (/rec 5)' : 'Отключились (/rec off)'} (${displayName})</b>`, true, null);
            break;
        case 'toggle_alogin':
            // Глобальное переключение автовхода (ввод пароля): 'on' = включить, 'off' = выключить
            try { setAutoLogin(isOn); } catch(e) { debugLog('[GLOBAL] Ошибка переключения автовхода: ' + e.message); }
            showScreenNotification("Hassle", `[Global] Автовход ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(HB_AL_TEXT(displayName, isOn), true, null);
            break;
        case 'toggle_otygrovka':
            // Глобальное переключение отыгровки: 'on' = включить, 'off' = выключить
            globalState.otygrovkaAuto = isOn;
            globalState.otygrovkaMode = isOn;
            if (!isOn) {
                if (globalState.otygrovkaTrackInterval) { clearInterval(globalState.otygrovkaTrackInterval); globalState.otygrovkaTrackInterval = null; }
                if (globalState.otygrovkaExitTimer)     { clearTimeout(globalState.otygrovkaExitTimer);      globalState.otygrovkaExitTimer = null; }
                otygrovkaReturnIfOffline();   // были отключены в ожидании :59:20 — заходим обратно
            }
            showScreenNotification("Hassle", `[Global] Отыгровка ${isOn ? 'ВКЛ' : 'ВЫКЛ'}`);
            sendToTelegram(`🎭 <b>Отыгровка 27 мин ${isOn ? 'ВКЛ' : 'ВЫКЛ'} (${displayName})</b>`, true, null);
            break;
        case 'reload':
            // Перезагрузка скрипта — откладываем чтобы offset успел сохраниться
            debugLog(`[GLOBAL] Получена команда перезагрузки для ${displayName}`);
            if (!_hassleReloadBusy()) {
                // FIX: сообщаем что именно этот бот получил broadcast и начинает перезагрузку
                sendToTelegram(`🔄 <b>Перезагрузка ${displayName} (по broadcast)...</b>`, true, null);
                window._hassleReloading = true;
                setTimeout(() => {
                    window._hassleReloading = false;
                    try {
                        if (typeof window.initializeScripts === 'function') {
                            window.initializeScripts();
                        }
                    } catch (e) {
                        window._hassleReloading = false;
                        debugLog(`[GLOBAL] Ошибка перезагрузки: ${e.message}`);
                    }
                }, _hassleReloadDelay());
            }
            break;
        default:
            debugLog(`[GLOBAL] Неизвестная команда: ${cmd}`);
    }
    // ✅ ФИКС: обновляем welcome только на получателях broadcast (не на инициаторе — у него явный вызов в обработчике)
    // editOnly=true — только редактируем существующий welcome, новый не создаём
    if (cmd !== 'reload' && fromBroadcast) {
        sendWelcomeMessage(true);
    }
    debugLog(`[GLOBAL] Применена команда: ${cmd} = ${val}`);
}
// BroadcastChannel listener — получаем команды от других вкладок (других аккаунтов)
(function setupGlobalBroadcastChannelListener() {
    try {
        const _bc = new BroadcastChannel('hassle_global_v1');
        _bc.onmessage = function(event) {
            try {
                const data = event.data;
                if (!data || !data.cmd || !data.val) return;
                debugLog(`[GLOBAL] BroadcastChannel получен от "${data.from}": ${data.cmd} = ${data.val}`);
                handleGlobalBroadcastCommand(data.cmd, data.val, true);
            } catch(e) {
                debugLog('[GLOBAL] Ошибка обработки BroadcastChannel: ' + e.message);
            }
        };
        debugLog('[GLOBAL] BroadcastChannel listener установлен (канал: hassle_global_v1)');
    } catch(e) {
        debugLog('[GLOBAL] BroadcastChannel не поддерживается: ' + e.message);
    }
})();
// END GLOBAL BROADCAST MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: AUTO LOGIN                                      ║
// ║  Описание: Автоматический ввод пароля при открытии       ║
// ║             интерфейса Authorization                     ║
// ║  Зависимости: config, displayName, debugLog,             ║
// ║               sendToTelegram, showScreenNotification     ║
// ╚══════════════════════════════════════════════════════════╝
// START AUTO LOGIN MODULE //
// Мгновенный автовход (как в LoadPravo): при открытии окна Authorization оно СРАЗУ
// прячется (visibility), на сервер уходит OnAuthorizationStart с паролем — то же,
// что делает кнопка «Войти». Ошибка пароля / код 2FA приходят с сервера через
// Login.setError / Login.setStage — мы оборачиваем эти методы и показываем окно
// синхронно ПЕРЕД отрисовкой ошибки. После ошибки повторов нет (RETRY_BLOCK_MS).
// autoLoginConfig.enabled по-прежнему главный выключатель (AFK-циклы, /rec 5 и т.д.):
// пока он false — окно авторизации открывается как обычно и не трогается.
const autoLoginConfig = {
    password: PASSWORD, // ОБЩИЙ пароль (из установщика). Персональный по нику — см. _alResolvePassword()
    _enabled: true,
    // FIX: enabled стал свойством. Раньше при «выкл → /rec 5 → вкл» окно входа, открытое в режиме
    // ручного ввода (manualWindow), оставалось «залипшим»: включение автовхода его не перепроверяло,
    // а второй /rec 5 глушился защитой от спама — пароль не вводился, сервер кикал по тайм-ауту.
    get enabled() { return this._enabled; },
    set enabled(v) {
        this._enabled = !!v;
        if (this._enabled) { try { _alOnEnabled(); } catch (e) {} }
    }
};

// При перезагрузке скрипта снимаем хуки/наблюдатели прошлой копии
if (window.__hassleAL && typeof window.__hassleAL.dispose === 'function') {
    try { window.__hassleAL.dispose(); } catch (e) {}
}
const _AL = {
    REVEAL_MS: 8000,        // не дождались закрытия окна — показать его
    RETRY_BLOCK_MS: 60000,  // после ошибки пароля авто-вход отключён на это время
    MIN_GAP_MS: 3000,       // защита от спама попытками
    REOPEN_FAIL_MS: 20000,  // окно переоткрыто так быстро после отправки — вход не прошёл
    SENT_TIMEOUT_MS: 30000, // пароль отправлен, а окно так и не закрылось/не ответило — считаем попытку зависшей
    CLOSE_COOLDOWN_MS: 8000,// после закрытия окна запасной наблюдатель молчит (DOM окна ещё может быть в разборке)
    lastClose: 0, attempt: 0, notifiedAttempt: -1, retried: false, sentTimer: null,
    HIDE_CLASS: 'hassle-autologin',
    sent: false, problem: false, manualWindow: false, dead: false,
    blockUntil: 0, lastSend: 0, lastOkNotify: 0,
    revealTimer: null, errObs: null, fallbackObs: null, styleEl: null, hideToken: 0,
    patched: (typeof WeakSet === 'function') ? new WeakSet() : null,
    hooks: {},
    // ── курсор и готовность Login ──
    CURSOR_HOLD_MAX_MS: 60000, // страховка: подавление курсора никогда не живёт дольше
    CURSOR_GRACE_MS: 5000,     // окно уже закрыто, а Loading ещё не открылся — ждём его
    LOGIN_READY_MAX_MS: 3000,  // сколько ждать монтирования Login перед отправкой пароля
    cursorHold: false, holdTimer: null, sendAt: 0, openAt: 0, fireToken: 0
};

// CSS: только visibility. Анимации/переходы НЕ трогаем — иначе при показе
// они проигрываются заново и окно «возвращается» с задержкой.
try {
    _AL.styleEl = document.createElement('style');
    _AL.styleEl.textContent =
        'html.' + _AL.HIDE_CLASS + ' .authorization,' +
        'html.' + _AL.HIDE_CLASS + ' .authorization *{visibility:hidden!important}';
    (document.head || document.documentElement).appendChild(_AL.styleEl);
} catch (e) {}

function _alIsHidden() { return document.documentElement.classList.contains(_AL.HIDE_CLASS); }
// ── Курсор ──────────────────────────────────────────────────────────
// Пока идёт автовход, курсор не нужен ни окну авторизации, ни экрану загрузки, который сервер
// открывает сразу после верного пароля (Authorization:ShowLoading → SHOW_INTERFACE "Loading").
// Игра включает курсор в showInterface() через setCursorStatus(<имя интерфейса>, true),
// поэтому гасим эти вызовы для обоих имён. Возвращаем курсор, только если окно авторизации
// реально показано (ошибка пароля / код 2FA / таймаут).
const _AL_CURSOR_NAMES = { Authorization: 1, Loading: 1 };
function _alHoldOn() {
    _AL.cursorHold = true;
    clearTimeout(_AL.holdTimer);
    _AL.holdTimer = setTimeout(_alHoldOff, _AL.CURSOR_HOLD_MAX_MS);
}
function _alHoldOff() { _AL.cursorHold = false; clearTimeout(_AL.holdTimer); _AL.holdTimer = null; }
function _alHoldGrace() { clearTimeout(_AL.holdTimer); _AL.holdTimer = setTimeout(_alHoldOff, _AL.CURSOR_GRACE_MS); }
function _alIsOpen(n) { try { return !!window.getInterfaceStatus(n); } catch (e) { return false; } }
// Окно авторизации действительно на экране (не закрыто и не перекрыто экраном Loading)
function _alAuthOnScreen() {
    try {
        if (!_alIsOpen('Authorization') || _alIsOpen('Loading')) return false;
        const c = window.component && window.component('Authorization');
        return !c || c.show !== false;
    } catch (e) { return false; }
}

function _alHideUI() { _AL.hideToken++; _alHoldOn(); document.documentElement.classList.add(_AL.HIDE_CLASS); }
function _alShowUI() {
    document.documentElement.classList.remove(_AL.HIDE_CLASS);
    if (_AL.cursorHold) {
        if (_alAuthOnScreen()) {
            // Окно возвращается (ошибка пароля / код 2FA / таймаут) — включаем курсор так,
            // как это сделала бы игра при показе окна.
            _alHoldOff();
            try { if (typeof window.setCursorStatus === 'function') window.setCursorStatus('Authorization', true, false); }
            catch (e) { debugLog('[AUTOLOGIN] cursor show error: ' + e.message); }
        } else if (_alIsOpen('Loading')) {
            // идёт загрузка после верного пароля — держим, снимется при закрытии Loading
        } else {
            _alHoldGrace(); // окно уже закрыто; Loading мог ещё не открыться
        }
    }
    clearTimeout(_AL.revealTimer); _AL.revealTimer = null;
    if (_AL.errObs) { _AL.errObs.disconnect(); _AL.errObs = null; }
}
// Снять скрытие после закрытия окна (успешный вход) — когда его DOM уже исчез
function _alReleaseWhenGone() {
    const token = _AL.hideToken, t0 = Date.now();
    (function chk() {
        if (_AL.dead || token !== _AL.hideToken) return;
        if (!document.querySelector('.authorization') || Date.now() - t0 > 1500) { _alShowUI(); return; }
        setTimeout(chk, 16);
    })();
}

// Сервер сообщил о проблеме (ошибка пароля, код 2FA) — показать окно СРАЗУ
function _alOnServerProblem(why) {
    if (_AL.dead) return;
    if (!_alIsHidden() && !_AL.sent) return;
    const wasSent = _AL.sent;
    _AL.problem = true;
    _AL.blockUntil = Date.now() + _AL.RETRY_BLOCK_MS;
    clearTimeout(_AL.sentTimer); _AL.sentTimer = null;
    _alShowUI();
    debugLog(`[AUTOLOGIN] ${why} — окно показано` + (_AL.sendAt ? ` (+${Date.now() - _AL.sendAt} мс после отправки)` : ''));
    if (wasSent) {
        try {
            sendToTelegram(`❌ <b>Автовход не удался (${displayName})</b>\n${why}\nНужен ручной ввод`, false, null);
        } catch (e) {}
    }
}

// Оборачиваем методы компонента Login: setError / setStage вызывает сервер
function _alPatchAuth(c) {
    try {
        const inst = c && c.$refs && c.$refs.auth;
        if (!inst) return;
        if (_AL.patched) { if (_AL.patched.has(inst)) return; _AL.patched.add(inst); }
        else { if (inst.__hassleALP) return; inst.__hassleALP = true; }

        const oe = inst.setError;
        if (typeof oe === 'function') {
            inst.setError = function() {
                _alOnServerProblem('Ошибка от сервера (пароль?)');   // ДО отрисовки ошибки
                return oe.apply(this, arguments);
            };
        }
        const os = inst.setStage;
        if (typeof os === 'function') {
            inst.setStage = function(stage) {
                if (stage > 1) _alOnServerProblem('Требуется код');
                return os.apply(this, arguments);
            };
        }
    } catch (e) { debugLog('[AUTOLOGIN] patch error: ' + e.message); }
}
function _alTryPatch() {
    if (_AL.dead) return;
    try { const c = window.interface && window.interface('Authorization'); if (c) _alPatchAuth(c); } catch (e) {}
}

// Запасной наблюдатель: ошибка / код / регистрация появились в DOM → показать окно
function _alWatchProblems() {
    if (_AL.errObs) _AL.errObs.disconnect();
    _AL.errObs = new MutationObserver(function() {
        _alTryPatch();
        const hasErr = document.querySelector('.authorization-field__error');
        if (hasErr || document.querySelector('.login-code, .registration')) {
            if (hasErr) _AL.blockUntil = Date.now() + _AL.RETRY_BLOCK_MS;
            _AL.problem = true;
            _alShowUI();
            debugLog('[AUTOLOGIN] Нужен ручной ввод — окно показано');
        }
    });
    _AL.errObs.observe(document.body || document.documentElement, { childList: true, subtree: true });
}

// ── Пароль автовхода: персональный для ника (window.NICK_PASSWORDS) или общий ──
// Оба задаются в установщике («Пароли входа») и подставляются в Load.js при установке кода.
function _alNormNick(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, '_'); }

// Ник на экране входа / в игре (тот же store, что использует trackNicknameAndServer)
function _alGetNick() {
    try {
        const st = _getVuexStore();
        if (!st) return '';
        const bad = ['Имя_Фамилия', 'Name_Surname'];
        let n = '';
        try { n = st.getters['menu/nickName']; } catch (e) {}
        if (!n || bad.indexOf(n) !== -1) { try { n = st.getters['player/nickName']; } catch (e) {} }
        if (!n || bad.indexOf(n) !== -1) return '';
        return String(n);
    } catch (e) { return ''; }
}

function _alNickPasswords() {
    const m = window.NICK_PASSWORDS;
    const base = (m && typeof m === 'object') ? m : {};
    // Временные пароли из Telegram (/pass ник пароль): живут на window — переживают /reload,
    // пропадают при перезапуске игры. Приоритетнее паролей установщика.
    const t = window.__hassleTmpPass;
    return (t && typeof t === 'object') ? Object.assign({}, base, t) : base;
}
function _alHasNickPasswords() { return Object.keys(_alNickPasswords()).length > 0; }

function _alResolvePassword() {
    const nick = _alNormNick(_alGetNick());
    if (nick) {
        const map = _alNickPasswords();
        for (const k in map) {
            if (map[k] && _alNormNick(k) === nick) return String(map[k]);
        }
    }
    return autoLoginConfig.password || '';
}

function _alCanAuto() {
    const now = Date.now();
    return autoLoginConfig.enabled && (!!autoLoginConfig.password || _alHasNickPasswords()) &&
           !_AL.sent && now >= _AL.blockUntil && (now - _AL.lastSend) >= _AL.MIN_GAP_MS &&
           typeof window.sendClientEvent === 'function' && !!window.gm;
}

// Окно Authorization грузится лениво: пока Login не смонтирован, window.interface('Authorization')
// возвращает false, а серверный вызов interface("Authorization").$refs.auth.setError(...) падает
// с TypeError и ошибка ТЕРЯЕТСЯ. Если пароль ушёл раньше монтирования, а ответ сервера (особенно
// на быстром/локальном сервере) пришёл раньше Login — окно вернулось бы только по таймеру.
// Поэтому шлём пароль, когда Login уже готов и его setError обёрнут.
function _alLoginReady() {
    try {
        const c = window.interface && window.interface('Authorization');
        return !!(c && c.$refs && c.$refs.auth);
    } catch (e) { return false; }
}

function _alFireFail(err) {
    _AL.sent = false;
    _AL.blockUntil = Date.now() + _AL.RETRY_BLOCK_MS; // без цикла повторов
    _alShowUI();
    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось выполнить вход\n<code>${err.message}</code>`;
    debugLog(errorMsg);
    try { sendToTelegram(errorMsg, false, null); } catch (e) {}
}

function _alDoSend() {
    const _pwd = _alResolvePassword();
    if (!_pwd) {
        // Есть только пароли для других ников, а для этого ника и общего пароля нет
        throw new Error('Не задан пароль для ника ' + (_alGetNick() || '—') + ' (и нет общего пароля) — задайте его в установщике');
    }
    _AL.sendAt = Date.now();
    _AL.lastSend = _AL.sendAt;
    clearTimeout(_AL.revealTimer);
    _AL.revealTimer = setTimeout(_alShowUI, _AL.REVEAL_MS);
    window.sendClientEvent(window.gm.EVENT_EXECUTE_PUBLIC, 'OnAuthorizationStart', _pwd);
    debugLog(`[AUTOLOGIN][${displayName}] Пароль отправлен (Login готов через ${_AL.sendAt - _AL.openAt} мс)`);
    // /rec 5 уже сбросил isPlayerConnected → false через перехватчик.
    // hpLastValue = null означает: следующий тик после спавна
    // только запишет baseline, без сравнения — как при первом входе.
    // Grace period сбрасывается здесь тоже — trackPlayerHp запустит его заново.
    globalState.hpLastValue       = null;
    globalState._hpGraceUntil     = null;
    globalState._hpGraceActive    = false;
    globalState.hpLastHitTime     = null;
    globalState.hpAlertMessageIds = [];
    // Сброс флага спавна и профиля для нового входа
    globalState._spawnProfileLoaded = false;
    try { config.accountInfo.profile.loaded = false; config.factionSource = null; } catch (e) {}
}

function _alFire() {
    try {
        _AL.sent = true; _AL.problem = false; _AL.lastSend = Date.now();
        _AL.openAt = _AL.lastSend; _AL.sendAt = 0;
        const myAttempt = ++_AL.attempt;
        const token = ++_AL.fireToken;
        _alWatchProblems();
        _AL.revealTimer = setTimeout(_alShowUI, _AL.REVEAL_MS + _AL.LOGIN_READY_MAX_MS);
        // Watchdog: раньше при «тишине» сервера sent залипал в true навсегда,
        // и ВСЕ следующие автовходы молча отключались (окно висело, ни ✅, ни ❌).
        clearTimeout(_AL.sentTimer);
        _AL.sentTimer = setTimeout(function() {
            if (_AL.dead || !_AL.sent || _AL.attempt !== myAttempt) return;
            _AL.sent = false;
            _alShowUI();
            const stillOpen = !!document.querySelector('.authorization-field__input[type="password"]');
            if (stillOpen && !_AL.retried) {
                _AL.retried = true; // одна повторная попытка, дальше — только вручную
                debugLog('[AUTOLOGIN] Нет ответа сервера — повторная отправка пароля (1 раз)');
                _AL.lastSend = 0;
                _alFallbackCheck();
            } else {
                _AL.blockUntil = Date.now() + _AL.RETRY_BLOCK_MS;
                try {
                    sendToTelegram(`❌ <b>Автовход завис (${displayName})</b>\nСервер не ответил на пароль за ${Math.round(_AL.SENT_TIMEOUT_MS / 1000)} сек\nНужен ручной вход`, false, null);
                } catch (e) {}
            }
        }, _AL.SENT_TIMEOUT_MS);
        (function waitReady() {
            if (_AL.dead || !_AL.sent || token !== _AL.fireToken) return; // окно уже закрыто/перезапущено
            _alTryPatch();
            // Если есть пароли по нику — заодно ждём, пока store отдаст ник (но не дольше LOGIN_READY_MAX_MS)
            const _ready = _alLoginReady() && (!_alHasNickPasswords() || !!_alGetNick());
            if (_ready || Date.now() - _AL.openAt >= _AL.LOGIN_READY_MAX_MS) {
                try { _alDoSend(); } catch (err) { _alFireFail(err); }
                return;
            }
            setTimeout(waitReady, 8);
        })();
    } catch (err) {
        _alFireFail(err);
    }
}

// Окно Authorization закрылось после нашей отправки без ошибок → вход прошёл
function _alOnLoginSuccess() {
    const now = Date.now();
    if (_AL.notifiedAttempt === _AL.attempt) return; // по этой попытке ✅ уже было
    if (now - _AL.lastOkNotify < 5000) return;
    _AL.notifiedAttempt = _AL.attempt;
    _AL.lastOkNotify = now;
    sendToTelegram(`✅ Автовход выполнен для ${displayName}`, true, null); // Без звука
    // Уведомление через 3 секунды после успешного входа
    setTimeout(() => {
        showScreenNotification(
            "HASSLE",
            "Скрипт загружен.<br>Меню /hb или Телеграмм.",
            "FFFF00",   // жёлтый цвет
            6000        // видно 6 секунд (можно изменить)
        );
    }, 3000);
    // /c 60 теперь отправляется только через кнопку «Отыгровка 27 мин» в Telegram
}

function _alIsLoginParams(params) {
    let p = params;
    if (typeof p === 'string') {
        try { p = JSON.parse(p.replace(/\n/, '\\n')); } catch (e) { return false; }
    }
    return !!p && p[0] === 'auth';
}

// Вызывается ДО оригинального openInterface('Authorization'): true → прятать и слать пароль
function _alBeforeOpen(params) {
    if (_AL.dead || !_alIsLoginParams(params)) return false;
    const now = Date.now();
    if (_AL.lastSend && (now - _AL.lastSend) < _AL.REOPEN_FAIL_MS) {
        // Сервер переоткрыл окно сразу после отправки → вход не прошёл.
        // Показываем окно сразу, как в оригинале, без повторов.
        const wasSent = _AL.sent;
        // FIX: повторное открытие окна БЕЗ ошибки от сервера (problem=false) — это не «неверный пароль»
        // (неверный пароль всегда приходит как setError → problem=true). Сервер молча игнорирует
        // OnAuthorizationStart, пока игрок не в состоянии входа или идёт проверка бан-листа, либо сам
        // открывает окно дважды. Раньше автовход после этого блокировался на минуту до ручного ввода.
        // Теперь шлём пароль ещё раз (максимум 2 повтора на подключение).
        if (wasSent && !_AL.problem && autoLoginConfig.enabled && (_AL.reopenRetries || 0) < 2) {
            _AL.reopenRetries = (_AL.reopenRetries || 0) + 1;
            _AL.sent = false;
            clearTimeout(_AL.sentTimer); _AL.sentTimer = null;
            _AL.lastSend = 0;
            debugLog('[AUTOLOGIN] Окно переоткрыто без ошибки сервера — повторная отправка пароля (' + _AL.reopenRetries + '/2)');
            if (_alCanAuto()) { _alHideUI(); return true; }
        }
        _AL.blockUntil = now + _AL.RETRY_BLOCK_MS;
        _alShowUI();
        if (wasSent) {
            _AL.sent = false;
            try {
                sendToTelegram(`❌ <b>Автовход не прошёл (${displayName})</b>\nСервер снова открыл окно авторизации\nНужен ручной ввод`, false, null);
            } catch (e) {}
        }
        return false;
    }
    // Свежее открытие окна входа (прошлая отправка была давно) → прошлая попытка мертва
    if (_AL.sent) {
        debugLog('[AUTOLOGIN] Протухший флаг sent сброшен при новом открытии окна');
        _AL.sent = false;
        clearTimeout(_AL.sentTimer); _AL.sentTimer = null;
    }
    _AL.retried = false;
    _AL.reopenRetries = 0; // свежее подключение — счётчик повторов обнуляем
    if (!autoLoginConfig.enabled) { _AL.manualWindow = true; return false; } // окно для ручного входа
    _AL.manualWindow = false;
    if (_alCanAuto()) {
        _alHideUI(); // ДО открытия — первый кадр уже без окна
        return true;
    }
    _alDiagNoAuto(); // автовход включён, но не может сработать — скажем почему
    return false;
}

// Ставим обёртку на window[prop]; если функция ещё не определена — ждём присвоения
function _alHook(prop, factory) {
    const cur = window[prop];
    if (typeof cur === 'function') {
        const w = factory(cur);
        window[prop] = w;
        _AL.hooks[prop] = { orig: cur, wrapper: w };
        return;
    }
    let val;
    Object.defineProperty(window, prop, {
        configurable: true, enumerable: true,
        get: function() { return val; },
        set: function(v) { val = (typeof v === 'function') ? factory(v) : v; }
    });
}

// Любое обращение к window.interface('Authorization') (в т.ч. от сервера) — патчим Login
_alHook('interface', function(orig) {
    return function(name) {
        const c = orig.apply(this, arguments);
        if (!_AL.dead && name === 'Authorization' && c) _alPatchAuth(c);
        return c;
    };
});

_alHook('closeInterface', function(orig) {
    return function(name) {
        if (!_AL.dead && name === 'Authorization') {
            const wasSent = _AL.sent, hadProblem = _AL.problem;
            _AL.sent = false;
            _AL.problem = false;
            _AL.manualWindow = false;
            _AL.lastClose = Date.now();
            clearTimeout(_AL.sentTimer); _AL.sentTimer = null;
            const r = orig.apply(this, arguments);
            if (_alIsHidden()) _alReleaseWhenGone(); else _alShowUI();
            if (wasSent && !hadProblem) { try { _alOnLoginSuccess(); } catch (e) {} }
            return r;
        }
        if (!_AL.dead && name === 'Loading') {
            const r2 = orig.apply(this, arguments);
            if (_AL.cursorHold) {
                _alHoldOff(); // загрузка закончилась — подавление курсора не нужно
                // если под ней оказалось окно авторизации — вернуть ему курсор как обычно
                if (_alAuthOnScreen()) { try { window.setCursorStatus('Authorization', true, false); } catch (e) {} }
            }
            return r2;
        }
        return orig.apply(this, arguments);
    };
});

// Курсор: пока окно авторизации спрятано автовходом — игра не должна включать курсор
// (ни для Authorization, ни для Loading, который открывается сразу после верного пароля).
_alHook('setCursorStatus', function(orig) {
    return function(name, status) {
        if (!_AL.dead && _AL.cursorHold && _AL_CURSOR_NAMES[name] && (status === true || status === 1)) {
            return; // курсор не включаем; вернём его в _alShowUI(), если понадобится ручной ввод
        }
        return orig.apply(this, arguments);
    };
});

// Запасной путь (окно появилось не через openInterface, либо скрипт загрузился
// уже при открытом окне). Если окно открыто при выключенном автовходе — не трогаем его,
// пока оно не закроется (как раньше).
function _alFallbackCheck() {
    if (_AL.dead || _AL.sent) return;
    if (!document.querySelector('.authorization-field__input[type="password"]')) return;
    // Окно уже закрыто движком, а его DOM ещё не убран/анимируется — это НЕ новое окно.
    // Раньше именно здесь пароль отправлялся повторно сразу после входа (→ двойной ✅, залипший sent).
    try { if (window.getInterfaceStatus && !window.getInterfaceStatus('Authorization')) return; } catch (e) {}
    if (Date.now() - _AL.lastClose < _AL.CLOSE_COOLDOWN_MS) {
        clearTimeout(_AL.cooldownTimer);
        _AL.cooldownTimer = setTimeout(_alFallbackCheck, _AL.CLOSE_COOLDOWN_MS + 100); // перепроверим после паузы
        return;
    }
    if (!autoLoginConfig.enabled) { _AL.manualWindow = true; return; }
    if (_AL.manualWindow) return;
    if (!_alCanAuto()) { _alDiagNoAuto(); return; }
    _alHideUI();
    _alFire();
    _alTryPatch();
}

// Почему автовход включён, окно входа открыто, а пароль не уходит (раньше — полная тишина)
function _alWhyNot() {
    if (!autoLoginConfig.enabled || _AL.sent) return null;
    if (!autoLoginConfig.password && !_alHasNickPasswords())
        return { code: 'nopass', text: 'Не задан пароль автовхода (ни общий, ни по нику). Задайте его в установщике и переустановите код.' };
    if (typeof window.sendClientEvent !== 'function' || !window.gm)
        return { code: 'noapi', text: 'Игра ещё не готова: нет sendClientEvent/gm.' };
    const left = _AL.blockUntil - Date.now();
    if (left > 0) return { code: 'block', text: 'Автовход на паузе ещё ' + Math.ceil(left / 1000) + ' сек после прошлой ошибки.', silent: true };
    return null;
}
function _alDiagNoAuto() {
    try {
        const w = _alWhyNot();
        if (!w) return;
        const now = Date.now();
        if (_AL.diagCode === w.code && now - (_AL.diagAt || 0) < 120000) return;
        _AL.diagCode = w.code; _AL.diagAt = now;
        debugLog('[AUTOLOGIN] Не сработал: ' + w.text);
        if (!w.silent) sendToTelegram(`⚠️ <b>Автовход не сработал (${displayName})</b>\n${w.text}`, false, null);
    } catch (e) {}
}
// Автовход включили (кнопка, AFK-цикл, строй…) — окно входа могло быть открыто раньше, перепроверяем
function _alOnEnabled() {
    if (_AL.dead) return;
    _AL.manualWindow = false;
    setTimeout(function () { if (!_AL.problem) _alFallbackCheck(); }, 50);
}
_AL.fallbackObs = new MutationObserver(_alFallbackCheck);
function _alStartObserver() {
    _AL.fallbackObs.observe(document.body, { childList: true, subtree: true });
    _alFallbackCheck();
}
if (document.body) _alStartObserver();
else document.addEventListener('DOMContentLoaded', _alStartObserver);
// Страховка: MutationObserver не видит окно, которое уже было в DOM (кик/реконнект не закрывают интерфейс)
// или потерял body. Раз в 2.5 с перепроверяем. После ошибки пароля (problem) повторов нет.
_AL.pollTimer = setInterval(function () { if (!_AL.dead && !_AL.problem) _alFallbackCheck(); }, 2500);

window.__hassleAL = {
    dispose: function() {
        _AL.dead = true;
        try { _AL.fallbackObs && _AL.fallbackObs.disconnect(); } catch (e) {}
        try { _AL.errObs && _AL.errObs.disconnect(); } catch (e) {}
        clearTimeout(_AL.revealTimer);
        clearTimeout(_AL.sentTimer); clearTimeout(_AL.cooldownTimer); clearTimeout(_AL.holdTimer);
        try { clearInterval(_AL.pollTimer); } catch (e) {}
        try { document.documentElement.classList.remove(_AL.HIDE_CLASS); } catch (e) {}
        try { _AL.styleEl && _AL.styleEl.remove(); } catch (e) {}
        ['interface', 'closeInterface', 'setCursorStatus'].forEach(function(p) {
            const h = _AL.hooks[p];
            if (h && window[p] === h.wrapper) window[p] = h.orig;
        });
    }
};

// Перехват window.openInterface для автоматического входа (хуком)
// FIX: берём оригинал из сохранённого _hassleOrig_openInterface,
// чтобы не захватить уже обёрнутую версию от applyMainMenuTabPatch.
// Это гарантирует, что цепочка обёрток не растёт при перезагрузках.
const originalOpenInterface = window._hassleOrig_openInterface || window.openInterface;
window.openInterface = function(interfaceName, params, additionalParams) {
    const _alGo = (interfaceName === "Authorization") ? _alBeforeOpen(params) : false;
    // Новое окно авторизации БЕЗ автовхода (ручной ввод, сервер переоткрыл окно после ошибки) —
    // курсор должен включиться игрой как обычно, остаток подавления сбрасываем.
    if (interfaceName === "Authorization" && !_alGo && !_alIsOpen('Authorization')) _alHoldOff();
    const result = originalOpenInterface.call(this, interfaceName, params, additionalParams);
    if (interfaceName === "Authorization") {
        _alTryPatch();
        setTimeout(_alTryPatch, 0);
        if (_alGo) _alFire();
    }
    // ── INTERACTIONS LOGGER ──────────────────────────────────────
    if (interfaceName === "Interactions") {
        try {
            let list = [];
            if (params) {
                const parsed = typeof params === 'object' ? params : JSON.parse(params);
                for (const key in parsed) {
                    list.push({ type: parsed[key][0], title: parsed[key][1] });
                }
            }
            const nick = (config && config.accountInfo && config.accountInfo.nickname) || 'Unknown';
            console.log(`[INTERACTIONS][${nick}] ══════════════════════════════`);
            if (list.length === 0) {
                console.log(`[INTERACTIONS][${nick}] Список пуст`);
            } else if (list.length === 1) {
                console.log(`[INTERACTIONS][${nick}] Одно действие: "${list[0].title}" (тип: ${list[0].type})`);
                console.log(`[INTERACTIONS][${nick}] Нажмите ALT чтобы выполнить`);
            } else {
                console.log(`[INTERACTIONS][${nick}] Доступных вариантов: ${list.length}`);
                list.forEach((item, i) => {
                    console.log(`[INTERACTIONS][${nick}]   ${i + 1}. "${item.title}"  (тип: ${item.type})`);
                });
                console.log(`[INTERACTIONS][${nick}] Нажмите ALT — появится курсор, кликните нужный пункт`);
            }
            console.log(`[INTERACTIONS][${nick}] ══════════════════════════════`);

            // ── Авто-клик "Выключить анимацию" — только после /c 60 → MainMenu ─
            const animItem = list.find(item => item.type === 75);
            if (animItem && window._awaitAnimInteraction) {
                window._awaitAnimInteraction = false; // Одноразово
                const animIdx = list.indexOf(animItem);
                setTimeout(() => {
                    try {
                        const iface = window.interface("Interactions");
                        if (iface && typeof iface.onClick === 'function') {
                            iface.onClick(animIdx);
                            console.log(`[INTERACTIONS][${nick}] Авто-клик: "${animItem.title}"`);
                        } else {
                            sendClientEvent(
                                window.gm ? window.gm.EVENT_EXECUTE_PUBLIC : 0,
                                "OnInteractionsClick", animItem.type
                            );
                            console.log(`[INTERACTIONS][${nick}] Авто-клик (fallback): "${animItem.title}"`);
                        }
                    } catch (e2) {
                        console.log(`[INTERACTIONS] Ошибка авто-клика: ${e2.message}`);
                    }
                }, 80);
            }
            // ── END Авто-клик ─────────────────────────────────────────────

        } catch (e) {
            console.log(`[INTERACTIONS] Ошибка парсинга параметров: ${e.message}`);
        }
    }
    // ── END INTERACTIONS LOGGER ──────────────────────────────────
    return result;
};
// END AUTO LOGIN MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: SHARED STORAGE                                  ║
// ║  Описание: In-memory хранилище lastUpdateId              ║
// ║             (localStorage недоступен в CEF-среде)        ║
// ║  Зависимости: debugLog                                   ║
// ╚══════════════════════════════════════════════════════════╝
// START SHARED STORAGE MODULE //
// Храним offset per-account, чтобы разные боты не перезаписывали друг другу значения.
// Ключ: window._hbOffset_<ACCOUNT_NUMBER>
function _getOffsetKey() {
    return `_hbOffset_${window.ACCOUNT_NUMBER || '0'}`;
}
function getSharedLastUpdateId() {
    const v = window[_getOffsetKey()];
    return (typeof v === 'number') ? v : 0;
}
function setSharedLastUpdateId(id) {
    window[_getOffsetKey()] = id;
    debugLog(`Обновлён shared lastUpdateId [acc#${window.ACCOUNT_NUMBER || '0'}]: ${id}`);
}
// END SHARED STORAGE MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: DEBUG & UTILS                                   ║
// ║  Описание: Логирование, форматирование времени,          ║
// ║             нормализация текста (кириллица),             ║
// ║             показ ScreenNotification                     ║
// ║  Зависимости: config                                     ║
// ╚══════════════════════════════════════════════════════════╝
// START DEBUG AND UTILS MODULE //
function debugLog(message) {
    if (config.debug) {
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        const currentTime = `${hours}:${minutes}:${seconds}`;
        console.log(`[${currentTime}] [DEBUG][${config.accountInfo.nickname || 'Unknown'}]`, message);
    }
}
function getCurrentTimeString() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}
// Новая функция для нормализации текста: замена латинских букв на кириллические эквиваленты
function normalizeToCyrillic(text) {
    const map = {
        'A': 'А', 'a': 'а',
        'B': 'В', 'b': 'в', // B часто путают с В
        'C': 'С', 'c': 'с',
        'E': 'Е', 'e': 'е',
        'H': 'Н', 'h': 'н',
        'K': 'К', 'k': 'к',
        'M': 'М', 'm': 'м',
        'O': 'О', 'o': 'о',
        'P': 'Р', 'p': 'р',
        'T': 'Т', 't': 'т',
        'X': 'Х', 'x': 'х',
        'Y': 'У', 'y': 'у',
        '3': 'З', // Иногда 3 вместо З
        // Добавьте другие возможные замены по необходимости
    };
    return text.split('').map(char => map[char] || char).join('');
}
// Функция для показа ScreenNotification
function showScreenNotification(title, text, color = "FFFF00", duration = 3000) {
    try {
        window.interface('ScreenNotification').add(
            `[0, "${title}", "${text.replace(/\n/g, '<br>')}", "${color}", ${duration}]`
        );
        debugLog(`ScreenNotification показан: ${title} - ${text}`);
    } catch (err) {
        debugLog(`Ошибка ScreenNotification: ${err.message}`);
    }
}

// ── Добавить сообщение в локальный чат (видит только игрок) ──────────
// Использует метод .add() чат-компонента из Hud.js напрямую
// color: hex без # (например "00BFFF"), text: строка (без форматирования)
function addLocalChatMessage(text, color = "00FFFF") {
    try {
        // Правильный путь: Hud.$refs.chat (а не window.App.$refs.chat — chat вложен внутри Hud)
        const hudRef = window.interface("Hud");
        const chatRef = hudRef?.$refs?.chat;
        if (chatRef && typeof chatRef.add === 'function') {
            chatRef.add(text, color);
            return true;
        }
        // Fallback: OnChatAddMessage (серверный хук — тоже работает для локального добавления)
        if (typeof window.OnChatAddMessage === 'function') {
            window.OnChatAddMessage(text, color);
            return true;
        }
        debugLog('[CHAT] addLocalChatMessage: чат-компонент не найден');
        return false;
    } catch (err) {
        debugLog(`[CHAT] addLocalChatMessage ошибка: ${err.message}`);
        return false;
    }
}
// END DEBUG AND UTILS MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: PLAYER INFO                                     ║
// ║  Описание: Отслеживание ID, скина, ника, сервера,        ║
// ║             фракции игрока через поллинг и хуки          ║
// ║  Зависимости: config, factions, globalState, debugLog,   ║
// ║               sendWelcomeMessage, registerUser,          ║
// ║               startPrisonMode, stopPrisonTimePolling,    ║
// ║               accountToken                               ║
// ╚══════════════════════════════════════════════════════════╝
// START PLAYER INFO MODULE //
function getPlayerIdFromHUD() {
    try {
        const hudElements = document.querySelectorAll('.hud-hassle-info-data');
        if (hudElements.length > 0) {
            const idElement = hudElements[0].querySelector('div:nth-child(3)');
            if (idElement) {
                const idText = idElement.textContent;
                const idMatch = idText.match(/ID\s*(\d+)/);
                if (idMatch) return idMatch[1];
            }
        }
        return null;
    } catch (e) {
        debugLog(`Ошибка при получении HUD ID: ${e.message}`);
        return null;
    }
}
// Vuex store: window.App.$store создаётся при mount корневого приложения и доступен раньше,
// чем компонент interface("Menu"). Раньше скрипт ждал именно Menu → фракция/профиль определялись с задержкой.
function _getVuexStore() {
    try {
        if (window.App && window.App.$store) return window.App.$store;
    } catch (e) {}
    const names = ["Menu", "Hud", "MainMenu", "Authorization"];
    for (let i = 0; i < names.length; i++) {
        try {
            const iface = window.interface(names[i]);
            if (iface && iface.$store) return iface.$store;
        } catch (e) {}
    }
    return null;
}
function getSkinIdFromStore() {
    try {
        const st = _getVuexStore();
        if (st && st.getters["player/skinId"] !== undefined) {
            return st.getters["player/skinId"];
        }
        return null;
    } catch (e) {
        debugLog(`Ошибка при получении Skin ID из store: ${e.message}`);
        return null;
    }
}
// ── Получить позицию персонажа из Vuex store ─────────────────
function getPlayerPositionFromStore() {
    try {
        // FIX: store.player.position обновляется только событием клиента UpdatePlayerPosition (живой педер) и
        // никогда не сбрасывается — на авторизации / коннекте / после /rec там СТАРАЯ позиция. Вне игры → null.
        const _st = window.App && window.App.$store;
        if (_st && !_st.getters['player/isPlayerConnected']) return null;
        try {
            if (typeof window.getInterfaceStatus === 'function' &&
                (window.getInterfaceStatus('Authorization') || window.getInterfaceStatus('Connect'))) return null;
        } catch (e) {}
        // Вариант 1: через window.App (прямой доступ)
        if (window.App && window.App.$store) {
            const pos = window.App.$store.getters["player/position"];
            if (pos) return pos;
        }
        // Вариант 2: через window.interface("Menu") (как getSkinIdFromStore)
        const menuInterface = window.interface("Menu");
        if (menuInterface && menuInterface.$store) {
            const pos = menuInterface.$store.getters["player/position"];
            if (pos) return pos;
        }
        return null;
    } catch (e) {
        debugLog(`[LOC] Ошибка при получении позиции из store: ${e.message}`);
        return null;
    }
}

// ── Определение интерьера ────────────────────────────────────
// pos.interior из store не всегда работает в хасле,
// поэтому дополнительный фолбэк: z >= 500 = интерьер по любому
function isInInterior(pos) {
    if (!pos) return false;
    if (pos.interior) return true;
    if (typeof pos.z === 'number' && pos.z >= 500) return true;
    return false;
}

// ── Периодическое логирование координат персонажа ─────────────
function trackPlayerLocation() {
    if (!config.locationLogging) return;
    if (window._hassleReloading) return;
    const pos = getPlayerPositionFromStore();
    if (pos) {
        const nick = config.accountInfo.nickname || 'Unknown';
        const interior = isInInterior(pos) ? ' [interior]' : '';
        console.log(
            `[LOC][${nick}] x=${Math.round(pos.x)} y=${Math.round(pos.y)} z=${Math.round(pos.z ?? 0)} angle=${Math.round(pos.angle ?? 0)}°${interior}`
        );
    } else {
        debugLog('[LOC] Позиция недоступна (store ещё не инициализирован?)');
    }
    setTimeout(trackPlayerLocation, config.locationLogInterval);
}

// ── Получить Нал и Банк персонажа из Vuex store ──────────────
function getPlayerMoneyFromStore() {
    try {
        if (window.App && window.App.$store) {
            const money     = window.App.$store.getters["player/money"];
            const bankMoney = window.App.$store.getters["player/bankMoney"];
            if (money !== undefined || bankMoney !== undefined) {
                return { money: money ?? null, bankMoney: bankMoney ?? null };
            }
        }
        const menuInterface = window.interface("Menu");
        if (menuInterface && menuInterface.$store) {
            const money     = menuInterface.$store.getters["player/money"];
            const bankMoney = menuInterface.$store.getters["player/bankMoney"];
            if (money !== undefined || bankMoney !== undefined) {
                return { money: money ?? null, bankMoney: bankMoney ?? null };
            }
        }
        return null;
    } catch (e) {
        debugLog(`[MONEY] Ошибка при получении денег из store: ${e.message}`);
        return null;
    }
}

// ── Периодическое логирование Нала и Банка ────────────────────
function trackPlayerMoney() {
    if (!config.moneyLogging) return;
    if (window._hassleReloading) return;
    const data = getPlayerMoneyFromStore();
    if (data) {
        const nick = config.accountInfo.nickname || 'Unknown';
        console.log(
            `[MONEY][${nick}] Нал=${data.money !== null ? fmtMoney(data.money) : '?'} ₽ Банк=${data.bankMoney !== null ? fmtMoney(data.bankMoney) : '?'} ₽`
        );
    } else {
        debugLog('[MONEY] Данные недоступны (store ещё не инициализирован?)');
    }
    setTimeout(trackPlayerMoney, config.moneyLogInterval);
}


// ── Получить HP персонажа из HUD-компонента ──────────────────
// HP не хранится в Vuex (getter "player/hp" не существует).
// Значение живёт в data.info.health компонента Hud,
// который доступен через window.interface("Hud").
function getPlayerHpFromStore() {
    try {
        const hud = window.interface("Hud");
        if (hud && hud.info && hud.info.health !== undefined && hud.info.health !== null) {
            return hud.info.health;
        }
        return null;
    } catch (e) {
        debugLog(`[HP] Ошибка при получении HP из HUD: ${e.message}`);
        return null;
    }
}

// ── Поиск ника ближайшего атакующего игрока ───────────────────
// ⚠️  ВАЖНО (по анализу Hud.js):
//
// 1. Нэймтеги над игроками ("Ivan_Berins (192)") рендерятся нативным
//    движком игры (не в CEF/HTML слое) → из JS НЕДОСТУПНЫ.
//
// 2. nearbyPlayers в HudMap-компоненте содержит только:
//    [x, y, angle, r, g, b, opacity] — имён нет.
//
// 3. hud.playerList.players — TAB-список ВСЕХ игроков сервера:
//    [[serverId, "Nick_Name", level], ...] — имена есть, но
//    нельзя определить кто конкретно нас бьёт.
//
// 4. hud.voiceChat.entries — говорящие в войс:
//    [{ name, id, type, channel, streamId }] — если атакующий
//    говорит в войс одновременно, его ник можно поймать здесь.
//
// Стратегия: возвращаем ник из войс-чата (если кто-то говорит),
// иначе null. В будущем можно расширить при появлении нативного
// события урона от движка.
function getNearestAttacker() {
    try {
        const hud = window.interface("Hud");
        if (!hud) return null;

        // Путь 1: Кто сейчас говорит в войс-чат?
        // hud.voiceChat.entries = [{ type, name, id, channel, streamId }, ...]
        const voiceEntries = hud.voiceChat && hud.voiceChat.entries;
        if (Array.isArray(voiceEntries) && voiceEntries.length > 0) {
            const speaker = voiceEntries.find(e => e && e.name);
            if (speaker) {
                debugLog(`[HP] Атакующий из войс-чата: ${speaker.name} (ID: ${speaker.id})`);
                return speaker.name;
            }
        }

        // Путь 2: playerList — TAB-список всех игроков сервера.
        // Формат: [[serverId, "Nick_Name", level], ...]
        // Нельзя точно определить атакующего, но если на сервере
        // очень мало игроков — запишем всех в debug для анализа.
        const players = hud.playerList && hud.playerList.players;
        if (Array.isArray(players) && players.length > 0 && players.length <= 5) {
            // На малолюдном сервере (≤5 чел.) логируем список
            const names = players.map(p => `${p[1]}(${p[0]})`).join(', ');
            debugLog(`[HP] Игроки на сервере (мало, возможные атакующие): ${names}`);
        }

        // Нэймтеги нативные → недоступны из JS
        // Если нужна надёжная идентификация атакующего — требуется
        // серверный ивент (например, chat-сообщение о ране от игрока).
    } catch (e) {
        debugLog(`[HP] Ошибка при поиске атакующего: ${e.message}`);
    }
    return null;
}

// ── Периодическое отслеживание HP и уведомление об уроне ──────
const HP_ALERT_WINDOW_MS = 3 * 60 * 1000; // 3 минуты

// ── Окно «серверной синхронизации» HP после входа в игру ──────
// Проблема: на коннекте/авторизации/спавне HUD показывает 100 (дефолт SA-MP),
// а реальное HP сервер присылает позже (после строя при нагрузке — через 10–30 сек).
// Раньше «льготный период» был фиксированным (8 сек) и стартовал с первого тика,
// а не со спавна → при долгом реконнекте он успевал истечь, и скачок 100 → реальное
// значение уходил в Telegram как урон.
// Теперь:
//  1) пока игрок НЕ заспавнен (player/isPlayerConnected = false), либо открыты
//     Authorization / Connect — состояние трекера полностью сбрасывается;
//  2) после спавна открывается окно до HP_SYNC_MAX_MS; в нём ПЕРВОЕ падение
//     с «100» вниз считается синхронизацией (не уроном), после чего ещё
//     HP_SYNC_SETTLE_MS HP молча подстраивается, и окно закрывается;
//  3) падения с любого другого значения (не 100) в окне считаются уроном как обычно.
const HP_SYNC_MAX_MS    = 30000; // максимум ждём реальное HP после спавна
const HP_SYNC_SETTLE_MS = 3000;  // после пойманной синхронизации — молчим ещё 3 сек

// Сбросить всё состояние HP-трекера (baseline, окно синхронизации, таймер урона)
function _hpResetTrackerState() {
    globalState.hpLastValue        = null;
    globalState._hpGraceUntil      = null;
    globalState._hpGraceActive     = false;
    globalState._hpSyncActive      = false;
    globalState._hpSyncUntil       = null;
    globalState._hpSyncSettleUntil = null;
    if (globalState._dmgTimer) { clearTimeout(globalState._dmgTimer); globalState._dmgTimer = null; }
    globalState._dmgAccum = null;
}

// Заспавнен ли игрок: true / false, либо null если getter недоступен
function _hpIsPlayerInGame() {
    try {
        const st = window.App && window.App.$store;
        if (!st || !st.getters) return null;
        const v = st.getters['player/isPlayerConnected'];
        if (v === undefined) return null;
        return !!v;
    } catch (e) {
        return null;
    }
}

function trackPlayerHp() {
    if (!config.hpTracking) return;
    if (window._hassleReloading) return;

    // В тюрьме — урон не отслеживаем, сбрасываем baseline
    if (globalState.inPrison) {
        _hpResetTrackerState();
        setTimeout(trackPlayerHp, 2000);
        return;
    }

    // На экране авторизации / коннекта сервер и HUD показывают 100 — это не урон.
    // Пока эти окна открыты — непрерывно сбрасываем состояние и выходим.
    try {
        if (window.getInterfaceStatus &&
            (window.getInterfaceStatus('Authorization') || window.getInterfaceStatus('Connect'))) {
            _hpResetTrackerState();
            setTimeout(trackPlayerHp, 1000);
            return;
        }
    } catch (e) {}

    // Игрок ещё не заспавнен (реконнект, загрузка, очередь после строя) — ждём.
    // Окно синхронизации начнётся только после спавна, а не с первого тика.
    if (_hpIsPlayerInGame() === false) {
        _hpResetTrackerState();
        setTimeout(trackPlayerHp, 500);
        return;
    }

    const currentHp = getPlayerHpFromStore();
    const now = Date.now();

    // Первый тик в игре — только ставим baseline и открываем окно синхронизации
    if (currentHp !== null && globalState.hpLastValue === null) {
        globalState.hpLastValue        = currentHp;
        globalState._hpSyncActive      = true;
        globalState._hpSyncUntil       = now + HP_SYNC_MAX_MS;
        globalState._hpSyncSettleUntil = null;
        debugLog('[HP] ✅ В игре — baseline HP=' + Math.round(currentHp) +
                 ', окно синхронизации до ' + Math.round(HP_SYNC_MAX_MS / 1000) + ' сек');
        setTimeout(trackPlayerHp, 500);
        return;
    }

    // Сравниваем только когда в игре и baseline уже есть
    if (currentHp !== null && globalState.hpLastValue !== null) {
        const prevHp = globalState.hpLastValue;

        if (globalState._hpSyncActive) {
            const settleUntil = globalState._hpSyncSettleUntil;

            if (now >= globalState._hpSyncUntil || (settleUntil && now >= settleUntil)) {
                // Окно закрыто (таймаут или синхронизация уже поймана и улеглась)
                globalState._hpSyncActive      = false;
                globalState._hpSyncUntil       = null;
                globalState._hpSyncSettleUntil = null;
                debugLog('[HP] Окно синхронизации закрыто, baseline HP=' + Math.round(prevHp));
            } else if (settleUntil) {
                // Синхронизация поймана — молча подстраиваем baseline до конца окна
                globalState.hpLastValue = currentHp;
                setTimeout(trackPlayerHp, 500);
                return;
            } else if (currentHp < prevHp && prevHp >= 99.5) {
                // Первое падение с «100» после спавна = сервер прислал реальное HP.
                // Это НЕ урон — просто принимаем новое значение как baseline.
                globalState.hpLastValue        = currentHp;
                globalState._hpSyncSettleUntil = now + HP_SYNC_SETTLE_MS;
                debugLog('[HP] Синхронизация с сервера: ' + Math.round(prevHp) + ' → ' +
                         Math.round(currentHp) + ' (не урон)');
                setTimeout(trackPlayerHp, 500);
                return;
            }
            // Иначе (рост HP или падение не со 100) — обычная обработка ниже
        }

        if (currentHp < globalState.hpLastValue) {
            const damage = Math.round(globalState.hpLastValue - currentHp);

            if (damage >= 1) {
                globalState.hpLastHitTime = now;
                if (!globalState._dmgAccum) {
                    globalState._dmgAccum = { total: 0, hpBefore: Math.round(globalState.hpLastValue) };
                }
                globalState._dmgAccum.total += damage;

                if (globalState._dmgTimer) clearTimeout(globalState._dmgTimer);
                globalState._dmgTimer = setTimeout(function () {
                    const acc   = globalState._dmgAccum;
                    if (!acc) { globalState._dmgTimer = null; return; }
                    const hpNow = Math.round(getPlayerHpFromStore() ?? currentHp);
                    sendToTelegram(
                        `💔 <b>Урон (${displayName})</b>\n` +
                        `HP: ${acc.hpBefore} → ${hpNow} (-${Math.round(acc.total)})`,
                        false, null
                    );
                    globalState._dmgAccum = null;
                    globalState._dmgTimer  = null;
                }, 1500);
            }
        }

        globalState.hpLastValue = currentHp;
    }

    setTimeout(trackPlayerHp, 500);
}

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: DEBUG TRACKER v3 — ВСЕГДА АКТИВЕН              ║
// ║  Работает в любом состоянии: меню, авторизация,         ║
// ║  коннект, спавн, реконнект, дисконнект                  ║
// ╚══════════════════════════════════════════════════════════╝
// START DEBUG TRACKER v3 //

let _debugStatTimer = null;
let _dbg3Last = {};              // последние значения для сравнения
let _dbg3TgQueue = [];           // очередь изменений для ТГ
let _dbg3TgFlushTimer = null;
let _dbg3SubsInstalled = false;
let _dbg3Unsubs = [];
// ── ТГ-сессия: режим редактирования сообщения ────────────────
let _dbg3TgActive   = false;    // ТГ-уведомления включены только после /dbg_on
let _dbg3TgMsgIds   = {};       // { chatId: messageId } — ID активного debug-сообщения
let _dbg3TgMsgTexts = {};       // { chatId: currentText } — текущее содержимое
const _DBG3_TG_MAX_LEN = 3800;  // безопасный лимит (Telegram max 4096 символов)
let _dbg3Rec = {                 // мониторинг реконнекта
    active: false,
    startTime: null,
    posBefore: null,
    hpBefore: null,
    phase: null,
    lastPhaseLog: 0,
    spawnedAt: null,
};

const _DBG3_TG_FLUSH_MS = 8000; // FIX: было 3000 — упирались в лимит 20 сообщений/мин в группе
let _dbg3LastFlushAt = 0;
const _DBG3_POS_EPS = 5;

// ── Время ────────────────────────────────────────────────────
function _dbg3Ts() {
    const n = new Date();
    return `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}:${String(n.getSeconds()).padStart(2,'0')}.${String(n.getMilliseconds()).padStart(3,'0')}`;
}

function _dbg3Log(msg) {
    if (!_dbg3TgActive) return;   // молчим пока /dbg_on не вызван
    console.log(`[${_dbg3Ts()}][DBG3][${displayName}] ${msg}`);
}

// ── ТГ батчинг ───────────────────────────────────────────────
function _dbg3TgPush(text, critical = false) {
    if (!_dbg3TgActive) return;           // тихо когда ТГ не включён (/dbg_on не вызван)
    _dbg3TgQueue.push({ t: _dbg3Ts(), text });
    if (critical) {
        // FIX: critical-записи не чаще раза в 1.5с, иначе это поток правок и 429
        const _wait = Math.max(0, 1500 - (Date.now() - _dbg3LastFlushAt));
        if (_wait === 0) { _dbg3TgFlush(); }
        else {
            if (_dbg3TgFlushTimer) clearTimeout(_dbg3TgFlushTimer);
            _dbg3TgFlushTimer = setTimeout(_dbg3TgFlush, _wait);
        }
    }
    else if (!_dbg3TgFlushTimer) {
        _dbg3TgFlushTimer = setTimeout(_dbg3TgFlush, _DBG3_TG_FLUSH_MS);
    }
}

// ── ТГ flush: редактируем одно сообщение, создаём новое только при переполнении ──
function _dbg3TgFlush() {
    if (_dbg3TgFlushTimer) { clearTimeout(_dbg3TgFlushTimer); _dbg3TgFlushTimer = null; }
    if (_dbg3TgQueue.length === 0) return;
    if (!_dbg3TgActive) { _dbg3TgQueue = []; return; }
    _dbg3LastFlushAt = Date.now();

    const newLines = _dbg3TgQueue.map(q => `[${q.t}] ${q.text}`).join('\n');
    _dbg3TgQueue = [];

    const header = () => `🔍 <b>Debug (${displayName})</b>`;
    const chatIds = (typeof config !== 'undefined' && config.chatIds) ? config.chatIds : [];

    chatIds.forEach(chatId => {
        const existing = _dbg3TgMsgTexts[chatId] || '';
        const combined = existing
            ? existing + '\n' + newLines
            : header() + '\n' + newLines;

        function _sendNew() {
            const txt = header() + '\n' + newLines;
            tgApi('sendMessage', {
                chat_id: chatId,
                text: txt,
                parse_mode: 'HTML',
                disable_notification: true
            }, data => {
                if (!data || !data.result) return;
                _dbg3TgMsgIds[chatId]   = data.result.message_id;
                _dbg3TgMsgTexts[chatId] = txt;
                _dbg3Log(`[TG] Создано debug-сообщение ${data.result.message_id} в чате ${chatId}`);
            }, (s, body) => {
                _dbg3Log(`[TG] Ошибка отправки debug: ${s}`);
                // FIX: кривая HTML-разметка в логе (400 parse entities) — шлём то же самое без тегов
                if (s === 400 && /parse entities/i.test(body || '')) {
                    tgApi('sendMessage', {
                        chat_id: chatId,
                        text: txt.replace(/<[^>]+>/g, ''),
                        disable_notification: true
                    }, data => {
                        if (!data || !data.result) return;
                        _dbg3TgMsgIds[chatId]   = data.result.message_id;
                        _dbg3TgMsgTexts[chatId] = txt;
                    });
                }
            });
        }

        if (!_dbg3TgMsgIds[chatId]) {
            // Ещё нет активного сообщения — создаём первое
            _sendNew();
        } else if (combined.length <= _DBG3_TG_MAX_LEN) {
            // Вписывается — редактируем существующее (без нового сообщения)
            tgApi('editMessageText', {
                chat_id: chatId,
                message_id: _dbg3TgMsgIds[chatId],
                text: combined,
                parse_mode: 'HTML'
            }, () => {
                _dbg3TgMsgTexts[chatId] = combined;
            }, (status, body) => {
                // FIX: раньше ЛЮБОЙ 400 считался «сообщение удалено» и плодил новые сообщения
                body = body || '';
                if (status === 400 && /message is not modified/i.test(body)) {
                    _dbg3TgMsgTexts[chatId] = combined;
                } else if (status === 400 && /parse entities/i.test(body)) {
                    // Кривая разметка — правим то же сообщение без тегов
                    tgApi('editMessageText', {
                        chat_id: chatId,
                        message_id: _dbg3TgMsgIds[chatId],
                        text: combined.replace(/<[^>]+>/g, '')
                    }, () => { _dbg3TgMsgTexts[chatId] = combined; });
                } else if (status === 400) {
                    // Сообщение удалено пользователем / нельзя редактировать — создаём новое
                    _dbg3Log(`[TG] Сообщение ${_dbg3TgMsgIds[chatId]} недоступно (${body.slice(0, 80)}) — создаём новое`);
                    _dbg3TgMsgIds[chatId]   = null;
                    _dbg3TgMsgTexts[chatId] = '';
                    _sendNew();
                }
            });
        } else {
            // Переполнено — создаём следующее сообщение
            _dbg3Log(`[TG] Debug-сообщение переполнено (${combined.length} симв.) — создаём новое`);
            _dbg3TgMsgIds[chatId]   = null;
            _dbg3TgMsgTexts[chatId] = '';
            _sendNew();
        }
    });
}

// ── Сравнение значений ───────────────────────────────────────
function _dbg3Watch(key, label, newVal, critical = false, fmt = v => v) {
    const old = _dbg3Last[key];
    _dbg3Last[key] = newVal;
    if (old === undefined) return;   // первый тик
    if (old === newVal) return;      // не изменилось
    const msg = `${label}: <b>${fmt(old)}</b> → <b>${fmt(newVal)}</b>`;
    _dbg3Log(`${label}: ${fmt(old)} → ${fmt(newVal)}`);
    _dbg3TgPush(msg, critical);
    return true;
}

// ── Безопасное чтение из любого источника ────────────────────
function _safe(fn, fallback = null) {
    try { return fn(); } catch(e) { return fallback; }
}

// ── Сбор ВСЕХ данных — работает в любом состоянии ────────────
function _dbg3Collect() {
    const d = {};

    // 1. Store (может быть недоступен до загрузки)
    d.storeAvailable = false;
    try {
        const s = window.App && window.App.$store;
        if (s) {
            d.storeAvailable = true;
            d.isPlayerConnected = !!s.getters['player/isPlayerConnected'];
            d.nickName    = s.getters['player/nickName'] || null;
            d.serverId    = s.getters['player/serverId'];
            d.skinId      = s.getters['player/skinId'];
            d.level       = s.getters['player/level'];
            d.vip         = s.getters['player/vip'];
            d.money       = s.getters['player/money'];
            d.bankMoney   = s.getters['player/bankMoney'];
            d.donate      = s.getters['player/donate'];
            d.gameVersion = s.getters['player/gameVersion'];
            d.passedHours = s.getters['player/passedHours'];
            d.position    = s.getters['player/position'];
            d.posX   = d.position ? Math.round(d.position.x) : null;
            d.posY   = d.position ? Math.round(d.position.y) : null;
            d.posZ   = d.position ? Math.round(d.position.z ?? 0) : null;
            d.angle  = d.position ? Math.round(d.position.angle ?? 0) : null;
            d.interior = d.position ? !!d.position.interior : null;
        }
    } catch(e) {}

    // 2. HUD (может быть недоступен)
    d.hudAvailable = false;
    try {
        const hud = window.interface('Hud');
        if (hud && hud.info) {
            d.hudAvailable = true;
            d.hp      = hud.info.health !== undefined ? Math.round(hud.info.health) : null;
            d.armour  = hud.info.armour !== undefined ? Math.round(hud.info.armour) : null;
            d.hunger  = hud.info.hunger !== undefined ? Math.round(hud.info.hunger) : null;
            d.weapon  = hud.info.weapon || null;
            d.ammoClip = hud.info.ammoInClip ?? null;
            d.ammoTotal = hud.info.totalAmmo ?? null;
            d.breath  = hud.info.breath !== undefined ? Math.round(hud.info.breath) : null;
            d.wanted  = hud.info.wanted ?? null;
            d.hudMoney = hud.info.money ?? null;
        }
    } catch(e) {}

    // 3. Интерфейсы — ВСЕГДА доступны
    d.ifaceAuth      = _safe(() => !!window.getInterfaceStatus('Authorization'), false);
    d.ifaceConnect   = _safe(() => !!window.getInterfaceStatus('Connect'), false);
    d.ifacePause     = _safe(() => !!window.getInterfaceStatus('PauseMenu'), false);
    d.ifaceMainMenu  = _safe(() => !!window.getInterfaceStatus('MainMenu'), false);
    d.ifacePlayers   = _safe(() => !!window.getInterfaceStatus('PlayersOnline'), false);
    d.ifaceHud       = _safe(() => !!window.getInterfaceStatus('Hud'), false);
    d.ifaceInteract  = _safe(() => !!window.getInterfaceStatus('Interactions'), false);
    d.ifacePhone     = _safe(() => !!window.getInterfaceStatus('Phone'), false);

    // 4. Определяем ФАЗУ (главное — работает без подключения)
    if (d.ifaceAuth)         d.phase = 'auth';
    else if (d.ifaceConnect) d.phase = 'connect';
    else if (d.isPlayerConnected) d.phase = 'in-game';
    else if (d.ifaceMainMenu) d.phase = 'main-menu';
    else if (d.ifacePause)   d.phase = 'paused';
    else                      d.phase = 'unknown';

    // 4б. FIX: player/position в store обновляется ТОЛЬКО событием клиента UpdatePlayerPosition (живой педер) и
    // нигде не сбрасывается. На авторизации / коннекте / после дисконнекта там лежит ПОСЛЕДНЯЯ позиция из игры.
    // Поэтому вне игры позицию считаем недоступной (null) и не пишем её в лог / ТГ как текущую.
    d.posStale = false;
    if (!d.isPlayerConnected || d.phase === 'auth' || d.phase === 'connect') {
        d.posStale = true;
        d.posX = d.posY = d.posZ = d.angle = d.interior = null;
    }

    // 5. Чат
    d.chatOpen = _safe(() => {
        const hud = window.interface('Hud');
        return !!(hud && hud.$refs && hud.$refs.chat && hud.$refs.chat.isOpen);
    }, false);

    // 6. Спидометр
    d.spdShow = false;
    try {
        const hud = window.interface('Hud');
        if (hud && hud.speedometer) d.spdShow = !!hud.speedometer.show;
    } catch(e) {}

    return d;
}

// ── Фазовый трекинг реконнекта ───────────────────────────────
function _dbg3UpdateRec(d) {
    if (!_dbg3Rec.active) return;

    let newPhase = _dbg3Rec.phase;
    // FIX: «спавн» засчитываем только если клиент реально выходил из игры (auth / connect / isPlayerConnected=false).
    // Иначе после /rec старый педер ещё жив (isPlayerConnected=true) и это ложно считалось спавном.
    if (d.ifaceAuth || d.ifaceConnect || !d.isPlayerConnected) _dbg3Rec.leftGame = true;
    if (d.ifaceAuth) newPhase = 'auth';
    else if (d.ifaceConnect) newPhase = 'connect';
    else if (d.isPlayerConnected) newPhase = _dbg3Rec.leftGame ? 'spawned' : 'still-ingame';
    else newPhase = 'disconnected';

    // Клиент после /rec так и не отключился — один раз предупреждаем через 10с
    if (newPhase === 'still-ingame' && !_dbg3Rec.warnedStill && Date.now() - _dbg3Rec.startTime > 10000) {
        _dbg3Rec.warnedStill = true;
        _dbg3TgPush(`⚠️ [REC] Прошло ${((Date.now() - _dbg3Rec.startTime) / 1000).toFixed(0)}с, а клиент всё ещё в игре (педер жив, позиция приходит). Дисконнект не произошёл — сервер ещё держит старую сессию`, true);
    }

    if (newPhase !== _dbg3Rec.phase) {
        const el = ((Date.now() - _dbg3Rec.startTime) / 1000).toFixed(1);
        _dbg3Rec.phase = newPhase;
        _dbg3Log(`[REC] Фаза → ${newPhase} (${el}с)`);
        if (newPhase !== 'still-ingame') _dbg3TgPush(`🔄 [REC] Фаза: <b>${newPhase}</b> (${el}с)`, true);

        if (newPhase === 'spawned') {
            // FIX: в момент спавна store ещё держит СТАРУЮ позицию (клиент шлёт её в WebView через
            // UpdatePositionInWebView только когда новый педер уже живёт и двигается/синхронится).
            // Раньше тут сразу сравнивали и ставили active=false — свежая позиция приходила позже и терялась.
            // Теперь не закрываем сессию: ждём, пока позиция реально обновится (или 15с).
            _dbg3Rec.spawnedAt = Date.now();
            _dbg3Rec.settling  = true;
            const total = ((Date.now() - _dbg3Rec.startTime) / 1000).toFixed(1);
            _dbg3TgPush(
                `✅ [REC] Спавн через <b>${total}с</b>, жду обновления позиции…\n❤️ HP: ${_dbg3Rec.hpBefore ?? '?'} → ${d.hp ?? '?'}`,
                true
            );
        }
    }

    // Ожидание свежей позиции после спавна
    if (_dbg3Rec.active && _dbg3Rec.settling) {
        const pb = _dbg3Rec.posBefore;
        const waited = Date.now() - _dbg3Rec.spawnedAt;
        const hasPos = d.posX !== null && d.posX !== undefined;
        const dist = (pb && hasPos) ? Math.round(Math.hypot(d.posX - pb.x, d.posY - pb.y)) : null;
        if (dist !== null && dist > _DBG3_POS_EPS) {
            _dbg3Rec.active = false; _dbg3Rec.settling = false;
            _dbg3TgPush(`📍 [REC] Позиция ИЗМЕНИЛАСЬ (Δ${dist}м, через ${(waited/1000).toFixed(1)}с после спавна): (${pb.x},${pb.y}) → (${d.posX},${d.posY})`, true);
        } else if (waited > 15000) {
            _dbg3Rec.active = false; _dbg3Rec.settling = false;
            const where = hasPos ? `(${d.posX},${d.posY})` : 'недоступна';
            _dbg3TgPush(
                pb ? `📍 [REC] За 15с после спавна позиция в store не изменилась: ${where} (было (${pb.x},${pb.y})). Либо вернулся на то же место, либо клиент не обновил позицию в WebView`
                   : `📍 [REC] Позиция до /rec была недоступна, после спавна: ${where}`,
                true
            );
        }
    }

    if (_dbg3Rec.active && Date.now() - _dbg3Rec.lastPhaseLog > 2000) {
        _dbg3Rec.lastPhaseLog = Date.now();
        const el = ((Date.now() - _dbg3Rec.startTime) / 1000).toFixed(1);
        _dbg3Log(`[REC] ${el}с | фаза=${_dbg3Rec.phase} | spawn=${d.isPlayerConnected} auth=${d.ifaceAuth} conn=${d.ifaceConnect} pos=(${d.posX},${d.posY},${d.posZ})`);
    }

    if (_dbg3Rec.active && !_dbg3Rec.settling && Date.now() - _dbg3Rec.startTime > 90000) {
        _dbg3Rec.active = false;
        _dbg3TgPush(`⚠️ [REC] Таймаут 90с — спавн не обнаружен`, true);
    }
}

// ── Основной тик — ВСЕГДА работает ──────────────────────────
function _dbg3Tick() {
    let d;
    try { d = _dbg3Collect(); } catch(e) {
        _dbg3Log(`Ошибка сбора данных: ${e.message}`);
        return;
    }
    if (!d) return;

    // FIX: запоминаем предыдущую фазу ДО её обновления в _dbg3Watch
    // (нужно для подавления ложных HP-изменений при переходе auth → in-game)
    const _prevPhase = _dbg3Last['phase'];

    // Фаза — критично, отправляем сразу
    _dbg3Watch('phase', '📋 Фаза', d.phase, true);

    // Интерфейсы — критично
    _dbg3Watch('ifaceAuth',     '🔐 Authorization', d.ifaceAuth, true, v => v ? 'открыт' : 'закрыт');
    _dbg3Watch('ifaceConnect',  '🔌 Connect', d.ifaceConnect, true, v => v ? 'открыт' : 'закрыт');
    _dbg3Watch('ifacePause',    '⏸ PauseMenu', d.ifacePause, false, v => v ? 'открыт' : 'закрыт');
    _dbg3Watch('ifaceMainMenu', '📋 MainMenu', d.ifaceMainMenu, false, v => v ? 'открыт' : 'закрыт');
    _dbg3Watch('ifacePlayers',  '👥 PlayersOnline', d.ifacePlayers, false, v => v ? 'открыт' : 'закрыт');

    // Спавн
    _dbg3Watch('isPlayerConnected', '🎮 Спавн', d.isPlayerConnected, true, v => v ? '✅ в игре' : '❌ не в игре');
    if (!d.isPlayerConnected && config.isSitting) _mvSetSitting(false);   // реконнект/респавн — присед сбрасывается

    // Позиция
    const posChanged = _dbg3Last.posX !== undefined && d.posX !== null &&
        (Math.abs((_dbg3Last.posX || 0) - d.posX) > _DBG3_POS_EPS ||
         Math.abs((_dbg3Last.posY || 0) - d.posY) > _DBG3_POS_EPS);
    // FIX: пока позиция устарела (auth/connect/не в игре) — тихо обновляем baseline, в ТГ не пишем
    if (d.posStale) {
        _dbg3Last.posX = _dbg3Last.posY = _dbg3Last.posZ = _dbg3Last.angle = _dbg3Last.interior = undefined;
    } else {
        _dbg3Watch('posX', '📍 X', d.posX, posChanged);
        _dbg3Watch('posY', '📍 Y', d.posY, posChanged);
        _dbg3Watch('posZ', '📍 Z', d.posZ, posChanged);
        _dbg3Watch('angle', '🧭 Угол', d.angle, false);
        _dbg3Watch('interior', '🏠 Интерьер', d.interior, true, v => v === null ? '—' : (v ? 'внутри' : 'снаружи'));
    }

    // HP / броня / голод
    // FIX: На авторизации сервер сбрасывает HP→100 — молча обновляем baseline, в ТГ не пишем.
    // При выходе из auth (auth→in-game) сбрасываем baseline через undefined:
    // _dbg3Watch считает undefined за «первый тик» и просто ставит новое значение без лога.
    if (d.phase === 'auth') {
        _dbg3Last['hp'] = d.hp; // тихое обновление, без уведомления
    } else {
        if (_prevPhase === 'auth') {
            // Только что вышли из авторизации → сбрасываем baseline,
            // чтобы не показать ложное «HP: 100 → 20»
            _dbg3Last['hp'] = undefined;
        }
        _dbg3Watch('hp', '❤️ HP', d.hp, false);
    }
    _dbg3Watch('armour', '🛡 Броня', d.armour, false);
    _dbg3Watch('hunger', '🍖 Голод', d.hunger, false);
    _dbg3Watch('weapon', '🔫 Оружие', d.weapon, false, v => v || 'нет');
    _dbg3Watch('breath', '🌊 Дыхание', d.breath, false);
    _dbg3Watch('wanted', '🚨 Розыск', d.wanted, false);

    // Деньги
    _dbg3Watch('money', '💵 Нал', d.money, false, v => v !== null && v !== undefined ? fmtMoney(v) : '—');
    _dbg3Watch('bankMoney', '🏦 Банк', d.bankMoney, false, v => v !== null && v !== undefined ? fmtMoney(v) : '—');
    _dbg3Watch('donate', '💎 Donate', d.donate, false, v => v !== null && v !== undefined ? fmtMoney(v) : '—');

    // Скин / сервер / ник
    _dbg3Watch('skinId', '🎭 Скин', d.skinId, true);
    _dbg3Watch('serverId', '🖥 Сервер', d.serverId, true);
    _dbg3Watch('nickName', '👤 Ник', d.nickName, true);
    _dbg3Watch('level', '⭐ Уровень', d.level, false);

    // Чат
    _dbg3Watch('chatOpen', '💬 Чат', d.chatOpen, false, v => v ? 'открыт' : 'закрыт');

    // Фазовый мониторинг реконнекта
    _dbg3UpdateRec(d);
}

// ── Подписки на Vuex (мгновенная реакция) ────────────────────
function _dbg3InstallSubs() {
    if (_dbg3SubsInstalled) return;
    _dbg3SubsInstalled = true;

    try {
        const s = window.App && window.App.$store;
        if (!s) { _dbg3Log('[SUBS] Store пока недоступен — подписки отложены'); return; }

        _dbg3Unsubs.push(s.watch(
            (state, getters) => getters['player/position'],
            (nv, ov) => {
                const np = nv ? `(${Math.round(nv.x)}, ${Math.round(nv.y)}, ${Math.round(nv.z ?? 0)})` : 'null';
                const op = ov ? `(${Math.round(ov.x)}, ${Math.round(ov.y)}, ${Math.round(ov.z ?? 0)})` : 'null';
                // FIX: клиент шлёт UpdatePlayerPosition ~15 раз/с, а setPosition каждый раз создаёт НОВЫЙ объект —
                // watcher срабатывал с одинаковыми координатами и забивал ТГ. Одинаковые (после округления) пропускаем.
                if (np === op) return;
                _dbg3Log(`[WATCH] Позиция: ${op} → ${np}`);
                if (_dbg3Rec.active) _dbg3TgPush(`📍 [REC] Позиция (событие клиента UpdatePlayerPosition): ${op} → ${np}`, true);
            },
            { deep: true }
        ));

        _dbg3Unsubs.push(s.watch(
            (state, getters) => getters['player/isPlayerConnected'],
            (nv, ov) => {
                _dbg3Log(`[WATCH] Спавн: ${ov} → ${nv}`);
                _dbg3TgPush(`🎮 [WATCH] Спавн: ${ov ? '✅' : '❌'} → ${nv ? '✅' : '❌'}`, true);
            }
        ));

        _dbg3Unsubs.push(s.watch(
            (state, getters) => getters['player/skinId'],
            (nv, ov) => {
                _dbg3Log(`[WATCH] Скин: ${ov} → ${nv}`);
                _dbg3TgPush(`🎭 [WATCH] Скин: ${ov} → ${nv}`, true);
            }
        ));

        _dbg3Log('[SUBS] Подписки установлены');
    } catch(e) {
        _dbg3Log('[SUBS] Ошибка: ' + e.message);
    }
}

// ── Хук на /rec ──────────────────────────────────────────────
(function() {
    const _prev = window.sendChatInput;
    window.sendChatInput = function(cmd) {
        if (typeof cmd === 'string' && /^\/rec\b(?!\s+off\b)/i.test(cmd.trim()) && _debugStatTimer && !__hassleStale()) {
            const pos = getPlayerPositionFromStore();
            const hp  = getPlayerHpFromStore();
            _dbg3Rec = {
                active: true, startTime: Date.now(),
                posBefore: pos ? { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z ?? 0) } : null,
                hpBefore: hp, phase: 'sent', lastPhaseLog: Date.now(),
            };
            const ps = _dbg3Rec.posBefore ? `(${_dbg3Rec.posBefore.x}, ${_dbg3Rec.posBefore.y})` : 'нет';
            _dbg3Log(`[REC] Старт мониторинга. Позиция: ${ps}, HP: ${hp}`);
            _dbg3TgPush(`🔄 [REC] Отправлен <b>${cmd}</b>\n📍 Позиция: ${ps}\n❤️ HP: ${hp}`, true);
        }
        return _prev ? _prev.apply(this, arguments) : undefined;
    };
})();

// ── Запуск / остановка ───────────────────────────────────────
function startDebugStatTracker() {
    // Включаем ТГ и сбрасываем историю сообщений (новая сессия = новые сообщения)
    _dbg3TgActive    = true;
    _dbg3TgMsgIds    = {};
    _dbg3TgMsgTexts  = {};

    if (_debugStatTimer) {
        // Трекер уже работал — ТГ включён, оповещаем через flush
        _dbg3TgPush(
            `🔍 <b>Debug-трекер уже запущен (${displayName})</b>\n` +
            `📋 Мониторинг продолжается. /dbg_off — остановить`,
            true
        );
        return;
    }

    _dbg3Last = {};
    _dbg3TgQueue = [];
    _dbg3Rec.active = false;

    _dbg3InstallSubs();

    _debugStatTimer = setInterval(_dbg3Tick, 1000);
    _dbg3Tick(); // первый тик сразу

    // Первое сообщение debug-сессии (через _dbg3TgPush → создаёт сообщение в ТГ)
    _dbg3TgPush(
        `🔍 <b>Debug-трекер v3 запущен (${displayName})</b>\n` +
        `📋 Режим: меню / авторизация / коннект / игра.\n` +
        `🔄 Мониторинг /rec активен. /dbg_off — остановить`,
        true
    );
}

function stopDebugStatTracker() {
    if (_debugStatTimer) { clearInterval(_debugStatTimer); _debugStatTimer = null; }
    _dbg3TgFlush();               // сбрасываем остатки очереди
    _dbg3TgActive    = false;     // выключаем ТГ-уведомления
    _dbg3TgMsgIds    = {};        // сбрасываем ID сообщений
    _dbg3TgMsgTexts  = {};
    _dbg3Rec.active  = false;
    _dbg3Log('Трекер остановлен');
    // Уведомление об остановке идёт напрямую через sendToTelegram (не через debug-flush)
    // — это делается в обработчике команды /dbg_off
}

// ── АВТОЗАПУСК: стартуем сразу при загрузке скрипта ─────────
// Трекинг данных — СРАЗУ (консоль всегда).
// ТГ-уведомления — ТОЛЬКО после /dbg_on (_dbg3TgActive = false по умолчанию).
(function _dbg3AutoStart() {
    // Ждём пока появится window.App (макс 30 сек)
    let attempts = 0;
    const waitApp = setInterval(() => {
        attempts++;
        if (window.App && window.App.$store) {
            clearInterval(waitApp);
            _dbg3Log('App найден — автозапуск трекера (только консоль, ТГ выкл)');
            _dbg3InstallSubs();
            if (!_debugStatTimer) {
                _dbg3Last = {};
                _debugStatTimer = setInterval(_dbg3Tick, 1000);
                _dbg3Tick();
            }
        } else if (attempts > 60) {
            clearInterval(waitApp);
            _dbg3Log('App не найден за 30с — запускаем трекер без подписок (только консоль)');
            if (!_debugStatTimer) {
                _dbg3Last = {};
                _debugStatTimer = setInterval(_dbg3Tick, 1000);
                _dbg3Tick();
            }
        }
    }, 500);
})();

// END DEBUG TRACKER v3 //

// ── Ожидание спавна → загрузка профиля независимо от фракции ──────────────
// Аналог trackPlayerHp: ждём player/isPlayerConnected = true, затем
// открываем MainMenu → Statistics и считываем профиль.
// Работает для всех аккаунтов, не только фракционных.
function waitForSpawnThenLoadProfile() {
    if (globalState._spawnProfileLoaded) return;
    if (window._hassleReloading) { setTimeout(waitForSpawnThenLoadProfile, 1000); return; }

    const store = _getVuexStore();
    let isConnected = false;
    try { if (store) isConnected = store.getters['player/isPlayerConnected']; } catch(e) {}

    if (!isConnected) {
        // Реактивно: сервер ставит isPlayerConnected=true сразу в PauseMenu:OnPlayerLogin (window.setPlayerConnectedStatus(1)).
        // Один watch вместо поллинга; поллинг 250 мс остаётся страховкой (store ещё не создан / watch не удался).
        if (store && !globalState._spawnWatchSet) {
            try {
                globalState._spawnWatchSet = true;
                store.watch(
                    function(state, getters) { return getters['player/isPlayerConnected']; },
                    function(v) { if (v && !__hassleStale()) waitForSpawnThenLoadProfile(); }
                );
            } catch(e) { globalState._spawnWatchSet = false; }
        }
        setTimeout(waitForSpawnThenLoadProfile, 250);
        return;
    }

    // Спавн подтверждён — помечаем чтобы не запускать повторно в этой сессии
    if (globalState._spawnProfileLoaded) return;
    globalState._spawnProfileLoaded = true;
    debugLog('[Profile] 🎮 Спавн подтверждён (isPlayerConnected=true) — загружаем профиль...');

    // Сервер отвечает на MainMenu_OnPlayerChangeTab синхронно, поэтому длинная пауза не нужна (было 3000 мс)
    setTimeout(function() {
        // Если профиль уже загружен (например, фракционный скин пришёл раньше спавна) — не дублируем
        if (!config.accountInfo.profile.loaded && typeof window._hassleLoadPlayerProfile === 'function') {
            window._hassleLoadPlayerProfile(null);
        } else {
            debugLog('[Profile] ℹ️ Профиль уже загружен (фракция определена раньше спавна), пропускаем дублирование.');
        }
    }, 400);
}


function updateFaction() {
    const skinId = Number(config.accountInfo.skinId); // Приводим к числу
    if (!skinId) return;
    const skinFaction = detectFactionBySkin(skinId);
    const prof = config.accountInfo.profile;
    const canLoad = typeof window._hassleLoadPlayerProfile === 'function';

    // 1) Профиль загружен → фракция берётся из него, смена скина её не трогает (форма ≠ членство).
    if (prof.loaded) {
        applyFactionFromProfile('skin-check');
        // Профиль говорит «без фракции», а надета форма фракции → мог устареть (приняли уже в игре).
        // Перечитываем один раз на каждый скин (защита от цикла).
        if (skinFaction && !config.currentFaction && globalState._factionRecheckSkin !== skinId && canLoad) {
            let isConnected = false;
            try {
                if (window.App && window.App.$store) {
                    isConnected = window.App.$store.getters['player/isPlayerConnected'];
                }
            } catch(e) {}
            if (isConnected) {
                globalState._factionRecheckSkin = skinId;
                globalState._profileReloadPending = true;
                debugLog('[Profile] 👔 Надета форма фракции, но профиль без фракции → перечитываем профиль...');
                prof.loaded = false;
                setTimeout(function() {
                    globalState._profileReloadPending = false;
                    window._hassleLoadPlayerProfile(null);
                }, 500);
            }
        }
        return;
    }

    // 2) Профиля ещё нет → временно по скину (быстро), окончательно решит профиль.
    if (skinFaction) {
        if (config.currentFaction !== skinFaction) {
            config.currentFaction = skinFaction;
            config.factionSource = 'skin';
            debugLog(`Фракция (временно, по скину): ${skinFaction} (Skin ID: ${skinId})`);
            // Загружаем профиль при первом определении фракционного скина.
            // Именно здесь — сервер уже назначил скин, значит мы точно в игре
            // и MainMenu отдаст реальные данные (не mock).
            if (canLoad && !globalState._profileReloadPending) {
                debugLog('[Profile] Фракция определена → загружаем профиль...');
                // Помечаем спавн как обработанный — spawn-трекер дублировать не будет
                globalState._spawnProfileLoaded = true;
                setTimeout(function() {
                    window._hassleLoadPlayerProfile(null);
                }, 300);
            }
            // /c 60 теперь запускается только через кнопку «Отыгровка 27 мин» в Telegram
            debugLog('[ANIM] Фракционный скин определён; /c 60 не отправляем (используй Отыгровку в Telegram)');
        }
        return;
    }
    config.currentFaction = null;
    config.factionSource = null;
    debugLog(`Фракция не определена для Skin ID: ${skinId}`);
}
// Применяет новый скин: обновляет фракцию и режим тюрьмы. Дубли (hook + watch + поллинг) отсекаются сравнением.
function applySkinChange(currentSkin, source) {
    if (!config.trackSkinId) return;
    if (window._hassleReloading) return;
    if (currentSkin === null || currentSkin === undefined) return;
    if (currentSkin === config.accountInfo.skinId) return;
    config.accountInfo.skinId = currentSkin;
    debugLog(`Обнаружен новый Skin ID (${source || 'поллинг'}): ${currentSkin}`);
    updateFaction(); // Обновляем фракцию
    // Проверка скина заключённого
    if (Number(currentSkin) === 50) {
        startPrisonMode();
    } else if (globalState.inPrison) {
        globalState.inPrison = false;
        globalState.prisonTimeRequested = false;
        stopPrisonTimePolling();
        debugLog(`[PRISON] Скин сменился на ${currentSkin} — режим тюрьмы деактивирован`);
    }
}
function trackSkinId() {
    if (!config.trackSkinId) return;
    if (window._hassleReloading) return;
    // Поллинг теперь только страховка: основной путь — store.watch('player/skinId') (мгновенно)
    applySkinChange(getSkinIdFromStore(), 'поллинг');
    setTimeout(trackSkinId, config.skinCheckInterval);
}
// Перехват window.setPlayerSkinId для отслеживания изменений скина (хуком)
let originalSetPlayerSkinId = window.setPlayerSkinId; // Сохраняем оригинал, если он существует
window.setPlayerSkinId = function(skinId) {
    debugLog(`Перехвачен вызов setPlayerSkinId с Skin ID: ${skinId}`);
    // Сохраняем Skin ID
    config.accountInfo.skinId = skinId;
    updateFaction(); // Обновляем фракцию при изменении скина
    // Проверка скина заключённого (50 = тюремный скин)
    if (Number(skinId) === 50) {
        setTimeout(() => startPrisonMode(), 3000); // Небольшая задержка для стабилизации игры
    } else if (globalState.inPrison) {
        globalState.inPrison = false;
        globalState.prisonTimeRequested = false;
        stopPrisonTimePolling();
        debugLog(`[PRISON] Скин сменился на ${skinId} — режим тюрьмы деактивирован`);
    }
    // Вызываем оригинал, если он существует
    if (originalSetPlayerSkinId) {
        return originalSetPlayerSkinId.call(this, skinId);
    }
};
function trackPlayerId() {
    if (!config.trackPlayerId) return;
    if (window._hassleReloading) return;
    const currentId = getPlayerIdFromHUD();
    if (currentId && currentId !== config.lastPlayerId) {
        debugLog(`Обнаружен новый ID (HUD): ${currentId}`);
        config.lastPlayerId = currentId;
        updateDisplayName(); // Обновляем displayName при изменении ID
    }
    setTimeout(trackPlayerId, config.idCheckInterval);
}
function updateDisplayName() {
    const idPart = config.lastPlayerId ? `[${config.lastPlayerId}]` : '';
    displayName = `${config.accountInfo.nickname || 'User'}${idPart} [S${config.accountInfo.server || 'Не указан'}]`;
    debugLog(`Обновлён displayName: ${displayName}`);
}
function trackNicknameAndServer() {
    if (window._hassleReloading) return;

    // Пробуем получить store через MainMenu (в игре).
    // Повторяем каждые 900мс пока store не станет доступен.
    let store = _getVuexStore();

    if (!store) {
        // Молча повторяем — без debugLog чтобы не спамить консоль
        setTimeout(trackNicknameAndServer, 300);
        return;
    }

    // Читает текущие значения из store и применяет изменения
    function applyNicknameServer() {
        if (window._hassleReloading) return;
        let nickname, serverId;

        // Пробуем in-game геттеры (MainMenu, в игре)
        try {
            const n = store.getters["player/nickName"];
            const s = store.getters["player/serverId"];
            if (n && n !== "Name_Surname" && s !== undefined && s !== null && String(s) !== "-1") {
                nickname = n; serverId = s;
            }
        } catch (e) {}

        // Если не получили — пробуем геттеры экрана входа (Authorization)
        if (!nickname) {
            try {
                const n = store.getters["menu/nickName"];
                const s = store.getters["menu/selectedServer"];
                if (n && n !== "Имя_Фамилия" && s !== undefined && s !== null && String(s) !== "-1") {
                    nickname = n; serverId = s;
                }
            } catch (e) {}
        }

        if (!nickname || serverId === undefined || serverId === null) return;

        const nicknameStr = String(nickname);
        const serverStr   = String(serverId);
        const isFirstTime = !config.nicknameLogged;
        const changed     = config.accountInfo.nickname !== nicknameStr ||
                            config.accountInfo.server   !== serverStr;

        if (!isFirstTime && !changed) return;

        config.accountInfo.nickname = nicknameStr;
        config.accountInfo.server   = serverStr;

        if (isFirstTime) {
            // Первый вход
            config.nicknameLogged = true;
            config.botToken = accountToken;
            debugLog(`[NICK] Первый вход. botToken аккаунта #${window.ACCOUNT_NUMBER} установлен`);
            console.log(`nickname: ${nicknameStr}, Server: ${serverStr}`);
            updateDisplayName();
            uniqueId = `${nicknameStr}_${serverStr}`;
            sendWelcomeMessage();
            registerUser();
            // Скин читаем сразу (было: фиксированные 5 с) — дальше его ведёт store.watch, поллинг — страховка
            setTimeout(() => {
                const initialSkin = getSkinIdFromStore();
                if (initialSkin !== null) {
                    config.accountInfo.skinId = initialSkin;
                    debugLog(`Initial Skin ID after login: ${initialSkin}`);
                    updateFaction();
                    if (Number(initialSkin) === 50) startPrisonMode();
                }
                trackSkinId();
            }, 300);
        } else {
            // Ник или сервер изменились — обновляем без перезахода
            debugLog(`[NICK] Изменение: ${nicknameStr} [S${serverStr}]`);
            updateDisplayName();
            uniqueId = `${nicknameStr}_${serverStr}`;
            sendWelcomeMessage(true, true); // редактирует уже отправленное сообщение (меню не закрываем)
        }
    }

    // Первоначальный вызов — если данные уже есть в store
    applyNicknameServer();

    // Подписка через Vuex $store.watch — реагирует мгновенно без поллинга
    // Следим за обоими наборами геттеров: в игре (player/) и на экране входа (menu/)
    const watchGetter = (getterKey) => {
        try {
            store.watch(
                (state, getters) => getters[getterKey],
                (newVal) => {
                    if (__hassleStale()) return;
                    debugLog(`[NICK] ${getterKey} -> ${newVal}`);
                    applyNicknameServer();
                }
            );
        } catch(e) { debugLog(`[NICK] watch не удался для ${getterKey}: ${e.message}`); }
    };
    // Скин: мгновенная реакция на commit player/setSkin (не зависит от того, жив ли наш хук window.setPlayerSkinId)
    try {
        store.watch(
            (state, getters) => getters["player/skinId"],
            (newSkin) => { if (__hassleStale()) return; applySkinChange(newSkin, 'store.watch'); }
        );
    } catch(e) { debugLog(`[SKIN] watch не удался: ${e.message}`); }
    watchGetter("player/nickName");
    watchGetter("player/serverId");
    watchGetter("menu/nickName");
    watchGetter("menu/selectedServer");

    debugLog("[NICK] $store.watch активен — смена ника/сервера отслеживается реактивно");
}
// END PLAYER INFO MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: TELEGRAM API                                    ║
// ║  Описание: Все запросы к Telegram Bot API.               ║
// ║             Базовый: tgApi(method, payload, cb, err)     ║
// ║             sendToTelegram, editMessageText,             ║
// ║             deleteMessage, answerCallbackQuery,          ║
// ║             editMessageReplyMarkup, sendAdminSpamAlert   ║
// ║  Зависимости: config, debugLog, globalState,             ║
// ║               displayName, getNotificationReplyMarkup   ║
// ╚══════════════════════════════════════════════════════════╝
// START TELEGRAM API MODULE //
function createButton(text, command, style) {
    const btn = { text, callback_data: command };
    if (style) btn.style = style;
    return btn;
}
// Универсальная функция для всех запросов к Telegram Bot API
// FIX: обработка 429 Too Many Requests — повтор через retry_after секунд
function tgApi(method, payload, onSuccess, onError, _retryCount) {
    if (__hassleStale()) return; // старая копия после /reload — молчим (иначе сообщения двоятся)
    _retryCount = _retryCount || 0;
    // FIX: общий backoff — после 429 все запросы (кроме answerCallbackQuery) ждут вместе,
    // а не бьют по API каждый со своим таймером
    if (method !== 'answerCallbackQuery') {
        const _blockWait = (window._hassleTgBlockedUntil || 0) - Date.now();
        if (_blockWait > 0) {
            setTimeout(() => tgApi(method, payload, onSuccess, onError, _retryCount), _blockWait + 50);
            return;
        }
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.telegram.org/bot${config.botToken}/${method}`, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onload = function() {
        if (xhr.status === 200) {
            try {
                const data = JSON.parse(xhr.responseText);
                if (onSuccess) onSuccess(data);
                else debugLog(`tgApi ${method} OK`);
            } catch(e) { debugLog(`tgApi ${method} parse error: ${e.message}`); }
        } else if (xhr.status === 429 && _retryCount < 3) {
            // FIX: Telegram вернул "Too Many Requests" — ждём retry_after и повторяем
            let retryAfter = 5;
            try {
                const errData = JSON.parse(xhr.responseText);
                if (errData.parameters && errData.parameters.retry_after) {
                    retryAfter = errData.parameters.retry_after;
                }
            } catch(e) {}
            debugLog(`tgApi ${method} 429 — повтор через ${retryAfter}с (попытка ${_retryCount + 1}/3)`);
            window._hassleTgBlockedUntil = Math.max(window._hassleTgBlockedUntil || 0, Date.now() + retryAfter * 1000);
            setTimeout(() => tgApi(method, payload, onSuccess, onError, _retryCount + 1), retryAfter * 1000);
        } else {
            debugLog(`tgApi ${method} error: ${xhr.status} ${xhr.responseText}`);
            if (onError) onError(xhr.status, xhr.responseText);
        }
    };
    xhr.onerror = function() {
        debugLog(`tgApi ${method} network error`);
        if (onError) onError('network');
    };
    xhr.send(JSON.stringify(payload));
}
function deleteMessage(chatId, messageId) {
    tgApi('deleteMessage', { chat_id: chatId, message_id: messageId });
}

// ── CTL: «базовое» сообщение (текст + кнопки) — чтобы «Назад» из меню возвращал именно его ──
// Уведомление/карточка с кнопкой «Управление» запоминается в момент нажатия; пока человек ходит по меню
// (текст меню перезаписывает сообщение), «Назад» восстанавливает исходный текст и исходную клавиатуру.
// Хранилище на window — переживает /reload.
var _ctl = window.__hassleCtl = window.__hassleCtl || { snap: {}, dirty: {}, onMenuText: {} };
_ctl.onMenuText = _ctl.onMenuText || {};
_ctl.kb = _ctl.kb || {};   // последняя клавиатура, которую мы поставили на сообщение (JSON) — чтобы фоновое обновление welcome не закрывало открытое меню   // true — на уведомлении сейчас текст меню (его заменили при открытии «Управления»)
_ctl.restoring = false;
_ctl.cur = null;   // {chatId, messageId} — сообщение, с которого пришла текущая кнопка (на время синхронной обработки)
function _ctlKey(chatId, messageId) { return chatId + ':' + messageId; }
function _ctlIsWelcome(chatId, messageId) {
    try { const ids = window.__hassleWelcomeIds || {}; return ids[chatId] !== undefined && String(ids[chatId]) === String(messageId); } catch (e) { return false; }
}
// text + entities (как их отдаёт Telegram) → HTML для parse_mode=HTML
function _ctlTgToHtml(text, ents) {
    text = String(text == null ? '' : text);
    const esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    if (!ents || !ents.length) return esc(text);
    const tags = function (e) {
        switch (e.type) {
            case 'bold': return ['<b>', '</b>'];
            case 'italic': return ['<i>', '</i>'];
            case 'underline': return ['<u>', '</u>'];
            case 'strikethrough': return ['<s>', '</s>'];
            case 'code': return ['<code>', '</code>'];
            case 'pre': return ['<pre>', '</pre>'];
            case 'spoiler': return ['<tg-spoiler>', '</tg-spoiler>'];
            case 'blockquote': return ['<blockquote>', '</blockquote>'];
            case 'text_link': return ['<a href="' + esc(String(e.url || '')).replace(/"/g, '&quot;') + '">', '</a>'];
        }
        return null;
    };
    const sorted = ents.slice().sort(function (a, b) { return a.offset - b.offset || b.length - a.length; });
    const opens = {}, closes = {};
    sorted.forEach(function (e) {
        const t = tags(e);
        if (!t) return;
        (opens[e.offset] = opens[e.offset] || []).push(t[0]);
        (closes[e.offset + e.length] = closes[e.offset + e.length] || []).unshift(t[1]);   // внутренний тег закрывается первым
    });
    let out = '';
    for (let i = 0; i <= text.length; i++) {
        if (closes[i]) out += closes[i].join('');
        if (opens[i]) out += opens[i].join('');
        if (i < text.length) out += esc(text[i]);
    }
    return out;
}
// Вызывается при каждом нашем callback'е (Code.js / Code2.js)
function _ctlOnCallback(cq) {
    try {
        const m = cq && cq.message;
        if (!m || !m.chat) return;
        const chatId = m.chat.id, messageId = m.message_id, key = _ctlKey(chatId, messageId);
        _ctl.cur = { chatId: chatId, messageId: messageId };
        setTimeout(function () { _ctl.cur = null; }, 0);
        const rows = (m.reply_markup && m.reply_markup.inline_keyboard) || [];
        // «базовое» состояние — на клавиатуре есть «Управление» (уведомления, карточки, welcome)
        const isBase = rows.some(function (r) { return r.some(function (b) { return b && typeof b.callback_data === 'string' && b.callback_data.indexOf('show_controls_') === 0; }); });
        if (!isBase) return;
        _ctl.dirty[key] = false;
        _ctl.onMenuText[key] = false;   // кнопка нажата на исходном виде сообщения
        if (_ctlIsWelcome(chatId, messageId)) return;
        _ctl.snap[key] = {
            html: _ctlTgToHtml(m.text != null ? m.text : (m.caption || ''), m.entities || m.caption_entities),
            rows: rows.map(function (r) { return r.map(function (b) { return Object.assign({}, b); }); })
        };
        const keys = Object.keys(_ctl.snap);
        if (keys.length > 300) keys.slice(0, 100).forEach(function (k) { delete _ctl.snap[k]; delete _ctl.dirty[k]; });
    } catch (e) { try { debugLog('[CTL] ' + e.message); } catch (e2) {} }
}
// Базовая клавиатура: строки уведомления (Ответить/Пауза/Авторизация/Управление) обновляем свежими (статус паузы/автовхода),
// остальные строки (быстрые кнопки лицензий, «Ответ ▾» и т.п.) оставляем как были
function _ctlBaseMarkup(s) {
    let fresh = null;
    try { fresh = getNotificationReplyMarkup().inline_keyboard; } catch (e) {}
    const has = function (row, p) { return row.some(function (b) { return b && typeof b.callback_data === 'string' && b.callback_data.indexOf(p) === 0; }); };
    const out = s.rows.map(function (row) {
        if (fresh) {
            if (has(row, 'admin_reply_') && row.length === fresh[0].length) return fresh[0].slice();
            if ((has(row, 'pause_enter_') || has(row, 'pause_exit_')) && row.length === fresh[1].length) return fresh[1].slice();
            if (row.length === 1 && has(row, 'show_controls_')) return fresh[2].slice();
        }
        return row.map(function (b) { return Object.assign({}, b); });
    });
    return { inline_keyboard: out };
}
// Вернуть сообщение целиком (текст + кнопки) к исходному
function _ctlRestoreBase(chatId, messageId) {
    const key = _ctlKey(chatId, messageId), s = _ctl.snap[key];
    if (!s || _ctlIsWelcome(chatId, messageId)) return false;
    _ctl.restoring = true;
    try { editMessageText(chatId, messageId, s.html, _ctlBaseMarkup(s)); } finally { _ctl.restoring = false; }
    _ctl.dirty[key] = false;
    _ctl.onMenuText[key] = false;
    return true;
}
// Показать меню «Управление» / «Функции»: у сообщения текст меню (welcome-текст) — как при открытии «Управления».
// Если текст сейчас другой (исходное уведомление или текст другого подменю) — заменяем; иначе правим только кнопки.
function _ctlShowMenu(chatId, messageId, markup) {
    const key = _ctlKey(chatId, messageId), welcome = _ctlIsWelcome(chatId, messageId);
    if (_ctl.dirty[key] || (!welcome && !_ctl.onMenuText[key])) {
        _ctl.restoring = true;
        try { editMessageText(chatId, messageId, buildWelcomeText(), markup); } finally { _ctl.restoring = false; }
        _ctl.dirty[key] = false;
        if (!welcome) _ctl.onMenuText[key] = true;
        return;
    }
    editMessageReplyMarkup(chatId, messageId, markup);
}
// «Назад» из движений / других подменю → клавиатура исходного сообщения
function _ctlBackToBase(chatId, messageId) {
    const key = _ctlKey(chatId, messageId), s = _ctl.snap[key];
    if (s && (_ctl.dirty[key] || _ctl.onMenuText[key]) && _ctlRestoreBase(chatId, messageId)) return;   // текст меню → вернуть исходный текст
    if (s) { editMessageReplyMarkup(chatId, messageId, _ctlBaseMarkup(s)); return; }
    editMessageReplyMarkup(chatId, messageId, getNotificationReplyMarkup());
}
function _ctlRememberKb(chatId, messageId, replyMarkup) {
    try {
        _ctl.kb[_ctlKey(chatId, messageId)] = replyMarkup ? JSON.stringify(replyMarkup) : null;
        const ks = Object.keys(_ctl.kb);
        if (ks.length > 300) ks.slice(0, 100).forEach(function (k) { delete _ctl.kb[k]; });
    } catch (e) {}
}
function editMessageReplyMarkup(chatId, messageId, replyMarkup) {
    _ctlRememberKb(chatId, messageId, replyMarkup);
    tgApi('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: replyMarkup ? JSON.stringify(replyMarkup) : undefined });
}
function editMessageText(chatId, messageId, text, replyMarkup = null) {
    _ctlRememberKb(chatId, messageId, replyMarkup);
    if (!_ctl.restoring) _ctl.dirty[_ctlKey(chatId, messageId)] = true;   // текст сообщения перезаписан меню — «Назад» должен его вернуть
    tgApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup ? JSON.stringify(replyMarkup) : undefined
    }, () => debugLog(`Сообщение отредактировано в Telegram чате ${chatId}`),
    (status, responseText) => {
        if (status === 400) {
            // Проверяем тип ошибки — "not modified" это нормально, не требует нового сообщения
            let desc = '';
            try { desc = JSON.parse(responseText).description || ''; } catch(e) {}
            if (desc.includes('message is not modified')) {
                debugLog(`[EDIT] Контент не изменился — пропускаем (${chatId})`);
                return;
            }
            // Сообщение удалено или недоступно — сбрасываем ID, новый welcome создаст /list
            debugLog(`[EDIT] Сообщение ${messageId} не найдено в чате ${chatId} — сбрасываем ID`);
            if (globalState.welcomeMessageIds && globalState.welcomeMessageIds[chatId] === messageId) {
                delete globalState.welcomeMessageIds[chatId];
                if (globalState.welcomeSending) globalState.welcomeSending[chatId] = false;
            }
        }
    });
}
// FIX: каждый callback подтверждается ровно один раз и как можно раньше (см. checkTelegramCommands).
// Повторные вызовы из обработчиков — no-op. Ретраи отключены (_retryCount=3): поздний ответ бесполезен.
const _answeredCb = new Set();
function answerCallbackQuery(callbackQueryId) {
    if (!callbackQueryId || _answeredCb.has(callbackQueryId)) return;
    _answeredCb.add(callbackQueryId);
    if (_answeredCb.size > 300) _answeredCb.delete(_answeredCb.values().next().value);
    tgApi('answerCallbackQuery', { callback_query_id: callbackQueryId },
        () => debugLog(`Callback_query ${callbackQueryId} подтверждён`),
        (s) => debugLog(`Callback_query ${callbackQueryId} не подтверждён: ${s}`),
        3);
}
// Функция спам-пингов при обнаружении администратора.
// Основное сообщение с кнопками стоит на месте (editMessage).
// Короткие пинг-сообщения со звуком появляются и удаляются через 1.5 сек.
// Защита от двойного запуска: если уже идут пинги — сбрасываем и перезапускаем.
let _adminSpamActive = false;      // FIX: флаг активного цикла пингов
let _adminSpamCancel = false;      // FIX: сигнал отмены текущего цикла
function sendAdminSpamAlert(adminMsg) {
    // FIX: если цикл уже идёт — отменяем старый и запускаем новый с актуальным сообщением
    if (_adminSpamActive) {
        _adminSpamCancel = true;
        debugLog('[AdminSpam] Новый вызов — старый цикл отменён, перезапуск');
    }
    _adminSpamActive = true;
    _adminSpamCancel = false;

    const TOTAL_PINGS = 4;    // было 9 — меньше спама в чате, меньше API-вызовов
    const INTERVAL_MS = 1500; // FIX: ≥1 сообщения/сек на чат нельзя (лимит Telegram) — 1500 мс укладывается без 429
    const replyMarkup = getNotificationReplyMarkup();

    config.chatIds.forEach(chatId => {
        let pingCount = 0;
        let mainMessageId = null; // стабильное сообщение с кнопками — стоит на месте

        function buildMainText() {
            // FIX: счётчик пингов убран из карточки — карточка больше не редактируется,
            // иначе клавиатура перерисовывалась под пальцем и откатывала открытое подменю
            return `🚨 <b>Обнаружен администратор! (${displayName})</b>\n` +
                   `<code>${adminMsg.replace(/</g, '&lt;')}</code>`;
        }

        function sendPingNotification() {
            // Короткий пинг со звуком — появляется и удаляется через 1.5 сек
            // Только для уведомления, не мешает нажать кнопку в основном сообщении
            tgApi('sendMessage', {
                chat_id: chatId,
                text: `🔔 <b>АДМИН! ОТВЕТЬ! (${pingCount}/${TOTAL_PINGS})</b>`,
                parse_mode: 'HTML',
                disable_notification: false
            }, data => {
                if (!data || !data.result) return;
                const pid = data.result.message_id;
                setTimeout(() => deleteMessage(chatId, pid), 1500);
            });
        }

        function sendPing() {
            // FIX: если запущен новый цикл — прекращаем старый
            if (window._hassleReloading || _adminSpamCancel) {
                _adminSpamActive = false;
                return;
            }
            pingCount++;

            if (!mainMessageId) {
                // Первый раз — отправляем основное сообщение с кнопками
                tgApi('sendMessage', {
                    chat_id: chatId,
                    text: buildMainText(),
                    parse_mode: 'HTML',
                    disable_notification: false,
                    reply_markup: replyMarkup ? JSON.stringify(replyMarkup) : undefined
                }, data => {
                    if (_adminSpamCancel) { _adminSpamActive = false; return; }
                    mainMessageId = data.result.message_id;
                    if (pingCount < TOTAL_PINGS) setTimeout(sendPing, INTERVAL_MS);
                    else _adminSpamActive = false;
                }, () => {
                    debugLog(`[AdminSpam] Ошибка сети при первом пинге`);
                    if (pingCount < TOTAL_PINGS && !_adminSpamCancel) setTimeout(sendPing, INTERVAL_MS);
                    else _adminSpamActive = false;
                });
            } else {
                // FIX: карточку с кнопками больше НЕ редактируем (раньше editMessageText + reply_markup
                // каждые 1.2 с — кнопки не нажимались, подменю откатывалось). Только отдельные пинги.
                // Отдельный пинг со звуком — пропадёт сам
                sendPingNotification();

                if (pingCount < TOTAL_PINGS) setTimeout(sendPing, INTERVAL_MS);
                else _adminSpamActive = false; // FIX: сбрасываем флаг по завершении
            }
        }

        sendPing();
    });
}
function sendToTelegram(message, silent = false, replyMarkup = null, onMessageSent = null) {
    config.chatIds.forEach(chatId => {
        // FIX: у sendMessage не было обработчика ошибок — при сбое сети/5xx сообщение (например, от админа)
        // пропадало молча. Теперь один повтор через 2 с. 4xx (кроме 429, его ретраит tgApi) не повторяем.
        const payload = {
            chat_id: chatId,
            text: message,
            parse_mode: 'HTML',
            disable_notification: silent,
            reply_markup: replyMarkup ? JSON.stringify(replyMarkup) : undefined
        };
        const onOk = data => {
            debugLog(`Сообщение отправлено в Telegram чат ${chatId}`);
            if (!data || !data.result) return;
            const messageId = data.result.message_id;
            if (message.includes('+ PayDay |')) {
                globalState.lastPaydayMessageIds.push({ chatId, messageId });
            }
            if (typeof onMessageSent === 'function') onMessageSent(chatId, messageId);
        };
        tgApi('sendMessage', payload, onOk, (status) => {
            if (status === 'network' || (typeof status === 'number' && status >= 500)) {
                debugLog(`[SEND] сбой отправки (${status}) — повтор через 2с`);
                setTimeout(() => tgApi('sendMessage', payload, onOk, (s2) => {
                    console.warn(`[SEND] сообщение не доставлено в ${chatId}: ${s2}`);
                }), 2000);
            } else {
                console.warn(`[SEND] сообщение не доставлено в ${chatId}: ${status}`);
            }
        });
    });
}
// END TELEGRAM API MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: QUEUE (очередь на сервер — одна карточка)       ║
// ║  Первое сообщение со звуком, дальше оно редактируется,   ║
// ║  в конце удаляется и приходит один итог.                 ║
// ╚══════════════════════════════════════════════════════════╝
// START QUEUE MODULE //
const HBQ_EDIT_MS  = 15000;           // не чаще одной правки карточки в 15 с
const HBQ_POLL_MS  = 2000;            // как часто проверяем, прошли ли очередь
const HBQ_QUIET_MS = 5 * 60 * 1000;   // нет данных и окна Connect нет — очередь прервана

function hbQueuePos(text) {
    const m = text.match(/(\d+)\s*(?:-?[а-яё]{1,2}\s+)?в\s+очеред/i)
           || text.match(/очеред[^\d]{0,30}(\d+)/i)
           || text.match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
}
function hbQueueDur(ms) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин ${s % 60} с`;
}
function hbQueueText(q) {
    let out = `⏳ <b>Очередь на сервер (${displayName})</b>`;
    if (q.pos === null) return out + '\nСвободных мест нет, ждём.';
    out += `\nПозиция: <b>${q.pos}</b>`;
    const moved = q.startPos - q.pos;
    if (moved > 0) out += ` (было ${q.startPos})`;
    const waited = Date.now() - q.startedAt;
    if (moved > 0 && waited >= 60000) {
        out += `\nОсталось примерно ${Math.max(1, Math.round(q.pos * waited / moved / 60000))} мин`;
    }
    return out + `\nОбновлено в ${new Date().toLocaleTimeString('ru-RU')}`;
}
function hbQueueEdit(q) {
    const text = hbQueueText(q);
    q.editedAt = Date.now();
    q.shownPos = q.pos;
    Object.keys(q.msgs).forEach(chatId => {
        tgApi('editMessageText', { chat_id: chatId, message_id: q.msgs[chatId], text, parse_mode: 'HTML' },
            () => {},
            (status, body) => {
                // карточку удалили руками — не создаём новую, чтобы не спамить
                if (status === 400 && !/not modified/i.test(body || '')) delete q.msgs[chatId];
            });
    });
}
function hbQueueUpdate(text) {
    const pos = hbQueuePos(text);
    const now = Date.now();
    let q = window.__hbQueue;
    if (!q) {
        q = window.__hbQueue = { pos, startPos: pos, shownPos: pos, startedAt: now, seenAt: now, editedAt: now, msgs: {}, doneTicks: 0 };
        sendToTelegram(hbQueueText(q), false, null, (chatId, messageId) => {
            if (window.__hbQueue === q) q.msgs[chatId] = messageId;
            else deleteMessage(chatId, messageId);   // очередь кончилась раньше, чем пришёл ответ Telegram
        });
    } else {
        q.seenAt = now;
        q.doneTicks = 0;
        if (pos !== null) {
            if (q.startPos === null || pos > q.startPos) { q.startPos = pos; q.startedAt = now; } // новая очередь
            q.pos = pos;
        }
    }
    hbQueueWatch();
}
function hbQueueEnd(result) {
    const q = window.__hbQueue;
    if (!q) return;
    window.__hbQueue = null;
    clearInterval(window.__hbQueueTimer);
    window.__hbQueueTimer = null;
    Object.keys(q.msgs).forEach(chatId => deleteMessage(chatId, q.msgs[chatId]));
    if (result === 'off') return;   // сами отключились кнопкой — об этом уже есть сообщение
    const info = `Ждали ${hbQueueDur(Date.now() - q.startedAt)}` + (q.startPos !== null ? `, встали ${q.startPos}-м` : '');
    sendToTelegram(result === 'ok'
        ? `✅ <b>Очередь пройдена (${displayName})</b>\n${info}`
        : `❌ <b>Очередь прервана (${displayName})</b>\n${info}` + (q.pos !== null ? `, последняя позиция ${q.pos}` : ''),
        false, null);
}
function hbQueueWatch() {
    if (window.__hbQueueTimer) clearInterval(window.__hbQueueTimer);   // после /reload таймер ставится заново
    window.__hbQueueTimer = setInterval(() => {
        const q = window.__hbQueue;
        if (!q) { clearInterval(window.__hbQueueTimer); window.__hbQueueTimer = null; return; }
        if (window.__hbOffAt) return hbQueueEnd('off');
        const open = (n) => { try { return !!window.getInterfaceStatus(n); } catch (e) { return false; } };
        let inGame = false;
        try { inGame = !!window.App.$store.getters['player/isPlayerConnected']; } catch (e) {}
        const connect = open('Connect');
        const passed = !connect && (open('Authorization') || inGame) && Date.now() - q.seenAt > 4000;
        q.doneTicks = passed ? q.doneTicks + 1 : 0;
        if (q.doneTicks >= 2) return hbQueueEnd('ok');
        if (!connect && !passed && Date.now() - q.seenAt > HBQ_QUIET_MS) return hbQueueEnd('fail');
        if (q.pos !== q.shownPos && Date.now() - q.editedAt >= HBQ_EDIT_MS) hbQueueEdit(q);
    }, HBQ_POLL_MS);
}
if (window.__hbQueue) hbQueueWatch();
// END QUEUE MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: MOVEMENT (направление + тихие сообщения)        ║
// ║  1) Стик игры работает относительно КАМЕРЫ, а не         ║
// ║     персонажа. Угол «персонаж ↔ камера» берём из радара  ║
// ║     (событие UpdateRadar) и поворачиваем вектор стика.   ║
// ║  2) Шаги идут через очередь, стик удерживается как       ║
// ║     родной джойстик (Move каждые 100 мс), всегда         ║
// ║     отпускается, подписка на радар самовосстанавливается.║
// ║  3) Сообщения о движении — без звука; повторное в        ║
// ║     течение 30 сек удаляет предыдущее и шлёт новое.      ║
// ║  Зависимости: config, tgApi, deleteMessage,              ║
// ║               sendToTelegram, debugLog                   ║
// ╚══════════════════════════════════════════════════════════╝
// START MOVEMENT MODULE //
// ── Настройки ────────────────────────────────────────────────
const MOVE_RELATIVE_TO_CHARACTER = false; // false — «вперёд/назад/влево/вправо» считаются от КАМЕРЫ, как у родного стика: вперёд = «вверх по экрану», то есть от камеры.
                                          // true  — от ПЕРСОНАЖА (вперёд = туда, куда он смотрит): если камера смотрит ему в лицо, «вперёд» пойдёт на камеру.
const MOVE_ANGLE_SIGN = 1;                // если «вперёд/назад» верно, а «влево/вправо» зеркально (или наоборот) — поставь -1
const MOVE_STEP_MS = 500;                 // длительность одного шага
const MOVE_TICK_MS = 100;                 // как часто повторяем положение стика (родной джойстик игры шлёт Move каждые 100 мс)
const MOVE_QUEUE_MAX = 4;                 // сколько нажатий ждёт своей очереди (быстрые тапы не теряются и не обрывают друг друга)
const MOVE_ANCHOR_MS = 8000;              // пауза между нажатиями, после которой «вперёд» снова считается от текущего взгляда
const MOVE_ANCHOR_TOLERANCE_DEG = 40;     // персонаж развёрнут вручную дальше этого — серия нажатий начинается заново
const MOVE_RADAR_MAX_AGE_MS = 3000;       // данные радара старше — не используем (скрыт HUD / пауза)
const MOVE_ENSURE_CONTROLS = true;        // перед нажатием гарантируем, что экранный стик/кнопка зарегистрированы в движке (иначе при скрытом HUD нажатия молча теряются)
const MOVE_NOTICE_REPLACE_MS = 30000;     // повторное сообщение о движении в это окно заменяет предыдущее

// ── «Живой» стик ─────────────────────────────────────────────
// Родной джойстик игры (Hud.js): палец не бывает ровно на краю и не стоит неподвижно — значения аналоговые и
// плавают, Move уходит раз в ~100 мс (с естественным дрожанием таймера), у касания есть разгон, а между
// отдельными нажатиями есть пауза. Бот слал ровно (0,1) каждые 100.0 мс ровно 500 мс — это и выдавало.
const MOVE_HUMANIZE = true;               // false — как раньше: точные значения и точные интервалы
const MOVE_MAG_MIN = 0.82;                // минимальная «длина» отклонения стика за шаг (макс. 1.0); берётся случайно на каждый шаг
const MOVE_NOISE = 0.06;                  // амплитуда дрожания пальца (доля хода стика)
const MOVE_TIME_JITTER = 0.14;            // разброс длительности шага, ±доля (≈ ±70 мс при 500 мс)
const MOVE_TICK_JITTER_MS = 18;           // разброс интервала между Move, ± мс
const MOVE_FIRST_MOVE_MS = [15, 60];      // задержка между Start и первым Move (палец ещё не сдвинулся)
const MOVE_GAP_MS = [40, 180];            // пауза между подряд идущими шагами из очереди
function _mvRand(a, b) { return a + Math.random() * (b - a); }
function _mvGauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }   // ≈ колокол, в диапазоне −1…1
function _mvClamp1(x) { return x > 1 ? 1 : (x < -1 ? -1 : x); }

const _MV_STICK = '<Gamepad>/leftStick';

// ── Радар: arrow — поворот стрелки персонажа, map — поворот карты (= камера).
//    На экране стрелка смотрит на (arrow − map) градусов по часовой от «вверх».
var _mvRadar = window.__hassleMvRadar = window.__hassleMvRadar || { arrow: 0, map: 0, at: 0, hooked: false, engine: null };
// Один постоянный обработчик на всё окно: при /reload подписки не копятся
window.__hassleMvOnRadar = window.__hassleMvOnRadar || function (x, y, arrow, map) {
    var r = window.__hassleMvRadar;
    r.arrow = Number(arrow) || 0;
    r.map = Number(map) || 0;
    r.at = Date.now();
};
// Раньше подписка вешалась один раз и больше не проверялась: если движок игры пересоздавался
// (реконнект, перезагрузка интерфейса), события радара пропадали навсегда, данные «протухали»
// и стик молча переключался на направление от камеры. Теперь подписку проверяем и обновляем.
function _mvHookRadar(force) {
    try {
        var eng = window.engine;
        if (!eng || typeof eng.on !== 'function') return false;
        if (!force && _mvRadar.hooked && _mvRadar.engine === eng) return true;
        try {
            if (_mvRadar.engine && typeof _mvRadar.engine.off === 'function') {
                _mvRadar.engine.off('UpdateRadar', window.__hassleMvOnRadar);
            }
        } catch (e) {}
        eng.on('UpdateRadar', window.__hassleMvOnRadar);
        _mvRadar.engine = eng;
        _mvRadar.hooked = true;
        return true;
    } catch (e) { return false; }
}
_mvHookRadar(false);
setInterval(function () {
    var silentFor = Date.now() - (_mvRadar.at || 0);
    // нет подписки / движок сменился / радар молчит больше 8 с → переподписываемся (повторный вызов безвреден)
    if (!_mvHookRadar(false) || silentFor > 8000) _mvHookRadar(true);
}, 3000);

function _mvFreshRadar() {
    var r = window.__hassleMvRadar;
    return (r && r.at && Date.now() - r.at <= MOVE_RADAR_MAX_AGE_MS) ? r : null;
}

// ── Углы ─────────────────────────────────────────────────────
function _mvAngDiff(a, b) {   // наименьшая разница углов в градусах (0..180)
    var d = Math.abs(((a - b) % 360 + 540) % 360 - 180);
    return d;
}

// Якорь серии нажатий. После шага «вправо» персонаж поворачивается лицом вправо, и следующее «вправо»
// от нового взгляда уводило бы по кругу. Поэтому в серии берём взгляд с ПЕРВОГО нажатия.
// Якорь сбрасывается, если пауза долгая или персонажа развернули вручную (в сторону, где он не должен был оказаться).
var _mvAnchor = window.__hassleMvAnchor = window.__hassleMvAnchor || { heading: 0, off: 0, at: 0 };
function _mvResolveHeading(r, off) {
    var now = Date.now(), a = _mvAnchor, cur = r.arrow;
    var keep = MOVE_ANCHOR_MS > 0 && a.at && (now - a.at) < MOVE_ANCHOR_MS;
    if (keep) {
        // допустимые курсы: исходный, исходный±смещение прошлого шага (знак — на случай зеркальной радарной системы)
        var ok = _mvAngDiff(cur, a.heading) <= MOVE_ANCHOR_TOLERANCE_DEG
              || _mvAngDiff(cur, a.heading + a.off) <= MOVE_ANCHOR_TOLERANCE_DEG
              || _mvAngDiff(cur, a.heading - a.off) <= MOVE_ANCHOR_TOLERANCE_DEG;
        if (!ok) keep = false;
    }
    if (!keep) a.heading = cur;
    a.off = off;
    a.at = now;
    return a.heading;
}

// lx — вправо (+) / влево (−), ly — вперёд (+) / назад (−) относительно ПЕРСОНАЖА → вектор стика относительно камеры.
// heading — курс (мировой угол), от которого считаем; камеру берём ТЕКУЩУЮ на каждом тике — так шаг идёт в одну
// сторону мира, даже если камера по ходу чуть повернулась.
function _mvVector(lx, ly, heading) {
    if (heading === null) return [lx, ly];
    var r = window.__hassleMvRadar;
    var deg = (heading - r.map) * MOVE_ANGLE_SIGN;
    var th = deg * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
    return [lx * c + ly * sn, -lx * sn + ly * c];
}

// ── Удержание органов управления ─────────────────────────────
// Всё, что сейчас «нажато» этой или прошлой копией скрипта: path → { kind, tick, timer }.
// Отпускание идёт на window.setTimeout (а не на обёрнутом в Code.js setTimeout): обёртка молча
// отменяет таймеры устаревшей копии после /reload, и стик/кнопка оставались бы зажатыми.
var _mvHeld = window.__hassleMvHeld = window.__hassleMvHeld || {};

function _mvCreate(path, kind) {
    if (!MOVE_ENSURE_CONTROLS) return;
    try {
        if (kind === 'stick') { if (typeof window.onScreenJoystickCreate === 'function') window.onScreenJoystickCreate(path); }
        else if (typeof window.onScreenButtonCreate === 'function') window.onScreenButtonCreate(path);
    } catch (e) {}
}
function _mvRemove(path) {
    if (!MOVE_ENSURE_CONTROLS) return;
    try { if (typeof window.onScreenControlRemove === 'function') window.onScreenControlRemove(path); } catch (e) {}
}
function _mvRelease(path) {
    var h = _mvHeld[path];
    if (!h) return;
    delete _mvHeld[path];
    if (h.tick) { window.clearInterval(h.tick); window.clearTimeout(h.tick); }
    if (h.timer) window.clearTimeout(h.timer);
    try { if (h.kind === 'stick') window.onScreenControlTouchMove(path, 0, 0); } catch (e) {}
    try { window.onScreenControlTouchEnd(path); } catch (e) {}
    _mvRemove(path);
}
function _mvReleaseAll() {
    Object.keys(_mvHeld).forEach(_mvRelease);
}
_mvReleaseAll();   // новая копия скрипта: отпускаем всё, что могла оставить прошлая

function _mvCheckApi() {
    if (typeof window.onScreenControlTouchStart !== 'function' ||
        typeof window.onScreenControlTouchMove !== 'function' ||
        typeof window.onScreenControlTouchEnd !== 'function') {
        throw new Error('экранные контролы недоступны (window.onScreenControl* не найдены)');
    }
    var app = window.App || {};
    if (app.developmentMode) throw new Error('клиент в developmentMode — события управления не отправляются');
    if (app.engine === 'legacy') throw new Error('движок legacy — экранные контролы не работают');
}

// Кнопка (прыжок, удар, присесть): нажатие продлевается, если её нажали повторно, — второе нажатие
// больше не обрывает первое раньше времени и не шлёт лишний Start.
function _mvKeyTap(path, ms) {
    _mvCheckApi();
    var h = _mvHeld[path];
    if (h) {
        if (h.timer) window.clearTimeout(h.timer);
    } else {
        _mvCreate(path, 'button');
        window.onScreenControlTouchStart(path);
        h = _mvHeld[path] = { kind: 'button', tick: null, timer: null };
    }
    h.timer = window.setTimeout(function () { _mvRelease(path); }, ms || 100);
}

// ── Состояние «сидит / стоит» ────────────────────────────────
// В клиенте нет ни события, ни поля с состоянием приседа: Crouch — нативная способность Unity (старт и стоп
// по нажатию <Keyboard>/c, т.е. переключатель), JS её не видит. Раньше config.isSitting менялся только
// когда присел САМ бот → присел руками (двойной тап по джойстику в Hud.js), встал сам, респавн — и
// inline-кнопка «Сесть/Встать» врала и не обновлялась.
// Теперь каждое нажатие C (и наше, и родное из Hud.js) проходит через window.onScreenControlTouchStart —
// ставим на неё обёртку и переворачиваем флаг на каждом Start; кнопка в Telegram перерисовывается сразу.
var _MV_CROUCH = '<Keyboard>/c';
var MOVE_MENU_TTL_MS = 15 * 60 * 1000;    // сколько после последней отрисовки меню движения «живо» и перерисовывается само
var _mvSit = window.__hassleMvSit = window.__hassleMvSit || { menus: {} };   // chatId:messageId → { chatId, messageId, isNotif, at }

function _mvTrackMenu(chatId, messageId, isNotif) {
    _mvSit.menus[_ctlKey(chatId, messageId)] = { chatId: chatId, messageId: messageId, isNotif: !!isNotif, at: Date.now() };
    var keys = Object.keys(_mvSit.menus);
    if (keys.length > 30) keys.sort(function (a, b) { return _mvSit.menus[a].at - _mvSit.menus[b].at; })
        .slice(0, keys.length - 30).forEach(function (k) { delete _mvSit.menus[k]; });
}
function _mvUntrackMenu(chatId, messageId) { delete _mvSit.menus[_ctlKey(chatId, messageId)]; }

// Перерисовать открытые меню движения (кроме сообщения, на которое сейчас нажали — его перерисует сам обработчик)
function _mvRefreshSitMenus() {
    var cur = _ctl.cur, now = Date.now();
    Object.keys(_mvSit.menus).forEach(function (k) {
        var m = _mvSit.menus[k];
        if (!m) return;
        if (now - m.at > MOVE_MENU_TTL_MS) { delete _mvSit.menus[k]; return; }
        if (cur && String(cur.chatId) === String(m.chatId) && String(cur.messageId) === String(m.messageId)) return;
        try { showMovementControlsMenu(m.chatId, m.messageId, m.isNotif); } catch (e) { debugLog('[MOVE] обновление меню: ' + (e && e.message)); }
    });
}
function _mvSetSitting(v) {
    v = !!v;
    if (config.isSitting === v) return;
    config.isSitting = v;
    debugLog('[MOVE] присед: ' + (v ? 'сидит' : 'стоит'));
    _mvRefreshSitMenus();
}

// Постоянный обработчик на window: обёртка (она переживает /reload) всегда зовёт актуальную копию скрипта
window.__hassleMvOnCrouch = function () { _mvSetSitting(!config.isSitting); };
function _mvCrouchHooked() {
    return typeof window.onScreenControlTouchStart === 'function' && !!window.onScreenControlTouchStart.__hassleCrouchHook;
}
function _mvEnsureCrouchHook() {
    try {
        var cur = window.onScreenControlTouchStart;
        if (typeof cur !== 'function' || cur.__hassleCrouchHook) return _mvCrouchHooked();
        var wrapped = function (path) {
            if (path === _MV_CROUCH) { try { if (typeof window.__hassleMvOnCrouch === 'function') window.__hassleMvOnCrouch(); } catch (e) {} }
            return cur.apply(this, arguments);
        };
        wrapped.__hassleCrouchHook = true;
        window.onScreenControlTouchStart = wrapped;
        if (window.onScreenControlTouchStart !== wrapped) debugLog('[MOVE] хук приседа не встал: window.onScreenControlTouchStart только для чтения');
    } catch (e) { debugLog('[MOVE] хук приседа не встал: ' + (e && e.message)); }
    return _mvCrouchHooked();
}
// Нажать «присесть/встать» (переключатель). С хуком флаг переворачивается по факту нажатия;
// без хука (функция недоступна) — как раньше, по желаемому состоянию want.
function _mvToggleCrouch(want) {
    var hooked = _mvEnsureCrouchHook();
    _mvKeyTap(_MV_CROUCH, 500);   // бросает исключение, если экранные контролы недоступны
    if (!hooked) _mvSetSitting(typeof want === 'boolean' ? want : !config.isSitting);
}
_mvEnsureCrouchHook();
setInterval(_mvEnsureCrouchHook, 5000);   // движок мог переопределить функцию (HUD перемонтирован) — ставим заново

// ── Шаги стиком (очередь) ────────────────────────────────────
var _mvQueue = [];
var _mvBusy = false;

function _mvStep(step, done) {
    var r = _mvFreshRadar();
    var useRadar = MOVE_RELATIVE_TO_CHARACTER && !!r;
    var heading = null;
    if (useRadar) {
        var off = Math.atan2(step.lx, step.ly) * 180 / Math.PI;   // вправо = +90, назад = 180, влево = −90
        heading = _mvResolveHeading(r, off);
    }
    _mvCreate(_MV_STICK, 'stick');
    window.onScreenControlTouchStart(_MV_STICK);
    var h = _mvHeld[_MV_STICK] = { kind: 'stick', tick: null, timer: null };
    var hum = MOVE_HUMANIZE;
    var n = 0;
    var baseMag = hum ? _mvRand(MOVE_MAG_MIN, 1) : 1;      // палец не на самом краю
    var wx = 0, wy = 0;                                     // дрожание пальца (сглаженное)
    var total = hum ? Math.max(180, Math.round(step.ms * (1 + _mvGauss() * MOVE_TIME_JITTER))) : step.ms;
    var send = function () {
        var v = _mvVector(step.lx, step.ly, heading);
        if (hum) {
            wx = wx * 0.6 + _mvGauss() * MOVE_NOISE;
            wy = wy * 0.6 + _mvGauss() * MOVE_NOISE;
            var k = baseMag * Math.min(1, 0.55 + 0.25 * n);  // разгон: ~55% → 80% → 100%
            v = [_mvClamp1(v[0] * k + wx), _mvClamp1(v[1] * k + wy)];
        }
        window.onScreenControlTouchMove(_MV_STICK, v[0], v[1]);
        if (n++ === 0) {
            debugLog('[MOVE] ' + (useRadar
                ? 'курс=' + heading.toFixed(1) + ' камера=' + window.__hassleMvRadar.map.toFixed(1) + ' стик (' + step.lx + ',' + step.ly + ') → (' + v[0].toFixed(2) + ',' + v[1].toFixed(2) + ')'
                : (MOVE_RELATIVE_TO_CHARACTER ? 'радар недоступен — направление от камеры' : 'направление от камеры') + ', стик (' + v[0].toFixed(2) + ',' + v[1].toFixed(2) + ')')
                + (hum ? ' шаг ' + total + ' мс' : ''));
        }
    };
    // Родной джойстик шлёт Move каждые ~100 мс, пока палец двигается. Цепочка таймаутов (а не setInterval)
    // даёт естественный разброс интервалов; проверка h не даёт Move уйти после отпускания.
    var tickLoop = function () {
        if (_mvHeld[_MV_STICK] !== h) return;
        send();
        h.tick = window.setTimeout(tickLoop, hum ? MOVE_TICK_MS + _mvRand(-MOVE_TICK_JITTER_MS, MOVE_TICK_JITTER_MS) : MOVE_TICK_MS);
    };
    if (hum) h.tick = window.setTimeout(tickLoop, _mvRand(MOVE_FIRST_MOVE_MS[0], MOVE_FIRST_MOVE_MS[1]));
    else tickLoop();
    h.timer = window.setTimeout(function () {
        _mvRelease(_MV_STICK);
        _mvAnchor.at = Date.now();   // «пауза между нажатиями» считается от конца шага
        if (hum) window.setTimeout(done, _mvRand(MOVE_GAP_MS[0], MOVE_GAP_MS[1]));   // палец отрывается не мгновенно
        else done();
    }, total);
}

function _mvPump() {
    if (_mvBusy) return;
    var s = _mvQueue.shift();
    if (!s) return;
    _mvBusy = true;
    try {
        _mvStep(s, function () { _mvBusy = false; _mvPump(); });
    } catch (e) {
        _mvRelease(_MV_STICK);
        _mvBusy = false;
        debugLog('[MOVE] ошибка шага: ' + (e && e.message));
        _mvPump();
    }
}

// Один шаг. Возвращает true, если нажатие принято (false — очередь переполнена).
// Бросает исключение, если экранные контролы недоступны (обработчики кнопок покажут его в Telegram).
function _mvGo(lx, ly, ms) {
    _mvCheckApi();
    window.__hassleMvLastFresh = !MOVE_RELATIVE_TO_CHARACTER || !!_mvFreshRadar();
    if (_mvQueue.length >= MOVE_QUEUE_MAX) {
        debugLog('[MOVE] очередь переполнена — нажатие пропущено');
        return false;
    }
    _mvQueue.push({ lx: lx, ly: ly, ms: ms || MOVE_STEP_MS });
    _mvPump();
    return true;
}

// Сообщение о движении: без звука, предыдущее (если ушло меньше 30 сек назад) удаляется
var _mvNotes = window.__hassleMvNotes = window.__hassleMvNotes || {};   // chatId → { id, at, dead }
function sendMovementNotice(text) {
    if (window.__hassleMvLastFresh === false && /Движение/.test(text)) {
        text += '\n⚠️ <i>радар не отвечает — направление считалось от камеры</i>';
    }
    var now = Date.now();
    config.chatIds.forEach(function (chatId) {
        var prev = _mvNotes[chatId];
        if (prev && now - prev.at < MOVE_NOTICE_REPLACE_MS) {
            if (prev.id) deleteMessage(chatId, prev.id);
            else prev.dead = true;   // предыдущее ещё отправляется — удалим, как только Telegram вернёт его id
        }
        _mvNotes[chatId] = { id: null, at: now, dead: false };
    });
    var entries = {};
    config.chatIds.forEach(function (chatId) { entries[chatId] = _mvNotes[chatId]; });
    sendToTelegram(text, true, null, function (chatId, messageId) {
        var e = entries[chatId];
        if (!e) return;
        if (e.dead) { deleteMessage(chatId, messageId); return; }
        e.id = messageId;
    });
}
// END MOVEMENT MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: WELCOME MESSAGE                                 ║
// ║  Описание: Отправка/обновление приветственного           ║
// ║             сообщения при входе в игру                   ║
// ║  Зависимости: config, globalState, displayName,          ║
// ║               uniqueId, sendToTelegram,                  ║
// ║               editMessageText, createButton              ║
// ╚══════════════════════════════════════════════════════════╝
// START WELCOME MESSAGE MODULE //

// ── Читает полный объект info из HUD-компонента ──────────────
// (health, armour, hunger, wanted, weapon, ammoInClip, totalAmmo, breath)
function getHudInfoFull() {
    try {
        const hud = window.interface('Hud');
        if (hud && hud.info) return hud.info;
    } catch(e) {}
    return null;
}

// ── Строит блок «Информация об аккаунте» для встраивания в welcome-сообщение ──
// Показывает полный блок только когда фракция определена и профиль загружен.
// До этого момента выводит единственную строку «Информация об аккаунте ещё не загружена».
function buildWelcomeAccountInfo() {
    try {
        const p = config.accountInfo.profile;

        // Если профиль ещё не готов (фракция не обязательна)
        if (!p || !p.loaded) {
            // Скин и фракция уже определены — показываем частичные данные
            if (config.currentFaction && config.accountInfo.skinId) {
                const fLabel = getFactionLabel(config.currentFaction);
                const nick   = config.accountInfo.nickname || '—';
                const srv    = config.accountInfo.server   || '?';
                const skin   = config.accountInfo.skinId;
                const retryNum = globalState.profileRetry || 0;
                const retryTip = retryNum > 0
                    ? `\n🔄 <i>Повтор загрузки (попытка ${retryNum}/${globalState.profileRetryMax || 3})...</i>`
                    : `\n⏳ <i>Данные профиля загружаются...</i>`;
                return `\n\n📊 <b>Информация об аккаунте:</b>\n` +
                       `👤 <b>Ник:</b> ${nick}  |  <b>Сервер:</b> S${srv}\n` +
                       `🎭 <b>Скин:</b> ${skin}  [${fLabel}]` +
                       retryTip;
            }

            return `\n\n📊 <i>Информация об аккаунте ещё не загружена</i>`;
        }

        const pos = getPlayerPositionFromStore();
        const nick = config.accountInfo.nickname || 'Unknown';
        const server = config.accountInfo.server || '?';
        const skinId = (config.accountInfo.skinId !== null && config.accountInfo.skinId !== undefined)
            ? config.accountInfo.skinId : '❓';
        const factionLabel = config.currentFaction ? `[${getFactionLabel(config.currentFaction)}]` : '';

        // Данные часов / VIP / donate из Vuex store
        // Уровень убран отсюда — он уже есть в блоке Прогресс с полным XP-баром
        let passedHours = '❓', vipLine = '', donateVal = null;
        try {
            const _s = window.App && window.App.$store;
            if (_s) {
                const hr = _s.getters['player/passedHours'];
                const vp = _s.getters['player/vip'];
                const dn = _s.getters['player/donate'];
                if (hr !== undefined && hr !== null) passedHours = hr;
                const vipMap = { 0: '', 1: '🥈 Silver VIP', 2: '🥇 Gold VIP', 3: '💎 Platinum VIP' };
                if (vp && vp > 0) vipLine = `\n🎖 <b>VIP:</b> ${vipMap[vp] || 'VIP'}`;
                if (dn !== undefined && dn !== null && dn > 0) donateVal = dn;
            }
        } catch (e) { debugLog('[ACINFO] store err: ' + e.message); }

        const posStr = pos
            ? `x=${Math.round(pos.x)} y=${Math.round(pos.y)} z=${Math.round(pos.z ?? 0)} угол=${Math.round(pos.angle ?? 0)}° interior=${isInInterior(pos) ? 'В интерьере' : 'Не в интерьере'}`
            : '❓ Позиция недоступна';

        // Нал и банк — приоритет live store
        const _lm = (function() { try { return getPlayerMoneyFromStore(); } catch(e) { return null; } })();
        const pCash = (_lm && _lm.money !== null) ? `${fmtMoney(_lm.money)} ₽` : (p.cash !== null ? `${fmtMoney(p.cash)} ₽` : '—');
        const pBank = (_lm && _lm.bankMoney !== null) ? `${fmtMoney(_lm.bankMoney)} ₽` : (p.bank !== null ? `${fmtMoney(p.bank)} ₽` : '—');

        const _vipNamesMap = { silver: '🥈 Silver VIP', gold: '🥇 Gold VIP', platinum: '💎 Platinum VIP' };
        const sub = (p.subscribe && _vipNamesMap[p.subscribe]) ? _vipNamesMap[p.subscribe] : '—';
        const lawLevelStr = p.lawLevel !== null ? String(p.lawLevel) : '—';
        const phone = p.phone !== null ? String(p.phone) : '—';
        const simB = p.simBalance !== null ? `${fmtMoney(p.simBalance)} ₽` : '—';
        const lvlBar = (p.xpCurrent !== null && p.xpTarget) ? ` (${p.xpCurrent}/${p.xpTarget} XP)` : '';

        // ── Заголовок ─────────────────────────────────────────────
        let block = `\n\n📊 <b>Информация об аккаунте:</b>\n`;
        block += `👤 <b>Ник:</b> ${nick}  |  <b>Сервер:</b> S${server}\n`;
        block += `🎭 <b>Скин:</b> ${skinId}  ${factionLabel}${vipLine}\n`;

        // ── Фракция / Звание ──────────────────────────────────────
        block += `\n🏛 <b>Фракция / Звание:</b>\n`;
        block += `├ Фракция: ${p.orgTitle || '—'}\n`;
        block += `├ Звание: ${p.rank || '—'}${p.rankNum !== null ? ` (#${p.rankNum})` : ''}\n`;
        block += `└ Статус: ${p.status || '—'}\n`;

        // ── Прогресс (уровень + XP здесь — полная версия; часы тоже перенесены сюда) ──
        block += `\n📈 <b>Прогресс:</b>\n`;
        block += `├ Уровень: ${p.level !== null ? p.level : '—'}${lvlBar}\n`;
        block += `├ Часов в игре: ${passedHours}\n`;
        block += `├ Выносливость: ${p.stamina !== null ? p.stamina + '%' : '—'}\n`;
        block += `└ Сила: ${p.strength !== null ? p.strength + '%' : '—'}\n`;

        // ── Финансы ───────────────────────────────────────────────
        block += `\n💰 <b>Финансы:</b>\n`;
        block += `├ Нал: ${pCash}\n`;
        block += `├ Банк: ${pBank}\n`;
        if (config.lastSalaryInfo && config.lastSalaryInfo.salary) {
            const _ls = config.lastSalaryInfo;
            const _timeStr = _ls.time ? ` (${_ls.time})` : '';
            const _salStr = _ls.balance
                ? `${_ls.salary} ₽  |  Банк: ${_ls.balance} ₽${_timeStr}`
                : `${_ls.salary} ₽${_timeStr}`;
            block += `├ 💼 Последняя з/п: ${_salStr}\n`;
        }
        if (donateVal !== null) block += `├ 💎 Donate: ${fmtMoney(donateVal)} ₽\n`;
        block += `├ Телефон: ${phone}\n`;
        block += `├ Баланс SIM: ${simB}\n`;
        block += `├ VIP: ${sub}\n`;
        block += `└ Законопослушность: ${lawLevelStr}\n`;

        // ── Имущество ─────────────────────────────────────────────
        block += `\n🏠 <b>Имущество:</b>\n`;
        const _propList = p.propertiesDetail || [];
        if (_propList.length > 0) {
            _propList.forEach((pr, idx) => {
                const isLast = idx === _propList.length - 1;
                const prefix = isLast ? '└' : '├';
                const typeLabel = pr.isApartment ? 'Квартира' : pr.name;
                const dDays = pr.days;
                const daysStr = dDays ? `${dDays.current}/${dDays.max} дн.` : '—';
                const dangerIcon = dDays && dDays.isDanger ? ' ⚠️' : '';
                block += `${prefix} ${typeLabel}: оплачен ${daysStr}${dangerIcon}\n`;
            });
            block += `Итого: Домов ${p.housesCount || 0}  Бизнесов ${p.bizCount || 0}  Машин ${p.carsCount || 0}`;
        } else {
            block += `├ Домов: ${p.housesCount || 0}\n`;
            block += `├ Бизнесов: ${p.bizCount || 0}\n`;
            block += `└ Машин: ${p.carsCount || 0}`;
        }

        // ── Баффы / Дебаффы / Работы ──────────────────────────────
        const buffsLine = (p.buffs && p.buffs.length)
            ? p.buffs.filter(b => !b.debuff).map(b => b.text).join(', ') || '—' : '—';
        const debuffsLine = (p.buffs && p.buffs.length)
            ? p.buffs.filter(b => b.debuff).map(b => b.text).join(', ') || '—' : '—';
        const jobsLine = (p.jobs && p.jobs.length)
            ? p.jobs.map(j => `${j.title} (ур.${j.lvl})`).join(', ') : '—';

        block += `\n\n⚡ <b>Баффы:</b> ${buffsLine}\n`;
        block += `💀 <b>Дебаффы:</b> ${debuffsLine}\n`;
        block += `💼 <b>Работы:</b> ${jobsLine}`;

        // ── Live HUD: состояние персонажа ─────────────────────────
        const hInfo = getHudInfoFull();
        if (hInfo) {
            const hp     = hInfo.health  !== undefined ? Math.round(hInfo.health)  + '%' : '❓';
            const armour = hInfo.armour  !== undefined ? Math.round(hInfo.armour)  + '%' : '—';
            const hunger = hInfo.hunger  !== undefined ? Math.round(hInfo.hunger)  + '%' : '—';
            const wantedCount = hInfo.wanted !== undefined ? hInfo.wanted : null;
            const wantedStr   = wantedCount !== null
                ? (wantedCount > 0 ? '⭐'.repeat(wantedCount) : 'Нет') : '—';

            block += `\n\n❤️ <b>Состояние персонажа:</b>\n`;
            block += `├ HP: ${hp}  |  🛡 Броня: ${armour}\n`;
            block += `├ 🍖 Голод: ${hunger}  |  🚨 Розыск: ${wantedStr}\n`;

            if (hInfo.breath !== undefined && hInfo.breath < 99) {
                block += `├ 🌊 Дыхание: ${hInfo.breath}%\n`;
            }

            if (hInfo.weapon) {
                const wName = String(hInfo.weapon).split('/').pop().replace(/\.\w+$/, '');
                const clip  = hInfo.ammoInClip !== undefined ? hInfo.ammoInClip  : '—';
                const total = hInfo.totalAmmo  !== undefined ? hInfo.totalAmmo   : '—';
                block += `└ 🔫 Оружие: ${wName}  (${clip} / ${total})\n`;
            }
        }

        // ── Позиция ───────────────────────────────────────────────
        block += `\n📍 <b>Позиция:</b>\n<code>${posStr}</code>`;

        // ── Время онлайна / Тюрьма ───────────────────────────────
        if (globalState.sessionStartTime) {
            const onlineSec = Math.floor((Date.now() - globalState.sessionStartTime) / 1000);
            const hh  = Math.floor(onlineSec / 3600);
            const mm  = Math.floor((onlineSec % 3600) / 60);
            const ss  = onlineSec % 60;
            const pad = n => String(n).padStart(2, '0');
            block += `\n⏰ <b>Онлайн:</b> ${hh}ч ${pad(mm)}м ${pad(ss)}с`;
        }
        if (globalState.inPrison) {
            block += `\n🔒 <b>Тюрьма: АКТИВНА</b>`;
        }

        // ── AFK цикл (только если активен) ───────────────────────
        if (config.afkCycle && config.afkCycle.active) {
            const afkMins = Math.floor(config.afkCycle.totalPlayTime / 60000);
            const afkSal  = fmtMoney(config.afkCycle.totalSalary || 0);
            const modeNames = { fixed: '5/5 мин', random: 'Рандом', none: 'Без паузы' };
            const modeLabel = modeNames[config.afkCycle.mode] || config.afkCycle.mode;
            block += `\n\n🔄 <b>AFK цикл активен</b>  [${modeLabel}]\n`;
            block += `└ Наиграно: ${afkMins} мин  |  Накоплено: ${afkSal} ₽`;
        }

        return block;
    } catch (e) {
        return `\n\n❌ <i>Ошибка получения инфо: ${e.message}</i>`;
    }
}

// ── Строит полный текст приветственного сообщения ──
function buildWelcomeText() {
    const _ci  = window.CODE_COMMIT_INFO;
    const _ci2 = window.CODE2_COMMIT_INFO;

    let _versionLine = '';
    if (_ci)  _versionLine += `\n  <i>Code: ${_ci.date} — ${_ci.msg}</i>`;
    if (_ci2) _versionLine += `\n  <i>Code2: ${_ci2.date} — ${_ci2.msg}</i>`;
    const playerIdDisplay = config.lastPlayerId ? ` (ID: ${config.lastPlayerId})` : '';

    let text = `🟢 <b>${BOT_NAME}</b>${_versionLine}\n` +
        `Ник: ${config.accountInfo.nickname || '...'}${playerIdDisplay}\n` +
        `Сервер: ${config.accountInfo.server || 'Не указан'}`;

    // Блок инфо об аккаунте (всегда если ник известен)
    if (config.accountInfo.nickname) {
        text += buildWelcomeAccountInfo();
    }

    // Блок настроек (только если пользователь раскрыл)
    if (globalState.welcomeShowSettings) {
        text += `\n\n🔔 <b>Текущие настройки уведомлений:</b>\n` +
            `├ Уведомления PayDay: ${config.paydayNotifications ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `├ Уведомления от сотрудников: ${config.govMessagesEnabled ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `├ Уведомления рации (все): ${config.radioOfficialNotifications ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `├ Рация — важные (строй/место/ID): ${config.radioImportantFilter ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `├ Уведомления выговоры: ${config.warningNotifications ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `├ Отслеживание местоположения: ${config.trackLocationRequests ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `└ Автоответ КАЧ/ЗП: ${config.kacAutoReply ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}`;
    }

    return text;
}

// ── Строит inline-клавиатуру приветственного сообщения ──
function buildWelcomeKeyboard() {
    return {
        inline_keyboard: [
            [createButton('⚙️ Управление', `show_controls_${uniqueId}`)],
            [
                createButton('💰 Инфо об аккаунте', `local_account_info_${uniqueId}`),
                createButton('🔔 Настройки уведомлений', `show_notif_menu_${uniqueId}`)
            ]
        ]
    };
}

// keepMenu=true — фоновое обновление (профиль, версии, выговоры, смена ника): если на welcome сейчас открыто меню
// («Управление», «Функции»…), обновляем только текст и оставляем клавиатуру; если текст перекрыт подменю — не трогаем вообще.
// Без keepMenu (переключили настройку и т.п.) welcome по-прежнему возвращается к базовой клавиатуре.
function sendWelcomeMessage(editOnly = false, keepMenu = false) {
    if (!config.accountInfo.nickname) {
        debugLog('Ник не определен, откладываем отправку приветственного сообщения');
        return;
    }

    const message = buildWelcomeText();
    const replyMarkup = buildWelcomeKeyboard();

    // Хранилище ID приветственного сообщения отдельно по каждому чату
    if (!globalState.welcomeMessageIds) globalState.welcomeMessageIds = (window.__hassleWelcomeIds = window.__hassleWelcomeIds || {}); // живёт на window — переживает /reload, welcome редактируется, а не шлётся заново
    if (!globalState.welcomeSending) globalState.welcomeSending = {};

    config.chatIds.forEach(chatId => {
        const existingId = globalState.welcomeMessageIds[chatId];
        if (existingId && keepMenu && (function () {
            // меню открыто = последняя клавиатура не базовая (у базовой первая кнопка — «Управление» / show_controls_)
            let menuKb = null;
            try {
                const kbStr = _ctl.kb[_ctlKey(chatId, existingId)];
                const k = kbStr ? JSON.parse(kbStr) : null;
                const first = k && k.inline_keyboard && k.inline_keyboard[0] && k.inline_keyboard[0][0];
                if (k && !(first && typeof first.callback_data === 'string' && first.callback_data.indexOf('show_controls_') === 0)) menuKb = k;
            } catch (e) {}
            if (!menuKb) return false;
            const key = _ctlKey(chatId, existingId);
            if (_ctl.dirty[key]) { debugLog('[WELCOME] Открыто подменю с чужим текстом — фоновое обновление пропущено'); return true; }
            debugLog('[WELCOME] Открыто меню — обновляю только текст, клавиатуру не трогаю');
            _ctl.restoring = true;
            try { editMessageText(chatId, existingId, message, menuKb); } finally { _ctl.restoring = false; }
            return true;
        })()) {
            // handled
        } else if (existingId) {
            // Редактируем уже отправленное сообщение — не шлём новое
            _ctl.restoring = true;
            try { editMessageText(chatId, existingId, message, replyMarkup); } finally { _ctl.restoring = false; }
            _ctl.dirty[_ctlKey(chatId, existingId)] = false;
        } else if (editOnly) {
            // Нет сохранённого ID — не создаём новое, просто пропускаем
            debugLog(`[WELCOME] Чат ${chatId}: welcome ещё не отправлен, пропускаем обновление`);
        } else if (globalState.welcomeSending[chatId]) {
            // Уже летит запрос на отправку — не дублируем
            (globalState.welcomeStale = globalState.welcomeStale || {})[chatId] = true; // перерисуем после отправки
            debugLog(`[WELCOME] Чат ${chatId}: отправка уже в процессе, обновлю после неё`);
        } else {
            // Первый запуск: ставим флаг и отправляем
            globalState.welcomeSending[chatId] = true;
            tgApi('sendMessage', {
                chat_id: chatId,
                text: message,
                parse_mode: 'HTML',
                disable_notification: false,
                reply_markup: JSON.stringify(replyMarkup)
            }, data => {
                globalState.welcomeSending[chatId] = false;
                if (data && data.result) {
                    globalState.welcomeMessageIds[chatId] = data.result.message_id;
                    globalState.lastWelcomeMessageId = data.result.message_id;
                    debugLog(`[WELCOME] Отправлено в чат ${chatId}, ID: ${data.result.message_id}`);
                    if (globalState.welcomeStale && globalState.welcomeStale[chatId]) {
                        globalState.welcomeStale[chatId] = false;
                        sendWelcomeMessage(true, true);
                    }
                }
            }, () => {
                // На ошибке сети — снимаем флаг, следующий вызов попробует снова
                globalState.welcomeSending[chatId] = false;
                debugLog(`[WELCOME] Ошибка отправки в чат ${chatId}`);
            });
        }
    });
    // Настройку переключили кнопкой под УВЕДОМЛЕНИЕМ (не под welcome) — возвращаем и его к исходному виду,
    // иначе оно так и висело бы в подменю «ВКЛ/ВЫКЛ»
    try {
        if (editOnly && _ctl.cur && !_ctlIsWelcome(_ctl.cur.chatId, _ctl.cur.messageId)) _ctlRestoreBase(_ctl.cur.chatId, _ctl.cur.messageId);
    } catch (e) {}
}
// END WELCOME MESSAGE MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: AFK                                             ║
// ║  Описание: AFK-циклы (fixed / random / none)             ║
// ║             управление паузами, реконнект, зарплата,     ║
// ║             статус в Telegram                            ║
// ║  Зависимости: config, displayName, debugLog,             ║
// ║               sendToTelegram, editMessageText,           ║
// ║               createButton, sendChatInput,               ║
// ║               autoLoginConfig, reconnectionCommand       ║
// ╚══════════════════════════════════════════════════════════╝
// START AFK MODULE //
// Функция для обновления статуса AFK в одном редактируемом сообщении
function getAFKStatusText() {
    if (!config.afkCycle.active) return '';
    const modeText = config.afkCycle.mode === 'fixed' ? '5 мин играем, 5 мин пауза' :
        config.afkCycle.mode === 'random' ? 'рандомное время игры/паузы' :
        'без пауз';
    let reconnectText = '';
    if (config.autoReconnectEnabled) {
        reconnectText = `\nРеконнект: ${config.afkCycle.reconnectEnabled ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}`;
    }
    let statusText = `\n\n🔄 <b>AFK цикл для ${displayName}</b>\nРежим: ${modeText}${reconnectText}\nОбщее игровое время: ${Math.floor(config.afkCycle.totalPlayTime / 60000)} мин\n\n`;
    statusText += '<b>Последние игровые фазы:</b>\n';
    config.afkCycle.playHistory.slice(-3).forEach((entry, index) => {
        statusText += `${index + 1}. ${entry}\n`;
    });
    statusText += '\n<b>Последние паузы:</b>\n';
    config.afkCycle.pauseHistory.slice(-3).forEach((entry, index) => {
        statusText += `${index + 1}. ${entry}\n`;
    });
    if (config.afkCycle.mode === 'none') {
        statusText += `\n\n<b>Накоплено с зарплат:</b> ${fmtMoney(config.afkCycle.totalSalary)} ₽`;
    }
    return statusText;
}
function updateAFKStatus(isNew = false) {
    if (!config.afkCycle.active) return;
    const statusText = getAFKStatusText().replace(/^\n\n/, '');
    const fullText = `🔄 <b>AFK цикл для ${displayName}</b>${statusText}`;
    if (isNew) {
        // Отправляем новое сообщение и сохраняем IDs
        config.afkCycle.statusMessageIds = [];
        config.chatIds.forEach(chatId => {
            tgApi('sendMessage', {
                chat_id: chatId,
                text: fullText,
                parse_mode: 'HTML'
            }, data => {
                if (data && data.result) {
                    const messageId = data.result.message_id;
                    config.afkCycle.statusMessageIds.push({ chatId, messageId });
                    debugLog(`Новое AFK статус-сообщение отправлено в чат ${chatId}: ID ${messageId}`);
                }
            }, () => debugLog(`[AFK] Ошибка отправки статус-сообщения в чат ${chatId}`));
        });
    } else {
        // Редактируем существующие сообщения
        config.afkCycle.statusMessageIds.forEach(({ chatId, messageId }) => {
            editMessageText(chatId, messageId, fullText);
        });
    }
}
function activateAFKWithMode(mode, reconnect, restartAction, chatId, messageId) {
    if (config.afkSettings.active) {
        sendToTelegram(`🔄 <b>AFK режим уже активирован для ${displayName}</b>`, false, null);
        return;
    }
    const hudId = getPlayerIdFromHUD();
    if (!hudId) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}:</b> Не удалось получить ID из HUD`, false, null);
        return;
    }
    const idFormats = [hudId];
    if (hudId.includes('-')) {
        idFormats.push(hudId.replace(/-/g, ''));
    } else if (hudId.length === 3) {
        idFormats.push(`${hudId[0]}-${hudId[1]}-${hudId[2]}`);
    }
    config.afkSettings = {
        id: hudId,
        formats: idFormats,
        active: true
    };
    config.afkCycle.mode = mode;
    config.afkCycle.reconnectEnabled = reconnect;
    config.afkCycle.restartAction = restartAction || 'q';
    startAFKCycle();
    sendToTelegram(`🔄 <b>AFK режим активирован для ${displayName}</b>\nID из HUD: ${hudId}\nФорматы: ${idFormats.join(', ')}\n🔁 <b>Запущен AFK цикл для PayDay</b>`, false, null);
    // Возвращаемся в главное меню или скрываем кнопки
    showFunctionsMenu(chatId, messageId, uniqueId);
}
function startAFKCycle() {
    config.afkCycle.active = true;
    config.afkCycle.startTime = Date.now();
    config.afkCycle.totalPlayTime = 0;
    config.afkCycle.playHistory = [];
    config.afkCycle.pauseHistory = [];
    config.afkCycle.statusMessageIds = [];
    config.afkCycle.totalSalary = 0; // Сбрасываем накопленную зарплату при старте цикла
    debugLog(`AFK цикл запущен для ${displayName}`);
    updateAFKStatus(true); // Создаем новое сообщение
}
function stopAFKCycle() {
    if (config.afkCycle.cycleTimer) {
        clearTimeout(config.afkCycle.cycleTimer);
    }
    if (config.afkCycle.playTimer) {
        clearTimeout(config.afkCycle.playTimer);
    }
    if (config.afkCycle.pauseTimer) {
        clearTimeout(config.afkCycle.pauseTimer);
    }
    if (config.afkCycle.mainTimer) {
        clearTimeout(config.afkCycle.mainTimer);
    }
    // Удаляем статус-сообщения
    config.afkCycle.statusMessageIds.forEach(({ chatId, messageId }) => {
        deleteMessage(chatId, messageId);
    });
    config.afkCycle.statusMessageIds = [];
    config.afkCycle.active = false;
    debugLog(`AFK цикл остановлен для ${displayName}`);
    sendToTelegram(`⏹️ <b>AFK цикл остановлен для ${displayName}</b>`, false, null);
}
function startPlayPhase() {
    if (!config.afkCycle.active) return;
    debugLog(`Начинаем игровую фазу для ${displayName}`);
    config.afkCycle.currentPlayTime = 0;
    const requiredPlayTime = 25 * 60 * 1000;
    let playDurationMs;
    if (config.afkCycle.mode === 'fixed') {
        playDurationMs = 5 * 60 * 1000;
    } else if (config.afkCycle.mode === 'random') {
        const minMin = 2;
        const maxMin = 8;
        const remainingPlay = requiredPlayTime - config.afkCycle.totalPlayTime;
        if (remainingPlay <= 0) {
            handleCycleEnd();
            return;
        }
        const maxPossible = Math.min(maxMin * 60 * 1000, remainingPlay);
        const minPossible = Math.min(minMin * 60 * 1000, maxPossible);
        playDurationMs = Math.floor(Math.random() * (maxPossible - minPossible + 1) + minPossible);
    } else {
        // Без пауз: играем до requiredPlayTime
        playDurationMs = requiredPlayTime - config.afkCycle.totalPlayTime;
        if (playDurationMs <= 0) {
            handleCycleEnd();
            return;
        }
    }
    const durationMin = Math.floor(playDurationMs / 60000);
    const currentTime = getCurrentTimeString();
    config.afkCycle.playHistory.push(`▶️ Игровой режим [${durationMin} мин] в ${currentTime}`);
    if (config.afkCycle.playHistory.length > 3) {
        config.afkCycle.playHistory.shift(); // Удаляем самую старую (сверху вниз)
    }
    updateAFKStatus(); // Обновляем статус-сообщение
    try {
        if (typeof closeInterface === 'function') {
            closeInterface("PauseMenu");
            debugLog(`Выход из паузы для ${displayName}`);
        }
    } catch (e) {
        debugLog(`Ошибка при выходе из паузы: ${e.message}`);
    }
    debugLog(`Игровая фаза: ${durationMin} минут`);
    config.afkCycle.playTimer = setTimeout(() => {
        config.afkCycle.totalPlayTime += playDurationMs;
        if (config.afkCycle.totalPlayTime < requiredPlayTime && config.afkCycle.mode !== 'none') {
            startPausePhase();
        } else {
            debugLog(`Отыграно ${requiredPlayTime / 60000} минут для ${displayName}`);
            handleCycleEnd();
        }
    }, playDurationMs);
}
function handleCycleEnd() {
    if (config.afkCycle.mode === 'none' && config.afkCycle.reconnectEnabled) {
        handleNoneReconnectEnd();
    } else {
        enterPauseUntilEnd();
    }
}
function handleNoneReconnectEnd() {
    const timePassed = Date.now() - config.afkCycle.startTime;
    const timeToReconnect = 59 * 60 * 1000 - timePassed;
    if (timeToReconnect > 0) {
        // просто отключаемся (/rec off), автовход не трогаем; зайдём по таймеру
        hbGoOffline();
        sendToTelegram(`🔌 <b>None: отключились (/rec off) (${displayName})</b>` + getAFKStatusText());
        setTimeout(() => {
            hbComeBack();
            sendToTelegram(`🔄 <b>None: отправлен /rec 5 (${displayName})</b>`);
        }, timeToReconnect);
    } else {
        // ждать уже нечего — обычный реконнект
        hbComeBack();
        sendToTelegram(`🔄 <b>None: отправлен /rec 5 (${displayName})</b>` + getAFKStatusText());
    }
}
function startPausePhase() {
    if (!config.afkCycle.active) return;
    debugLog(`Начинаем фазу паузы для ${displayName}`);
    config.afkCycle.currentPauseTime = 0;
    let pauseDurationMs;
    if (config.afkCycle.mode === 'fixed') {
        pauseDurationMs = 5 * 60 * 1000;
    } else if (config.afkCycle.mode === 'random') {
        const minMin = 2;
        const maxMin = 8;
        pauseDurationMs = Math.floor(Math.random() * ((maxMin - minMin) * 60 * 1000 + 1) + minMin * 60 * 1000);
    }
    const durationMin = Math.floor(pauseDurationMs / 60000);
    const currentTime = getCurrentTimeString();
    config.afkCycle.pauseHistory.push(`💤 Режим паузы [${durationMin} мин] в ${currentTime}`);
    if (config.afkCycle.pauseHistory.length > 3) {
        config.afkCycle.pauseHistory.shift(); // Удаляем самую старую (сверху вниз)
    }
    updateAFKStatus(); // Обновляем статус-сообщение
    try {
        if (typeof openInterface === 'function') {
            openInterface("PauseMenu");
            debugLog(`Вход в паузу для ${displayName}`);
        }
    } catch (e) {
        debugLog(`Ошибка при входе в паузу: ${e.message}`);
    }
    debugLog(`Пауза: ${durationMin} минут`);
    config.afkCycle.pauseTimer = setTimeout(() => {
        startPlayPhase();
    }, pauseDurationMs);
}
function enterPauseUntilEnd() {
    const currentTime = getCurrentTimeString();
    config.afkCycle.pauseHistory.push(`💤 Пауза до PayDay (до 59 мин) в ${currentTime}`);
    if (config.afkCycle.pauseHistory.length > 3) {
        config.afkCycle.pauseHistory.shift();
    }
    updateAFKStatus(); // Обновляем статус-сообщение
    try {
        if (typeof openInterface === 'function') {
            openInterface("PauseMenu");
            debugLog(`Вход в паузу до конца для ${displayName}`);
        }
    } catch (e) {
        debugLog(`Ошибка при входе в паузу до конца: ${e.message}`);
    }
}
function handlePayDayTimeMessage() {
    if (!config.afkSettings.active) {
        return;
    }
    if (config.afkCycle.cycleTimer) {
        clearTimeout(config.afkCycle.cycleTimer);
    }
    if (config.afkCycle.playTimer) {
        clearTimeout(config.afkCycle.playTimer);
    }
    if (config.afkCycle.pauseTimer) {
        clearTimeout(config.afkCycle.pauseTimer);
    }
    if (config.afkCycle.mainTimer) {
        clearTimeout(config.afkCycle.mainTimer);
    }
    const mainTimerDuration = 59 * 60 * 1000;
    config.afkCycle.mainTimer = setTimeout(() => {
        try {
            if (typeof closeInterface === 'function') {
                closeInterface("PauseMenu");
                debugLog(`Выход из паузы перед следующим PayDay для ${displayName}`);
            }
        } catch (e) {
            debugLog(`Ошибка при выходе из паузы: ${e.message}`);
        }
        if (config.afkCycle.playTimer) clearTimeout(config.afkCycle.playTimer);
        if (config.afkCycle.pauseTimer) clearTimeout(config.afkCycle.pauseTimer);
        debugLog(`Готов к следующему PayDay для ${displayName}`);
        config.afkCycle.totalPlayTime = 0;
        startPlayPhase();
    }, mainTimerDuration);
    if (!config.afkCycle.active) {
        startAFKCycle();
    }
    config.afkCycle.startTime = Date.now();
    config.afkCycle.totalPlayTime = 0;
    const modeText = config.afkCycle.mode === 'fixed' ? '5 мин играем, 5 мин пауза' : config.afkCycle.mode === 'random' ? 'рандомное время игры/паузы' : 'без пауз';
    debugLog(`Обнаружено сообщение "Текущее время:", начинаем AFK цикл для ${displayName}`);
    updateAFKStatus(); // Обновляем с начальным статусом
    startPlayPhase();
}
// END AFK MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: OTYGROVKA AUTO                                  ║
// ║  Описание: Автоматический 25-мин цикл отыгровки.         ║
// ║    • Считает ТОЛЬКО время when isPlayerConnected=true    ║
// ║      и PauseMenu закрыто (авторизация/пауза — не считаем)║
// ║    • После 27 мин → выход /rec 5 в :59:20 + автовход    ║
// ║    • Ловим PayDay в :00 → сбрасываем и повторяем         ║
// ║  Зависимости: globalState, autoLoginConfig,              ║
// ║               sendChatInput, sendToTelegram, debugLog,   ║
// ║               displayName                                ║
// ╚══════════════════════════════════════════════════════════╝
// START OTYGROVKA AUTO MODULE //

const OTYGROVKA_TARGET_SEC = 27 * 60; // 1620 сек = 27 мин

// ── Суммарное in-game время в секундах (начальное + накопленное) ──────────
function _otygrovkaTotalSec() {
    return (globalState.otygrovkaInitialSec || 0) + (globalState.otygrovkaPlaySec || 0);
}

// ── Остановить трекинг и все таймеры ─────────────────────────────────────
function stopOtygrovkaTracking() {
    if (globalState.otygrovkaTrackInterval) {
        clearInterval(globalState.otygrovkaTrackInterval);
        globalState.otygrovkaTrackInterval = null;
    }
    if (globalState.otygrovkaExitTimer) {
        clearTimeout(globalState.otygrovkaExitTimer);
        globalState.otygrovkaExitTimer = null;
    }
    debugLog('[OTYGROVKA] Трекинг остановлен');
}

// ── Проверка: игрок заспавнен и не на паузе ──────────────────────────────
function _otygrovkaIsActive() {
    let isConnected = false;
    try { isConnected = !!window.App.$store.getters['player/isPlayerConnected']; } catch(e) {}
    if (!isConnected) return false;
    let isPaused = false;
    try { isPaused = !!window.getInterfaceStatus('PauseMenu'); } catch(e) {}
    return !isPaused;
}

// ── Запустить трекинг секунд ──────────────────────────────────────────────
// initialMinutes — «Время в игре за час» из /c 60 (число минут)
function startOtygrovkaTracking(initialMinutes) {
    stopOtygrovkaTracking(); // Сбрасываем предыдущий интервал

    const initSec = (initialMinutes || 0) * 60;
    globalState.otygrovkaInitialSec = initSec;
    globalState.otygrovkaPlaySec    = 0;

    debugLog(`[OTYGROVKA] Запуск трекинга. Начало: ${initialMinutes} мин (${initSec} сек). Цель: 27 мин.`);

    // Уже 25+ мин? Сразу планируем выход
    if (initSec >= OTYGROVKA_TARGET_SEC) {
        debugLog('[OTYGROVKA] Уже ≥27 мин — немедленно планируем выход в :59:20');
        scheduleOtygrovkaExit();
        return;
    }

    globalState.otygrovkaTrackInterval = setInterval(function() {
        if (!globalState.otygrovkaAuto) {
            clearInterval(globalState.otygrovkaTrackInterval);
            globalState.otygrovkaTrackInterval = null;
            return;
        }
        if (!_otygrovkaIsActive()) return; // Не считаем: не в игре / пауза

        globalState.otygrovkaPlaySec++;

        if (_otygrovkaTotalSec() >= OTYGROVKA_TARGET_SEC && !globalState.otygrovkaExitTimer) {
            clearInterval(globalState.otygrovkaTrackInterval);
            globalState.otygrovkaTrackInterval = null;
            scheduleOtygrovkaExit();
        }
    }, 1000);
}

// ── Запланировать выход и реконнект ──────────────────────────────────────
// ШАГ 1 (сейчас):    /rec off → просто отключаемся (автовход не трогаем)
// ШАГ 2 (в :59:20):  /rec 5   → заходим, ловим PayDay в :00
function scheduleOtygrovkaExit() {
    if (globalState.otygrovkaExitTimer) return; // Уже запланирован

    const now = new Date();
    const min = now.getMinutes();
    const sec = now.getSeconds();

    // ШАГ 1 — немедленно отключаемся (/rec off)
    window.__otyOffline = true;
    hbGoOffline();

    // Секунды до :59:20 текущего (или следующего) часа
    let secsUntilReconnect = (59 - min) * 60 + (20 - sec);
    if (secsUntilReconnect < 0) secsUntilReconnect += 3600;
    // Если уже почти :59:20 — даём хотя бы 5 сек
    if (secsUntilReconnect < 5) secsUntilReconnect += 3600;

    const totalSec  = _otygrovkaTotalSec();
    const totalMin  = Math.floor(totalSec / 60);
    const totalSecR = totalSec % 60;
    const reconnTime = new Date(Date.now() + secsUntilReconnect * 1000);
    const reconnStr  = `${String(reconnTime.getHours()).padStart(2,'0')}:59:20`;

    debugLog(`[OTYGROVKA] 27 мин выполнено (${totalMin}:${String(totalSecR).padStart(2,'0')}). /rec off. Реконнект в ${reconnStr} через ${secsUntilReconnect} сек`);

    sendToTelegram(
        `🎭 <b>Отыгровка 27 мин — ${displayName}</b>\n` +
        `✅ <b>${totalMin} мин ${totalSecR} сек отыграно!</b>\n` +
        `🔌 Отключились (/rec off)\n` +
        `⏰ Зайдём (/rec 5) в <b>${reconnStr}</b>\n` +
        `🕐 Через ${Math.floor(secsUntilReconnect/60)} мин ${secsUntilReconnect%60} сек`,
        false, null
    );

    // ШАГ 2 — в :59:20 включаем автовход и заходим
    globalState.otygrovkaExitTimer = setTimeout(function() {
        globalState.otygrovkaExitTimer = null;
        otygrovkaDoReconnect();
    }, secsUntilReconnect * 1000);
}

// ── ШАГ 2: включить автовход и зайти для поимки PayDay ───────────────────
function otygrovkaDoReconnect() {
    if (!globalState.otygrovkaAuto) return;

    window.__otyOffline = false;
    hbComeBack();

    debugLog('[OTYGROVKA] :59:20 — /rec 5 — заходим для PayDay в :00');
    sendToTelegram(
        `🎭 <b>Отыгровка — заходим для PayDay (${displayName})</b>\n` +
        `🟢 /rec 5\n` +
        `💰 Ловим PayDay в :00 → новый цикл`,
        false, null
    );
}

// ── Сброс и запуск нового цикла после PayDay ──────────────────────────────
function otygrovkaResetAfterPayday() {
    if (!globalState.otygrovkaAuto) return;

    debugLog('[OTYGROVKA] PayDay получен — сбрасываем счётчик, ждём спавна для нового цикла');
    stopOtygrovkaTracking();
    globalState.otygrovkaInitialSec = 0;
    globalState.otygrovkaPlaySec    = 0;

    // Ждём спавна (isPlayerConnected = true), затем запускаем новый цикл
    var _waitSpawn = setInterval(function() {
        if (!globalState.otygrovkaAuto) { clearInterval(_waitSpawn); return; }

        let isConnected = false;
        try { isConnected = !!window.App.$store.getters['player/isPlayerConnected']; } catch(e) {}

        if (isConnected) {
            clearInterval(_waitSpawn);
            debugLog('[OTYGROVKA] Спавн после PayDay — новый цикл трекинга (0 мин → 27 мин)');
            startOtygrovkaTracking(0);
            sendToTelegram(
                `🎭 <b>Отыгровка — новый цикл (${displayName})</b>\n` +
                `▶️ Трекинг запущен: 0 → 27 мин`,
                false, null
            );
        }
    }, 2000);
}

// END OTYGROVKA AUTO MODULE //







// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: MENU                                            ║
// ║  Описание: Telegram inline-меню управления ботом         ║
// ║             (настройки, AFK-режимы, функции)             ║
// ║  Зависимости: config, displayName, uniqueId, debugLog,   ║
// ║               sendToTelegram, editMessageText,           ║
// ║               createButton, answerCallbackQuery          ║
// ╚══════════════════════════════════════════════════════════╝
// START MENU MODULE //
function showControlsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const replyMarkup = {
        inline_keyboard: [
            [createButton("⚙️ Функции", `show_functions_${uniqueId}`)],
            [createButton("💰 Инфо об аккаунте", `local_account_info_${uniqueId}`)],
            [createButton("🔔 Настройки уведомлений", `show_notif_menu_${uniqueId}`)],
            [createButton("🔄 Перезагрузить скрипт", `global_reload_script_${uniqueId}`)],
            [createButton("⬅️ Вернуться назад", `hide_controls_${uniqueId}`)]
        ]
    };
    // При открытии «Управления» текст сообщения заменяется текстом меню (welcome-блок), кнопки — меню.
    // editMessageText (а не editMessageReplyMarkup) — восстанавливает и текст, и клавиатуру
    // (нужно для возврата из подменю, которые перезаписывали текст, например настройки уведомлений).
    // Исходное уведомление запомнено в _ctl и вернётся по «Вернуться назад».
    _ctl.restoring = true;
    try { editMessageText(chatId, messageId, buildWelcomeText(), replyMarkup); } finally { _ctl.restoring = false; }
    _ctl.dirty[_ctlKey(chatId, messageId)] = false;
    if (!_ctlIsWelcome(chatId, messageId)) _ctl.onMenuText[_ctlKey(chatId, messageId)] = true;
}

// ── Единое меню всех функций (заменяет showLocalFunctionsMenu + showGlobalFunctionsMenu) ──
// ── Кнопка «Отключиться» / «Зайти» (раньше «Уйти на автр.» / «Выйти с автр.») ──────────────────────────
// Раньше «Уйти на автр.» выключала автовход и слала /rec 5 — висели на окне авторизации. Теперь просто отключаемся:
// «/rec off» (нативный мод hassle_rec.c: камера в воздух + разрыв связи, без переподключения), автовход НЕ трогаем.
// «Зайти» — обычный «/rec 5» (автовход как был). Состояние «отключили кнопкой» = метка времени + реальная связь.
function hbOfflineByButton() {
    if (!window.__hbOffAt) return false;
    if (Date.now() - window.__hbOffAt > 6 * 60 * 60 * 1000) { window.__hbOffAt = 0; window.__hbOffSawDown = false; return false; }   // страховка от «залипшей» метки
    // После /rec off флаг игры player/isPlayerConnected может остаться true (Game.Reset не вызывается) — по нему «вернулись» НЕ судим.
    // Метку снимает только: наш «Зайти» / любой /rec N (см. обёртку sendChatInput) / настоящий перезаход (флаг ушёл в false и снова true).
    let c = null;
    try { c = !!window.App.$store.getters['player/isPlayerConnected']; } catch (e) {}
    if (c === false) window.__hbOffSawDown = true;
    if (window.__hbOffSawDown && c === true) { window.__hbOffAt = 0; window.__hbOffSawDown = false; return false; }
    return true;
}
function hbGoOffline() {
    window.__hbOffAt = Date.now();
    window.__hbOffSawDown = false;
    window.__recDisconnectUntil = Math.max(window.__recDisconnectUntil || 0, Date.now() + 15 * 60 * 1000);   // обрыв связи — наш, не реагируем
    // лёгкий дозор: ловим перезаход (false → true), даже если никто не открывал меню
    if (window.__hbOffTimer) clearInterval(window.__hbOffTimer);
    window.__hbOffTimer = setInterval(function () {
        if (!window.__hbOffAt) { clearInterval(window.__hbOffTimer); window.__hbOffTimer = null; return; }
        hbOfflineByButton();
    }, 2000);
    sendChatInput("/rec off");
}
function hbComeBack() {
    window.__hbOffAt = 0;
    window.__hbOffSawDown = false;
    sendChatInput("/rec 5");
}
// Отыгровка остановлена (кнопка / глобальная команда), пока мы отключены в ожидании :59:20 — таймер выхода сбрасывается, поэтому зайти нужно самим
function otygrovkaReturnIfOffline() {
    if (!window.__otyOffline) return false;
    window.__otyOffline = false;
    hbComeBack();
    return true;
}
const HB_OFF_TEXT = (name) => `🔌 <b>Отключились от сервера (${name})</b>\n/rec off: камера в воздухе, переподключения нет, автовход не менялся.\nЗайти — кнопка «✅ Зайти» (/rec 5).`;
const HB_ON_TEXT  = (name) => `✅ <b>Заходим на сервер (${name})</b>\nОтправлен /rec 5, автовход как был.`;

// ── Кнопка «🔑 Автовход» ВКЛ/ВЫКЛ ────────────────────────────────────────────────────────────────
// Переключает сам автовход (ввод пароля на окне авторизации), связь с сервером НЕ трогает.
// ВЫКЛ: окно авторизации открывается как обычно и ждёт ручного ввода. Если окно уже было спрятано автовходом — показываем его.
// ВКЛ: автовход снова вводит пароль (если окно входа уже открыто — сработает сразу, см. _alOnEnabled).
function setAutoLogin(on) {
    on = !!on;
    autoLoginConfig.enabled = on;
    if (!on) {
        // автовход мог уже спрятать окно и ждать ответа — возвращаем окно, иначе его придётся ждать до REVEAL_MS
        try { if (typeof _alIsHidden === 'function' && _alIsHidden()) { _AL.manualWindow = true; _alShowUI(); } } catch (e) {}
    }
    debugLog('[AUTOLOGIN] Автовход ' + (on ? 'ВКЛЮЧЁН' : 'ОТКЛЮЧЁН') + ' кнопкой');
}
const HB_AL_TEXT = (name, on) => on
    ? `🔑 <b>Автовход ВКЛ (${name})</b>\nПароль на окне авторизации будет вводиться автоматически.`
    : `🔑 <b>Автовход ВЫКЛ (${name})</b>\nОкно авторизации откроется как обычно — вход вручную. Включить обратно — кнопка «🔑 Автовход».`;

function showFunctionsMenu(chatId, messageId, uniqueIdParam) {
    const uid = uniqueIdParam || uniqueId;
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const isPaused = !!window.getInterfaceStatus("PauseMenu");
    const isAutoLoginDisabled = hbOfflineByButton();
    // Пауза: выйти с паузы = зелёный (success), уйти на паузу = красный (danger)
    const pauseLabel     = isPaused            ? "▶️ Выйти с паузы" : "⏸️ Уйти на паузу";
    const pauseStyle     = isPaused            ? 'success' : 'danger';
    // Связь: «Зайти» = зелёный (success), «Отключиться» (/rec off) = красный (danger)
    const autoLoginLabel = isAutoLoginDisabled  ? "✅ Зайти" : "🔌 Отключиться";
    const autoLoginStyle = isAutoLoginDisabled  ? 'success' : 'danger';
    // КАЧ/ЗП: ВКЛ = зелёный, ВЫКЛ = красный
    const kacStyle       = config.kacAutoReply ? 'success' : 'danger';
    // AFK Ночь: активна = зелёная, неактивна = красная
    const afkActive      = !!(config.afkCycle && config.afkCycle.active);
    const afkStyle       = afkActive ? 'success' : 'danger';
    // Отыгровка: активна = зелёная, неактивна = красная
    const otygrovkaStyle = globalState.otygrovkaAuto ? 'success' : 'danger';
    const replyMarkup = {
        inline_keyboard: [
            // Движение — прямой переход без выбора скоупа (только для этого аккаунта)
            [createButton("🚶 Движение",                                                       `func_action_movement_local_${uid}`)],
            [createButton(`🛡️ КАЧ/ЗП автоответ ${config.kacAutoReply ? '🟢' : '🔴'}`,      `func_select_kac_${uid}`, kacStyle)],
            // AFK Ночь — выбор скоупа: для этого / для всех
            [createButton(`🌙 AFK Ночь ${afkActive ? '🟢' : '🔴'}`,                             `func_select_afk_${uid}`, afkStyle)],
            // Отыгровка — выбор скоупа: для этого / для всех
            [createButton(`🎭 Отыгровка 27 мин ${globalState.otygrovkaAuto ? '🟢' : '🔴'}`,  `func_select_otygrovka_${uid}`, otygrovkaStyle)],
            // Написать в чат — прямой запрос без выбора скоупа (только для этого аккаунта)
            [createButton("📝 Написать в чат",                                                `request_chat_message_${uid}`)],
            // Пауза и Авторизация — через скоуп-меню (для этого / для всех)
            [createButton(pauseLabel, `func_select_pause_${uid}`, pauseStyle), createButton(autoLoginLabel, `func_select_autologin_${uid}`, autoLoginStyle)],
            // Автовход (сам вход по паролю) — отдельный переключатель: ВКЛ = зелёный, ВЫКЛ = красный
            [createButton(`🔑 Автовход ${autoLoginConfig.enabled ? '🟢' : '🔴'}`, `func_select_alogin_${uid}`, autoLoginConfig.enabled ? 'success' : 'danger')],
            [createButton("⬅️ Вернуться назад", `show_controls_${uid}`)]
        ]
    };
    // текст возвращается, если до этого его перезаписало другое меню (настройки/собес/отыгровка...)
    _ctlShowMenu(chatId, messageId, replyMarkup);
}

// ── Выбор скоупа: "Для этого аккаунта" / "Для всех аккаунтов" ──
// Если функция поддерживает только один скоуп — всё равно показываем одну кнопку выбора.
function showFuncScopeMenu(chatId, messageId, funcKey, uniqueIdParam) {
    const uid = uniqueIdParam || uniqueId;
    // Определяем доступные скоупы для каждой функции
    const FUNC_SCOPES = {
        movement:  ['local'],
        kac:       ['local', 'global'],  // КАЧ/ЗП — работает для обоих
        afk:       ['local', 'global'],  // AFK Ночь — и для этого, и для всех
        otygrovka: ['local', 'global'],  // Отыгровка — и для этого, и для всех
        chat:      ['local'],
        pause:     ['local', 'global'],  // Пауза — и для этого, и для всех
        autologin: ['local', 'global'],  // Авторизация — и для этого, и для всех
        alogin:    ['local', 'global'],  // Автовход ВКЛ/ВЫКЛ — и для этого, и для всех
    };
    const scopes = FUNC_SCOPES[funcKey];
    if (!scopes) return;
    const scopeRow = [];
    if (scopes.includes('local'))  scopeRow.push(createButton("👤 Для этого аккаунта", `func_action_${funcKey}_local_${uid}`,  'primary'));
    if (scopes.includes('global')) scopeRow.push(createButton("👥 Для всех аккаунтов", `func_action_${funcKey}_global_${uid}`, 'primary'));
    const replyMarkup = {
        inline_keyboard: [
            scopeRow,
            [createButton("⬅️ Вернуться назад", `show_functions_${uid}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}

// ── КАЧ/ЗП ВКЛ/ВЫКЛ (после выбора скоупа) ──
function showFuncKacMenu(chatId, messageId, scope, uniqueIdParam) {
    const uid = uniqueIdParam || uniqueId;
    const onAction  = scope === 'global' ? `global_kac_on_${uid}`  : `local_kac_on_${uid}`;
    const offAction = scope === 'global' ? `global_kac_off_${uid}` : `local_kac_off_${uid}`;
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🟢 ВКЛ",  onAction,  'success'),
                createButton("🔴 ВЫКЛ", offAction, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `func_select_kac_${uid}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showPayDayOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `global_p_on_${uniqueIdParam}`, 'success'),
                createButton("🔕 ВЫКЛ", `global_p_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_global_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showSoobOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `global_soob_on_${uniqueIdParam}`, 'success'),
                createButton("🔕 ВЫКЛ", `global_soob_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_global_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showMestoOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `global_mesto_on_${uniqueIdParam}`, 'success'),
                createButton("🔕 ВЫКЛ", `global_mesto_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_global_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showRadioOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton(`📡 Все ${config.radioOfficialNotifications ? '🟢' : '🔴'}`, `global_radio_on_${uniqueIdParam}`, 'success'),
                createButton(`🔕 Выкл все`, `global_radio_off_${uniqueIdParam}`, 'danger')
            ],
            [
                createButton(`🎯 Фильтр ${config.radioImportantFilter ? '🟢' : '🔴'}`, `global_radio_filter_on_${uniqueIdParam}`, 'success'),
                createButton(`🚫 Фильтр выкл`, `global_radio_filter_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_global_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showWarningOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `global_warning_on_${uniqueIdParam}`, 'success'),
                createButton("🔕 ВЫКЛ", `global_warning_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_global_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
// ════════════════════════════════════════════════════════════════
// ║          НАСТРОЙКИ УВЕДОМЛЕНИЙ — единое меню               ║
// ════════════════════════════════════════════════════════════════

// Выбор скоупа перед входом в настройки уведомлений
function showNotifScopeSelectMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton('👤 Для этого аккаунта', `show_notif_menu_local_${uniqueIdParam}`, 'primary'),
                createButton('👥 Для всех аккаунтов', `show_notif_menu_global_${uniqueIdParam}`, 'primary')
            ],
            [createButton('⬅️ Вернуться назад', `show_controls_${uniqueIdParam}`)]
        ]
    };
    editMessageText(chatId, messageId, '🔔 <b>Настройки уведомлений</b>\n\nДля кого применить изменения?', replyMarkup);
}

// Список типов уведомлений (КАЧ/ЗП убран — это автоответ, а не уведомление; он в меню «Функции»)
function showNotifSettingsMenu(chatId, messageId, uniqueIdParam, scope = 'local') {
    const s = scope === 'global' ? 'global' : 'local';
    const headerScope = s === 'global' ? '👥 Для всех аккаунтов' : '👤 Для этого аккаунта';
    // Каждая кнопка показывает текущее состояние и при нажатии сразу переключает
    const replyMarkup = {
        inline_keyboard: [
            [createButton(
                config.paydayNotifications ? '🟢 PayDay' : '🔴 PayDay',
                config.paydayNotifications
                    ? `notif_apply_${s}_p_off_${uniqueIdParam}`
                    : `notif_apply_${s}_p_on_${uniqueIdParam}`,
                config.paydayNotifications ? 'success' : 'danger'
            )],
            [createButton(
                config.govMessagesEnabled ? '🟢 Сообщения' : '🔴 Сообщения',
                config.govMessagesEnabled
                    ? `notif_apply_${s}_soob_off_${uniqueIdParam}`
                    : `notif_apply_${s}_soob_on_${uniqueIdParam}`,
                config.govMessagesEnabled ? 'success' : 'danger'
            )],
            [createButton(
                config.trackLocationRequests ? '🟢 Место' : '🔴 Место',
                config.trackLocationRequests
                    ? `notif_apply_${s}_mesto_off_${uniqueIdParam}`
                    : `notif_apply_${s}_mesto_on_${uniqueIdParam}`,
                config.trackLocationRequests ? 'success' : 'danger'
            )],
            [
                createButton(
                    config.radioOfficialNotifications ? '🟢 Рация' : '🔴 Рация',
                    config.radioOfficialNotifications
                        ? `notif_apply_${s}_radio_off_${uniqueIdParam}`
                        : `notif_apply_${s}_radio_on_${uniqueIdParam}`,
                    config.radioOfficialNotifications ? 'success' : 'danger'
                ),
                createButton(
                    config.radioImportantFilter ? '🟢 Фильтр' : '🔴 Фильтр',
                    config.radioImportantFilter
                        ? `notif_apply_${s}_radiofilter_off_${uniqueIdParam}`
                        : `notif_apply_${s}_radiofilter_on_${uniqueIdParam}`,
                    config.radioImportantFilter ? 'success' : 'danger'
                )
            ],
            [createButton(
                config.warningNotifications ? '🟢 Выговоры' : '🔴 Выговоры',
                config.warningNotifications
                    ? `notif_apply_${s}_warning_off_${uniqueIdParam}`
                    : `notif_apply_${s}_warning_on_${uniqueIdParam}`,
                config.warningNotifications ? 'success' : 'danger'
            )],
            [createButton('⬅️ Назад', `show_notif_scope_select_${uniqueIdParam}`)]
        ]
    };
    editMessageText(chatId, messageId, `🔔 <b>Настройки уведомлений</b>\n${headerScope}`, replyMarkup);
}

// ВКЛ/ВЫКЛ для конкретного типа
function showNotifTypeMenu(chatId, messageId, type, uniqueIdParam) {
    const typeNames = {
        p: 'PayDay', soob: 'Сообщения', mesto: 'Место',
        radio: 'Рация', warning: 'Выговоры', kac: 'КАЧ/ЗП автоответ'
    };
    const stateMap = {
        p: config.paydayNotifications,
        soob: config.govMessagesEnabled,
        mesto: config.trackLocationRequests,
        warning: config.warningNotifications,
        kac: config.kacAutoReply
    };
    let rows = [];
    let headerText = '';
    if (type === 'radio') {
        headerText =
            `📡 <b>Рация</b>\n` +
            `├ Все сообщения: ${config.radioOfficialNotifications ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n` +
            `└ Фильтр (строй/место/ID): ${config.radioImportantFilter ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n\n` +
            `Выберите настройку:`;
        rows = [
            [
                createButton(`📡 Все ${config.radioOfficialNotifications ? '🟢' : '🔴'}`, `notif_scope_radio_on_${uniqueIdParam}`, 'success'),
                createButton(`🔕 Выкл все`, `notif_scope_radio_off_${uniqueIdParam}`, 'danger')
            ],
            [
                createButton(`🎯 Фильтр ${config.radioImportantFilter ? '🟢' : '🔴'}`, `notif_scope_radiofilter_on_${uniqueIdParam}`, 'success'),
                createButton(`🚫 Фильтр выкл`, `notif_scope_radiofilter_off_${uniqueIdParam}`, 'danger')
            ]
        ];
    } else {
        const curState = stateMap[type];
        headerText =
            `<b>${typeNames[type] || type}</b>\n` +
            `Сейчас: ${curState ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}\n\n` +
            `Выберите действие:`;
        rows = [[
            createButton("🔔 ВКЛ",  `notif_scope_${type}_on_${uniqueIdParam}`,  'success'),
            createButton("🔕 ВЫКЛ", `notif_scope_${type}_off_${uniqueIdParam}`, 'danger')
        ]];
    }
    rows.push([createButton("⬅️ Вернуться назад", `show_notif_menu_${uniqueIdParam}`)]);
    editMessageText(chatId, messageId, headerText, { inline_keyboard: rows });
}

// Выбор: этот аккаунт или все аккаунты
function showNotifScopeMenu(chatId, messageId, type, action, uniqueIdParam) {
    const backType = type === 'radiofilter' ? 'radio' : type;
    const typeNames = {
        p: 'PayDay', soob: 'Сообщения', mesto: 'Место',
        radio: 'Рация (все)', radiofilter: 'Рация фильтр',
        warning: 'Выговоры', kac: 'КАЧ/ЗП'
    };
    const scopeText =
        `<b>${typeNames[type] || type} → ${action === 'on' ? '🟢 ВКЛ' : '🔴 ВЫКЛ'}</b>\n\n` +
        `Для кого применить?`;
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("👤 Для этого аккаунта",  `notif_apply_local_${type}_${action}_${uniqueIdParam}`,  'primary'),
                createButton("👥 Для всех аккаунтов",  `notif_apply_global_${type}_${action}_${uniqueIdParam}`, 'primary')
            ],
            [createButton("⬅️ Вернуться назад", `show_notif_type_${backType}_${uniqueIdParam}`)]
        ]
    };
    editMessageText(chatId, messageId, scopeText, replyMarkup);
}

// showKacOptionsMenu — используется как global KAC ВКЛ/ВЫКЛ (вызывается из legacy и из showFuncKacMenu)
function showKacOptionsMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🟢 ВКЛ", `global_kac_on_${uniqueIdParam}`, 'success'),
                createButton("🔴 ВЫКЛ", `global_kac_off_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `func_select_kac_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showAFKNightModesMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("С паузами", `afk_n_with_pauses_${uniqueIdParam}`, 'success'),
                createButton("Без пауз", `afk_n_without_pauses_${uniqueIdParam}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_functions_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showAFKWithPausesSubMenu(chatId, messageId, uniqueIdParam) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("5/5 минут", `afk_n_fixed_${uniqueIdParam}`),
                createButton("Рандомное время", `afk_n_random_${uniqueIdParam}`)
            ],
            [createButton("⬅️ Вернуться назад", `global_afk_n_${uniqueIdParam}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showAFKReconnectMenu(chatId, messageId, uniqueIdParam, selectedMode) {
    // «Без пауз» пришли из выбора «С паузами / Без пауз», а не из подменю «5/5 / Рандом» — назад туда же
    const _backTo = selectedMode === 'none' ? `global_afk_n_${uniqueIdParam}` : `afk_n_with_pauses_${uniqueIdParam}`;
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("Реконнект 🟢", `afk_n_reconnect_on_${uniqueIdParam}_${selectedMode}`, 'success'),
                createButton("Реконнект 🔴", `afk_n_reconnect_off_${uniqueIdParam}_${selectedMode}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", _backTo)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showRestartActionMenu(chatId, messageId, uniqueIdParam, selectedMode) {
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("/q", `restart_q_${uniqueIdParam}_${selectedMode}`, 'danger'),
                createButton("/rec", `restart_rec_${uniqueIdParam}_${selectedMode}`, 'success')
            ],
            [createButton("⬅️ Вернуться назад", `back_from_restart_${uniqueIdParam}_${selectedMode}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
// showLocalFunctionsMenu — удалена, заменена на showFunctionsMenu (единое меню)
function showMovementControlsMenu(chatId, messageId, isNotification = false) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const backButton = isNotification ?
        [[createButton("⬅️ Вернуться назад", `back_to_notification_${uniqueId}`)]] :
        [[createButton("⬅️ Вернуться назад", `show_functions_${uniqueId}`)]];
    const sitStandButton = config.isSitting ?
        createButton("🧍 Встать", `move_stand_${uniqueId}${isNotification ? '_notification' : ''}`, 'success')
        : createButton("🪑 Сесть", `move_sit_${uniqueId}${isNotification ? '_notification' : ''}`, 'danger');
    const replyMarkup = {
        inline_keyboard: [
            [createButton("⬆️ Вперед", `move_forward_${uniqueId}${isNotification ? '_notification' : ''}`)],
            [createButton("⬅️ Влево", `move_left_${uniqueId}${isNotification ? '_notification' : ''}`), createButton("➡️ Вправо", `move_right_${uniqueId}${isNotification ? '_notification' : ''}`)],
            [createButton("⬇️ Назад", `move_back_${uniqueId}${isNotification ? '_notification' : ''}`)],
            [createButton("🆙 Прыжок", `move_jump_${uniqueId}${isNotification ? '_notification' : ''}`)],
            [createButton("👊 Удар", `move_punch_${uniqueId}${isNotification ? '_notification' : ''}`, 'danger')],
            [sitStandButton],
            ...backButton
        ]
    };
    _mvTrackMenu(chatId, messageId, isNotification);   // при приседе (в т.ч. руками в игре) кнопка перерисуется сама
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showLocalSoobOptionsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `local_soob_on_${uniqueId}`, 'success'),
                createButton("🔕 ВЫКЛ", `local_soob_off_${uniqueId}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_local_functions_${uniqueId}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showLocalMestoOptionsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `local_mesto_on_${uniqueId}`, 'success'),
                createButton("🔕 ВЫКЛ", `local_mesto_off_${uniqueId}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_local_functions_${uniqueId}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showLocalRadioOptionsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton(`📡 Все ${config.radioOfficialNotifications ? '🟢' : '🔴'}`, `local_radio_on_${uniqueId}`, 'success'),
                createButton(`🔕 Выкл все`, `local_radio_off_${uniqueId}`, 'danger')
            ],
            [
                createButton(`🎯 Фильтр ${config.radioImportantFilter ? '🟢' : '🔴'}`, `local_radio_filter_on_${uniqueId}`, 'success'),
                createButton(`🚫 Фильтр выкл`, `local_radio_filter_off_${uniqueId}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_local_functions_${uniqueId}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
function showLocalWarningOptionsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const replyMarkup = {
        inline_keyboard: [
            [
                createButton("🔔 ВКЛ", `local_warning_on_${uniqueId}`, 'success'),
                createButton("🔕 ВЫКЛ", `local_warning_off_${uniqueId}`, 'danger')
            ],
            [createButton("⬅️ Вернуться назад", `show_local_functions_${uniqueId}`)]
        ]
    };
    editMessageReplyMarkup(chatId, messageId, replyMarkup);
}
// showLocalKacOptionsMenu — удалена, заменена на showFuncKacMenu(chatId, messageId, 'local', uid)
function showOtygrovkaMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    const isAuto = globalState.otygrovkaAuto;
    const lastTime = globalState.otygrovkaTimeInHour;

    // Прогресс трекинга
    const totalSec  = (globalState.otygrovkaInitialSec || 0) + (globalState.otygrovkaPlaySec || 0);
    const totalMin  = Math.floor(totalSec / 60);
    const totalSecR = totalSec % 60;
    const pctDone   = Math.min(100, Math.round(totalSec / OTYGROVKA_TARGET_SEC * 100));

    const replyMarkup = {
        inline_keyboard: [
            [
                createButton(`🎭 ВКЛ ${isAuto ? '🟢' : '⚪'}`, `otygrovka_on_${uniqueId}`, 'success'),
                createButton(`⏹️ ВЫКЛ ${!isAuto ? '🔴' : '⚪'}`, `otygrovka_off_${uniqueId}`, 'danger')
            ],
            [createButton(`⬅️ Вернуться назад`, `show_functions_${uniqueId}`)]
        ]
    };

    let statusText;
    if (isAuto) {
        if (globalState.otygrovkaExitTimer) {
            // Фаза 2: отключены (/rec off), ждём :59:20
            statusText =
                `\nСтатус: 🟡 <b>Ждём :59:20</b> — отключены (/rec off)` +
                `\n📊 ${totalMin} мин ${totalSecR} сек отыграно ✅` +
                `\n🔌 Зайдём (/rec 5) в :59:20`;
        } else if (globalState.otygrovkaTrackInterval) {
            // Фаза 1: трекинг идёт
            statusText =
                `\nСтатус: 🟢 <b>Трекинг идёт</b>` +
                `\n📊 ${totalMin} мин ${totalSecR} сек / 27 мин (${pctDone}%)` +
                `\n⚡ Счёт: только in-game (без паузы/авторизации)`;
        } else {
            // Ждём диалог /c 60
            statusText =
                `\nСтатус: 🟢 <b>Активна</b> — ожидаем данные /c 60` +
                (lastTime !== null && lastTime !== undefined ? `\nВремя за час: <b>${lastTime}</b>` : '');
        }
    } else {
        statusText =
            `\nСтатус: ⏹️ Неактивна` +
            (lastTime !== null && lastTime !== undefined ? `\nПоследнее время за час: <b>${lastTime}</b>` : '') +
            (globalState.otygrovkaCurrentTime ? `\nПоследнее реальное время: <b>${globalState.otygrovkaCurrentTime}</b>` : '');
    }

    editMessageText(
        chatId, messageId,
        `🎭 <b>Отыгровка 27 мин — ${displayName}</b>${statusText}`,
        replyMarkup
    );
}
function hideControlsMenu(chatId, messageId) {
    if (!config.accountInfo.nickname) {
        sendToTelegram(`❌ <b>Ошибка ${displayName}</b>\nНик не определен`, false, null);
        return;
    }
    // welcome → полная welcome-клавиатура (Управление + Инфо об аккаунте + Настройки уведомлений)
    if (_ctlIsWelcome(chatId, messageId)) { _ctlShowMenu(chatId, messageId, buildWelcomeKeyboard()); return; }
    // уведомление / карточка → исходные текст и кнопки (как были до нажатия «Управление»)
    const _s = _ctl.snap[_ctlKey(chatId, messageId)];
    if (_s) { _ctlBackToBase(chatId, messageId); return; }
    editMessageReplyMarkup(chatId, messageId, buildWelcomeKeyboard());
}
// END MENU MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: NOTIFICATION BUTTONS HELPER                     ║
// ║  Описание: Генерация inline-кнопок для уведомлений       ║
// ║             (ответить, проигнорировать и др.)            ║
// ║  Зависимости: config, uniqueId, createButton             ║
// ╚══════════════════════════════════════════════════════════╝
// START NOTIFICATION BUTTONS HELPER //
// Возвращает разметку кнопок для уведомлений (Ответить, Движения, Пауза, Авторизация)
function getNotificationReplyMarkup() {
    const isPaused = !!window.getInterfaceStatus("PauseMenu");
    const isAutoLoginDisabled = hbOfflineByButton();
    const pauseBtn = isPaused
        ? createButton("▶️ Выйти с паузы", `pause_exit_${uniqueId}`, 'success')
        : createButton("⏸️ Уйти на паузу", `pause_enter_${uniqueId}`, 'danger');
    const autoLoginBtn = isAutoLoginDisabled
        ? createButton("✅ Зайти", `autologin_on_${uniqueId}`, 'success')
        : createButton("🔌 Отключиться", `autologin_off_${uniqueId}`, 'danger');
    return {
        inline_keyboard: [
            [
                createButton("📝 Ответить", `admin_reply_${uniqueId}`),
                createButton("🚶 Движения", `show_movement_${uniqueId}`)
            ],
            [pauseBtn, autoLoginBtn],
            [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
        ]
    };
}
// END NOTIFICATION BUTTONS HELPER //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: TELEGRAM COMMANDS                               ║
// ║  Описание: Обработка входящих сообщений и callback       ║
// ║             от пользователя в Telegram.                  ║
// ║             Команды: /hb, /afk, /rec, /stop, /msg и др. ║
// ║             Точка входа: processUpdates()                ║
// ║  Зависимости: config, globalState, displayName,          ║
// ║               uniqueId, debugLog,                        ║
// ║               sendToTelegram, editMessageText,           ║
// ║               deleteMessage, answerCallbackQuery,        ║
// ║               createButton, sendChatInput,               ║
// ║               showControlsMenu, activateAFKWithMode,     ║
// ║               stopAFKCycle, setSharedLastUpdateId        ║
// ╚══════════════════════════════════════════════════════════╝
// START TELEGRAM COMMANDS MODULE //
// Ссылка на текущий long-poll XHR — для прерывания при необходимости
// FIX: хранится на window — hassleCleanupHooks() обрывает его перед каждой перезагрузкой
if (!window._hassleCurrentPollXhr) window._hassleCurrentPollXhr = null;
let _pollXhr = null;
let _pollRestartScheduled = false; // FIX: предотвращает двойной запуск poll-цикла

// Прерывает текущий long-poll и немедленно перезапускает с timeout=0.
// Вызывать перед sendMessage — освобождает соединение для срочных API-вызовов.
function _abortPollAndRestartFast() {
    // FIX: вызывается из обработчиков внутри onload, когда опроса в полёте уже нет —
    // тогда перезапуск сделает сам onload, лишний цикл не нужен
    if (!_pollXhr) return;
    _pollRestartScheduled = true;
    if (_pollXhr) {
        _pollXhr.abort();
        _pollXhr = null;
        debugLog('[POLL] Long-poll прерван для быстрого режима');
    }
    setTimeout(checkTelegramCommands, 0);
}

// FIX: На свежем старте (перезагрузка страницы) пропускаем накопленную очередь старых обновлений.
// window._hbOffset_* хранится в памяти и сбрасывается при каждом перезапуске игры,
// поэтому без этого все старые нажатия кнопок воспроизводятся заново.
function _skipOldUpdatesOnFreshStart(callback) {
    const url = `https://api.telegram.org/bot${config.botToken}/getUpdates?offset=-1&limit=1&timeout=0`;
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 5000;
    function _markDone(id) {
        // -1 = "свежий старт обработан, очередь была пуста"
        // любой >0 = реальный последний update_id
        setSharedLastUpdateId(id);
        config.lastUpdateId = id;
    }
    xhr.onload = function() {
        try {
            const data = JSON.parse(xhr.responseText);
            if (data.ok && data.result.length > 0) {
                _markDone(data.result[data.result.length - 1].update_id);
            } else {
                _markDone(-1);
            }
        } catch (e) {
            _markDone(-1);
        }
        callback();
    };
    xhr.onerror   = function() { _markDone(-1); callback(); };
    xhr.ontimeout = function() { _markDone(-1); callback(); };
    xhr.send();
}

function checkTelegramCommands() {
    if (__hassleStale()) return; // старая копия — цикл опроса обрываем
    // FIX: раньше здесь был просто return — цикл опроса старой копии ОБРЫВАЛСЯ и больше никто его не запускал. У аккаунтов #2+
    // (стартовая задержка > 0) бот глох на всё время скачивания, а если перезагрузка не удавалась (сеть, 404, синтаксическая
    // ошибка) — оставался глухим до перезапуска игры, хотя Load.js писал «продолжает работать на прежней версии».
    // Теперь цикл просто ждёт, пока не снимется флаг; когда стартует новая копия — старая становится stale и этот таймер гаснет сам.
    if (window._hassleReloading) { setTimeout(checkTelegramCommands, 150); return; }
    _pollRestartScheduled = false;
    config.lastUpdateId = getSharedLastUpdateId();

    // Свежий старт (перезагрузка страницы) — offset=0, пропускаем старые обновления
    if (config.lastUpdateId === 0) {
        _skipOldUpdatesOnFreshStart(() => checkTelegramCommands());
        return;
    }

    // -1 = свежий старт с пустой очередью; слать Telegram offset=0 (получать всё новое)
    const effectiveOffset = config.lastUpdateId < 0 ? 0 : config.lastUpdateId + 1;
    const url = `https://api.telegram.org/bot${config.botToken}/getUpdates?offset=${effectiveOffset}&timeout=10&allowed_updates=${encodeURIComponent('["message","callback_query"]')}`;
    const xhr = new XMLHttpRequest();
    _pollXhr = xhr;
    window._hassleCurrentPollXhr = xhr; // FIX: для hassleCleanupHooks
    xhr.open('GET', url, true);
    xhr.timeout = 15000; // FIX: был 30000 при timeout=25 — мёртвое соединение висело до 30 с
    xhr.onload = function() {
        if (_pollXhr === xhr) { _pollXhr = null; window._hassleCurrentPollXhr = null; }
        if (__hassleStale()) return; // ответ пришёл уже старой копии — не обрабатываем (новая получит его сама)
        if (xhr.status === 200) {
            let data = null;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                debugLog('Ошибка парсинга ответа Telegram:', e);
            }
            if (data && data.ok && data.result.length > 0) {
                // FIX: подтверждаем ВСЕ нажатия кнопок сразу, до обработчиков —
                // индикатор загрузки на кнопке пропадает мгновенно
                for (const u of data.result) {
                    const cq = u.callback_query;
                    if (cq && cq.message && cq.message.chat &&
                        config.chatIds.includes(String(cq.message.chat.id))) {
                        answerCallbackQuery(cq.id);
                    }
                }
                // FIX: каждый update отдельно и в try/catch — ошибка в одном обработчике
                // не обрывает пачку и не даёт update «застрять» в очереди
                for (const u of data.result) {
                    try {
                        processUpdates([u]);
                    } catch (e) {
                        debugLog(`Ошибка обработки update ${u.update_id}: ${e && e.message}`);
                    }
                    config.lastUpdateId = u.update_id;
                    setSharedLastUpdateId(config.lastUpdateId);
                }
            }
        } else {
            // FIX: раньше при 409/429/401/5xx опрос перезапускался с задержкой 0 мс (бесконечный цикл)
            let delay = 2000;
            if (xhr.status === 409) {
                delay = 3000;
                // FIX: 409 = два getUpdates на одном токене (второй запущенный экземпляр) — нажатия делятся между ними
                window.__hassle409 = (window.__hassle409 || 0) + 1;
                console.warn(`[POLL] 409 Conflict #${window.__hassle409}: этот токен опрашивает ещё кто-то (второй экземпляр/аккаунт с тем же токеном)`);
            }
            else if (xhr.status === 401 || xhr.status === 404) {
                delay = 60000;
                debugLog(`[POLL] Токен отклонён (HTTP ${xhr.status}) — проверьте BOT_TOKENS в List.js. Повтор через 60с`);
            } else if (xhr.status === 429) {
                delay = 5000;
                try { delay = (JSON.parse(xhr.responseText).parameters.retry_after || 5) * 1000; } catch (e) {}
            }
            debugLog(`[POLL] getUpdates HTTP ${xhr.status}, повтор через ${delay}мс`);
            _pollRestartScheduled = false;
            setTimeout(checkTelegramCommands, delay);
            return;
        }
        // Если _abortPollAndRestartFast уже запланировал новый цикл — не дублируем
        if (!_pollRestartScheduled) {
            setTimeout(checkTelegramCommands, 0);
        }
    };
    xhr.onerror = function(error) {
        if (_pollXhr === xhr) { _pollXhr = null; window._hassleCurrentPollXhr = null; }
        if (__hassleStale()) return;
        debugLog('Ошибка при проверке команд:', error);
        setTimeout(checkTelegramCommands, config.checkInterval);
    };
    xhr.ontimeout = function() {
        if (_pollXhr === xhr) { _pollXhr = null; window._hassleCurrentPollXhr = null; }
        if (__hassleStale()) return;
        debugLog('Long-polling timeout, перезапуск...');
        setTimeout(checkTelegramCommands, 0);
    };
    xhr.send();
}
function processUpdates(updates) {
    if (__hassleStale()) return;
    for (const update of updates) {
        config.lastUpdateId = update.update_id;
        setSharedLastUpdateId(config.lastUpdateId); // Обновляем shared после обработки


        let chatId = null;
        if (update.message) {
            chatId = update.message.chat.id;
        } else if (update.callback_query) {
            chatId = update.callback_query.message.chat.id;
        }
        // Проверяем, что chat_id входит в config.chatIds
        if (!config.chatIds.includes(String(chatId))) {
            debugLog(`Игнорируем обновление из неавторизованного чата: ${chatId}`);
            continue;
        }

        // ===== GLOBAL BROADCAST: перехват команд #HBGLOBAL =====
        if (update.message && update.message.text) {
            const globalMatch = update.message.text.match(/#HBGLOBAL:(\w+):(\w+)/);
            if (globalMatch) {
                const [, cmd, val] = globalMatch;
                debugLog(`[GLOBAL] Broadcast из беседы: ${cmd} = ${val}` + (update.message.from && update.message.from.is_bot ? ' (от бота)' : ''));
                handleGlobalBroadcastCommand(cmd, val, true);
                config.lastUpdateId = update.update_id;
                setSharedLastUpdateId(config.lastUpdateId);
                continue; // не передавать дальше в обычный обработчик
            }
        }
        // ===== END GLOBAL BROADCAST =====

        // Bot-to-Bot: теперь мы видим сообщения других ботов (статусы «PayDay ВКЛ (Акк2)» и т.п.) —
        // это не команды, в обычный обработчик их не пускаем (защита от петель между ботами)
        if (update.message && update.message.from && update.message.from.is_bot) {
            continue;
        }

        if (update.message) {
            const message = update.message.text ? update.message.text.trim() : '';
            // ── /pass <ник> <пароль> — временный пароль автовхода без переустановки ──
            // Сообщение с паролем удаляется из чата. Ник нужен, чтобы пароль взял только нужный аккаунт.
            if (/^\/pass(\s|$)/i.test(message)) {
                try { deleteMessage(chatId, update.message.message_id); } catch (e) {}
                const _pm = message.match(/^\/pass\s+(\S+)\s+([\s\S]+)$/i);
                if (!_pm) {
                    if (!window.__hassleTmpPassHelpAt || Date.now() - window.__hassleTmpPassHelpAt > 5000) {
                        window.__hassleTmpPassHelpAt = Date.now();
                        sendToTelegram('ℹ️ Формат: <code>/pass Ник_Игрока пароль</code>', true, null);
                    }
                    continue;
                }
                const _pNick = _pm[1], _pPwd = _pm[2].trim();
                window.__hassleTmpPass = window.__hassleTmpPass || {};
                window.__hassleTmpPass[_pNick] = _pPwd;
                const _myNick = _alNormNick(_alGetNick() || (config.accountInfo && config.accountInfo.nickname) || '');
                if (_myNick && _myNick === _alNormNick(_pNick)) {
                    sendToTelegram(`🔑 <b>Временный пароль принят (${displayName})</b>\nДействует до перезапуска игры. Сообщение с паролем удалено.`, false, null);
                    try { _alOnEnabled(); } catch (e) {}
                }
                continue;
            }
            // Проверяем, является ли сообщение ответом на запрос ввода
            if (update.message.reply_to_message) {
                const replyToMsgId = update.message.reply_to_message.message_id;
                const promptType = globalState.pendingPromptIds && globalState.pendingPromptIds[replyToMsgId];

                if (promptType === 'message' || promptType === 'reply') {
                    delete globalState.pendingPromptIds[replyToMsgId];
                    const textToSend = message;
                    if (textToSend) {
                        const isReply = promptType === 'reply';
                        const label = isReply ? 'Ответ' : 'Сообщение';
                        debugLog(`[${displayName}] Отправка ${label.toLowerCase()}: ${textToSend}`);
                        try {
                            sendChatInput(textToSend);
                            sendToTelegram(`✅ <b>${label} отправлен ${displayName}:</b>\n<code>${textToSend.replace(/</g, '&lt;')}</code>`, false, null);
                        } catch (err) {
                            const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось отправить ${label.toLowerCase()}\n<code>${err.message}</code>`;
                            debugLog(errorMsg);
                            sendToTelegram(errorMsg, false, null);
                        }
                    }
                    continue;
                }
            }
            // Глобальные команды (работают на все аккаунты)
            if (message === '/reload' || /^\/reload@\w+$/i.test(message)) {
                // /reload@ИмяБота — так команда приходит, когда её выбирают из списка подсказок Telegram в группе: раньше строгое
                // сравнение с '/reload' её не узнавало, и перезагрузка «не срабатывала». @имя игнорируем — перезагружаются все боты.
                reloadAllAccounts(true); // /reload видят все боты сами — broadcast не нужен
            } else if (message === '/dbg_on') {
                startDebugStatTracker(); // сам отправляет стартовое сообщение через _dbg3TgPush
            } else if (message === '/dbg_off') {
                stopDebugStatTracker();
                sendToTelegram(`⏹ <b>Debug-трекер остановлен для ${displayName}</b>`, false, null);
            } else if (message === '/p_off') {
                config.paydayNotifications = false;
                sendToTelegram(`🔕 <b>Уведомления о PayDay отключены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message === '/p_on') {
                config.paydayNotifications = true;
                sendToTelegram(`🔔 <b>Уведомления о PayDay включены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message === '/soob_off') {
                config.govMessagesEnabled = false;
                sendToTelegram(`🔕 <b>Уведомления от сотрудников фракции отключены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message === '/soob_on') {
                config.govMessagesEnabled = true;
                sendToTelegram(`🔔 <b>Уведомления от сотрудников фракции включены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message === '/mesto_on') {
                config.trackLocationRequests = true;
                sendToTelegram(`📍 <b>Отслеживание запросов местоположения включено для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message === '/mesto_off') {
                config.trackLocationRequests = false;
                sendToTelegram(`🔕 <b>Отслеживание запросов местоположения отключено для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith(`/chat${config.accountInfo.nickname}_${config.accountInfo.server} `)) {
                const textToSend = message.replace(`/chat${config.accountInfo.nickname}_${config.accountInfo.server} `, '').trim();
                debugLog(`[${displayName}] Получено сообщение: ${textToSend}`);
                try {
                    sendChatInput(textToSend);
                    sendToTelegram(`✅ <b>Сообщение отправлено ${displayName}:</b>\n<code>${textToSend.replace(/</g, '&lt;')}</code>`, false, null);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось отправить сообщение\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith('/afk_n')) {
                const parts = message.split(' ');
                let targetNickname = config.accountInfo.nickname;
                if (parts.length >= 2 && parts[1]) {
                    targetNickname = parts[1];
                }
                if (targetNickname === config.accountInfo.nickname) {
                    const hudId = getPlayerIdFromHUD();
                    if (!hudId) {
                        sendToTelegram(`❌ <b>Ошибка ${displayName}:</b> Не удалось получить ID из HUD`, false, null);
                        continue;
                    }
                    const idFormats = [hudId];
                    if (hudId.includes('-')) {
                        idFormats.push(hudId.replace(/-/g, ''));
                    } else if (hudId.length === 3) {
                        idFormats.push(`${hudId[0]}-${hudId[1]}-${hudId[2]}`);
                    }
                    config.afkSettings = {
                        id: hudId,
                        formats: idFormats,
                        active: true
                    };
                    startAFKCycle();
                    sendToTelegram(`🔄 <b>AFK режим активирован для ${displayName}</b>\nID из HUD: ${hudId}\nФорматы: ${idFormats.join(', ')}\n🔁 <b>Запущен AFK цикл для PayDay</b>`, false, null);
                }
            } else if (message.startsWith('/register ')) {
                const parts = message.split(' ');
                if (parts.length >= 2) {
                    const nickname = parts[1];
                    config.activeUsers[nickname] = config.accountInfo.nickname || `User_${nickname}`;
                    debugLog(`[${displayName}] Зарегистрирован пользователь: ${nickname} - ${config.accountInfo.nickname}`);
                }
            } else if (message === '/list') {
                // Удаляем все старые welcome-сообщения и сбрасываем оба хранилища ID
                if (!globalState.welcomeMessageIds) globalState.welcomeMessageIds = (window.__hassleWelcomeIds = window.__hassleWelcomeIds || {}); // живёт на window — переживает /reload, welcome редактируется, а не шлётся заново
                config.chatIds.forEach(cid => {
                    const oldId = globalState.welcomeMessageIds[cid];
                    if (oldId) {
                        deleteMessage(cid, oldId);
                        delete globalState.welcomeMessageIds[cid];
                    }
                });
                globalState.lastWelcomeMessageId = null;
                sendWelcomeMessage(); // ← единственное место, где создаётся новый welcome
            }
        } else if (update.callback_query) {
            const message = update.callback_query.data;
            const chatId = update.callback_query.message.chat.id;
            const messageId = update.callback_query.message.message_id;
            const callbackQueryId = update.callback_query.id;
            // dlg_* обрабатываются исключительно Dialog Monitor
            if (message.startsWith('dlg_')) {
                continue;
            }

            const isGlobalCommand = message.startsWith('global_') ||
                message.startsWith('afk_n_') ||
                message.startsWith('restart_q_') ||
                message.startsWith('restart_rec_') ||
                message.startsWith('back_from_restart_') ||
                message.startsWith('show_payday_options_') ||
                message.startsWith('show_soob_options_') ||
                message.startsWith('show_mesto_options_') ||
                message.startsWith('show_radio_options_') ||
                message.startsWith('show_warning_options_') ||
                message.startsWith('show_kac_options_') ||
                message.startsWith('show_global_functions_');
            let callbackUniqueId = null;
            if (message.startsWith('show_controls_')) {
                callbackUniqueId = message.replace('show_controls_', '');
            } else if (message.startsWith('show_functions_')) {
                callbackUniqueId = message.replace('show_functions_', '');
            } else if (message.startsWith('func_select_')) {
                // func_select_{funcKey}_{uid} — funcKey без подчёркиваний
                const _rest = message.replace('func_select_', '');
                callbackUniqueId = _rest.substring(_rest.indexOf('_') + 1);
            } else if (message.startsWith('func_action_')) {
                // func_action_{funcKey}_{scope}_{uid}
                const _parts = message.replace('func_action_', '').split('_');
                callbackUniqueId = _parts.slice(2).join('_');
            } else if (message.startsWith('show_local_functions_')) {
                // legacy — редирект на show_functions_
                callbackUniqueId = message.replace('show_local_functions_', '');
            } else if (message.startsWith('show_movement_controls_')) {
                callbackUniqueId = message.replace('show_movement_controls_', '');
            } else if (message.startsWith("show_movement_")) {
                callbackUniqueId = message.replace('show_movement_', '');
            } else if (message.startsWith('hide_controls_')) {
                callbackUniqueId = message.replace('hide_controls_', '');
            } else if (message.startsWith('request_chat_message_')) {
                callbackUniqueId = message.replace('request_chat_message_', '');
            } else if (message.startsWith('local_soob_on_')) {
                callbackUniqueId = message.replace('local_soob_on_', '');
            } else if (message.startsWith('local_soob_off_')) {
                callbackUniqueId = message.replace('local_soob_off_', '');
            } else if (message.startsWith('local_mesto_on_')) {
                callbackUniqueId = message.replace('local_mesto_on_', '');
            } else if (message.startsWith('local_mesto_off_')) {
                callbackUniqueId = message.replace('local_mesto_off_', '');
            } else if (message.startsWith('local_radio_on_')) {
                callbackUniqueId = message.replace('local_radio_on_', '');
            } else if (message.startsWith('local_radio_off_')) {
                callbackUniqueId = message.replace('local_radio_off_', '');
            } else if (message.startsWith('local_radio_filter_on_')) {
                callbackUniqueId = message.replace('local_radio_filter_on_', '');
            } else if (message.startsWith('local_radio_filter_off_')) {
                callbackUniqueId = message.replace('local_radio_filter_off_', '');
            } else if (message.startsWith('local_warning_on_')) {
                callbackUniqueId = message.replace('local_warning_on_', '');
            } else if (message.startsWith('local_warning_off_')) {
                callbackUniqueId = message.replace('local_warning_off_', '');
            } else if (message.startsWith('local_pause_toggle_')) {
                callbackUniqueId = message.replace('local_pause_toggle_', '');
            } else if (message.startsWith('local_autologin_toggle_')) {
                callbackUniqueId = message.replace('local_autologin_toggle_', '');
            } else if (message.startsWith('local_account_info_')) {
                callbackUniqueId = message.replace('local_account_info_', '');
            } else if (message.startsWith('show_notif_scope_select_')) {
                callbackUniqueId = message.replace('show_notif_scope_select_', '');
            } else if (message.startsWith('show_notif_menu_local_')) {
                callbackUniqueId = message.replace('show_notif_menu_local_', '');
            } else if (message.startsWith('show_notif_menu_global_')) {
                callbackUniqueId = message.replace('show_notif_menu_global_', '');
            } else if (message.startsWith('show_notif_menu_')) {
                // legacy — редирект на выбор скоупа
                callbackUniqueId = message.replace('show_notif_menu_', '');
            } else if (message.startsWith('show_notif_type_')) {
                // show_notif_type_${type}_${uid}  — type has no underscores
                const _after = message.replace('show_notif_type_', '');
                callbackUniqueId = _after.substring(_after.indexOf('_') + 1);
            } else if (message.startsWith('notif_scope_')) {
                // notif_scope_${type}_${action}_${uid}  — type & action each 1 token
                const _parts = message.replace('notif_scope_', '').split('_');
                callbackUniqueId = _parts.slice(2).join('_');
            } else if (message.startsWith('notif_apply_')) {
                // notif_apply_${scope}_${type}_${action}_${uid}
                const _parts = message.replace('notif_apply_', '').split('_');
                callbackUniqueId = _parts.slice(3).join('_');
            } else if (message.startsWith('show_welcome_settings_')) {
                callbackUniqueId = message.replace('show_welcome_settings_', '');
            } else if (message.startsWith('hide_welcome_settings_')) {
                callbackUniqueId = message.replace('hide_welcome_settings_', '');
            } else if (message.startsWith('show_otygrovka_options_')) {
                callbackUniqueId = message.replace('show_otygrovka_options_', '');
            } else if (message.startsWith('otygrovka_on_')) {
                callbackUniqueId = message.replace('otygrovka_on_', '');
            } else if (message.startsWith('otygrovka_off_')) {
                callbackUniqueId = message.replace('otygrovka_off_', '');
            } else if (message.startsWith('move_forward_')) {
                callbackUniqueId = message.replace('move_forward_', '').replace('_notification', '');
            } else if (message.startsWith('move_back_')) {
                callbackUniqueId = message.replace('move_back_', '').replace('_notification', '');
            } else if (message.startsWith('move_left_')) {
                callbackUniqueId = message.replace('move_left_', '').replace('_notification', '');
            } else if (message.startsWith('move_right_')) {
                callbackUniqueId = message.replace('move_right_', '').replace('_notification', '');
            } else if (message.startsWith('move_jump_')) {
                callbackUniqueId = message.replace('move_jump_', '').replace('_notification', '');
            } else if (message.startsWith('move_punch_')) {
                callbackUniqueId = message.replace('move_punch_', '').replace('_notification', '');
            } else if (message.startsWith('move_sit_')) {
                callbackUniqueId = message.replace('move_sit_', '').replace('_notification', '');
            } else if (message.startsWith('move_stand_')) {
                callbackUniqueId = message.replace('move_stand_', '').replace('_notification', '');
            } else if (message.startsWith('admin_reply_')) {
                callbackUniqueId = message.replace('admin_reply_', '');
            } else if (message.startsWith('back_to_notification_')) {
                callbackUniqueId = message.replace('back_to_notification_', '');
            } else if (message.startsWith('pause_enter_')) {
                callbackUniqueId = message.replace('pause_enter_', '');
            } else if (message.startsWith('pause_exit_')) {
                callbackUniqueId = message.replace('pause_exit_', '');
            } else if (message.startsWith('autologin_off_')) {
                callbackUniqueId = message.replace('autologin_off_', '');
            } else if (message.startsWith('autologin_on_')) {
                callbackUniqueId = message.replace('autologin_on_', '');
            } else if (message.startsWith('show_local_soob_options_')) {
                callbackUniqueId = message.replace('show_local_soob_options_', '');
            } else if (message.startsWith('show_local_mesto_options_')) {
                callbackUniqueId = message.replace('show_local_mesto_options_', '');
            } else if (message.startsWith('show_local_radio_options_')) {
                callbackUniqueId = message.replace('show_local_radio_options_', '');
            } else if (message.startsWith('show_local_warning_options_')) {
                callbackUniqueId = message.replace('show_local_warning_options_', '');
            } else if (message.startsWith('show_local_kac_options_')) {
                callbackUniqueId = message.replace('show_local_kac_options_', '');
            } else if (message.startsWith('local_kac_on_')) {
                callbackUniqueId = message.replace('local_kac_on_', '');
            } else if (message.startsWith('local_kac_off_')) {
                callbackUniqueId = message.replace('local_kac_off_', '');
            } else if (message.startsWith('global_p_on_')) {
                callbackUniqueId = message.replace('global_p_on_', '');
            } else if (message.startsWith('global_p_off_')) {
                callbackUniqueId = message.replace('global_p_off_', '');
            } else if (message.startsWith('global_soob_on_')) {
                callbackUniqueId = message.replace('global_soob_on_', '');
            } else if (message.startsWith('global_soob_off_')) {
                callbackUniqueId = message.replace('global_soob_off_', '');
            } else if (message.startsWith('global_mesto_on_')) {
                callbackUniqueId = message.replace('global_mesto_on_', '');
            } else if (message.startsWith('global_mesto_off_')) {
                callbackUniqueId = message.replace('global_mesto_off_', '');
            } else if (message.startsWith('global_radio_on_')) {
                callbackUniqueId = message.replace('global_radio_on_', '');
            } else if (message.startsWith('global_radio_off_')) {
                callbackUniqueId = message.replace('global_radio_off_', '');
            } else if (message.startsWith('global_radio_filter_on_')) {
                callbackUniqueId = message.replace('global_radio_filter_on_', '');
            } else if (message.startsWith('global_radio_filter_off_')) {
                callbackUniqueId = message.replace('global_radio_filter_off_', '');
            } else if (message.startsWith('global_warning_on_')) {
                callbackUniqueId = message.replace('global_warning_on_', '');
            } else if (message.startsWith('global_warning_off_')) {
                callbackUniqueId = message.replace('global_warning_off_', '');
            } else if (message.startsWith('global_afk_n_')) {
                callbackUniqueId = message.replace('global_afk_n_', '');
            } else if (message.startsWith('afk_n_with_pauses_')) {
                callbackUniqueId = message.replace('afk_n_with_pauses_', '');
            } else if (message.startsWith('afk_n_without_pauses_')) {
                callbackUniqueId = message.replace('afk_n_without_pauses_', '');
            } else if (message.startsWith('afk_n_fixed_')) {
                callbackUniqueId = message.replace('afk_n_fixed_', '');
            } else if (message.startsWith('afk_n_random_')) {
                callbackUniqueId = message.replace('afk_n_random_', '');
            } else if (message.startsWith('show_payday_options_')) {
                callbackUniqueId = message.replace('show_payday_options_', '');
            } else if (message.startsWith('show_soob_options_')) {
                callbackUniqueId = message.replace('show_soob_options_', '');
            } else if (message.startsWith('show_mesto_options_')) {
                callbackUniqueId = message.replace('show_mesto_options_', '');
            } else if (message.startsWith('show_radio_options_')) {
                callbackUniqueId = message.replace('show_radio_options_', '');
            } else if (message.startsWith('show_warning_options_')) {
                callbackUniqueId = message.replace('show_warning_options_', '');
            } else if (message.startsWith('show_kac_options_')) {
                callbackUniqueId = message.replace('show_kac_options_', '');
            } else if (message.startsWith('global_kac_on_')) {
                callbackUniqueId = message.replace('global_kac_on_', '');
            } else if (message.startsWith('global_kac_off_')) {
                callbackUniqueId = message.replace('global_kac_off_', '');
            } else if (message.startsWith('show_global_functions_')) {
                // legacy — редирект на show_functions_
                callbackUniqueId = message.replace('show_global_functions_', '');
            } else if (message.startsWith('afk_n_reconnect_on_')) {
                const parts = message.split('_');
                callbackUniqueId = parts[parts.length - 2];
                const selectedMode = parts[parts.length - 1];
                showRestartActionMenu(chatId, messageId, callbackUniqueId, selectedMode);
            } else if (message.startsWith('afk_n_reconnect_off_')) {
                const parts = message.split('_');
                callbackUniqueId = parts[parts.length - 2];
                const selectedMode = parts[parts.length - 1];
                activateAFKWithMode(selectedMode, false, 'q', chatId, messageId);
            } else if (message.startsWith('restart_q_')) {
                const parts = message.split('_');
                callbackUniqueId = parts[parts.length - 2];
                const selectedMode = parts[parts.length - 1];
                activateAFKWithMode(selectedMode, true, 'q', chatId, messageId);
            } else if (message.startsWith('restart_rec_')) {
                const parts = message.split('_');
                callbackUniqueId = parts[parts.length - 2];
                const selectedMode = parts[parts.length - 1];
                activateAFKWithMode(selectedMode, true, 'rec', chatId, messageId);
            } else if (message.startsWith('back_from_restart_')) {
                const parts = message.split('_');
                callbackUniqueId = parts[parts.length - 2];
                const selectedMode = parts[parts.length - 1];
                showAFKReconnectMenu(chatId, messageId, callbackUniqueId, selectedMode);
            } else if (message.startsWith('prison_reconnect_')) {
                callbackUniqueId = message.replace('prison_reconnect_', '');
            } else if (message.startsWith('prison_off_')) {
                callbackUniqueId = message.replace('prison_off_', '');
            } else if (message.startsWith('prison_quit_')) {
                callbackUniqueId = message.replace('prison_quit_', '');
            } else if (message.startsWith('local_account_info_')) {
                callbackUniqueId = message.replace('local_account_info_', '');
            }
            // Проверяем, является ли команда локальной (только для текущего аккаунта)
            const isForThisBot = isGlobalCommand ||
                (callbackUniqueId && callbackUniqueId === uniqueId) ||
                (update.callback_query.message.text && update.callback_query.message.text.includes(displayName)) ||
                (update.callback_query.message.caption && update.callback_query.message.caption.includes(displayName)) ||
                (update.callback_query.message.reply_to_message &&
                update.callback_query.message.reply_to_message.text &&
                update.callback_query.message.reply_to_message.text.includes(displayName));
            if (!isForThisBot) {
                debugLog(`Игнорируем callback_query, так как он не для этого бота (${displayName}): ${message}`);
                // FIX: раньше игнор был невидим. Если кнопка «молчит» — смотри эту строку в консоли
                console.warn(`[CB-IGNORED] ${displayName}: data="${message}" chat=${chatId} msg=${messageId} text=${JSON.stringify(String((update.callback_query.message.text || update.callback_query.message.caption || '')).slice(0, 60))}`);
                continue;
            }
            // Отвечаем только если кнопка наша — один бот, без конкуренции
            answerCallbackQuery(callbackQueryId);
            _ctlOnCallback(update.callback_query);   // запоминаем исходное сообщение (текст + кнопки) для «Назад»
            if (!message.startsWith('move_')) _mvUntrackMenu(chatId, messageId);   // ушли из меню движения — не перерисовывать его поверх другого меню
            // Обработка команд
            if (message.startsWith(`show_controls_`)) {
                showControlsMenu(chatId, messageId);
            // ── Единое меню функций ────────────────────────────────────────────────
            } else if (message.startsWith(`show_functions_`)) {
                showFunctionsMenu(chatId, messageId, callbackUniqueId);
            // ── Выбор скоупа для функции ───────────────────────────────────────────
            } else if (message.startsWith(`func_select_`)) {
                const _rest = message.replace('func_select_', '');
                const _funcKey = _rest.substring(0, _rest.indexOf('_'));
                showFuncScopeMenu(chatId, messageId, _funcKey, callbackUniqueId);
            // ── Действие после выбора скоупа ───────────────────────────────────────
            } else if (message.startsWith(`func_action_`)) {
                const _fParts = message.replace('func_action_', '').split('_');
                const _funcKey = _fParts[0]; // movement | kac | afk | otygrovka | chat | pause | autologin
                const _scope   = _fParts[1]; // local | global
                if (_funcKey === 'movement') {
                    showMovementControlsMenu(chatId, messageId);
                } else if (_funcKey === 'kac') {
                    showFuncKacMenu(chatId, messageId, _scope, callbackUniqueId);
                } else if (_funcKey === 'afk') {
                    showAFKNightModesMenu(chatId, messageId, callbackUniqueId);
                } else if (_funcKey === 'otygrovka') {
                    if (_scope === 'global') {
                        // Для всех аккаунтов — включаем/выключаем отыгровку через broadcast
                        const _otyVal = globalState.otygrovkaAuto ? 'off' : 'on';
                        handleGlobalBroadcastCommand('toggle_otygrovka', _otyVal);
                        broadcastGlobalCommand('toggle_otygrovka', _otyVal);
                        showFunctionsMenu(chatId, messageId, callbackUniqueId);
                    } else {
                        showOtygrovkaMenu(chatId, messageId);
                    }
                } else if (_funcKey === 'chat') {
                    const requestMsg = `✉️ Введите сообщение для ${displayName}:`;
                    _abortPollAndRestartFast();
                    sendToTelegram(requestMsg, false, { force_reply: true }, (chatId, msgId) => {
                        globalState.pendingPromptIds[msgId] = 'message';
                    });
                } else if (_funcKey === 'pause') {
                    const _isPaused = !!window.getInterfaceStatus("PauseMenu");
                    try {
                        if (_isPaused) { closeInterface("PauseMenu"); sendToTelegram(`▶️ <b>Вышли из паузы (${displayName})</b>`, true, null); }
                        else           { openInterface("PauseMenu");  sendToTelegram(`⏸️ <b>Вошли в паузу (${displayName})</b>`,   true, null); }
                    } catch(e) { sendToTelegram(`❌ <b>Ошибка паузы (${displayName}):</b> ${e.message}`, false, null); }
                    // Для всех аккаунтов — рассылаем broadcast с тем же действием
                    if (_scope === 'global') {
                        const _bcVal = _isPaused ? 'off' : 'on'; // если были на паузе — выходим у всех, иначе — входим
                        handleGlobalBroadcastCommand('toggle_pause', _bcVal); // применяем у себя (бот не получает свои собственные сообщения)
                        broadcastGlobalCommand('toggle_pause', _bcVal);
                    }
                    showFunctionsMenu(chatId, messageId, callbackUniqueId);
                } else if (_funcKey === 'autologin') {
                    // «Отключиться» (/rec off) ↔ «Зайти» (/rec 5); автовход не трогаем
                    if (!hbOfflineByButton()) {
                        hbGoOffline();
                        sendToTelegram(HB_OFF_TEXT(displayName), false, null);
                        // Для всех аккаунтов — рассылаем broadcast
                        if (_scope === 'global') {
                            handleGlobalBroadcastCommand('toggle_autologin', 'off'); // применяем у себя (бот не получает свои собственные сообщения)
                            broadcastGlobalCommand('toggle_autologin', 'off');
                        }
                    } else {
                        hbComeBack();
                        sendToTelegram(HB_ON_TEXT(displayName), false, null);
                        // Для всех аккаунтов — рассылаем broadcast
                        if (_scope === 'global') {
                            handleGlobalBroadcastCommand('toggle_autologin', 'on'); // применяем у себя (бот не получает свои собственные сообщения)
                            broadcastGlobalCommand('toggle_autologin', 'on');
                        }
                    }
                    showFunctionsMenu(chatId, messageId, callbackUniqueId);
                } else if (_funcKey === 'alogin') {
                    // Кнопка «🔑 Автовход»: ВКЛ ↔ ВЫКЛ автоматического ввода пароля (autoLoginConfig.enabled)
                    const _alNew = autoLoginConfig.enabled ? 'off' : 'on';
                    setAutoLogin(_alNew === 'on');
                    sendToTelegram(HB_AL_TEXT(displayName, _alNew === 'on'), false, null);
                    // Для всех аккаунтов — рассылаем broadcast
                    if (_scope === 'global') broadcastGlobalCommand('toggle_alogin', _alNew);   // себя уже переключили выше
                    showFunctionsMenu(chatId, messageId, callbackUniqueId);
                }
            // ── Legacy редиректы (старые кнопки из истории чата) ──────────────────
            } else if (message.startsWith(`show_global_functions_`)) {
                showFunctionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_local_functions_`)) {
                showFunctionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_movement_controls_`)) {
                showMovementControlsMenu(chatId, messageId);
            } else if (message.startsWith("show_movement_")) {
                showMovementControlsMenu(chatId, messageId, true);
            } else if (message.startsWith(`hide_controls_`)) {
                hideControlsMenu(chatId, messageId);
            } else if (message.startsWith(`request_chat_message_`)) {
                const requestMsg = `✉️ Введите сообщение для ${displayName}:`;
                // Прерываем текущий long-poll — освобождаем соединение для sendMessage
                _abortPollAndRestartFast();
                sendToTelegram(requestMsg, false, { force_reply: true }, (chatId, msgId) => {
                    globalState.pendingPromptIds[msgId] = 'message';
                });
            } else if (message.startsWith(`show_payday_options_`)) {
                showPayDayOptionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_soob_options_`)) {
                showSoobOptionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_mesto_options_`)) {
                showMestoOptionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_radio_options_`)) {
                showRadioOptionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_warning_options_`)) {
                showWarningOptionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`show_kac_options_`)) {
                // legacy — редирект на новый scope-selector для KAC
                showFuncScopeMenu(chatId, messageId, 'kac', callbackUniqueId);
            } else if (message.startsWith(`global_kac_on_`)) {
                handleGlobalBroadcastCommand('toggle_kac', 'on'); // FIX: применяем у себя (бот не получает свои собственные сообщения)
                broadcastGlobalCommand('toggle_kac', 'on');
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_kac_off_`)) {
                handleGlobalBroadcastCommand('toggle_kac', 'off'); // FIX: применяем у себя (бот не получает свои собственные сообщения)
                broadcastGlobalCommand('toggle_kac', 'off');
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_p_on_`)) {
                config.paydayNotifications = true;
                broadcastGlobalCommand('toggle_payday', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_p_off_`)) {
                config.paydayNotifications = false;
                broadcastGlobalCommand('toggle_payday', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_soob_on_`)) {
                config.govMessagesEnabled = true;
                broadcastGlobalCommand('toggle_soob', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_soob_off_`)) {
                config.govMessagesEnabled = false;
                broadcastGlobalCommand('toggle_soob', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_mesto_on_`)) {
                config.trackLocationRequests = true;
                broadcastGlobalCommand('toggle_mesto', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_mesto_off_`)) {
                config.trackLocationRequests = false;
                broadcastGlobalCommand('toggle_mesto', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_radio_on_`)) {
                config.radioOfficialNotifications = true;
                broadcastGlobalCommand('toggle_radio', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_radio_off_`)) {
                config.radioOfficialNotifications = false;
                broadcastGlobalCommand('toggle_radio', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_radio_filter_on_`)) {
                config.radioImportantFilter = true;
                broadcastGlobalCommand('toggle_radio_filter', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_radio_filter_off_`)) {
                config.radioImportantFilter = false;
                broadcastGlobalCommand('toggle_radio_filter', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_warning_on_`)) {
                config.warningNotifications = true;
                broadcastGlobalCommand('toggle_warning', 'on'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_warning_off_`)) {
                config.warningNotifications = false;
                broadcastGlobalCommand('toggle_warning', 'off'); // FIX: рассылаем остальным ботам
                sendWelcomeMessage(true);
            } else if (message.startsWith(`global_afk_n_`)) {
                showAFKNightModesMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`afk_n_with_pauses_`)) {
                showAFKWithPausesSubMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith(`afk_n_without_pauses_`)) {
                if (config.autoReconnectEnabled) {
                    showAFKReconnectMenu(chatId, messageId, callbackUniqueId, 'none');
                } else {
                    activateAFKWithMode('none', false, 'q', chatId, messageId);
                }
            } else if (message.startsWith(`afk_n_fixed_`)) {
                if (config.autoReconnectEnabled) {
                    showAFKReconnectMenu(chatId, messageId, callbackUniqueId, 'fixed');
                } else {
                    activateAFKWithMode('fixed', false, 'q', chatId, messageId);
                }
            } else if (message.startsWith(`afk_n_random_`)) {
                if (config.autoReconnectEnabled) {
                    showAFKReconnectMenu(chatId, messageId, callbackUniqueId, 'random');
                } else {
                    activateAFKWithMode('random', false, 'q', chatId, messageId);
                }
            } else if (message.startsWith("admin_reply_")) {
                const requestMsg = `✉️ Введите ответ для ${displayName}:`;
                _abortPollAndRestartFast();
                sendToTelegram(requestMsg, false, { force_reply: true }, (chatId, msgId) => {
                    globalState.pendingPromptIds[msgId] = 'reply';
                });
            } else if (message.startsWith("move_forward_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvGo(0, 1);
                    sendMovementNotice(`🚶 <b>Движение вперед на 0.5 сек для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать движение вперед\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_back_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvGo(0, -1);
                    sendMovementNotice(`🚶 <b>Движение назад на 0.5 сек для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать движение назад\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_left_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvGo(-1, 0);
                    sendMovementNotice(`🚶 <b>Движение влево на 0.5 сек для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать движение влево\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_right_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvGo(1, 0);
                    sendMovementNotice(`🚶 <b>Движение вправо на 0.5 сек для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать движение вправо\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_jump_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvKeyTap("<Keyboard>/leftShift", 500);
                    sendMovementNotice(`🆙 <b>Прыжок выполнен для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать прыжок\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_punch_")) {
                const isNotif = message.endsWith('_notification');
                try {
                    _mvKeyTap("<Mouse>/leftButton", 100);
                    sendMovementNotice(`👊 <b>Удар выполнен для ${displayName}</b>`);
                    showMovementControlsMenu(chatId, messageId, isNotif);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось симулировать удар\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            } else if (message.startsWith("move_sit_") || message.startsWith("move_stand_")) {
                const isNotif = message.endsWith('_notification');
                const wantSit = message.startsWith("move_sit_");
                const sitWord = wantSit ? 'Сесть' : 'Встать';
                try {
                    _mvToggleCrouch(wantSit);
                    sendMovementNotice(`✅ <b>Команда "${sitWord}" отправлена ${displayName}</b>`);
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось отправить команду "${sitWord}"\n<code>${err.message}</code>`;
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
                showMovementControlsMenu(chatId, messageId, isNotif);   // кнопку перерисовываем всегда, даже если уведомление упало
            } else if (message.startsWith("back_to_notification_")) {
                _ctlBackToBase(chatId, messageId);
            } else if (message.startsWith("pause_enter_")) {
                // Уйти на паузу
                try {
                    openInterface("PauseMenu");
                    sendToTelegram(`⏸️ <b>Вошли в паузу (${displayName})</b>`, true, null);
                } catch(e) {
                    sendToTelegram(`❌ <b>Ошибка паузы (${displayName}):</b> ${e.message}`, false, null);
                }
                editMessageReplyMarkup(chatId, messageId, getNotificationReplyMarkup());
            } else if (message.startsWith("pause_exit_")) {
                // Выйти с паузы
                try {
                    closeInterface("PauseMenu");
                    sendToTelegram(`▶️ <b>Вышли из паузы (${displayName})</b>`, true, null);
                } catch(e) {
                    sendToTelegram(`❌ <b>Ошибка выхода из паузы (${displayName}):</b> ${e.message}`, false, null);
                }
                editMessageReplyMarkup(chatId, messageId, getNotificationReplyMarkup());
            } else if (message.startsWith("autologin_off_")) {
                // Отключиться от сервера (/rec off), автовход не трогаем
                hbGoOffline();
                sendToTelegram(HB_OFF_TEXT(displayName), false, null);
                editMessageReplyMarkup(chatId, messageId, getNotificationReplyMarkup());
            } else if (message.startsWith("autologin_on_")) {
                // Зайти обратно (/rec 5), автовход как был
                hbComeBack();
                sendToTelegram(HB_ON_TEXT(displayName), false, null);
                editMessageReplyMarkup(chatId, messageId, getNotificationReplyMarkup());
            } else if (message.startsWith("show_local_soob_options_")) {
                showLocalSoobOptionsMenu(chatId, messageId);
            } else if (message.startsWith("show_local_mesto_options_")) {
                showLocalMestoOptionsMenu(chatId, messageId);
            } else if (message.startsWith("show_local_radio_options_")) {
                showLocalRadioOptionsMenu(chatId, messageId);
            } else if (message.startsWith("show_local_warning_options_")) {
                showLocalWarningOptionsMenu(chatId, messageId);
            } else if (message.startsWith("show_local_kac_options_")) {
                // legacy — редирект на ВКЛ/ВЫКЛ KAC для этого аккаунта
                showFuncKacMenu(chatId, messageId, 'local', callbackUniqueId);
            } else if (message.startsWith("local_kac_on_")) {
                config.kacAutoReply = true;
                sendToTelegram(`🛡️ <b>Автоответ КАЧ/ЗП включён для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_kac_off_")) {
                config.kacAutoReply = false;
                sendToTelegram(`🛡️ <b>Автоответ КАЧ/ЗП отключён для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_soob_on_")) {
                config.govMessagesEnabled = true;
                sendToTelegram(`🔔 <b>Уведомления от сотрудников фракции включены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_soob_off_")) {
                config.govMessagesEnabled = false;
                sendToTelegram(`🔕 <b>Уведомления от сотрудников фракции отключены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_mesto_on_")) {
                config.trackLocationRequests = true;
                sendToTelegram(`📍 <b>Отслеживание запросов местоположения включено для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_mesto_off_")) {
                config.trackLocationRequests = false;
                sendToTelegram(`🔕 <b>Отслеживание запросов местоположения отключено для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_radio_on_")) {
                config.radioOfficialNotifications = true;
                sendToTelegram(`🔔 <b>Рация (все сообщения) включена для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_radio_off_")) {
                config.radioOfficialNotifications = false;
                sendToTelegram(`🔕 <b>Рация (все сообщения) отключена для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_radio_filter_on_")) {
                config.radioImportantFilter = true;
                sendToTelegram(`🎯 <b>Фильтр рации (строй/место/ID) включён для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_radio_filter_off_")) {
                config.radioImportantFilter = false;
                sendToTelegram(`🚫 <b>Фильтр рации (строй/место/ID) отключён для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_warning_on_")) {
                config.warningNotifications = true;
                sendToTelegram(`🔔 <b>Уведомления о выговорах включены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_warning_off_")) {
                config.warningNotifications = false;
                sendToTelegram(`🔕 <b>Уведомления о выговорах отключены для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
            } else if (message.startsWith("local_pause_toggle_")) {
                // Переключение паузы из меню Функции
                const isPaused = !!window.getInterfaceStatus("PauseMenu");
                try {
                    if (isPaused) {
                        closeInterface("PauseMenu");
                        sendToTelegram(`▶️ <b>Вышли из паузы (${displayName})</b>`, true, null);
                    } else {
                        openInterface("PauseMenu");
                        sendToTelegram(`⏸️ <b>Вошли в паузу (${displayName})</b>`, true, null);
                    }
                } catch(e) {
                    sendToTelegram(`❌ <b>Ошибка паузы (${displayName}):</b> ${e.message}`, false, null);
                }
                showFunctionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith("local_autologin_toggle_")) {
                // legacy — переключение связи (теперь через func_action_autologin_): отключиться / зайти
                if (!hbOfflineByButton()) {
                    hbGoOffline();
                    sendToTelegram(HB_OFF_TEXT(displayName), false, null);
                } else {
                    hbComeBack();
                    sendToTelegram(HB_ON_TEXT(displayName), false, null);
                }
                showFunctionsMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith('show_notif_scope_select_')) {
                showNotifScopeSelectMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith('show_notif_menu_local_')) {
                showNotifSettingsMenu(chatId, messageId, callbackUniqueId, 'local');
            } else if (message.startsWith('show_notif_menu_global_')) {
                showNotifSettingsMenu(chatId, messageId, callbackUniqueId, 'global');
            } else if (message.startsWith('show_notif_menu_')) {
                // legacy — редирект на выбор скоупа
                showNotifScopeSelectMenu(chatId, messageId, callbackUniqueId);
            } else if (message.startsWith('show_notif_type_')) {
                const _after = message.replace('show_notif_type_', '');
                const _type  = _after.substring(0, _after.indexOf('_'));
                showNotifTypeMenu(chatId, messageId, _type, callbackUniqueId);
            } else if (message.startsWith('notif_scope_')) {
                const _p     = message.replace('notif_scope_', '').split('_');
                const _type  = _p[0];
                const _action= _p[1];
                showNotifScopeMenu(chatId, messageId, _type, _action, callbackUniqueId);
            } else if (message.startsWith('notif_apply_')) {
                const _p     = message.replace('notif_apply_', '').split('_');
                const _scope = _p[0];           // "local" | "global"
                const _type  = _p[1];           // "p"|"soob"|"mesto"|"radio"|"radiofilter"|"warning"|"kac"
                const _action= _p[2];           // "on" | "off"
                const _isOn  = _action === 'on';
                const _label = _scope === 'global' ? 'для всех аккаунтов' : `для ${displayName}`;
                // 1. Применяем настройку локально (config)
                // При global-scope: sendToTelegram пропускаем — handleGlobalBroadcastCommand сам отправит тихое сообщение
                switch (_type) {
                    case 'p':
                        config.paydayNotifications = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '🔔' : '🔕'} <b>Уведомления о PayDay ${_isOn ? 'включены' : 'отключены'} ${_label}</b>`, false, null);
                        break;
                    case 'soob':
                        config.govMessagesEnabled = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '🔔' : '🔕'} <b>Уведомления от сотрудников фракции ${_isOn ? 'включены' : 'отключены'} ${_label}</b>`, false, null);
                        break;
                    case 'mesto':
                        config.trackLocationRequests = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '📍' : '🔕'} <b>Отслеживание местоположения ${_isOn ? 'включено' : 'отключено'} ${_label}</b>`, false, null);
                        break;
                    case 'radio':
                        config.radioOfficialNotifications = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '📡' : '🔕'} <b>Рация (все сообщения) ${_isOn ? 'включена' : 'отключена'} ${_label}</b>`, false, null);
                        break;
                    case 'radiofilter':
                        config.radioImportantFilter = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '🎯' : '🚫'} <b>Фильтр рации (строй/место/ID) ${_isOn ? 'включён' : 'отключён'} ${_label}</b>`, false, null);
                        break;
                    case 'warning':
                        config.warningNotifications = _isOn;
                        if (_scope === 'local') sendToTelegram(`${_isOn ? '🔔' : '🔕'} <b>Уведомления о выговорах ${_isOn ? 'включены' : 'отключены'} ${_label}</b>`, false, null);
                        break;
                    case 'kac':
                        config.kacAutoReply = _isOn;
                        if (_scope === 'local') sendToTelegram(`🛡️ <b>Автоответ КАЧ/ЗП ${_isOn ? 'ВКЛ' : 'ВЫКЛ'} ${_label}</b>`, false, null);
                        break;
                }
                // 2. Для global — рассылаем остальным ботам
                if (_scope === 'global') {
                    const _cmdMap = {
                        'p':           'toggle_payday',
                        'soob':        'toggle_soob',
                        'mesto':       'toggle_mesto',
                        'radio':       'toggle_radio',
                        'radiofilter': 'toggle_radio_filter',
                        'warning':     'toggle_warning',
                        'kac':         'toggle_kac'
                    };
                    const _broadcastCmd = _cmdMap[_type];
                    if (_broadcastCmd) {
                        handleGlobalBroadcastCommand(_broadcastCmd, _action); // FIX: применяем у себя (бот не получает свои собственные сообщения)
                        broadcastGlobalCommand(_broadcastCmd, _action);
                    }
                }
                // Показываем обновлённое меню настроек с актуальными статусами (сохраняем scope)
                showNotifSettingsMenu(chatId, messageId, callbackUniqueId, _scope);
            } else if (message.startsWith('show_welcome_settings_')) {
                // Кнопка "🔔 Настройки" — раскрываем блок настроек в welcome-сообщении
                globalState.welcomeShowSettings = true;
                sendWelcomeMessage(true);
            } else if (message.startsWith('hide_welcome_settings_')) {
                // Кнопка "🙈 Скрыть настройки" — скрываем блок настроек в welcome-сообщении
                globalState.welcomeShowSettings = false;
                sendWelcomeMessage(true);
            } else if (message.startsWith('prison_reconnect_')) {
                // Кнопка "Зайти" — /rec 5, автовход как был
                debugLog(`[PRISON] "Зайти" нажата — отправляем /rec 5`);
                sendToTelegram(HB_ON_TEXT(displayName), false, null);
                deleteMessage(chatId, messageId);
                hbComeBack();
            } else if (message.startsWith('prison_off_')) {
                // Кнопка "Отключиться" (после досрочного освобождения) — /rec off, автовход не трогаем
                debugLog(`[PRISON] "Отключиться" нажата — отправляем /rec off`);
                sendToTelegram(HB_OFF_TEXT(displayName), false, null);
                deleteMessage(chatId, messageId);
                hbGoOffline();
            } else if (message.startsWith('prison_quit_')) {
                // Кнопка "Выйти с игры" — /q
                debugLog(`[PRISON] "Выйти с игры" нажата — отправляем /q`);
                sendToTelegram(`🚪 <b>Выходим из игры (${displayName})</b>`, false, null);
                deleteMessage(chatId, messageId);
                sendChatInput("/q");
            } else if (message.startsWith('show_otygrovka_options_')) {
                // legacy — редирект на scope-меню отыгровки
                showFuncScopeMenu(chatId, messageId, 'otygrovka', callbackUniqueId);
            } else if (message.startsWith('otygrovka_on_')) {
                // Включаем авто-режим отыгровки — /c 60 считывает начальное время,
                // затем трекинг сам считает in-game секунды и выходит в :59:20
                globalState.otygrovkaAuto = true;    // Авто-цикл активен
                globalState.otygrovkaMode = true;    // Ждём диалог /c 60
                window._awaitC60Dialog    = true;
                window._awaitAnimInteraction = true;
                sendChatInput("/c 60");
                sendChatInput("/anim 1 1");
                debugLog('[OTYGROVKA] Авто-цикл ВКЛ. /c 60 + /anim 1 1 отправлены — ждём диалог «Точное время»');
                showOtygrovkaMenu(chatId, messageId);
            } else if (message.startsWith('otygrovka_off_')) {
                // Полностью останавливаем авто-цикл
                globalState.otygrovkaAuto = false;
                globalState.otygrovkaMode = false;
                window._awaitC60Dialog    = false;
                stopOtygrovkaTracking();
                // Если отыгровка отключила нас в ожидании :59:20 — заходим обратно (/rec 5)
                const _otyBack = otygrovkaReturnIfOffline();
                sendToTelegram(`⏹️ <b>Отыгровка остановлена (${displayName})</b>` + (_otyBack ? '\n🟢 Заходим обратно (/rec 5)' : ''), false, null);
                showOtygrovkaMenu(chatId, messageId);
            } else if (message.startsWith('local_account_info_')) {
                // Одно объединённое сообщение — тот же формат что и в welcome-сообщении
                // Сначала тихо перечитываем профиль (без открытия меню, до ~7 с), потом показываем свежие данные
                const _showAccInfo = function () {
                    try {
                        const infoBlock = buildWelcomeAccountInfo();
                        sendToTelegram(
                            `📊 <b>Информация об аккаунте (${displayName})</b>${infoBlock}`,
                            false, null
                        );
                    } catch (err) {
                        sendToTelegram(`❌ <b>Ошибка получения инфо (${displayName}):</b>\n<code>${err.message}</code>`, false, null);
                    }
                };
                if (typeof window._hassleRefreshProfile === 'function') window._hassleRefreshProfile(_showAccInfo);
                else _showAccInfo();
            } else if (message.startsWith('global_reload_script_')) {
                // Показываем выбор: этот аккаунт или все
                callbackUniqueId = message.replace('global_reload_script_', '');
                if (callbackUniqueId === uniqueId) {
                    const reloadMarkup = {
                        inline_keyboard: [
                            [
                                createButton("🔄 Этот аккаунт", `reload_this_${uniqueId}`),
                                createButton("🔄 Все аккаунты", `reload_all_${uniqueId}`)
                            ],
                            [createButton("⬅️ Назад", `show_controls_${uniqueId}`)]
                        ]
                    };
                    editMessageText(chatId, messageId,
                        `🔄 <b>Перезагрузка скрипта</b>\n\n` +
                        `• <b>Этот аккаунт</b> — только ${displayName}\n` +
                        `• <b>Все аккаунты</b> — broadcast всем`,
                        reloadMarkup
                    );
                }
            } else if (message.startsWith('reload_this_')) {
                // Перезагрузить только этот аккаунт
                callbackUniqueId = message.replace('reload_this_', '');
                if (callbackUniqueId === uniqueId) {
                    reloadCurrentAccount();
                }
            } else if (message.startsWith('reload_all_')) {
                // Перезагрузить все аккаунты через broadcast
                callbackUniqueId = message.replace('reload_all_', '');
                if (callbackUniqueId === uniqueId) {
                    reloadAllAccounts();
                }
            } else if (message.startsWith('send_rec_cmd_')) {
                // Кнопка "Отправить /rec 5" из уведомления rate-limit / disconnect
                callbackUniqueId = message.replace('send_rec_cmd_', '');
                if (callbackUniqueId === uniqueId) {
                    deleteMessage(chatId, messageId);
                    sendChatInput('/rec 5');
                    debugLog('[RateLimit] Отправлен /rec 5 по кнопке из Telegram');
                }
            }
            // answerCallbackQuery уже вызван в самом начале блока callback_query
        }
    }
}
// END TELEGRAM COMMANDS MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: USER REGISTRATION                               ║
// ║  Описание: Регистрация пользователя при подключении      ║
// ║  Зависимости: config, displayName, debugLog,             ║
// ║               sendToTelegram                             ║
// ╚══════════════════════════════════════════════════════════╝
// START USER REGISTRATION MODULE //
function registerUser() {
    if (!config.accountInfo.nickname) {
        debugLog('Ник не определен, регистрация отложена');
        return;
    }
    config.activeUsers[config.accountInfo.nickname] = config.accountInfo.nickname;
    debugLog(`Пользователь ${displayName} зарегистрирован локально`);
}
// END USER REGISTRATION MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: MESSAGE PROCESSING                              ║
// ║  Описание: Обработка системных сообщений чата            ║
// ║             (PayDay, зарплата, кик, варн и др.)          ║
// ║  Зависимости: config, globalState, displayName,          ║
// ║               debugLog, sendToTelegram, createButton,    ║
// ║               getNotificationReplyMarkup,                ║
// ║               sendAdminSpamAlert, stopAFKCycle           ║
// ╚══════════════════════════════════════════════════════════╝
// START MESSAGE PROCESSING MODULE //
function isNonRPMessage(message) {
    return message.includes('((') && message.includes('))');
}
// Фильтр системных сообщений рации (Приказ от, Часовой и т.д.) — не отправлять в Telegram
const SYSTEM_RADIO_PATTERNS = [
    /^\[R\]\s+Приказ от\s/i,
    /^\[R\]\s+Часовой\s*:/i,
];
function isSystemRadioMessage(message) {
    return SYSTEM_RADIO_PATTERNS.some(pattern => pattern.test(message));
}
// Проверяет, является ли радиосообщение "важным":
// строй/сбор, местоположение, или упоминание ID игрока из HUD
function isImportantRadioMessage(msg) {
    const lower = msg.toLowerCase();

    // Ключевые слова строя/сбора
    const stroiKeywords = ['строй', 'сбор', 'готовность', 'конф'];
    // Ключевые слова местоположения
    const locationKeywords = ['местоположение', 'место', 'позиция', 'координаты', 'локация'];

    if (stroiKeywords.some(kw => lower.includes(kw))) return true;
    if (locationKeywords.some(kw => lower.includes(kw))) return true;

    // Проверка по ID из HUD — если ещё не получен, пропускаем эту проверку
    if (config.lastPlayerId) {
        const idPlain  = config.lastPlayerId.toString().replace(/-/g, ''); // напр. '232'
        const idDashed = idPlain.split('').join('-');                       // напр. '2-3-2'
        if (msg.includes(idPlain) || msg.includes(idDashed)) return true;
    }

    return false;
}
function getRankKeywords() {
    if (!config.currentFaction || !factions[config.currentFaction]) return [];
    return getFactionRankEntries(factions[config.currentFaction]).map(e => e[1]);
}
function getHighRankKeywords() {
    if (!config.currentFaction || !factions[config.currentFaction]) return [];
    const faction = factions[config.currentFaction];
    const threshold = faction.highRankThreshold !== undefined ? faction.highRankThreshold : 6;
    return getFactionRankEntries(faction)
        .filter(e => e[0] >= threshold)
        .map(e => e[1]);
}
// Возвращает все звания высокого ранга из ВСЕХ фракций (для проверки рации)
// Порог берётся из highRankThreshold фракции (по умолчанию 6)
function getAllHighRankKeywords() {
    const highRanks = [];
    for (const faction in factions) {
        const f = factions[faction];
        const threshold = f.highRankThreshold !== undefined ? f.highRankThreshold : 6;
        getFactionRankEntries(f).forEach(e => {
            if (e[0] >= threshold) highRanks.push(e[1]);
        });
    }
    return highRanks;
}
// Проверяет, отправлено ли радиосообщение игроком с 6-10 рангом (любой фракции)
// Формат: [R] <Звание> <Ник>[ID]: текст  или  [R] <Звание> [{цвет}Фракция{цвет}] <Ник>[ID]: текст
function isHighRankRadioMessage(msg) {
    const radioMatch = msg.match(/^\[R\]\s+(.+)/i);
    if (!radioMatch) return false;
    const afterR = radioMatch[1].toLowerCase();
    const highRanks = getAllHighRankKeywords();
    // Сортируем по убыванию длины, чтобы "заместитель глав врача" проверялось раньше "заместитель"
    highRanks.sort((a, b) => b.length - a.length);
    return highRanks.some(rank => {
        // После звания должен идти пробел или двоеточие (не вхождение внутри слова)
        return afterR.startsWith(rank + ' ') || afterR.startsWith(rank + ':');
    });
}
function checkRoleAndActionConditions(lowerCaseMessage) {
    const rankKeywords = getRankKeywords();
    const hasRoleKeyword = rankKeywords.some(keyword => lowerCaseMessage.includes(keyword));
    const hasActionKeyword = (
        lowerCaseMessage.indexOf("место") !== -1 ||
        lowerCaseMessage.indexOf("ваше") !== -1 ||
        lowerCaseMessage.indexOf("жетон") !== -1
    );
    return hasRoleKeyword && hasActionKeyword;
}
function checkAFKConditions(msg, lowerCaseMessage) {
    if (!config.afkSettings.active) return false;
    const hasConditions = checkRoleAndActionConditions(lowerCaseMessage);
    const hasID = config.afkSettings.formats.some(format => msg.includes(format));
    return hasConditions && hasID;
}
function checkLocationRequest(msg, lowerCaseMessage, chatRadius) {
    if (!config.trackLocationRequests && !isTargetingPlayer(msg)) {
        return false;
    }
    const rankKeywords = getRankKeywords();
    const hasRoleKeyword = rankKeywords.some(keyword => lowerCaseMessage.includes(keyword));
    const hasActionKeyword = config.locationKeywords.some(word => lowerCaseMessage.includes(word.toLowerCase()));
    const isValid = hasRoleKeyword && hasActionKeyword;
   
    // Добавляем фильтр по радиусу чата (игнорируем UNKNOWN или SELF)
    const validRadius = (chatRadius === CHAT_RADIUS.RADIO || chatRadius === CHAT_RADIUS.CLOSE);
   
    return isValid && validRadius;
}
function isTargetingPlayer(msg) {
    if (!config.lastPlayerId) return false;
    const idFormats = [
        config.lastPlayerId,
        config.lastPlayerId.split('').join('-')
    ];
    // Проверяем наличие в контексте, например "[ID]" или "ID"
    return idFormats.some(format => msg.match(new RegExp(`\\[${format}\\]|\\b${format}\\b`)));
}
// Собирает чек PayDay в том же виде, как он приходит в игровой чат (цветовые коды убраны)
const PAYDAY_CHECK_SEPARATOR = '______________________';
function buildPayDayCheckText(bodyLines) {
    const lines = ['   БАНКОВСКИЙ ЧЕК', PAYDAY_CHECK_SEPARATOR, ' ']
        .concat(bodyLines.filter(Boolean))
        .concat([PAYDAY_CHECK_SEPARATOR]);
    return lines.map(l => l.replace(/</g, '&lt;')).join('\n');
}
function processSalaryAndBalance(msg) {
    if (!config.paydayNotifications) {
        debugLog('PayDay пропущен: уведомления выкл');
        return;
    }
    const plainMsg = msg.replace(/\{[A-Fa-f0-9]{6}\}/g, '').trim();
    
    // Отрицательные сценарии — тот же чек, но с одной строкой от сервера
    const negativeLines = [
        "Для получения зарплаты необходимо находиться в игре минимум 25 минут",
        "Вы не должны находиться на паузе для получения зарплаты",
        "Для получения опыта необходимо находиться в игре минимум 10 минут"
    ];
    const negLine = negativeLines.find(t => msg.includes(t));
    if (negLine) {
        debugLog(`Обнаружено предупреждение PayDay: ${negLine}`);
        sendToTelegram(`- PayDay | ${displayName}:\n${buildPayDayCheckText([negLine])}`);
        config.lastSalaryInfo = null;
        return;
    }
    
    // Строки чека, которые идут ДО «Зарплата:» (TeamWarehouse:GiveWage и OnPayDay) — запоминаем дословно:
    //  «Ваша организация получила санкции (-N процентов) от перераспределения средств правительства.»
    //  «Ваша организация получила бонус (+N процентов) от перераспределения средств правительства.»
    //  «Зарплата не была начислена из-за отсутствия средств в казне правительства.»
    //  «Админ зарплата: N руб [и N донат-монет]»,  «Премия: N руб»
    if (/^Ваша организация получила\s*(бонус|санкции)\s*\(/i.test(plainMsg) ||
        /^Зарплата не была начислена из-за отсутствия средств в казне правительства/i.test(plainMsg)) {
        config.lastSalaryInfo = config.lastSalaryInfo || {};
        config.lastSalaryInfo.govLine = plainMsg;
        debugLog(`[PAYDAY] ${plainMsg}`);
    }
    if (/^Админ зарплата:\s*[\d.]+\s*руб/.test(plainMsg)) {
        config.lastSalaryInfo = config.lastSalaryInfo || {};
        config.lastSalaryInfo.adminLine = plainMsg;
    }
    if (/^Премия:\s*[\d.]+\s*руб/.test(plainMsg)) {
        config.lastSalaryInfo = config.lastSalaryInfo || {};
        config.lastSalaryInfo.premiumLine = plainMsg;
    }
    
    // Regex для зарплаты с учетом цветовых кодов
    // Ищем: Зарплата: {цвет}число руб
    const salaryMatch = msg.match(/Зарплата:\s*\{[A-Fa-f0-9]{6}\}([\d.]+)\s*руб/);
    if (salaryMatch) {
        const salary = salaryMatch[1]; // Оставляем как есть с точками
        debugLog(`Зарплата спарсена: ${salary}`);
        config.lastSalaryInfo = config.lastSalaryInfo || {};
        config.lastSalaryInfo.salary = salary;
        config.lastSalaryInfo.salaryLine = plainMsg;
        config.lastSalaryInfo.time = getCurrentTimeString();
        debugLog(`Обнаружена зарплата: ${salary} руб`);
        // Для подсчета totalSalary убираем точки
        config.afkCycle.totalSalary += parseInt(salary.replace(/\./g, ''));
        updateAFKStatus();
    }
    
    // Regex для баланса с учетом цветовых кодов
    // Ищем: Текущий баланс счета: {цвет}число руб
    const balanceMatch = msg.match(/Текущий баланс счета:\s*\{[A-Fa-f0-9]{6}\}([\d.]+)\s*руб/);
    if (balanceMatch) {
        const balance = balanceMatch[1]; // Оставляем как есть с точками
        debugLog(`Баланс спарсен: ${balance}`);
        config.lastSalaryInfo = config.lastSalaryInfo || {};
        config.lastSalaryInfo.balance = balance;
        config.lastSalaryInfo.balanceLine = plainMsg;
        debugLog(`Обнаружен баланс счета: ${balance} руб`);
    }
    
    if (config.lastSalaryInfo && config.lastSalaryInfo.salary && config.lastSalaryInfo.balance) {
        const info = config.lastSalaryInfo;
        // Полный чек в том же порядке, что и в игре
        let message = `+ PayDay | ${displayName}:\n` + buildPayDayCheckText([
            info.govLine, info.adminLine, info.premiumLine, info.salaryLine, info.balanceLine
        ]);
        
        if (config.afkCycle.active) {
            message += getAFKStatusText();
            config.afkCycle.statusMessageIds.forEach(({ chatId, messageId }) => {
                deleteMessage(chatId, messageId);
            });
            config.afkCycle.statusMessageIds = [];
            
            globalState.lastPaydayMessageIds.forEach(({ chatId, messageId }) => {
                deleteMessage(chatId, messageId);
            });
            globalState.lastPaydayMessageIds = [];
        }
        
        sendToTelegram(message);
        config.lastSalaryInfo = null;

        // Если ждём PayDay после строя — выходим из игры НЕМЕДЛЕННО
        if (waitingForPayDay) {
            debugLog('PayDay получен во время ожидания после строя — выходим немедленно');
            exitAfterStroiPayDay('processSalaryAndBalance');
        }

        // Если отыгровка в авто-режиме — сбрасываем счётчик и ждём нового спавна
        if (globalState.otygrovkaAuto) {
            debugLog('[OTYGROVKA] PayDay получен — сбрасываем цикл, ждём спавна для нового трекинга');
            otygrovkaResetAfterPayday();
        }
    }
}
function checkGovMessageConditions(msg, senderName, senderId) {
    if (!config.govMessagesEnabled) return false;
    const lowerMsg = msg.toLowerCase();
    const hasKeyword = config.govMessageKeywords.some(keyword =>
        lowerMsg.includes(keyword.toLowerCase())
    );
    const trackerKey = `${senderName}_${senderId}`;
    const now = Date.now();
    let tracker = config.govMessageTrackers[trackerKey];
    if (!tracker) {
        tracker = {
            count: 1,
            lastMessageTime: now,
            cooldownEnd: 0
        };
        config.govMessageTrackers[trackerKey] = tracker;
        return true;
    }
    if (hasKeyword && tracker.cooldownEnd > 0) {
        debugLog(`Ключевое слово найдено — снимаем блокировку для ${senderName}`);
        tracker.cooldownEnd = 0;
        tracker.count = 1;
        return true;
    }
    if (now < tracker.cooldownEnd) {
        return false;
    }
    if (now - tracker.lastMessageTime > config.govMessageCooldown) {
        tracker.count = 1;
        tracker.lastMessageTime = now;
        return true;
    }
    tracker.count++;
    tracker.lastMessageTime = now;
    if (tracker.count > config.govMessageThreshold) {
        tracker.cooldownEnd = now + config.govMessageCooldown;
        debugLog(`Блокируем уведомления от ${senderName} на 6 минут`);
        return false;
    }
    return true;
}
// END MESSAGE PROCESSING MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: CHAT MONITOR                                    ║
// ║  Описание: Перехват чата игры, маршрутизация сообщений.  ║
// ║             Включает:                                    ║
// ║               • Smart Stroi System (строй-реконнект)     ║
// ║               • Prison Module (режим тюрьмы, скин 50)   ║
// ║  Зависимости: config, globalState, factions,             ║
// ║               displayName, uniqueId, CHAT_RADIUS,        ║
// ║               debugLog, sendToTelegram, createButton,    ║
// ║               getNotificationReplyMarkup,                ║
// ║               sendAdminSpamAlert, processMessage,        ║
// ║               normalizeToCyrillic, sendChatInput,        ║
// ║               autoLoginConfig, OnChatAddMessage (hook)   ║
// ╚══════════════════════════════════════════════════════════╝
// START CHAT MONITOR MODULE //
// ==================== SMART STROI SYSTEM ====================

// Флаг для отслеживания ожидания PayDay
let waitingForPayDay = false;
let stroiReconnectTimer = null;
let payDayResetTimer = null;
let stroiKeepAliveTimer = null;  // Таймер для повторных /rec 5 пока ждём на авторизации
let stroiAutoLoginTimer = null;  // Таймер для включения автовхода перед PayDay

// Функция для получения текущих минут
function getCurrentMinutes() {
    return new Date().getMinutes();
}

// Функция для проверки, скоро ли PayDay (в пределах 7 минут до :00)
function isPayDayApproaching() {
    const currentMinutes = getCurrentMinutes();
    // PayDay только с 53 по 59 минуту включительно
    // НЕ в 0-6 минут нового часа
    return currentMinutes >= 53 && currentMinutes <= 59;
}

// Функция для сброса флага PayDay
function resetPayDayFlag() {
    waitingForPayDay = false;
    if (payDayResetTimer) { clearTimeout(payDayResetTimer); payDayResetTimer = null; }
    if (stroiKeepAliveTimer) { clearTimeout(stroiKeepAliveTimer); stroiKeepAliveTimer = null; }
    if (stroiAutoLoginTimer) { clearTimeout(stroiAutoLoginTimer); stroiAutoLoginTimer = null; }
    if (stroiReconnectTimer) { clearTimeout(stroiReconnectTimer); stroiReconnectTimer = null; }
    debugLog('Флаг ожидания PayDay сброшен');
}

// Функция для получения времени до следующего PayDay в миллисекундах
function getTimeUntilPayDay() {
    const now = new Date();
    const currentMinutes = now.getMinutes();
    const currentSeconds = now.getSeconds();
    
    let minutesUntilPayDay;
    if (currentMinutes === 0) {
        minutesUntilPayDay = 0;
    } else {
        minutesUntilPayDay = 60 - currentMinutes;
    }
    
    const secondsUntilPayDay = minutesUntilPayDay * 60 - currentSeconds;
    return secondsUntilPayDay * 1000;
}

// На строе: отключаемся «/rec off» (нативный мод: камера в воздух + разрыв соединения, переподключения нет), автовход не трогаем.
// holdMs — на сколько мы заведомо оффлайн: пока окно не кончилось, «Вы были отключены / Потеряно соединение» не считаются событием
// (Code.js → __recOwnDisconnect, Dress.js → подтверждение обрыва). Вернуться — обычным «/rec 5».
const STROI_FAR_RETURN_MS = 5 * 60 * 1000;   // до PayDay далеко: через сколько возвращаемся
function stroiGoOffline(holdMs) {
    window.__recDisconnectUntil = Math.max(window.__recDisconnectUntil || 0, Date.now() + (holdMs || 0) + 5000);
    sendChatInput("/rec off");
}

// Улучшенная функция реконнекта при строе
function performStroiReconnect(msg) {
    const now = new Date();
    const currentMinutes = now.getMinutes();
    const currentSeconds = now.getSeconds();
    const msgHtml = msg ? `\n<code>${msg.replace(/</g, '&lt;')}</code>` : '';

    // Если уже ждём PayDay - игнорируем повторные сообщения о строе
    if (waitingForPayDay) {
        debugLog(`Игнорируем повторное сообщение о строе - уже ждём PayDay`);
        sendToTelegram(
            `🔕 <b>Повторный строй проигнорирован (${displayName})</b>\n` +
            `💰 Уже ждём PayDay, реконнект запланирован`,
            true, null
        );
        return;
    }

    if (isPayDayApproaching()) {
        const timeToPayDay = getTimeUntilPayDay();
        const minutesLeft = Math.ceil(timeToPayDay / 60000);

        waitingForPayDay = true;

        payDayResetTimer = setTimeout(() => {
            resetPayDayFlag();
            debugLog('Автоматический сброс флага PayDay по таймауту');
        }, timeToPayDay + 2 * 60 * 1000);

        const timeToReconnect = Math.max(1000, timeToPayDay - 60 * 1000);

        // ШАГ 1: Немедленно отключаемся от сервера (/rec off: камера в воздух + разрыв, без переподключения). Автовход НЕ трогаем.
        stroiGoOffline(timeToReconnect);

        sendToTelegram(
            `📢 <b>Строй обнаружен (${displayName})</b>\n` +
            `⏰ До PayDay: ${minutesLeft} мин — отключились от сервера (/rec off)\n` +
            `🔑 Переподключимся (/rec 5) за 60 сек до PayDay` +
            msgHtml,
            false, null
        );

        // ШАГ 2: За 60 секунд до PayDay — просто /rec 5 (автовход всё это время не менялся)
        stroiAutoLoginTimer = setTimeout(() => {
            stroiAutoLoginTimer = null;
            sendChatInput("/rec 5");
            sendToTelegram(
                `🔄 <b>Отправлен /rec 5 (${displayName})</b>\n` +
                `💰 PayDay через ~60 сек — входим в игру`,
                false, null
            );
        }, timeToReconnect);

    } else {
        // До PayDay далеко — стандартный реконнект
        const actionText = config.autoReconnectEnabled
            ? `🔌 /rec off — отключились от сервера, вернёмся через 5 мин (/rec 5)`
            : `🚪 /q отправлен`;

        sendToTelegram(
            `📢 <b>Строй обнаружен (${displayName})</b>\n` +
            `🕐 До PayDay: ${60 - currentMinutes} мин\n` +
            `${actionText}` +
            msgHtml,
            false, null
        );

        setTimeout(() => {
            if (config.autoReconnectEnabled) {
                // /rec off сейчас, /rec 5 — через 5 мин; автовход не трогаем
                stroiGoOffline(STROI_FAR_RETURN_MS);
                if (stroiReconnectTimer) clearTimeout(stroiReconnectTimer);
                stroiReconnectTimer = setTimeout(() => {
                    stroiReconnectTimer = null;
                    sendChatInput("/rec 5");
                }, STROI_FAR_RETURN_MS);
            } else {
                performReconnect(STROI_FAR_RETURN_MS, true); // /q — как раньше
            }
        }, 30);
    }
}

// Выход из игры сразу после получения PayDay при строе
function exitAfterStroiPayDay(source) {
    if (!waitingForPayDay) return; // Уже обработано
    debugLog(`exitAfterStroiPayDay вызван из: ${source}`);

    // Останавливаем все таймеры ожидания
    if (stroiReconnectTimer) { clearTimeout(stroiReconnectTimer); stroiReconnectTimer = null; }
    if (stroiKeepAliveTimer) { clearTimeout(stroiKeepAliveTimer); stroiKeepAliveTimer = null; }
    if (stroiAutoLoginTimer) { clearTimeout(stroiAutoLoginTimer); stroiAutoLoginTimer = null; }

    // Немедленно выходим из игры: /rec off (автовход не трогаем)
    stroiGoOffline(2 * 60 * 1000);

    const exitMinutes = getCurrentMinutes();
    const exitSecs = new Date().getSeconds();
    sendToTelegram(
        `💰 <b>PayDay получен — выходим СРАЗУ! (${displayName})</b>\n` +
        `🕐 Время выхода: ${exitMinutes} мин ${exitSecs} сек\n` +
        `🔌 Отправлен /rec off (отключились от сервера)\n` +
        `⏰ Вернёмся через 2 минуты (/rec 5)`,
        false, null
    );

    // Через 2 минуты возвращаемся: просто /rec 5
    setTimeout(() => {
        sendChatInput("/rec 5");

        resetPayDayFlag(); // Сбрасываем флаг ожидания

        sendToTelegram(
            `🔄 <b>Возвращаемся после строя (${displayName})</b>\n` +
            `✅ Отправлен /rec 5\n` +
            `📢 Готовы к новым строям`,
            false, null
        );
    }, 2 * 60 * 1000);
}


// ==================== END SMART STROI SYSTEM ====================
// ==================== PRISON MODULE ====================

// Одиночный запрос /time через рандомную задержку 10–40 сек
function schedulePrisonTimeCheck() {
    const delay = Math.floor(Math.random() * (40000 - 10000 + 1)) + 10000;
    debugLog(`[PRISON] Разовый запрос /time через ${Math.round(delay / 1000)} сек`);
    setTimeout(() => {
        if (globalState.inPrison) {
            sendChatInput("/time");
            debugLog(`[PRISON] Команда /time отправлена`);
        }
    }, delay);
}

// Периодический опрос /time каждые ~30 мин с рандомным смещением ±1–2 мин
function startPrisonTimePolling() {
    stopPrisonTimePolling(); // Сбрасываем предыдущий таймер если был
    function scheduleNext() {
        const baseInterval = 30 * 60 * 1000;                          // 30 минут
        const minOffset    = 60 * 1000;                                // 1 мин
        const maxOffset    = 2 * 60 * 1000;                           // 2 мин
        const offset       = Math.floor(Math.random() * (maxOffset - minOffset + 1)) + minOffset;
        const sign         = Math.random() < 0.5 ? 1 : -1;
        const interval     = baseInterval + sign * offset;
        debugLog(`[PRISON] Следующий /time через ${Math.round(interval / 60000)} мин`);
        globalState.prisonTimeTimer = setTimeout(() => {
            if (globalState.inPrison) {
                sendChatInput("/time");
                debugLog(`[PRISON] Периодический /time отправлен`);
                scheduleNext();
            }
        }, interval);
    }
    scheduleNext();
}

// Остановка периодического опроса
function stopPrisonTimePolling() {
    if (globalState.prisonTimeTimer) {
        clearTimeout(globalState.prisonTimeTimer);
        globalState.prisonTimeTimer = null;
        debugLog(`[PRISON] Периодический опрос /time остановлен`);
    }
}

// Запускается при обнаружении скина 50 (заключённый) — при входе или смене скина
function startPrisonMode() {
    if (globalState.inPrison) return; // Уже в режиме тюрьмы
    globalState.inPrison = true;
    globalState.prisonTimeRequested = false;
    debugLog(`[PRISON] Обнаружен скин заключённого (50). Запускаем режим тюрьмы для ${displayName}`);
    sendToTelegram(`🔒 <b>Находимся в тюрьме (${displayName})</b>\nЗапрашиваем оставшееся время...`, true, null);
    // Первый разовый запрос /time через 10–40 сек
    schedulePrisonTimeCheck();
    // Периодические запросы /time каждые ~30 мин
    startPrisonTimePolling();
}
// ==================== END PRISON MODULE ====================
function initializeChatMonitor() {
    if (typeof sendChatInput === 'undefined') {
        const errorMsg = '❌ <b>Ошибка</b>\nsendChatInput не найден';
        debugLog(errorMsg);
        sendToTelegram(errorMsg, false, null);
        return false;
    }
    window.OnChatAddMessage = function(e, i, t) {
        if (config.debug) {
            const _baseHex = normalizeColor(i).replace('0x', '').toUpperCase();
            const _msgStr  = String(e);
            const _colorRx = /\{([A-Fa-f0-9]{6})\}/g;
            let _lastIdx = 0, _curColor = _baseHex, _m, _out = '';
            while ((_m = _colorRx.exec(_msgStr)) !== null) {
                if (_m.index > _lastIdx) _out += `[${_curColor}]${_msgStr.slice(_lastIdx, _m.index)}`;
                _curColor = _m[1].toUpperCase();
                _lastIdx  = _colorRx.lastIndex;
            }
            _out += `[${_curColor}]${_msgStr.slice(_lastIdx)}`;
            debugLog(_out);
        }
        const msg = String(e);
        const normalizedMsg = normalizeToCyrillic(msg);
        const lowerCaseMessage = normalizedMsg.toLowerCase();
        const currentTime = Date.now();
        const chatRadius = getChatRadius(i);
        // Проверка сообщения "Текущее время:" для AFK
        if (msg.includes("Текущее время:") && config.afkSettings.active) {
            handlePayDayTimeMessage();
        }

        // Проверка сообщения о возобновлении работы сервера для AFK
        if (config.afkSettings.active && config.afkCycle.active && (/Сервер возобновит работу в течени[еи] минуты/i.test(msg) || /Сервер возобновит работу в течени[еи] минуты/i.test(normalizedMsg)) && colorOk(i, 'FFFFFF') /* SendClientMessageToAll(0xFFFFFFFF); в сервере написано «в течении» */) {
            debugLog('Обнаружено сообщение о возобновлении работы сервера!');
            if (config.afkCycle.reconnectEnabled) {
                let restartMessage = `⚡ <b>Автоматически отправлено действие по рестарту (${displayName})</b>\nПо условию AFK ночь: Сервер возобновит работу`;
                if (config.afkCycle.restartAction === 'rec') {
                    hbGoOffline();   // просто отключаемся (/rec off), автовход не трогаем
                    restartMessage = `🔌 <b>Отключились (/rec off) (${displayName})</b>\nПо условию AFK ночь: Сервер возобновит работу. Зайдём через 5 минут (/rec 5)`;
                    setTimeout(() => {
                        hbComeBack();
                        sendToTelegram(`🔄 <b>Отправлен /rec 5 (${displayName})</b>`);
                    }, 5 * 60 * 1000);
                } else {
                    sendChatInput("/q");
                    restartMessage = `⚡ <b>Автоматически отправлено /q (${displayName})</b>\nПо условию AFK ночь: Сервер возобновит работу`;
                }
                if (config.afkCycle.active) {
                    restartMessage += getAFKStatusText();
                    // Удаляем оригинальные статус-сообщения AFK
                    config.afkCycle.statusMessageIds.forEach(({ chatId, messageId }) => {
                        deleteMessage(chatId, messageId);
                    });
                    config.afkCycle.statusMessageIds = [];
                }
                sendToTelegram(restartMessage, false, null);
            } else {
                sendChatInput("/q");
                let restartMessage = `⚡ <b>Автоматически отправлено /q (${displayName})</b>\nПо условию AFK ночь: Сервер возобновит работу`;
                if (config.afkCycle.active) {
                    restartMessage += getAFKStatusText();
                    // Удаляем оригинальные статус-сообщения AFK
                    config.afkCycle.statusMessageIds.forEach(({ chatId, messageId }) => {
                        deleteMessage(chatId, messageId);
                    });
                    config.afkCycle.statusMessageIds = [];
                }
                sendToTelegram(restartMessage, false, null);
            }
        }
        if (lowerCaseMessage.includes("зареспавнил вас") && colorOk(i, '66CC00')) { // сервер: 0x66CC00FF
            debugLog(`Обнаружен респавн для ${displayName}!`);
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(`🔄 <b>Вас зареспавнили!! (${displayName})</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
        }
        // Анти-чит: «Вы были кикнуты по подозрению в читерстве [Код #N]» (anticheat.pwn). Цвет: -1 (0xFFFFFFFF) при server_id == 0, иначе через FixKick — 0xFF6600FF.
        // Старые версии и фермы (farms.pwn, miami_pilot.pwn) шлют без кода и «за подозрение в читерстве».
        // (msg, а не только normalizedMsg: normalizeToCyrillic портит цифры и латиницу — «3»→«З», «t»→«т»)
        const _acKickRe = /Вы были кикнуты (?:по подозрению|за подозрение) в читерстве(?:\s*\[Код\s*#(\d+)\])?/i;
        const acKickMatch = msg.match(_acKickRe) || normalizedMsg.match(_acKickRe);
        if (acKickMatch && colorOk(i, 'FFFFFF', 'FF6600')) {
            debugLog(`Обнаружен кик анти-читом для ${displayName}!`);
            window.__kickNotifiedAt = Date.now();
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(`🚫 <b>Вас кикнул анти-чит! (${displayName})</b>${acKickMatch[1] ? '\nКод: #' + acKickMatch[1] : ''}\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
            setTimeout(() => {
                performReconnect(1 * 60 * 1000);
            }, 30);
        }
        // Кик сервером через FixKick: причину сервер шлёт цветом 0xFF6600FF (new.pwn: stock FixKick). Анти-чит и админ-кик обработаны отдельно.
        // Строки: captcha.pwn, police.pwn, daylight.pwn, new.pwn (AFK-кик, ошибки входа и соединения).
        if (colorOk(i, 'FF6600') && !acKickMatch && Date.now() - (window.__kickNotifiedAt || 0) > 20000) {
            const serverKickReasons = [
                [/Вы были кикнуты за непрохождение защиты от ботов/i, 'Не пройдена защита от ботов'],
                [/Вы были кикнуты за долгое AFK при конвое/i, 'Долгое AFK при конвое'],
                [/Вы кикнуты за AFK/i, 'AFK во время события'],
                [/Превышено максимально допустимое время паузы/i, 'Превышено время паузы (AFK)'],
                [/Ошибка соединения\.\s*Введите \/q/i, 'Ошибка соединения'],
                [/Вы сейчас не можете зайти на игровой сервер/i, 'Вход на сервер сейчас недоступен'],
                [/Ваша версия (?:игры несовместима с сервером|устарела)/i, 'Устаревшая или несовместимая версия игры'],
                [/Введите\s+\/q/i, 'Кик сервером'] // клиент (index3.js, статус DISCONNECT) реагирует на подстроку «Введите /q»
            ];
            const kickHit = serverKickReasons.find(([re]) => re.test(msg) || re.test(normalizedMsg)); // msg первым: «/quit» после normalizeToCyrillic портится
            if (kickHit) {
                debugLog(`Кик сервером: ${kickHit[1]}`);
                window.__kickNotifiedAt = Date.now();
                window.__kickDisconnectSkipAt = Date.now(); // следующее «Вы были отключены от сервера» — следствие этого кика
                // Общий кик («Введите /q», ошибка соединения) пока мы сами стоим на авторизации
                // (автовход выключен: строй / PayDay / кнопка «на авторизацию») или только что отправили /rec —
                // это обычное поведение сервера, а не событие. Конкретные причины (AFK, защита от ботов, версия) шлём всегда.
                const _genericKick = kickHit[1] === 'Кик сервером' || kickHit[1] === 'Ошибка соединения';
                const _holdingAuth = !autoLoginConfig.enabled || (Date.now() - (window.__lastRecAt || 0) < 30000);
                if (_genericKick && _holdingAuth) {
                    debugLog('Кик на авторизации (ожидание/реконнект) — уведомление пропущено');
                } else {
                    sendToTelegram(
                        `🔌 <b>Вас кикнул сервер (${displayName})</b>\nПричина: ${kickHit[1]}\n<code>${msg.replace(/\{[0-9A-Fa-f]{6}\}/g, '').replace(/</g, '&lt;')}</code>`,
                        false,
                        { inline_keyboard: [
                            [createButton("🔄 Отправить /rec 5", `send_rec_cmd_${uniqueId}`)],
                            [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
                        ] }
                    );
                }
            }
        }
        // Обработка посадки в тюрьму администратором
        // Сервер: «Администратор %s посадил в %s игрока %s на %d мин[. Причина: %s]» — %s = тюрьму / КПЗ / Деморган, причина необязательна
        const prisonRegex = /Администратор\s+(\S+)\s+посадил в\s+(тюрьму|КПЗ|Деморган)\s+игрока\s+(\S+)\s+на\s+(\d+)\s+мин(?:\.\s*Причина:\s*(.+?))?\s*$/;
        const prisonMatch = msg.match(prisonRegex);
        if (prisonMatch && prisonMatch[3] === config.accountInfo.nickname && colorOk(i, 'FF5030')) { // SendClientMessageToAll(0xFF5030FF)
            const adminName = prisonMatch[1];
            const jailPlace = prisonMatch[2];
            const prisonMinutes = parseInt(prisonMatch[4]);
            const reason = prisonMatch[5] || 'Не указана';
            debugLog(`Обнаружена посадка в тюрьму для ${displayName} на ${prisonMinutes} мин!`);
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(`🚨 <b>Посадили в ${jailPlace}! (${displayName})</b>\nАдмин: ${adminName}\nВремя: ${prisonMinutes} мин\nПричина: ${reason}\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
            globalState.isPrison = true; // Флаг для игнора /rec при кике
            setTimeout(() => { globalState.isPrison = false; }, 10000); // Сбрасываем через 10 сек
            // Запускаем режим тюрьмы — первый /time + периодический поллинг каждые ~30 мин
            startPrisonMode();
            // Реконнект /rec через 2 минуты — беспалевно, автовход включён, продолжаем отсидку
            debugLog(`[PRISON] Планируем реконнект /rec через 2 минуты`);
            setTimeout(() => {
                if (globalState.inPrison) {
                    autoLoginConfig.enabled = true;
                    sendChatInput("/rec 5");
                    sendToTelegram(`🔄 <b>Реконнект в тюрьме (${displayName})</b>\nОтправлен /rec — продолжаем отсидку`, true, null);
                    debugLog(`[PRISON] /rec 5 отправлен для беспалевного реконнекта`);
                }
            }, 2 * 60 * 1000); // 2 минуты
        }
        // Обработка ответа на /time — время до выхода из тюрьмы (цвет 66CC00)
        const normalizedMsgColor = normalizeColor(i);
        if (normalizedMsgColor === '0x66CC00' && msg.includes("Время до выхода на свободу:")) {
            const timeMatch = msg.match(/Время до выхода на свободу:\s*(\d+:\d+)/);
            if (timeMatch && globalState.inPrison) {
                const remainingTime = timeMatch[1];
                debugLog(`[PRISON] Время до выхода: ${remainingTime}`);
                sendToTelegram(`⏰ <b>Время до выхода из тюрьмы (${displayName}):</b>\n🔒 Осталось: ${remainingTime}`, false, null);
            }
        }
        // Обработка освобождения из тюрьмы (цвет FFFF00)
        if (normalizedMsgColor === '0xFFFF00' && msg.includes("Вы отбыли свой срок и можете идти на свободу")) {
            debugLog(`[PRISON] Срок отсижен!`);
            stopPrisonTimePolling();
            globalState.inPrison = false;
            globalState.prisonTimeRequested = false;

            if (RECONNECT_ENABLED_DEFAULT) {
                // Просто отключаемся (/rec off: камера в воздух + разрыв, без переподключения), автовход не трогаем, ждём выбора из Telegram
                debugLog(`[PRISON] Отключаемся (/rec off) и ждём выбора из Telegram`);
                const prisonExitButtons = {
                    inline_keyboard: [[
                        createButton('✅ Зайти', `prison_reconnect_${uniqueId}`, 'success'),
                        createButton('🚪 Выйти с игры', `prison_quit_${uniqueId}`, 'danger')
                    ]]
                };
                sendToTelegram(
                    `✅ <b>Срок отсижен! (${displayName})</b>\n` +
                    `🔌 Отключились от сервера (/rec off), автовход не менялся.\n` +
                    `Выберите действие:`,
                    false, prisonExitButtons
                );
                hbGoOffline();
            } else {
                sendToTelegram(`✅ <b>Срок отсижен! Выходим из игры (${displayName})</b>`, false, null);
                sendChatInput("/q");
            }
        }
		// МЗ отладочный блок удалён
        // Досрочное освобождение из тюрьмы.
        // Админ: «Администратор Nick[ID] выпустил Вас из тюрьмы» (0xFFFFFFFF, new.pwn); сотрудник: «Сотрудник Nick выпустил Вас из тюрьмы.» (prison.pwn, цвет PRISON_COL_INFO — его define в загруженных файлах нет, по цвету не проверяю);
        // откат админом: «[RB]: Вы были выпущены из тюрьмы» (0x66CC00FF).
        {
            const _unjPlain = msg.replace(/\{[0-9A-Fa-f]{6}\}/g, '');
            const unjailMatch = _unjPlain.match(/(Администратор|Сотрудник)\s+(\S+?)(?:\[(\d+)\])?\s+выпустил\s+Вас\s+из\s+тюрьмы/i);
            const rbUnjail = /\[RB\]:\s*Вы были выпущены из тюрьмы/i.test(_unjPlain) && colorOk(i, '66CC00');
            if ((unjailMatch && (unjailMatch[1].toLowerCase() !== 'администратор' || colorOk(i, 'FFFFFF'))) || rbUnjail) {
                debugLog('[PRISON] Выпустили из тюрьмы досрочно');
                stopPrisonTimePolling();
                globalState.inPrison = false;
                globalState.prisonTimeRequested = false;
                const unjailWho = unjailMatch
                    ? `${unjailMatch[1]} ${unjailMatch[2]}${unjailMatch[3] ? ' [ID: ' + unjailMatch[3] + ']' : ''}`
                    : 'Откат администратором';
                sendToTelegram(
                    `🔓 <b>Вас выпустили из тюрьмы! (${displayName})</b>\n${unjailWho}\n<code>${_unjPlain.replace(/</g, '&lt;')}</code>`,
                    false,
                    { inline_keyboard: [[
                        createButton('🔌 Отключиться', `prison_off_${uniqueId}`, 'danger'),
                        createButton('🚪 Выйти с игры', `prison_quit_${uniqueId}`, 'danger')
                    ]] }
                );
            }
        }
        // Цвет у ника — цвет сотрудника в рабочей форме (P_COLOR = T_COLOR фракции). Берём основной + запасные цвета.
        const factionColor = getFactionColors(config.currentFaction).join('|');
        const govMessageRegex = new RegExp(`^\\- (.+?) \\{(?:${factionColor})\\}\\(\\{v:([^}]+)}\\)\\[(\\d+)\\]`, 'i');
        const govMatch = msg.match(govMessageRegex);
        if (govMatch) {
            const messageText = govMatch[1]; // Текст сообщения
            const senderName = govMatch[2]; // Имя отправителя
            const senderId = govMatch[3]; // ID отправителя
            // Проверяем, что сообщение отправлено из радиуса CLOSE
            if (chatRadius === CHAT_RADIUS.CLOSE) {
                if (checkGovMessageConditions(messageText, senderName, senderId)) {
                    const factionLabel = getFactionLabel(config.currentFaction) || 'фракции';
                    // Ник[ID] как в оригинале + звание из кэша /find (модуль WARNING CHECK ниже).
                    // Звание уже в кэше — уходит сразу; нет — тихо читаем /find (до ~7 сек), и при любой неудаче шлём без звания.
                    const _sendGov = function (rank) {
                        const rankPart = rank ? ' — ' + String(rank).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '';
                        sendToTelegram(`🏛️ <b>${messageText}</b>\n👤 ${senderName}[${senderId}]${rankPart}\nСообщение от сотрудника [${factionLabel}] (${displayName})`, false, getNotificationReplyMarkup());
                    };
                    if (typeof window._hassleGetRank === 'function') {
                        try { window._hassleGetRank(senderName, senderId, _sendGov); }
                        catch (e) { debugLog('[ROSTER] ошибка запроса звания: ' + e.message); _sendGov(null); }
                    } else {
                        _sendGov(null);
                    }
                }
            }
        }
        processSalaryAndBalance(msg);
        if (config.keywords.some(kw => lowerCaseMessage.includes(kw.toLowerCase()))) {
            debugLog('Найдено ключевое слово:', msg);
            sendToTelegram(`🔔 <b>Обнаружено ключевое слово (${displayName}):</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`);
            setTimeout(() => {
                try {
                    sendChatInput("/c");
                    debugLog('Команда /c отправлена');
                } catch (err) {
                    const errorMsg = `❌ <b>Ошибка ${displayName}</b>\nНе удалось отправить /c\n<code>${err.message}</code>`; // FIX: были одинарные кавычки — переменные не подставлялись
                    debugLog(errorMsg);
                    sendToTelegram(errorMsg, false, null);
                }
            }, config.clearDelay);
        }
        // FF9945 — только личное сообщение от администратора (Администратор X[ID] для МойНик[МойАйди]:)
        const myNick = config.accountInfo.nickname;
        const isAdminPrivateMsg = normalizeColor(i) === '0xFF9945' &&
            myNick &&
            new RegExp('(?:администратор|агент\\s+поддержки)\\s+\\S+\\[\\d+\\]\\s+для\\s+' + myNick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\[', 'i').test(msg);
        // [A] в рации — тихое уведомление без звука и спама
        const isAdminRadioMsg = msg.includes("[A]") && msg.includes("((") && chatRadius === CHAT_RADIUS.RADIO;
        // Сервер шлёт цели: «Администратор Nick[ID] подбросил Вас». Копия «[A] ... подбросил X[ID]» уходит админам и подбросом для нас не является
        const isPodbrosMsg = /Администратор\s+\S+\[\d+\]\s+подбросил\s+Вас/i.test(msg) && colorOk(i, 'FFFFFF'); // сервер шлёт 0xFFFFFFFF
        if (isAdminRadioMsg) {
            debugLog('Обнаружен [A] в рации — тихое уведомление');
            sendToTelegram(`📻 <b>Администратор в рации [A] (${displayName})</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`, true, null);
        } else if (isAdminPrivateMsg ||
            (msg.includes("[A]") && msg.includes("((")) ||
            /\{FF4444\}\[Уведомление от администратора\] \{FFFFFF\}Администратор .+\[\d+\]:/.test(msg) ||
            (isPodbrosMsg &&
            (currentTime - config.lastPodbrosTime > config.podbrosCooldown || config.podbrosCounter < 2))) {
            // Игнорируем сообщения от департамента [D] с розовым цветом {FF8877}
            const isDepartmentMessage = msg.includes('[D]') && msg.includes('{FF8877}');
            if (isDepartmentMessage) {
                debugLog('Сообщение от департамента [D] — игнорируем');
            } else if (isPodbrosMsg) {
                config.podbrosCounter++;
                if (config.podbrosCounter <= 2) {
                    debugLog('Обнаружен подброс!');
                    const replyMarkup = getNotificationReplyMarkup();
                    sendToTelegram(`🚨 <b>Обнаружен подброс! (${displayName})</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
                }
                if (currentTime - config.lastPodbrosTime > config.podbrosCooldown) {
                    config.podbrosCounter = 0;
                }
                config.lastPodbrosTime = currentTime;
            } else {
                debugLog('Обнаружен администратор!');
                // FIX: раньше здесь уходило ещё одно сообщение с теми же кнопками (дубль карточки).
                // Теперь карточку с кнопками шлёт только sendAdminSpamAlert — один стабильный экземпляр.
                sendAdminSpamAlert(msg);
            }
        }
        // ── Строй / сбор ───────────────────────────────────────────
        let radioHandled = false;
		if (!isNonRPMessage(msg) && getHighRankKeywords().some(kw => lowerCaseMessage.includes(kw)) &&
			(lowerCaseMessage.indexOf("строй") !== -1 ||
			lowerCaseMessage.indexOf("сбор") !== -1 ||
			lowerCaseMessage.indexOf("готовность") !== -1 ||
			lowerCaseMessage.indexOf("конф") !== -1)
			&& (chatRadius === CHAT_RADIUS.RADIO)) {
			
			const nicknameMatch = msg.match(/\]\s+([A-Za-z]+_[A-Za-z]+)\[/);
			const senderNickname = nicknameMatch ? nicknameMatch[1] : null;
			const isIgnoredSender = senderNickname && config.ignoredStroiNicknames.includes(senderNickname);
			
			if (isIgnoredSender) {
				debugLog(`Сообщение от игнорируемого ника: ${senderNickname} - пропускаем`);
				sendToTelegram(`🔕 <b>Строй от игнорируемого ника (${displayName})</b>\n👤 ${senderNickname}\n<code>${msg.replace(/</g, '&lt;')}</code>`, true);
			} else {
				const messageTextMatch = msg.match(/:\s*(.+)$/);
				const messageText = messageTextMatch ? messageTextMatch[1].trim().toLowerCase() : lowerCaseMessage;
				const onlyStroyMessage = messageText === "строй";
				
				debugLog('Обнаружен сбор/строй!');
				
				if (!onlyStroyMessage) {
					performStroiReconnect(msg); // одно сообщение с msg внутри
				} else {
					// Только слово "строй" — просто уведомление, без реконнекта
					const payDayStatus = isPayDayApproaching()
						? `⏰ <b>БЛИЗКО К PAYDAY (${getCurrentMinutes()} мин)</b>`
						: `🕐 До PayDay: ${60 - getCurrentMinutes()} мин`;
					sendToTelegram(
						`📢 <b>Строй (${displayName})</b>\n${payDayStatus}\n` +
						`<code>${msg.replace(/</g, '&lt;')}</code>`
					);
					debugLog('Сообщение содержит только "строй" — реконнект не выполняется');
				}
				radioHandled = true; // рация уже обработана строй-блоком
			}
		}
        // Сервер: «Администратор %s кикнул игрока %s[. Причина: %s]» — реагируем только когда кикнули именно нас, а не когда наш ник просто есть в строке
        if (config.accountInfo.nickname && colorOk(i, 'FF5030') && // SendClientMessageToAll(0xFF5030FF)
            new RegExp('Администратор\\s+\\S+\\s+кикнул игрока\\s+' + config.accountInfo.nickname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[\\s.]|$)').test(msg)) {
            debugLog(`Обнаружен кик ${displayName}!`);
            window.__kickNotifiedAt = Date.now();
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(`💢 <b>КИК АДМИНИСТРАТОРА! (${displayName})</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
            if (!globalState.isPrison) {
                performReconnect(2 * 60 * 1000);
            } else {
                debugLog('Кик после посадки в тюрьму, игнорируем стандартный реконнект');
            }
        }
        if (!isNonRPMessage(msg) && checkLocationRequest(msg, lowerCaseMessage, chatRadius)) {
            debugLog('Обнаружен запрос местоположения!');
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(`📍 <b>Обнаружен запрос местоположения (${displayName}):</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, replyMarkup);
        }
        if (!isNonRPMessage(msg) && checkAFKConditions(msg, lowerCaseMessage)) {
            debugLog('Обнаружено AFK условие!');
            sendChatInput(reconnectionCommand);
            sendToTelegram(`⚡ <b>Автоматически отправлено ${reconnectionCommand} (${displayName})</b>\nПо AFK условию для ID: ${config.afkSettings.id}\n<code>${msg.replace(/</g, '&lt;')}</code>`, false, null);
        }
        // ── Проверка сообщений с рации ─────────────────────────────
        if (!radioHandled && chatRadius === CHAT_RADIUS.RADIO && !isNonRPMessage(msg) && !isSystemRadioMessage(msg)) {
            const radioHighRank = isHighRankRadioMessage(msg);
            const replyMarkup = getNotificationReplyMarkup();

            if (config.radioOfficialNotifications) {
                // Режим «всё»: шлём каждое сообщение рации
                debugLog('Обнаружено сообщение с рации (полный режим)!');
                sendToTelegram(
                    `📡 <b>Сообщение с рации (${displayName}):</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`,
                    !radioHighRank, replyMarkup
                );
            } else if (config.radioImportantFilter && isImportantRadioMessage(msg)) {
                // Режим «фильтр»: только строй / местоположение / мой ID
                debugLog('Обнаружено важное сообщение с рации (фильтр)!');
                sendToTelegram(
                    `📡 <b>Важное сообщение с рации (${displayName}):</b>\n<code>${msg.replace(/</g, '&lt;')}</code>`,
                    !radioHighRank, replyMarkup
                );
            }
        }
        // Выговоры. Сервер шлёт (0xFF6600FF): «<ранг выдающего> <ник>[ID] выдал Вам выговор N из M. Причина: ...» — ранг любой, не только 9-10
        if (config.warningNotifications && colorOk(i, 'FF6600')) {
            const warningMatch = msg.match(/(.+?)\s+(\S+)\[(\d+)\]\s+выдал\s+Вам\s+выговор\s+(\d+)\s+из\s+(\d+)\.\s+Причина:\s*(.*)/i);
            if (warningMatch) {
                debugLog(`Обнаружен выговор от ${warningMatch[2]}!`);
                sendToTelegram(`⚠️ <b>Получен выговор (${displayName}) от ${warningMatch[1]} ${warningMatch[2]} [ID: ${warningMatch[3]}]:</b>\nВыговор ${warningMatch[4]}/${warningMatch[5]}\nПричина: ${warningMatch[6]}\n<code>${msg.replace(/</g, '&lt;')}</code>`);
            }
        }
        // Увольнение из организации. Все четыре варианта сервер шлёт цветом 0xFF6600FF (new.pwn: 41380, 54082, 71285, 75022).
        // Не зависит от переключателя выговоров: увольнение важнее.
        if (colorOk(i, 'FF6600')) {
            let fireInfo = null, fm;
            if ((fm = msg.match(/Администратор\s+(\S+)\[(\d+)\]\s+уволил\s+Вас\s+из\s+организации\s+"(.+?)"/i))) {
                fireInfo = { reason: `Уволил администратор ${fm[1]} [ID: ${fm[2]}]`, org: fm[3] };
            } else if ((fm = msg.match(/(\S+)\[(\d+)\]\s+уволил\s+Вас\s+из\s+организации\s+"(.+?)"/i))) {
                fireInfo = { reason: `Уволил ${fm[1]} [ID: ${fm[2]}]`, org: fm[3] };
            } else if (/Вы были уволены из организации\. Достигнут лимит/i.test(msg)) {
                fireInfo = { reason: 'Лимит выговоров (3 из 3)', org: null };
            } else if (/Вы были уволены из организации \(расформирование состава\)/i.test(msg)) {
                fireInfo = { reason: 'Расформирование состава', org: null };
            }
            if (fireInfo) {
                debugLog(`Уволены из организации: ${fireInfo.reason}`);
                sendToTelegram(
                    `🚫 <b>Вас уволили из организации (${displayName})</b>\n` +
                    (fireInfo.org ? `Организация: ${fireInfo.org}\n` : '') +
                    `${fireInfo.reason}\n<code>${msg.replace(/</g, '&lt;')}</code>`,
                    false, getNotificationReplyMarkup()
                );
            }
        }
        // Новые проверки сообщений в чате
        if (/Потеряно\s+соединение/i.test(msg)) { // клиент (index3.js, CONNECTION_LOST) ловит «Потеряно»
            debugLog('Обнаружено потеря соединения!');
            if (!(window.__recOwnDisconnect && window.__recOwnDisconnect('Потеряно соединение'))) {
                sendToTelegram(`❌ Потеряно соединение с сервером (${displayName})${window.__recAgoText ? window.__recAgoText() : ''}`, false, null);
            } else {
                debugLog('Потеря соединения — следствие нашего /rec, уведомление подавлено');
            }
        }
        // Статусы окна Connect (index3.js), которых раньше не было: «You are banned» (BANIP), «Недоступный» (UNAVAILABLE_NICK), «свободных мест» (RECONNECT_FULL).
        // Клиент ищет их подстрокой в чате; цвет задаёт клиент, а не сервер, поэтому по цвету не проверяем. Чтобы не ловить RP-чат и игровые ошибки
        // (они идут цветами радиусов, в т.ч. CECECE), требуем «неизвестный» радиус чата. Не чаще раза в минуту на каждый тип.
        if (chatRadius === CHAT_RADIUS.UNKNOWN) {
            window.__connStatusAt = window.__connStatusAt || {};
            const _connPlain = msg.replace(/\{[0-9A-Fa-f]{6}\}/g, '').trim();
            const _connOnce = (key) => {
                if (Date.now() - (window.__connStatusAt[key] || 0) < 60000) return false;
                window.__connStatusAt[key] = Date.now();
                return true;
            };
            const _connMarkup = { inline_keyboard: [
                [createButton("🔄 Отправить /rec 5", `send_rec_cmd_${uniqueId}`)],
                [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
            ] };
            if (/You are banned/i.test(_connPlain)) {
                hbQueueEnd('fail');
                if (_connOnce('banip')) {
                    debugLog('Обнаружена блокировка по IP (You are banned)');
                    window.__kickDisconnectSkipAt = Date.now(); // следующее «Вы были отключены» — следствие блокировки
                    sendToTelegram(`⛔ <b>Отказано в доступе — IP-адрес заблокирован (${displayName})</b>\n<code>${_connPlain.replace(/</g, '&lt;').slice(0, 300)}</code>`, false, _connMarkup);
                }
            } else if (/Недоступный/.test(_connPlain)) {
                hbQueueEnd('fail');
                if (_connOnce('badnick')) {
                    debugLog('Обнаружен недоступный никнейм');
                    sendToTelegram(`⚠️ <b>Недоступный никнейм (${displayName})</b>\nНик занят другим игроком или в неверном формате (нужен Name_Surname).\n<code>${_connPlain.replace(/</g, '&lt;').slice(0, 300)}</code>`, false, _connMarkup);
                }
            } else if (/свободных мест/i.test(_connPlain) && /очеред|сервер/i.test(_connPlain)) {
                hbQueueUpdate(_connPlain);   // одна карточка на всю очередь, обновляется на месте
            } else if (/Присоединение/i.test(_connPlain)) {
                hbQueueEnd('ok');
            }
        }
        // Подождите 15 секунд перед следующим входом (rate-limit сервера). В серверной строке «cекунд» написано с ЛАТИНСКОЙ c, поэтому ищем [c|с]екунд
        if (lowerCaseMessage.includes("подождите") && /[c\u0441]екунд/.test(lowerCaseMessage) && lowerCaseMessage.includes("входом на сервер")) {
            debugLog('Обнаружен rate-limit сервера (15 секунд)!');
            window.__afterRateLimit = true; // Флаг: следующий disconnect — следствие rate-limit, подавить его
            window.__afterRateLimitAt = Date.now();
            const rateLimitMarkup = {
                inline_keyboard: [
                    [createButton("🔄 Отправить /rec 5", `send_rec_cmd_${uniqueId}`)],
                    [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
                ]
            };
            sendToTelegram(
                `⏳ <b>Rate-limit сервера (${displayName})</b>\n` +
                `<code>${msg.replace(/\{[0-9A-Fa-f]{6}\}/g, '').replace(/</g, '&lt;')}</code>`,
                false, rateLimitMarkup
            );
        }
        // Вы были отключены от сервера (цвет BEBEBE)
        if (msg.includes("Вы были отключены от сервера")) {
            debugLog('Обнаружено отключение от сервера!');
            if (!(window.__recOwnDisconnect && window.__recOwnDisconnect('Вы были отключены'))) {
                // Флаги «следствие rate-limit / диалога авторизации» живут 30 с — иначе залипший флаг глотает СЛЕДУЮЩИЙ, настоящий обрыв
                if (window.__afterRateLimit && Date.now() - (window.__afterRateLimitAt || 0) > 30000) window.__afterRateLimit = false;
                if (window.__afterAuthDialog && Date.now() - (window.__afterAuthDialogAt || 0) > 30000) window.__afterAuthDialog = false;
                if (window.__afterRateLimit) {
                    // Это отключение — прямое следствие rate-limit, уже уведомили выше
                    debugLog('Отключение после rate-limit — повторное уведомление подавлено');
                    window.__afterRateLimit = false; // сброс флага
                } else if (Date.now() - (window.__kickDisconnectSkipAt || 0) < 20000) {
                    // Это отключение — следствие кика, о котором уже уведомили выше
                    debugLog('Отключение после кика сервером — повторное уведомление подавлено');
                    window.__kickDisconnectSkipAt = 0;
                } else if (window.__afterAuthDialog) {
                    // Это отключение — уже показано в диалоге авторизации, дубль не нужен
                    debugLog('Отключение после диалога авторизации — повторное уведомление подавлено');
                    window.__afterAuthDialog = false; // сброс флага
                } else {
                    const disconnectMarkup = {
                        inline_keyboard: [
                            [createButton("🔄 Отправить /rec 5", `send_rec_cmd_${uniqueId}`)],
                            [createButton("⚙️ Управление", `show_controls_${uniqueId}`)]
                        ]
                    };
                    // Если в строке есть причина (например «…для освобождения резервного слота администрации.») — показываем её
                    const _discPlain = msg.replace(/\{[0-9A-Fa-f]{6}\}/g, '').trim();
                    const _discExtra = _discPlain.length > 40 ? `\n<code>${_discPlain.replace(/</g, '&lt;').slice(0, 300)}</code>` : '';
                    sendToTelegram(`🔌 <b>Вы были отключены от сервера (${displayName})</b>${window.__recAgoText ? window.__recAgoText() : ''}${_discExtra}`, false, disconnectMarkup);
                }
            } else {
                debugLog('Отключение — следствие нашего /rec, уведомление подавлено');
            }
        }
        // Проверка неактивности — только по тексту (цвет может прийти как undefined у системных сообщений)
        if (msg.includes("Вы были неактивны долгое время. Отыгранное время для получения следующего PayDay было обнулено.")) {
            debugLog('Обнаружено предупреждение о неактивности (цвет F68C00 подтверждён)!');
            const replyMarkup = getNotificationReplyMarkup();
            sendToTelegram(
                `🔴 <b>НЕАКТИВНОСТЬ ОБНАРУЖЕНА! (${displayName})</b>
` +
                `⚠️ Вы были неактивны долгое время.
` +
                `💔 Отыгранное время для получения следующего PayDay было <b>обнулено</b>.
` +
                `⏰ Время: ${new Date().toLocaleTimeString('ru-RU')}`,
                false, replyMarkup
            );
        }
    };
    debugLog('Мониторинг успешно активирован');
    if (!config.initialized) {
        trackNicknameAndServer();
        config.initialized = true;
        if (config.trackPlayerId) {
            debugLog('Запуск отслеживания ID игрока через HUD...');
            trackPlayerId();
        }
        if (config.locationLogging) {
            debugLog('[LOC] Запуск логирования координат персонажа...');
            setTimeout(trackPlayerLocation, 5000); // небольшая задержка, чтобы store точно загрузился
        }
        if (config.moneyLogging) {
            debugLog('[MONEY] Запуск логирования Нала и Банка...');
            setTimeout(trackPlayerMoney, 5000); // та же задержка для синхронизации со store
        }
        if (config.hpTracking) {
            debugLog('[HP] Запуск отслеживания HP персонажа...');
            setTimeout(trackPlayerHp, 5000);
        }
        // Запуск ожидания спавна для загрузки профиля (работает для всех аккаунтов,
        // не только фракционных — аналог HP-трекера, но для профиля).
        debugLog('[Profile] 🚀 Запуск ожидания спавна для загрузки профиля через MainMenu...');
        setTimeout(waitForSpawnThenLoadProfile, 200);
        globalState.sessionStartTime = Date.now();
    }
    checkTelegramCommands();
    return true;
}
// END CHAT MONITOR MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: RECONNECT                                       ║
// ║  Описание: Перехват события разрыва соединения,          ║
// ║             отправка уведомления в Telegram              ║
// ║  Зависимости: config, displayName, debugLog,             ║
// ║               sendToTelegram, autoLoginConfig,           ║
// ║               reconnectionCommand                        ║
// ╚══════════════════════════════════════════════════════════╝
// START RECONNECT MODULE //
function performReconnect(delay, silent = false) {
    if (config.autoReconnectEnabled) {
        hbGoOffline();   // просто отключаемся (/rec off), автовход не трогаем; зайдём через delay
        if (!silent) sendToTelegram(`🔌 <b>Отключились (/rec off), зайдём через ${Math.round(delay / 1000)} с (${displayName})</b>`);
        setTimeout(() => {
            hbComeBack();
            if (!silent) sendToTelegram(`🔄 <b>Отправлен /rec 5 (${displayName})</b>`);
        }, delay);
    } else {
        sendChatInput("/q");
        if (!silent) sendToTelegram(`✅ <b>Отправлено /q (${displayName})</b>`);
    }
}
// END RECONNECT MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: INITIALIZATION                                  ║
// ║  Описание: Точка запуска — инициализация ChatMonitor     ║
// ║             с retry-логикой                              ║
// ║  Зависимости: config, debugLog, sendToTelegram,          ║
// ║               initializeChatMonitor                      ║
// ╚══════════════════════════════════════════════════════════╝
// START INITIALIZATION MODULE //
function __initBot() {
    debugLog('Скрипт запущен');
    if (!initializeChatMonitor()) {
        let attempts = 0;
        const intervalId = setInterval(() => {
            attempts++;
            if (initializeChatMonitor()) {
                clearInterval(intervalId);
            } else if (attempts >= config.maxAttempts) {
                clearInterval(intervalId);
                const errorMsg = `❌ <b>Ошибка</b>\nНе удалось инициализировать после ${config.maxAttempts} попыток`;
                debugLog(errorMsg);
                sendToTelegram(errorMsg, false, null);
            } else {
                debugLog(`Попытка инициализации #${attempts}`);
            }
        }, config.checkInterval);
    }
}

if (window.__WAIT_CODE2__) {
    // Load.js запустит __initBot() после загрузки Code2.js
    window.__botInit = __initBot;
    debugLog('⏳ Бот на паузе — ждём загрузки Code2.js...');
} else {
    __initBot();
}
// END INITIALIZATION MODULE //

// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: HB MENU SYSTEM                                  ║
// ║  Описание: Внутриигровое меню /hb через диалоговую       ║
// ║             систему игры. Управление AFK, настройками    ║
// ║             и движением прямо из игры (без Telegram)     ║
// ║  Зависимости: config, displayName, debugLog,             ║
// ║               sendToTelegram, activateAFKWithMode,       ║
// ║               stopAFKCycle, sendChatInput,               ║
// ║               addDialogInQueue, showScreenNotification   ║
// ╚══════════════════════════════════════════════════════════╝
// ==================== HB MENU SYSTEM ====================
// Добавьте этот код в конец вашего основного скрипта
// Константы для меню HB
const HB_DIALOG_IDS =  {
    MAIN: 900,
    CONTROLS: 901,
    LOCAL_FUNCTIONS: 902,
    GLOBAL_FUNCTIONS: 903,
    PAYDAY_OPTIONS: 904,
    SOOB_OPTIONS: 905,
    MESTO_OPTIONS: 906,
    RADIO_OPTIONS: 907,
    WARNING_OPTIONS: 908,
    MOVEMENT_CONTROLS: 909,
    AFK_MODES: 910,
    AFK_PAUSES: 911,
    AFK_RECONNECT: 912,
    AFK_RESTART: 913,
    RELOAD_CONFIRM: 914
};
let currentHBMenu = null;
let currentHBPage = 0;
let currentHBSelectedMode = null;
const HB_ITEMS_PER_PAGE = 6;
// Функция для создания меню с пагинацией
function createHBMenu(title, items, dialogId) {
    const start = currentHBPage * HB_ITEMS_PER_PAGE;
    const end = start + HB_ITEMS_PER_PAGE;
    const pageItems = items.slice(start, end);
    let menuList = "← Назад<n>";
    pageItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    if ((currentHBPage + 1) * HB_ITEMS_PER_PAGE < items.length) {
        menuList += "Вперед →<n>";
    }
    window.addDialogInQueue(
        `[${dialogId},2,"${title}","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Главное меню
function showHBMainMenu() {
    currentHBMenu = "main";
    currentHBPage = 0;
    const menuItems = [
        { name: "{FFD700}> {FFFFFF}Управление", action: "controls" }
    ];
    let menuList = "";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.MAIN},2,"{00BFFF}Hassle | Bot TG Menu","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню управления
function showHBControlsMenu() {
    currentHBMenu = "controls";
    currentHBPage = 0;
    const menuItems = [
        { name: "{FFD700}> {FFFFFF}Функции", action: "local_functions" },
        { name: "{FFD700}> {FFFFFF}Общие функции", action: "global_functions" },
        { name: "{FFD700}> {FFFFFF}Инфо об аккаунте", action: "account_info" },
        { name: "{FF6600}> {FFFFFF}Перезагрузить скрипт", action: "reload_script" }
    ];
    if (RECONNECT_ENABLED_DEFAULT) {
        const reconnectStatus = config.autoReconnectEnabled ? "{00FF00}[ВКЛ]" : "{FF0000}[ВЫКЛ]";
        menuItems.push({ name: `{FFFFFF}Реконнект ${reconnectStatus}`, action: "toggle_reconnect" });
    }
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.CONTROLS},2,"{00BFFF}Управление","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню выбора области перезагрузки скрипта
function showHBReloadConfirmMenu() {
    currentHBMenu = "reload_confirm";
    currentHBPage = 0;
    const menuList =
        "{FFA500}< Назад<n>" +
        "{00FF00}> {FFFFFF}Этот аккаунт<n>" +
        "{FF6600}> {FFFFFF}Все аккаунты<n>";
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.RELOAD_CONFIRM},2,"{FF6600}Перезагрузка скрипта","Выберите область:","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}

// Меню локальных функций
function showHBLocalFunctionsMenu() {
    currentHBMenu = "local_functions";
    currentHBPage = 0;
    const statusOn = "{00FF00}[ВКЛ]";
    const statusOff = "{FF0000}[ВЫКЛ]";
    const menuItems = [
        { name: "{FFD700}> {FFFFFF}Движение", action: "movement" },
        { name: `{FFFFFF}Увед. правик ${config.govMessagesEnabled ? statusOn : statusOff}`, action: "toggle_soob_local" },
        { name: `{FFFFFF}Отслеживание ${config.trackLocationRequests ? statusOn : statusOff}`, action: "toggle_mesto_local" },
        { name: `{FFFFFF}Рация все ${config.radioOfficialNotifications ? statusOn : statusOff}`, action: "toggle_radio_local" },
        { name: `{FFFFFF}Рация фильтр ${config.radioImportantFilter ? statusOn : statusOff}`, action: "toggle_radio_filter_local" },
        { name: `{FFFFFF}Выговоры ${config.warningNotifications ? statusOn : statusOff}`, action: "toggle_warning_local" },
        { name: `{FFFFFF}Автоответ КАЧ/ЗП ${config.kacAutoReply ? statusOn : statusOff}`, action: "toggle_kac_local" }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.LOCAL_FUNCTIONS},2,"{00BFFF}Функции","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню глобальных функций
function showHBGlobalFunctionsMenu() {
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
        { name: "{FFD700}> {FFFFFF}AFK Ночь", action: "afk_night" }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.GLOBAL_FUNCTIONS},2,"{00BFFF}Общие функции","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню движения
function showHBMovementMenu() {
    currentHBMenu = "movement";
    currentHBPage = 0;
    const sitStandText = config.isSitting ? "{FFFFFF}Встать" : "{FFFFFF}Сесть";
    const menuItems = [
        { name: "{FFFFFF}^ Вперед", action: "move_forward" },
        { name: "{FFFFFF}< Влево", action: "move_left" },
        { name: "{FFFFFF}> Вправо", action: "move_right" },
        { name: "{FFFFFF}v Назад", action: "move_back" },
        { name: "{FFFFFF}Прыжок", action: "move_jump" },
        { name: "{FFFFFF}Удар", action: "move_punch" },
        { name: sitStandText, action: "move_sit_stand" }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.MOVEMENT_CONTROLS},2,"{00BFFF}Движение","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню AFK режимов
function showHBAFKModesMenu() {
    currentHBMenu = "afk_modes";
    currentHBPage = 0;
    const menuItems = [
        { name: "{FFD700}> {FFFFFF}С паузами", action: "afk_with_pauses" },
        { name: "{FFD700}> {FFFFFF}Без пауз", action: "afk_without_pauses" }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.AFK_MODES},2,"{00BFFF}AFK Ночь - Режим","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню AFK с паузами
function showHBAFKPausesMenu() {
    currentHBMenu = "afk_pauses";
    currentHBPage = 0;
    const menuItems = [
        { name: "{FFD700}> {FFFFFF}5/5 минут", action: "afk_fixed" },
        { name: "{FFD700}> {FFFFFF}Рандомное время", action: "afk_random" }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.AFK_PAUSES},2,"{00BFFF}AFK Ночь - Паузы","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню реконнекта для AFK
function showHBAFKReconnectMenu(selectedMode) {
    currentHBMenu = "afk_reconnect";
    currentHBPage = 0;
    const menuItems = [
        { name: "{00FF00}Реконнект [ВКЛ]", action: `reconnect_on_${selectedMode}` },
        { name: "{FF0000}Реконнект [ВЫКЛ]", action: `reconnect_off_${selectedMode}` }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.AFK_RECONNECT},2,"{00BFFF}AFK Ночь - Реконнект","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Меню выбора действия при рестарте
function showHBAFKRestartMenu(selectedMode) {
    currentHBMenu = "afk_restart";
    currentHBPage = 0;
    const menuItems = [
        { name: "{FFFFFF}/q", action: `restart_q_${selectedMode}` },
        { name: "{FFFFFF}/rec", action: `restart_rec_${selectedMode}` }
    ];
    let menuList = "{FFA500}< Назад<n>";
    menuItems.forEach((item) => {
        menuList += `${item.name}<n>`;
    });
    window.addDialogInQueue(
        `[${HB_DIALOG_IDS.AFK_RESTART},2,"{00BFFF}AFK Ночь - Действие","","Выбрать","Закрыть",0,0]`,
        menuList,
        0
    );
}
// Обработчик выбора в меню
function handleHBMenuSelection(dialogId, button, listitem) {
    console.log(`HB Menu: dialogId=${dialogId}, button=${button}, listitem=${listitem}`);
    if (button !== 1) {
        currentHBMenu = null;
        currentHBSelectedMode = null;
        return;
    }
    switch (dialogId) {
        case HB_DIALOG_IDS.MAIN:
            if (listitem === 0) {
                setTimeout(() => showHBControlsMenu(), 100);
            }
            break;
        case HB_DIALOG_IDS.CONTROLS:
            if (listitem === 0) {
                setTimeout(() => showHBMainMenu(), 100);
            } else if (listitem === 1) {
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 2) {
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 3) {
                // Инфо об аккаунте — единый формат как в welcome-сообщении
                try { if (typeof window._hassleRefreshProfile === 'function') window._hassleRefreshProfile(null); } catch (e) {}   // обновление в фоне — к следующему показу данные свежие
                try {
                    const infoBlock = buildWelcomeAccountInfo();
                    sendToTelegram(
                        `📊 <b>Информация об аккаунте (${displayName})</b>${infoBlock}`,
                        false, null
                    );

                    // Краткий дубль в игровой чат
                    const _pos = getPlayerPositionFromStore();
                    const _money = getPlayerMoneyFromStore();
                    const _nick = config.accountInfo.nickname || 'Unknown';
                    const _server = config.accountInfo.server || '?';
                    const _skinId = (config.accountInfo.skinId !== null && config.accountInfo.skinId !== undefined) ? config.accountInfo.skinId : '?';
                    const _faction = config.currentFaction ? `[${getFactionLabel(config.currentFaction)}]` : '[не фракционный]';
                    const _cashChat = (_money && _money.money !== null) ? fmtMoney(_money.money) : '?';
                    const _bankChat = (_money && _money.bankMoney !== null) ? fmtMoney(_money.bankMoney) : '?';
                    const _posChat = _pos
                        ? `x=${Math.round(_pos.x)} y=${Math.round(_pos.y)} z=${Math.round(_pos.z ?? 0)} угол=${Math.round(_pos.angle ?? 0)}°`
                        : 'Позиция недоступна';

                    addLocalChatMessage(`{00BFFF}[HB Info] {FFFFFF}${_nick} | S${_server} | Скин: ${_skinId} ${_faction}`, "FFFFFF");
                    addLocalChatMessage(`{00BFFF}[HB Info] {FFFFFF}Нал: ${_cashChat} ₽ | Банк: ${_bankChat} ₽`, "FFFFFF");
                    addLocalChatMessage(`{00BFFF}[HB Info] {FFFFFF}${_posChat}`, "FFFFFF");

                    showScreenNotification("Hassle", "Инфо отправлено в Telegram");
                } catch(err) {
                    showScreenNotification("Hassle", "Ошибка получения инфо");
                    sendToTelegram(`❌ <b>Ошибка инфо (${displayName}):</b>\n<code>${err.message}</code>`, false, null);
                }
                setTimeout(() => showHBControlsMenu(), 100);
            } else if (listitem === 4) {
                // Перезагрузить скрипт — показываем выбор области
                showHBReloadConfirmMenu();
            } else if (RECONNECT_ENABLED_DEFAULT && listitem === 5) {
                config.autoReconnectEnabled = !config.autoReconnectEnabled;
                const status = config.autoReconnectEnabled ? 'включен' : 'выключен';
                showScreenNotification("Hassle", `Реконнект ${status}`);
                sendToTelegram(`🔄 <b>Реконнект ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBControlsMenu(), 100);
            }
            break;
        case HB_DIALOG_IDS.LOCAL_FUNCTIONS:
            if (listitem === 0) {
                setTimeout(() => showHBControlsMenu(), 100);
            } else if (listitem === 1) {
                setTimeout(() => showHBMovementMenu(), 100);
            } else if (listitem === 2) {
                config.govMessagesEnabled = !config.govMessagesEnabled;
                const status = config.govMessagesEnabled ? 'включены' : 'отключены';
                showScreenNotification("Hassle", `Уведомления от сотрудников фракции ${status}`);
                sendToTelegram(`${config.govMessagesEnabled ? '🔔' : '🔕'} <b>Уведомления от сотрудников фракции ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 3) {
                config.trackLocationRequests = !config.trackLocationRequests;
                const status = config.trackLocationRequests ? 'включено' : 'отключено';
                showScreenNotification("Hassle", `Отслеживание местоположения ${status}`);
                sendToTelegram(`${config.trackLocationRequests ? '📍' : '🔕'} <b>Отслеживание местоположения ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 4) {
                config.radioOfficialNotifications = !config.radioOfficialNotifications;
                const status = config.radioOfficialNotifications ? 'включены' : 'отключены';
                showScreenNotification("Hassle", `Рация (все) ${status}`);
                sendToTelegram(`${config.radioOfficialNotifications ? '📡' : '🔕'} <b>Рация (все) ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 5) {
                config.radioImportantFilter = !config.radioImportantFilter;
                const status = config.radioImportantFilter ? 'включён' : 'отключён';
                showScreenNotification("Hassle", `Фильтр рации ${status}`);
                sendToTelegram(`${config.radioImportantFilter ? '🎯' : '🚫'} <b>Фильтр рации (строй/место/ID) ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 6) {
                config.warningNotifications = !config.warningNotifications;
                const status = config.warningNotifications ? 'включены' : 'отключены';
                showScreenNotification("Hassle", `Уведомления выговоров ${status}`);
                sendToTelegram(`${config.warningNotifications ? '⚠️' : '🔕'} <b>Уведомления выговоров ${status} для ${displayName}</b>`, false, null);
                sendWelcomeMessage(true);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 7) {
                // Автоответ КАЧ/ЗП (локально)
                config.kacAutoReply = !config.kacAutoReply;
                showScreenNotification("Hassle", `Автоответ КАЧ/ЗП: ${config.kacAutoReply ? 'ВКЛ' : 'ВЫКЛ'}`);
                sendToTelegram(`🛡️ <b>Автоответ КАЧ/ЗП ${config.kacAutoReply ? 'ВКЛ' : 'ВЫКЛ'} для ${displayName}</b>`, false, null);
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            }
            break;
        case HB_DIALOG_IDS.GLOBAL_FUNCTIONS:
            if (listitem === 0) {
                setTimeout(() => showHBControlsMenu(), 100);
            } else if (listitem === 1) {
                const newValPd = !config.paydayNotifications;
                handleGlobalBroadcastCommand('toggle_payday', newValPd ? 'on' : 'off');
                broadcastGlobalCommand('toggle_payday', newValPd ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 2) {
                const newValSoob = !config.govMessagesEnabled;
                handleGlobalBroadcastCommand('toggle_soob', newValSoob ? 'on' : 'off');
                broadcastGlobalCommand('toggle_soob', newValSoob ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 3) {
                const newValMesto = !config.trackLocationRequests;
                handleGlobalBroadcastCommand('toggle_mesto', newValMesto ? 'on' : 'off');
                broadcastGlobalCommand('toggle_mesto', newValMesto ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 4) {
                const newValRadio = !config.radioOfficialNotifications;
                handleGlobalBroadcastCommand('toggle_radio', newValRadio ? 'on' : 'off');
                broadcastGlobalCommand('toggle_radio', newValRadio ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 5) {
                const newValFilter = !config.radioImportantFilter;
                handleGlobalBroadcastCommand('toggle_radio_filter', newValFilter ? 'on' : 'off');
                broadcastGlobalCommand('toggle_radio_filter', newValFilter ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 6) {
                const newValWarn = !config.warningNotifications;
                handleGlobalBroadcastCommand('toggle_warning', newValWarn ? 'on' : 'off');
                broadcastGlobalCommand('toggle_warning', newValWarn ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 7) {
                // Автоответ КАЧ/ЗП (глобально)
                const newValKac = !config.kacAutoReply;
                handleGlobalBroadcastCommand('toggle_kac', newValKac ? 'on' : 'off');
                broadcastGlobalCommand('toggle_kac', newValKac ? 'on' : 'off');
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 8) {
                setTimeout(() => showHBAFKModesMenu(), 100);
            }
            break;
        case HB_DIALOG_IDS.MOVEMENT_CONTROLS:
            if (listitem === 0) {
                setTimeout(() => showHBLocalFunctionsMenu(), 100);
            } else if (listitem === 1) {
                // Вперед
                try {
                    _mvGo(0, 1);
                    showScreenNotification("Hassle", "Движение вперед выполнено");
                    sendMovementNotice(`🚶 <b>Движение вперед для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 2) {
                // Влево
                try {
                    _mvGo(-1, 0);
                    showScreenNotification("Hassle", "Движение влево выполнено");
                    sendMovementNotice(`🚶 <b>Движение влево для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 3) {
                // Вправо
                try {
                    _mvGo(1, 0);
                    showScreenNotification("Hassle", "Движение вправо выполнено");
                    sendMovementNotice(`🚶 <b>Движение вправо для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 4) {
                // Назад
                try {
                    _mvGo(0, -1);
                    showScreenNotification("Hassle", "Движение назад выполнено");
                    sendMovementNotice(`🚶 <b>Движение назад для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 5) {
                // Прыжок
                try {
                    _mvKeyTap("<Keyboard>/leftShift", 500);
                    showScreenNotification("Hassle", "Прыжок выполнен");
                    sendMovementNotice(`🆙 <b>Прыжок для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 6) {
                // Удар
                try {
                    _mvKeyTap("<Mouse>/leftButton", 100);
                    showScreenNotification("Hassle", "Удар выполнен");
                    sendMovementNotice(`👊 <b>Удар для ${displayName}</b>`);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            } else if (listitem === 7) {
                // Сесть/Встать
                try {
                    _mvToggleCrouch();
                    const actionText = config.isSitting ? 'Сесть' : 'Встать';
                    showScreenNotification("Hassle", `Команда "${actionText}" выполнена`);
                    sendToTelegram(`✅ <b>Команда "${actionText}" для ${displayName}</b>`, false, null);
                    setTimeout(() => showHBMovementMenu(), 100);
                } catch (err) {
                    sendToTelegram(`❌ <b>Ошибка:</b> ${err.message}`, false, null);
                }
            }
            break;
        case HB_DIALOG_IDS.AFK_MODES:
            if (listitem === 0) {
                setTimeout(() => showHBGlobalFunctionsMenu(), 100);
            } else if (listitem === 1) {
                setTimeout(() => showHBAFKPausesMenu(), 100);
            } else if (listitem === 2) {
                if (config.autoReconnectEnabled) {
                    currentHBSelectedMode = 'none';
                    setTimeout(() => showHBAFKReconnectMenu('none'), 100);
                } else {
                    activateAFKWithMode('none', false, 'q', null, null);
                    showScreenNotification("Hassle", "AFK без пауз активирован");
                }
            }
            break;
        case HB_DIALOG_IDS.AFK_PAUSES:
            if (listitem === 0) {
                setTimeout(() => showHBAFKModesMenu(), 100);
            } else if (listitem === 1) {
                if (config.autoReconnectEnabled) {
                    currentHBSelectedMode = 'fixed';
                    setTimeout(() => showHBAFKReconnectMenu('fixed'), 100);
                } else {
                    activateAFKWithMode('fixed', false, 'q', null, null);
                    showScreenNotification("Hassle", "AFK 5/5 мин активирован");
                }
            } else if (listitem === 2) {
                if (config.autoReconnectEnabled) {
                    currentHBSelectedMode = 'random';
                    setTimeout(() => showHBAFKReconnectMenu('random'), 100);
                } else {
                    activateAFKWithMode('random', false, 'q', null, null);
                    showScreenNotification("Hassle", "AFK рандом активирован");
                }
            }
            break;
        case HB_DIALOG_IDS.AFK_RECONNECT:
            if (listitem === 0) {
                setTimeout(() => showHBAFKPausesMenu(), 100);
            } else if (listitem === 1) {
                // Реконнект включен
                setTimeout(() => showHBAFKRestartMenu(currentHBSelectedMode), 100);
            } else if (listitem === 2) {
                // Реконнект выключен
                activateAFKWithMode(currentHBSelectedMode, false, 'q', null, null);
                showScreenNotification("Hassle", "AFK режим активирован (реконнект выкл)");
                currentHBSelectedMode = null;
            }
            break;
        case HB_DIALOG_IDS.AFK_RESTART:
            if (listitem === 0) {
                setTimeout(() => showHBAFKReconnectMenu(currentHBSelectedMode), 100);
            } else if (listitem === 1) {
                // /q
                activateAFKWithMode(currentHBSelectedMode, true, 'q', null, null);
                showScreenNotification("Hassle", "AFK режим активирован (/q при рестарте)");
                currentHBSelectedMode = null;
            } else if (listitem === 2) {
                // /rec
                activateAFKWithMode(currentHBSelectedMode, true, 'rec', null, null);
                showScreenNotification("Hassle", "AFK режим активирован (/rec при рестарте)");
                currentHBSelectedMode = null;
            }
            break;
        case HB_DIALOG_IDS.RELOAD_CONFIRM:
            if (listitem === 0) {
                // Назад
                setTimeout(() => showHBControlsMenu(), 100);
            } else if (listitem === 1) {
                // Этот аккаунт — только текущий, без broadcast
                showScreenNotification("Hassle", "Перезагрузка этого аккаунта...");
                reloadCurrentAccount();
            } else if (listitem === 2) {
                // Все аккаунты — текущий + broadcast остальным
                showScreenNotification("Hassle", "Перезагрузка всех аккаунтов...");
                reloadAllAccounts();
            }
            break;
    }
}
// Перехватываем оригинальную команду sendChatInput для добавления /hb
const originalSendChatInputCustom = window.sendChatInputCustom || sendChatInput;
window.sendChatInputCustom = function(e) {
    const args = e.split(" ");
    if (args[0] === "/hb") {
        showHBMainMenu();
        return;
    }
    // Вызываем оригинальную функцию для других команд
    if (typeof originalSendChatInputCustom === 'function') {
        originalSendChatInputCustom(e);
    }
};
// Перехватываем sendClientEvent для обработки диалогов HB
const originalSendClientEventCustom = window.sendClientEventCustom || sendClientEvent;
window.sendClientEventCustom = function(event, ...args) {
    if (args[0] === "OnDialogResponse") {
        const dialogId = args[1];
        // Проверяем, является ли это нашим HB меню (900-913)
        if (dialogId >= 900 && dialogId <= 913) {
            const button = args[2];
            const listitem = args[3];
            handleHBMenuSelection(dialogId, button, listitem);
            return;
        }
    }
    // Вызываем оригинальную функцию для других событий
    if (typeof originalSendClientEventCustom === 'function') {
        originalSendClientEventCustom(event, ...args);
    } else if (typeof window.sendClientEventHandle === 'function') {
        window.sendClientEventHandle(event, ...args);
    }
};
// Применяем перехваты
sendChatInput = window.sendChatInputCustom;
sendClientEvent = window.sendClientEventCustom;
console.log('[HB Menu] Система меню успешно загружена. Используйте /hb для открытия меню.');
// ==================== END HB MENU SYSTEM ====================


// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: ADMIN KAC/ZP AUTO-REPLY                         ║
// ║  Описание: Автоответ на проверку администратора          ║
// ║             (кач.зп / кач зп) — /n ответ через 20-30с   ║
// ║  Зависимости: sendChatInput, sendToTelegram,             ║
// ║               normalizeToCyrillic, ACCOUNT_NUMBER        ║
// ╚══════════════════════════════════════════════════════════╝
// ==================== START ADMIN KAC/ZP AUTO-REPLY MODULE ====================

(function() {

// ─────────────────────────────────────────────────────────────────────────────
//  Ответы разбиты на ГРУППЫ (A / B / C / D).
//  Каждый аккаунт имеет УНИКАЛЬНЫЙ набор фраз — нет пересечений между номерами.
//  При повторной проверке от того же админа (<5 мин) выбирается СЛЕДУЮЩАЯ группа
//  и исключается последний ответ → каждый раз по-другому.
//
//  Стиль по аккаунтам:
//    1 — минимальный (одно слово, без знаков)
//    2 — небрежный набор (тута / здеся)
//    3 — с точкой в конце (взрослый стиль)
//    4 — удвоение слов (тут тут / да да)
//    5 — украинский акцент (так / є)
//    6 — с глаголом (играю / сижу)
//    7 — развёрнутые живые фразы
//    8 — с восклицанием
// ─────────────────────────────────────────────────────────────────────────────

const REPLY_GROUPS = {
    '1': {
        A: ['дэ', '/n дэ', 'ок', '/n ок'],
        B: ['тут', '/n тут', 'вот тут', '/n вот тут'],
        C: ['здесь', '/n здесь', 'вот здесь', '/n вот здесь'],
        D: ['тут я', '/n тут я', 'я тут', '/n я тут'],
    },
    '2': {
        A: ['дэ)', '/n дэ)', 'дда', '/n дда'],
        B: ['тута', '/n тута', 'да тута', '/n да тута'],
        C: ['здеся', '/n здеся', 'да здеся', '/n да здеся'],
        D: ['я тута', '/n я тута', 'тута я', '/n тута я'],
    },
    '3': {
        A: ['да.', '/n да.', 'ок.', '/n ок.'],
        B: ['тут.', '/n тут.', 'да тут.', '/n да тут.'],
        C: ['здесь.', '/n здесь.', 'да здесь.', '/n да здесь.'],
        D: ['я тут.', '/n я тут.', 'тут я.', '/n тут я.'],
    },
    '4': {
        A: ['да да', '/n да да', 'ага ага', '/n ага ага'],
        B: ['тут тут', '/n тут тут', 'да тут тут', '/n да тут тут'],
        C: ['здесь здесь', '/n здесь здесь', 'да здесь здесь', '/n да здесь здесь'],
        D: ['я тут да тут', '/n тут тут я', 'тут я тут', '/n я да тут'],
    },
    '5': {
        A: ['так', '/n так', 'так так', '/n так так'],
        B: ['тут є', '/n тут є', 'єсть тут', '/n єсть тут'],
        C: ['здесь є', '/n здесь є', 'є здесь', '/n є здесь'],
        D: ['так тут', '/n так тут', 'тут я так', '/n тут я так'],
    },
    '6': {
        A: ['играю', '/n играю', 'да играю', '/n да играю'],
        B: ['тут сижу', '/n тут сижу', 'сижу тут', '/n сижу тут'],
        C: ['здесь сижу', '/n здесь сижу', 'сижу здесь', '/n сижу здесь'],
        D: ['играю тут', '/n играю тут', 'тут играю', '/n тут играю'],
    },
    '7': {
        A: ['ага конечно', '/n ага конечно', 'да конечно', '/n да конечно'],
        B: ['да я тут', '/n да я тут', 'тут нахожусь', '/n тут нахожусь'],
        C: ['я здесь нахожусь', '/n здесь нахожусь', 'да я здесь', '/n да я здесь'],
        D: ['тут я да', '/n тут я да', 'да здесь нахожусь', '/n да здесь нахожусь'],
    },
    '8': {
        A: ['да!', '/n да!', 'ага!', '/n ага!'],
        B: ['тут!', '/n тут!', 'да тут!', '/n да тут!'],
        C: ['здесь!', '/n здесь!', 'да здесь!', '/n да здесь!'],
        D: ['я тут!', '/n я тут!', 'тут я!', '/n тут я!'],
    },
};

// Порядок обхода групп — у каждого аккаунта свой, чтобы
// первый ответ тоже был разным между аккаунтами
const GROUP_ORDER = {
    '1': ['A', 'B', 'D', 'C'],
    '2': ['B', 'D', 'A', 'C'],
    '3': ['D', 'A', 'C', 'B'],
    '4': ['C', 'B', 'A', 'D'],
    '5': ['A', 'D', 'B', 'C'],
    '6': ['B', 'C', 'D', 'A'],
    '7': ['D', 'C', 'A', 'B'],
    '8': ['C', 'A', 'D', 'B'],
};

// ── Инициализация флага в config ──────────────────────────────
// По умолчанию ВЫКЛ — включается через глобальный toggle_kac
if (typeof config !== 'undefined' && config.kacAutoReply === undefined) {
    config.kacAutoReply = false;
}

// ── Состояние ─────────────────────────────────────────────────
const SAME_ADMIN_WINDOW_MS = 5 * 60 * 1000; // 5 минут

// adminName → { lastTime, lastGroup, lastReply, checkCount }
const _kacAdminHistory = {};

let _kacPending = false;
let _kacTimer   = null;

// ── Парсинг ника администратора из сообщения ──────────────────
function parseAdminName(msg) {
    const m = msg.match(/(?:[Аа]дминистратор|[Аа]гент\s+поддержки)\s+([A-Za-z_]+)\[/);
    return m ? m[1].toLowerCase() : 'unknown';
}

// ── Выбор ответа ──────────────────────────────────────────────
function pickReply(adminName) {
    const accNum = String(window.ACCOUNT_NUMBER || '1');
    const groups = REPLY_GROUPS[accNum] || REPLY_GROUPS['1'];
    const order  = GROUP_ORDER[accNum]  || GROUP_ORDER['1'];

    const hist     = _kacAdminHistory[adminName] || { checkCount: 0 };
    const groupKey = order[hist.checkCount % order.length];
    const pool     = groups[groupKey];

    // Убираем последний использованный ответ из кандидатов
    const candidates = (hist.lastReply && pool.length > 1)
        ? pool.filter(r => r !== hist.lastReply)
        : pool;

    const reply = candidates[Math.floor(Math.random() * candidates.length)];
    return { reply, groupKey };
}

// ── Основной обработчик ───────────────────────────────────────
function handleKacAdminMessage(rawMsg) {
    // Проверяем флаг
    if (typeof config !== 'undefined' && !config.kacAutoReply) {
        debugLog('[KAC] Автоответ отключён (config.kacAutoReply = false)');
        return;
    }

    if (_kacPending) {
        debugLog('[KAC] Уже ожидаем ответа — пропускаем');
        return;
    }

    const adminName   = parseAdminName(rawMsg);
    const now         = Date.now();
    const hist        = _kacAdminHistory[adminName];
    const isSameAdmin = hist && (now - hist.lastTime < SAME_ADMIN_WINDOW_MS);

    // Первый раз — 20–31 сек, повтор от того же админа — 5–9 сек
    const delay = isSameAdmin
        ? 5000  + Math.floor(Math.random() * 4001)
        : 20000 + Math.floor(Math.random() * 11001);

    const { reply, groupKey } = pickReply(adminName);
    const delaySec = (delay / 1000).toFixed(1);

    _kacPending = true;

    debugLog(`[KAC] Админ: ${adminName} | Повтор: ${isSameAdmin} | Группа: ${groupKey} | Задержка: ${delaySec}с | Ответ: "${reply}"`);

    sendToTelegram(
        `🛡️ <b>Проверка КАЧ/ЗП (${displayName})</b>\n` +
        (isSameAdmin ? `🔁 <i>Повторно от ${adminName} — быстрый ответ</i>\n` : '') +
        `<code>${rawMsg.replace(/</g, '&lt;').slice(0, 200)}</code>\n` +
        `⏱ Ответ через <b>${delaySec}с</b>: <code>${reply}</code>`,
        false, null
    );

    _kacTimer = setTimeout(() => {
        try {
            sendChatInput(reply);
            debugLog(`[KAC] Отправлено: "${reply}"`);

            _kacAdminHistory[adminName] = {
                lastTime   : Date.now(),
                lastGroup  : groupKey,
                lastReply  : reply,
                checkCount : (hist ? hist.checkCount : 0) + 1,
            };

            sendToTelegram(
                `✅ <b>Автоответ отправлен (${displayName})</b>\n` +
                `<code>${reply}</code>`,
                false, null
            );
        } catch (e) {
            debugLog(`[KAC] Ошибка отправки: ${e.message}`);
        }
        _kacPending = false;
        _kacTimer   = null;
    }, delay);
}

// ── Патч OnChatAddMessage ─────────────────────────────────────
const _kacOrigOnChat = window.OnChatAddMessage;
window.OnChatAddMessage = function(e, colorArg, t) {

    if (typeof _kacOrigOnChat === 'function') {
        _kacOrigOnChat.call(this, e, colorArg, t);
    }
    if (__hassleStale()) return; // старая копия — только пропускаем сообщение дальше по цепочке

    const msg        = String(e);
    const normalized = (typeof normalizeToCyrillic === 'function')
        ? normalizeToCyrillic(msg).toLowerCase()
        : msg.toLowerCase();

    if (!normalized.includes('кач') && !normalized.includes('зп')) return;

    const colorNorm = (typeof normalizeColor === 'function')
        ? normalizeColor(colorArg) : '';

    // Формат 1 — FF9945 прямой PM
    const isPrivatePM = colorNorm === '0xFF9945' &&
        /(?:администратор|агент\s+поддержки)\s+\S+\[\d+\]\s+для\s+/i.test(msg);

    // Формат 2 — {FF4444} broadcast уведомление
    const isBroadcastPM =
        /\{FF4444\}\[Уведомление от администратора\]/.test(msg) ||
        /\{FF4444\}.*администратор.*\{FFFFFF\}/i.test(msg);

    if (isPrivatePM || isBroadcastPM) {
        debugLog(`[KAC] Обнаружена проверка (${isPrivatePM ? 'PM' : 'broadcast'})`);
        handleKacAdminMessage(msg);
    }
};

debugLog('[KAC] Auto-Reply загружен. Аккаунт #' + (window.ACCOUNT_NUMBER || '?') + ' | Статус: ' + (typeof config !== 'undefined' ? (config.kacAutoReply ? 'ВКЛ' : 'ВЫКЛ') : '?'));

})();
// ==================== END ADMIN KAC/ZP AUTO-REPLY MODULE ====================

// ==================== WARNING CHECK MODULE ====================
// Автоматическая проверка выговоров через /find после загрузки профиля.
// Алгоритм:
//  1. Ждём загрузки профиля (config.accountInfo.profile.loaded === true)
//  2. Отправляем /find (без ника — сервер присылает диалог со списком игроков)
//  3. Перехватываем диалог TABLIST_HEADERS с заголовком "В игре:" и НЕ отдаём его игре:
//     диалог не попадает в Vue → ничего не рисуется (нет fade, курсора, скрытия ников),
//     нечему «залипать». Отвечаем серверу событиями напрямую (как в Code2.js для «Точное время»).
//  4. Ищем строку с нашим ником
//     — Нашли → сохраняем X/3, закрываем диалог событием, обновляем сообщение
//     — Не нашли → листаем: OnMultiDialogClickNavigButton(1, dialogID, priority) — ровно как
//       это делает Window.js (onPaginateButton). Последняя страница определяется по флагу
//       «есть следующая» (openParams[7]), а не по количеству строк.
//  5. Если прошли все страницы и не нашли → выговоры = 0/3
//  6. Если страница не пришла за 6 сек — повторяем /find (до 2 раз), потом прерываем.
// ==============================================================

(function () {
    'use strict';

    const MAX_PAGES        = 60;     // страховка от бесконечного листания
    const PAGE_TIMEOUT_MS  = 6000;   // ждём очередную страницу не дольше
    const MAX_FIND_RETRIES = 2;      // сколько раз повторяем /find, если диалог не пришёл
    const TOTAL_TIMEOUT_MS = 30000;  // общий предохранитель
    const MAX_ABORT_RETRIES   = 2;      // сколько раз перезапускаем всю проверку после прерывания
    const ABORT_RETRY_DELAY_MS = 60000; // пауза перед таким перезапуском

    // ── Поколение модуля ─────────────────────────────────────────
    // Load.js может перезапускать Code.js много раз; таймеры прежних запусков остаются живы
    // и иначе слали бы /find параллельно с новым. Устаревший экземпляр просто замолкает.
    const _gen = (window._hassleWarnGen = (window._hassleWarnGen || 0) + 1);
    function _stale() { return window._hassleWarnGen !== _gen; }
    window._warnCheckActive = false;

    // ── Состояние ────────────────────────────────────────────────
    const warnCheck = {
        active:      false,
        nickname:    null,
        pageIndex:   0,       // Текущая страница (0-based)
        pages:       0,       // Сколько страниц уже получено
        lastCount:   -1,      // Кол-во строк на прошлой странице (запасной признак последней)
        dialogId:    null,    // id последнего полученного диалога
        priority:    0,       // priority последнего диалога (3-й аргумент addDialogInQueue)
        retries:     0,
        timeout:     null,
        pageTimer:   null,
        failCount:   0,       // сколько раз проверка прерывалась подряд
        retryTimer:  null,    // отложенный перезапуск после прерывания
        nickWait:    0,       // сколько раз ждали появления ника
        mode:        'warn'   // 'warn' — проверка выговоров, 'roster' — тихое чтение списка для званий
    };

    // ── Утилиты ──────────────────────────────────────────────────
    function _strip(text) {
        return (text || '')
            .replace(/<t>/gi, ' ')
            .replace(/\{[A-Fa-f0-9]{6}\}/g, '')
            .replace(/<[^>]+>/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Флаг «есть следующая страница» может прийти как true/1/'1'/'true' — строку 'false' считаем ложью
    function _truthy(v) { return v === true || v === 1 || v === '1' || v === 'true'; }

    // ── Список сотрудников (кэш /find) — для звания в сообщениях сотрудников ──
    // Читаем тем же невидимым перехватом /find, что и выговоры: диалог игре не отдаётся, ничего не рисуется.
    // Кэш живёт на window (переживает /reload). Скан не запускается, пока открыт любой другой диалог
    // (window._hassleDlgBusy из Code2) или грузится профиль — чтобы не перебить чужой диалог.
    const ROSTER_TTL_MS      = 15 * 60 * 1000; // старше — при следующем сообщении тихо обновим в фоне
    const ROSTER_MISS_TTL_MS = 5 * 60 * 1000;  // ник не нашли в полном списке — не ищем снова столько
    const ROSTER_MIN_GAP_MS  = 45 * 1000;      // не чаще одного скана раз в 45 сек
    const ROSTER_WAIT_MS     = 7000;           // дольше сообщение в Telegram не задерживаем
    const roster = (window._hassleRoster = window._hassleRoster || { map: {}, ts: 0, miss: {}, lastTry: 0, waiters: [] });
    if (!Array.isArray(roster.waiters)) roster.waiters = [];
    let rosterTmp = null;   // страницы текущего скана

    function _dialogBusy() {
        try { return typeof window._hassleDlgBusy === 'function' && !!window._hassleDlgBusy(); }
        catch (e) { return false; }
    }

    function _capFirst(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

    // Строка: "Nick_Name[ID] | Должность[ранг] - (статус) [ФРАКЦИЯ] | телефон [X / Y]".
    // Разделители колонок не важны (<t> уже превращён в пробел) — ищем Ник[ID], дальше первую «Должность[ранг]».
    // [ранг] — число → название берём из таблицы званий своей фракции; текст → берём как есть; нет скобок → «Должность».
    function _parseRosterRow(row) {
        const nm = row.match(/(?:^|[^A-Za-z0-9_])(?:\d+\.\s*)?([A-Za-z0-9_.\-]+)\[(\d+)\]/);
        if (!nm) return null;
        const rest = row.slice(nm.index + nm[0].length).replace(/^[\s|│]+/, '').replace(/^-\s*AFK\b\s*/i, '');   // «Ник[ID] - AFK  Звание[N] - (в форме)»
        const seg  = rest.split(/\s+-\s+\(/)[0].split(/\s*[|│]\s*/)[0].trim();
        const pm   = seg.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
        const post = (pm ? pm[1] : seg).trim();
        const tok  = pm ? pm[2].trim() : '';
        // Сервер пишет в строке точное название звания: «Название[номер]» — берём его; таблица званий только запасной вариант
        let rankNum = null, rank = post;
        if (/^\d+$/.test(tok)) {
            rankNum = parseInt(tok, 10);
            if (!rank) {
                try {
                    const f = factions[config.currentFaction];
                    if (f && f.ranks && f.ranks[rankNum]) rank = _capFirst(f.ranks[rankNum]);
                } catch (e) { /* таблицы нет */ }
            }
        } else if (!rank && tok) {
            rank = tok;
        }
        rank = String(rank || '').replace(/[\[\]<>]/g, '').trim();
        return { nick: nm[1], id: nm[2], post: post, rankNum: rankNum, rank: rank };
    }

    function _cacheRows(dataRows, target) {
        if (!target) return;
        for (const row of dataRows) {
            const e = _parseRosterRow(row);
            if (e) target[e.nick.toLowerCase()] = e;
        }
    }

    function _flushWaiters(complete) {
        const list = roster.waiters.splice(0, roster.waiters.length);
        const now = Date.now();
        list.forEach(function (w) {
            if (complete && !roster.map[w.key]) roster.miss[w.key] = now;
            clearTimeout(w.timer);
            w.finish();
        });
    }

    // Конец скана списка: complete=true — дошли до последней страницы
    function _rosterFinish(dialogId, complete) {
        _clearTimers();
        warnCheck.active   = false;
        window._warnCheckActive = false;
        warnCheck.mode     = 'warn';
        warnCheck.dialogId = null;
        _respondClose(dialogId);
        const tmp = rosterTmp || {};
        rosterTmp = null;
        const n = Object.keys(tmp).length;
        if (n > 0) {
            if (complete) { roster.map = tmp; roster.ts = Date.now(); }
            else Object.assign(roster.map, tmp);
        } else if (complete) {
            _log('[ROSTER] ⚠️ Ни одна строка /find не распознана как Ник[ID] — звания не определить');
        }
        _log('[ROSTER] Скан ' + (complete ? 'завершён' : 'прерван') + ': в кэше ' + Object.keys(roster.map).length + ' сотрудников');
        _flushWaiters(complete && n > 0);
    }

    // Запуск тихого скана. true — скан идёт (наш или уже шедший), false — сейчас нельзя
    function startRosterScan(reason) {
        if (_stale()) return false;
        if (warnCheck.active) return warnCheck.mode === 'roster';   // уже идёт — просто подождём
        if (!config.currentFaction) return false;
        if (!(config.accountInfo && config.accountInfo.nickname)) return false;
        if (window._hassleProfileLoading) return false;
        if (_dialogBusy()) { _log('[ROSTER] Открыт другой диалог — скан не запускаем'); return false; }
        const now = Date.now();
        if (now - roster.lastTry < ROSTER_MIN_GAP_MS) return false;
        roster.lastTry = now;

        warnCheck.active    = true;
        window._warnCheckActive = true;
        warnCheck.mode      = 'roster';
        warnCheck.pageIndex = 0;
        warnCheck.pages     = 0;
        warnCheck.lastCount = -1;
        warnCheck.dialogId  = null;
        warnCheck.priority  = 0;
        warnCheck.retries   = 0;
        rosterTmp = {};

        warnCheck.timeout = setTimeout(function () {
            if (_stale()) return;
            _log('[ROSTER] ⏰ Общий таймаут — прерываем скан');
            _abort();
        }, TOTAL_TIMEOUT_MS);

        _log('[ROSTER] Отправляем /find для списка сотрудников (' + reason + ')');
        try { sendChatInput('/find'); } catch (e) {
            _log('[ROSTER] Ошибка отправки /find: ' + e.message);
            _abort();
            return false;
        }
        _armPageTimer();
        return true;
    }

    // Звание сотрудника: cb(rank|null) вызывается ровно один раз — сразу, если ник в кэше, иначе после скана (≤ 7 сек)
    function _getRank(nick, id, cb) {
        let done = false;
        const key = String(nick || '').toLowerCase();
        function finish() {
            if (done) return;
            done = true;
            const e = roster.map[key];
            try { cb(e && e.rank ? e.rank : null); } catch (err) { _log('[ROSTER] ошибка в обработчике звания: ' + err.message); }
        }
        const now = Date.now();
        if (roster.map[key]) {
            if (now - roster.ts > ROSTER_TTL_MS) startRosterScan('обновление кэша');   // в фоне, сообщение не ждёт
            finish();
            return;
        }
        if (roster.miss[key] && now - roster.miss[key] < ROSTER_MISS_TTL_MS) { finish(); return; }
        if (!startRosterScan('нет звания: ' + nick)) { finish(); return; }
        const w = { key: key, finish: finish, timer: null };
        w.timer = setTimeout(function () {
            const i = roster.waiters.indexOf(w);
            if (i >= 0) roster.waiters.splice(i, 1);
            finish();
        }, ROSTER_WAIT_MS);
        roster.waiters.push(w);
    }
    window._hassleGetRank = _getRank;

    function _log(msg) {
        if (typeof debugLog === 'function') debugLog(msg);
        else console.log(msg);
    }

    function _send(...args) {
        const evtType = (window.gm && window.gm.EVENT_EXECUTE_PUBLIC !== undefined)
            ? window.gm.EVENT_EXECUTE_PUBLIC : 0;
        window.sendClientEventHandle(evtType, ...args);
    }

    function _clearTimers() {
        if (warnCheck.timeout)   { clearTimeout(warnCheck.timeout);   warnCheck.timeout   = null; }
        if (warnCheck.pageTimer) { clearTimeout(warnCheck.pageTimer); warnCheck.pageTimer = null; }
    }

    // ── Закрыть диалог на сервере (клиентского диалога нет — только событие) ──
    function _respondClose(dialogId) {
        if (dialogId === null || dialogId === undefined) return;
        try {
            _send('OnDialogResponse', dialogId, 0, -1, '');
            _log('[WARN] Диалог /find закрыт (id=' + dialogId + ')');
        } catch (e) {
            _log('[WARN] Ошибка закрытия диалога: ' + e.message);
        }
    }

    // ── Таймер ожидания страницы: если диалог не пришёл — повторяем /find ──
    function _armPageTimer() {
        if (warnCheck.pageTimer) clearTimeout(warnCheck.pageTimer);
        warnCheck.pageTimer = setTimeout(function () {
            warnCheck.pageTimer = null;
            if (_stale() || !warnCheck.active) return;
            if (warnCheck.retries < MAX_FIND_RETRIES) {
                warnCheck.retries++;
                _log('[WARN] ↻ Страница не пришла за ' + (PAGE_TIMEOUT_MS / 1000) + ' сек — повторяем /find (' + warnCheck.retries + '/' + MAX_FIND_RETRIES + ')');
                // Если на сервере остался открытый диалог — закрываем, иначе /find может не пройти
                _respondClose(warnCheck.dialogId);
                warnCheck.dialogId  = null;
                warnCheck.pageIndex = 0;
                warnCheck.pages     = 0;
                warnCheck.lastCount = -1;
                if (warnCheck.mode === 'roster') rosterTmp = {};
                try { sendChatInput('/find'); } catch (e) { _log('[WARN] Ошибка отправки /find: ' + e.message); _abort(); return; }
                _armPageTimer();
            } else {
                _log('[WARN] Страница так и не пришла — прерываем');
                _abort();
            }
        }, PAGE_TIMEOUT_MS);
    }

    // ── Листнуть страницу вперёд — как Window.js: (кнопка, dialogID, priority) ──
    function _navNext(dialogId, priority) {
        try {
            _send('OnMultiDialogClickNavigButton', 1, dialogId, priority || 0);
            _log('[WARN] → Следующая страница (после id=' + dialogId + ', страница ' + (warnCheck.pageIndex + 1) + ')');
            warnCheck.pageIndex++;
            _armPageTimer();
        } catch (e) {
            _log('[WARN] Ошибка навигации: ' + e.message);
            _respondClose(dialogId);
            _abort();
        }
    }

    // ── Найти выговоры в строке ────────────────────────────────────
    // Строка: "Nick_Name[ID] | Должность[ранг] - (статус) [ФРАКЦИЯ] | телефон [X / Y]"
    // Нас интересует последний паттерн [X / Y] — это выговоры.
    function _parseWarnings(row) {
        const m = row.match(/\[(\d+)\s*\/\s*(\d+)\]\s*$/);
        if (m) return { current: parseInt(m[1], 10), max: parseInt(m[2], 10) };
        const m2 = row.match(/(\d+)\s*\/\s*(\d+)\s*$/);
        if (m2) return { current: parseInt(m2[1], 10), max: parseInt(m2[2], 10) };
        return null;
    }

    // ── Обработать страницу /find ──────────────────────────────────
    // hasNext: true/false из openParams[7] или null, если сервер флаг не прислал
    function _processPage(dialogId, priority, rawContent, hasNext) {
        const contentStr = Array.isArray(rawContent)
            ? rawContent.join('<n>') : String(rawContent || '');
        const allRows = contentStr.split('<n>').map(_strip).filter(Boolean);

        warnCheck.pages++;

        if (allRows.length === 0) {
            if (warnCheck.mode === 'roster') {
                _log('[ROSTER] Пустой диалог /find — завершаем скан');
                _rosterFinish(dialogId, true);
                return;
            }
            _log('[WARN] Пустой диалог /find — завершаем с 0 выговоров');
            _finalize(dialogId, 0, 3);
            return;
        }

        // Первая строка — заголовок колонок (Имя | Должность | Телефон)
        const dataRows = allRows.slice(1);
        const _rosterMode = (warnCheck.mode === 'roster');
        // Каждая страница /find пополняет кэш званий (при проверке выговоров — дописываем в общий, при скане — в свежий)
        try { _cacheRows(dataRows, _rosterMode ? rosterTmp : roster.map); } catch (e) { _log('[ROSTER] ошибка разбора строк: ' + e.message); }
        if (dataRows.length) _log('[ROSTER] Пример строки: "' + dataRows[0] + '" → ' + JSON.stringify(_parseRosterRow(dataRows[0])));
        _log('[WARN] Страница ' + warnCheck.pageIndex + ': ' + dataRows.length + ' строк, следующая: ' + (hasNext === null ? '?' : hasNext));

        const targetNick = (warnCheck.nickname || '').trim();
        // Ник должен стоять в начале строки (возможно с номером "N. ") или после разделителя —
        // иначе «Ivan_Petrov[» совпадёт с «xIvan_Petrov[».
        const re = new RegExp(
            '(?:^|[^A-Za-z0-9_])(?:\\d+\\.\\s*)?' +
            targetNick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
            '\\[',
            'i'
        );

        for (const row of (_rosterMode ? [] : dataRows)) {
            if (re.test(row)) {
                _log('[WARN] ✅ Найден: "' + row + '"');
                const warnData = _parseWarnings(row);
                const cur = warnData ? warnData.current : 0;
                const max = warnData ? warnData.max     : 3;
                _finalize(dialogId, cur, max);
                return;
            }
        }

        // Не нашли — последняя ли это страница?
        let isFinalPage;
        if (hasNext === null) {
            // Запасной признак (старый): страница короче предыдущей
            isFinalPage = (warnCheck.lastCount >= 0 && dataRows.length < warnCheck.lastCount) || dataRows.length === 0;
        } else {
            isFinalPage = !hasNext;
        }
        warnCheck.lastCount = dataRows.length;

        if (isFinalPage) {
            if (_rosterMode) {
                _rosterFinish(dialogId, true);
            } else {
                _log('[WARN] Последняя страница, ник не найден → 0 выговоров');
                _finalize(dialogId, 0, 3);
            }
        } else if (warnCheck.pages >= MAX_PAGES) {
            _log('[WARN] Превышен лимит страниц (' + MAX_PAGES + ') — прерываем');
            _respondClose(dialogId);
            _abort();
        } else {
            _navNext(dialogId, priority);
        }
    }

    // ── Сохранить результат, закрыть диалог, обновить приветствие ─
    function _finalize(dialogId, current, max) {
        _clearTimers();
        warnCheck.active   = false;
        window._warnCheckActive = false;
        warnCheck.dialogId = null;
        warnCheck.failCount = 0;

        _respondClose(dialogId);

        const p = config.accountInfo.profile;
        if (p) {
            p.warnings        = current;
            p.maxWarnings     = max;
            p.warningsChecked = true;
            p.warningsFailed  = false;
        }
        _log('[WARN] Выговоры: ' + current + '/' + max + ' — сохранено в профиль');

        setTimeout(function () {
            if (typeof sendWelcomeMessage === 'function') sendWelcomeMessage(true, true);
        }, 400);
        // Прогрев списка сотрудников (звания в сообщениях сотрудников) — чуть позже, чтобы не частить командой /find
        setTimeout(function () { if (!_stale()) startRosterScan('прогрев после проверки выговоров'); }, 6000);
    }

    // ── Прервать проверку (таймаут/ошибка) ───────────────────────
    // Не оставляем в приветствии вечное «проверяем...»: перезапускаем (до MAX_ABORT_RETRIES раз),
    // а если и это не помогло — ставим статус «не удалось проверить» и обновляем сообщение.
    function _abort() {
        if (warnCheck.mode === 'roster') {   // скан списка не влияет на выговоры: ни повторов, ни «не удалось проверить»
            _rosterFinish(warnCheck.dialogId, false);
            return;
        }
        _clearTimers();
        // Если на сервере остался открытый диалог — закрываем (клиентского нет, но сервер ждёт ответ)
        _respondClose(warnCheck.dialogId);
        warnCheck.active   = false;
        window._warnCheckActive = false;
        warnCheck.dialogId = null;
        warnCheck.failCount++;

        if (warnCheck.failCount <= MAX_ABORT_RETRIES) {
            _log('[WARN] Проверка прервана (' + warnCheck.failCount + '/' + (MAX_ABORT_RETRIES + 1) +
                 ') — повтор через ' + (ABORT_RETRY_DELAY_MS / 1000) + ' сек');
            if (warnCheck.retryTimer) clearTimeout(warnCheck.retryTimer);
            warnCheck.retryTimer = setTimeout(function () {
                warnCheck.retryTimer = null;
                startWarningCheck();
            }, ABORT_RETRY_DELAY_MS);
        } else {
            const p = config && config.accountInfo && config.accountInfo.profile;
            if (p) p.warningsFailed = true;
            _log('[WARN] Проверка выговоров не удалась ' + warnCheck.failCount + ' раз подряд — статус «не удалось проверить»');
            setTimeout(function () {
                if (typeof sendWelcomeMessage === 'function') sendWelcomeMessage(true, true);
            }, 400);
        }
    }

    // ── Публичная точка входа ─────────────────────────────────────
    function startWarningCheck() {
        if (_stale()) return;   // экземпляр от прежней загрузки скрипта
        // Выговоры актуальны только для фракционных игроков
        // Фракция может определиться позже профиля — тогда проверку запустит _waitForProfile,
        // поэтому «0/3» здесь НЕ ставим (иначе проверка уже никогда не выполнится).
        if (!config.currentFaction) {
            _log('[WARN] Фракция пока не определена — проверка выговоров отложена');
            return;
        }
        const nick = (config && config.accountInfo && config.accountInfo.nickname) || null;
        if (!nick) {
            if (warnCheck.nickWait++ < 20) {
                _log('[WARN] Ник не определён — повторим через 3 сек (' + warnCheck.nickWait + '/20)');
                setTimeout(startWarningCheck, 3000);
            } else {
                _log('[WARN] Ник так и не определился — проверка выговоров не запущена');
            }
            return;
        }
        warnCheck.nickWait = 0;
        if (warnCheck.active) {
            if (warnCheck.mode === 'roster') {   // идёт тихий скан списка — подождём его конца (он ограничен по времени)
                _log('[WARN] Идёт скан списка сотрудников — повторим через 2 сек');
                setTimeout(startWarningCheck, 2000);
                return;
            }
            _log('[WARN] Проверка уже идёт — пропускаем');
            return;
        }
        // Не мешаем невидимой загрузке профиля через MainMenu
        if (window._hassleProfileLoading) {
            _log('[WARN] Идёт загрузка профиля — повторим через 1.5 сек');
            setTimeout(startWarningCheck, 1500);
            return;
        }

        warnCheck.active    = true;
        window._warnCheckActive = true;
        warnCheck.mode      = 'warn';
        warnCheck.nickname  = nick;
        warnCheck.pageIndex = 0;
        warnCheck.pages     = 0;
        warnCheck.lastCount = -1;
        warnCheck.dialogId  = null;
        warnCheck.priority  = 0;
        warnCheck.retries   = 0;

        // Общий предохранитель
        warnCheck.timeout = setTimeout(function () {
            if (_stale()) return;
            _log('[WARN] ⏰ Общий таймаут ' + (TOTAL_TIMEOUT_MS / 1000) + ' сек — прерываем');
            _abort();
        }, TOTAL_TIMEOUT_MS);

        // Отправляем /find БЕЗ ника — сервер пришлёт диалог со списком всех игроков
        _log('[WARN] Отправляем /find (ищем ник: ' + nick + ')');
        try { sendChatInput('/find'); } catch (e) {
            _log('[WARN] Ошибка отправки /find: ' + e.message);
            _abort();
            return;
        }
        _armPageTimer();
    }

    // ── Перехват диалогов проверки ───────────────────────────────────
    // Возвращает true, если диалог «съеден» модулем и игре (Vue) его отдавать нельзя.
    // Вызывается из хука addDialogInQueue: из Code2 (DIALOG MONITOR) через window._hassleWarnIntercept —
    // именно он стоит поверх нашего хука и раньше отдавал /find оригиналу игры (отсюда мерцание).
    function _intercept(dialogParams, content, priority) {
        if (!warnCheck.active) return false;

        let parsed = null, dialogId = null, style = null, title = '';
        try {
            if (dialogParams && typeof dialogParams === 'string') {
                parsed   = JSON.parse(dialogParams.trim());
                dialogId = parseInt(parsed[0], 10);
                style    = parseInt(parsed[1], 10);
                title    = _strip(parsed[2] || '');
            }
        } catch (e) {
            _log('[WARN] Ошибка разбора параметров диалога: ' + e.message);
        }
        if (!parsed) return false;

        // style=5 = TABLIST_HEADERS; заголовок /find содержит "В игре:"
        if (style === 5 && /в игре/i.test(title)) {
            _log('[WARN] Перехвачен /find диалог id=' + dialogId + ', title="' + title + '"');
            warnCheck.dialogId = dialogId;
            warnCheck.priority = priority || 0;
            if (warnCheck.pageTimer) { clearTimeout(warnCheck.pageTimer); warnCheck.pageTimer = null; }

            // openParams[7] — есть ли следующая страница (так же читает Window.js: paginate[1])
            const hasNext = (parsed.length > 7) ? _truthy(parsed[7]) : null;

            try {
                _processPage(dialogId, priority || 0, content, hasNext);
            } catch (e) {
                _log('[WARN] Ошибка обработки страницы: ' + e.message);
                _respondClose(dialogId);
                _abort();
            }
            return true;
        }

        // Замаскированный агент ФСБ: сервер сначала спрашивает «Своя организация / Организация
        // маскировки» (DIALOG_FIND_MASK_CHOICE, style=2). Отвечаем сами: «Своя организация» (пункт 0),
        // иначе список так и не придёт, а диалог выбора останется на экране.
        if (style === 2 && /^выберите организацию$/i.test(title)) {
            _log('[WARN] /find просит выбрать организацию (маскировка) — выбираем свою (id=' + dialogId + ')');
            if (warnCheck.pageTimer) { clearTimeout(warnCheck.pageTimer); warnCheck.pageTimer = null; }
            try {
                _send('OnDialogResponse', dialogId, 1, 0, '');
                _armPageTimer();
            } catch (e) {
                _log('[WARN] Ошибка ответа на выбор организации: ' + e.message);
                _abort();
            }
            return true;
        }

        return false;
    }
    window._hassleWarnIntercept = _intercept;

    // Собственный хук addDialogInQueue — запасной вариант, если Code2 не загружен.
    // Если Code2 загружен, он перекрывает этот хук своим и вызывает _hassleWarnIntercept.
    // Оригинал игры берём из window._hassleOrig_addDialogInQueue (общий с Code2): повторный запуск
    // скрипта не наслаивает обёртки, а чужие диалоги не теряются.
    function _installDialogHook(attempt) {
        if (typeof window.addDialogInQueue !== 'function') {
            if (attempt < 60) setTimeout(function () { _installDialogHook(attempt + 1); }, 1000);
            else _log('[WARN] window.addDialogInQueue так и не появилась — запасной перехват не установлен');
            return;
        }
        // Уже кто-то (Code2) поставил свой хук — не перекрываем его
        if (attempt > 0 && window._hassleOrig_addDialogInQueue) return;
        if (!window._hassleOrig_addDialogInQueue) window._hassleOrig_addDialogInQueue = window.addDialogInQueue;
        const prev = window._hassleOrig_addDialogInQueue;

        window.addDialogInQueue = function (dialogParams, content, priority) {
            let consumed = false;
            try { consumed = _intercept(dialogParams, content, priority); }
            catch (e) { _log('[WARN] Ошибка перехвата диалога: ' + e.message); }
            if (consumed) return;   // игре диалог НЕ отдаём: не рисуется, не трогает курсор/ники/радар
            return prev.call(this, dialogParams, content, priority);
        };
    }
    _installDialogHook(0);

    // ── Monkey-patch buildWelcomeAccountInfo ──────────────────────
    // Добавляем строку "Выговоры" в блок "Фракция / Звание", после "Статус".
    // "└ Статус: X\n"  →  "├ Статус: X\n└ ⚠️ Выговоры: X/3\n"
    const _origBuildWelcomeAccountInfo = (typeof buildWelcomeAccountInfo === 'function')
        ? buildWelcomeAccountInfo : null;

    if (_origBuildWelcomeAccountInfo) {
        window.buildWelcomeAccountInfo = buildWelcomeAccountInfo = function () {
            let block = _origBuildWelcomeAccountInfo.apply(this, arguments);
            try {
                const p = config && config.accountInfo && config.accountInfo.profile;
                if (!p) return block;

                let warnLine;
                if (p.warningsChecked && p.warnings !== null && p.warnings !== undefined) {
                    const cur  = p.warnings;
                    const max  = p.maxWarnings || 3;
                    // Если выговоров 0 — не отображаем строку вообще
                    if (cur === 0) return block;
                    const icon = cur >= max ? '🚫' : '⚠️';
                    warnLine = `${icon} <b>Выговоры:</b> ${cur}/${max}`;
                } else if (p.warningsFailed) {
                    warnLine = '❓ <b>Выговоры:</b> не удалось проверить';
                } else if (p.loaded && !p.warningsChecked && config.currentFaction) {
                    warnLine = '⏳ <b>Выговоры:</b> проверяем...';
                } else {
                    return block;
                }

                // Заменяем "└ Статус:" на "├ Статус:" и добавляем строку выговоров
                let replaced = false;
                block = block.replace(
                    /└ Статус: ([^\n]*)\n/,
                    (_, statusText) => { replaced = true; return `├ Статус: ${statusText}\n└ ${warnLine}\n`; }
                );
                if (!replaced) {
                    block = block.replace(
                        /(Статус: [^\n]*\n)/,
                        `$1└ ${warnLine}\n`
                    );
                }
                if (!block.includes(warnLine)) {
                    block += `\n└ ${warnLine}`;
                }
            } catch (e) {
                _log('[WARN] Ошибка monkey-patch buildWelcomeAccountInfo: ' + e.message);
            }
            return block;
        };
        _log('[WARN] buildWelcomeAccountInfo пропатчена — строка выговоров добавлена');
    } else {
        _log('[WARN] buildWelcomeAccountInfo не найдена — выговоры отображаться не будут');
    }

    // ── Автозапуск: ждём загрузки профиля И определения фракции, потом запускаем check ─
    // Опрос каждые 5 сек (до часа): фракция может определиться позже профиля.
    let _autoStarted = false;
    (function _waitForProfile(n) {
        if (_stale()) return;
        const p = config && config.accountInfo && config.accountInfo.profile;
        if (p && (p.warningsChecked || p.warningsFailed)) return;
        if (p && p.loaded && config.currentFaction && !_autoStarted) {
            _autoStarted = true;
            _log('[WARN] Профиль загружен, фракция известна → запускаем проверку выговоров через 2 сек');
            setTimeout(startWarningCheck, 2000);
            return;
        }
        if (n < 720) setTimeout(function () { _waitForProfile(n + 1); }, 5000);
    })(0);

    // Экспортируем для ручного вызова из Telegram (/find команда): сбрасывает счётчик неудач
    window._hassleCheckWarnings = function () {
        warnCheck.failCount = 0;
        warnCheck.nickWait  = 0;
        const p = config && config.accountInfo && config.accountInfo.profile;
        if (p) p.warningsFailed = false;
        startWarningCheck();
    };

    _log('[WARN] Модуль проверки выговоров загружен. /find запустится после загрузки профиля.');

})();
// ==================== END WARNING CHECK MODULE ====================



// ╔══════════════════════════════════════════════════════════╗
// ║  MODULE: MENU VERSION LABEL                              ║
// ║  Описание: Версия Code / Code2 (дата + сообщение коммита)║
// ║             поверх интерфейса Menu (Menu2.js):           ║
// ║             • welcome — справа от «Добро пожаловать»,    ║
// ║               где вводится ник                           ║
// ║             • main / pause — под строкой «Сервер N»      ║
// ║             Метка — отдельный fixed-слой в <body> с      ║
// ║             максимальным z-index (Vue его не трогает и   ║
// ║             FullScreenPreloader/другие окна не перекроют)║
// ║             Оформление — как в Menu2.css (vh-размеры,    ║
// ║             #ffffffb3 / #ffffff73, линия-«slug»)         ║
// ║  Зависимости: window.CODE_COMMIT_INFO,                   ║
// ║               window.CODE2_COMMIT_INFO (ставит Load.js)  ║
// ╚══════════════════════════════════════════════════════════╝
// START MENU VERSION LABEL MODULE //
(function setupMenuVersionLabel() {
    var OVERLAY_ID = 'hassle-menu-version';
    var STYLE_ID   = 'hassle-menu-version-style';

    // Повторный eval Code.js: прошлый наблюдатель/таймер/слой снимаем, старый цикл гасим по токену
    var token = window.__hassleMenuVersionToken = (window.__hassleMenuVersionToken || 0) + 1;
    try { if (window.__hassleMenuVersionObserver) window.__hassleMenuVersionObserver.disconnect(); } catch (e) {}
    try { if (window.__hassleMenuVersionTimer) clearInterval(window.__hassleMenuVersionTimer); } catch (e) {}
    try { var _old = document.getElementById(OVERLAY_ID); if (_old) _old.remove(); } catch (e) {}

    var overlay = null;
    var running = false;      // в очереди есть requestAnimationFrame(tick)
    var lastKey = '';         // что сейчас нарисовано (строки + вариант)
    var warnedNoInfo = false; // диагностика в консоль — один раз

    // Стили взяты из Menu2.css:
    //   .menu-player__data .server      → #ffffffb3 (вторичный текст)
    //   .menu-server__online .gray      → #ffffff73, weight 800 (приглушённая подпись)
    //   .menu-welcome__form-input__slug → короткая линия 1.4vh × 0.09vh, #ffffff80
    //   .menu-welcome__input-hint__content-row → #f8f6ed (кремовый акцент)
    //   ScreenNotification.css          → text-shadow под текст поверх картинки
    function ensureStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var st = document.createElement('style');
        st.id = STYLE_ID;
        var O = '#' + OVERLAY_ID;
        st.textContent =
            '@keyframes hassle-menu-version-in{from{opacity:0}to{opacity:1}}' +
            O + '{position:fixed;z-index:2147483000;display:none;pointer-events:none;box-sizing:border-box;' +
                'font-family:inherit;text-shadow:0vh 0.09vh 0.19vh #000000b3;animation:hassle-menu-version-in .5s ease}' +
            O + ':before{content:"";display:block;width:1.4vh;height:0.09vh;background:#ffffff80;margin-bottom:0.74vh}' +
            O + '.hmv--welcome{text-align:left}' +
            O + '.hmv--player{text-align:right}' +
            O + '.hmv--player:before{margin-left:auto}' +
            O + ' .hmv-row{display:flex;align-items:baseline;font-size:1.48vh;line-height:2.04vh;white-space:nowrap;overflow:hidden}' +
            O + '.hmv--welcome .hmv-row{justify-content:flex-start}' +
            O + '.hmv--player .hmv-row{justify-content:flex-end}' +
            O + ' .hmv-k{flex:none;color:#ffffff73;font-weight:800;letter-spacing:0.1em;text-transform:uppercase}' +
            O + ' .hmv-d{flex:none;color:#f8f6ed;font-weight:400;margin-left:0.93vh}' +
            O + ' .hmv-m{min-width:0;overflow:hidden;text-overflow:ellipsis;color:#ffffffb3;font-weight:400;margin-left:0.93vh}';
        (document.head || document.documentElement).appendChild(st);
    }

    function ensureOverlay() {
        if (overlay && overlay.parentNode) return overlay;
        ensureStyle();
        overlay = document.createElement('div');
        overlay.id = OVERLAY_ID;
        (document.body || document.documentElement).appendChild(overlay);
        return overlay;
    }

    // Строки версии: { k, d, m }
    function collectLines() {
        var lines = [];
        var list = [
            ['Code',  window.CODE_COMMIT_INFO],
            ['Code2', window.CODE2_COMMIT_INFO]
        ];
        for (var i = 0; i < list.length; i++) {
            var ci = list[i][1];
            if (!ci) continue;
            lines.push({ k: list[i][0], d: String(ci.date || ''), m: String(ci.msg || '') });
        }
        return lines;
    }

    function makeSpan(cls, text) {
        var s = document.createElement('span');
        s.className = cls;
        s.textContent = text;       // textContent: сообщение коммита не должно выполняться как HTML
        return s;
    }

    function isVisible(el) {
        if (!el) return false;
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    }

    // Где сейчас показывать метку. null — меню на экране нет (или его перекрывает прелоадер)
    function findTarget() {
        // Стартовый чёрный экран закрывает меню — метку поверх него не рисуем
        var pre = document.querySelector('.full-screen-preloader');
        if (pre && isVisible(pre)) return null;

        // 1) welcome: «Добро пожаловать» + ввод ника (Menu2.js, класс .menu-welcome)
        var welcome = document.querySelector('.menu-welcome');
        if (welcome && isVisible(welcome)) {
            // открыт выбор сервера — контент гаснет (blur + opacity .25), метку тоже прячем
            if (welcome.classList.contains('menu-welcome_hidden')) return null;
            var h = welcome.querySelector('.heading');
            if (h && isVisible(h)) {
                // .heading — блок на всю ширину колонки; нужен правый край именно текста
                // («пожаловать» — самая длинная строка), его даёт Range
                var tr = null;
                try {
                    var rg = document.createRange();
                    rg.selectNodeContents(h);
                    tr = rg.getBoundingClientRect();
                } catch (e) {}
                if (!tr || !(tr.width > 0)) tr = h.getBoundingClientRect();
                return { mod: 'hmv--welcome', rect: tr };
            }
        }

        // 2) main / pause: блок ника и сервера .menu-player__data
        var data = document.querySelector('.menu-player__data');
        if (data && isVisible(data)) return { mod: 'hmv--player', rect: data.getBoundingClientRect() };

        return null;
    }

    function hide() {
        if (overlay && overlay.style.display !== 'none') overlay.style.display = 'none';
        lastKey = '';
    }

    function show(t, lines) {
        var el = ensureOverlay();
        var key = t.mod + '\n' + lines.map(function (l) { return l.k + '|' + l.d + '|' + l.m; }).join('\n');
        var fresh = el.style.display === 'none' || el.style.display === '';
        if (key !== lastKey) {
            lastKey = key;
            el.className = t.mod;
            while (el.firstChild) el.removeChild(el.firstChild);
            lines.forEach(function (l) {
                var row = document.createElement('div');
                row.className = 'hmv-row';
                row.appendChild(makeSpan('hmv-k', l.k));
                row.appendChild(makeSpan('hmv-d', l.d));
                if (l.m) row.appendChild(makeSpan('hmv-m', l.m));
                el.appendChild(row);
            });
            console.log('[MenuVersion] версия показана в меню (' + t.mod + ')');
        }
        el.style.display = 'block';

        var vh = window.innerHeight / 100;
        var r = t.rect;
        if (t.mod === 'hmv--welcome') {
            // справа от «Добро пожаловать», по центру текста заголовка по вертикали
            var left = r.right + 3.7 * vh;
            // не заходим на вертикальную линию .menu-welcome__after (right: 9.6vw; width: 11.85vh)
            var limit = window.innerWidth * 0.904 - 11.85 * vh - 2 * vh;
            el.style.left = left + 'px';
            el.style.right = 'auto';
            el.style.top = (r.top + r.height / 2) + 'px';
            el.style.transform = 'translateY(-50%)';
            el.style.maxWidth = Math.max(12 * vh, Math.min(60 * vh, limit - left)) + 'px';
        } else {
            // под строкой «Сервер N», по правому краю текста (у .menu-player__data padding-right 2.96vh)
            el.style.left = 'auto';
            el.style.right = (window.innerWidth - (r.right - 2.96 * vh)) + 'px';
            el.style.top = (r.bottom + 1.11 * vh) + 'px';
            el.style.transform = 'none';
            el.style.maxWidth = (50 * vh) + 'px';
        }
        return fresh;
    }

    // Пока меню на экране — подстраиваем позицию каждый кадр (fade-переходы, ресайз, смена экрана);
    // когда меню нет — цикл останавливается, его перезапускают MutationObserver и таймер
    function tick() {
        if (token !== window.__hassleMenuVersionToken) return; // был повторный eval Code.js
        running = false;
        try {
            if (window._hassleReloading) { hide(); return; }
            var t = findTarget();
            if (!t) { hide(); return; }
            var lines = collectLines();
            if (!lines.length) {
                hide();
                if (!warnedNoInfo) {
                    warnedNoInfo = true;
                    console.log('[MenuVersion] меню найдено, но CODE_COMMIT_INFO / CODE2_COMMIT_INFO ещё нет (ждём ответ GitHub API)');
                }
                return;   // как только Load.js положит данные — сработает сеттер ниже
            }
            show(t, lines);
            running = true;
            requestAnimationFrame(tick);
        } catch (e) {
            console.warn('[MenuVersion]', e);
        }
    }

    function schedule() {
        if (running) return;
        running = true;
        requestAnimationFrame(tick);
    }

    // Menu монтируется/размонтируется Vue-ом (welcome → main → pause) — следим за появлением блоков
    var root = document.body || document.documentElement;
    var obs = new MutationObserver(schedule);
    obs.observe(root, { childList: true, subtree: true });
    window.__hassleMenuVersionObserver = obs;

    // Load.js кладёт window.CODE_COMMIT_INFO / CODE2_COMMIT_INFO, когда ответит GitHub API.
    // Сеттер перерисовывает метку сам — даже если Load.js не обновлён и ничего не вызывает.
    ['CODE_COMMIT_INFO', 'CODE2_COMMIT_INFO'].forEach(function (name) {
        try {
            var cur = window[name];
            Object.defineProperty(window, name, {
                configurable: true,
                enumerable: true,
                get: function () { return cur; },
                set: function (v) { cur = v; lastKey = ''; schedule(); }
            });
        } catch (e) {}
    });

    // Страховка: раз в 2 с будим цикл (дёшево: один querySelector, если меню нет)
    window.__hassleMenuVersionTimer = setInterval(schedule, 2000);

    // Load.js вызывает это явно, когда подтянулись данные о коммитах
    window.updateMenuVersionLabel = function () { lastKey = ''; schedule(); };

    schedule();
})();
// END MENU VERSION LABEL MODULE //


// Сигнал готовности — Code2.js ждёт этот флаг перед стартом
// Code2.js запускается прямо здесь — в нашем scope — чтобы видел все переменные
if (window.__CODE2_TEXT__) {
    eval(window.__CODE2_TEXT__);
    delete window.__CODE2_TEXT__;
}

// Экспортируем для вызова из Load.js (например, обновить велком после загрузки коммитов)
window.sendWelcomeMessage = sendWelcomeMessage;

window.__CODE_READY__ = true;
