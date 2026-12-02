import { config } from "../../package.json";
import { fetchModels, PROVIDERS } from "./llmApi";
import {
  getApiKeyForProvider,
  setApiKeyForProvider,
  getModel,
  getProvider,
} from "../utils/prefs";
import { getString } from "../utils/locale";
import {
  getXaiAccessToken,
  getXaiAccountEmail,
  isXaiLoggedIn,
  logoutXai,
  pollForToken,
  requestDeviceCode,
} from "./xaiOAuth";
import {
  CHATGPT_USAGE_URL,
  getChatGPTAccessToken,
  getChatGPTAccountEmail,
  isChatGPTLoggedIn,
  loginChatGPT,
  logoutChatGPT,
} from "./openaiOAuth";

/** Set when the prefs window closes or the user logs out mid-login. */
let loginCancelled = false;

export async function registerPrefsScripts(_window: Window) {
  if (!addon.data.prefs) {
    addon.data.prefs = {
      window: _window,
      columns: [],
      rows: [],
    };
  } else {
    addon.data.prefs.window = _window;
  }

  bindPrefEvents();

  // Load the API key for the current provider into the input
  syncApiKeyInput();
  syncAuthRows();

  _window.addEventListener("unload", () => {
    loginCancelled = true;
  });

  // Auto-fetch models if credentials are set (or Ollama which needs no key)
  if (hasCredentials()) {
    await refreshModels(_window);
  }
}

function hasCredentials(): boolean {
  const provider = getProvider();
  if (provider === "ollama") return true;
  if (provider === "grokOAuth") return isXaiLoggedIn();
  if (provider === "openaiOAuth") return isChatGPTLoggedIn();
  return Boolean(getApiKeyForProvider(provider));
}

/** Show the login row for a subscription provider, or the API key row. */
function syncAuthRows() {
  const provider = getProvider();
  const xai = provider === "grokOAuth";
  const chatgpt = provider === "openaiOAuth";
  const show = (id: string, visible: boolean) =>
    (el(id) as XULElement | null)?.toggleAttribute("hidden", !visible);
  show("xai-login-row", xai);
  show("chatgpt-login-row", chatgpt);
  show("chatgpt-plan-row", chatgpt);
  show("apikey-row", !xai && !chatgpt);
  if (xai) renderXaiStatus();
  if (chatgpt) renderChatGPTStatus();
}

function renderChatGPTStatus(text?: string) {
  const status = el("chatgpt-status") as HTMLElement | null;
  const loginBtn = el("chatgpt-login") as HTMLButtonElement | null;
  const logoutBtn = el("chatgpt-logout") as HTMLButtonElement | null;
  const loggedIn = isChatGPTLoggedIn();
  if (status) {
    status.textContent =
      text ??
      (loggedIn
        ? getString("chatgpt-status-logged-in", {
            args: { email: getChatGPTAccountEmail() || "none" },
          })
        : getString("chatgpt-status-logged-out"));
  }
  if (loginBtn) loginBtn.hidden = loggedIn;
  if (logoutBtn) logoutBtn.hidden = !loggedIn;
}

async function loginWithChatGPT() {
  const loginBtn = el("chatgpt-login") as HTMLButtonElement | null;
  if (loginBtn) loginBtn.disabled = true;
  loginCancelled = false;
  try {
    renderChatGPTStatus(getString("chatgpt-status-waiting"));
    await loginChatGPT(() => loginCancelled);
    renderChatGPTStatus();
    await refreshModels(addon.data.prefs!.window);
  } catch (e) {
    if (loginCancelled) return;
    renderChatGPTStatus(
      getString("chatgpt-status-error", {
        args: { error: e instanceof Error ? e.message : String(e) },
      }),
    );
  } finally {
    if (loginBtn) loginBtn.disabled = false;
  }
}

function renderXaiStatus(text?: string) {
  const status = el("xai-status") as HTMLElement | null;
  const loginBtn = el("xai-login") as HTMLButtonElement | null;
  const logoutBtn = el("xai-logout") as HTMLButtonElement | null;
  const loggedIn = isXaiLoggedIn();
  if (status) {
    status.textContent =
      text ??
      (loggedIn
        ? getString("xai-status-logged-in", {
            args: { email: getXaiAccountEmail() || "none" },
          })
        : getString("xai-status-logged-out"));
  }
  if (loginBtn) loginBtn.hidden = loggedIn;
  if (logoutBtn) logoutBtn.hidden = !loggedIn;
}

async function loginXai() {
  const loginBtn = el("xai-login") as HTMLButtonElement | null;
  if (loginBtn) loginBtn.disabled = true;
  loginCancelled = false;
  try {
    const code = await requestDeviceCode();
    renderXaiStatus(
      getString("xai-status-waiting", { args: { code: code.userCode } }),
    );
    Zotero.launchURL(code.verificationUrl);
    await pollForToken(code, () => loginCancelled);
    renderXaiStatus();
    await refreshModels(addon.data.prefs!.window);
  } catch (e) {
    if (loginCancelled) return;
    renderXaiStatus(
      getString("xai-status-error", {
        args: { error: e instanceof Error ? e.message : String(e) },
      }),
    );
  } finally {
    if (loginBtn) loginBtn.disabled = false;
  }
}

function getDoc() {
  return addon.data.prefs!.window.document;
}

function el(id: string) {
  return getDoc().querySelector(`#zotero-prefpane-${config.addonRef}-${id}`);
}

/**
 * Sync the API key input field with the current provider's stored key
 */
function syncApiKeyInput() {
  const input = el("apiKey") as HTMLInputElement | null;
  if (!input) return;
  const provider = getProvider();
  const key = getApiKeyForProvider(provider) || "";
  input.value = key;
}

function bindPrefEvents() {
  // Provider change → load that provider's key, refresh models
  el("provider")?.addEventListener("command", () => {
    ztoolkit.log("Provider changed");
    syncApiKeyInput();
    syncAuthRows();

    // Set default model for new provider
    const provider = getProvider();
    const menulist = el("model") as XULMenuListElement | null;
    if (menulist) {
      menulist.value = PROVIDERS[provider].defaultModel;
    }

    refreshModels(addon.data.prefs!.window);
  });

  // API key change → save to current provider's key, refresh models
  el("apiKey")?.addEventListener("change", () => {
    const input = el("apiKey") as HTMLInputElement | null;
    if (!input) return;
    const provider = getProvider();
    setApiKeyForProvider(provider, input.value.trim());
    ztoolkit.log(`API key updated for ${provider}`);
    refreshModels(addon.data.prefs!.window);
  });

  el("xai-login")?.addEventListener("click", () => {
    loginXai();
  });

  el("xai-logout")?.addEventListener("click", () => {
    loginCancelled = true;
    logoutXai();
    renderXaiStatus();
  });

  el("chatgpt-login")?.addEventListener("click", () => {
    loginWithChatGPT();
  });

  el("chatgpt-logout")?.addEventListener("click", () => {
    loginCancelled = true;
    logoutChatGPT();
    renderChatGPTStatus();
  });

  el("chatgpt-usage")?.addEventListener("click", (event: Event) => {
    event.preventDefault();
    Zotero.launchURL(CHATGPT_USAGE_URL);
  });

  // Model select
  el("model")?.addEventListener("command", () => {
    ztoolkit.log("Model changed");
  });

  // Refresh button
  el("refresh-models")?.addEventListener("click", () => {
    refreshModels(addon.data.prefs!.window);
  });
}

async function refreshModels(win: Window): Promise<void> {
  const provider = getProvider();
  if (!hasCredentials()) {
    ztoolkit.log("No credentials set, skipping model fetch");
    return;
  }

  const doc = win.document;
  const popup = doc.querySelector(
    `#zotero-prefpane-${config.addonRef}-model-popup`,
  );
  if (!popup) return;

  const currentModel = getModel();

  // Show loading state
  const btn = el("refresh-models") as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "...";
  }

  try {
    const apiKey =
      provider === "grokOAuth"
        ? await getXaiAccessToken()
        : provider === "openaiOAuth"
          ? await getChatGPTAccessToken()
          : getApiKeyForProvider(provider) || "";
    const models = await fetchModels(apiKey, provider);
    ztoolkit.log(`Fetched ${models.length} models from ${provider}`);

    // Clear existing items
    while (popup.firstChild) {
      popup.removeChild(popup.firstChild);
    }

    // Sort models alphabetically
    const sortedModels = models
      .map((m) => m.id)
      .sort((a, b) => a.localeCompare(b));

    // Populate dropdown
    for (const modelId of sortedModels) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", modelId);
      item.setAttribute("value", modelId);
      popup.appendChild(item);
    }

    // Restore selection
    const menulist = el("model") as XULMenuListElement | null;
    if (menulist) {
      menulist.value = currentModel;
    }
  } catch (e) {
    ztoolkit.log(
      `Failed to fetch models: ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "↻";
    }
  }
}
