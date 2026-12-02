export async function openDoubao({context,signal,onEvent}) {
 const endpoint=new URL('api/qiqi-voice',document.baseURI);
 endpoint.protocol=location.protocol==='https:'?'wss:':'ws:';
 let socket,stream,node,source,gain,closed=false,playAt=0;
 const playing=new Set();
 function silence() {
  for (const audio of playing) { try { audio.stop(); } catch {} }
  playing.clear();
  playAt=0;
 }
 function send(message) {
  if (socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(message));
 }
 function close() {
  if (closed) return;
  closed=true;
  signal.removeEventListener('abort',close);
  silence();
  if (node) node.port.onmessage=null;
  node?.disconnect();
  source?.disconnect();
  gain?.disconnect();
  stream?.getTracks().forEach(track=>track.stop());
  socket?.close();
 }
 function play(pcm) {
  if (closed || !pcm || playAt-context.currentTime>4) return;
  const bytes=Uint8Array.from(atob(pcm),c=>c.charCodeAt(0));
  const data=new DataView(bytes.buffer);
  const count=Math.floor(bytes.length/2);
  if (!count) return;
  const buffer=context.createBuffer(1,count,24000);
  const output=buffer.getChannelData(0);
  for (let i=0;i<count;i++) output[i]=data.getInt16(i*2,true)/32768;
  const audio=context.createBufferSource();
  audio.buffer=buffer;
  audio.connect(context.destination);
  playAt=Math.max(context.currentTime+.03,playAt);
  audio.start(playAt);
  playAt+=buffer.duration;
  playing.add(audio);
  audio.onended=()=>playing.delete(audio);
 }
 try {
  signal.addEventListener('abort',close,{once:true});
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
  if (signal.aborted) {
   stream.getTracks().forEach(track=>track.stop());
   throw signal.reason;
  }
  await context.audioWorklet.addModule(new URL('sdk/voice-worklet.js',import.meta.url));
  signal.throwIfAborted();
  node=new AudioWorkletNode(context,'partner-duplex-capture',{channelCount:1,channelCountMode:'explicit'});
  source=context.createMediaStreamSource(stream);
  gain=context.createGain();
  gain.gain.value=0;
  source.connect(node).connect(gain).connect(context.destination);
  socket=new WebSocket(endpoint);
  await new Promise((resolve,reject)=>{
   let ready=false;
   const timeout=setTimeout(()=>reject(new Error('VOICE_READY_TIMEOUT')),12000);
   const fail=error=>{
    clearTimeout(timeout);
    if (!ready) reject(error);
    else if (!closed) onEvent({type:'error',code:error.message});
   };
   socket.onclose=()=>fail(new Error('VOICE_SESSION_CLOSED'));
   socket.onerror=()=>fail(new Error('VOICE_CONNECTION_FAILED'));
   socket.onmessage=({data})=>{
    if (closed) return;
    const event=JSON.parse(data);
    if (event.type==='ready') {
     ready=true;
     clearTimeout(timeout);
     resolve();
    } else if (event.type==='audio') play(event.pcm);
    else if (event.type==='hearing') silence();
    else if (event.type==='error') fail(new Error(event.code||'VOICE_SERVICE_FAILED'));
    else onEvent(event);
   };
   node.port.onmessage=({data})=>{
    if (ready && socket.readyState===WebSocket.OPEN && socket.bufferedAmount<32000) socket.send(data);
   };
  });
  return {
   close,
   interrupt() { silence(); send({type:'interrupt'}); },
   speak(text) { silence(); send({type:'speak',text}); }
  };
 } catch (error) {
  close();
  throw error;
 }
}
