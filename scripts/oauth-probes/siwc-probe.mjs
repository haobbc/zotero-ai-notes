/* global fetch, console, process, URL, URLSearchParams, Buffer, setTimeout */
// Dev-only probe, run with Node 20+: node scripts/oauth-probes/siwc-probe.mjs
// Probe: OpenAI "Sign in with ChatGPT" (open-source plan usage) via loopback + PKCE.
// Tokens stay in memory. Only the non-secret issued client_id + host id are saved.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";

const STATE_FILE = new URL("./siwc-host.json", import.meta.url);
const AUTH = "https://auth.openai.com/api/accounts/authorize";
const TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
const RESOURCE = "https://api.openai.com/v1";
const SCOPE =
  "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const PORT = Number(process.env.SIWC_PORT) || 1455;
const REDIRECT = `http://127.0.0.1:${PORT}/auth/callback`;

const saved = fs.existsSync(STATE_FILE)
  ? JSON.parse(fs.readFileSync(STATE_FILE))
  : {};
const hostId = saved.hostId || `urn:uuid:${crypto.randomUUID()}`;
const b64u = (b) => Buffer.from(b).toString("base64url");
const verifier = b64u(crypto.randomBytes(32));
const challenge = b64u(crypto.createHash("sha256").update(verifier).digest());
const state = b64u(crypto.randomBytes(16));
const nonce = b64u(crypto.randomBytes(16));

const p = new URLSearchParams({
  client_id: saved.clientId || "dynamic_agent_client",
  ext_agent_host_id: hostId,
  response_type: "code",
  redirect_uri: REDIRECT,
  scope: SCOPE,
  resource: RESOURCE,
  state,
  nonce,
  code_challenge_method: "S256",
  code_challenge: challenge,
});
if (!saved.clientId) p.set("agent_name_hint", "Zotero AI Notes");

const cb = await new Promise((resolve, reject) => {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, REDIRECT);
    if (u.pathname !== "/auth/callback") {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, { "Content-Type": "text/plain" })
      .end("Done, you can close this tab.");
    srv.close();
    resolve(u.searchParams);
  });
  srv.listen(PORT, "127.0.0.1", () =>
    console.log(`\n>>> OPEN: ${AUTH}?${p}\n`),
  );
  setTimeout(() => {
    srv.close();
    reject(new Error("timeout"));
  }, 30 * 60_000);
});

console.log(
  "callback params:",
  [...cb.keys()].join(","),
  "| scope:",
  cb.get("scope"),
  "| error:",
  cb.get("error"),
);
if (cb.get("state") !== state) throw new Error("state mismatch");
if (!cb.get("code")) process.exit(1);
const clientId = saved.clientId || cb.get("client_id");
console.log("issued client_id prefix:", clientId?.slice(0, 7));
fs.writeFileSync(STATE_FILE, JSON.stringify({ clientId, hostId }));

const tr = await fetch(TOKEN, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code: cb.get("code"),
    redirect_uri: REDIRECT,
    client_id: clientId,
    code_verifier: verifier,
    resource: RESOURCE,
  }),
});
const tok = await tr.json();
if (!tr.ok) {
  console.log("token error", tr.status, tok);
  process.exit(1);
}
console.log(
  "token ok; fields:",
  Object.keys(tok).join(","),
  "| expires_in:",
  tok.expires_in,
  "| scope:",
  tok.scope,
);

const auth = {
  Authorization: `Bearer ${tok.access_token}`,
  "Content-Type": "application/json",
};
const show = async (label, r) =>
  console.log(`\n[${label}] ${r.status}\n${(await r.text()).slice(0, 900)}`);

const m = await fetch(`${RESOURCE}/models`, { headers: auth });
const mt = await m.text();
console.log(`\n[models] ${m.status}`);
let model = process.argv[2];
try {
  const j = JSON.parse(mt);
  const arr = j.models || j.data || [];
  console.log(
    arr
      .map((x) => `${x.slug || x.id}${x.visibility ? `(${x.visibility})` : ""}`)
      .join(", "),
  );
  model ||=
    (arr.find((x) => x.visibility === "list") || arr[0])?.slug || arr[0]?.id;
} catch {
  console.log(mt.slice(0, 500));
}
console.log("using model:", model);

const body = (extra) =>
  JSON.stringify({
    model,
    store: false,
    stream: true,
    instructions: "Reply only with JSON.",
    // The plan-usage endpoint rejects a bare string: "Input must be a list".
    input: [
      {
        role: "user",
        content: [{ type: "input_text", text: 'Return the JSON {"ok":true}' }],
      },
    ],
    ...extra,
  });
// Summarise an SSE stream: event types seen, assembled output text, any error.
const showStream = async (label, r) => {
  const raw = await r.text();
  if (!r.ok) {
    console.log(`\n[${label}] ${r.status}\n${raw.slice(0, 900)}`);
    return;
  }
  const types = {};
  let text = "";
  let err = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    try {
      const ev = JSON.parse(line.slice(5));
      types[ev.type] = (types[ev.type] || 0) + 1;
      if (ev.type === "response.output_text.delta") text += ev.delta;
      if (ev.type === "error" || ev.type === "response.failed")
        err = JSON.stringify(ev).slice(0, 500);
    } catch {
      /* [DONE] or keep-alive */
    }
  }
  console.log(
    `\n[${label}] ${r.status}\nevents: ${JSON.stringify(types)}\ntext: ${text.slice(0, 500)}${err ? `\nerror: ${err}` : ""}`,
  );
};
await showStream(
  "responses+json_object",
  await fetch(`${RESOURCE}/responses`, {
    method: "POST",
    headers: auth,
    body: body({ text: { format: { type: "json_object" } } }),
  }),
);
await showStream(
  "responses+temperature",
  await fetch(`${RESOURCE}/responses`, {
    method: "POST",
    headers: auth,
    body: body({ temperature: 0.2 }),
  }),
);
await showStream(
  "responses plain",
  await fetch(`${RESOURCE}/responses`, {
    method: "POST",
    headers: auth,
    body: body({}),
  }),
);
await showStream(
  "responses+json_schema",
  await fetch(`${RESOURCE}/responses`, {
    method: "POST",
    headers: auth,
    body: body({
      text: {
        format: {
          type: "json_schema",
          name: "probe",
          strict: true,
          schema: {
            type: "object",
            properties: { ok: { type: "boolean" } },
            required: ["ok"],
            additionalProperties: false,
          },
        },
      },
    }),
  }),
);
await show(
  "chat/completions",
  await fetch(`${RESOURCE}/chat/completions`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: 'Return {"ok":true}' }],
    }),
  }),
);

const rr = await fetch(TOKEN, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tok.refresh_token,
    client_id: clientId,
    resource: RESOURCE,
  }),
});
console.log(
  `\n[refresh] ${rr.status}`,
  rr.ok ? "ok" : (await rr.text()).slice(0, 300),
);
