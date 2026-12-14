const json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{"content-type":"application/json"}});
const DAY=86400000;
const PAID_EVENTS=new Set(["purchase_approved","subscription_renewed","subscription_late_recovered"]);
const REVOKE_EVENTS=new Set(["refund","chargeback"]);
const LIFECYCLE_EVENTS=new Set(["subscription_canceled","subscription_paused","subscription_late","subscription_renewal_refused","subscription_resumed"]);
const MUTATING_EVENTS=new Set([...PAID_EVENTS,...REVOKE_EVENTS,...LIFECYCLE_EVENTS]);
const norm=x=>String(x||"").trim().toLowerCase();
function addPlanPeriod(timestamp,plan){
  const d=new Date(timestamp),year=d.getUTCFullYear(),month=d.getUTCMonth(),day=d.getUTCDate();
  const targetYear=year+(plan==="yearly"?1:0);
  const targetMonth=month+(plan==="monthly"?1:0);
  const lastDay=new Date(Date.UTC(targetYear,targetMonth+1,0)).getUTCDate();
  d.setUTCFullYear(targetYear,targetMonth,Math.min(day,lastDay));
  return d.getTime();
}
function resolvePlan(productId,env){
  const id=String(productId||"").trim();
  if(id&&id===String(env.CAKTO_MONTHLY_PRODUCT_ID||"").trim())return "monthly";
  if(id&&id===String(env.CAKTO_YEARLY_PRODUCT_ID||"").trim())return "yearly";
  return null;
}
const isCaktoTestFixture=d=>(d?.product?.id==="cd287b31-d4b7-4e94-858a-96e05ce2f4a2")||(d?.status==="paid"&&d?.customer?.email==="john.doe@example.com"&&d?.product?.id==="ff3fdf61-e88f-43b5-982a-32d50f112414"&&d?.product?.name==="Produto Teste");
const isActive=(v,now=Date.now())=>!!(v&&v.active===true&&Number(v.expiresAt)>now);
/** @param {{ [key: string]: unknown, active?: boolean, expiresAt?: number, lastOrderId?: string }} [old={}] */
function transitionEntitlement(old={},event,plan,now=Date.now(),orderId=""){
  // Defense in depth: no state-changing event is allowed without a recognized Timer Pro plan.
  if(MUTATING_EVENTS.has(event)&&!plan)return null;
  const previous={...old};
  const expiresAt=Number(previous.expiresAt)||0;
  const hasPaidAccess=previous.active===true&&expiresAt>now;
  if(PAID_EVENTS.has(event)&&orderId&&previous.lastOrderId===orderId)return null;
  if(REVOKE_EVENTS.has(event)){
    // A late refund/chargeback for an older order must not revoke a newer paid cycle.
    if(previous.lastOrderId&&orderId&&previous.lastOrderId!==orderId)return null;
    return {...previous,active:false,updatedAt:new Date(now).toISOString(),billingStatus:event,reason:event,lastOrderId:orderId};
  }
  if(event==="subscription_canceled") return {...previous,active:hasPaidAccess,cancelAtPeriodEnd:true,billingStatus:"canceled_at_period_end",updatedAt:new Date(now).toISOString(),reason:event,lastOrderId:orderId};
  if(event==="subscription_paused") return {...previous,active:hasPaidAccess,billingStatus:"paused",updatedAt:new Date(now).toISOString(),reason:event,lastOrderId:orderId};
  if(event==="subscription_late"||event==="subscription_renewal_refused") return {...previous,active:hasPaidAccess,billingStatus:"payment_issue",updatedAt:new Date(now).toISOString(),reason:event,lastOrderId:orderId};
  if(event==="subscription_resumed") return {...previous,active:hasPaidAccess,cancelAtPeriodEnd:false,billingStatus:hasPaidAccess?"active":"expired",updatedAt:new Date(now).toISOString(),reason:event,lastOrderId:orderId};
  if(PAID_EVENTS.has(event)){
    if(!plan) throw new Error("Unrecognized Cakto product ID");
    const start=Math.max(now,expiresAt);
    return {active:true,plan,expiresAt:addPlanPeriod(start,plan),cancelAtPeriodEnd:false,billingStatus:"active",updatedAt:new Date(now).toISOString(),reason:event,lastOrderId:orderId};
  }
  return null;
}
async function hmacHex(secret,message){
  const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const b=await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(message));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function constantTimeEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
function b64(v){return btoa(String.fromCharCode(...new TextEncoder().encode(v))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
async function firebaseToken(e){
  const n=Math.floor(Date.now()/1000),h=b64(JSON.stringify({alg:"RS256",typ:"JWT"}));
  const c=b64(JSON.stringify({iss:e.FIREBASE_SERVICE_ACCOUNT_EMAIL,scope:"https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",aud:"https://oauth2.googleapis.com/token",iat:n,exp:n+3600}));
  let p=String(e.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY||"").trim();
  p=p.replace(/^["']|["']$/g,"").replace(/\\n/g,"\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----/g,"").replace(/\s/g,"").replace(/-/g,"+").replace(/_/g,"/");
  if(!p||!/^[A-Za-z0-9+/]*={0,2}$/.test(p))throw Error("Firebase private key is not valid PEM/base64; recheck FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY");
  p=p.replace(/=+$/,"");p+="=".repeat((4-p.length%4)%4);
  let derBytes;
  try{derBytes=Uint8Array.from(atob(p),x=>x.charCodeAt(0));}catch{throw Error("Firebase private key PEM/base64 could not be decoded; recheck FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY");}
  const der=derBytes;
  const key=await crypto.subtle.importKey("pkcs8",der,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const input=h+"."+c,sig=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(input));
  const jwt=input+"."+btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:jwt})});
  if(!r.ok)throw Error("Firebase service authorization failed");
  return(await r.json()).access_token;
}
async function db(e,t,path,opt={}){
  const r=await fetch(e.FIREBASE_DATABASE_URL.replace(/\/$/,"")+"/"+path+".json?access_token="+encodeURIComponent(t),opt);
  if(!r.ok)throw Error("Firebase database request failed: "+r.status);
  return r.json();
}
async function findIntent(e,t,email){
  const base=e.FIREBASE_DATABASE_URL.replace(/\/$/,"")+"/checkoutIntents.json";
  const query=new URLSearchParams({orderBy:JSON.stringify("email"),equalTo:JSON.stringify(email),access_token:t});
  const r=await fetch(base+"?"+query.toString());
  if(!r.ok)throw Error("Firebase intent lookup failed: "+r.status);
  return r.json();
}
async function processOrder(event,d,e){
  if(e.TIMER_PRO_STAGING==="true"&&String(e.FIREBASE_DATABASE_URL||"").includes("timer-do-palestrante-default-rtdb"))throw Error("Staging isolation blocked: production Firebase URL is forbidden");
  if(e.TIMER_PRO_STAGING==="true"&&!String(e.FIREBASE_DATABASE_URL||"").includes("timer-pro-testes-default-rtdb"))throw Error("Staging isolation blocked: test Firebase URL is required");
  if(!d||!d.id||!d.customer?.email)throw Error("Cakto event is missing order ID or customer email");
  const key=String(d.id)+":"+event;
  if(await e.EVENTS.get(key))return;
  const plan=resolvePlan(d.product?.id,e);
  if(PAID_EVENTS.has(event)&&d.status!=="paid"){
    console.info("Cakto paid event without paid status ignored; entitlement unchanged");
    return;
  }
  // Ignore non-entitlement events before touching Firebase.
  if(!MUTATING_EVENTS.has(event)){
    await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});
    return;
  }
  // Every event capable of changing Premium must identify one of the two
  // configured Timer Pro products, including refunds and subscription events.
  if(!plan){
    console.info("Cakto event for test or unconfigured product ignored; entitlement unchanged");
    await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});
    return;
  }
  const email=norm(d.customer.email),token=await firebaseToken(e);
  const intents=await findIntent(e,token,email);
  const found=Object.entries(intents||{}).find(([,v])=>norm(v?.email)===email);
  if(!found)throw new Error("No registered account matches the paid email");
  const uid=found[0];
  const path="entitlements/"+encodeURIComponent(uid),old=await db(e,token,path)||{};
  const value=transitionEntitlement(old,event,plan,Date.now(),d.id);
  if(!value){await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});return;}
  await db(e,token,path,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(value)});
  await e.EVENTS.put(key,"processed",{expirationTtl:34560000});
}
export {transitionEntitlement,isActive,hmacHex,constantTimeEqual,processOrder,isCaktoTestFixture,resolvePlan,addPlanPeriod};
export default {async fetch(req,env){
  const u=new URL(req.url);
  if(req.method==="GET"&&u.pathname==="/health")return json({service:env.TIMER_PRO_STAGING==="true"?"timer-pro-staging":"timer-pro",status:"ok"});
  if(req.method==="GET"&&u.pathname==="/firebase-check"){
    if(env.TIMER_PRO_STAGING!=="true"||!String(env.FIREBASE_DATABASE_URL||"").includes("timer-pro-testes-default-rtdb"))return json({error:"staging_only"},404);
    try{
      const token=await firebaseToken(env);
      const intents=await db(env,token,"checkoutIntents");
      const testRecordFound=Object.values(intents||{}).some(v=>norm(v?.email)==="staging.teste@example.com");
      return json({service:"timer-pro-staging",firebase:"connected",checkoutIntentsReadable:true,testRecordFound});
    }catch(err){
      console.error("Staging Firebase check failed:",String(err.message||err));
      return json({service:"timer-pro-staging",firebase:"error",checkoutIntentsReadable:false,testRecordFound:false},502);
    }
  }
  // Temporary staging-only entitlement write/restore test. Never available in production.
  const stagingTestPath = u.pathname;
  if(stagingTestPath==="/__staging-premium-write"||stagingTestPath==="/__staging-premium-restore"){
    if(req.method!=="POST")return json({error:"method_not_allowed"},405);
    if(env.TIMER_PRO_STAGING!=="true"||!String(env.FIREBASE_DATABASE_URL||"").includes("timer-pro-testes-default-rtdb")||String(env.FIREBASE_DATABASE_URL||"").includes("timer-do-palestrante-default-rtdb"))return json({error:"staging_only"},404);
    const supplied=req.headers.get("Authorization")||"";
    const expected="Bearer "+String(env.STAGING_TEST_TOKEN||"");
    if(!env.STAGING_TEST_TOKEN||!constantTimeEqual(supplied,expected))return json({error:"unauthorized",tokenConfigured:Boolean(env.STAGING_TEST_TOKEN),expectedLength:expected.length,suppliedLength:supplied.length},401);
    const backupKey="staging-premium-backup-v1";
    const uid="staging-test-user-001";
    try{
      const token=await firebaseToken(env);
      if(stagingTestPath==="/__staging-premium-write"){
        const existing=await env.EVENTS.get(backupKey);
        if(existing)return json({error:"test_already_started_or_restore_pending"},409);
        const previous=await db(env,token,"entitlements/"+uid);
        const backup={existed:previous!==null&&previous!==undefined,value:previous??null,createdAt:new Date().toISOString()};
        await env.EVENTS.put(backupKey,JSON.stringify(backup),{expirationTtl:604800});
        const premium={active:true,plan:"monthly",expiresAt:Date.now()+3600000,cancelAtPeriodEnd:false,billingStatus:"active",updatedAt:new Date().toISOString(),reason:"staging_write_test",lastOrderId:"staging-write-test-only"};
        await db(env,token,"entitlements/"+uid,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(premium)});
        return json({service:"timer-pro-staging",write:"success",targetUid:uid,plan:"monthly",expiresInMinutes:60,backupStored:true});
      }
      const raw=await env.EVENTS.get(backupKey);
      if(!raw)return json({error:"backup_not_found_or_expired"},404);
      const backup=JSON.parse(raw);
      if(backup.existed)await db(env,token,"entitlements/"+uid,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(backup.value)});
      else await db(env,token,"entitlements/"+uid,{method:"DELETE"});
      await env.EVENTS.delete(backupKey);
      return json({service:"timer-pro-staging",restore:"success",targetUid:uid,previousEntitlementRestored:backup.existed});
    }catch(err){
      console.error("Staging entitlement test failed:",String(err.message||err));
      return json({error:"staging_test_failed"},502);
    }
  }
  if(req.method!=="POST"||u.pathname!=="/webhooks/cakto")return json({error:"not_found"},404);
  if(env.TIMER_PRO_STAGING==="true"&&!String(env.FIREBASE_DATABASE_URL||"").includes("timer-pro-testes-default-rtdb"))return json({error:"staging_configuration_blocked"},503);
  try{
    const raw=await req.text(),ts=req.headers.get("X-Cakto-Timestamp")||"",sig=req.headers.get("X-Cakto-Signature")||"";
    const p=JSON.parse(raw);
    const items=Array.isArray(p.data)?p.data:[p.data];
    // Acknowledge only the exact public Cakto dashboard fixture before authentication.
    // This response is read-only: it never reaches processOrder or changes Premium.
    if(items.length>0&&items.every(isCaktoTestFixture)){
      console.info("Exact Cakto dashboard fixture acknowledged; entitlement unchanged");
      return json({received:true,testFixture:true});
    }
    const hasTimestamp=ts.length>0,hasSignature=sig.length>0;
    if(hasTimestamp!==hasSignature)return json({error:"invalid_signature"},401);
    if(hasTimestamp){
      if(!/^\d+$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300)return json({error:"stale_request"},401);
      const expected="v1="+await hmacHex(env.CAKTO_WEBHOOK_SECRET,ts+"."+raw);
      if(!constantTimeEqual(sig,expected))return json({error:"invalid_signature"},401);
      if(!constantTimeEqual(p.secret,env.CAKTO_WEBHOOK_SECRET))return json({error:"invalid_secret"},401);
    }else{
      // Compatibility fallback for Cakto deliveries that omit signature headers.
      if(!env.CAKTO_WEBHOOK_SECRET||!constantTimeEqual(p.secret,env.CAKTO_WEBHOOK_SECRET))return json({error:"invalid_secret"},401);
    }
    for(const d of items){
      if(isCaktoTestFixture(d)){console.info("Cakto test fixture received; entitlement unchanged");continue;}
      await processOrder(p.event,d,env);
    }
    return json({received:true});
  }catch(err){
    console.error("Timer Pro webhook processing failed:",String(err.message||err));
    return json({error:"processing_failed"},500);
  }
}};

