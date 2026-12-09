import test from "node:test";
import assert from "node:assert/strict";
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
test("evento pago com produto desconhecido falha em vez de liberar Premium",()=>{
 assert.throws(()=>transitionEntitlement({},"purchase_approved",null,now,"o8"),/Unrecognized/);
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
