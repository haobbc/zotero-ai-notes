# TODO

## Credential storage

- [ ] Move the SuperGrok OAuth tokens (`xaiOAuth*` prefs) from plaintext `prefs.js` into Firefox's login manager (`Services.logins`, the same store Zotero uses for its sync API key).
- [ ] Move the provider API keys (`apiKey*` prefs) into `Services.logins` too.
- [ ] Migrate existing plaintext prefs automatically on startup, then clear them.
- [ ] Note in the README: without a Zotero primary password, `key4.db` sits in the same profile folder, so this only protects against casual reading.

## Subscription logins

- [x] xAI SuperGrok (device-code OAuth): branch `feat/supergrok-oauth`.
  - The probe (`scripts/oauth-probes/xai-probe.mjs`) confirmed `/v1/models`, `/v1/chat/completions`, `/v1/responses` and refresh all work with the OAuth token.
  - [ ] Test in real Zotero: log in from the prefs pane, generate a summary, log out.
- [ ] OpenAI ChatGPT subscription, using the official "Sign in with ChatGPT" open-source flow, not the Codex CLI client_id.
  - Docs: https://developers.openai.com/siwc/token-sharing-open-source
  - Flow: loopback `http://127.0.0.1:<port>/auth/callback` with PKCE S256. There is no device-code flow. In Zotero, the listener would be `nsIServerSocket`.
  - Authorize URL: `https://auth.openai.com/api/accounts/authorize`. Token URL: `https://auth.openai.com/api/accounts/oauth/token`. `resource=https://api.openai.com/v1`.
  - Scopes: `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`
  - First sign-in uses `client_id=dynamic_agent_client` and `agent_name_hint`. The callback returns the issued `client_id` (`oaiapp_...`). Persist it and the stable `ext_agent_host_id` (`urn:uuid:...`).
  - Inference: `POST https://api.openai.com/v1/responses`, Responses API only. Always send `store:false` and `stream:true`. `temperature` may be rejected. Put the system prompt in `instructions`.
  - Models: `GET /v1/models`. Keep the entries with `visibility == "list"` and use `slug`.
  - UI requirements: a "Continue with ChatGPT" button, "Using ChatGPT plan" shown near the model picker, and a "Manage usage" link to https://chatgpt.com/settings/usage.
  - Probe results (`scripts/oauth-probes/siwc-probe.mjs`, 2026-12-02, real account):
    - First sign-in returns `client_id=oaiapp_...` in the callback. Later sign-ins with that client_id return no `client_id` param.
    - The loopback port is free: first sign-in on 1455, second on 1457 with the same client_id, both accepted. Port 1455 is also used by Codex CLI / oh-my-pi, so pick a free port at runtime.
    - Token response: `access_token`, `refresh_token`, `id_token`, `expires_in` 3600, `earliest_refresh_at`. Refresh returns 200.
    - `GET /v1/models` 200: `{ models: [{ slug, visibility }] }`, `visibility` is `list` or `hide`.
    - `POST /v1/responses`: `input` must be a list of messages (a bare string gives 400 "Input must be a list"). Plain, `text.format` `json_object` and `json_schema` all return 200.
    - `temperature` is rejected: 400 "Unsupported parameter: temperature".
    - `/v1/chat/completions` is rejected: 401 `rejected_by_access_enforcement`.
    - Stream: collect `response.output_text.delta` events, finish on `response.completed`.
  - [x] Implemented as provider `openaiOAuth` on branch `feat/chatgpt-oauth` (based on `feat/supergrok-oauth`): `src/modules/openaiOAuth.ts` (loopback listener via `nsIServerSocket` on an OS-chosen port), `callChatGPTResponses` / `fetchChatGPTModels` in `llmApi.ts`.
  - [ ] Test in real Zotero: Continue with ChatGPT, generate a summary, sign out, sign in again (second sign-in reuses the stored client id).
- [ ] Google Antigravity: call the unmodified `agy` CLI over ACP. Never use its OAuth token directly.
- [ ] Anthropic: API key only. Subscription OAuth is not allowed in third-party apps.

## Housekeeping

- [ ] Rebase `feat/supergrok-oauth` after PR #14 (toolkit 6) merges.
