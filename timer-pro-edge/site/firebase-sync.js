/* Remote sync for Timer do Palestrante v2. Firebase Realtime Database.
 * Room IDs are high-entropy bearer secrets. Do not store sensitive content in rooms.
 */
(function(){
'use strict';
const cfgKey='speakerTimer_firebase_config_v1', roomKey='speakerTimer_room_v1';
const FIREBASE_CONFIG={"apiKey":"AIzaSyDUaOfW2_IvhbyFJdqUnurFzg6Un7eJ55E","authDomain":"timer-do-palestrante.firebaseapp.com","databaseURL":"https://timer-do-palestrante-default-rtdb.firebaseio.com","projectId":"timer-do-palestrante","storageBucket":"timer-do-palestrante.firebasestorage.app","messagingSenderId":"800417788959","appId":"1:800417788959:web:6a2a998437a621f9f7112a"};
const $=id=>document.getElementById(id);
let db=null,ref=null,connected=false,ignoreRemote=false,readyToPublish=false;
let activeRoom='',connectionRef=null;
function status(t){const el=$('remoteStatus');if(el)el.textContent=t}
function loadConfig(){try{const saved=JSON.parse(localStorage.getItem(cfgKey)||'null');return configReady(saved)?saved:FIREBASE_CONFIG}catch{return FIREBASE_CONFIG}}
function room(){return new URLSearchParams(location.search).get('room')||localStorage.getItem(roomKey)||''}
function randomRoom(){const b=new Uint8Array(32);crypto.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')}
function validRoom(r){return typeof r==='string'&&/^[a-f0-9]{64}$/.test(r)}
function configReady(c){return !!(c&&c.apiKey&&c.databaseURL&&c.projectId)}
function shareUrl(r){const u=new URL(location.href);u.searchParams.delete('monitor');u.searchParams.set('room',r);return u.toString()}
function init(c,r,createIfMissing){
 if(!configReady(c)){status('Configure o Firebase primeiro.');return false}
 if(!validRoom(r)){status('Código de sala inválido.');return false}
 if(!window.firebase){status('SDK Firebase não carregou; verifique a conexão com a internet.');return false}
 try{
  if(!firebase.apps.length)firebase.initializeApp(c);
  else if(firebase.app().options.projectId!==c.projectId){status('Esta página já está conectada a outro projeto Firebase. Recarregue a página para trocar o projeto.');return false}
  db=firebase.database();
  if(ref)ref.off();
  if(connectionRef)connectionRef.off();
  ref=db.ref('timerProRooms/'+r);
  activeRoom=r;readyToPublish=false;connected=false;
  ref.on('value',snap=>{
   const v=snap.val();
   if(v&&v.state){
    ignoreRemote=true;
    try{window.applyRemoteTimerState?.(v.state)}finally{ignoreRemote=false}
    readyToPublish=true;
    status(connected?'Online • sala sincronizada':'Sala sincronizada • conectando…');
   }else if(createIfMissing&&window.getTimerState){
    ref.set({state:window.getTimerState(),updatedAt:Date.now()})
      .then(()=>status('Sala criada. Sincronizando dispositivos…'))
      .catch(e=>status('Não foi possível criar a sala: '+e.message));
   }else{
    status('Sala ainda não encontrada. Confira o link ou crie uma nova sala no painel principal.');
   }
  },err=>{readyToPublish=false;status('Falha de acesso ao Firebase: '+err.message)});
  connectionRef=db.ref('.info/connected');
  connectionRef.on('value',s=>{
   connected=!!s.val();
   if(connected&&readyToPublish)status('Online • sincronização ativa');
   else if(!connected)status('Sem conexão • tentando reconectar…');
  });
  return true;
 }catch(e){status('Erro Firebase: '+e.message);return false}
}
function persistRoom(r){
 localStorage.setItem(roomKey,r);
 const code=$('roomCode'),share=$('roomShare');
 if(code)code.value=r;
 if(share)share.value=shareUrl(r);
}
window.remoteTimerSync={
 setup(){
  const c=loadConfig(),r=room();
  const config=$('firebaseConfig');if(config)config.value=JSON.stringify(c,null,2);
  if(r){
   persistRoom(r);
   if(configReady(c))init(c,r,false);
   else status('Sala identificada. Salve a configuração Firebase para conectar este dispositivo.');
  }
 },
 saveConfig(){
  try{
   const c=JSON.parse($('firebaseConfig').value);
   if(!configReady(c))throw new Error('Faltam apiKey, databaseURL ou projectId.');
   new URL(c.databaseURL);
   localStorage.setItem(cfgKey,JSON.stringify(c));
   status('Configuração salva neste dispositivo. Agora crie uma sala ou entre com um link.');
  }catch(e){status('Configuração inválida: '+e.message)}
 },
 createRoom(){
  const c=loadConfig();
  if(!configReady(c)){status('Cole e salve primeiro a configuração Firebase.');return}
  const r=randomRoom();persistRoom(r);
  if(init(c,r,true))status('Preparando uma nova sala segura…');
 },
 joinRoom(){
  const raw=$('roomCode').value.trim();
  const parsed=(()=>{try{return new URL(raw)}catch{return null}})();
  const r=parsed?parsed.searchParams.get('room'):raw;
  if(!validRoom(r)){status('Código/link inválido. Use o link completo ou o código de 64 caracteres.');return}
  const c=loadConfig();
  if(!configReady(c)){status('Salve primeiro a configuração Firebase neste dispositivo.');return}
  persistRoom(r);
  if(init(c,r,false))status('Conectando à sala…');
 },
 publish(s){
  if(ref&&connected&&readyToPublish&&!ignoreRemote){
   ref.set({state:s,updatedAt:Date.now()}).catch(e=>status('Erro ao enviar atualização: '+e.message));
  }
 },
 copy(){
  const value=$('roomShare').value;
  if(!value){status('Crie ou entre em uma sala antes de copiar o link.');return}
  navigator.clipboard?.writeText(value)
   .then(()=>status('Link da sala copiado!'))
   .catch(()=>{const el=$('roomShare');el.select();status('Link selecionado. Use Ctrl+C para copiar.')});
 }
};
window.remoteTimerSync.setup();
})();