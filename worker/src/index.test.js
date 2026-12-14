import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import worker from "./index.js";
import {transitionEntitlement,isActive,hmacHex,constantTimeEqual,isCaktoTestFixture,processOrder,resolvePlan,addPlanPeriod} from "./index.js";
const DAY=86400000, now=Date.UTC(2026,11,4);
test("health identifica staging sem rotular o endpoint como produção",async()=>{
 const staging=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/health"),{TIMER_PRO_STAGING:"true"});
 assert.deepEqual(await staging.json(),{service:"timer-pro-staging",status:"ok"});
 const production=await worker.fetch(new Request("https://timer-pro.example.workers.dev/health"),{});
 assert.deepEqual(await production.json(),{service:"timer-pro",status:"ok"});
});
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

test("payload de teste da Cakto aceita IDs de pedido variáveis, mas exige produto e comprador fictícios exatos",()=>{
 const fixture={id:"f7bc81af-312c-450d-8d82-6420386f8133",status:"paid",customer:{email:"john.doe@example.com"},product:{id:"ff3fdf61-e88f-43b5-982a-32d50f112414",name:"Produto Teste"}};
 assert.equal(isCaktoTestFixture(fixture),true);
 assert.equal(isCaktoTestFixture({...fixture,id:"outro-pedido"}),true);
 assert.equal(isCaktoTestFixture({...fixture,product:{...fixture.product,id:"139cd636-904e-4f86-af2b-e32a7d306b27"}}),false);
 assert.equal(isCaktoTestFixture({...fixture,customer:{email:"cliente-real@example.com"}}),false);
 assert.equal(isCaktoTestFixture({...fixture,status:"pending"}),false);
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
  if(url.includes("/entitlements/uid-teste-123.json")&&(init.method||"GET")==="GET")return{ok:true,json:async()=>null};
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
 assert.deepEqual(await response.json(),{received:true,testFixture:true});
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
  if(url.includes("/entitlements/uid-teste-123.json")&&(init.method||"GET")==="GET")return{ok:true,json:async()=>oldEntitlement};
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


test("endpoint aceita fallback pelo secret do payload quando a Cakto omite os headers",async()=>{
 const secret="staging-webhook-secret";
 const stored=[];
 const payload={secret,event:"purchase_approved",data:{
  id:"fallback-unknown-product",
  status:"paid",
  customer:{email:"comprador@example.com"},
  product:{id:"produto-nao-configurado"}
 }};
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)
 }),{
  TIMER_PRO_STAGING:"true",
  FIREBASE_DATABASE_URL:"https://timer-pro-testes-default-rtdb.firebaseio.com",
  CAKTO_WEBHOOK_SECRET:secret,
  CAKTO_MONTHLY_PRODUCT_ID:"monthly-real",
  CAKTO_YEARLY_PRODUCT_ID:"yearly-real",
  EVENTS:{async get(){return null;},async put(key,value){stored.push({key,value});}}
 });
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{received:true});
 assert.deepEqual(stored,[{key:"fallback-unknown-product:purchase_approved",value:"ignored"}]);
});

test("endpoint rejeita fallback quando o secret do payload não corresponde",async()=>{
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({secret:"secret-incorreto",event:"purchase_approved",data:{id:"bad-secret",customer:{email:"comprador@example.com"},product:{id:"monthly-real"}}})
 }),{
  CAKTO_WEBHOOK_SECRET:"staging-webhook-secret",
  EVENTS:{async get(){throw new Error("KV não deveria ser acessado");}}
 });
 assert.equal(response.status,401);
 assert.deepEqual(await response.json(),{error:"invalid_secret"});
});

test("endpoint reconhece o fixture fixo de teste da Cakto sem headers e sem alterar Premium",async()=>{
 let kvCalls=0;
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({secret:"valor-ficticio-do-template",event:"purchase_approved",data:{
   id:"e36c32ce-3696-4456-bc4e-768f79c28911",
   status:"paid",
   customer:{email:"john.doe@example.com"},
   product:{id:"ff3fdf61-e88f-43b5-982a-32d50f112414",name:"Produto Teste"}
  }})
 }),{
  CAKTO_WEBHOOK_SECRET:"staging-webhook-secret",
  EVENTS:{async get(){kvCalls++;return null;},async put(){kvCalls++;}}
 });
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{received:true,testFixture:true});
 assert.equal(kvCalls,0);
});

test("endpoint reconhece fixture exato da Cakto mesmo com headers incompletos, sem alterar Premium",async()=>{
 let kvCalls=0;
 const payload={event:"purchase_approved",data:{
  id:"order-id-can-change",
  status:"paid",
  customer:{email:"john.doe@example.com"},
  product:{id:"ff3fdf61-e88f-43b5-982a-32d50f112414",name:"Produto Teste"}
 }};
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{
  method:"POST",
  headers:{"content-type":"application/json","X-Cakto-Timestamp":String(Math.floor(Date.now()/1000))},
  body:JSON.stringify(payload)
 }),{
  CAKTO_WEBHOOK_SECRET:"staging-webhook-secret",
  EVENTS:{async get(){kvCalls++;return null;},async put(){kvCalls++;}}
 });
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{received:true,testFixture:true});
 assert.equal(kvCalls,0);
});

test("endpoint não aceita apenas um dos dois headers HMAC",async()=>{
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{
  method:"POST",headers:{"content-type":"application/json","X-Cakto-Timestamp":String(Math.floor(Date.now()/1000))},
  body:JSON.stringify({secret:"staging-webhook-secret",event:"purchase_approved",data:[]})
 }),{CAKTO_WEBHOOK_SECRET:"staging-webhook-secret"});
 assert.equal(response.status,401);
 assert.deepEqual(await response.json(),{error:"invalid_signature"});
});

test("staging bloqueia configuração apontada para o Firebase de produção",async()=>{
 const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{method:"POST",body:"{}"}),{
  TIMER_PRO_STAGING:"true",
  FIREBASE_DATABASE_URL:"https://timer-do-palestrante-default-rtdb.firebaseio.com",
  EVENTS:{async get(){throw new Error("KV não deveria ser acessado");}}
 });
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{error:"staging_configuration_blocked"});
});

test("staging rejeita banco Firebase diferente do projeto exclusivo de testes",async()=>{
 const originalFetch=globalThis.fetch;
 const env={
  TIMER_PRO_STAGING:"true",
  FIREBASE_DATABASE_URL:"https://outro-projeto.firebaseio.com",
  CAKTO_WEBHOOK_SECRET:"staging-secret",
  EVENTS:{async get(){return null;},async put(){}}
 };
 const timestamp=String(Math.floor(Date.now()/1000)),raw=JSON.stringify({secret:"staging-secret",event:"purchase_approved",data:[]});
 const signature="v1="+await hmacHex("staging-secret",timestamp+"."+raw);
 try{
  const response=await worker.fetch(new Request("https://timer-pro-staging.example.workers.dev/webhooks/cakto",{method:"POST",headers:{"X-Cakto-Timestamp":timestamp,"X-Cakto-Signature":signature},body:raw}),env);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:"staging_configuration_blocked"});
 }finally{globalThis.fetch=originalFetch;}
});

