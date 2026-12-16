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
const isCaktoTestFixture=d=>d?.product?.id==="cd287b31-d4b7-4e94-858a-96e05ce2f4a2";
const isActive=(v,now=Date.now())=>!!(v&&v.active===true&&Number(v.expiresAt)>now);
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
    // A new purchase starts now when the previous entitlement is inactive (e.g. refunded).
    const start=hasPaidAccess?Math.max(now,expiresAt):now;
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
async function readEntitlementWithEtag(e,t,path){
  const url=e.FIREBASE_DATABASE_URL.replace(/\/+$/,"")+"/"+path+".json?access_token="+encodeURIComponent(t);
  const r=await fetch(url,{headers:{"X-Firebase-ETag":"true"}});
  if(!r.ok)throw Error("Firebase entitlement read failed: "+r.status);
  const etag=r.headers.get("ETag");
  if(!etag)throw Error("Firebase did not return an ETag; refusing a non-atomic entitlement update");
  return {value:await r.json(),etag,url};
}
async function sha256Key(value){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function processOrder(event,d,e){
  if(!d||!d.id||!d.customer?.email)throw Error("Cakto event is missing order ID or customer email");
  const key=String(d.id)+":"+event;
  if(await e.EVENTS.get(key))return;
  const plan=resolvePlan(d.product?.id,e);
  if(PAID_EVENTS.has(event)&&d.status!=="paid"){
    console.info("Cakto paid event without paid status ignored; entitlement unchanged");
    return;
  }
  if(!MUTATING_EVENTS.has(event)){
    await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});
    return;
  }
  if(!plan){
    console.info("Cakto event for test or unconfigured product ignored; entitlement unchanged");
    await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});
    return;
  }
  const email=norm(d.customer.email),token=await firebaseToken(e);
  const intents=await findIntent(e,token,email);
  const matches=Object.entries(intents||{}).filter(([,v])=>norm(v?.email)===email);
  if(matches.length===0)throw new Error("No registered account matches the paid email");
  if(matches.length!==1)throw new Error("More than one Firebase account matches the paid email; refusing ambiguous entitlement grant");
  const uid=matches[0][0];
  const path="entitlements/"+encodeURIComponent(uid);
  const orderKey=await sha256Key(String(d.id));
  const eventKey=await sha256Key(String(d.id)+":"+event);
  // Firebase ETag + If-Match makes the entitlement transition compare-and-swap:
  // concurrent webhook deliveries cannot both extend the same paid order.
  for(let attempt=0;attempt<6;attempt++){
    const current=await readEntitlementWithEtag(e,token,path);
    const old=current.value||{};
    const paidOrders=old.processedPaidOrders||{};
    const eventReceipts=old.processedCaktoEvents||{};
    if(PAID_EVENTS.has(event)&&paidOrders[orderKey]){
      await e.EVENTS.put(key,"processed",{expirationTtl:34560000});
      return;
    }
    if(eventReceipts[eventKey]){
      await e.EVENTS.put(key,"processed",{expirationTtl:34560000});
      return;
    }
    const value=transitionEntitlement(old,event,plan,Date.now(),d.id);
    if(!value){
      await e.EVENTS.put(key,"ignored",{expirationTtl:34560000});
      return;
    }
    value.processedCaktoEvents={...eventReceipts,[eventKey]:Date.now()};
    if(PAID_EVENTS.has(event))value.processedPaidOrders={...paidOrders,[orderKey]:Date.now()};
    const response=await fetch(current.url,{
      method:"PUT",
      headers:{"content-type":"application/json","if-match":current.etag},
      body:JSON.stringify(value)
    });
    if(response.status===412)continue;
    if(!response.ok)throw Error("Firebase conditional entitlement write failed: "+response.status);
    await e.EVENTS.put(key,"processed",{expirationTtl:34560000});
    return;
  }
  throw new Error("Firebase entitlement changed repeatedly; webhook must be retried");
}
export {transitionEntitlement,isActive,hmacHex,constantTimeEqual,processOrder,isCaktoTestFixture,resolvePlan,addPlanPeriod};
export default {async fetch(req,env){
  const u=new URL(req.url);
  if(req.method==="GET"&&u.pathname==="/health")return json({service:"timer-pro",status:"ok"});
  if(req.method!=="POST"||u.pathname!=="/webhooks/cakto")return json({error:"not_found"},404);
  try{
    const raw=await req.text(),ts=req.headers.get("X-Cakto-Timestamp")||"",sig=req.headers.get("X-Cakto-Signature")||"";
    if(!/^\d+$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300)return json({error:"stale_request"},401);
    const expected="v1="+await hmacHex(env.CAKTO_WEBHOOK_SECRET,ts+"."+raw);
    if(!constantTimeEqual(sig,expected))return json({error:"invalid_signature"},401);
    const p=JSON.parse(raw);
    if(p.secret!==env.CAKTO_WEBHOOK_SECRET)return json({error:"invalid_secret"},401);
    const items=Array.isArray(p.data)?p.data:[p.data];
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
