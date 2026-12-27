// Only the fixture's loopback TLS listener and synthetic OIDC server exist in
// this Docker network. The issuer host is resolved in Chromium without DNS.
const { chromium, request } = require("playwright");
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const { existsSync } = require("node:fs");
const host = "mcp.fixture.invalid";
const issuer = "https://" + host;
const redirect = "http://127.0.0.1:18765/callback";
const resource = issuer + "/mcp";
const check = "/api/mcp-oauth/check";
const email = "reader@example.invalid";

async function waitForProxy(client) {
  for (let i = 0; i < 60; ++i) {
    if ((await client.get("/healthz")).status() === 200) return;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.fail("Pomerium did not become ready");
}

async function exercise(client, browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  context.setDefaultTimeout(10000);
  await context.route("**/*", route => {
    const origin = new URL(route.request().url()).origin;
    return [issuer, "http://127.0.0.1:9080", new URL(redirect).origin].includes(origin)
      ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const forged = { "X-Forwarded-Email": "forged@example.invalid",
    "X-Forwarded-Client-Cert": "By=spiffe://fixture;Subject=\"emailAddress=forged@example.invalid\"" };
  for (const path of ["/api/auth/status", "/oauth2/auth", check]) {
    assert.equal((await client.get(path, { headers: forged })).status(), 401, path);
  }
  assert.equal((await page.goto(issuer + "/index.html")).status(), 200);
  assert.equal((await page.locator("body").textContent()).trim(), "Fixture UI");
  const identity = await page.evaluate(async headers =>
    (await fetch("/api/auth/status", { headers })).json(), forged);
  assert.equal(identity.mode, "oidc");
  assert.equal(identity.email, email);
  assert.equal(identity.valid, true);
  assert.equal(await page.evaluate(async path => (await fetch(path)).status, check), 200);
  const session = (await context.cookies(issuer)).find(c => c.name === "_pomerium");
  assert.ok(session?.secure && session.httpOnly);
  const reg = await client.post("/mcp-oauth/register", { data: {
    client_name: "Isolated MCP client", redirect_uris: ["http://127.0.0.1/callback"],
    token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"],
  }});
  assert.equal(reg.status(), 201, "Pomerium registration");
  const { client_id } = await reg.json();
  assert.match(client_id, /^[a-f0-9-]{36}$/);
  const verifier = randomBytes(32).toString("base64url");
  const auth = new URL(issuer + "/api/mcp-oauth/authorize");
  auth.search = new URLSearchParams({ client_id, resource, response_type: "code", scope: "mcp",
    redirect_uri: redirect, state: "client-state", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url") });
  const old = new URL(auth);
  old.searchParams.set("client_id", "mcp_client_old");
  assert.equal((await page.goto(old.href)).status(), 400);
  const token = form => client.post("/mcp-oauth/token", { form: { client_id, resource, ...form } });
  const bearer = access => ({ ...forged, Authorization: "Bearer " + access });
  const verify = async access => (await client.get(check, { headers: bearer(access) })).status();
  assert.equal(await verify("mcp_a_old"), 401);
  assert.equal((await client.get("/mcp-oauth/complete")).status(), 403);
  async function consent(allow) {
    assert.equal((await page.goto(auth.href)).status(), 200);
    await page.getByText("Isolated MCP client", { exact: true }).waitFor();
    const handle = await page.locator('input[name="request"]').inputValue();
    const csrf = (await context.cookies(issuer)).find(c => c.name === "__Host-mcp_oauth_csrf");
    assert.ok(csrf?.secure && csrf.httpOnly && csrf.sameSite === "Strict");
    const cookie = session.name + "=" + session.value + "; " + csrf.name + "=" + csrf.value;
    const post = origin => client.post(auth.pathname, { headers: { Cookie: cookie, Origin: origin },
      form: { request: handle, decision: "allow" }, maxRedirects: 0 });
    assert.equal((await post("https://foreign.invalid")).status(), 403);
    await page.getByRole("button", { name: allow ? "Allow connection" : "Cancel" }).click();
    await page.waitForURL(u => u.origin + u.pathname === redirect);
    assert.equal((await page.locator("body").textContent()).trim(), "Returned to client");
    const result = new URL(page.url()).searchParams;
    assert.equal(result.get("iss"), issuer);
    assert.equal(result.get("state"), "client-state");
    assert.equal(result.get("error"), allow ? null : "access_denied");
    assert.equal(result.has("code"), allow);
    assert.equal((await post(issuer)).status(), 403, "spent consent handle");
    return result.get("code");
  }
  await consent(false);
  async function grant() {
    const code = await consent(true);
    assert.ok(code && !code.startsWith("mcp_code_"));
    const form = { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect };
    assert.equal((await token({ ...form, code_verifier: "a".repeat(43) })).status(), 400);
    const result = await token(form);
    assert.equal(result.status(), 200, "PKCE exchange");
    assert.equal((await token(form)).status(), 400, "single-use code");
    const credentials = await result.json();
    assert.equal(credentials.expires_in, 900);
    assert.ok(!credentials.access_token.startsWith("mcp_a_") && !credentials.refresh_token.startsWith("mcp_r_"));
    assert.equal(await verify(credentials.access_token), 200);
    for (const path of ["/index.html", "/api/auth/status", auth.pathname]) {
      assert.equal((await client.get(path, { headers: bearer(credentials.access_token) })).status(), 401);
    }
    return credentials;
  }
  const first = await grant();
  console.log("READY for proxy restart");
  while (!existsSync("/restarted")) await new Promise(resolve => setTimeout(resolve, 250));
  await waitForProxy(client);
  assert.equal(await verify(first.access_token), 200, "access survived process replacement");
  assert.equal((await page.goto(issuer + "/index.html")).status(), 200);
  assert.equal((await context.cookies(issuer)).find(c => c.name === "_pomerium")?.value === session.value, true);
  assert.equal(await page.evaluate(async path => (await fetch(path)).status, check), 200);
  const refresh = { grant_type: "refresh_token", refresh_token: first.refresh_token };
  const rotated = await token(refresh);
  assert.equal(rotated.status(), 200);
  const next = await rotated.json();
  assert.ok(next.refresh_token !== first.refresh_token);
  assert.equal(await verify(first.access_token), 401);
  assert.equal(await verify(next.access_token), 200);
  assert.equal((await token(refresh)).status(), 400);
  assert.equal(await verify(next.access_token), 401, "refresh replay revokes family");
  const last = await grant();
  assert.equal((await client.post("/mcp-oauth/revoke", { form: { client_id, token: last.refresh_token } })).status(), 200);
  assert.equal(await verify(last.access_token), 401);
  await page.goto(issuer + "/.pomerium/sign_out");
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await page.waitForURL(u => u.pathname === "/.pomerium/signed_out");
  assert.equal(await page.evaluate(async path => (await fetch(path)).status, check), 401);
  console.log("PASS Pomerium login, restart, MCP consent, issuance, rotation, revocation and logout");
}

(async () => {
  const client = await request.newContext({ baseURL: "https://127.0.0.1",
    extraHTTPHeaders: { Host: host, Accept: "application/json" }, ignoreHTTPSErrors: true });
  await waitForProxy(client);
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP " + host + " 127.0.0.1"] });
  try { await exercise(client, browser); }
  finally { await client.dispose(); await browser.close(); }
})().catch(error => {
  // Never print authorization URLs or credentials, even for a fixture.
  console.error(error.name, error.stack.split("\n").filter(line => line.includes("at ") && line.includes("browser.cjs")).join("\n"));
  process.exitCode = 1;
});
