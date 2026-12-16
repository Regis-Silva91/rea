const SESSION_COOKIE = "timer_pro_session";
const SESSION_TTL_SECONDS = 600;
let adminTokenCache = { token: "", expiresAt: 0 };

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
const decodeBase64url = (value) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
};
const noStoreHeaders = (headers) => {
  const out = new Headers(headers);
  out.set("cache-control", "private, no-store, no-cache, max-age=0");
  out.set("pragma", "no-cache");
  out.set("x-content-type-options", "nosniff");
  out.set("referrer-policy", "same-origin");
  return out;
};
function cookieValue(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function createSessionCookie(uid, secret, now = Date.now()) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ uid, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS })));
  const signature = base64url(await hmac(secret, payload));
  return payload + "." + signature;
}
async function verifySessionCookie(value, secret, now = Date.now()) {
  if (!value || !secret) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  try {
    const expected = await hmac(secret, parts[0]);
    const supplied = decodeBase64url(parts[1]);
    if (expected.length !== supplied.length) return null;
    let mismatch = 0;
    for (let i = 0; i < expected.length; i++) mismatch |= expected[i] ^ supplied[i];
    if (mismatch !== 0) return null;
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64url(parts[0])));
    if (typeof payload.uid !== "string" || !payload.uid || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
function privateKeyBytes(value) {
  const pem = String(value || "").trim().replace(/^["']|["']$/g, "").replaceAll("\\n", "\n");
  const body = pem.replaceAll("-----BEGIN PRIVATE KEY-----", "").replaceAll("-----END PRIVATE KEY-----", "")
    .replaceAll("\r", "").replaceAll("\n", "").replaceAll(" ", "").replaceAll("\t", "");
  if (!body || !/^[A-Za-z0-9+/]*={0,2}$/.test(body)) throw new Error("Firebase service-account key is not valid PKCS8 PEM");
  return Uint8Array.from(atob(body), c => c.charCodeAt(0));
}
async function getAdminAccessToken(env) {
  if (adminTokenCache.token && adminTokenCache.expiresAt > Date.now() + 60000) return adminTokenCache.token;
  if (!env.FIREBASE_SERVICE_ACCOUNT_EMAIL || !env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY) throw new Error("Firebase service account is not configured");
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = base64url(new TextEncoder().encode(JSON.stringify({
    iss: env.FIREBASE_SERVICE_ACCOUNT_EMAIL,
    scope: "https://www.googleapis.com/auth/firebase.database",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  })));
  const input = header + "." + claim;
  const key = await crypto.subtle.importKey("pkcs8", privateKeyBytes(env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input));
  const assertion = input + "." + base64url(signature);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!response.ok) throw new Error("Firebase service-account authorization failed");
  const result = await response.json();
  if (!result.access_token) throw new Error("Firebase did not return an admin access token");
  adminTokenCache = { token: result.access_token, expiresAt: Date.now() + Math.max(60, Number(result.expires_in) || 3600) * 1000 };
  return result.access_token;
}
async function verifyFirebaseIdToken(idToken, env) {
  if (!env.FIREBASE_WEB_API_KEY) throw new Error("Firebase Web API key is not configured");
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_WEB_API_KEY), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  if (!response.ok) return null;
  const result = await response.json();
  const user = result.users?.[0];
  if (!user?.localId || user.emailVerified !== true) return null;
  return { uid: user.localId, email: user.email || "" };
}
async function readEntitlement(uid, env) {
  if (!env.FIREBASE_DATABASE_URL) throw new Error("Firebase database URL is not configured");
  const token = await getAdminAccessToken(env);
  let databaseUrl = env.FIREBASE_DATABASE_URL;
  while (databaseUrl.endsWith("/")) databaseUrl = databaseUrl.slice(0, -1);
  const url = databaseUrl + "/entitlements/" + encodeURIComponent(uid) + ".json?access_token=" + encodeURIComponent(token);
  const response = await fetch(url, { headers: { "cache-control": "no-store" } });
  if (!response.ok) throw new Error("Firebase entitlement lookup failed: " + response.status);
  return response.json();
}
async function hasPremium(uid, env, now = Date.now()) {
  const value = await readEntitlement(uid, env);
  return !!(value && value.active === true && Number.isFinite(Number(value.expiresAt)) && Number(value.expiresAt) > now);
}
async function serveAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = noStoreHeaders(response.headers);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function unauthenticated(request) {
  if (request.mode === "navigate") return Response.redirect(new URL("/conta.html", request.url), 302);
  return json({ error: "authentication_required", message: "Entre na sua conta para acessar o Timer Pro." }, 401);
}
function forbidden(request) {
  if (request.mode === "navigate") return Response.redirect(new URL("/conta.html?access=inactive", request.url), 302);
  return json({ error: "premium_required", message: "É necessária uma assinatura Premium ativa." }, 403);
}
async function createSession(request, env) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) return json({ error: "invalid_origin" }, 403);
  const authorization = request.headers.get("authorization") || "";
  const separator = authorization.indexOf(" ");
  if (separator < 1 || authorization.slice(0, separator).toLowerCase() !== "bearer") return json({ error: "missing_firebase_token" }, 401);
  const idToken = authorization.slice(separator + 1).trim();
  if (!idToken) return json({ error: "missing_firebase_token" }, 401);
  try {
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error("Session signing secret is missing or too short");
    const user = await verifyFirebaseIdToken(idToken, env);
    if (!user) return json({ error: "invalid_or_unverified_account" }, 401);
    if (!(await hasPremium(user.uid, env))) return json({ error: "premium_required" }, 403);
    const cookie = await createSessionCookie(user.uid, env.SESSION_SECRET);
    return json({ ok: true, expiresIn: SESSION_TTL_SECONDS }, 200, {
      "set-cookie": SESSION_COOKIE + "=" + cookie + "; Path=/; Max-Age=" + SESSION_TTL_SECONDS + "; HttpOnly; Secure; SameSite=Strict"
    });
  } catch (error) {
    console.error("Session creation failed:", String(error.message || error));
    return json({ error: "session_validation_failed" }, 503);
  }
}
export { createSessionCookie, verifySessionCookie, verifyFirebaseIdToken, hasPremium };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ service: "timer-pro-edge-staging", status: "ok" });
    if (request.method === "GET" && url.pathname === "/public-config") {
      const required = ["FIREBASE_WEB_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_DATABASE_URL", "FIREBASE_PROJECT_ID", "FIREBASE_APP_ID"];
      if (required.some(key => !env[key])) return json({ error: "firebase_public_config_incomplete" }, 503);
      return json({
        apiKey: env.FIREBASE_WEB_API_KEY,
        authDomain: env.FIREBASE_AUTH_DOMAIN,
        databaseURL: env.FIREBASE_DATABASE_URL,
        projectId: env.FIREBASE_PROJECT_ID,
        storageBucket: env.FIREBASE_STORAGE_BUCKET || "",
        messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || "",
        appId: env.FIREBASE_APP_ID
      });
    }
    if (request.method === "GET" && url.pathname === "/conta.html") return serveAsset(request, env);
    if (request.method === "POST" && url.pathname === "/session") return createSession(request, env);
    if (request.method === "GET" && url.pathname === "/session/validate") {
      const session = await verifySessionCookie(cookieValue(request, SESSION_COOKIE), env.SESSION_SECRET);
      if (!session) return json({ error: "authentication_required" }, 401);
      try {
        if (!(await hasPremium(session.uid, env))) return json({ error: "premium_required" }, 403);
        return json({ ok: true });
      } catch (error) {
        console.error("Session revalidation failed:", String(error.message || error));
        return json({ error: "premium_validation_unavailable" }, 503);
      }
    }
    if (request.method === "POST" && url.pathname === "/logout") {
      return json({ ok: true }, 200, { "set-cookie": SESSION_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict" });
    }
    if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405);
    const session = await verifySessionCookie(cookieValue(request, SESSION_COOKIE), env.SESSION_SECRET);
    if (!session) return unauthenticated(request);
    try {
      if (!(await hasPremium(session.uid, env))) return forbidden(request);
    } catch (error) {
      console.error("Premium check failed:", String(error.message || error));
      return json({ error: "premium_validation_unavailable" }, 503);
    }
    return serveAsset(request, env);
  }
};
