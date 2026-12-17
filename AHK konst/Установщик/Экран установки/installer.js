// Логика слайдов — копия из Loading лаунчера (SLIDE_STEP_MS = 8000, shuffle-очередь)
const A = './assets/';
const slides = [
  {art:'art-0-DWErSaxc.jpg',artStyle:{left:'-4.4vh',top:'-14.8vh',width:'71.1vh',height:'71.1vh'},patternHeight:'31vh',watermark:'watermark-0-B6XqJ1xc.png',watermarkStyle:{left:'46.3vh',top:'6.7vh',width:'56.2vh',height:'42.3vh','--rotate':'26deg'}},
  {art:'art-1-Dlllejcp.jpg',artStyle:{left:'-7.9vh',top:'-18.4vh',width:'78.1vh',height:'78.1vh'},patternHeight:'100%',watermark:'watermark-1-CYA0IVHD.png',watermarkStyle:{left:'13.1vh',top:'32vh',width:'62.7vh',height:'47.1vh','--rotate':'26deg'}},
  {art:'art-2-2BOFSTZg.jpg',artStyle:{left:'-7.9vh',top:'-18.4vh',width:'78.1vh',height:'78.1vh'},patternHeight:'100%',watermark:'watermark-2-rSlnjtkm.png',watermarkStyle:{left:'22.7vh',top:'12.5vh',width:'82.3vh',height:'47.1vh','--rotate':'-93.3deg'}},
  {art:'art-3-7cEhPbyX.jpg',artStyle:{left:'-4.4vh',top:'-25.6vh',width:'71.1vh',height:'71.1vh'},patternHeight:'100%',watermark:'watermark-3-BrAkBgyD.png',watermarkStyle:{left:'30.9vh',top:'7.2vh',width:'70.7vh',height:'53vh','--rotate':'26deg'}}
];
const root = document.getElementById('slides');
const els = slides.map(s => {
  const slide = document.createElement('div'); slide.className = 'loading__slide';
  slide.innerHTML = `<div class="loading__zoom"><div class="loading__pattern"><img class="loading__watermark" alt=""></div><div class="loading__art-mask"><img class="loading__art" alt=""></div></div>`;
  const wm = slide.querySelector('.loading__watermark'), art = slide.querySelector('.loading__art');
  wm.src = A + s.watermark; art.src = A + s.art;
  slide.querySelector('.loading__pattern').style.height = s.patternHeight;
  for (const [k,v] of Object.entries(s.watermarkStyle)) wm.style.setProperty(k,v);
  for (const [k,v] of Object.entries(s.artStyle)) art.style.setProperty(k,v);
  root.appendChild(slide); return slide;
});
const shuffle = a => { const r=[...a]; for (let i=r.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[r[i],r[j]]=[r[j],r[i]];} return r; };
let queue = [];
const take = on => { if(!queue.length){queue=shuffle(slides.map((_,i)=>i)); while(on.includes(queue[0])) queue.push(queue.shift());} return queue.shift(); };
let cur = take([]), prev = null, first = true;
const render = () => els.forEach((e,i)=>{ e.classList.toggle('loading__slide_current',i===cur); e.classList.toggle('loading__slide_previous',i===prev); e.classList.toggle('loading__slide_initial',i===cur&&first); });
const next = () => { const n = take([cur,prev]); first=false; prev=cur; cur=n; render(); setTimeout(next, 8000); };
render(); setTimeout(next, 8000);

// API для установщика: setInstallProgress({progress:0..100, status:'Установка...', speed:'12 МБ/с'})
window.setInstallProgress = ({progress, status = '', speed = ''} = {}) => {
  const p = document.getElementById('progress');
  p.style.display = typeof progress === 'number' ? '' : 'none';
  if (typeof progress !== 'number') return;
  document.getElementById('fill').style.width = Math.min(Math.max(progress,0),100) + '%';
  document.getElementById('status').innerHTML = status;
  document.getElementById('speed').textContent = speed;
  document.getElementById('dot').style.display = speed ? '' : 'none';
};
// Демо, если открыть без установщика (index.html?demo)
if (location.search.includes('demo')) {
  let v = 0; const t = setInterval(() => { v = Math.min(100, v + Math.random()*3); setInstallProgress({progress:Math.round(v), status:'Установка файлов', speed:(8+Math.random()*6).toFixed(1)+' МБ/с'}); if (v>=100) clearInterval(t); }, 200);
}
