import{o as openBlock,c as createElementBlock,a as createElementVNode,n as normalizeClass,F as Fragment,i as renderList,t as toDisplayString,b as createVNode,r as resolveComponent,h as createBlock,w as withCtx,_ as _export_sfc}from"./index.js";

// ─── Вспомогательные функции ────────────────────────────────────────────────

function sleep(ms){
    return new Promise(r=>setTimeout(r,ms));
}

// ─── Отмена лекции / набора ─────────────────────────────────────────────────
// У каждой серии свой номер. Кнопка «Выключить строй», новый выбор или закрытие
// меню меняют runId — старая серия видит это после ближайшей паузы и выходит.
let runId=0;
let activeId=0;      // номер серии, которая сейчас идёт (0 — ничего)
let insertedText=""; // что серия оставила в строке ввода

function getChat(){
    try{
        const hud=window.interface("Hud");
        return hud&&hud.$refs&&hud.$refs.chat||null;
    }catch(e){ return null; }
}

function isRunning(){ return activeId!==0&&activeId===runId; }

function stopSequence(){
    runId++;
    const chat=getChat();
    if(chat&&insertedText&&chat.inputText&&insertedText.indexOf(chat.inputText)===0)chat.inputText="";
    insertedText="";
}

// Ждём, пока игрок отправит строку (Enter) или закроет чат. Максимум 5 минут.
function waitForChatClose(chat,id){
    return new Promise(resolve=>{
        const started=Date.now();
        const timer=setInterval(()=>{
            if(!chat.isOpen||id!==runId||Date.now()-started>5*60*1000){ clearInterval(timer); resolve(); }
        },100);
    });
}

/** Набирает text в строку ввода чата посимвольно, имитируя человека */
async function typeTextInChat(text,id){
    const chat=getChat();
    if(!chat)return;

    chat.open();           // открываем чат
    await sleep(200);      // ждём анимацию открытия
    if(id!==runId)return;

    chat.inputText="";
    for(let i=0;i<text.length;i++){
        if(id!==runId)return;
        chat.inputText=insertedText=text.substring(0,i+1);

        // Vue обновляет el.value через очередь микрозадач ($nextTick).
        // Если читать el.value сразу — там ещё прошлый символ (off-by-one).
        await new Promise(r=>chat.$nextTick(r));

        if(chat.$refs&&chat.$refs.input){
            const el=chat.$refs.input;
            el.selectionStart=el.selectionEnd=el.value.length;
            el.scrollLeft=el.scrollWidth;
        }

        // случайная задержка 55–145 мс + пауза после пробела
        const delay=55+Math.random()*90+(text[i]===" "?90:0);
        await sleep(delay);
    }
    await waitForChatClose(chat,id);
}

/**
 * Отправляет массив сообщений в чат последовательно с паузой DELAY_MS.
 * Используется для одиночных message (не лекций).
 */
function sendSequentialMessages(messages, index = 0){
    if(index >= messages.length) return;
    window.sendChatInput(messages[index]);
    if(index + 1 < messages.length){
        setTimeout(()=>{ sendSequentialMessages(messages, index + 1); }, 4000);
    }
}

/**
 * Отправляет лекцию — имитирует человека, который «уходит на паузу»,
 * копирует строку снаружи и вставляет её обратно в чат.
 * Сообщение НЕ отправляется автоматически — ждём Enter от самого игрока.
 *
 *   1. openPauseMenu()              → «свернул игру, пошёл копировать»
 *   2. рандомная пауза 1.5–5 с      → копируем текст в блокноте / т.п.
 *   3. closePauseMenu()              → «вернулся в игру»
 *   4. пауза ~350 мс (анимация)
 *   5. открываем чат, вставляем текст мгновенно (Ctrl+V)
 *   6. ждём пока ИГРОК сам нажмёт Enter
 *   7. повторяем для следующей строки
 */
async function sendLectureMessages(messages,id){
    // Случайное число в диапазоне [min, max] мс
    function rand(min,max){ return min+Math.random()*(max-min); }

    for(let i=0;i<messages.length;i++){
        if(id!==runId)return;
        const text=messages[i];

        // ── Шаг 1: встаём на паузу ────────────────────────────────────────
        try{ window.openPauseMenu(); }catch(e){}

        // ── Шаг 2: пауза пока «копируем текст» снаружи игры ──────────────
        // 2–6 секунд — нашли нужную строку, выделили, скопировали
        await sleep(rand(2000,6000));

        // ── Шаг 3: закрываем паузу — возвращаемся в игру ─────────────────
        try{ window.closePauseMenu(); }catch(e){}
        if(id!==runId)return;

        // ── Шаг 4: пауза после возврата — анимация + реакция игрока ──────
        // 600–1800 мс: анимация закрытия меню, потом человек ориентируется
        // в игре и тянется к клавише T (или Enter) чтобы открыть чат
        await sleep(rand(600,1800));
        if(id!==runId)return;

        // ── Шаг 5: открываем чат ─────────────────────────────────────────
        const chat=getChat();
        if(!chat){
            // HUD ещё не готов — отправляем напрямую и идём дальше
            window.sendChatInput(text);
            // Пауза перед следующей итерацией чтобы не лететь мгновенно
            await sleep(rand(1500,3000));
            continue;
        }

        chat.open();

        // ── Шаг 6: небольшая пауза после открытия чата ───────────────────
        // 150–400 мс — человек чуть притормозил перед вставкой (Ctrl+V)
        await sleep(rand(150,400));
        if(id!==runId)return;

        // ── Шаг 7: вставляем текст мгновенно (имитация Ctrl+V) ───────────
        chat.inputText=insertedText=text;
        await new Promise(r=>{ try{ chat.$nextTick(r); }catch(e){ r(); } });

        // Курсор в конец поля, прокрутка к правому краю
        try{
            if(chat.$refs&&chat.$refs.input){
                const el=chat.$refs.input;
                el.selectionStart=el.selectionEnd=el.value.length;
                el.scrollLeft=el.scrollWidth;
            }
        }catch(e){}

        // ── Шаг 8: ждём пока ИГРОК сам нажмёт Enter ─────────────────────
        await waitForChatClose(chat,id);
        if(id!==runId)return;

        // ── Шаг 9: пауза после отправки перед следующей итерацией ────────
        // 800–2500 мс — человек снова идёт «копировать» следующую строку,
        // а не мгновенно прыгает на паузу сразу после отправки
        if(i+1 < messages.length){
            await sleep(rand(800,2500));
        }
    }
}

// ─── Компоненты оригинального диалога ───────────────────────────────────────
// Берём Dialog и DialogActions прямо из игрового Window.js: та же рамка,
// заголовок, строки и кнопки, что у серверных диалогов. CSS грузит сама игра
// вместе с Window, поэтому пути к файлам и data-v-атрибуты вручную не нужны.
let ui=null;

async function loadDialogUi(){
    let comp=window.App.$.type.components.Window;
    if(comp.__asyncLoader)comp=await comp.__asyncLoader();
    const list=comp.components&&comp.components.WindowList;
    const parts=list&&list.components;
    if(!parts||!parts.Dialog||!parts.DialogActions)return null;
    return{Dialog:parts.Dialog,DialogActions:parts.DialogActions,scope:list.__scopeId};
}

// ─── Render ─────────────────────────────────────────────────────────────────

function render(ctx,_cache,$props,$setup,$data,$options){
    // attrs(...) добавляет data-v-атрибут Window.js — без него стили строк не действуют
    const attrs=extra=>ui?Object.assign({[ui.scope]:""},extra):extra;

    return openBlock(),createElementBlock("div",{
        // "modal side-menu", "modal__title", "modal-container-wrapper" нужны
        // модулю перетаскивания (fsin.js / pravo.js)
        class:normalizeClass(["modal side-menu side-dialog",{"side-dialog_hidden":!$data.panelIsOpened}])
    },[
        $data.uiReady?(openBlock(),createBlock(ui.Dialog,{
            key:0,
            class:"list-window side-dialog__card modal-container-wrapper",
            title:'<span class="modal__title">'+($data.subMenuItems?$data.subMenuTitle:$props.title)+'</span>',
            titleIsHtml:!0
        },{
            default:withCtx(()=>[
                createElementVNode("div",attrs({class:"window__subtitle"}),"ALT — курсор, двойной ALT — скрыть меню"),
                createElementVNode("div",attrs({class:"window-table"}),[
                    createElementVNode("div",attrs({class:"window-table__items"}),[
                        (openBlock(!0),createElementBlock(Fragment,null,renderList($options.visibleItems,(item,index)=>(
                            openBlock(),createElementBlock("div",attrs({
                                key:item.id,
                                class:normalizeClass(["window-table__item",{"window-table__item_selected":$data.selected===index}]),
                                onClick:$event=>$options.select(item)
                            }),[
                                createElementVNode("div",attrs({class:"window-table__col"}),toDisplayString(item.title),1)
                            ],10,["onClick"])
                        )),128))
                    ])
                ])
            ]),
            // confirmKey/cancelKey пустые: Enter и ESC обрабатывает само меню
            actions:withCtx(()=>[
                createVNode(ui.DialogActions,{
                    confirmText:"Выбрать",
                    cancelText:$data.subMenuItems?"Назад":"Закрыть",
                    confirmKey:"",
                    cancelKey:"",
                    onConfirm:$options.confirm,
                    onCancel:$options.cancel
                },null,8,["confirmText","cancelText","onConfirm","onCancel"])
            ]),
            _:2
        },1032,["title"])):(openBlock(),createElementBlock("span",{key:1})),
        $data.uiReady&&$data.stopPos?(openBlock(),createElementBlock("div",{key:2,class:"side-stop",style:$data.stopPos},[
            createVNode(ui.DialogActions,{
                confirmText:"Выключить строй",
                confirmKey:"",
                cancelKey:"",
                onConfirm:$options.stopAll
            },null,8,["onConfirm"])
        ],4)):(openBlock(),createElementBlock("span",{key:3}))
    ],2);
}

// ─── Component options ───────────────────────────────────────────────────────

const SideMenuOptions={
    name:"SideMenu",
    props:{
        items:{type:Array,default:()=>[]},
        // Заголовок карточки — рисует сам Modal (см. render). Раньше у SideMenu
        // заголовка не было вовсе; теперь он есть "бесплатно" вместе с Modal.
        title:{type:String,default:"Меню"}
    },
    data(){
        return{
            KEY_CODE_ESC:window.KEY_CODE_ESC,
            KEY_CODE_ENTER:window.KEY_CODE_ENTER,
            KEY_CODE_ALT:18,          // ALT
            panelIsOpened:false,
            uiReady:false,      // компоненты диалога загружены
            stopPos:null,       // где рисовать «Выключить строй» (null — чат закрыт)
            // подсветка стрелками — тот же принцип, что в Window.js:TableWindow
            selected:0,
            // подменю: null = главное меню, Array = список пунктов подменю
            subMenuItems:null,
            subMenuTitle:'',
            // сохраняем позицию в главном меню при входе в подменю
            mainMenuSelected:0,
            // двойное нажатие ALT
            altPressCount:0,
            altPressTimer:null,
            // состояние курсора (актуально пока меню открыто)
            cursorEnabled:true
        };
    },
    computed:{
        menuItems(){
            // Список пунктов всегда берётся из fsin.js (window._stroiMenuItems).
            // Редактировать — только там, в блоке «НАСТРОЙКА SideMenu».
            return window._stroiMenuItems||[];
        },
        // Текущий видимый список: подменю (если открыто) или главное меню.
        // Используется в render и в обработчиках стрелок/Enter.
        visibleItems(){
            return this.subMenuItems || this.menuItems;
        }
    },
    created(){
        document.addEventListener("keyup",this.onKeyUp);
        // Стрелки — отдельным keydown-листенером, как в Window.js
        // (TableWindow.keyEvent): keydown, а не keyup, чтобы при удержании
        // клавиши подсветка бежала дальше, а не срабатывала один раз на отпускание.
        document.addEventListener("keydown",this.onArrowKeyDown);
    },
    unmounted(){
        document.removeEventListener("keyup",this.onKeyUp);
        document.removeEventListener("keydown",this.onArrowKeyDown);
        this.isClosing=true;
        clearTimeout(this.altPressTimer);
        clearInterval(this.chatTimer);
        stopSequence();   // меню закрыто любым способом — строй выключен
        // подстраховка: если компонент размонтировался пока панель считалась открытой —
        // не оставляем значок рулетки скрытым навсегда
        document.body.classList.remove("side-menu-opened");
    },
    mounted(){
        window.setCursorStatus("SideMenu",true);
        this.chatTimer=setInterval(this.syncStopButton,150);
        loadDialogUi()
            .catch(e=>{ console.warn("[SideMenu] диалог игры не загрузился:",e&&e.message||e); return null; })
            .then(loaded=>{
                if(this.isClosing)return;
                if(!loaded){ console.error("[SideMenu] в игре нет компонентов диалога"); this.close(); return; }
                ui=loaded; this.uiReady=true;
                // кадр на отрисовку, чтобы сработала анимация выезда
                setTimeout(()=>{ if(!this.isClosing)this.panelIsOpened=true; },30);
            });
    },
    watch:{
        // Пока панель SideMenu видна — прячем значок рулетки в Hud (см. Hud.css:
        // "body.side-menu-opened .hud-radmir-info__bonus"). Общего стора между
        // SideMenu и Hud нет, поэтому сигналим через класс на <body>.
        panelIsOpened(isOpened){
            document.body.classList.toggle("side-menu-opened",isOpened);
        }
    },
    methods:{

        // ── Обработка клавиш ─────────────────────────────────────────────────

        onKeyUp(e){
            if(e.keyCode===this.KEY_CODE_ESC){
                // Пока идёт лекция и панель скрыта, ESC только закрывает чат/паузу
                if(!this.panelIsOpened&&isRunning())return;
                // В подменю: ESC = назад в главное меню (как в Window/Modal).
                // В главном меню: ESC = полностью закрыть интерфейс.
                if(this.subMenuItems){ this.goBack(); } else { this.close(); }
                return;
            }
            if(e.keyCode===this.KEY_CODE_ALT){ this.handleAltPress(); return; }
            // ENTER — выбрать подсвеченный пункт. Проверяем panelIsOpened, чтобы
            // пока панель скрыта двойным ALT Enter не срабатывал вхолостую.
            if(e.keyCode===this.KEY_CODE_ENTER && this.panelIsOpened && this.visibleItems.length){
                this.select(this.visibleItems[this.selected]);
            }
        },

        /**
         * Стрелки вверх/вниз — подсветка пункта меню. Логика перенесена из
         * Window.js (TableWindow.keyEvent): ARROW_TOP/ARROW_BOTTOM, индекс по
         * модулю длины списка (зацикливание с последнего пункта на первый и
         * обратно). requiredVerticalScroll оттуда не переносим — у SideMenu
         * нет ScrollableContainer, список короткий и не скроллится. Проверка
         * panelIsOpened — по той же причине, что и у ENTER выше: пока панель
         * скрыта, стрелки не должны тайком менять подсветку под капотом.
         */
        onArrowKeyDown(e){
            if(!this.panelIsOpened)return;
            const total=this.visibleItems.length;
            if(!total)return;

            if(e.keyCode===window.KEY_CODE_ARROW_BOTTOM){
                this.selected=(this.selected+1)%total;
            } else if(e.keyCode===window.KEY_CODE_ARROW_TOP){
                this.selected=(this.selected-1+total)%total;
            }
        },

        /**
         * Логика ALT:
         *  • 1 нажатие (350 мс без повтора) — когда панель видна: переключить курсор
         *  • 2 нажатия подряд — скрыть/показать панель (интерфейс НЕ закрывается,
         *    компонент остаётся живым и продолжает слушать ALT)
         *    ESC — единственный способ полностью закрыть интерфейс
         */
        handleAltPress(){
            this.altPressCount++;

            if(this.altPressCount===1){
                this.altPressTimer=setTimeout(()=>{
                    // Одиночный ALT: переключить курсор только когда панель видна
                    if(this.panelIsOpened){
                        this.cursorEnabled=!this.cursorEnabled;
                        window.setCursorStatus("SideMenu",this.cursorEnabled);
                    }
                    this.altPressCount=0;
                    this.altPressTimer=null;
                },350);

            } else if(this.altPressCount>=2){
                clearTimeout(this.altPressTimer);
                this.altPressTimer=null;
                this.altPressCount=0;

                if(this.panelIsOpened){
                    // Скрываем панель — НЕ вызываем close()/closeInterface,
                    // иначе компонент размонтируется и перестанет слушать ALT
                    this.panelIsOpened=false;
                    this.cursorEnabled=false;
                    window.setCursorStatus("SideMenu",false);
                } else {
                    // Панель скрыта → показываем снова
                    this.panelIsOpened=true;
                    this.cursorEnabled=true;
                    window.setCursorStatus("SideMenu",true);
                }
            }
        },

        // ── Кнопка «Выключить строй» у открытого чата ────────────────────────
        syncStopButton(){
            const chat=getChat();
            const row=chat&&chat.isOpen&&!this.isClosing&&
                (document.querySelector(".radmir-chat-input__input")||document.querySelector(".chat-input"));
            if(!row){ this.stopPos=null; return; }
            // корень меню игра масштабирует (--interface-scale), поэтому пересчитываем
            const r=row.getBoundingClientRect(), root=this.$el.getBoundingClientRect();
            const k=(root.width/this.$el.offsetWidth)||1;
            const left=Math.round((r.right-root.left)/k+window.innerHeight*0.011)+"px";
            const top=Math.round((r.top+r.height/2-root.top)/k)+"px";
            if(!this.stopPos||this.stopPos.left!==left||this.stopPos.top!==top)this.stopPos={left,top};
        },
        stopAll(){
            stopSequence();
            const chat=getChat();
            if(chat){ chat.inputText=""; chat.close(); }
            this.stopPos=null;
            this.close();
        },

        // ── Кнопки диалога ───────────────────────────────────────────────────
        confirm(){
            const item=this.visibleItems[this.selected];
            if(item)this.select(item);
        },
        cancel(){
            if(this.subMenuItems)this.goBack(); else this.close();
        },

        // ── Выбор пункта меню ────────────────────────────────────────────────

        /**
         * Открыть подменю для пункта с subItems.
         * Запоминаем текущую позицию selected, чтобы goBack() вернул курсор
         * ровно на тот пункт, с которого вошли в подменю.
         */
        openSubMenu(item){
            this.mainMenuSelected=this.selected;
            this.subMenuItems=item.subItems;
            this.subMenuTitle=item.title;
            this.selected=0;
        },

        /**
         * ESC внутри подменю — вернуться в главное меню.
         * Восстанавливает ранее сохранённую позицию selected.
         */
        goBack(){
            this.subMenuItems=null;
            this.subMenuTitle='';
            this.selected=this.mainMenuSelected;
        },

        select(item){
            // Case 1: пункт имеет subItems → показываем подменю (панель остаётся открытой)
            if(item.subItems&&item.subItems.length){
                this.openSubMenu(item);
                return;
            }

            // Ищем данные пункта: сначала в глобальном конфиге, потом в самом item.
            // Для пунктов подменю found = null (их нет в _stroiMenuItems верхнего уровня),
            // поэтому fallback на item.messages / item.message работает корректно.
            const found=(window._stroiMenuItems||[]).find(d=>d.id===item.id);
            const messages=(found&&found.messages)||item.messages||null;
            const message=messages?null:
                ((found&&found.message)||item.message
                ||("Сейчас пройдет "+item.title.toLowerCase()));

            // Скрываем панель и сбрасываем подменю
            this.panelIsOpened=false;
            this.cursorEnabled=false;
            window.setCursorStatus("SideMenu",false);
            this.subMenuItems=null;
            this.subMenuTitle='';

            stopSequence();              // прежняя серия, если ещё идёт
            const id=activeId=runId;
            const done=()=>{ if(activeId===id){ activeId=0; insertedText=""; } };

            if(messages&&messages.length){
                // Case 2: массив /s-сообщений (лекция) → имитируем копипасту:
                // случайная пауза, мгновенная вставка, отправка, и так по кругу.
                // Первая итерация не ждёт полную паузу сразу — даём 300 мс на
                // закрытие панели, а потом sendLectureMessages начинает свой цикл.
                setTimeout(()=>{ if(id===runId)sendLectureMessages(messages,id).then(done,done); },300);
            } else {
                // Case 3: одно сообщение → набираем посимвольно в поле чата
                setTimeout(()=>{ if(id===runId)typeTextInChat(message,id).then(done,done); },300);
            }
        },

        // ── Закрытие интерфейса ───────────────────────────────────────────────

        close(){
            this.isClosing=true;
            this.panelIsOpened=false;
            this.subMenuItems=null;
            this.subMenuTitle='';
            this.altPressCount=0;
            clearTimeout(this.altPressTimer);
            this.altPressTimer=null;
            this.cursorEnabled=true;

            setTimeout(()=>{
                window.closeInterface("SideMenu");
            },250);
        }
    }
};

const SideMenu=_export_sfc(SideMenuOptions,[["render",render]]);
export{SideMenu as S};
export default SideMenu;
