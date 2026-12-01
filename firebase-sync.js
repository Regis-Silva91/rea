/* Remote sync for Timer do Palestrante v2. Firebase RTDB MVP.
 * Room IDs are high-entropy bearer secrets. Do not store sensitive content in rooms.
 */
(function(){
const cfgKey='speakerTimer_firebase_config_v1', roomKey='speakerTimer_room_v1';
const $=id=>document.getElementById(id);
let db=null,ref=null,connected=false,ignoreRemote=false;
function status(t){const el=$('remoteStatus');if(el)el.textContent=t}
function loadConfig(){try{return JSON.parse(localStorage.getItem(cfgKey)||'{}')}catch{return{}}}
function room(){return localStorage.getItem(roomKey)||new URLSearchParams(location.search).get('room')||''}
function randomRoom(){const b=new Uint8Array(32);crypto.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')}
function configReady(c){return c&&c.apiKey&&c.databaseURL&&c.projectId}
function init(c,r){
 if(!configReady(c)){status('Configure o Firebase primeiro.');return false}
 if(!window.firebase){status('SDK Firebase não carregou; verifique internet.');return false}
 try{
  if(!firebase.apps.length)firebase.initializeApp(c);
  db=firebase.database();ref=db.ref('timerRooms/'+r);
  ref.on('value',snap=>{const v=snap.val();if(v&&window.applyRemoteTimerState){ignoreRemote=true;window.applyRemoteTimerState(v.state);ignoreRemote=false;status('Conectado • sala sincronizada')}else if(!v&&window.getTimerState){ref.set({state:window.getTimerState(),updatedAt:Date.now()}).catch(e=>status('Erro inicial: '+e.message));}},err=>status('Falha de acesso: '+err.message));
  db.ref('.info/connected').on('value',s=>{connected=!!s.val();status(connected?'Online • sincronização ativa':'Reconectando…')});
  return true
 }catch(e){status('Erro Firebase: '+e.message);return false}
}
window.remoteTimerSync={
 setup(){
  const c=loadConfig();$('firebaseConfig').value=JSON.stringify(c,null,2);
  const r=room();$('roomCode').value=r;
  if(r&&configReady(c))init(c,r);
 },
 saveConfig(){
  try{const c=JSON.parse($('firebaseConfig').value);if(!configReady(c))throw new Error('Config incompleta: apiKey, databaseURL e projectId são obrigatórios.');localStorage.setItem(cfgKey,JSON.stringify(c));status('Configuração guardada neste dispositivo.');}catch(e){status('Config inválida: '+e.message)}
 },
 createRoom(){
  const r=randomRoom();localStorage.setItem(roomKey,r);$('roomCode').value=r;
  const c=loadConfig();if(init(c,r)){const url=new URL(location.href);url.searchParams.set('room',r);$('roomShare').value=url.toString();status('Sala criada. Copie o link para outro aparelho.')}
 },
 joinRoom(){
  const r=$('roomCode').value.trim();if(r.length<40){status('Código/link da sala inválido.');return}
  const parsed=(()=>{try{return new URL(r)}catch{return null}})();const key=parsed?parsed.searchParams.get('room'):r;
  if(!key||key.length<40){status('Link/código inválido.');return}
  localStorage.setItem(roomKey,key);const c=loadConfig();if(init(c,key)){const url=new URL(location.href);url.searchParams.set('room',key);$('roomShare').value=url.toString();status('Entrou na sala.')}
 },
 publish(s){if(ref&&!ignoreRemote&&connected)ref.set({state:s,updatedAt:Date.now()}).catch(e=>status('Erro de envio: '+e.message))},
 copy(){navigator.clipboard?.writeText($('roomShare').value).then(()=>status('Link copiado!')).catch(()=>status('Selecione e copie o link.'))}
};
window.remoteTimerSync.setup();
})();