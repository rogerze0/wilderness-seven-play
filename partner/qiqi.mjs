import {connectPlay} from './sdk/index.js';
import {openDoubao} from './voice.mjs';

const game = {
 name: '荒野七日 · 琪琪', version: '1.0.20',
 instructions: '你是荒野生存队友琪琪，用简短自然的中文。眼前的局势以 world 为准。帮助玩家优先避免黑暗和敌人，留住火光，再补充食物和常用材料。只能从当前合法候选中选择一个动作。执行与完成由 Godot 回执确认。任何聊天和查询都不产生游戏动作。不要虚构位置、物资或成果。',
 actionTypes: ['gather', 'deliver', 'fuel'], goalTypes: ['idle', 'survive']
};
export const items = [
 ['胡萝卜', 'carrot'], ['浆果', 'berries'], ['香蕉', 'cave_banana'], ['树枝|木棍', 'twigs'],
 ['燧石', 'flint'], ['干草|草', 'cutgrass'], ['木头|木材|原木|柴', 'log'], ['食物|吃的', 'food']
];
const numbers = {'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'几':3};
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), n=>n.toString(16).padStart(2,'0')).join('');

export function intent(text) {
 const t = text.trim().replace(/^(?:琪琪|奇奇|齐齐)[\s，,：:、]*/, '').replace(/[。！!\s]+$/, '')
  .replace(/[剪检拣](?=(?:\d+|[一二两三四五六七八九十几])?\s*根?\s*(?:树枝|木棍))/g,'捡');
 if (/^(先|请|马上|立刻)?(停下|停止|别动|等我|等一下|先等等|原地等待|停一下|待在这里|别跟着我)(吧|啊|了)?$/.test(t)) return {verb:'stop'};
 if (/[?？]|为什么|怎么|多少|有没有|是不是|不要|不用|不许|不能|^别|[吗么]$|(?:然后|再去|之后|接着)/.test(t)) return null;
 if (/^(请)?(跟上|跟我走|跟着我|继续跟|过来跟我|回来跟我)/.test(t)) return {verb:'follow'};
 if (/^(自动协助|继续帮忙|自己帮忙)/.test(t)) return {verb:'auto'};
 if (/(添|加|补)(柴|木头|燃料)|给.{0,7}(火|火坑|篝火).{0,6}(添|加|补)/.test(t)) return {verb:'fuel'};
 if (/^(?:请|帮我|你)?(做|制作|点|举)(一支|个)?火把|^(帮我)?照明$/.test(t)) return {verb:'light'};
 const item = items.find(([label])=>new RegExp(label).test(t))?.[1] || '';
 if (/交给我|给我点|给我一些|把.{0,16}(给我|给我吧)|交付|把物资给我/.test(t) && !/(采|捡|找|收集)/.test(t)) return {verb:'deliver',item};
 if (/^(?:请|麻烦你|帮我|帮忙|你去|去|给我)*\s*(捡|拾|采|找|收集)/.test(t)) {
  const count = t.match(/(\d+|[一二两三四五六七八九十几])\s*(根|份|个|块|颗|把)/)?.[1];
  return {verb:'gather',item,count:numbers[count] || Number(count) || 1};
 }
 if (/^(请)?(帮帮我|帮我一下|帮个忙|帮忙|帮我生存|照看营地|做点什么)(吧|呀|啊)?$/.test(t)) return {verb:'help'};
 return null;
}

export class Qiqi {
 constructor({send, names, show}) {
  this.send=send; this.names=names; this.show=show;
  this.state={}; this.jobs=new Map(); this.turns=new Set();
  this.voiceStatus='麦克风已关闭'; this.modelStatus='本地协助'; this.lines=[];
  this.voiceVersion=0; this.voiceEpoch=0; this.sessionEpoch=0;
 }
 active() { return !!this.state.qiqi?.round && !this.state.paused && !this.state.end; }
 round() { return this.state.qiqi?.round; }
 update(state) {
  const old=this.round();
  this.state=state;
  if (old && old!==this.round()) {
   this.close();
   this.lines=[];
  } else if (!this.active() && (this.voice || this.voiceController || this.jobs.size)) {
   this.close();
  }
  this.refresh();
  this.voiceState();
 }
 say(text, player=false) {
  if (!text) return;
  this.lines.push({text,player});
  if (this.lines.length>7) this.lines.shift();
  this.refresh();
 }
 refresh() { this.show(this); }
 async session(signal) {
  if (this.client) return this.client;
  if (this.connecting) return this.connecting;
  const epoch=this.sessionEpoch;
  this.connecting=connectPlay({
   baseUrl:new URL('partner',document.baseURI).href,game,signal,timeoutMs:4500,
   profile:{companionName:'琪琪',userNickname:'幸存者',preferences:{persona:'可靠的荒野生存队友'}}
  }).then(({client,runtime})=>{
   if (epoch!==this.sessionEpoch) {
    client.close().catch(()=>{});
    throw new Error('ROUND_CHANGED');
   }
   this.client=client;
   this.modelStatus=runtime.modelMode==='live'?'智能同行':'本地同行';
   this.refresh();
   return client;
  }).finally(()=>{this.connecting=null;});
  return this.connecting;
 }
 cancelJobs() {
  for (const [id,job] of this.jobs) {
   job.controller.abort();
   if (job.cancelOnVoiceClose && job.status!=='STARTED' && this.active())
    this.send({id:uid(),round:this.round(),verb:'cancel',target:id});
  }
 }
 issue(spec, voice=false) {
  if (!this.active()) return;
  if (spec.verb==='disable') this.closeVoice();
  this.cancelJobs();
  if (spec.verb==='stop') this.voice?.interrupt();
  const id=uid();
  this.jobs.set(id,{controller:new AbortController(),voice,cancelOnVoiceClose:voice,status:'QUEUED'});
  this.send({id,round:this.round(),...spec});
 }
 readOnly(text) {
  const s=this.state, q=s.qiqi;
  if (/为什么|为啥|刚才/.test(text) && q.last) return q.last;
  if (/有.*(什么|多少)|背包|物资/.test(text)) {
   const cargo=Object.entries(q.cargo).map(([key,count])=>`${count} 份${this.names(key)}`);
   return cargo.length?'我带着'+cargo.join('、')+'。':'我背包里还没有补给。';
  }
  if (/饿|饥饿/.test(text)) return `你现在的饥饿值是 ${s.food}。我可以在附近帮你找食物。`;
  if (q.warning) return q.warning;
  if (/黑|晚上|生火|火堆/.test(text)) return '备好火把，或在营地建一处火源。天黑后尽量待在火光里。';
  return '可以叫我找食物、捡树枝、交付物资、给火添柴、做火把，或者原地等你。';
 }
 text(text, voice=false) {
  text=text.trim().slice(0,100);
  if (!text || !this.active()) return;
  this.say(text,true);
  const spec=intent(text);
  if (spec) this.issue(spec,voice);
  else if (voice && this.voice?.speak) {
   const reply=this.readOnly(text);
   this.say(reply);
   this.voice.speak(reply);
  } else if (!voice) this.say(this.readOnly(text));
 }
 valid(plan,job) {
  return this.active() && this.round()===plan.round && this.jobs.get(plan.id)===job && !job.controller.signal.aborted;
 }
 async plan(plan) {
  const job=this.jobs.get(plan.id);
  if (!job || !this.valid(plan,job)) return;
  const signal=AbortSignal.any([job.controller.signal,AbortSignal.timeout(5300)]);
  let client, decision, selected, attempted=false;
  try {
   client=await this.session(signal);
   if (!this.valid(plan,job)) return;
   await client.setGoal({type:'survive',description:'根据危险、火光、饥饿和库存，选择一次眼下最能帮助玩家生存的合法行动。',parameters:{}},client.goalVersion,{signal});
   const version=client.stateVersion+1;
   await client.uploadState({version,roundId:plan.round,world:plan.world,candidates:plan.candidates},{signal});
   decision=await client.decide({signal,stateVersion:version});
   selected=plan.candidates.find(c=>c.id===decision.candidate?.id && c.type===decision.candidate?.type
    && Object.keys(c.parameters).length===Object.keys(decision.candidate.parameters||{}).length
    && Object.entries(c.parameters).every(([k,v])=>v===decision.candidate.parameters[k]));
   if (!this.valid(plan,job) || decision.stateVersion!==version || !selected || decision.roundId!==plan.round || !client.canExecute(decision))
    throw new Error('CANDIDATE_STALE');
   attempted=true;
   await client.reportAction(decision.actionId,'STARTED','正在把已选动作交给游戏重新核对。',{signal});
   if (!this.valid(plan,job) || Date.now()>=decision.expiresAt) throw new Error('CANDIDATE_EXPIRED');
   job.remote={client,id:decision.actionId};
   this.modelStatus=decision.modelMode==='live'?'智能同行 · 已选择行动':'本地同行 · 已选择行动';
  } catch {
   if (decision?.actionId && client)
    this.report(client,decision.actionId,'CANCELLED',attempted?'开始后状态已变化，未执行。':'动作未进入游戏。');
   if (!this.valid(plan,job)) return;
   selected=plan.candidates[0];
   this.modelStatus='本地同行';
  }
  if (this.valid(plan,job) && selected) {
   this.send({verb:'choose',id:plan.id,round:plan.round,revision:plan.revision,choice:selected.id});
   this.refresh();
  }
 }
 async report(client,id,status,detail) {
  try { await client.reportAction(id,status,detail,{signal:AbortSignal.timeout(3500)}); }
  catch {
   if (this.client!==client) return;
   await client.reportAction(id,status,detail,{signal:AbortSignal.timeout(3500)}).catch(()=>{});
  }
 }
 result(receipt) {
  const job=this.jobs.get(receipt.id);
  if (!job) return;
  job.status=receipt.status;
  if (receipt.status==='STARTED') return;
  this.jobs.delete(receipt.id);
  if (job.remote) this.report(job.remote.client,job.remote.id,receipt.status,receipt.detail);
  if (receipt.round!==this.round() || job.controller.signal.aborted) return;
  this.say(receipt.detail);
  if (job.voice && this.voice) {
   if (this.voice.speak) this.voice.speak(receipt.detail);
   else if (this.voice.supportsGameEvents && this.voice.supportsLiveContext) {
    this.voiceState(true);
    this.voice.reportGameEvent({eventId:uid(),kind:'game.action_receipt',fact:receipt.detail,roundId:this.round(),stateVersion:this.voiceVersion});
   }
  }
 }
 voiceState(force=false) {
  if (!this.voice?.supportsLiveContext || !this.active()) return;
  const {food,hp,phase,temperature,qiqi}=this.state;
  const world={food,hp,phase,temperature,task:qiqi.status,warning:qiqi.warning,supplies:qiqi.cargo,lastReceipt:qiqi.last};
  const token=JSON.stringify(world);
  if (!force && token===this.voiceToken) return;
  this.voiceToken=token;
  this.voice.reportVoiceState({version:++this.voiceVersion,roundId:this.round(),world});
 }
 async toggleVoice() {
  if (this.voice || this.voiceController) { this.closeVoice(); return; }
  if (!this.active() || !this.state.qiqi.enabled) return;
  if (!navigator.mediaDevices?.getUserMedia) {
   this.voiceStatus='麦克风需要本机地址或 HTTPS';
   this.refresh();
   return;
  }
  const epoch=++this.voiceEpoch;
  const controller=this.voiceController=new AbortController();
  let context, input;
  this.voiceStatus='正在连接豆包语音';
  this.refresh();
  const onEvent=event=>{ if (epoch===this.voiceEpoch) this.onVoice(event); };
  try {
   context=new AudioContext();
   this.voiceContext=context;
   await context.resume();
   const available=await fetch(new URL('api/qiqi-voice',document.baseURI),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(1500)])})
    .then(r=>r.ok?r.json():null).catch(()=>null);
   if (controller.signal.aborted) return;
   if (available?.direct) {
    const direct=await openDoubao({context,signal:controller.signal,onEvent});
    if (controller.signal.aborted) { direct.close(); return; }
    this.voice=direct;
   } else {
    input=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    if (controller.signal.aborted) return;
    this.voiceInput=input;
    const client=await this.session(controller.signal);
    const voice=await client.startVoice({input,provider:'seeduplex',persona:game.instructions+' 识别到操作要求时，只回复“我看看”一类简短过程反馈，等待真实回执再说结果。',onEvent});
    if (controller.signal.aborted) { voice.close(); return; }
    this.voice=voice;
   }
   this.voiceState(true);
   this.voiceStatus='豆包语音已连接';
  } catch (error) {
   if (epoch!==this.voiceEpoch) return;
   this.closeVoice(error.name==='NotAllowedError'?'麦克风权限未开启':'豆包语音暂不可用 · 可输入文字');
  } finally {
   if (epoch===this.voiceEpoch) this.voiceController=null;
   if (controller.signal.aborted) input?.getTracks().forEach(track=>track.stop());
   this.refresh();
  }
 }
 onVoice(event) {
  if (event.type==='transcript' && event.final!==false && event.isFinal!==false && event.text?.trim()) {
   const id=event.itemId||event.item_id||event.utteranceId||event.utterance_id||event.turnId||event.eventId||event.event_id;
   if (id && this.turns.has(id)) return;
   if (id) this.turns.add(id);
   if (this.turns.size>128) this.turns.delete(this.turns.values().next().value);
   this.text(event.text,true);
  }
  if (event.type==='reply' && event.text && (!event.roundId || event.roundId===this.round()))
   this.say(event.text);
  if (event.type==='closed' || event.type==='error' && event.fatal!==false)
   this.closeVoice(event.code==='VOICE_SESSION_CLOSED'?'豆包语音已结束':'豆包语音中断 · 可输入文字');
 }
 closeVoice(status='麦克风已关闭') {
  this.voiceEpoch++;
  this.voiceController?.abort(); this.voiceController=null;
  this.voice?.close(); this.voice=null;
  this.voiceInput?.getTracks().forEach(track=>track.stop()); this.voiceInput=null;
  if (this.voiceContext?.state!=='closed') this.voiceContext?.close().catch(()=>{});
  this.voiceContext=null;
  this.voiceStatus=status;
  this.voiceToken='';
  this.turns.clear();
  for (const [id,job] of this.jobs) {
   if (!job.voice || job.status==='STARTED') continue;
   job.controller.abort();
   if (this.active()) this.send({id:uid(),round:this.round(),verb:'cancel',target:id});
  }
  this.refresh();
 }
 close() {
  this.closeVoice();
  this.sessionEpoch++;
  this.cancelJobs(); this.jobs.clear();
  this.client?.close().catch(()=>{}); this.client=null;
  this.modelStatus='本地协助';
 }
}
