import{r as resolveComponent,o as openBlock,c as createElementBlock,b as createVNode,a as createBaseVNode,F as Fragment,h as renderList,n as normalizeClass,e as createTextVNode,t as toDisplayString,f as createCommentVNode,w as withCtx,T as Transition,_ as _export_sfc}from"./index.js";
// render написан вручную, без patchFlag у большинства узлов, поэтому блочная
// оптимизация Vue ломала обновление (insertBefore of null при поиске).
// Отключаем её: каждое обновление сравнивает всё дерево.
// Имена свои: openBlock/createElementBlock уже объявляет загрузчик.
const noBlock=()=>{};
const plainEl=(type,props,children,flag,dyn)=>createVNode(type,props,children,flag,dyn);

import{M as ModalComponent,a as MODAL_TYPES,b as MODAL_COLOR_TYPES}from"./Modal.js";

// SVG иконки — вместо Unicode-символов которые не работают в CEF
const SVG_SEARCH=`<svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="5.5" cy="5.5" r="4" stroke="rgba(244,241,225,0.4)" stroke-width="1.5"/><line x1="8.5" y1="8.5" x2="13" y2="13" stroke="rgba(244,241,225,0.4)" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const SVG_STAR=`<svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M16 3l3.09 6.26L26 10.27l-5 4.87 1.18 6.88L16 18.77l-6.18 3.25L11 15.14 6 10.27l6.91-1.01L16 3z" fill="rgba(244,241,225,0.08)" stroke="rgba(244,241,225,0.15)" stroke-width="1"/></svg>`;
const SVG_CHECK=`<svg width="10" height="8" viewBox="0 0 10 8" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 4l3 3 5-6" stroke="#141414" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SVG_RECEIPT=`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="2" width="20" height="24" rx="2" fill="rgba(244,241,225,0.06)" stroke="rgba(244,241,225,0.18)" stroke-width="1.2"/><line x1="8" y1="8" x2="20" y2="8" stroke="rgba(244,241,225,0.25)" stroke-width="1.2"/><line x1="8" y1="12" x2="20" y2="12" stroke="rgba(244,241,225,0.25)" stroke-width="1.2"/><line x1="8" y1="16" x2="16" y2="16" stroke="rgba(244,241,225,0.25)" stroke-width="1.2"/><line x1="8" y1="20" x2="14" y2="20" stroke="rgba(244,241,225,0.15)" stroke-width="1.2"/></svg>`;

// ══════════════════════════════════════════════════════════════════
//  Автоисправление раскладки клавиатуры для поиска (EN → RU)
// ══════════════════════════════════════════════════════════════════
const EN_TO_RU_LAYOUT={
	"`":"ё","q":"й","w":"ц","e":"у","r":"к","t":"е","y":"н","u":"г","i":"ш","o":"щ","p":"з","[":"х","]":"ъ",
	"a":"ф","s":"ы","d":"в","f":"а","g":"п","h":"р","j":"о","k":"л","l":"д",";":"ж","'":"э",
	"z":"я","x":"ч","c":"с","v":"м","b":"и","n":"т","m":"ь",",":"б",".":"ю","/":"."
};
function fixLayout(str){
	let out="";
	for(const ch of str)out+=EN_TO_RU_LAYOUT[ch]!==undefined?EN_TO_RU_LAYOUT[ch]:ch;
	return out;
}

// ══════════════════════════════════════════════════════════════════
//  Унификация «ё» и «е» при поиске
// ══════════════════════════════════════════════════════════════════
function normalizeText(str){
	return str?str.toLowerCase().replace(/ё/g,"е"):"";
}

// ══════════════════════════════════════════════════════════════════
//  Точный поиск по номеру статьи
// ══════════════════════════════════════════════════════════════════
function isNumericQuery(q){return /^[0-9]+(\.[0-9]+)*$/.test(q);}
function numMatch(num,q){return num===q||num.startsWith(q+".");}

// ══════════════════════════════════════════════════════════════════
//  Разбор текста главы на отдельные статьи/пункты
// ══════════════════════════════════════════════════════════════════
const STATYA_START_RE=/<span style="color:#00b300"><b>Статья ([0-9]+(?:\.[0-9]+)*)<\/b><\/span>/g;
const PUNKT_START_RE=/<b>([0-9]+(?:\.[0-9]+)+)<\/b>/g;
function parseSubArticles(text){
	if(!text)return[];
	let matches=[...text.matchAll(STATYA_START_RE)];
	if(matches.length===0)matches=[...text.matchAll(PUNKT_START_RE)];
	if(matches.length===0)return[];
	const result=[];
	for(let i=0;i<matches.length;i++){
		const num=matches[i][1];
		const start=matches[i].index;
		const end=i+1<matches.length?matches[i+1].index:text.length;
		const html=text.slice(start,end).trim().replace(/\n+$/,"");
		let plain=html.replace(/<[^>]+>/g,"").trim();
		plain=plain.replace(/^Статья\s*[0-9.]+\s*-\s*/,"").replace(/^[0-9.]+\s*/,"");
		let title=plain.split(/\n|\|/)[0].trim();
		if(title.length>90)title=title.slice(0,87)+"…";
		result.push({num,title,html});
	}
	return result;
}

// ══════════════════════════════════════════════════════════════════
//  Производительность: задержка поиска, порционный вывод, кэши
// ══════════════════════════════════════════════════════════════════
const SEARCH_DELAY_MS=250; // поиск запускается после паузы в наборе
const LAW_PAGE_LINES=120;  // сколько строк законов рисуем за один раз
const HL_MIN_LEN=3;        // подсветка с 3 букв: на 1–2 буквах совпадает почти всё

const _linesCache=new Map();
function lawLines(text){
	const key=text||"";
	let lines=_linesCache.get(key);
	if(!lines){lines=parseLawLines(key);_linesCache.set(key,lines);}
	return lines;
}
// HTML статьи разбирается один раз, а не на каждую букву в поиске
const _indexCache=new WeakMap();
const _stripHtml=html=>normalizeText(String(html||"").replace(/<[^>]+>/g," ").replace(/\s+/g," "));
function articleIndex(a){
	let idx=_indexCache.get(a);
	if(!idx){
		idx={
			title:normalizeText(a.title),
			plain:_stripHtml(a.text),
			subs:parseSubArticles(a.text).map(s=>({num:s.num,html:s.html,title:s.title,titleNorm:normalizeText(s.title),plain:_stripHtml(s.html)}))
		};
		_indexCache.set(a,idx);
	}
	return idx;
}
// Замороженные данные Vue не оборачивает в реактивные прокси
function deepFreeze(obj){
	if(obj&&typeof obj==="object"&&!Object.isFrozen(obj)){
		Object.freeze(obj);
		for(const k in obj)deepFreeze(obj[k]);
	}
	return obj;
}

// ── Статические узлы ──────────────────────────────────────────────
const _hoisted_search={class:"laws-helper__search"};
const _hoisted_body={class:"laws-helper__body"};

// ══════════════════════════════════════════════════════════════════
//  Оформление текста статьи «как на форуме».
//  Каждый абзац — отдельная строка: [маркер | текст]. Жирный/цветной
//  кусок вынесен в свой блок, т.к. в игре inline-разметка ненадёжна.
// ══════════════════════════════════════════════════════════════════
const LAW_LABEL_RE=/^((?:Мера наказания|Наказание|Штраф|Примечание|Исключение)(?:\s*№?\s*\d+)?\s*[:—–])\s*(.*)$/;
const LAW_MARK_RE=/^(\d+(?:\.\d+)*[.)](?=\s)|\d+(?:\.\d+)+(?=\s)|[а-яё]\)|[•—–-](?=\s))\s*(.*)$/;
function parseLawLines(text){
	return String(text||"").replace(/<br\s*\/?>/gi,"\n").replace(/<[^>]+>/g,"").split("\n")
		.map(l=>l.trim()).filter(Boolean).map(l=>{
			let m=l.match(/^(Статья\s+\d+(?:\.\d+)*\.?)\s+(.*)$/);
			if(m)return{type:"head",mark:m[1],text:m[2]};
			m=l.match(LAW_LABEL_RE);
			if(m)return{type:/^Примеч|^Исключ/.test(m[1])?"note":"penalty",mark:m[1],text:m[2]};
			m=l.match(LAW_MARK_RE);
			if(m)return{type:"item",mark:m[1],text:m[2]};
			return{type:"plain",mark:"",text:l};
		});
}
// ── Подсветка найденного ──────────────────────────────────────────
// Строка с совпадением режется на слова-блоки (flex-wrap), без inline-разметки.
function searchTerms(search){
	const q=normalizeText(String(search||"").trim());
	if(q.length<HL_MIN_LEN&&!isNumericQuery(q))return[];
	return[...new Set([q,fixLayout(q)])].filter(Boolean);
}
function hlNode(cls,str,terms){
	const norm=normalizeText(str),hit=new Array(str.length).fill(false);
	let any=false;
	for(const t of terms)for(let i=norm.indexOf(t);i!==-1;i=norm.indexOf(t,i+t.length)){
		hit.fill(true,i,i+t.length);any=true;
	}
	if(!any)return noBlock(),plainEl("div",{key:cls+"-plain",class:cls},toDisplayString(str),-2);
	const words=[];
	for(const m of str.matchAll(/\S+/g)){
		const parts=[];
		for(let i=0;i<m[0].length;i++){
			const on=hit[m.index+i],last=parts[parts.length-1];
			if(last&&last.on===on)last.s+=m[0][i];else parts.push({on,s:m[0][i]});
		}
		// пробел внутри найденной фразы тоже подсвечиваем
		const end=m.index+m[0].length;
		words.push({parts,join:!!(hit[end]&&hit[end-1])});
	}
	return noBlock(),plainEl("div",{key:cls+"-hl",class:normalizeClass([cls,"zkm-hl-text"])},words.map((w,i)=>
		createBaseVNode("div",{key:i,class:normalizeClass(["zkm-hl-word",{"zkm-hl-word_join":w.join}])},[
			...w.parts.map((p,j)=>createBaseVNode("div",{key:j,class:p.on?"zkm-hl":"zkm-nohl"},toDisplayString(p.s),1)),
			w.join?createBaseVNode("div",{key:"sp",class:"zkm-hl zkm-hl-space"}):createCommentVNode("",true)
		])
	),-2);
}

function renderLawText(text,terms){
	return plainEl("div",{key:"text",class:"laws-helper__inline-article-text"},lawLines(text).map((ln,i)=>
		createBaseVNode("div",{key:i,class:"zkm-law-line zkm-law-line_"+ln.type},[
			ln.mark?createBaseVNode("div",{key:"m",class:"zkm-law-mark"},toDisplayString(ln.mark),1):createCommentVNode("",true),
			ln.text?hlNode("zkm-law-body",ln.text,terms):createCommentVNode("",true)
		])
	),-2);
}

// ══════════════════════════════════════════════════════════════════
//  render — корневой элемент теперь <Modal>, как в Window.js /
//  SideMenu.js. Фон, рамка, свечение и граффити рисует Modal.
//  В слоте: строка табов + кнопок, строка поиска, тело
//  (ЗАКОНЫ / РОЗЫСК / ШТРАФЫ / БИНДЕР).
// ══════════════════════════════════════════════════════════════════
function renderSearch(tabKey,$options){
	return noBlock(),plainEl("div",{key:"search",class:"laws-helper__search"},[
		createBaseVNode("span",{class:"laws-helper__search-icon",innerHTML:SVG_SEARCH}),
		createBaseVNode("input",{
			type:"text",
			placeholder:tabKey==="fines"?"Поиск статьи КоАП...":tabKey==="laws"?"Поиск по статьям и документам...":"Поиск нарушения...",
			onInput:$event=>$options.onSearchInput($event.target.value)
		},null,40,["onInput","placeholder"])
	],-2);
}

function render(_ctx,_cache,$props,$setup,$data,$options){
	const currentTabKey=$options.visibleTabs[$data.currentTab]?.key;
	// Режим «только законы»: вместо одинокой вкладки — своя шапка окна
	const single=$options.visibleTabs.length===1;
	const headSearch=single||currentTabKey==="laws";
	const subtitle={laws:"Законы",wanted:"Выдача розыска",fines:"Выдача штрафа"}[currentTabKey]||"";
	return createVNode(ModalComponent,{
		class:normalizeClass(["zkm window",{"zkm_laws":currentTabKey==="laws","zkm_big":single||currentTabKey==="laws"}]),
		isOpened:$data.zkmIsOpened,
		colorType:MODAL_COLOR_TYPES.ORANGE,
		type:MODAL_TYPES.NO_OVERLAY,
		titleIsHtml:true,
		title:single?"":$options.titleHtml
	},{
		default:withCtx(()=>[
			// ─── Подзаголовок: табы + кнопки ─────────────────────────────
			createBaseVNode("div",{class:"zkm__subheader"},[
				single?(noBlock(),plainEl("div",{key:"brand",class:"zkm-brand"},[
					createBaseVNode("div",{class:"zkm-brand__title"},[
						createBaseVNode("div",{class:"zkm-brand__name"},"KONST"),
						createBaseVNode("div",{class:"zkm-brand__accent"},"AHK")
					]),
					createBaseVNode("div",{class:"zkm-brand__subtitle"},toDisplayString(subtitle),1)
				])):(noBlock(),plainEl("div",{key:"tabs",class:"laws-helper__tabs"},[
					(noBlock(true),plainEl(Fragment,null,renderList($options.visibleTabs,(tab,i)=>(
						noBlock(),plainEl("div",{
							class:normalizeClass(["laws-helper__tab",{"laws-helper__tab_active":i===$data.currentTab}]),
							key:tab.key,
							onClick:$event=>$options.selectTab(i)
						},toDisplayString(tab.title),11,["onClick"])
					)),128))
				])),
				createBaseVNode("div",{class:"zkm__header-actions"},[
					headSearch?renderSearch(currentTabKey,$options):createCommentVNode("",true),
					createBaseVNode("div",{
						class:"laws-helper__icon-btn laws-helper__close-btn",
						onClick:$options.close
					},"X",8,["onClick"])
				])
			]),
			// ─── Строка поиска (на табе ЗАКОНЫ она справа в шапке) ───────
			!headSearch?renderSearch(currentTabKey,$options):createCommentVNode("",true),
			// Фильтр по документу — только для таба ЗАКОНЫ. Отдельным блоком под поиском, две строки без переноса
			// (flex-wrap и прокрутка вбок в игре работают ненадёжно).
			currentTabKey==="laws"
				?(noBlock(),plainEl("div",{key:"law-filters",class:"laws-helper__search-filters"},_lawServerId()===6?FILTER_ROWS_6.map((row,r)=>
						createVNode_row(row,r,$data,$options)):[
						createBaseVNode("div",{class:"laws-helper__search-filters-row"},[
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="all"}]),
								onClick:$event=>$options.selectLawDoc("all")
							},"Все",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_koap",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="koap"}]),
								onClick:$event=>$options.selectLawDoc("koap")
							},"КоАП",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_uk",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="uk"}]),
								onClick:$event=>$options.selectLawDoc("uk")
							},"УК",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_proc",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="proc"}]),
								onClick:$event=>$options.selectLawDoc("proc")
							},"Проц.",10,["onClick"]),
							_lawServerId()===12?createCommentVNode("",true):createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_kto",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="kto"}]),
								onClick:$event=>$options.selectLawDoc("kto")
							},"КТО",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_euss",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="euss"}]),
								onClick:$event=>$options.selectLawDoc("euss")
							},"ЕУСС",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_zot",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="zot"}]),
								onClick:$event=>$options.selectLawDoc("zot")
							},"ЗОТ",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_euvs",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="euvs"}]),
								onClick:$event=>$options.selectLawDoc("euvs")
							},"ЕУВС",10,["onClick"])
						]),
						createBaseVNode("div",{class:"laws-helper__search-filters-row"},[
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_gostayna",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="gostayna"}]),
								onClick:$event=>$options.selectLawDoc("gostayna")
							},"Гостайна",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_terror",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="terror"}]),
								onClick:$event=>$options.selectLawDoc("terror")
							},"Терроризм",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_kontrol",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="kontrol"}]),
								onClick:$event=>$options.selectLawDoc("kontrol")
							},"Проверки",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_neprik",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="neprik"}]),
								onClick:$event=>$options.selectLawDoc("neprik")
							},"Неприк.",10,["onClick"]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_ierarhiya",{"laws-helper__fine-filter-btn_active":$data.lawDocType==="ierarhiya"}]),
								onClick:$event=>$options.selectLawDoc("ierarhiya")
							},"Иерархия",10,["onClick"])
						])
				]))
				:createCommentVNode("",true),
			// ─── Тело ─────────────────────────────────────────────────────
			createBaseVNode("div",_hoisted_body,[
				// ─── ТАБ: ЗАКОНЫ ──────────────────────────────────────────
				currentTabKey==="laws"
					?(noBlock(),plainEl("div",{key:"laws",class:"laws-helper__laws-inline-wrap",onScroll:$options.onLawScroll},[
						$data.lawsLoading
							?(noBlock(),plainEl("div",{key:"loading",class:"laws-helper__inline-empty"},"Загрузка законов..."))
							:$data.lawsLoadError
								?(noBlock(),plainEl("div",{key:"error",class:"laws-helper__inline-empty"},"Не удалось загрузить законы. Проверьте соединение."))
								:$options.filteredLawDocuments.length===0
									?(noBlock(),plainEl("div",{key:"empty",class:"laws-helper__inline-empty"},"Ничего не найдено."))
									:(noBlock(true),plainEl(Fragment,null,renderList($options.lawPage.docs,(doc)=>(
										noBlock(),plainEl("div",{key:doc.id,class:"laws-helper__inline-doc"},[
											createBaseVNode("div",{class:"laws-helper__inline-doc-header"},[
												createBaseVNode("div",{
													class:normalizeClass(["laws-helper__article-doc-tag","laws-helper__article-doc-tag_"+doc.id])
												},toDisplayString(doc.title),3),
												createBaseVNode("span",{class:"laws-helper__inline-doc-title"},toDisplayString(
													doc.title==="КоАП"?"Кодекс об административных правонарушениях":
													doc.title==="УК"?"Уголовный кодекс":
													doc.title==="Процессуальный кодекс"?"Процессуальный кодекс":
													doc.title==="Закон о КТО"?"Закон о контртеррористической операции":
													doc.title==="ЕУСС"?"Единый устав силовых структур":
													doc.title==="Закон о ЗОТ"?"Закон о закрытых и охраняемых территориях":
													doc.title==="ЕУВС"?"Единый устав вспомогательных структур":
													doc.id==="gostayna"?"Федеральный закон о государственной тайне":
													doc.id==="terror"?"Федеральный закон о противодействии терроризму":
													doc.id==="kontrol"?"Федеральный закон о государственном контроле и проверках":
													doc.id==="neprik"?"Федеральный закон о неприкосновенности лиц":
													doc.id==="ierarhiya"?"Федеральный конституционный закон об иерархической структуре в органах власти":
													doc.title
												),1)
											]),
											(noBlock(true),plainEl(Fragment,null,renderList(doc.articles,(art,artIndex)=>(
												noBlock(),plainEl("div",{key:art.id,class:"laws-helper__inline-article"},[
													art.chapter&&art.chapter!==doc.articles[artIndex-1]?.chapter
														?(noBlock(),plainEl("div",{key:"chapter",class:"zkm-law-chapter"},toDisplayString(art.chapter),1))
														:createCommentVNode("",true),
													art.title?(noBlock(),plainEl("div",{key:"head",class:"laws-helper__inline-article-head"},[
														createBaseVNode("div",{class:"laws-helper__inline-article-num"},"Статья "+toDisplayString(art.num)+".",1),
														hlNode("laws-helper__inline-article-title",art.title,$options.terms)
													])):createCommentVNode("",true),
													art.text
														?(noBlock(),renderLawText(art.text,$options.terms))
														:(noBlock(),plainEl("div",{key:"no-text",class:"laws-helper__inline-empty"},"Текст статьи пока не добавлен."))
												])
											)),128))
										])
									)),128)),
						$options.lawPage.hasMore
							?(noBlock(),plainEl("div",{key:"more",class:"laws-helper__inline-empty",style:{cursor:"pointer",padding:"1.5vh"},onClick:$options.showMoreLaws},
								"Показать ещё (показано "+$options.lawPage.shown+" из "+$options.lawPage.total+")"))
							:createCommentVNode("",true)
					]))
				// ─── ТАБ: РОЗЫСК ──────────────────────────────────────────
				:currentTabKey==="wanted"
					?(noBlock(),plainEl("div",{key:"wanted",class:"laws-helper__wanted-layout"},[
						createBaseVNode("div",{class:"laws-helper__laws-list"},[
							$data.articlesLoading
								?(noBlock(),plainEl("div",{key:"loading",class:"laws-helper__reader-empty-text"},"Загрузка статей..."))
								:$data.articlesLoadError
									?(noBlock(),plainEl("div",{key:"error",class:"laws-helper__reader-empty-text"},"Не удалось загрузить статьи. Проверьте соединение."))
									:(noBlock(true),plainEl(Fragment,null,renderList($options.filteredArticles,(art)=>(
										noBlock(),plainEl("div",{
											key:art.id,
											class:normalizeClass(["laws-helper__article-row",{"laws-helper__article-row_checked":$data.selectedArticles.includes(art.id)}]),
											onClick:$event=>$options.toggleArticle(art.id)
										},[
											createBaseVNode("div",{class:"laws-helper__article-check"},[
												createBaseVNode("div",{
													class:normalizeClass(["laws-helper__checkbox",{"laws-helper__checkbox_checked":$data.selectedArticles.includes(art.id)}])
												},[
													$data.selectedArticles.includes(art.id)
														?(noBlock(),plainEl("span",{key:"chk",class:"laws-helper__checkbox-svg",innerHTML:SVG_CHECK}))
														:createCommentVNode("",true)
												],2)
											]),
											createBaseVNode("div",{class:"laws-helper__article-num"},toDisplayString(art.num),1),
											createBaseVNode("div",{
												class:normalizeClass(["laws-helper__article-type","laws-helper__article-type_"+art.type.toLowerCase()])
											},toDisplayString(art.type),2),
											createBaseVNode("div",{class:"laws-helper__article-info"},[
												hlNode("laws-helper__article-title",art.title,$options.terms),
												art.note?(noBlock(),hlNode("laws-helper__article-note",/^примечание/i.test(art.note)?art.note:"Примечание: "+art.note,$options.terms)):createCommentVNode("",true)
											]),
											createBaseVNode("div",{class:"laws-helper__article-term"},toDisplayString(art.term),1)
										],10,["onClick"])
									)),128))
						]),
						createBaseVNode("div",{class:"laws-helper__wanted-panel"},[
							createBaseVNode("div",{class:"laws-helper__wanted-title"},"ВЫДАЧА РОЗЫСКА"),
							createBaseVNode("div",{class:"laws-helper__wanted-title-line"}),
							$data.selectedArticles.length===0
								?(noBlock(),plainEl("div",{key:"empty",class:"laws-helper__wanted-empty"},[
									createBaseVNode("div",{class:"laws-helper__wanted-star-icon",innerHTML:SVG_STAR}),
									createBaseVNode("div",{class:"laws-helper__wanted-empty-text"},[
										createBaseVNode("span",null,"Список нарушений пуст."),
										createBaseVNode("span",null,"Кликните по статье слева,"),
										createBaseVNode("span",null,"чтобы добавить в розыск.")
									])
								]))
								:(noBlock(),plainEl("div",{key:"list",class:"laws-helper__wanted-selected-list"},[
									(noBlock(true),plainEl(Fragment,null,renderList($options.selectedArticleObjects,(art)=>(
										noBlock(),plainEl("div",{key:art.id,class:"laws-helper__wanted-sel-item"},[
											createBaseVNode("span",{class:"laws-helper__wanted-sel-num"},toDisplayString(art.num),1),
											createBaseVNode("span",{class:"laws-helper__wanted-sel-title"},toDisplayString(art.title),1),
											createBaseVNode("span",{class:"laws-helper__wanted-sel-term"},toDisplayString(art.term),1),
											art.termMax?createBaseVNode("input",{class:"zkm-amount-input",type:"text",title:"от "+art.termMin+" до "+art.termMax,value:$data.termValues[art.id]??art.term,onInput:$event=>{$data.termValues={...$data.termValues,[art.id]:$event.target.value};}},null,40,["value","onInput"]):createCommentVNode("",true)
										])
									)),128))
								])),
							createBaseVNode("div",{class:"laws-helper__wanted-stars-row"},[
								createBaseVNode("span",{class:"laws-helper__wanted-stars-label"},"ЗВЕЗДЫ РОЗЫСКА:"),
								createBaseVNode("span",{
									class:normalizeClass(["laws-helper__wanted-stars-value",{"laws-helper__wanted-stars-value_capped":$options.isTermOverCap}])
								},toDisplayString($options.cappedTerm)+" лет",3)
							]),
							createBaseVNode("div",{class:"laws-helper__wanted-id-label"},"ID НАРУШИТЕЛЯ"),
							createBaseVNode("input",{
								class:"laws-helper__wanted-id-input",
								type:"text",
								placeholder:"Введите ID нарушителя",
								value:$data.wantedId,
								onInput:$event=>{$data.wantedId=$event.target.value}
							},null,40,["value","onInput"]),
							createBaseVNode("div",{class:"laws-helper__wanted-btns"},[
								createBaseVNode("button",{
									class:"laws-helper__wanted-btn laws-helper__wanted-btn_clear",
									onClick:$options.clearWanted
								},"ОЧИСТИТЬ",8,["onClick"]),
								createBaseVNode("button",{
									class:"laws-helper__wanted-btn laws-helper__wanted-btn_issue",
									onClick:$options.issueWanted
								},"ОБЪЯВИТЬ В РОЗЫСК",8,["onClick"])
							])
						])
					]))
				// ─── ТАБ: ШТРАФЫ ──────────────────────────────────────────
				:currentTabKey==="fines"
					?(noBlock(),plainEl("div",{key:"fines",class:"laws-helper__wanted-layout"},[
						createBaseVNode("div",{class:"laws-helper__laws-list"},[
							// Фильтр по типу (ДПС / ППС)
							createBaseVNode("div",{class:"laws-helper__fine-filter"},[
								createBaseVNode("div",{
									class:normalizeClass(["laws-helper__fine-filter-btn",{"laws-helper__fine-filter-btn_active":$data.fineKoapType==="all"}]),
									onClick:$event=>{$data.fineKoapType="all";}
								},"Все",10,["onClick"]),
								createBaseVNode("div",{
									class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__fine-filter-btn_dps",{"laws-helper__fine-filter-btn_active":$data.fineKoapType==="ДПС"}]),
									onClick:$event=>{$data.fineKoapType="ДПС";}
								},"ДПС",10,["onClick"]),
								createBaseVNode("div",{
									class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__fine-filter-btn_pps",{"laws-helper__fine-filter-btn_active":$data.fineKoapType==="ППС"}]),
									onClick:$event=>{$data.fineKoapType="ППС";}
								},"ППС",10,["onClick"])
							]),
							$data.articlesLoading
								?(noBlock(),plainEl("div",{key:"loading",class:"laws-helper__reader-empty-text"},"Загрузка статей..."))
								:$data.articlesLoadError
									?(noBlock(),plainEl("div",{key:"error",class:"laws-helper__reader-empty-text"},"Не удалось загрузить статьи. Проверьте соединение."))
									:(noBlock(true),plainEl(Fragment,null,renderList($options.filteredKoapArticles,(art)=>(
										noBlock(),plainEl("div",{
											key:art.id,
											class:normalizeClass(["laws-helper__article-row",{"laws-helper__article-row_checked":$data.selectedFineArticles.includes(art.id)}]),
											onClick:$event=>$options.toggleFineArticle(art.id)
										},[
											createBaseVNode("div",{class:"laws-helper__article-check"},[
												createBaseVNode("div",{
													class:normalizeClass(["laws-helper__checkbox",{"laws-helper__checkbox_checked":$data.selectedFineArticles.includes(art.id)}])
												},[
													$data.selectedFineArticles.includes(art.id)
														?(noBlock(),plainEl("span",{key:"chk",class:"laws-helper__checkbox-svg",innerHTML:SVG_CHECK}))
														:createCommentVNode("",true)
												],2)
											]),
											createBaseVNode("div",{class:"laws-helper__article-num"},toDisplayString(art.num),1),
											createBaseVNode("div",{
												class:normalizeClass(["laws-helper__article-type","laws-helper__article-type_"+art.type.toLowerCase()])
											},toDisplayString(art.type),2),
											createBaseVNode("div",{class:"laws-helper__article-info"},[
												hlNode("laws-helper__article-title",art.title,$options.terms),
												art.note?(noBlock(),hlNode("laws-helper__article-note",art.note,$options.terms)):createCommentVNode("",true)
											]),
											art.revoke?(noBlock(),plainEl("div",{key:"revoke-badge",class:"laws-helper__article-revoke-badge"},"ВУ")):createCommentVNode("",true),
											createBaseVNode("div",{class:"laws-helper__article-term"},toDisplayString(art.fine.toLocaleString("ru-RU"))+" ₽",1)
										],10,["onClick"])
									)),128))
						]),
						// Правая панель штрафа
						createBaseVNode("div",{class:"laws-helper__wanted-panel"},[
							createBaseVNode("div",{class:"laws-helper__wanted-title"},"ВЫДАЧА ШТРАФА"),
							createBaseVNode("div",{class:"laws-helper__wanted-title-line laws-helper__fine-title-line"}),
							$data.selectedFineArticles.length===0
								?(noBlock(),plainEl("div",{key:"empty",class:"laws-helper__wanted-empty"},[
									createBaseVNode("div",{class:"laws-helper__wanted-star-icon",innerHTML:SVG_RECEIPT}),
									createBaseVNode("div",{class:"laws-helper__wanted-empty-text"},[
										createBaseVNode("span",null,"Список нарушений пуст."),
										createBaseVNode("span",null,"Кликните по статье слева,"),
										createBaseVNode("span",null,"чтобы добавить в штраф.")
									])
								]))
								:(noBlock(),plainEl("div",{key:"list",class:"laws-helper__wanted-selected-list"},[
									(noBlock(true),plainEl(Fragment,null,renderList($options.selectedFineArticleObjects,(art)=>(
										noBlock(),plainEl("div",{key:art.id,class:"laws-helper__wanted-sel-item"},[
											createBaseVNode("span",{class:"laws-helper__wanted-sel-num"},toDisplayString(art.num),1),
											createBaseVNode("span",{class:"laws-helper__wanted-sel-title"},toDisplayString(art.title),1),
											createBaseVNode("span",{class:"laws-helper__fine-sel-amount"},toDisplayString(art.fine.toLocaleString("ru-RU"))+" ₽",1),
											art.fineMax?createBaseVNode("input",{class:"zkm-amount-input",type:"text",title:"от "+art.fineMin+" до "+art.fineMax,value:$data.fineValues[art.id]??art.fine,onInput:$event=>{$data.fineValues={...$data.fineValues,[art.id]:$event.target.value};}},null,40,["value","onInput"]):createCommentVNode("",true)
										])
									)),128))
								])),
							createBaseVNode("div",{class:"laws-helper__wanted-stars-row"},[
								createBaseVNode("span",{class:"laws-helper__wanted-stars-label"},"СУММА ШТРАФА:"),
								createBaseVNode("span",{class:"laws-helper__fine-total"},toDisplayString($options.totalFine.toLocaleString("ru-RU"))+" ₽",1)
							]),
							createBaseVNode("div",{
								class:normalizeClass(["laws-helper__fine-revoke",{
									"laws-helper__fine-revoke_active":$options.fineCanRevoke&&$data.fineWithRevoke,
									"laws-helper__fine-revoke_disabled":!$options.fineCanRevoke
								}]),
								onClick:$options.toggleFineRevoke
							},[
								createBaseVNode("div",{
									class:normalizeClass(["laws-helper__checkbox","laws-helper__fine-revoke-checkbox",{"laws-helper__checkbox_checked":$options.fineCanRevoke&&$data.fineWithRevoke}])
								},[
									($options.fineCanRevoke&&$data.fineWithRevoke)
										?(noBlock(),plainEl("span",{key:"chk",class:"laws-helper__checkbox-svg",innerHTML:SVG_CHECK}))
										:createCommentVNode("",true)
								],2),
								createBaseVNode("span",{class:"laws-helper__fine-revoke-label"},"С ИЗЪЯТИЕМ ВОД. УДОСТ.")
							],10,["onClick"]),
							createBaseVNode("div",{class:"laws-helper__wanted-id-label"},"ID НАРУШИТЕЛЯ"),
							createBaseVNode("input",{
								class:"laws-helper__wanted-id-input",
								type:"text",
								placeholder:"Введите ID нарушителя",
								value:$data.fineId,
								onInput:$event=>{$data.fineId=$event.target.value}
							},null,40,["value","onInput"]),
							createBaseVNode("div",{class:"laws-helper__wanted-btns"},[
								createBaseVNode("button",{
									class:"laws-helper__wanted-btn laws-helper__wanted-btn_clear",
									onClick:$options.clearFine
								},"ОЧИСТИТЬ",8,["onClick"]),
								createBaseVNode("button",{
									class:"laws-helper__wanted-btn laws-helper__fine-btn_issue",
									onClick:$options.issueFine
								},"ВЫДАТЬ ШТРАФ",8,["onClick"])
							])
						])
					]))
				// ─── ОСТАЛЬНЫЕ ТАБЫ (БИНДЕР) ──────────────────────────────
				:(noBlock(),plainEl("div",{key:"other",class:"laws-helper__content"},[
					createBaseVNode("div",{innerHTML:$options.currentContent})
				]))
			])
		]),
		_:1
	},8,["isOpened","title"]);
}

// ══════════════════════════════════════════════════════════════════
//  Данные законов грузятся с GitHub (см. loadAllLawData).
//  koap.json — { ..., fineArticles:[...] }
//  uk.json   — { ..., wantedArticles:[...] }
// ══════════════════════════════════════════════════════════════════
const _GH_BASE_LAWS_ROOT="https://raw.githubusercontent.com/BensonZahar/Hud.js/main/"+encodeURIComponent("Законы AHK")+"/";

const LAW_DOC_META=[
	{id:"koap",title:"КоАП"},
	{id:"uk",  title:"УК"},
	{id:"proc",title:"Процессуальный кодекс"},
	// КТО отключён на 12 сервере (темы нет на форуме). Вернуть — убрать hideOn.
	{id:"kto", title:"Закон о КТО",hideOn:[6,12]},
	{id:"euss",title:"ЕУСС",hideOn:[6]},
	{id:"euvs",title:"ЕУВС",hideOn:[6]},
	{id:"zot", title:"Закон о ЗОТ"},
	// Новые законы — пока только для сервера 12 (на остальных серверах файлов нет)
	{id:"gostayna",title:"Гостайна",servers:[12]},
	{id:"terror",title:"Терроризм",servers:[12]},
	{id:"kontrol",title:"Проверки",servers:[12]},
	{id:"neprik",title:"Неприкосновенность",servers:[6,12]},
	{id:"ierarhiya",title:"Иерархия",servers:[12]},
	{id:"mvd",title:"Закон о МВД",servers:[6]},
	{id:"etika",title:"Кодекс этики",servers:[6]}
];

// Кнопки разделов на 6 сервере
const FILTER_ROWS_6=[
	[["all","Все"],["koap","КоАП"],["uk","УК"],["proc","Проц."]],
	[["zot","ЗОТ"],["neprik","Неприк."],["mvd","МВД"],["etika","Этика"]]
];
const createVNode_row=(row,r,$data,$options)=>createBaseVNode("div",{key:r,class:"laws-helper__search-filters-row"},row.map(([id,label])=>
	createBaseVNode("div",{
		key:id,
		class:normalizeClass(["laws-helper__fine-filter-btn laws-helper__law-filter-btn_"+id,{"laws-helper__fine-filter-btn_active":$data.lawDocType===id}]),
		onClick:()=>$options.selectLawDoc(id)
	},label)));

// Значение из поля ввода, зажатое в пределы статьи
const clampValue=(raw,def,min,max)=>{const n=parseInt(String(raw??"").replace(/\D/g,""),10);return Number.isFinite(n)?Math.min(Math.max(n,min),max):def;};

// Номер сервера игрока (как в загрузчике zkm.js); фолбэк — 12
function _lawServerId(){
	try{
		const id=parseInt(window.App&&window.App.$store&&window.App.$store.getters["player/serverId"],10);
		return Number.isFinite(id)&&id>0?id:12;
	}catch(e){return 12;}
}

let _lawDataLoadPromise=null;
function loadAllLawData(){
	if(_lawDataLoadPromise)return _lawDataLoadPromise;
	_lawDataLoadPromise=(async()=>{
		let prefetched=window.__prefetch_zkm_lawdocs;
		if(!prefetched&&window.__prefetch_zkm_lawdocs_promise){
			try{prefetched=await window.__prefetch_zkm_lawdocs_promise;}
			catch(e){}
		}
		prefetched=prefetched||{};
		const _srv=_lawServerId();
		const metas=LAW_DOC_META.filter(m=>(!m.servers||m.servers.includes(_srv))&&!(m.hideOn&&m.hideOn.includes(_srv)));
		const parsedDocs=await Promise.all(metas.map(async(meta)=>{
			let raw=prefetched[meta.id];
			if(!raw)raw=await _xhrGetLaws(_GH_BASE_LAWS_ROOT+_srv+"/"+meta.id+".json",0);
			return JSON.parse(raw);
		}));
		const lawDocuments=parsedDocs.map((doc,i)=>({
			id:metas[i].id,
			title:metas[i].title,
			articles:doc.articles||[]
		}));
		const koapDoc=parsedDocs.find(d=>d.id==="koap");
		const ukDoc=parsedDocs.find(d=>d.id==="uk");
		return deepFreeze({
			lawDocuments,
			koapArticles:(koapDoc&&koapDoc.fineArticles)||[],
			ukArticles:(ukDoc&&ukDoc.wantedArticles)||[]
		});
	})();
	return _lawDataLoadPromise;
}

function _xhrGetLaws(url,attempt,v){
	v=v||0;
	return new Promise(function(resolve,reject){
		// Radmir: путь как есть (%20); Unreal (Gameface): раскодирует путь один раз -> нужен %2520. Пробуем оба.
		var idx=(((window.__ghEncVariant|0)+v)%2);
		var u=url;
		if(idx){var i=url.indexOf("/main/");if(i>=0)u=url.slice(0,i+6)+url.slice(i+6).replace(/%/g,"%25");}
		var xhr=new XMLHttpRequest();
		xhr.open("GET",u+"?_="+Date.now(),true);
		xhr.onload=function(){
			if(xhr.status>=200&&xhr.status<300){window.__ghEncVariant=idx;resolve(xhr.responseText);}
			else if(v<1)_xhrGetLaws(url,attempt,v+1).then(resolve,reject);
			else if(attempt<8)setTimeout(function(){_xhrGetLaws(url,attempt+1,0).then(resolve,reject);},Math.min(1000*Math.pow(2,attempt),16000));
			else reject(new Error("HTTP "+xhr.status));
		};
		xhr.onerror=function(){
			if(attempt<8)setTimeout(function(){_xhrGetLaws(url,attempt+1,0).then(resolve,reject);},Math.min(1000*Math.pow(2,attempt),16000));
			else reject(new Error("Network"));
		};
		xhr.send();
	});
}

const _sfc_main={
	name:"LawsHelper",
	// ── Modal подключён как компонент — рисует фон, рамку, свечение,
	//    граффити-паттерн и заголовок, как в Window.js / SideMenu.js.
	components:{Modal:ModalComponent},
	data(){
		return{
			version:"V4.1.0",
			search:"",
			lawLimit:LAW_PAGE_LINES,
			// ── режим открытия: 'wanted' | 'fine' | 'laws' | null ──
			mode:null,
			// currentTab = индекс в visibleTabs (не в полном tabs)
			currentTab:2, // дефолт: РОЗЫСК (индекс 2 в полном списке)
			// zkmIsOpened стартует false; в mounted() переводим в true —
			// Modal проигрывает анимацию появления (modal-scale).
			zkmIsOpened:false,
			// ── РОЗЫСК ───────────────────────────────────────────────
			wantedId:"",
			selectedArticles:[],
			termValues:{},
			ukArticles:[],
			// ── ШТРАФЫ ───────────────────────────────────────────────
			fineId:"",
			fineKoapType:"all",
			selectedFineArticles:[],
			fineValues:{},
			fineWithRevoke:false,
			koapArticles:[],
			articlesLoading:true,
			articlesLoadError:false,
			// ── ЗАКОНЫ ───────────────────────────────────────────────
			lawDocuments:[],
			lawsLoading:true,
			lawsLoadError:false,
			lawDocType:"all",
			expandedDocs:[],
			selectedLawArticleId:null,
			tabs:[
				{key:"laws",   title:"ЗАКОНЫ"},
				{key:"fines",  title:"ШТРАФЫ"},
				{key:"wanted", title:"РОЗЫСК"},
				{key:"binder", title:"БИНДЕР"}
			],
			content:{
				binder:`<div class="laws-helper__placeholder">Раздел "Биндер" — в разработке</div>`
			}
		}
	},
	computed:{
		terms(){return searchTerms(this.search);},
		// Законы: в DOM попадает только первая порция найденного
		lawPage(){
			const docs=[];
			let left=this.lawLimit,shown=0,total=0;
			for(const doc of this.filteredLawDocuments){
				total+=doc.articles.length;
				if(left<=0)continue;
				const articles=[];
				for(const a of doc.articles){
					if(left<=0)break;
					articles.push(a);
					left-=lawLines(a.text).length+1;
				}
				shown+=articles.length;
				docs.push({...doc,articles});
			}
			return{docs,shown,total,hasMore:shown<total};
		},
		// ── Заголовок для Modal (titleIsHtml:true) ────────────────────
		titleHtml(){
			return `KONST <span style="color:#f9b701">AHK</span>`;
		},
		// ── Список табов с учётом режима ──────────────────────────────
		visibleTabs(){
			if(this.mode==="wanted")return this.tabs.filter(t=>t.key==="wanted");
			if(this.mode==="fine")  return this.tabs.filter(t=>t.key==="fines");
			if(this.mode==="laws")  return this.tabs.filter(t=>t.key==="laws");
			return this.tabs;
		},
		// ── РОЗЫСК: фильтрация УК статей ──────────────────────────────
		filteredArticles(){
			const q=normalizeText(this.search.trim());
			if(!q)return this.ukArticles;
			const qAlt=fixLayout(q);
			const isNum=isNumericQuery(q);
			return this.ukArticles.filter(a=>{
				const title=normalizeText(a.title);
				const note=normalizeText(a.note);
				return(isNum?numMatch(a.num,q):a.num.includes(q))||
					   title.includes(q)||
					   note.includes(q)||
					   (qAlt!==q&&(title.includes(qAlt)||note.includes(qAlt)));
			});
		},
		selectedArticleObjects(){
			return this.ukArticles.filter(a=>this.selectedArticles.includes(a.id)).map(a=>a.termMax?{...a,term:clampValue(this.termValues[a.id],a.term,a.termMin,a.termMax)}:a);
		},
		totalTerm(){
			return this.selectedArticleObjects.reduce((s,a)=>s+a.term,0);
		},
		cappedTerm(){
			return Math.min(this.totalTerm,6);
		},
		isTermOverCap(){
			return this.totalTerm>6;
		},
		// ── ШТРАФЫ: фильтрация КоАП статей ───────────────────────────
		filteredKoapArticles(){
			let arts=this.koapArticles;
			if(this.fineKoapType!=="all")arts=arts.filter(a=>a.type===this.fineKoapType);
			const q=normalizeText(this.search.trim());
			if(!q)return arts;
			const qAlt=fixLayout(q);
			const isNum=isNumericQuery(q);
			return arts.filter(a=>{
				const title=normalizeText(a.title);
				const note=normalizeText(a.note);
				return(isNum?numMatch(a.num,q):a.num.includes(q))||
					   title.includes(q)||
					   note.includes(q)||
					   (qAlt!==q&&(title.includes(qAlt)||note.includes(qAlt)));
			});
		},
		selectedFineArticleObjects(){
			return this.koapArticles.filter(a=>this.selectedFineArticles.includes(a.id)).map(a=>a.fineMax?{...a,fine:clampValue(this.fineValues[a.id],a.fine,a.fineMin,a.fineMax)}:a);
		},
		totalFine(){
			return this.selectedFineArticleObjects.reduce((s,a)=>s+a.fine,0);
		},
		fineCanRevoke(){
			return this.selectedFineArticleObjects.some(a=>a.revoke===true);
		},
		// ── ЗАКОНЫ: фильтрация по поиску ──────────────────────────────
		filteredLawDocuments(){
			const q=normalizeText(this.search.trim());
			let docs=this.lawDocuments;
			if(this.lawDocType!=="all")docs=docs.filter(d=>d.id===this.lawDocType);
			if(!q)return docs;
			const qAlt=fixLayout(q);
			const matchN=(norm)=>norm.includes(q)||(qAlt!==q&&norm.includes(qAlt));
			const matchQ=(text)=>matchN(normalizeText(text));
			const isNum=isNumericQuery(q);
			return docs.map(doc=>{
				const resultArticles=[];
				for(const a of doc.articles){
					const idx=articleIndex(a);
					const subArts=idx.subs;
					if(isNum){
						const exact=subArts.filter(s=>s.num===q);
						if(exact.length){
							for(const s of exact)resultArticles.push({id:a.id+"__"+s.num,num:s.num,title:s.title,text:s.html});
							continue;
						}
					}else if(subArts.length){
						const found=subArts.filter(s=>matchN(s.titleNorm)||matchN(s.plain));
						if(found.length){
							for(const s of found)resultArticles.push({id:a.id+"__"+s.num,num:s.num,title:s.title,text:s.html});
							continue;
						}
					}
					const numMatched=isNum?numMatch(a.num.toLowerCase(),q):a.num.toLowerCase().includes(q);
					if(numMatched||matchN(idx.title)||matchN(idx.plain))resultArticles.push(a);
				}
				if(resultArticles.length===0&&matchQ(doc.title))return doc;
				if(resultArticles.length===0)return null;
				return{...doc,articles:resultArticles};
			}).filter(Boolean);
		},
		flatLawArticles(){
			const arr=[];
			for(const doc of this.filteredLawDocuments){
				for(const a of doc.articles){arr.push({...a,docId:doc.id,docTitle:doc.title});}
			}
			return arr;
		},
		selectedLawArticle(){
			if(!this.selectedLawArticleId)return null;
			const sepIdx=this.selectedLawArticleId.indexOf("__");
			if(sepIdx!==-1){
				const baseId=this.selectedLawArticleId.slice(0,sepIdx);
				const subNum=this.selectedLawArticleId.slice(sepIdx+2);
				for(const doc of this.lawDocuments){
					const found=doc.articles.find(a=>a.id===baseId);
					if(found){
						const sub=parseSubArticles(found.text).find(s=>s.num===subNum);
						if(sub)return{id:this.selectedLawArticleId,num:sub.num,title:sub.title,text:sub.html,docTitle:doc.title};
					}
				}
				return null;
			}
			for(const doc of this.lawDocuments){
				const found=doc.articles.find(a=>a.id===this.selectedLawArticleId);
				if(found)return{...found,docTitle:doc.title};
			}
			return null;
		},
		currentContent(){
			const vtabs=this.visibleTabs;
			const tab=vtabs[this.currentTab];
			if(!tab)return"";
			return this.content[tab.key]||"";
		}
	},
	created(){this.$data.noAdaptation=!0},
	mounted(){
		// ── Активируем Modal — он проиграет анимацию modal-scale ──────
		this.zkmIsOpened=true;

		// ── Загрузка законов + КоАП (штрафы) + УК (розыск) ──────────
		loadAllLawData().then(({lawDocuments,koapArticles,ukArticles})=>{
			this.lawDocuments=lawDocuments;
			this.expandedDocs=[lawDocuments[0]?.id].filter(Boolean);
			this.lawsLoading=false;
			this.koapArticles=koapArticles;
			this.ukArticles=ukArticles;
			this.articlesLoading=false;
		}).catch(e=>{
			console.error("[zkm] не удалось загрузить данные законов:",e);
			this.lawsLoading=false;
			this.lawsLoadError=true;
			this.articlesLoading=false;
			this.articlesLoadError=true;
		});

		// ── Режим открытия: 'wanted' | 'fine' | 'laws' | null ───────
		const openMode=window._duranOpenMode||null;
		window._duranOpenMode=null;
		this.mode=openMode;
		if(openMode==="fine"){
			this.currentTab=0;
			if(window._duranFineTargetId&&window._duranFineTargetId!==-1){
				this.fineId=String(window._duranFineTargetId);
			}
		}else if(openMode==="wanted"){
			this.currentTab=0;
			if(window._duranWantedTargetId&&window._duranWantedTargetId!==-1){
				this.wantedId=String(window._duranWantedTargetId);
			}
		}else if(openMode==="laws"){
			this.currentTab=0;
		}else{
			this.currentTab=2; // дефолт: РОЗЫСК (индекс 2 в полном списке)
			if(window._duranWantedTargetId&&window._duranWantedTargetId!==-1){
				this.wantedId=String(window._duranWantedTargetId);
			}
		}

		// ── Alt-key: курсор и скрытие меню ───────────────────────────
		this._menuHidden=false;
		this._altHoldTimer=null;
		this._altHoldFired=false;
		this._blurredInput=null;
		const _ZKM_ALT_HOLD_MS=500;
		this._prevOnKeyUp=window.onKeyUp;
		this._prevOnKeyDown=window.onKeyDown;
		// Alt вместе с другой клавишей (Alt+Shift — смена раскладки, Alt+Q и т.п.)
		// не должен прятать/показывать курсор
		this._altCombo=false;
		this._altGuard=(ev)=>{
			if(ev.keyCode===window.KEY_CODE_ALT){
				if(!ev.repeat)this._altCombo=!!(ev.shiftKey||ev.ctrlKey);
			}else if(ev.altKey){
				this._altCombo=true;
			}
		};
		window.addEventListener("keydown",this._altGuard,true);
		this.bindInputGuard();
		window.onKeyDown=(e)=>{
			if(e===window.KEY_CODE_ALT){
				if(!this._altHoldTimer&&!this._altHoldFired){
					this._altHoldTimer=setTimeout(()=>{
						this._altHoldTimer=null;
						this._altHoldFired=true;
						if(this._altCombo)return;
						this._menuHidden=!this._menuHidden;
						if(this._menuHidden){
							// this.$el — это корневой .modal.zkm
							this.$el.classList.add("laws-helper_hidden");
							this.hideCursor();
						}else{
							this.$el.classList.remove("laws-helper_hidden");
							this.showCursor();
						}
					},_ZKM_ALT_HOLD_MS);
				}
				return;
			}
			if(typeof this._prevOnKeyDown==="function")this._prevOnKeyDown(e);
		};
		window.onKeyUp=(e)=>{
			if(e===window.KEY_CODE_ESC){this.close();return}
			if(e===window.KEY_CODE_ALT){
				if(this._altHoldTimer){
					clearTimeout(this._altHoldTimer);
					this._altHoldTimer=null;
					if(!this._menuHidden&&!this._altCombo){
						const _curActive=window.isCursorActive("Zkm");
						if(_curActive){this.hideCursor();}
						else{this.showCursor();}
					}
				}
				this._altHoldFired=false;
				return;
			}
			if(typeof this._prevOnKeyUp==="function")this._prevOnKeyUp(e);
		};

		// Метки над игроками оставляем видимыми
		if(!window.App?.developmentMode)window.setDrawLabelStatus(true);

		// ── setTimeout(0): ждём пока Modal полностью отрисует карточку.
		//    Modal имеет два вложенных nextTick до появления контента
		//    (isOpened→modalIsOpened→contentIsOpened), поэтому простого
		//    $nextTick недостаточно — нужно выйти из микротасков.
		setTimeout(()=>{
			// Фокус на поле поиска
			this.focusSearchInput();

			// ── Перетаскивание карточки за заголовок и строку табов ──
			const el=this.$el; // .modal.zkm
			const card=el&&el.querySelector(".modal-container-wrapper");
			if(!card)return;
			const titleEl=card.querySelector(".modal__title");
			const subheader=card.querySelector(".zkm__subheader");
			let dragging=false,sx=0,sy=0,startOffX=0,startOffY=0;
			let offsetX=0,offsetY=0;
			let _dragRaf=null,_dragPx=0,_dragPy=0;
			const onDown=(e)=>{
				if(e.target.closest(".laws-helper__icon-btn,.laws-helper__tab,.laws-helper__search"))return;
				dragging=true;
				sx=e.clientX;sy=e.clientY;
				startOffX=offsetX;startOffY=offsetY;
				card.classList.add("laws-helper_dragging");
				document.body.style.cursor="grabbing";
				document.body.style.userSelect="none";
				e.preventDefault();
			};
			const onMove=(e)=>{
				if(!dragging)return;
				_dragPx=startOffX+(e.clientX-sx);
				_dragPy=startOffY+(e.clientY-sy);
				if(!_dragRaf){
					_dragRaf=requestAnimationFrame(()=>{
						_dragRaf=null;
						offsetX=_dragPx;
						offsetY=_dragPy;
						card.style.transform=`translate(${offsetX}px,${offsetY}px)`;
					});
				}
			};
			const onUp=()=>{
				if(!dragging)return;
				dragging=false;
				if(_dragRaf){cancelAnimationFrame(_dragRaf);_dragRaf=null;}
				card.classList.remove("laws-helper_dragging");
				document.body.style.cursor="";
				document.body.style.userSelect="";
				// Сохраняем в глобал (localStorage недоступен в CEF)
				window._zkmPos={x:offsetX,y:offsetY};
			};
			if(titleEl)titleEl.addEventListener("mousedown",onDown);
			if(subheader)subheader.addEventListener("mousedown",onDown);
			document.addEventListener("mousemove",onMove);
			document.addEventListener("mouseup",onUp);
			this._dragCleanup=()=>{
				if(titleEl)titleEl.removeEventListener("mousedown",onDown);
				if(subheader)subheader.removeEventListener("mousedown",onDown);
				document.removeEventListener("mousemove",onMove);
				document.removeEventListener("mouseup",onUp);
			};
			// Восстанавливаем позицию если окно уже перемещали
			if(window._zkmPos){
				offsetX=window._zkmPos.x||0;
				offsetY=window._zkmPos.y||0;
				card.style.transform=`translate(${offsetX}px,${offsetY}px)`;
			}
		},0);
	},
	unmounted(){
		window.onKeyUp=this._prevOnKeyUp;
		window.onKeyDown=this._prevOnKeyDown;
		if(typeof this._dragCleanup==="function")this._dragCleanup();
		if(this._altHoldTimer)clearTimeout(this._altHoldTimer);
		if(this._searchTimer)clearTimeout(this._searchTimer);
		window.removeEventListener("keydown",this._altGuard,true);
		if(typeof this._inputCleanup==="function")this._inputCleanup();
	},
	methods:{
		// Пока курсор в поле ввода: игра знает, что идёт набор текста, а буквы
		// не доходят до игровых биндов (иначе «у» = клавиша E уходит на сервер)
		bindInputGuard(){
			const root=this.$el;
			if(!root||!root.addEventListener)return;
			const isField=t=>!!t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA");
			let focused=false;
			const setFocused=(v)=>{
				focused=v;
				window.isBluredInput=!v;
				if(typeof window.setInputFocus==="function")window.setInputFocus(v);
			};
			const onIn=(e)=>{if(isField(e.target))setFocused(true);};
			const onOut=(e)=>{if(isField(e.target))setFocused(false);};
			const onKey=(e)=>{
				// Esc (закрыть) и Alt (курсор) пропускаем дальше
				if(!isField(e.target)||e.keyCode===window.KEY_CODE_ESC||e.keyCode===window.KEY_CODE_ALT)return;
				e.stopPropagation();
			};
			root.addEventListener("focusin",onIn);
			root.addEventListener("focusout",onOut);
			root.addEventListener("keydown",onKey);
			root.addEventListener("keyup",onKey);
			this._inputCleanup=()=>{
				root.removeEventListener("focusin",onIn);
				root.removeEventListener("focusout",onOut);
				root.removeEventListener("keydown",onKey);
				root.removeEventListener("keyup",onKey);
				if(focused)setFocused(false);
			};
		},
		onSearchInput(value){
			clearTimeout(this._searchTimer);
			this._searchTimer=setTimeout(()=>{
				this.search=value;
				this.resetLawPage();
			},SEARCH_DELAY_MS);
		},
		resetLawPage(){
			this.lawLimit=LAW_PAGE_LINES;
			const wrap=this.$el?.querySelector?.(".laws-helper__laws-inline-wrap");
			if(wrap)wrap.scrollTop=0;
		},
		selectLawDoc(id){
			this.lawDocType=id;
			this.resetLawPage();
		},
		showMoreLaws(){this.lawLimit+=LAW_PAGE_LINES;},
		onLawScroll(e){
			const el=e.target;
			// после добавления порции высота растёт, поэтому лишних догрузок не будет
			if(this.lawPage.hasMore&&el.clientHeight>0&&el.scrollTop+el.clientHeight>=el.scrollHeight-200)this.showMoreLaws();
		},
		hideCursor(){
			const ae=document.activeElement;
			if(ae&&this.$el&&this.$el.contains(ae)&&(ae.tagName==="INPUT"||ae.tagName==="TEXTAREA")){
				this._blurredInput=ae;
				ae.blur();
			}else{
				this._blurredInput=null;
			}
			window.setCursorStatus("Zkm",false);
		},
		showCursor(){
			window.setCursorStatus("Zkm",true);
			if(!window.App?.developmentMode)window.setDrawLabelStatus(true);
			const el=this._blurredInput;
			this._blurredInput=null;
			if(el){this.$nextTick(()=>{if(el.isConnected)el.focus();});}
		},
		selectTab(i){
			this.currentTab=i;
			clearTimeout(this._searchTimer);
			this.search="";
			this.resetLawPage();
			this.$nextTick(()=>{
				const inp=this.$el?.querySelector?.(".laws-helper__search input");
				if(inp)inp.value="";
				this.focusSearchInput();
			});
		},
		focusSearchInput(){
			const inp=this.$el?.querySelector?.(".laws-helper__search input");
			if(inp)inp.focus();
		},
		// ── ЗАКОНЫ ──────────────────────────────────────────────────
		toggleDoc(id){
			const idx=this.expandedDocs.indexOf(id);
			if(idx===-1)this.expandedDocs.push(id);
			else this.expandedDocs.splice(idx,1);
		},
		selectLawArticle(id){this.selectedLawArticleId=id;},
		// ── РОЗЫСК ──────────────────────────────────────────────────
		toggleArticle(id){
			const idx=this.selectedArticles.indexOf(id);
			if(idx===-1)this.selectedArticles.push(id);
			else this.selectedArticles.splice(idx,1);
		},
		clearWanted(){this.selectedArticles=[];this.termValues={};this.wantedId="";window._duranWantedTargetId=null;},
		issueWanted(){
			const id=this.wantedId.trim();
			if(!id||this.selectedArticles.length===0)return;
			const totalStars=this.cappedTerm;
			const lastCode=this.selectedArticleObjects.map(a=>a.num+" УК").join(", ");
			if(window._mvdSetLastWantedCode)window._mvdSetLastWantedCode(lastCode);
			window._mvdLastWantedArts=this.selectedArticleObjects.map(a=>({num:a.num,title:a.title,term:a.term}));
			const cmd=`/su ${id} ${totalStars}`;
			if(typeof window.sendChatInput==="function")window.sendChatInput(cmd);
			else if(typeof window.sendChatMessage==="function")window.sendChatMessage(cmd);
			this.close();
		},
		// ── ШТРАФЫ ──────────────────────────────────────────────────
		toggleFineArticle(id){
			const idx=this.selectedFineArticles.indexOf(id);
			if(idx===-1)this.selectedFineArticles.push(id);
			else this.selectedFineArticles.splice(idx,1);
			if(!this.fineCanRevoke)this.fineWithRevoke=false;
		},
		toggleFineRevoke(){
			if(!this.fineCanRevoke)return;
			this.fineWithRevoke=!this.fineWithRevoke;
		},
		clearFine(){
			this.selectedFineArticles=[];
			this.fineValues={};
			this.fineId="";
			this.fineWithRevoke=false;
			window._duranFineTargetId=null;
		},
		issueFine(){
			const id=this.fineId.trim();
			if(!id||this.selectedFineArticles.length===0)return;
			const arts=this.selectedFineArticleObjects;
			const withRevoke=this.fineCanRevoke&&this.fineWithRevoke;
			const totalFine=this.totalFine;
			const reason=["КоАП","УК"].map(code=>{
				const nums=arts.filter(a=>(a.type==="УК"?"УК":"КоАП")===code).map(a=>a.num);
				return nums.length?nums.join(", ")+" "+code:"";
			}).filter(Boolean).join(", ");
			const cmd=`/ticket ${id} ${totalFine} ${reason}`;
			if(typeof window.sendChatInput==="function")window.sendChatInput(cmd);
			else if(typeof window.sendChatMessage==="function")window.sendChatMessage(cmd);
			window._mvdLastFineArts=arts.map(a=>({num:a.num,title:a.title,fine:a.fine,code:a.type==="УК"?"УК":"КоАП"}));
			window._mvdLastFineTotal=totalFine;
			if(withRevoke){
				const revokeCodes=arts.filter(a=>a.revoke===true).map(a=>a.num).join(", ");
				window._mvdLastFineRevokeCodes=revokeCodes?revokeCodes+" КоАП":null;
				setTimeout(()=>{
					if(typeof window._mvdSetTakeLicReason==="function")window._mvdSetTakeLicReason(revokeCodes+" КоАП");
					window._mvdPendingTakeLicId=id;
					console.log("[ZKM] _mvdPendingTakeLicId = "+id+" — ждём подтверждения штрафа");
				},100);
			}else{
				window._mvdLastFineRevokeCodes=null;
			}
			this.close();
		},
		close(){window.closeInterface("Zkm");}
	}
};

const Zkm=_export_sfc(_sfc_main,[["render",render]]);
export{Zkm as default};