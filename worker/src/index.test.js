import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import worker from "./index.js";
import {transitionEntitlement,isActive,hmacHex,constantTimeEqual,isCaktoTestFixture,processOrder,resolvePlan,addPlanPeriod} from "./index.js";
const DAY=86400000, now=Date.UTC(2026,11,4);
test("compra aprovada libera 30 dias no plano mensal",()=>{
 const v=transitionEntitlement({},"purchase_approved","monthly",now,"o1");
 assert.equal(v.active,true);assert.equal(v.plan,"monthly");assert.equal(v.expiresAt,Date.UTC(2027,0,4));
});
test("compra aprovada libera 365 dias no plano anual",()=>{
 const v=transitionEntitlement({},"purchase_approved","yearly",now,"annual-1");
 assert.equal(v.active,true);assert.equal(v.plan,"yearly");assert.equal(v.expiresAt,now+365*DAY);
});
test("plano mensal respeita o calendário e ajusta o último dia do mês",()=>{
 assert.equal(addPlanPeriod(Date.UTC(2027,0,31),"monthly"),Date.UTC(2027,1,28));
 assert.equal(addPlanPeriod(Date.UTC(2028,0,31),"monthly"),Date.UTC(2028,1,29));
});
test("plano anual respeita anos bissextos sem ultrapassar fevereiro",()=>{
 assert.equal(addPlanPeriod(Date.UTC(2028,1,29),"yearly"),Date.UTC(2029,1,28));
});
test("IDs reais dos produtos Cakto identificam os planos sem confusão",()=>{
 const env={CAKTO_MONTHLY_PRODUCT_ID:"139cd636-904e-4f86-af2b-e32a7d306b27",CAKTO_YEARLY_PRODUCT_ID:"620e0b3b-361e-4528-98f3-24c8884a5a27"};
 assert.equal(resolvePlan("139cd636-904e-4f86-af2b-e32a7d306b27",env),"monthly");
 assert.equal(resolvePlan("620e0b3b-361e-4528-98f3-24c8884a5a27",env),"yearly");
 assert.equal(resolvePlan("produto-desconhecido",env),null);
});

test("renovação estende a partir do vencimento existente",()=>{
 const v=transitionEntitlement({active:true,plan:"monthly",expiresAt:now+5*DAY},"subscription_renewed","monthly",now,"o2");
 assert.equal(v.expiresAt,Date.UTC(2027,0,9));
});
test("cancelamento preserva acesso até o fim do período pago",()=>{
 const v=transitionEntitlement({active:true,plan:"monthly",expiresAt:now+10*DAY},"subscription_canceled","monthly",now,"o3");
 assert.equal(v.active,true);assert.equal(v.cancelAtPeriodEnd,true);assert.equal(v.expiresAt,now+10*DAY);
});
test("cancelamento não reativa assinatura já vencida",()=>{
 const v=transitionEntitlement({active:true,plan:"monthly",expiresAt:now-1},"subscription_canceled","monthly",now,"o4");
 assert.equal(v.active,false);
});
test("retomada remove cancelamento programado sem inventar novo período",()=>{
 const v=transitionEntitlement({active:true,plan:"yearly",expiresAt:now+20*DAY,cancelAtPeriodEnd:true},"subscription_resumed","yearly",now,"o5");
 assert.equal(v.active,true);assert.equal(v.cancelAtPeriodEnd,false);assert.equal(v.expiresAt,now+20*DAY);
});
test("reembolso revoga imediatamente o pedido correspondente",()=>{
 const v=transitionEntitlement({active:true,plan:"yearly",expiresAt:now+100*DAY,lastOrderId:"o6"},"refund","yearly",now,"o6");
 assert.equal(v.active,false);assert.equal(v.billingStatus,"refund");
});
test("chargeback revoga imediatamente o pedido correspondente",()=>{
 const v=transitionEntitlement({active:true,plan:"monthly",expiresAt:now+20*DAY,lastOrderId:"o7"},"chargeback","monthly",now,"o7");
 assert.equal(v.active,false);assert.equal(v.billingStatus,"chargeback");
});
test("reembolso de pedido antigo não revoga um ciclo pago mais recente",()=>{
 const current={active:true,plan:"monthly",expiresAt:now+30*DAY,lastOrderId:"new-order"};
 assert.equal(transitionEntitlement(current,"refund","monthly",now,"old-order"),null);
});
test("chargeback de pedido antigo não revoga um ciclo pago mais recente",()=>{
 const current={active:true,plan:"yearly",expiresAt:now+300*DAY,lastOrderId:"new-order"};
 assert.equal(transitionEntitlement(current,"chargeback","yearly",now,"old-order"),null);
});
test("atraso e recusa mantêm acesso apenas até a expiração já paga",()=>{
 const old={active:true,plan:"monthly",expiresAt:now+2*DAY};
 assert.equal(transitionEntitlement(old,"subscription_late","monthly",now).active,true);
 assert.equal(transitionEntitlement(old,"subscription_renewal_refused","monthly",now).expiresAt,old.expiresAt);
 assert.equal(transitionEntitlement(old,"subscription_late","monthly",now+3*DAY).active,false);
});
test("solicitação de reembolso não revoga antes da confirmação",()=>{
 assert.equal(transitionEntitlement({active:true,expiresAt:now+DAY},"refund_requested","monthly",now),null);
});
test("assinatura HMAC e comparação constante aceitam assinatura correta",async()=>{
 const digest=await hmacHex("segredo","timestamp.corpo");
 assert.equal(constantTimeEqual("v1="+digest,"v1="+digest),true);
 assert.equal(constantTimeEqual("v1="+digest,"v1="+"0".repeat(64)),false);
});
test("evento pago com produto desconhecido não altera Premium",()=>{
 assert.equal(transitionEntitlement({},"purchase_approved",null,now,"o8"),null);
});
test("isActive exige Premium ativo e vencimento futuro",()=>{
 assert.equal(isActive({active:true,expiresAt:now+1},now),true);
 assert.equal(isActive({active:true,expiresAt:now},now),false);
 assert.equal(isActive({active:false,expiresAt:now+DAY},now),false);
});
test("evento não pago não reativa acesso revogado por reembolso",()=>{
 const refunded={active:false,plan:"monthly",expiresAt:now+20*DAY,billingStatus:"refund"};
 const v=transitionEntitlement(refunded,"subscription_canceled","monthly",now,"o9");
 assert.equal(v.active,false);
});

test("payload fixo de teste da Cakto é reconhecido sem simular compra",()=>{
 assert.equal(isCaktoTestFixture({product:{id:"cd287b31-d4b7-4e94-858a-96e05ce2f4a2"}}),true);
 assert.equal(isCaktoTestFixture({product:{id:"139cd636-904e-4f86-af2b-e32a7d306b27"}}),false);
});


test("evento de teste com produto não configurado é reconhecido sem consultar conta nem liberar Premium",async()=>{
 const saved=[];
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",
  CAKTO_YEARLY_PRODUCT_ID:"yearly-real",
  EVENTS:{
   async get(){return null;},
   async put(key,value){saved.push({key,value});}
  }
 };
 await processOrder("purchase_approved",{
  id:"cakto-test-order",
  status:"paid",
  customer:{email:"comprador-ficticio@example.com"},
  product:{id:"produto-ficticio"}
 },env);
 assert.deepEqual(saved,[{key:"cakto-test-order:purchase_approved",value:"ignored"}]);
});


test("o mesmo pedido não estende o Premium duas vezes em eventos pagos diferentes",()=>{
 const first=transitionEntitlement({}, "purchase_approved", "monthly", now, "same-order");
 assert.equal(transitionEntitlement(first, "subscription_renewed", "monthly", now+1000, "same-order"), null);
});

test("integração simulada: compra mensal aprovada localiza a conta e grava entitlement no Firebase",async()=>{
 const originalFetch=globalThis.fetch;
 const writes=[],kv=new Map(),calls=[];
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"139cd636-904e-4f86-af2b-e32a7d306b27",
  CAKTO_YEARLY_PRODUCT_ID:"620e0b3b-361e-4528-98f3-24c8884a5a27",
  FIREBASE_SERVICE_ACCOUNT_EMAIL:"test-service@example.iam.gserviceaccount.com",
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY:generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}),
  FIREBASE_DATABASE_URL:"https://example-rtdb.invalid",
  EVENTS:{async get(k){return kv.get(k)||null;},async put(k,v){kv.set(k,v);}}
 };
 globalThis.fetch=async(input,init={})=>{
  const url=String(input);calls.push({url,method:init.method||"GET"});
  if(url.includes("oauth2.googleapis.com/token"))return{ok:true,json:async()=>({access_token:"mock-firebase-token"})};
  if(url.includes("/checkoutIntents.json"))return{ok:true,json:async()=>({"uid-teste-123":{email:"comprador@example.com"}})};
  if(url.includes("/entitlements/uid-teste-123.json")&&(init.method||"GET")==="GET")return{ok:true,headers:{get(name){return name.toLowerCase()==="etag"?"\"etag-v1\"":null;}},json:async()=>null};
  if(url.includes("/entitlements/uid-teste-123.json")&&init.method==="PUT"){
   const value=JSON.parse(init.body);writes.push(value);
   return{ok:true,json:async()=>value};
  }
  throw new Error("Unexpected mocked Firebase request: "+url);
 };
 try{
  const order={id:"pedido-simulado-001",status:"paid",customer:{email:"comprador@example.com"},product:{id:env.CAKTO_MONTHLY_PRODUCT_ID}};
  await processOrder("purchase_approved",order,env);
  assert.equal(writes.length,1);
  assert.equal(writes[0].active,true);
  assert.equal(writes[0].plan,"monthly");
  assert.equal(writes[0].lastOrderId,"pedido-simulado-001");
  assert.ok(writes[0].expiresAt>now);
  assert.equal(kv.get("pedido-simulado-001:purchase_approved"),"processed");
  const callsAfterFirst=calls.length;
  await processOrder("purchase_approved",order,env);
  assert.equal(writes.length,1,"reentrega do mesmo evento não pode duplicar o período");
  assert.equal(calls.length,callsAfterFirst,"evento repetido deve ser bloqueado antes de acessar Firebase");
 }finally{globalThis.fetch=originalFetch;}
});

test("evento pago sem status paid é ignorado antes de consultar Firebase",async()=>{
 const kv=new Map();let fetchCalls=0;
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",
  EVENTS:{async get(){return null;},async put(k,v){kv.set(k,v);}}
 };
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{fetchCalls++;throw new Error("Firebase não deveria ser consultado");};
 try{
  await processOrder("purchase_approved",{id:"pending-001",status:"pending",customer:{email:"comprador@example.com"},product:{id:"monthly-real"}},env);
  assert.equal(fetchCalls,0);
  assert.equal(kv.has("pending-001:purchase_approved"),false,"status pendente não deve bloquear uma futura notificação aprovada");
 }finally{globalThis.fetch=originalFetch;}
});

test("reembolso de produto de terceiros é ignorado antes de consultar Firebase",async()=>{
 const saved=[];let fetchCalls=0;
 const env={CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",EVENTS:{async get(){return null;},async put(key,value){saved.push({key,value});}}};
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{fetchCalls++;throw new Error("Firebase não deveria ser consultado");};
 try{
  await processOrder("refund",{id:"third-party-refund",status:"refunded",customer:{email:"comprador@example.com"},product:{id:"other-product"}},env);
  assert.equal(fetchCalls,0);
  assert.deepEqual(saved,[{key:"third-party-refund:refund",value:"ignored"}]);
 }finally{globalThis.fetch=originalFetch;}
});

test("chargeback de produto de terceiros é ignorado antes de consultar Firebase",async()=>{
 const saved=[];let fetchCalls=0;
 const env={CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",EVENTS:{async get(){return null;},async put(key,value){saved.push({key,value});}}};
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{fetchCalls++;throw new Error("Firebase não deveria ser consultado");};
 try{
  await processOrder("chargeback",{id:"third-party-chargeback",status:"chargedback",customer:{email:"comprador@example.com"},product:{id:"other-product"}},env);
  assert.equal(fetchCalls,0);
  assert.deepEqual(saved,[{key:"third-party-chargeback:chargeback",value:"ignored"}]);
 }finally{globalThis.fetch=originalFetch;}
});

test("evento de ciclo de produto de terceiros não altera Premium",async()=>{
 const saved=[];let fetchCalls=0;
 const env={CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",EVENTS:{async get(){return null;},async put(key,value){saved.push({key,value});}}};
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{fetchCalls++;throw new Error("Firebase não deveria ser consultado");};
 try{
  await processOrder("subscription_canceled",{id:"third-party-cancel",status:"canceled",customer:{email:"comprador@example.com"},product:{id:"other-product"}},env);
  assert.equal(fetchCalls,0);
  assert.deepEqual(saved,[{key:"third-party-cancel:subscription_canceled",value:"ignored"}]);
 }finally{globalThis.fetch=originalFetch;}
});

test("reembolso de produto Timer Pro continua elegível para revogação",()=>{
 const current={active:true,plan:"monthly",expiresAt:now+20*DAY,lastOrderId:"timer-pro-order"};
 const v=transitionEntitlement(current,"refund","monthly",now,"timer-pro-order");
 assert.equal(v.active,false);assert.equal(v.billingStatus,"refund");
});

// Integração baseada no contrato oficial da Cakto: envelope, assinatura e fixture de teste.
test("endpoint aceita assinatura oficial da Cakto e ignora o produto fictício de teste",async()=>{
 const secret="cakto-webhook-test-secret";
 const timestamp=String(Math.floor(Date.now()/1000));
 const payload={
  secret,
  event:"purchase_approved",
  data:[{
   id:"cakto-official-test-order",
   status:"paid",
   customer:{email:"john.doe@example.com"},
   product:{id:"cd287b31-d4b7-4e94-858a-96e05ce2f4a2"}
  }]
 };
 const raw=JSON.stringify(payload);
 const signature="v1="+await hmacHex(secret,timestamp+"."+raw);
 const request=new Request("https://timer-pro.example.workers.dev/webhooks/cakto",{
  method:"POST",
  headers:{"content-type":"application/json","X-Cakto-Timestamp":timestamp,"X-Cakto-Signature":signature},
  body:raw
 });
 const stored=[];
 const response=await worker.fetch(request,{
  CAKTO_WEBHOOK_SECRET:secret,
  EVENTS:{async get(){return null;},async put(key,value){stored.push({key,value});}}
 });
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{received:true});
 assert.deepEqual(stored,[]);
});

async function assertCaktoRevocationIntegration(event,status){
 const originalFetch=globalThis.fetch;
 const writes=[],kv=new Map();
 const orderId="timer-pro-"+event+"-order";
 const oldEntitlement={active:true,plan:"monthly",expiresAt:now+30*DAY,lastOrderId:orderId};
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"139cd636-904e-4f86-af2b-e32a7d306b27",
  CAKTO_YEARLY_PRODUCT_ID:"620e0b3b-361e-4528-98f3-24c8884a5a27",
  FIREBASE_SERVICE_ACCOUNT_EMAIL:"test-service@example.iam.gserviceaccount.com",
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY:generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}),
  FIREBASE_DATABASE_URL:"https://example-rtdb.invalid",
  EVENTS:{async get(k){return kv.get(k)||null;},async put(k,v){kv.set(k,v);}}
 };
 globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url.includes("oauth2.googleapis.com/token"))return{ok:true,json:async()=>({access_token:"mock-firebase-token"})};
  if(url.includes("/checkoutIntents.json"))return{ok:true,json:async()=>({"uid-teste-123":{email:"comprador@example.com"}})};
  if(url.includes("/entitlements/uid-teste-123.json")&&(init.method||"GET")==="GET")return{ok:true,headers:{get(name){return name.toLowerCase()==="etag"?"\"etag-v1\"":null;}},json:async()=>oldEntitlement};
  if(url.includes("/entitlements/uid-teste-123.json")&&init.method==="PUT"){
   const value=JSON.parse(init.body);writes.push(value);
   return{ok:true,json:async()=>value};
  }
  throw new Error("Unexpected mocked Firebase request: "+url);
 };
 try{
  await processOrder(event,{
   id:orderId,
   status,
   customer:{email:"comprador@example.com"},
   product:{id:env.CAKTO_MONTHLY_PRODUCT_ID}
  },env);
  assert.equal(writes.length,1,event+" deve gravar a alteração no entitlement");
  assert.equal(writes[0].active,false,event+" deve revogar o Premium");
  assert.equal(writes[0].billingStatus,event);
  assert.equal(writes[0].lastOrderId,orderId);
  assert.equal(kv.get(orderId+":"+event),"processed");
 }finally{
  globalThis.fetch=originalFetch;
 }
}

test("integração simulada: reembolso Cakto de produto Timer Pro revoga Premium no Firebase",async()=>{
 await assertCaktoRevocationIntegration("refund","refunded");
});

test("integração simulada: chargeback Cakto de produto Timer Pro revoga Premium no Firebase",async()=>{
 await assertCaktoRevocationIntegration("chargeback","chargedback");
});


test("concorrência: duas entregas simultâneas do mesmo pedido concedem apenas um período",async()=>{
 const originalFetch=globalThis.fetch;
 const kv=new Map();let entitlement=null,etag="etag-v1",successfulWrites=0;
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",
  FIREBASE_SERVICE_ACCOUNT_EMAIL:"test-service@example.iam.gserviceaccount.com",
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY:generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}),
  FIREBASE_DATABASE_URL:"https://example-rtdb.invalid",
  EVENTS:{async get(k){return kv.get(k)||null;},async put(k,v){kv.set(k,v);}}
 };
 globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url.includes("oauth2.googleapis.com/token"))return{ok:true,json:async()=>({access_token:"mock-firebase-token"})};
  if(url.includes("/checkoutIntents.json"))return{ok:true,json:async()=>({"uid-teste-123":{email:"comprador@example.com"}})};
  if(url.includes("/entitlements/uid-teste-123.json")&&(init.method||"GET")==="GET"){
   const observedTag=etag,observedValue=entitlement;
   await new Promise(resolve=>setTimeout(resolve,5));
   return{ok:true,headers:{get(name){return name.toLowerCase()==="etag"?observedTag:null;}},json:async()=>observedValue};
  }
  if(url.includes("/entitlements/uid-teste-123.json")&&init.method==="PUT"){
   if(init.headers["if-match"]!==etag)return{status:412,ok:false,json:async()=>null};
   entitlement=JSON.parse(init.body);etag="etag-v2";successfulWrites++;
   return{status:200,ok:true,json:async()=>entitlement};
  }
  throw new Error("Unexpected mocked Firebase request: "+url);
 };
 try{
  const order={id:"pedido-concorrente-001",status:"paid",customer:{email:"comprador@example.com"},product:{id:"monthly-real"}};
  await Promise.all([processOrder("purchase_approved",order,env),processOrder("purchase_approved",order,env)]);
  assert.equal(successfulWrites,1,"ETag/If-Match deve permitir somente uma gravação vencedora");
  assert.equal(entitlement.active,true);
  assert.equal(Object.keys(entitlement.processedPaidOrders).length,1);
 }finally{globalThis.fetch=originalFetch;}
});

test("associação de conta: e-mail presente em mais de uma intenção é recusado sem conceder Premium",async()=>{
 const originalFetch=globalThis.fetch;let entitlementRequests=0;
 const env={
  CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",CAKTO_YEARLY_PRODUCT_ID:"yearly-real",
  FIREBASE_SERVICE_ACCOUNT_EMAIL:"test-service@example.iam.gserviceaccount.com",
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY:generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}),
  FIREBASE_DATABASE_URL:"https://example-rtdb.invalid",
  EVENTS:{async get(){return null;},async put(){}}
 };
 globalThis.fetch=async(input)=>{
  const url=String(input);
  if(url.includes("oauth2.googleapis.com/token"))return{ok:true,json:async()=>({access_token:"mock-firebase-token"})};
  if(url.includes("/checkoutIntents.json"))return{ok:true,json:async()=>({
   "uid-1":{email:"comprador@example.com"},"uid-2":{email:"comprador@example.com"}
  })};
  if(url.includes("/entitlements/")){entitlementRequests++;throw new Error("Entitlement não deveria ser alterado");}
  throw new Error("Unexpected mocked Firebase request: "+url);
 };
 try{
  await assert.rejects(processOrder("purchase_approved",{
   id:"pedido-email-ambiguo",status:"paid",
   customer:{email:"comprador@example.com"},product:{id:"monthly-real"}
  },env),/More than one Firebase account matches/);
  assert.equal(entitlementRequests,0);
 }finally{globalThis.fetch=originalFetch;}
});


test("nova compra após reembolso começa imediatamente e não herda vencimento antigo",()=>{
 const refunded={active:false,plan:"monthly",expiresAt:now+20*DAY,billingStatus:"refund",lastOrderId:"refunded-order"};
 const renewed=transitionEntitlement(refunded,"purchase_approved","monthly",now,"new-order");
 assert.equal(renewed.active,true);
 assert.equal(renewed.expiresAt,Date.UTC(2027,0,4));
 assert.equal(renewed.lastOrderId,"new-order");
});
