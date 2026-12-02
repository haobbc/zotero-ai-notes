/**
 * xAI SuperGrok subscription login (OAuth 2.0 device authorization grant).
 *
 * Flow mirrors oh-my-pi / Hermes Agent: request a device code from auth.x.ai,
 * the user approves it in the browser, we poll the token endpoint, then use the
 * access token as a Bearer token against the normal https://api.x.ai/v1 API.
 */

import { getPref, setPref, clearPref } from "../utils/prefs";

const ISSUER = "https://auth.x.ai";
const DISCOVERY_URL = `${ISSUER}/.well-known/openid-configuration`;
const DEVICE_CODE_URL = `${ISSUER}/oauth2/device/code`;
const FALLBACK_TOKEN_URL = `${ISSUER}/oauth2/token`;
const CLIENT_ID = "b1a00492-073a-47ea-816f-4c329264a828";
const SCOPE = "openid profile email offline_access grok-cli:access api:access";
/** Refresh this many seconds before the access token expires. */
const REFRESH_SKEW_SECONDS = 300;

type PrefKey = Parameters<typeof getPref>[0];
const K = {
  access: "xaiOAuthAccessToken" as PrefKey,
  refresh: "xaiOAuthRefreshToken" as PrefKey,
  expires: "xaiOAuthExpiresAt" as PrefKey,
  email: "xaiOAuthEmail" as PrefKey,
};

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
}

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  intervalSeconds: number;
  expiresInSeconds: number;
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

let tokenUrlCache: string | null = null;

/** Discover the token endpoint and pin it to https://*.x.ai. */
async function getTokenUrl(): Promise<string> {
  if (tokenUrlCache) return tokenUrlCache;
  let url = FALLBACK_TOKEN_URL;
  try {
    const res = await fetch(DISCOVERY_URL, {
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const data = (await res.json()) as { token_endpoint?: string };
      if (data.token_endpoint) url = data.token_endpoint;
    }
  } catch (e) {
    ztoolkit.log(`xAI OIDC discovery failed, using fallback: ${e}`);
  }
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== "https:" ||
    !(host === "x.ai" || host.endsWith(".x.ai"))
  ) {
    throw new Error(`Unexpected xAI token endpoint: ${url}`);
  }
  tokenUrlCache = url;
  return url;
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

/** Step 1: ask xAI for a device code the user approves in the browser. */
export async function requestDeviceCode(): Promise<DeviceCode> {
  const res = await fetch(DEVICE_CODE_URL, {
    method: "POST",
    headers: FORM_HEADERS,
    body: new URLSearchParams({ client_id: CLIENT_ID, scope: SCOPE }),
  });
  const data = (await res.json()) as unknown as Record<string, unknown>;
  if (!res.ok || typeof data.device_code !== "string") {
    throw new Error(
      `xAI device authorization failed: ${res.status} ${JSON.stringify(data)}`,
    );
  }
  return {
    deviceCode: data.device_code,
    userCode: String(data.user_code ?? ""),
    verificationUrl: String(
      data.verification_uri_complete ?? data.verification_uri ?? "",
    ),
    intervalSeconds: Number(data.interval) || 5,
    expiresInSeconds: Number(data.expires_in) || 600,
  };
}

/**
 * Step 2: poll until the user approves (or the code expires / is cancelled).
 * Stores the tokens in prefs on success.
 */
export async function pollForToken(
  code: DeviceCode,
  isCancelled: () => boolean = () => false,
): Promise<void> {
  const tokenUrl = await getTokenUrl();
  let interval = code.intervalSeconds * 1000;
  const deadline = Date.now() + code.expiresInSeconds * 1000;

  while (Date.now() < deadline) {
    await Zotero.Promise.delay(interval);
    if (isCancelled()) throw new Error("Login cancelled");

    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: FORM_HEADERS,
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: code.deviceCode,
        client_id: CLIENT_ID,
      }),
    });
    const data = (await res.json()) as unknown as TokenResponse & {
      error?: string;
    };
    if (res.ok && data.access_token) {
      saveTokens(data);
      return;
    }
    if (data.error === "slow_down") {
      interval += 5000;
    } else if (data.error !== "authorization_pending") {
      throw new Error(`xAI login failed: ${data.error ?? res.status}`);
    }
  }
  throw new Error("xAI login timed out");
}

async function refreshTokens(): Promise<void> {
  const refreshToken = readPref(K.refresh);
  if (!refreshToken) throw new Error("Not logged in to SuperGrok");
  const res = await fetch(await getTokenUrl(), {
    method: "POST",
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: CLIENT_ID,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `SuperGrok session expired, please log in again (${res.status}: ${text.slice(0, 200)})`,
    );
  }
  saveTokens((await res.json()) as unknown as TokenResponse);
}

/** Return a valid access token, refreshing it if it is about to expire. */
export async function getXaiAccessToken(): Promise<string> {
  if (!readPref(K.refresh) && !readPref(K.access)) {
    throw new Error("Not logged in to SuperGrok");
  }
  const expiresAt = Number(readPref(K.expires)) || 0;
  if (expiresAt - REFRESH_SKEW_SECONDS <= Math.floor(Date.now() / 1000)) {
    await refreshTokens();
  }
  return readPref(K.access);
}

export function isXaiLoggedIn(): boolean {
  return Boolean(readPref(K.refresh));
}

/** Email of the logged-in account (empty if unknown). */
export function getXaiAccountEmail(): string {
  return readPref(K.email);
}

export function logoutXai(): void {
  for (const key of Object.values(K)) clearPref(key);
}
