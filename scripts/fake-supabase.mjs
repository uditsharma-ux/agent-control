// LOCAL TEST HARNESS, not Supabase. It stands where a Supabase project would so the real sign-in and
// database paths can be exercised: /rest/v1 is forwarded to a real PostgREST, /auth/v1 is a tiny stand-in.
import { createHmac } from "node:crypto";
import { createServer, request } from "node:http";

const SECRET = process.env.JWT_SECRET, REST = Number(process.env.REST_PORT || 5434), PORT = Number(process.env.PORT || 5435);
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export const sign = (claims) => {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
};
const USERS = JSON.parse(process.env.TEST_USERS || "{}"); // email -> uuid; password is "test-password"
const user = (id, email) => ({ id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date(0).toISOString() });
const verify = (token = "") => {
  const [h, p, s] = token.split(".");
  if (!s || createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url") !== s) return null;
  const c = JSON.parse(Buffer.from(p, "base64url"));
  return c.exp * 1000 > Date.now() ? c : null;
};

createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body ? JSON.stringify(body) : ""); };
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/rest/v1/")) {
    const headers = { ...req.headers, host: `127.0.0.1:${REST}` };
    delete headers.apikey;
    const up = request({ port: REST, host: "127.0.0.1", path: req.url.slice("/rest/v1".length), method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("error", () => send(502, { message: "PostgREST is not running" }));
    return void req.pipe(up);
  }
  let raw = ""; for await (const c of req) raw += c;
  if (url.pathname === "/auth/v1/token") {
    const { email, password } = JSON.parse(raw || "{}");
    if (!USERS[email] || password !== "test-password") return send(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return send(200, { access_token: sign({ sub: USERS[email], email, role: "authenticated", aud: "authenticated", exp }), token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user: user(USERS[email], email) });
  }
  const claims = verify(req.headers.authorization?.slice(7));
  if (url.pathname === "/auth/v1/user") return claims ? send(200, user(claims.sub, claims.email)) : send(401, { message: "invalid token" });
  if (url.pathname === "/auth/v1/logout") return send(204);
  send(404, { message: "not found" });
}).listen(PORT, () => console.log(`test harness on ${PORT}`));
