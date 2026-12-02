/* global fetch, console, process, URLSearchParams, setTimeout */
// Dev-only probe, run with Node 20+: node scripts/oauth-probes/xai-probe.mjs
// Probe: xAI SuperGrok device-code login, then test /models, /responses, /chat/completions.
// Token is kept in memory only (never written to disk or printed).
const CLIENT_ID = "b1a00492-073a-47ea-816f-4c329264a828";
const SCOPE = "openid profile email offline_access grok-cli:access api:access";
const API = "https://api.x.ai/v1";
const form = (o) => new URLSearchParams(o).toString();
const H = {
  "Content-Type": "application/x-www-form-urlencoded",
  Accept: "application/json",
};

const disc = await (
  await fetch("https://auth.x.ai/.well-known/openid-configuration")
).json();
const tokenUrl = disc.token_endpoint;
console.log(
  "device endpoint in discovery:",
  disc.device_authorization_endpoint,
  "| token:",
  tokenUrl,
);

const dres = await fetch("https://auth.x.ai/oauth2/device/code", {
  method: "POST",
  headers: H,
  body: form({ client_id: CLIENT_ID, scope: SCOPE }),
});
const d = await dres.json();
if (!dres.ok) {
  console.log("device code failed", dres.status, d);
  process.exit(1);
}
console.log(
  `\n>>> OPEN: ${d.verification_uri_complete || d.verification_uri}\n>>> CODE: ${d.user_code}\n`,
);

let tok,
  interval = (d.interval || 5) * 1000;
const deadline = Date.now() + (d.expires_in || 600) * 1000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, interval));
  const r = await fetch(tokenUrl, {
    method: "POST",
    headers: H,
    body: form({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: d.device_code,
      client_id: CLIENT_ID,
    }),
  });
  const j = await r.json();
  if (r.ok && j.access_token) {
    tok = j;
    break;
  }
  if (j.error === "slow_down") interval += 5000;
  else if (j.error !== "authorization_pending") {
    console.log("token error", r.status, j);
    process.exit(1);
  }
}
if (!tok) {
  console.log("timed out");
  process.exit(1);
}
console.log(
  "token ok; fields:",
  Object.keys(tok).join(","),
  "| expires_in:",
  tok.expires_in,
);

const auth = {
  Authorization: `Bearer ${tok.access_token}`,
  "Content-Type": "application/json",
};
const show = async (label, r) => {
  const t = await r.text();
  console.log(`\n[${label}] ${r.status}\n${t.slice(0, 600)}`);
};

const m = await fetch(`${API}/models`, { headers: auth });
const mt = await m.text();
console.log(`\n[models] ${m.status}`);
try {
  console.log(
    JSON.parse(mt)
      .data.map((x) => x.id)
      .join(", "),
  );
} catch {
  console.log(mt.slice(0, 400));
}

const model = process.argv[2] || "grok-4.3";
await show(
  "responses",
  await fetch(`${API}/responses`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      model,
      instructions: "Reply in JSON.",
      input: 'Return {"ok":true}',
      text: { format: { type: "json_object" } },
    }),
  }),
);
await show(
  "chat/completions",
  await fetch(`${API}/chat/completions`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: 'Return {"ok":true} as JSON' }],
      response_format: { type: "json_object" },
    }),
  }),
);

const rr = await fetch(tokenUrl, {
  method: "POST",
  headers: H,
  body: form({
    grant_type: "refresh_token",
    refresh_token: tok.refresh_token,
    client_id: CLIENT_ID,
  }),
});
console.log(
  `\n[refresh] ${rr.status}`,
  rr.ok ? "ok" : (await rr.text()).slice(0, 300),
);
