import{o as openBlock,c as createElementBlock,a as createBaseVNode,F as Fragment,n as normalizeClass,t as toDisplayString,_ as _export_sfc}from"./index.js";
// AdvMenu на оригинальном диалоге игры: Dialog + DialogActions из Window.js
// (тот же приём, что в SideMenu / /stroi), диалог по центру, как серверные.

let ui=null;
async function resolveComp(c){ return c&&c.__asyncLoader?await c.__asyncLoader():c; }
async function loadUi(){
    const all=window.App.$.type.components;
    const win=await resolveComp(all.Window);
    const list=win.components&&win.components.WindowList;
    const text=win.components&&win.components.WindowText;
    const parts=list&&list.components;
    if(!parts||!parts.Dialog||!parts.DialogActions)return null;
    // круговой прогресс из игрового интерфейса ProgressBar (не критичен)
    // createBlock/withCtx берём сами: в загрузчике ФСБ их нет
    const vue=await import("./index.js");
    let Ring=null;
    try{ const pb=await resolveComp(all.ProgressBar); Ring=pb.components.RadialProgressBar||null; }
    catch(e){ console.warn('[AdvMenu] RadialProgressBar не загружен'); }
    return{block:vue.h,ctx:vue.w,Dialog:parts.Dialog,DialogActions:parts.DialogActions,Ring,list:list.__scopeId,text:text&&text.__scopeId};
}
function isChatOpen(){
    try{ const c=window.interface("Hud").$refs.chat; return !!(c&&c.isOpen); }catch(e){ return false; }
}

const STYLE=`
.adv-dialog{position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:11;pointer-events:none}
.adv-dialog__card{pointer-events:auto;width:58vh}
.adv-dialog__card .window-table{width:100%}
.adv-dialog .dialog__header{cursor:move;width:100%}
.adv-ring{position:relative;display:flex;justify-content:center;align-items:center;height:15vh;margin:1.5vh 0 .5vh}
.adv-ring__time{position:absolute;color:#f4f1e1;font-family:'Hassle Open Sans';font-size:2.8vh;font-weight:700}
.adv-ring .percentage-bar>div{border-color:#ffb110!important}
.adv-ring_warn .percentage-bar>div{border-color:#e25544!important}
.adv-ring_warn .adv-ring__time{color:#e25544}`;

function render(_ctx,_cache,$props,$setup,$data,$options){
    // не блок, а обычный узел с -2: иначе Vue не заметит, что диалог появился после загрузки
    const root=children=>createBaseVNode("div",{class:"adv-dialog iface-centered"},children,-2);
    if(!$data.uiReady||!$data.menuVisible)return root([]);

    const view=$options.view;
    const createBlock=ui.block, withCtx=ui.ctx;
    const tag=(scope,props)=>scope?Object.assign({[scope]:""},props):props;
    const L=props=>tag(ui.list,props), T=props=>tag(ui.text,props);

    // _:2 — Vue сравнивает содержимое слотов целиком, поэтому прямые правки DOM не нужны
    return root([(openBlock(),createBlock(ui.Dialog,{
        class:"window list-window adv-dialog__card",
        title:"Вызов адвоката"
    },{
        default:withCtx(()=>[
            createBaseVNode("div",{key:$data.screen},[
                createBaseVNode("div",{class:"window__subtitle"},toDisplayString(view.subtitle)),
                ...view.lines.map((line,i)=>createBaseVNode("div",T({class:"window-text__item",key:"l"+i}),[
                    createBaseVNode("p",T({class:"window-text__item-col"}),toDisplayString(line))
                ])),
                view.timer&&ui.Ring?createBaseVNode("div",{key:"ring",class:normalizeClass(["adv-ring",{"adv-ring_warn":$data.timerSeconds<=60}])},[
                    (openBlock(),createBlock(ui.Ring,{value:$options.timerPercent,size:13,width:0.8})),
                    createBaseVNode("div",{class:"adv-ring__time"},toDisplayString($options.timerDisplay))
                ]):null,
                view.timer&&!ui.Ring?createBaseVNode("div",{key:"time",class:"window__subtitle"},"Осталось: "+$options.timerDisplay):null,
                createBaseVNode("div",L({class:"window-table"}),[
                    createBaseVNode("div",L({class:"window-table__items"}),view.options.map((o,i)=>
                        createBaseVNode("div",L({
                            key:o.title,
                            class:normalizeClass(["window-table__item",{"window-table__item_selected":$data.selected===i}]),
                            onClick:()=>{ this.selected=i; o.run(); }
                        }),[
                            createBaseVNode("div",L({class:"window-table__col",style:{width:o.desc?"14vh":"100%"}}),toDisplayString(o.title)),
                            o.desc?createBaseVNode("div",L({class:"window-table__col"}),toDisplayString(o.desc)):null
                        ])
                    ))
                ])
            ])
        ]),
        // клавиши пустые: Enter и ESC обрабатывает само меню
        actions:withCtx(()=>[
            (openBlock(),createBlock(ui.DialogActions,{
                key:$data.screen,
                confirmText:"Выбрать",
                cancelText:view.cancel,
                confirmKey:"",
                cancelKey:"",
                onConfirm:$options.confirm,
                onCancel:$options.cancel
            }))
        ]),
        _:2
    },1032,["title"]))]);
}
// ─── Компонент ───────────────────────────────────────────────────────────────
const _sfc_main={
name:"AdvMenu",
// Modal регистрируем локально — так же, как делает SideMenu.js. resolveComponent
// в render() найдёт его через локальный реестр компонента без global-регистрации.
data(){
    return{
        screen:"rights",
        selected:0,
        uiReady:false,
        location:null,      // "МВД" | "ФСИН" — выбирается перед вызовом
        callTime:null,
        timerSeconds:0,
        timerTotal:300,
        timerInterval:null,
        timerPhase:null,
        timerEndAt:0,
        // ── menuVisible → prop isOpened Modal-а ───────────────────────────
        // true  = карточка видна (стандарт при открытии интерфейса)
        // false = Alt-hold скрыл окно (интерфейс НЕ закрыт; компонент живой
        //         и продолжает слушать клавиши — то же поведение, что раньше
        //         давал класс adv-menu_hidden на this.$el)
        menuVisible:false,
    };
},
computed:{
    // содержимое диалога для текущего экрана
    view(){
        const opt=(title,run,desc)=>({title,run,desc});
        const place="Место: "+this.location+"  ·  вызов в "+this.callTime+" (МСК)";
        const reset=opt("Отменить и вернуться в начало",this.goBack);
        switch(this.screen){
            case "rights": return{subtitle:"Права задержанного — ч.7 ПК",cancel:"Закрыть",
                lines:["• Право на молчание","• Право на получение адвокатской помощи","• Право на обжалование действий сотрудника"],
                options:[opt("Требует адвоката",this.goSelectLocation),opt("Отказался от адвоката",this.refuseLawyer)]};
            case "select_location": return{subtitle:"Куда требуется адвокат?",cancel:"Назад",
                lines:["Вызов уйдёт в /n с указанием места и времени (МСК)."],
                options:[opt("МВД",this.requestLawyerMvd,"Отдел внутренних дел"),opt("ФСИН",this.requestLawyerFsin,"СИЗО / исправительное учреждение")]};
            case "awaiting_accept": return{subtitle:"Ожидание принятия вызова — 5 минут",cancel:"Закрыть",timer:true,
                lines:["Вызов отправлен в /n",place],
                options:[opt("Адвокат принял вызов",this.lawyerAccepted),opt("Адвокат не принял",this.lawyerNotAccepted),reset]};
            case "awaiting_arrival": return{subtitle:"Ожидание приезда адвоката — 10 минут",cancel:"Закрыть",timer:true,
                lines:[place,"После прибытия положено 10 минут беседы."],
                options:[opt("Адвокат прибыл",this.lawyerArrived),opt("Адвокат не прибыл",this.lawyerNotArrived),reset]};
            case "in_consultation": return{subtitle:"Беседа с задержанным — 10 минут",cancel:"Закрыть",timer:true,
                lines:[place],
                options:[opt("Беседа завершена",this.consultationDone),reset]};
            default: return{subtitle:this.doneTitle,cancel:"Закрыть",lines:[this.doneText],
                options:[opt("Вернуться в начало",this.goBack)]};
        }
    },
    timerDisplay(){
        const m=Math.floor(this.timerSeconds/60);
        const s=this.timerSeconds%60;
        return String(m).padStart(2,"0")+":"+String(s).padStart(2,"0");
    },
    timerPercent(){
        if(!this.timerTotal)return 0;
        return Math.round((this.timerSeconds/this.timerTotal)*100);
    },
    doneTitle(){
        if(this.screen==="done_no_lawyer")return "Адвокат не требуется";
        if(this.screen==="done_no_accept")return "Право на адвоката реализовано";
        if(this.screen==="done_not_arrived")return "Адвокат не прибыл";
        if(this.screen==="done_complete")return "Беседа завершена";
        return "";
    },
    doneText(){
        const loc=this.location?(" ("+this.location+")"):"";
        if(this.screen==="done_no_lawyer")return "Задержанный отказался от адвоката. Задержание продолжается.";
        if(this.screen==="done_no_accept")return "Адвокат не принял вызов"+loc+" за 5 минут. Право на адвоката считается реализованным. Задержание продолжается.";
        if(this.screen==="done_not_arrived")return "Адвокат не прибыл"+loc+" в отведённое время. Зафиксируйте отсутствие в /adlist. Задержание продолжается.";
        if(this.screen==="done_complete")return "Беседа с адвокатом завершена. Задержание продолжается.";
        return "";
    },
},
methods:{
    // Скрывает курсор интерфейса и снимает фокус с активного поля ввода
    // (иначе можно продолжать печатать вслепую, не видя курсор/меню).
    // Запоминает поле, чтобы вернуть в него фокус при появлении курсора.
    hideCursor(){
        const ae=document.activeElement;
        if(ae&&this.$el&&this.$el.contains(ae)&&(ae.tagName==='INPUT'||ae.tagName==='TEXTAREA')){
            this._blurredInput=ae;
            ae.blur();
        } else {
            this._blurredInput=null;
        }
        window.setCursorStatus('AdvMenu',false);
    },
    // Показывает курсор обратно и возвращает фокус в поле ввода,
    // если оно было в фокусе до скрытия курсора
    showCursor(){
        window.setCursorStatus('AdvMenu',true);
        if(!window.App?.developmentMode) window.setDrawLabelStatus(true);
        const el=this._blurredInput;
        this._blurredInput=null;
        if(el){
            this.$nextTick(()=>{
                if(el.isConnected)el.focus();
            });
        }
    },
    // ── Серверное время (МСК) ─────────────────────────────────────────────
    // Тот же механизм, что в Docs (компонент DateTime): функция `c` из
    // timeZone.js конвертирует Date в московское время. Сервер Радмира
    // живёт по МСК, поэтому время вызова в /n совпадает с таймером в
    // документах независимо от часового пояса на ПК игрока.
    _getTime(){
        let msk=null;
        
        // Фолбэк: ручной сдвиг в UTC+3 (МСК без летнего времени с 2014 г.)
        if(!(msk instanceof Date)||isNaN(msk)){
            const n=new Date();
            msk=new Date(n.getTime()+(n.getTimezoneOffset()+180)*60000);
        }
        return String(msk.getHours()).padStart(2,"0")+":"+String(msk.getMinutes()).padStart(2,"0");
    },
    // ── Таймер ───────────────────────────────────────────────────────────
    startTimer(seconds,phase){
        this._clearTimer();
        this.timerSeconds=seconds;
        this.timerTotal=seconds;
        this.timerPhase=phase;
        this.timerEndAt=Date.now()+seconds*1000;
        this._createToast();
        this.timerInterval=setInterval(()=>{
            const rem=Math.max(0,Math.ceil((this.timerEndAt-Date.now())/1000));
            if(rem>0){
                if(rem!==this.timerSeconds){
                    this.timerSeconds=rem;
                    this._updateToast();
                }
            }else{
                this.timerSeconds=0;
                this._clearTimer();
                this.timerPhase=null;
                this._removeToast();
                if(phase==="accept")           this.screen="done_no_accept";
                else if(phase==="arrival")     this.screen="done_not_arrived";
                else if(phase==="consultation")this.screen="done_complete";
            }
        },250);
    },
    _clearTimer(){
        if(this.timerInterval){clearInterval(this.timerInterval);this.timerInterval=null;}
    },
    stopTimer(){
        this._clearTimer();
        this.timerPhase=null;
        this._removeToast();
        if(window._advToastInterval){clearInterval(window._advToastInterval);window._advToastInterval=null;}
    },
    // ── Toast ────────────────────────────────────────────────────────────
    _createToast(){
        this._removeToast();
        const el=document.createElement("div");
        el.id="adv-menu-toast";
        el.style.cssText="position:fixed;bottom:3vh;right:2vh;background:#1a1a1af2;border:0.15vh solid rgba(255,255,255,0.1);border-radius:1.11vh;padding:0.56vh 1.11vh;pointer-events:none;z-index:9999;font-family:'Hassle Open Sans';min-width:10vh;box-shadow:0 0.56vh 1.85vh rgba(0,0,0,0.6);";
        document.body.appendChild(el);
        this._updateToast();
    },
    _removeToast(){
        const el=document.getElementById("adv-menu-toast");
        if(el)el.remove();
    },
    _updateToast(){
        const el=document.getElementById("adv-menu-toast");
        if(!el)return;
        const m=Math.floor(this.timerSeconds/60);
        const s=this.timerSeconds%60;
        const t=String(m).padStart(2,"0")+":"+String(s).padStart(2,"0");
        const labels={accept:"Ожидание вызова",arrival:"Адвокат едет",consultation:"Беседа"};
        const colors={accept:"#ffb110",arrival:"#f9b701",consultation:"#a07bd4"};
        const col=colors[this.timerPhase]||"#ffb110";
        const tcol=this.timerSeconds<=60?"#e25544":col;
        const loc=this.location?" - "+this.location:"";
        el.innerHTML=`<div style="color:${col};font-size:0.87vh;font-weight:700;letter-spacing:0.07vh;text-transform:uppercase;">[АДВ] ${labels[this.timerPhase]||""}${loc}</div>`+
                     `<div style="color:${tcol};font-family:'Hassle Open Sans';font-size:1.85vh;font-style:italic;font-weight:700;">${t}</div>`;
    },
    // ── Кнопки диалога ────────────────────────────────────────────────────
    confirm(){
        const o=this.view.options[this.selected];
        if(o)o.run();
    },
    cancel(){
        if(this.screen==="select_location")this.goBack(); else this.close();
    },
    onDocKeyDown(e){
        if(!this.uiReady||!this.menuVisible||isChatOpen()){ this._enterArmed=false; return; }
        const n=this.view.options.length;
        if(e.keyCode===window.KEY_CODE_ENTER&&!e.repeat)this._enterArmed=true;
        else if(e.keyCode===window.KEY_CODE_ARROW_BOTTOM)this.selected=(this.selected+1)%n;
        else if(e.keyCode===window.KEY_CODE_ARROW_TOP)this.selected=(this.selected-1+n)%n;
    },
    onDocKeyUp(e){
        // Enter засчитывается, только если нажат уже при открытом диалоге и закрытом чате
        if(e.keyCode===window.KEY_CODE_ENTER&&this._enterArmed){ this._enterArmed=false; this.confirm(); }
    },
    // ── Перетаскивание за заголовок (позиция запоминается до перезахода) ──
    applyPos(){
        const el=this.$el&&this.$el.querySelector(".adv-dialog__card"), p=window._advDialogPos;
        if(el&&p){ el.style.position="relative"; el.style.left=p.x+"px"; el.style.top=p.y+"px"; }
    },
    onDragStart(e){
        if(e.button!==0||!e.target.closest(".dialog__header"))return;
        e.preventDefault();
        // интерфейс игра масштабирует — переводим пиксели мыши в пиксели меню
        const k=(this.$el.getBoundingClientRect().width/this.$el.offsetWidth)||1;
        const p=window._advDialogPos||{x:0,y:0}, sx=e.clientX/k-p.x, sy=e.clientY/k-p.y;
        const move=ev=>{ window._advDialogPos={x:ev.clientX/k-sx,y:ev.clientY/k-sy}; this.applyPos(); };
        const stop=()=>{ document.removeEventListener("mousemove",move); document.removeEventListener("mouseup",stop); };
        this._dragStop=stop;
        document.addEventListener("mousemove",move);
        document.addEventListener("mouseup",stop);
    },
    // ── Навигация ─────────────────────────────────────────────────────────
    goBack(){
        this.stopTimer();
        if(this.screen==="rights"){
            this.close();
        }else{
            this.callTime=null;
            this.location=null;
            this.screen="rights";
        }
    },
    goSkip(){
        if(this.screen==="awaiting_accept")       this.lawyerAccepted();
        else if(this.screen==="awaiting_arrival") this.lawyerArrived();
        else if(this.screen==="in_consultation")  this.consultationDone();
    },
    // ── Флоу ─────────────────────────────────────────────────────────────
    refuseLawyer(){
        this.screen="done_no_lawyer";
    },
    goSelectLocation(){
        this.screen="select_location";
    },
    requestLawyerMvd(){
        this.requestLawyer("МВД");
    },
    requestLawyerFsin(){
        this.requestLawyer("ФСИН");
    },
    requestLawyer(loc){
        this.location=loc||"МВД";
        this.callTime=this._getTime();  // серверное время (МСК)
        // Тег отправителя — [МВД]; место вызова подставляется из выбора.
        // Если для ФСИН нужен свой тег, поправьте только эту строку:
        const msg=`/n [МВД]-[Пра-во] Требуется адвокат в ${this.location}. Время вызова ${this.callTime}`;
        if(typeof window.sendChatInput==="function")window.sendChatInput(msg);
        else if(typeof window.sendChatMessage==="function")window.sendChatMessage(msg);
        this.startTimer(300,"accept");
        this.screen="awaiting_accept";
    },
    lawyerAccepted(){
        this.startTimer(600,"arrival");
        this.screen="awaiting_arrival";
    },
    lawyerNotAccepted(){
        this.stopTimer();
        this.screen="done_no_accept";
    },
    lawyerArrived(){
        this.startTimer(600,"consultation");
        this.screen="in_consultation";
    },
    lawyerNotArrived(){
        this.stopTimer();
        this.screen="done_not_arrived";
    },
    consultationDone(){
        this.stopTimer();
        this.screen="done_complete";
    },
    // ── Закрытие (сохраняет состояние таймера) ────────────────────────────
    // Вызывается: (а) кликом по оверлею Modal (onClose), (б) ESC (onKeyUp),
    // (в) кнопкой «Закрыть» на done-экранах.
    close(){
        if(this.timerPhase&&this.timerSeconds>0){
            const endAt=Date.now()+this.timerSeconds*1000;
            const phase=this.timerPhase;
            const loc=this.location;
            window._advTimerState={screen:this.screen,callTime:this.callTime,timerEndAt:endAt,timerPhase:phase,location:loc};
            if(window._advToastInterval)clearInterval(window._advToastInterval);
            window._advToastInterval=setInterval(()=>{
                const rem=Math.max(0,Math.ceil((endAt-Date.now())/1000));
                const el=document.getElementById("adv-menu-toast");
                if(!el){clearInterval(window._advToastInterval);window._advToastInterval=null;return;}
                const m=Math.floor(rem/60);const s=rem%60;
                const t=String(m).padStart(2,"0")+":"+String(s).padStart(2,"0");
                const labels={accept:"Ожидание вызова",arrival:"Адвокат едет",consultation:"Беседа"};
                const cols={accept:"#ffb110",arrival:"#f9b701",consultation:"#a07bd4"};
                const col=cols[phase]||"#ffb110";
                const tcol=rem<=60?"#e25544":col;
                const locSfx=loc?" - "+loc:"";
                el.innerHTML=`<div style="color:${col};font-size:0.87vh;font-weight:700;letter-spacing:0.07vh;text-transform:uppercase;">[АДВ] ${labels[phase]||""}${locSfx}</div>`+
                             `<div style="color:${tcol};font-family:'Hassle Open Sans';font-size:1.85vh;font-style:italic;font-weight:700;">${t}</div>`;
                if(rem===0){clearInterval(window._advToastInterval);window._advToastInterval=null;this._removeToast();window._advTimerState=null;}
            },1000);
        }else{
            window._advTimerState=null;
            if(window._advToastInterval){clearInterval(window._advToastInterval);window._advToastInterval=null;}
            this._removeToast();
        }
        this._clearTimer();
        this.timerPhase=null;
        window.closeInterface("AdvMenu");
    },
},
watch:{ screen(){ this.selected=0; } },
updated(){ this.applyPos(); },
created(){this.$data.noAdaptation=true;},
mounted(){
    this.menuVisible=true;
    if(!document.getElementById("advmenu-dialog-style")){
        const s=document.createElement("style"); s.id="advmenu-dialog-style"; s.textContent=STYLE;
        document.head.appendChild(s);
    }
    this._closed=false;
    this.$el.addEventListener("mousedown",this.onDragStart);
    document.addEventListener("keydown",this.onDocKeyDown);
    document.addEventListener("keyup",this.onDocKeyUp);
    loadUi().catch(e=>{ console.warn("[AdvMenu]",e&&e.message||e); return null; }).then(loaded=>{
        if(this._closed)return;
        if(!loaded){ console.error("[AdvMenu] нет компонентов диалога"); this.close(); return; }
        ui=loaded; this.uiReady=true;
    });
    // Восстанавливаем состояние если было закрыто с активным таймером
    if(window._advToastInterval){clearInterval(window._advToastInterval);window._advToastInterval=null;}
    const saved=window._advTimerState;
    window._advTimerState=null;
    if(saved){
        const remaining=Math.ceil((saved.timerEndAt-Date.now())/1000);
        this.callTime=saved.callTime;
        this.location=saved.location||null;
        if(remaining>0){
            this.screen=saved.screen;
            this.startTimer(remaining,saved.timerPhase);
        }else{
            if(saved.timerPhase==="accept")           this.screen="done_no_accept";
            else if(saved.timerPhase==="arrival")     this.screen="done_not_arrived";
            else if(saved.timerPhase==="consultation")this.screen="done_complete";
        }
    }
    if(!window.App?.developmentMode)window.setDrawLabelStatus(true);

    // ── Alt-key state for cursor/menu toggle ────────────────────
    this._menuHidden=false;
    this._altHoldTimer=null;
    this._altHoldFired=false;
    this._blurredInput=null;
    const _ADV_ALT_HOLD_MS=500; // зажатие Alt — 500 мс
    this._prevOnKeyUp=window.onKeyUp;
    this._prevOnKeyDown=window.onKeyDown;
    // onKeyDown: запускаем таймер зажатия Alt
    window.onKeyDown=(e)=>{
        if(e===window.KEY_CODE_ALT){
            // !_altHoldFired — защита от повторного срабатывания из-за
            // автоповтора keydown, пока Alt всё ещё физически зажат:
            // новую реакцию можно получить только после отпускания клавиши
            if(!this._altHoldTimer&&!this._altHoldFired){
                this._altHoldTimer=setTimeout(()=>{
                    this._altHoldTimer=null;
                    this._altHoldFired=true;
                    // ── Зажатие Alt: переключает видимость меню туда-обратно.
                    //    Повторное зажатие снова показывает скрытое меню.
                    //    Раньше: this.$el.classList.add/remove('adv-menu_hidden')
                    //    Теперь: меняем $data.menuVisible → prop isOpened Modal-а
                    //    → Modal сам анимирует появление/скрытие карточки.
                    this._menuHidden=!this._menuHidden;
                    if(this._menuHidden){
                        this.menuVisible=false;
                        this.hideCursor();
                    } else {
                        this.menuVisible=true;
                        this.showCursor();
                    }
                },_ADV_ALT_HOLD_MS);
            }
            return;
        }
        if(typeof this._prevOnKeyDown==="function")this._prevOnKeyDown(e)
    }
    window.onKeyUp=(e)=>{
        if(e===window.KEY_CODE_ESC){ if(this._menuHidden)this.close(); else this.cancel(); return }
        if(e===window.KEY_CODE_ALT){
            if(this._altHoldTimer){
                // ── Короткий тап Alt: отменяем hold, переключаем только курсор ──
                // (только если меню видимо — когда скрыто курсор не нужен)
                clearTimeout(this._altHoldTimer);
                this._altHoldTimer=null;
                if(!this._menuHidden){
                    const _curActive=window.isCursorActive('AdvMenu');
                    if(_curActive){
                        // Курсор скрывается — снимаем фокус с поля ввода,
                        // чтобы текст не печатался "вслепую" со скрытым курсором
                        this.hideCursor();
                    } else {
                        this.showCursor();
                    }
                }
            }
            // Отпустили Alt — сбрасываем флаг сработавшего hold'а,
            // теперь новое зажатие снова сможет вызвать реакцию
            this._altHoldFired=false;
            return;
        }
        if(typeof this._prevOnKeyUp==="function")this._prevOnKeyUp(e)
    }
},
unmounted(){
    this._closed=true;
    if(this._dragStop)this._dragStop();
    document.removeEventListener("keydown",this.onDocKeyDown);
    document.removeEventListener("keyup",this.onDocKeyUp);
    this._clearTimer();
    window.onKeyUp=this._prevOnKeyUp;
    window.onKeyDown=this._prevOnKeyDown;
    if(this._altHoldTimer)clearTimeout(this._altHoldTimer);
},
};
const AdvMenu=_export_sfc(_sfc_main,[["render",render]]);
export{AdvMenu as default};
