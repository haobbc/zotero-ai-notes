# AGENTS.md - Project Guide for AI Assistants

## Project Overview

**Zotero AI Notes** - A Zotero plugin (Zotero 8 to 11) that generates structured AI summaries for academic papers. It supports several LLM providers, with either an API key or a subscription sign-in.

## Key Architecture

- **Plugin type:** Bootstrap plugin (not WebExtension)
- **Entry flow:** `bootstrap.js` → `src/index.ts` → `src/hooks.ts`
- **Build:** `zotero-plugin-scaffold` + esbuild, target Firefox 115+
- **Language:** TypeScript 5.9, Fluent (.ftl) for i18n

## Providers

Defined in `PROVIDERS` in `src/modules/llmApi.ts`. The provider id is stored in the `provider` pref.

| Id            | Name                          | Auth                                   | API used                                        |
| ------------- | ----------------------------- | -------------------------------------- | ----------------------------------------------- |
| `grok`        | Grok (xAI)                    | API key                                | `api.x.ai/v1` chat completions                  |
| `grokOAuth`   | Grok (SuperGrok subscription) | xAI device-code OAuth                  | `api.x.ai/v1` chat completions                  |
| `openai`      | OpenAI                        | API key                                | `api.openai.com/v1` chat completions            |
| `openaiOAuth` | ChatGPT (subscription)        | Sign in with ChatGPT (loopback + PKCE) | `api.openai.com/v1/responses`                   |
| `anthropic`   | Anthropic (Claude)            | API key                                | Messages API                                    |
| `gemini`      | Gemini (Google)               | API key                                | OpenAI-compatible endpoint, native `/models`    |
| `ollama`      | Ollama (Local)                | none                                   | native `localhost:11434/api/chat` with a schema |

Adding a provider touches: `PROVIDERS` and the call/model-list branches in `llmApi.ts`, the two key maps and `resolveApiKey()` in `src/utils/prefs.ts`, the menulist in `addon/content/preferences.xhtml`, and `addon/prefs.js` for any new pref.

## Input Modes

The right-click menu has one item per mode (`InputMode` in `src/modules/menu.ts`).

- **`pdf`:** `readPdfFile()` reads the attachment as base64 and `generateSummaryFromPdf()` sends it as an `input_file` part to `/v1/responses`. Only providers in `PDF_FILE_PROVIDERS` (`llmApi.ts`) support it. Tested in Zotero with `openaiOAuth` and `grokOAuth`; `openai` and `grok` share the APIs but are untested.
- **`text`:** the original path: `extractPdfText()` (first 20 pages), cut to 100,000 characters.
- **xAI:** files are rejected on chat completions. On `/v1/responses` the `output` list also holds the server-side document tool's result, so read only the last `message` item (`finalMessageText()`).
- **Note tags:** `source:pdf-file`, `source:pdf` (extracted text) or `source:abstract`. A `pdf-file` note is never replaced; a `pdf` note is replaced only by PDF mode.
- Design notes and test results: `docs/directions.md`.

## Subscription Sign-in

- **Credential lookup:** call `resolveApiKey()` (async), not `getApiKey()`. It refreshes an OAuth token when needed and returns `null` when the user is not signed in.
- **SuperGrok (`src/modules/xaiOAuth.ts`):** device-code flow against `auth.x.ai`. The token is a normal Bearer token for `api.x.ai/v1`.
- **ChatGPT (`src/modules/openaiOAuth.ts`):** OpenAI's official Sign in with ChatGPT flow for open-source apps. Do not switch it to the Codex CLI client id.
  - The first sign-in uses `dynamic_agent_client`; the callback returns an `oaiapp_...` client id that is stored and reused. Sign out keeps the client id and host id.
  - The redirect listener is an `nsIServerSocket` on an OS-chosen `127.0.0.1` port. Any loopback port is accepted; 1455 is often taken by Codex CLI.
  - Requests must go to `/v1/responses` (`callResponses()`) with `store: false`, `stream: true`, `input` as a list of messages, and no `temperature`. `/v1/chat/completions` is rejected.
  - Models come from `/v1/models` as `{ models: [{ slug, visibility }] }`; only `visibility == "list"` is selectable.
- **UI rules from OpenAI:** keep the "Continue with ChatGPT" button, the "Using ChatGPT plan" label and the "Manage usage" link to `chatgpt.com/settings/usage`.
- **Storage:** tokens and API keys are plaintext prefs for now. Moving them to `Services.logins` is tracked in `TODO.md`.
- **Probes:** `scripts/oauth-probes/*.mjs` are dev-only Node scripts for checking a provider's OAuth and endpoints outside Zotero. `siwc-host.json` is local state and is gitignored.
- **Policy decisions:** Anthropic stays API-key only. Google subscription sign-in is not implemented; see `TODO.md`.

## Important Patterns & Gotchas

- **Menu API:** Use `Zotero.MenuManager.registerMenu()` (Zotero 8 native). The old `ztoolkit.Menu` was removed in toolkit 5.1.x.
- **Menu registration:** Must be called once in `onStartup()`, NOT per-window in `onMainWindowLoad()`.
- **Menu labels:** MenuManager `l10nID` cannot resolve plugin FTL files. Use `onShowing` + `context.menuElem.setAttribute("label", ...)` instead.
- **ProgressWindow:** `createLine()` returns `this` (chainable). Use `changeLine({ idx })` to update a specific line.
- **ProgressWindow closing:** Do not rely on `startCloseTimer()`; the popup stayed open on Zotero 11 beta. Pass `closeTime: -1` and close it with `closeLater()` in `src/modules/menu.ts`.
- **i18n:** Only `addon.ftl` is loaded by `initLocale()`. Put all runtime strings there. `mainWindow.ftl` and `preferences.ftl` are for XHTML `data-l10n-id` only.
- **Generated typings:** `typings/i10n.d.ts` and `typings/prefs.d.ts` are rewritten by `npm run build` from the `.ftl` files and `addon/prefs.js`. Edit the sources, then build.
- **Citation keys:** Prefer native `citationKey` / `citationkey` (`item.getField` or item JSON). Extra-field and Better BibTeX are fallbacks only. See `src/utils/citationKey.ts`.
- **XPCOM from plugin code:** `Components.classes[...]` is not indexable in `zotero-types`; see `createInstance()` in `openaiOAuth.ts`. Use `Zotero.getMainWindow().crypto` for Web Crypto.
- **Switching branches:** run `npm ci` afterwards when dependencies differ, or the build fails.

## Config (package.json)

```
addonRef:     zoteroainotes
addonID:      zotero-ai-notes@paper-ai.local
addonInstance: ZoteroAINotes
prefsPrefix:  extensions.zotero.zoteroainotes
```

Supported Zotero versions are set by `strict_min_version` / `strict_max_version` in `addon/manifest.json`.

## File Roles

| File                              | Role                                                |
| --------------------------------- | --------------------------------------------------- |
| `addon/bootstrap.js`              | Zotero lifecycle entry (install/startup/shutdown)   |
| `addon/content/preferences.xhtml` | Prefs pane markup                                   |
| `addon/prefs.js`                  | Default pref values                                 |
| `src/index.ts`                    | Create Addon instance, mount globals                |
| `src/hooks.ts`                    | Lifecycle dispatcher (startup → init, prefs, menu)  |
| `src/modules/menu.ts`             | Right-click menu, processing loop, progress popup   |
| `src/modules/pdfExtract.ts`       | PDF text extraction (4 fallbacks), PDF file reading |
| `src/modules/llmApi.ts`           | Provider table, API calls, model listing            |
| `src/modules/xaiOAuth.ts`         | SuperGrok sign-in (device code) and token refresh   |
| `src/modules/openaiOAuth.ts`      | ChatGPT sign-in (loopback + PKCE) and token refresh |
| `src/modules/prompts.ts`          | LLM prompt templates + HTML formatting              |
| `src/modules/noteCreator.ts`      | Zotero note CRUD with auto-generated tags           |
| `src/modules/preferenceScript.ts` | Prefs pane: provider rows, sign-in, model dropdown  |
| `src/utils/citationKey.ts`        | Native citationKey lookup + Extra/BBT fallbacks     |
| `src/utils/locale.ts`             | FTL translation loader (addon.ftl only)             |
| `src/utils/prefs.ts`              | Preference helpers and credential resolution        |

## Build & Dev

```bash
npm start          # Dev server with hot reload (needs .env; use a separate dev profile, see docs/directions.md)
npm run build      # Production build → .scaffold/build/*.xpi, then tsc --noEmit
npm run lint:fix   # Prettier + ESLint
npm test           # Run tests in Zotero
```

## Release

1. Bump `version` in `package.json` and `package-lock.json` (`npm version <x.y.z> --no-git-tag-version`).
2. Commit as `chore: release vX.Y.Z` on `main`, tag `vX.Y.Z`, push both.
3. The tag triggers `.github/workflows/release.yml`, which builds the xpi, creates the GitHub release and rewrites `update.json` under the `release` tag.

## Dependencies

- `zotero-plugin-toolkit` ^6.0.0 (import `ZoteroToolkit` from `zotero-plugin-toolkit/ztoolkit`)
- `zotero-types` ^4.1.2
- `zotero-plugin-scaffold` ^0.8.6
- `eslint` ^10.4.0
