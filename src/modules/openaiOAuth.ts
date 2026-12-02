/**
 * ChatGPT subscription login, using OpenAI's official "Sign in with ChatGPT"
 * flow for open-source apps (authorization code + PKCE on a loopback redirect).
 * Docs: https://developers.openai.com/siwc/token-sharing-open-source
 *
 * The first sign-in uses the shared `dynamic_agent_client` id; OpenAI then
 * issues this installation its own `oaiapp_...` client id in the callback,
 * which is stored and reused. There is no device-code flow.
 */

import { getPref, setPref, clearPref } from "../utils/prefs";

const AUTHORIZE_URL = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
export const CHATGPT_RESOURCE = "https://api.openai.com/v1";
export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";
const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
const AGENT_NAME = "Zotero AI Notes";
const SCOPE =
  "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const CALLBACK_PATH = "/auth/callback";
/** Refresh this many seconds before the access token expires. */
const REFRESH_SKEW_SECONDS = 300;
/** Give up waiting for the browser after this long. */
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

type PrefKey = Parameters<typeof getPref>[0];
const K = {
  access: "chatgptOAuthAccessToken" as PrefKey,
  refresh: "chatgptOAuthRefreshToken" as PrefKey,
  expires: "chatgptOAuthExpiresAt" as PrefKey,
  email: "chatgptOAuthEmail" as PrefKey,
  clientId: "chatgptOAuthClientId" as PrefKey,
  hostId: "chatgptOAuthHostId" as PrefKey,
};
/** Cleared on logout. The issued client id and host id identify this install and are kept. */
const SESSION_KEYS = [K.access, K.refresh, K.expires, K.email];

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
}

const FORM_HEADERS = {
  "Content-Type": "application/x-www-form-urlencoded",
  Accept: "application/json",
};

function readPref(key: PrefKey): string {
  try {
    const v = getPref(key) as unknown;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function writePref(key: PrefKey, value: string) {
  setPref(key, value as never);
}

function getCrypto(): Crypto {
  // The bootstrap sandbox may not expose `crypto`; the main window always does.
  const win = Zotero.getMainWindow() as unknown as { crypto?: Crypto } | null;
  const c = win?.crypto ?? (globalThis as { crypto?: Crypto }).crypto;
  if (!c) throw new Error("Web Crypto is unavailable");
  return c;
}

function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  getCrypto().getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Base64Url(text: string): Promise<string> {
  const digest = await getCrypto().subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return base64Url(new Uint8Array(digest));
}

/** Stable per-install id that OpenAI ties the issued client id to. */
function getHostId(): string {
  let id = readPref(K.hostId);
  if (!id) {
    const uuid = Services.uuid.generateUUID().toString().replace(/[{}]/g, "");
    id = `urn:uuid:${uuid}`;
    writePref(K.hostId, id);
  }
  return id;
}

function decodeJwtClaim(jwt: string, claim: string): string {
  try {
    const part = jwt.split(".")[1];
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      Array.from(atob(b64))
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(""),
    );
    const v = (JSON.parse(json) as Record<string, unknown>)[claim];
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function saveTokens(tok: TokenResponse) {
  writePref(K.access, tok.access_token);
  if (tok.refresh_token) writePref(K.refresh, tok.refresh_token);
  const expiresAt =
    Math.floor(Date.now() / 1000) + (tok.expires_in ?? 3600) - 1;
  writePref(K.expires, String(expiresAt));
  const email = tok.id_token ? decodeJwtClaim(tok.id_token, "email") : "";
  if (email) writePref(K.email, email);
}

interface CallbackListener {
  port: number;
  /** Resolves with the query parameters of the first /auth/callback request. */
  result: Promise<URLSearchParams>;
  close: () => void;
}

/**
 * Listen on a free 127.0.0.1 port for the OAuth redirect. The probe confirmed
 * OpenAI accepts any loopback port, so we let the OS choose one (1455 is
 * commonly taken by Codex CLI).
 */
/** Components.classes is not indexable by contract id in zotero-types. */
function createInstance<T>(contractId: string, iface: unknown): T {
  const classes = Components.classes as unknown as Record<
    string,
    { createInstance(iface: unknown): T }
  >;
  return classes[contractId].createInstance(iface);
}

function parseCallbackUrl(target: string): URL | null {
  try {
    return new URL(target, "http://127.0.0.1");
  } catch {
    return null;
  }
}

function listenForCallback(): CallbackListener {
  const Ci = Components.interfaces;
  const socket = createInstance<nsIServerSocket>(
    "@mozilla.org/network/server-socket;1",
    Ci.nsIServerSocket,
  );
  // port -1 = any free port, loopbackOnly = true, default backlog
  socket.init(-1, true, -1);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      socket.close();
    } catch {
      // already closed
    }
  };

  const result = new Promise<URLSearchParams>((resolve) => {
    socket.asyncListen({
      onSocketAccepted(_server: unknown, transport: nsISocketTransport) {
        const input = transport.openInputStream(0, 0, 0).QueryInterface!(
          Ci.nsIAsyncInputStream,
        );
        // 1 = nsITransport.OPEN_BLOCKING: the reply is tiny, write it in one go
        const output = transport.openOutputStream(1, 0, 0);
        const reader = createInstance<nsIScriptableInputStream>(
          "@mozilla.org/scriptableinputstream;1",
          Ci.nsIScriptableInputStream,
        );
        reader.init(input);
        let request = "";

        const respond = (status: string, body: string) => {
          const bytes = new TextEncoder().encode(body).length;
          const message =
            `HTTP/1.1 ${status}\r\n` +
            "Content-Type: text/html; charset=utf-8\r\n" +
            `Content-Length: ${bytes}\r\n` +
            "Connection: close\r\n\r\n" +
            body;
          try {
            // nsIOutputStream.write takes a byte string
            const raw = unescape(encodeURIComponent(message));
            output.write(raw, raw.length);
          } catch (e) {
            ztoolkit.log(`ChatGPT login: failed to answer browser: ${e}`);
          }
          try {
            output.close();
            input.close();
          } catch {
            // ignore
          }
        };

        const onReady = {
          onInputStreamReady(stream: nsIAsyncInputStream) {
            try {
              const available = stream.available();
              if (available > 0) request += reader.read(available);
            } catch {
              return; // connection closed before a full request line
            }
            const lineEnd = request.indexOf("\r\n");
            if (lineEnd === -1 && request.length < 16384) {
              stream.asyncWait(onReady, 0, 0, Services.tm.mainThread);
              return;
            }
            // "GET /auth/callback?code=...&state=... HTTP/1.1"
            const target = request.slice(0, lineEnd).split(" ")[1] ?? "";
            const url = parseCallbackUrl(target);
            if (!url || url.pathname !== CALLBACK_PATH) {
              respond("404 Not Found", "Not found");
              return;
            }
            const ok = url.searchParams.has("code");
            respond(
              "200 OK",
              `<!doctype html><meta charset="utf-8"><title>${AGENT_NAME}</title>` +
                `<body style="font-family:sans-serif;margin:3em">` +
                (ok
                  ? "<h2>Signed in</h2><p>You can close this tab and return to Zotero.</p>"
                  : "<h2>Sign-in failed</h2><p>Return to Zotero for details.</p>") +
                "</body>",
            );
            close();
            resolve(url.searchParams);
          },
        };
        input.asyncWait(onReady, 0, 0, Services.tm.mainThread);
      },
      onStopListening() {
        // nothing to do
      },
    });
  });

  return { port: socket.port, result, close };
}

/**
 * Run the whole sign-in: open the browser, wait for the redirect, exchange the
 * code and store the tokens. Rejects on cancel, timeout or any OAuth error.
 */
export async function loginChatGPT(
  isCancelled: () => boolean = () => false,
): Promise<void> {
  const verifier = randomToken(32);
  const challenge = await sha256Base64Url(verifier);
  const state = randomToken(16);
  const savedClientId = readPref(K.clientId);

  const listener = listenForCallback();
  const redirectUri = `http://127.0.0.1:${listener.port}${CALLBACK_PATH}`;
  try {
    const params = new URLSearchParams({
      client_id: savedClientId || DYNAMIC_CLIENT_ID,
      ext_agent_host_id: getHostId(),
      response_type: "code",
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: CHATGPT_RESOURCE,
      state,
      nonce: randomToken(16),
      code_challenge_method: "S256",
      code_challenge: challenge,
    });
    if (!savedClientId) params.set("agent_name_hint", AGENT_NAME);
    Zotero.launchURL(`${AUTHORIZE_URL}?${params}`);

    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    let callback: URLSearchParams | null = null;
    listener.result.then((p) => {
      callback = p;
    });
    while (!callback) {
      if (isCancelled()) throw new Error("Login cancelled");
      if (Date.now() > deadline) throw new Error("ChatGPT login timed out");
      await Zotero.Promise.delay(300);
    }
    const cb = callback as URLSearchParams;

    const error = cb.get("error");
    if (error) {
      throw new Error(cb.get("error_description") || error);
    }
    const code = cb.get("code");
    if (!code || cb.get("state") !== state) {
      throw new Error("Invalid response from OpenAI (state mismatch)");
    }
    // Only the first sign-in returns the issued client id.
    const clientId = savedClientId || cb.get("client_id") || "";
    if (!clientId) throw new Error("OpenAI did not issue a client id");

    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: FORM_HEADERS,
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource: CHATGPT_RESOURCE,
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `Token exchange failed: ${res.status} ${text.slice(0, 200)}`,
      );
    }
    writePref(K.clientId, clientId);
    saveTokens((await res.json()) as unknown as TokenResponse);
  } finally {
    listener.close();
  }
}

/** Shared by concurrent callers so a rotating refresh token is used only once. */
let refreshInFlight: Promise<void> | null = null;

async function refreshTokens(): Promise<void> {
  const refreshToken = readPref(K.refresh);
  const clientId = readPref(K.clientId);
  if (!refreshToken || !clientId) throw new Error("Not logged in to ChatGPT");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      resource: CHATGPT_RESOURCE,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `ChatGPT session expired, please log in again (${res.status}: ${text.slice(0, 200)})`,
    );
  }
  saveTokens((await res.json()) as unknown as TokenResponse);
}

/** Return a valid access token, refreshing it if it is about to expire. */
export async function getChatGPTAccessToken(): Promise<string> {
  if (!readPref(K.refresh) && !readPref(K.access)) {
    throw new Error("Not logged in to ChatGPT");
  }
  const expiresAt = Number(readPref(K.expires)) || 0;
  if (expiresAt - REFRESH_SKEW_SECONDS <= Math.floor(Date.now() / 1000)) {
    refreshInFlight ??= refreshTokens().finally(() => {
      refreshInFlight = null;
    });
    await refreshInFlight;
  }
  return readPref(K.access);
}

export function isChatGPTLoggedIn(): boolean {
  return Boolean(readPref(K.refresh));
}

/** Email of the logged-in account (empty if unknown). */
export function getChatGPTAccountEmail(): string {
  return readPref(K.email);
}

export function logoutChatGPT(): void {
  for (const key of SESSION_KEYS) clearPref(key);
}
