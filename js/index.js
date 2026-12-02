'use strict';
import {Qiqi} from '../partner/qiqi.mjs?v=1.0.20';
const $=s=>document.querySelector(s), $id=id=>document.getElementById(id);
const iconURL=key=>'assets/survival-icons/'+key+'.svg';
let cfg, rules, engine, loaded=false, busy=false, queued=[], panel='', lastMenu='', state={}, mode='new', persisted='', memoryOnly=false;
let music=true,effects=true,unlocked=false;
let restartPage=false;
let openingGate=Promise.resolve(),finishOpening=null,newRoundPending=false;
let dayBannerTimer,taskRenderKey='';
const tutorialLines=['按住屏幕拖动来移动','点草丛和树苗，采集干草和树枝','打开制作，做一把斧头','天黑前做一支火把','放置一堆篝火，在火光里过夜'];
const musicTrack=new Audio('assets/audio/woodland.wav');
musicTrack.preload='none';musicTrack.loop=true;musicTrack.volume=.19;
const sounds=Object.fromEntries(['work','item','craft'].map(k=>[k,new Audio('assets/audio/'+k+'.wav')]));
let audioCtx=null,noiseBuffer=null,hitCueTimer=null;
function synthSound(k){
 const Ctx=window.AudioContext||window.webkitAudioContext;
 if(!Ctx)return;
 if(!audioCtx)audioCtx=new Ctx();
 if(audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});
 if(!noiseBuffer){
  noiseBuffer=audioCtx.createBuffer(1,audioCtx.sampleRate*.5,audioCtx.sampleRate);
  const d=noiseBuffer.getChannelData(0);
  for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
 }
 const t=audioCtx.currentTime;
 const tone=(freq,endFreq,dur,type='triangle',gain=.12,delay=0)=>{
  const osc=audioCtx.createOscillator(),g=audioCtx.createGain();
  osc.type=type;osc.frequency.setValueAtTime(freq,t+delay);
  if(endFreq!==freq)osc.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+delay+dur);
  g.gain.setValueAtTime(.0001,t+delay);
  g.gain.linearRampToValueAtTime(gain,t+delay+.01);
  g.gain.exponentialRampToValueAtTime(.0001,t+delay+dur);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(t+delay);osc.stop(t+delay+dur+.02);
 };
 const burst=(dur,filterType,freq,gain=.12,delay=0,q=1.2)=>{
  const src=audioCtx.createBufferSource(),flt=audioCtx.createBiquadFilter(),g=audioCtx.createGain();
  src.buffer=noiseBuffer;flt.type=filterType;flt.frequency.setValueAtTime(freq,t+delay);flt.Q.value=q;
  g.gain.setValueAtTime(.0001,t+delay);
  g.gain.linearRampToValueAtTime(gain,t+delay+.008);
  g.gain.exponentialRampToValueAtTime(.0001,t+delay+dur);
  src.connect(flt).connect(g).connect(audioCtx.destination);
  src.start(t+delay);src.stop(t+delay+dur+.02);
 };
 if(k==='ui'){tone(440,310,.05,'triangle',.055);}
 else if(k==='hit'){burst(.12,'lowpass',480,.18);tone(145,48,.15,'sawtooth',.14);tone(88,38,.18,'triangle',.12);}
 else if(k==='attack'){burst(.08,'bandpass',1100,.14);tone(240,115,.09,'triangle',.11);}
 else if(k==='crit'){burst(.12,'bandpass',1800,.16);tone(520,780,.12,'triangle',.12);tone(180,95,.16,'sawtooth',.11,.02);}
 else if(k==='armor_hit'){burst(.09,'bandpass',720,.14);tone(290,175,.11,'square',.07);}
 else if(k==='armor_break'){burst(.24,'bandpass',620,.22);tone(210,72,.22,'sawtooth',.13);burst(.16,'highpass',1400,.14,.06);}
 else if(k==='chop'){burst(.09,'bandpass',540,.17,0,1.8);tone(165,78,.09,'triangle',.12);}
 else if(k==='mine'){burst(.08,'highpass',2200,.13);tone(1180,820,.11,'triangle',.09);tone(1620,1140,.08,'sine',.06,.02);}
 else if(k==='fire'){burst(.28,'bandpass',900,.13,0,.9);tone(190,260,.18,'sine',.05);}
 else if(k==='hound_bark'){tone(210,145,.11,'sawtooth',.11,0);tone(255,165,.13,'sawtooth',.12,.14);burst(.09,'bandpass',950,.08,.14);}
 else if(k==='cold_warn'){tone(1320,1760,.16,'sine',.06,0);tone(1560,1180,.22,'triangle',.05,.12);}
 else if(k==='charlie_warn'){burst(.34,'bandpass',420,.11,0,2.5);tone(110,74,.38,'sine',.09);}
 else if(k==='boss_warn'){tone(118,76,.38,'sawtooth',.12);tone(178,120,.34,'triangle',.09,.06);burst(.28,'lowpass',340,.11,.04);}
 else if(k==='boss_slam'){burst(.32,'lowpass',280,.26);tone(92,28,.38,'sawtooth',.19);tone(62,26,.44,'sine',.19);}
 else if(k==='boss_pulse'){burst(.42,'bandpass',520,.18,0,1.6);tone(185,54,.44,'sawtooth',.14);tone(92,42,.48,'sine',.14,.06);}
 else if(k==='boss_phase'){tone(146,220,.28,'sawtooth',.12,0);tone(220,165,.36,'triangle',.11,.14);burst(.25,'lowpass',460,.15,.12);}
 else if(k==='day'){tone(392,392,.26,'triangle',.08,0);tone(494,494,.32,'triangle',.08,.11);tone(587,587,.42,'sine',.07,.22);}
 else if(k==='victory'){tone(392,392,.35,'triangle',.09,0);tone(494,494,.35,'triangle',.09,.12);tone(587,587,.42,'triangle',.09,.24);tone(784,784,.65,'sine',.1,.36);}
 else if(k==='defeat'){tone(220,165,.38,'triangle',.1,0);tone(165,110,.55,'sine',.11,.22);}
}
const enqueue=(a,more={})=>queued.push({a,...more});
function sound(k){
 if(!unlocked||!effects||document.hidden)return;
 const s=sounds[k];
 if(s){s.currentTime=0;s.play().catch(()=>{});return;}
 try{synthSound(k);}catch{}
}
function updateMusic(){if(unlocked&&music&&!document.hidden&&(!state.paused)&&!state.end)musicTrack.play().catch(()=>{});else musicTrack.pause();}
function audioUnlock(){unlocked=true;updateMusic();}
function loadSave(){try{return localStorage.getItem(cfg.saveKey)||persisted;}catch{return persisted;}}
function progress(t){$('#progress').textContent=t;}
function report(t){$('#network').hidden=!t;$('#network').textContent=t;}
let mapData, mapWide=false;
let chestId=-1,chestItems={};
let station=null;
function drawMap(){
 const canvas=$('#atlasCanvas');
 if(!canvas||!mapData)return;
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,m=mapData;
 const sc=mapWide?Math.min(w,h)/(m.half*2):w/1500;
 const focus=mapWide?[0,0]:m.pos;
 const px=x=>w/2+(x-focus[0])*sc, py=y=>h/2+(y-focus[1])*sc;
 ctx.fillStyle='#302e25';ctx.fillRect(0,0,w,h);
 for(const [key,terrain] of Object.entries(m.cells)){
  const [x,y]=key.split('/').map(Number);
  ctx.fillStyle=['#4c7783','#a8ac6a','#5b794e','#a39e90'][terrain];
  ctx.fillRect(px(x*m.unit),py(y*m.unit),Math.ceil(m.unit*sc)+1,Math.ceil(m.unit*sc)+1);
 }
 ctx.font='bold 17px sans-serif';ctx.textAlign='center';
 for(const [k,x,y] of [['start',0,0],...m.marks]){
  ctx.fillStyle='#fff3cd';ctx.fillText(({start:'起点',fire:'火',lab:'研',wormhole:'洞',touchstone:'石',cave_entrance:'洞口',cave_stairs:'地表',echo_altar:'祭坛'})[k],px(x),py(y)-6);
 }
 ctx.beginPath();ctx.arc(px(m.pos[0]),py(m.pos[1]),5,0,Math.PI*2);ctx.fillStyle='#ffe36a';ctx.fill();
}
window.Seven={
 qiqiResult(raw){qiqi.result(JSON.parse(raw));},
 qiqiPlan(raw){qiqi.plan(JSON.parse(raw));},
 qiqiAlert(text){
  const alert=$('#qiqiAlert');alert.textContent=text;
  clearTimeout(qiqiAlertTimer);qiqiAlertTimer=setTimeout(()=>{alert.textContent='';},4200);
 },
 showMap(raw){mapData=JSON.parse(raw);drawMap();if($('#atlasLegend'))$('#atlasLegend').textContent='当前 · '+mapData.region+'　黄点为当前位置，暗处尚未探索';},
 showStorage(id,raw){chestId=id;chestItems=JSON.parse(raw);if(panel!=='storage')openSheet('storage');else renderSheet();},
 showStation(id,key){station={id,key};openSheet('station');},
 setSuspend(callback){this.suspend=callback;},
 take(){const list=queued;queued=[];return JSON.stringify(list);},
 ready(){loaded=true;progress('');queueRoundEntry();},
 save(text){persisted=text;try{localStorage.setItem(cfg.saveKey,text);}catch{if(!memoryOnly){report('此浏览器无法写入存档，本局只保存在内存。');memoryOnly=true;}}},
 readSave:loadSave,badSave(){progress('存档无法读取，仍可另开新局。');$('#start').disabled=false;$('#fresh').hidden=false;},sound,
 showState(raw){
  const next=JSON.parse(raw);if(!next.playing)return;
  const previous=state;state=next;
  qiqi.update(state);
  $('#qiqiBtn').hidden=!!state.end||!!state.placement;
  $('#cover').hidden=true;$('#hud').hidden=false;
  $('#hud').classList.toggle('placing',!!state.placement);
  if(!!previous.placement!==!!state.placement){
   if(state.placement)$(".dockWrap").prepend($('#hint'));
   else $('#hud').append($('#hint'));
  }
  for(const id of ['hp','food','mind'])$id(id).textContent=state[id];
  const meterSpans=document.querySelectorAll('#hud .meters span');
  if(meterSpans.length>=3){
   meterSpans[0].classList.toggle('warn',state.hp>0&&state.hp<=45);
   meterSpans[1].classList.toggle('warn',state.food<=35);
   meterSpans[2].classList.toggle('warn',state.mind<=50);
  }
  const cue=$('#screenCue');
  if(cue){
   const lowHp=!state.end&&state.hp>0&&state.hp<=45;
   const cold=!state.end&&!state.underground&&Number.isFinite(state.temperature)&&state.temperature<=6;
   const dark=!state.end&&(state.phase==='night'||state.underground)&&state.note&&/黑暗|火光/.test(state.note);
   cue.dataset.hp=lowHp?'low':'';
   cue.dataset.cold=cold?'true':'';
   cue.dataset.dark=dark?'true':'';
   if(Number.isFinite(previous.hp)&&state.hp<previous.hp&&!state.end){
    cue.dataset.hit='true';
    sound('hit');
    clearTimeout(hitCueTimer);
    hitCueTimer=setTimeout(()=>{cue.dataset.hit='';},260);
   }
  }
  $('#day').textContent='第 '+state.day+' 天';$('#phase').textContent=(state.underground?'洞穴':state.season)+' · '+({day:'白昼',dusk:'黄昏',night:'夜晚'}[state.phase]);
  $('#climate').hidden=state.underground||(state.season==='秋'&&state.wetness<5);
  $('#climate').textContent=state.temperature+'°'+(state.wetness>=5?' · 湿 '+state.wetness+'%':'');
  $('#hand').style.transform='rotate('+((state.time%rules.daySeconds)/rules.daySeconds*360)+'deg)';
  $('#hint').textContent=state.note;
  $('#sheetStatus').textContent=['storage','station'].includes(panel)?state.note:'';
  const dead=state.end==='dead',won=state.end==='won';
  $('#dock').hidden=dead||won;
  $('#hud').inert=won;
  $('#bossRetry').hidden=!state.can_retry_boss;
  updateBossHud(state.boss);
  $('#deathBackdrop').hidden=!state.ghost;
  $('#deathPanel').hidden=!dead;
  $('#reviveBtn').disabled=!state.can_revive;
  if(dead){
   $('#dawnRestore').textContent='回到第 '+(state.dawn_day+1)+' 天黎明';
   $('#deathPanelCause').textContent=state.deathCause?'死因：'+state.deathCause:'试金石或黎明存档点可以让你重新出发。';
   $('#hint').textContent='';
  }else if(state.placement)$('#hint').textContent=state.note||('点附近空地放置'+names(state.placement));
  if(panel&&(won||(dead&&panel!=='pause'&&panel!=='map')))hideSheet();
  if(previous.end!=='dead'&&dead)sound('defeat');
  if(previous.end!=='won'&&won)sound('victory');
  showVictory(won&&!state.boss_outro);
  updateDock();
  $('#cancelPlace').hidden=!state.placement;
  const pill=$('#actionPill'),focus=state.focus;
  if(pill){
   const showPill=!!(focus&&focus.label&&!state.end&&!state.placement&&!panel);
   pill.hidden=!showPill;
   if(showPill){
    if(pill.textContent!==focus.label)pill.textContent=focus.label;
    pill.style.left=(focus.x*100).toFixed(2)+'%';
    pill.style.top=(focus.y*100).toFixed(2)+'%';
   }
  }
  if(state.end)closeDayCard();
  else if(newRoundPending||previous.day&&state.day>previous.day)showDayCard();
  newRoundPending=false;
  updateJourneyHud();
  if(previous.paused!==state.paused||previous.end!==state.end)updateMusic();
  if(['bag','craft','storage','station','pause'].includes(panel))renderSheet();
 }
};
function bindCover(){
 const raw=loadSave();
 let day;
 if(raw){
  try{
   const elapsed=JSON.parse(raw).elapsed;
   if(Number.isFinite(elapsed)&&elapsed>=0)day=Math.floor(elapsed/rules.daySeconds)+1;
  }catch{}
 }
 $('#start').textContent=raw?('继续生存'+(day?' · 第 '+day+' 天':'')):'进入荒野';
 $('#start').append(elem('b','→'));
 $('#fresh').hidden=!raw;
}
async function fetchJSON(url){const control=new AbortController();const timer=setTimeout(()=>control.abort(),16000);try{const r=await fetch(url,{signal:control.signal,cache:'no-cache'});if(!r.ok)throw Error(r.status);return await r.json();}finally{clearTimeout(timer);}}
async function init(){try{[cfg,rules]=await Promise.all([fetchJSON('config/game-config.json'),fetchJSON('game.json')]);bindCover();}catch{progress('配置加载失败，请检查网络后重试。');}}
function loadScript(path){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=path;s.onload=resolve;s.onerror=reject;document.head.appendChild(s);});}
async function begin(which){
 if(restartPage){location.reload();return;}
 if(busy)return;busy=true;audioUnlock();
 if(!cfg){await init();if(!cfg){busy=false;return;}}
 mode=which||(loadSave()?'load':'new');
 openingGate=mode==='new'?playOpening():Promise.resolve();
 if(loaded){queueRoundEntry();return;}
 $('#start').disabled=true;$('#fresh').disabled=true;progress('正在准备荒野…');
 let last=Date.now();
 const stall=setInterval(()=>{if(Date.now()-last>35000)progress('资源下载较慢；可以继续等待，或刷新后重试。');},4000);
 try{
  if(!window.WebAssembly || !document.createElement('canvas').getContext('webgl2'))throw Error('此浏览器没有可用的 WebGL 2，请更新浏览器或启用硬件加速。');
  if(!window.Engine)await loadScript(cfg.assetBase+'.js');
  const mobilePixelRatio=Math.min(window.devicePixelRatio||1,1.6);
  const canvas=$('#game');
  const fit=()=>{canvas.width=Math.round(canvas.clientWidth*mobilePixelRatio);canvas.height=Math.round(canvas.clientHeight*mobilePixelRatio);};
  fit();new ResizeObserver(fit).observe(canvas);
  // All game sounds use HTMLAudioElement. The engine needs no Web Audio worklet,
  // which browsers disable on ordinary HTTP LAN origins.
  engine=new Engine({args:['--audio-driver','Dummy'],canvas,canvasResizePolicy:0,executable:cfg.assetBase,fileSizes:cfg.fileSizes||{},mainPack:cfg.assetBase+'.pck',ensureCrossOriginIsolationHeaders:false,
   onProgress:(n,total)=>{last=Date.now();if(!loaded)progress(total?'正在载入 '+Math.min(99,Math.floor(n/total*100))+'%':'正在载入游戏资源…');},
   onExit:code=>{if(code)report('游戏已中断，请刷新以读取上一次存档。');}});
  await engine.startGame();
 }catch(e){finishOpening?.();busy=false;restartPage=true;console.error('Godot startup:',e);progress('游戏未能启动。请重新载入后再进入。');$('#start').textContent='重新载入';$('#start').disabled=false;$('#fresh').hidden=true;}
 finally{clearInterval(stall);}
}
$('#start').onclick=()=>begin();
let confirmResolver=null;
function closeConfirm(accepted){
 const modal=$('#confirmModal');
 modal.hidden=true;
 const resolve=confirmResolver;confirmResolver=null;
 resolve?.(accepted);
}
function askConfirm(title,body,okLabel='确认'){
 if(confirmResolver)closeConfirm(false);
 $('#confirmTitle').textContent=title;
 $('#confirmBody').textContent=body;
 $('#confirmOk').textContent=okLabel;
 $('#confirmModal').hidden=false;
 $('#confirmOk').focus();
 return new Promise(resolve=>{confirmResolver=resolve;});
}
$('#confirmCancel').onclick=()=>closeConfirm(false);
$('#confirmOk').onclick=()=>closeConfirm(true);
async function newRun(){
 if(await askConfirm('另开新局','开启新旅程会覆盖当前浏览器中的存档，确定继续吗？','开启新局'))begin('new');
}
$('#fresh').onclick=newRun;
$('#victoryNew').onclick=newRun;
$('#skipOpening').onclick=()=>finishOpening?.();
function playOpening(){
 const opening=$('#openingCard');
 opening.hidden=false;
 return new Promise(resolve=>{
  const timer=setTimeout(()=>finishOpening?.(),6000);
  finishOpening=()=>{
   clearTimeout(timer);finishOpening=null;opening.hidden=true;resolve();
  };
  $('#skipOpening').focus();
 });
}
function queueRoundEntry(){
 void openingGate.then(()=>{
  newRoundPending=mode==='new';
  busy=false;
  enqueue(mode,{character:'wilson'});
 });
}
const names=k=>rules?.names[k]||k;
function elem(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;}
function button(label,action,disabled=false){const b=elem('button',label,'sheetbtn');b.disabled=disabled;b.onclick=action;return b;}
function row(key,description){const line=elem('div',null,'line'),img=new Image;img.src=iconURL(key);img.alt='';const col=elem('div');col.append(elem('b',names(key)),elem('small',description));line.append(img,col);return line;}
function openSheet(kind){sound('ui');endSlotDrag();$('#sheet').classList.toggle('craftBook',kind==='craft');panel=kind;$('#frame').dataset.sheet=kind;lastMenu='';stopMove();$('#veil').hidden=false;if(kind==='pause'||kind==='map')enqueue('pause');renderSheet();updateJourneyHud();}
function hideSheet(){if(panel==='pause'||panel==='map')enqueue('resume');if(panel==='qiqi')$('#qiqiInput')?.blur();panel='';delete $('#frame').dataset.sheet;$('#veil').hidden=true;updateJourneyHud();}
$('#dawnRestore').onclick=async()=>{
 const day=state.dawn_day+1;
 if(await askConfirm('回到第 '+day+' 天黎明','世界与随身物品将恢复到当天清晨的状态。','回到黎明'))enqueue('dawn_restore');
};
$('#cancelPlace').onclick=()=>enqueue('cancel_place');
$('#mapBtn').onclick=()=>{mapWide=false;openSheet('map');enqueue('atlas');};
$('#reviveBtn').onclick=()=>enqueue('revive');
$('#bossRetry').onclick=()=>enqueue('boss_retry');
$('#continueExplore').onclick=()=>enqueue('continue_explore');
$('#taskToggle').onclick=()=>setTasksExpanded($('#taskDetail').hidden);
function setTasksExpanded(open){
 $('#taskDetail').hidden=!open;
 $('#taskToggle').setAttribute('aria-expanded',String(open));
}
function showDayCard(){
 const card=$('#dayCard');
 $('#dayCardTitle').textContent='第 '+state.day+' 天 · '+(state.day>=6?'初雪':'秋');
 $('#dayCardGoal').hidden=!state.day_goal;
 $('#dayCardGoal').textContent=state.day_goal||'';
 $('#dayCardSnow').hidden=state.day!==6;
 setTasksExpanded(false);
 clearTimeout(dayBannerTimer);
 card.hidden=true;
 // Restart the fade even when a fixture advances days before the prior card closes.
 void card.offsetWidth;
 card.hidden=false;
 sound('day');
 dayBannerTimer=setTimeout(()=>{card.hidden=true;updateJourneyHud();},2500);
}
function closeDayCard(){
 clearTimeout(dayBannerTimer);
 $('#dayCard').hidden=true;
}
function updateJourneyHud(){
 const obscured=!!panel||!!state.placement||!!state.end;
 const tasks=$('#taskHud');
 tasks.hidden=obscured||!state.day_goal||!!state.boss?.max_hp;
 if(tasks.hidden)setTasksExpanded(false);
 else {
  const items=state.day_tasks||[];
  const token=JSON.stringify([state.day,state.day_goal,state.day_hint,items]);
  if(token!==taskRenderKey){
   taskRenderKey=token;
   $('#taskGoal').textContent='第 '+state.day+' 天 · '+state.day_goal;
   $('#taskHint').hidden=!state.day_hint;
   $('#taskHint').textContent=state.day_hint||'';
   $('#taskDots').replaceChildren(...items.map(item=>elem('span',null,item.done?'done':'')));
   $('#taskChecks').replaceChildren(...items.map(item=>{
    const row=elem('li',null,item.done?'done':'');
    const mark=elem('span',null,'taskCheckMark');
    mark.setAttribute('role','img');
    mark.setAttribute('aria-label',item.done?'已完成':'未完成');
    row.append(mark,elem('span',item.label));
    return row;
   }));
   $('#taskToggle').setAttribute('aria-label',$('#taskGoal').textContent+'，已完成 '+items.filter(item=>item.done).length+' 项，共 '+items.length+' 项');
  }
 }
 const guide=state.tutorial;
 const step=guide?.step;
 const show=!obscured&&state.day===1&&!!guide?.enabled&&step>=1&&step<=5&&$('#dayCard').hidden;
 const hint=$('#tutorialCard');
 hint.hidden=!show;
 $('#craftBtn').classList.toggle('tutorial-target',show&&step===3);
 if(show){
  hint.dataset.step=step;
  hint.classList.toggle('urgent',guide.urgent);
  $('#tutorialCount').textContent='新手引导 '+step+' / 5';
  $('#tutorialText').textContent=tutorialLines[step-1];
  positionTutorial();
 }
}
function positionTutorial(){
 const hint=$('#tutorialCard');
 if(hint.hidden)return;
 const frame=$('#frame').getBoundingClientRect();
 const dock=$('#dock').getBoundingClientRect();
 const craft=$('#craftBtn').getBoundingClientRect();
 const midpoint=craft.left+craft.width/2-frame.left;
 const dockStep=Number(hint.dataset.step)>=3;
 const left=dockStep?Math.max(14,Math.min(midpoint-30,frame.width-hint.offsetWidth-14)):14;
 hint.style.setProperty('--guide-left',left+'px');
 hint.style.setProperty('--guide-bottom',Math.ceil(frame.bottom-dock.top+66)+'px');
 hint.style.setProperty('--guide-pointer',Math.max(12,midpoint-left)+'px');
}
window.addEventListener('resize',positionTutorial);
function formatRunTime(value){
 if(!Number.isFinite(value))return '—';
 const seconds=Math.max(0,Math.floor(value));
 const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
 return hours?hours+' 小时 '+minutes+' 分':minutes?minutes+' 分':seconds+' 秒';
}
function showVictory(won){
 const screen=$('#victoryScreen');
 screen.hidden=!won;
 if(!won)return;
 const result=state.victory||{};
 for(const value of $('#victoryStats').querySelectorAll('dd')){
  const key=value.dataset.stat,n=result[key];
  value.textContent=key.endsWith('_time')?formatRunTime(n):Number.isFinite(n)?n+(key==='days_survived'?' 天':' 次'):'—';
 }
}
function updateBossHud(boss){
 const visible=!!boss?.max_hp;
 $('#bossHud').hidden=!visible;
 if(!visible)return;
 const progress=$('#bossHealth');
 progress.max=boss.max_hp;
 progress.value=boss.hp;
 $('#bossPhase').textContent='阶段'+['','一','二','三'][boss.phase];
 $('#bossHp').textContent=Math.ceil(boss.hp)+' / '+boss.max_hp;
 for(const [element,ratio] of [[$('#bossMark2'),boss.phase2],[$('#bossMark3'),boss.phase3]]){
  const mark=Math.round(ratio*100)+'%';
  element.textContent=mark;
  element.style.left=mark;
 }
}
$('#close').onclick=hideSheet;$('#craftBtn').onclick=()=>openSheet('craft');$('#pause').onclick=()=>openSheet('pause');
$('#qiqiBtn').onclick=()=>openSheet('qiqi');
let qiqiAlertTimer;
const qiqi=new Qiqi({send:fields=>enqueue('qiqi',fields),names,show:refreshQiqi});
function renderQiqi(body) {
 const status=elem('div',null,'qiqi-status');
 for(const id of ['qiqiTask','qiqiCargo','qiqiService']){
  const label=elem('small');label.id=id;status.append(label);
 }
 const quick=elem('div',null,'qiqi-quick');
 for(const [title,spec] of [
  ['帮我生存',{verb:'help'}],['找食物',{verb:'gather',item:'food'}],['捡树枝',{verb:'gather',item:'twigs'}],
  ['交给我',{verb:'deliver'}],['给火添柴',{verb:'fuel'}],['跟上',{verb:'follow'}],['停下',{verb:'stop'}]
 ]) {
  const action=button(title,()=>qiqi.issue(spec));action.dataset.qiqiAction=spec.verb;quick.append(action);
 }
 const messages=elem('div',null,'qiqi-messages');
 messages.id='qiqiMessages';messages.setAttribute('role','log');messages.setAttribute('aria-live','polite');
 const form=elem('form',null,'qiqi-form');
 const input=elem('input');input.id='qiqiInput';input.placeholder='例：帮我捡三根树枝';input.maxLength=100;input.autocomplete='off';input.setAttribute('aria-label','给琪琪的文字指令');
 const sendButton=elem('button','发送','sheetbtn');sendButton.type='submit';
 form.append(input,sendButton);
 form.onsubmit=event=>{event.preventDefault();const text=input.value.trim();if(text){input.value='';qiqi.text(text);}};
 const controls=elem('div',null,'qiqi-controls');
 const mic=button('开启麦克风',()=>qiqi.toggleVoice());mic.id='qiqiMic';
 const toggle=button('让琪琪休息',()=>qiqi.issue({verb:state.qiqi?.enabled?'disable':'enable'}));toggle.id='qiqiToggle';
 controls.append(mic,toggle);
 body.append(status,quick,messages,form,controls);
 refreshQiqi(qiqi);
}
function refreshQiqi(controller) {
 const q=controller.state.qiqi;
 const active=!!(controller.voice||controller.voiceController);
 $('#qiqiBtn').dataset.mic=String(active);
 if(!q || panel!=='qiqi' || !$('#qiqiTask'))return;
 const put=(id,value)=>{const node=$id(id);if(node.textContent!==value)node.textContent=value;};
 put('qiqiTask',q.status+(q.warning?' · '+q.warning:''));
 const cargo=Object.entries(q.cargo).map(([k,n])=>names(k)+' × '+n);
 if(q.torch>0)cargo.push('火把剩 '+q.torch+' 秒');
 put('qiqiCargo',cargo.join('　')||'琪琪的背包是空的');
 put('qiqiService',controller.modelStatus+' · '+controller.voiceStatus);
 const mic=$('#qiqiMic');
 mic.textContent=active?'关闭麦克风':'开启麦克风';
 mic.setAttribute('aria-pressed',String(active));
 mic.disabled=!q.enabled;
 $('#qiqiToggle').textContent=q.enabled?'让琪琪休息':'让琪琪加入';
 $('#qiqiInput').disabled=!q.enabled;
 $('#qiqiInput').nextElementSibling.disabled=!q.enabled;
 for(const button of document.querySelectorAll('[data-qiqi-action]'))button.disabled=!q.enabled;
 const log=$('#qiqiMessages'),key=JSON.stringify([controller.lines,q.last]);
 if(log.dataset.key!==key){
  log.dataset.key=key;
  const entries=controller.lines.length?controller.lines:q.last?[{text:q.last,player:false}]:[];
  log.replaceChildren(...entries.map(({text,player})=>elem('div',(player?'你　':'琪琪　')+text,player?'qiqi-you':'')));
  log.scrollTop=log.scrollHeight;
 }
}
let dockToken='',selectedItem='',selectedCell=-1,slotDrag=null;
let category='TOOLS',recipe='axe';
const toolsWithWear={axe:100,pickaxe:33,spear:150,torch:75,lantern:480};
const wearDisplayMax={...toolsWithWear,armorwood:315};
const gear=['winterhat','armorwood'];
const cookable=['berries','carrot','meat','smallmeat','monstermeat'];
const woodFuel=['twigs','cutgrass','log'];
const storable=k=>!gear.includes(k)&&!toolsWithWear[k];
function endSlotDrag(){
 const d=slotDrag;if(!d)return;
 slotDrag=null;d.cell.classList.remove('lifting');d.sprite?.remove();
 $('#dragTargets').hidden=true;document.querySelectorAll('.dropOver').forEach(n=>n.classList.remove('dropOver'));
 if(d.cell.hasPointerCapture(d.pointer))d.cell.releasePointerCapture(d.pointer);
}
function inspectSlot(i){
 selectedCell=i;selectedItem=state.inventory?.[i]?.[0]||'';if(selectedItem)openSheet('bag');
}
function installDrag(cell,i){
 cell.dataset.slot=i;
 cell.onpointerdown=e=>{
  if(slotDrag||!e.isPrimary||e.button!==0||panel||!state.inventory?.[i])return;
  e.preventDefault();e.stopPropagation();stopMove();keys.clear();
  const [key,count]=state.inventory[i];
  slotDrag={i,key,count,cell,pointer:e.pointerId,x:e.clientX,y:e.clientY};
  cell.setPointerCapture(e.pointerId);
 };
 const target=e=>document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot],[data-zone]');
 cell.onpointermove=e=>{
  const d=slotDrag;if(!d||d.pointer!==e.pointerId)return;
  e.stopPropagation();e.preventDefault();
  if(!d.sprite&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
  if(!d.sprite){
   d.sprite=new Image();d.sprite.src=iconURL(d.key);d.sprite.id='liftedItem';
   document.body.append(d.sprite);cell.classList.add('lifting');
   $('#dragTargets').hidden=false;$('#dragTargets [data-zone=equip]').hidden=!toolsWithWear[d.key]&&!gear.includes(d.key);
  }
  d.sprite.style.left=e.clientX+'px';d.sprite.style.top=e.clientY+'px';
  document.querySelectorAll('.dropOver').forEach(n=>n.classList.remove('dropOver'));
  target(e)?.classList.add('dropOver');
 };
 cell.onpointerup=e=>{
  const d=slotDrag;if(!d||d.pointer!==e.pointerId)return;
  e.preventDefault();e.stopPropagation();const t=target(e),dragged=!!d.sprite;
  endSlotDrag();
  if(!dragged){inspectSlot(i);return;}
  if(t?.dataset.slot!==undefined)enqueue('slot',{mode:'swap',from:i,to:+t.dataset.slot,key:d.key,count:d.count});
  else if(t?.dataset.zone)enqueue('slot',{mode:t.dataset.zone,from:i,key:d.key,count:d.count});
 };
 cell.onlostpointercapture=cell.onpointercancel=e=>{if(slotDrag?.pointer===e.pointerId)endSlotDrag();};
 cell.oncontextmenu=e=>e.preventDefault();cell.onclick=e=>{if(e.detail===0&&!slotDrag)inspectSlot(i);};
}

const slots=Array.from({length:10},(_,i)=>{
 const cell=document.createElement('button');cell.className='slot';cell.type='button';
 installDrag(cell,i);
 $('#slots').append(cell);return cell;
});
function updateDock(){
 const token=JSON.stringify([state.inventory,state.hand,state.equippedCell,state.uses,state.legacy,state.gearCells]);
 if(token===dockToken)return;dockToken=token;
 
 slots.forEach((cell,i)=>{
  const entry=state.inventory?.[i];cell.replaceChildren();cell.setAttribute('aria-disabled',String(!entry));
  const worn=!!entry&&(i===state.equippedCell||state.gearCells?.includes(i));
  cell.classList.toggle('worn',worn);
  cell.setAttribute('aria-label',entry?'第'+(i+1)+'格 '+names(entry[0])+' '+entry[1]:'第'+(i+1)+'格 空');
  if(!entry)return;
  const icon=new Image();icon.alt='';icon.src=iconURL(entry[0]);cell.append(icon);
  const tag=wearDisplayMax[entry[0]]&&entry[2]>0?Math.ceil(100*entry[2]/wearDisplayMax[entry[0]])+'%':String(entry[1]);
  cell.append(elem('small',tag));
 });
}
function renderSheet(){
 const token=[panel,category,recipe,state.end,JSON.stringify(state.bag),JSON.stringify(state.prepared),JSON.stringify(state.learned),state.tech,state.hand,state.equippedCell,state.gearCells?.join(','),state.cooking?.dish,state.tutorial?.enabled,music,effects,chestId,JSON.stringify(chestItems),station?.id].join(':');if(token===lastMenu)return;lastMenu=token;
 $('#heading').textContent=({map:'探索地图',craft:'制作手册',bag:'随身背包',pause:'休息片刻',storage:'木箱',station:names(station?.key),qiqi:'生存搭档 · 琪琪'})[panel];
 const body=$('#contents');body.replaceChildren();
 if(panel==='qiqi'){
  renderQiqi(body);
 }else if(panel==='map'){
  const canvas=elem('canvas');canvas.id='atlasCanvas';canvas.width=640;canvas.height=380;canvas.style.cssText='display:block;width:100%;max-height:49dvh;object-fit:contain';
  const legend=elem('small');legend.id='atlasLegend';
  const zoom=button('查看全域',()=>{mapWide=!mapWide;zoom.textContent=mapWide?'返回附近':'查看全域';drawMap();});
  body.append(canvas,legend,zoom);
 }else if(panel==='craft'){
  const cats=rules.categories;
  const group=cats.find(c=>c.id===category)||cats[0];
  if(!group.items.includes(recipe))recipe=group.items[0];
  const filters=elem('div',null,'bookFilters');filters.setAttribute('aria-label','配方分类');
  const icon=(key,source=iconURL(key))=>{const img=new Image();img.alt='';img.src=source;return img;};
  for(const c of cats){
   const tab=button(c.title,()=>{category=c.id;recipe=c.items[0];renderSheet();});
   tab.prepend(icon(c.icon,'assets/images/crafting/'+c.icon+'.png'));tab.setAttribute('aria-pressed',String(c===group));filters.append(tab);
  }
  const page=elem('div',null,'recipePage'),list=elem('div',null,'recipeTiles');
  for(const key of group.items){
   const tile=button(names(key),()=>{recipe=key;renderSheet();});tile.prepend(icon(key));
   tile.setAttribute('aria-pressed',String(key===recipe));list.append(tile);
  }
  const k=recipe,cost=rules.recipes[k],ready=!!state.prepared?.[k];
  const tier=rules.recipeTech[k]||0;
  const prototype=tier>0&&!state.learned?.includes(k);
  const locked=!ready&&prototype&&state.tech<tier;
  const title=elem('h3',names(k));title.prepend(icon(k));
  const ingredients=elem('div',null,'ingredients');
  for(const [id,n] of Object.entries(cost)){
   const have=state.bag[id]||0;const item=elem('div',null,'ingredient'+(have<n?' missing':''));
   item.append(icon(id),elem('span',names(id)),elem('b',have+' / '+n));ingredients.append(item);
  }
  const action=button(ready?'放置':locked?(tier===2?'需要炼金引擎':'需要科学机器'):prototype?'制作原型':'制作',()=>{enqueue('craft',{k});hideSheet();},locked||(!ready&&Object.entries(cost).some(([id,n])=>(state.bag[id]||0)<n)));
  action.classList.add('makeRecipe');page.append(list,title,ingredients,action);body.append(filters,page);
 }else if(panel==='station'){
  const {id}=station;
  for(const [k,n] of Object.entries(state.bag)){
   const fuel=woodFuel.includes(k);
   const cook=cookable.includes(k);
   if(!fuel&&!cook)continue;
   const line=row(k,n+' 件');
   if(fuel)line.append(button('添加燃料',()=>enqueue('use',{k,mode:'fuel',target:id})));
   if(cook)line.append(button('烤熟',()=>enqueue('use',{k,mode:'cook',target:id})));
   body.append(line);
  }
  if(!body.children.length)body.append(elem('p','背包里没有可烤的食物或可用燃料。'));
 }else if(panel==='storage'){
  const available=new Set([...Object.keys(chestItems),...Object.keys(state.bag).filter(storable)]);
  for(const k of available){
   const line=row(k,'背包 '+(state.bag[k]||0)+' · 木箱 '+(chestItems[k]||0));
   if(state.bag[k])line.append(button('存入 1 个',()=>enqueue('storage',{id:chestId,k})));
   if(chestItems[k])line.append(button('取出 1 个',()=>enqueue('storage',{id:chestId,k,take:true})));
   body.append(line);
  }
  if(!available.size)body.append(elem('p','箱子里还没有物品。'));
 }else if(panel==='bag'){
  for(const [k,n] of Object.entries(state.bag)){
   if(selectedItem&&selectedItem!==k)continue;
   const line=row(k,n+' 件'+(state.hand===k?' · 已装备，余 '+state.uses:''));
   const act=(label,mode)=>button(label,()=>{if(mode==='equip')enqueue('slot',{from:selectedCell,key:k,count:state.inventory[selectedCell]?.[1],mode});else enqueue('use',{k,mode,cell:selectedCell});hideSheet();});
   if(k==='pinecone')line.append(act('种植','plant'));
   if(toolsWithWear[k])line.append(state.equippedCell===selectedCell?act('卸下','unequip'):act('装备','equip'));
   if(k==='lightbulb'&&state.bag.lantern)line.append(act('给提灯充能','refill'));
   if(k==='echo_relic')line.append(act('恢复生命和精神','restore'));
   if(gear.includes(k))line.append(act(state.gearCells?.includes(selectedCell)?'卸下':'穿戴','wear'));
   if(['cave_banana','berries','berries_cooked','carrot','carrot_cooked','meat','cookedmeat','monstermeat','cookedmonstermeat','smallmeat','cookedsmallmeat'].includes(k))line.append(act('吃','eat'));
   if(cookable.includes(k))line.append(act('烤','cook'));
   if(woodFuel.includes(k))line.append(act('添柴','fuel'));
   body.append(line);
  }
  if(state.legacy)body.append(elem('p','旧存档的超额物品会在腾出格子后自动补入。'));
  if(!Object.keys(state.bag).length)body.append(elem('p','背包还是空的。点地上的树苗和燧石开始收集。'));
 }else if(panel==='pause'){
  const tips=elem('div',null,'pauseTips');
  tips.append(
   elem('p','轻点空地移动，轻点草木与矿石靠近采集；按住拖动连续走位，长按树矿连续作业。'),
   elem('p','桌面端支持 WASD 移动、空格采集、F 键自动攻击最近敌人；第七夜在洞穴回声祭坛直面烬心守卫。')
  );
  const actions=elem('div',null,'pauseActions');
  actions.append(button('音乐 '+(music?'开':'关'),()=>{music=!music;updateMusic();renderSheet();}),button('音效 '+(effects?'开':'关'),()=>{effects=!effects;sound('item');renderSheet();}),button('继续游戏',hideSheet));
  if(state.day===1&&state.tutorial?.step)actions.append(button('新手引导 '+(state.tutorial.enabled?'开':'关'),()=>enqueue('tutorial',{enabled:!state.tutorial.enabled})));
  if(document.fullscreenEnabled)actions.append(button(document.fullscreenElement?'退出全屏':'进入全屏',()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>report('当前浏览器限制全屏。'));}));
  body.append(tips,actions);
 }
}
const field=$('#game'),stickView=$('#gestureStick');
let gesture=null,lastHoverAt=0;
field.oncontextmenu=e=>{e.preventDefault();if(state.placement)enqueue('cancel_place');};
function setMove(x,y,drag=false){queued=queued.filter(c=>c.a!=='move');enqueue('move',{x,y,drag});}
function stopMove(){
 if(gesture){clearTimeout(gesture.timer);if(gesture.held)enqueue('release');gesture=null;}
 stickView.hidden=true;setMove(0,0);
}
function fieldTarget(g,hold=false){
 const r=field.getBoundingClientRect();
 enqueue('tap',{x:(g.x-r.left)/r.width,y:(g.y-r.top)/r.height,radius:(g.touch?25:17)/r.width,hold});
}
function placePointer(e,action='aim_place'){
 const r=field.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
 const inside=x>=0&&x<1&&y>=0&&y<1;
 if(action==='aim_place')queued=queued.filter(c=>c.a!==action);
 if(inside||action==='aim_place')enqueue(action,{x,y,inside});
}
field.onpointerenter=e=>{if(state.placement&&e.pointerType==='mouse')placePointer(e);};
field.onpointerleave=()=>{if(state.placement&&!gesture)enqueue('aim_place',{inside:false});else enqueue('hover',{inside:false});};
field.onpointerdown=e=>{
 if(slotDrag||gesture||!e.isPrimary||e.button!==0||!state.playing||state.end==='won'||panel)return;
 const g=gesture={id:e.pointerId,x:e.clientX,y:e.clientY,drag:false,held:false,touch:e.pointerType!=='mouse',placing:!!state.placement};
 field.setPointerCapture(g.id);
 if(g.placing){
  placePointer(e,g.touch?'aim_place':'place');
  g.confirmed=!g.touch;
  return;
 }
 g.timer=setTimeout(()=>{if(gesture===g&&!g.drag&&!state.placement&&!state.end){g.held=true;fieldTarget(g,true);}},400);
};
field.onpointermove=e=>{
 const g=gesture;
 if((state.placement||g?.placing)&&(!g||e.pointerId===g.id)){
  if(g?.confirmed)return;
  if(g){clearTimeout(g.timer);g.placing=true;}
  placePointer(e);return;
 }
 if(!g&&e.pointerType==='mouse'&&state.playing&&!panel&&!state.end){
  const now=performance.now();
  if(now-lastHoverAt>=80){
   lastHoverAt=now;
   const r=field.getBoundingClientRect();
   queued=queued.filter(c=>c.a!=='hover');
   enqueue('hover',{x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height,inside:true});
  }
  return;
 }
 if(!g||e.pointerId!==g.id)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y,l=Math.hypot(dx,dy);
 if(!g.drag&&l<9)return;
 clearTimeout(g.timer);if(g.held){enqueue('release');g.held=false;}
 g.drag=true;
 if(g.touch){
  stickView.hidden=false;stickView.style.left=g.x+'px';stickView.style.top=g.y+'px';
  const scale=Math.max(32,l);stickView.firstElementChild.style.transform='translate('+dx/scale*20+'px,'+dy/scale*20+'px)';
  setMove(dx/scale,dy/scale,true);
 }else{
  // DST PlayerController:DoPredictWalking — desktop hold-LMB steers 360 degrees around the survivor.
  stickView.hidden=true;
  const r=field.getBoundingClientRect();
  const vx=e.clientX-(r.left+r.width*0.5),vy=e.clientY-(r.top+r.height*0.52);
  const vl=Math.hypot(vx,vy);
  if(vl<10)setMove(0,0,true);
  else{const s=Math.max(24,vl);setMove(vx/s,vy/s,true);}
 }
};
field.onpointerup=e=>{
 const g=gesture;if(!g||g.id!==e.pointerId)return;
 clearTimeout(g.timer);gesture=null;stickView.hidden=true;
 if(g.confirmed)return;
 if(g.placing||state.placement)placePointer(e,'place');
 else if(g.drag)setMove(0,0);else if(g.held)enqueue('release');else fieldTarget(g);
};
field.onpointercancel=field.onlostpointercapture=e=>{if(gesture?.id===e.pointerId)stopMove();};
window.addEventListener('blur',()=>{endSlotDrag();keys.clear();stopMove();});
const keys=new Set();function keymove(){setMove((+keys.has('KeyD'))-(+keys.has('KeyA')),(+keys.has('KeyS'))-(+keys.has('KeyW')));}
window.addEventListener('keydown',e=>{if(confirmResolver){if(e.code==='Escape'){e.preventDefault();closeConfirm(false);}return;}if(slotDrag||!state.playing||state.end==='won'||e.repeat)return;if(e.code==='Escape'){if(panel)hideSheet();else if(state.placement)enqueue('cancel_place');else openSheet('pause');return;}if(panel)return;if(e.code==='Space'){e.preventDefault();enqueue('act');}if(e.code==='KeyF'){e.preventDefault();enqueue('attack');}if(['KeyW','KeyA','KeyS','KeyD'].includes(e.code)){keys.add(e.code);keymove();}});
window.addEventListener('keyup',e=>{if(keys.delete(e.code))keymove();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.playing&&state.end!=='won'){qiqi.close();keys.clear();openSheet('pause');window.Seven.suspend?.();musicTrack.pause();}});
window.addEventListener('pagehide',()=>{qiqi.close();window.Seven.suspend?.();});
window.addEventListener('offline',()=>report('网络已断开。已载入的游戏仍可继续，本机存档照常保存。'));
window.addEventListener('online',()=>report(''));
init();
// Single-threaded Godot requests its wasm through this loader. Static servers can
// deliver the compressed payload as an ordinary file without special headers.
window.SevenFetch = async function(file){
 const fallback=()=>fetch(file);
 if(!String(file).endsWith('.wasm') || typeof DecompressionStream==='undefined')return fallback();
 try{
  const packed=await fetch(file+'.pack');
  if(!packed.ok||!packed.body)return fallback();
  return new Response(packed.body.pipeThrough(new DecompressionStream('gzip')),{headers:{'content-type':'application/wasm'}});
 }catch{return fallback();}
};



