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
  - NEXT: run `node scripts/oauth-probes/siwc-probe.mjs` on a machine with a browser (it was blocked on the headless workstation). Confirm the issued client_id, the models list, JSON output, whether temperature is accepted, whether chat/completions works, and refresh.
- [ ] Google Antigravity: call the unmodified `agy` CLI over ACP. Never use its OAuth token directly.
- [ ] Anthropic: API key only. Subscription OAuth is not allowed in third-party apps.

## Housekeeping

- [ ] Rebase `feat/supergrok-oauth` after PR #14 (toolkit 6) merges.
