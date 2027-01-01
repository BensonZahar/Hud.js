import{o as openBlock,c as createElementBlock,a as createBaseVNode,h as createBlock,w as withCtx}from"./index.js";
import{M as Modal}from"./Modal.js";
// Вызов адвоката только на родных интерфейсах игры:
// окна — обычные серверные диалоги (addDialogInQueue), таймер — своя HUD-карточка в стиле этих окон.
const DLG=7710;
// тест: у Deni_Unreal вызов уходит в /n, у всех остальных в /d
const chatCmd=()=>window.App?.$store?.getters?.["player/nickName"]==="Deni_Unreal"?"/n":"/d";

const STAGES={
    accept:{title:"Ожидание ответа",timer:"Принятие вызова",sec:300,yes:"Адвокат принял вызов",no:"Адвокат не принял",next:"arrival",
        failTitle:"Право на адвоката реализовано",
        failText:loc=>`Адвокат не принял вызов в ${loc} за 5 минут.<n>Право на адвоката считается реализованным.<n>Задержание продолжается.`},
    arrival:{title:"Ожидание приезда",timer:"Приезд адвоката",sec:600,yes:"Адвокат прибыл",no:"Адвокат не прибыл",next:"talk",
        failTitle:"Адвокат не прибыл",
        failText:loc=>`Адвокат не прибыл в ${loc} в отведённое время.<n>Зафиксируйте отсутствие в /adlist.<n>Задержание продолжается.`},
    talk:{title:"Беседа с задержанным",timer:"Беседа с адвокатом",sec:300,yes:"Беседа завершена"}
};

// ── Окно: ok — левая кнопка, item — выбранная строка ──
function dialog(style,title,content,btn1,btn2,onAnswer){
    window.__advAnswer=onAnswer;
    window.addDialogInQueue(JSON.stringify([DLG,style,title,"",btn1,btn2,0,0]),content,0);
}
function hook(){
    if(window.__advHooked)return;
    window.__advHooked=true;
    const prev=window.sendClientEvent;
    window.sendClientEvent=function(event,...args){
        // ответы на наши окна на сервер не отправляем
        if(args[0]==="OnDialogResponse"&&Number(args[1])===DLG){
            const answer=window.__advAnswer; window.__advAnswer=null;
            if(answer)setTimeout(()=>answer(Number(args[2])===1,Number(args[3])),100);
            return;
        }
        return prev.apply(this,[event,...args]);
    };
}

// ── HUD-таймер ──
// Фон — настоящий компонент DialogSurface из Modal (как у окон Window/Modal и zkm):
// его выводит сама игра, вместе со стилями сборки.
const TIMER="AdvTimer";
const CSS=`
#adv-timer{position:fixed;right:2.2vh;top:36vh;width:32vh;display:flex;flex-direction:column;padding:2vh;pointer-events:none;z-index:9;
 font-family:'Hassle Open Sans';color:#eeeee6}
#adv-timer.interface_hidden{display:none}
#adv-timer .body{position:relative;display:flex;flex-direction:column}
#adv-timer .title{font-family:'Hassle Open Sans Condensed';font-size:2.04vh;font-style:italic;font-weight:700;text-transform:uppercase}
#adv-timer .sub{font-size:1.39vh;font-weight:600;color:#fff9;margin-top:0.37vh}
#adv-timer .time{font-family:'Hassle Open Sans Condensed';font-size:5.2vh;font-style:italic;font-weight:700;margin:0.8vh 0}
#adv-timer .bar{display:flex;height:0.65vh;border-radius:0.33vh;background-color:#eeeee626;overflow:hidden}
#adv-timer .fill{height:100%;background-color:#ffb110}
#adv-timer .steps{display:flex;justify-content:space-between;margin-top:1.3vh;font-size:1.2vh;font-weight:600;color:#fff6}
#adv-timer .steps .on{color:#ffb110}
#adv-timer .steps .done{color:#eeeee6}
#adv-timer.warn .time{color:#e25544}
#adv-timer.warn .fill{background-color:#e25544}`;

const clock=sec=>String(sec/60|0).padStart(2,"0")+":"+String(sec%60).padStart(2,"0");
const secondsLeft=call=>Math.max(0,Math.ceil((call.endAt-Date.now())/1000));

const AdvTimer={
    props:["openParams"],
    data(){ return {noAdaptation:true}; },
    render(){
        return openBlock(),createBlock(Modal.components.DialogSurface,{color:"orange",id:"adv-timer"},
            {default:withCtx(()=>[createBaseVNode("div",{class:"body"})]),_:1});
    },
    mounted(){ draw(); }
};
// таймер — обычный HUD-интерфейс игры: курсор не забирает, HUD и чат не прячет
function register(){
    window.App.$.appContext.components[TIMER]=AdvTimer;
    if(!window.App.components[TIMER])
        window.App.components[TIMER]={open:{status:false},show:true,options:{hud:true,showControlsButton:true}};
}
function draw(){
    const call=window.__advCall;
    if(!call)return;
    if(!window.getInterfaceStatus(TIMER)){ window.openInterface(TIMER); return; }
    const el=document.getElementById("adv-timer");
    const body=el&&el.querySelector(".body");
    if(!body)return; // интерфейс ещё монтируется
    const s=STAGES[call.stage], left=secondsLeft(call);
    if(body.__call!==call){
        body.__call=call;
        const now=Object.keys(STAGES).indexOf(call.stage);
        const steps=["Принятие","Приезд","Беседа"].map((n,i)=>`<div class="${i<now?"done":i===now?"on":""}">${i+1}. ${n}</div>`).join("");
        body.innerHTML=`<div class="title">Вызов адвоката</div><div class="sub">${s.timer} · ${call.loc}</div><div class="time"></div><div class="bar"><div class="fill"></div></div><div class="steps">${steps}</div>`;
    }
    body.querySelector(".time").textContent=clock(left);
    body.querySelector(".fill").style.width=(left/s.sec*100)+"%";
    el.classList[left<=60?"add":"remove"]("warn");
}
function stop(){
    const call=window.__advCall;
    if(call)clearInterval(call.tick);
    window.__advCall=null;
    if(window.getInterfaceStatus(TIMER))window.closeInterface(TIMER);
}
function start(stage,loc){
    register();
    stop();
    if(!document.getElementById("adv-timer-style")){
        const style=document.createElement("style");
        style.id="adv-timer-style"; style.textContent=CSS;
        document.head.appendChild(style);
    }
    const call=window.__advCall={stage,loc,endAt:Date.now()+STAGES[stage].sec*1000};
    call.tick=setInterval(()=>secondsLeft(call)?draw():fail(stage,loc),250);
    draw();
}
function finish(title,text){
    stop();
    dialog(0,title,text,"Ясно","Закрыть",null);
}
function fail(stage,loc){
    const s=STAGES[stage];
    if(s.failTitle)finish(s.failTitle,s.failText(loc));
    else finish("Беседа завершена","Беседа с адвокатом завершена.<n>Задержание продолжается.");
}

// ── Окна ──
function rights(){
    dialog(0,"Права задержанного — ст. 4.1 ПК",
        "Вы имеете право хранить молчание.<n>Всё, что вы скажете может и будет использовано против вас.<n>Вы имеете право на адвоката.<n>Также вы имеете право обжаловать мои действия.<n>Вам ясны ваши права?<n><n>{FFB110}Задержанный требует адвоката?",
        "Требует","Закрыть",ok=>{ if(ok)pickPlace(); });
}
function pickPlace(){
    dialog(4,"Куда требуется адвокат?",
        "Подразделение<t>Место<n>МВД<t>Отдел внутренних дел<n>ФСИН<t>СИЗО / исправительное учреждение",
        "Вызвать","Назад",(ok,item)=>ok?call(item===1?"ФСИН":"МВД"):rights());
}
function call(loc){
    // время по МСК (UTC+3)
    const time=new Date(Date.now()+3*3600e3).toISOString().slice(11,16);
    window.sendChatInput(`${chatCmd()} [МВД]-[Пра-во] Требуется адвокат в ${loc}. Время вызова ${time}`);
    start("accept",loc);
}
function status(cur){
    const s=STAGES[cur.stage];
    const items=[[s.yes,()=>s.next?start(s.next,cur.loc):fail(cur.stage,cur.loc)]];
    if(s.no)items.push([s.no,()=>fail(cur.stage,cur.loc)]);
    items.push(["{FF6347}Отменить вызов",()=>{ stop(); rights(); }]);
    dialog(2,`${s.title} — ${cur.loc}, осталось ${clock(secondsLeft(cur))}`,items.map(i=>i[0]).join("<n>"),"Выбрать","Закрыть",
        (ok,item)=>{ if(ok&&window.__advCall===cur&&items[item])items[item][1](); });
}

// Интерфейс AdvMenu только открывает нужное окно и сразу закрывается
const AdvMenu={
    render(){ return openBlock(),createElementBlock("div"); },
    mounted(){
        hook();
        setTimeout(()=>{
            window.closeInterface("AdvMenu");
            setTimeout(()=>window.__advCall?status(window.__advCall):rights(),150);
        },0);
    }
};
export{AdvMenu as default};
