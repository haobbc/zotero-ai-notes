# TODO

Technical notes for the shipped sign-in flows live in `AGENTS.md`.

## Next

### 1. Meta Muse provider (subscription sign-in)

- [ ] Confirm that Meta allows third-party apps to sign in this way. pi and oh-my-pi both borrow the Muse Code CLI client id; no official statement has been checked yet.
- [ ] Implement, reusing the device-code code from `xaiOAuth.ts`:
  - Device authorization: `POST https://auth.meta.com/oidc/device/authorization/`, token polling at `https://auth.meta.com/oidc/device/token/` (header `x-api-version: 1.0.0`). Client id used by pi / oh-my-pi: `1031625952748946`.
  - The identity token is not accepted for inference. Exchange it for an API key: `POST https://api.meta.ai/muse-code/key` with `Authorization: Bearer <identity token>` and body `{}`; the key lasts about a day.
  - There is no refresh grant. Re-mint the key with the identity token when it expires; a 401/403 from the mint endpoint means the user must sign in again.
  - Inference: `https://api.meta.ai/v1`, OpenAI Responses format.
- [ ] Write a probe under `scripts/oauth-probes/` first, as for xAI and ChatGPT, to confirm the endpoints, the model list and JSON output with a real account.

### 2. PDF input: method and limits

Current behaviour: `pdfExtract.ts` extracts text from the first 20 pages (`MAX_PAGES`), and `llmApi.ts` cuts it to 100,000 characters (30,000 for Ollama). Figures, tables rendered as images and scanned pages are lost. Current models read PDFs and images natively and have much larger context windows.

- [x] Right-click menu has two items: read the PDF file, or text only. PDF mode works for ChatGPT plan and SuperGrok (tested in Zotero 11 beta); see `docs/directions.md`.
- [ ] Test PDF mode with an OpenAI API key and an xAI API key (code is in place, untested).
- [ ] Add PDF mode for Anthropic (`document` block) and Gemini (native API); probe first.
- [ ] Measure each provider's size and page limits; `MAX_PDF_FILE_BYTES` (30 MB) is a guess. Test a real paper of 20 pages or more.
- [ ] Fall back to text extraction when a PDF is too large or the provider rejects it.
- [ ] Ollama: page images for vision models.
- [ ] Replace the fixed 20-page / 100,000-character limits with per-provider limits based on the model's context window.
- [ ] Decide how to handle long documents (books, theses) that exceed even the larger limits.
- [ ] On subscription providers a full PDF uses more of the user's plan allowance per paper. Measure it on a real paper.

## ChatGPT sign-in follow-ups

- [ ] Handle HTTP 429 `subscription_sharing_usage_limit_exceeded`: stop the batch and point the user to Manage usage, instead of marking each remaining item as failed. Also handle 403 `subscription_sharing_user_not_eligible`.
- [ ] Show the one-time "You're using your ChatGPT plan" notice after the first sign-in (OpenAI UI guidelines).
- [ ] Reconsider the default model (`gpt-6.2-sol`): smaller models use the plan allowance more slowly.
- [ ] Check in Zotero: sign out, then sign in again (reuses the stored client id; so far only exercised by the probe).

## Progress popup

- [ ] Show the failure reason in the popup; it only says "Failed" and the reason goes to the debug log.
- [ ] Mark papers that already have a PDF-based note as skipped instead of counting them as succeeded.
- [ ] Localise the hard-coded English strings (`Complete: ...`, `Failed`, the alert messages).

## Credential storage

- [ ] Move the OAuth tokens (`xaiOAuth*`, `chatgptOAuth*` prefs) from plaintext prefs into Firefox's login manager (`Services.logins`, the same store Zotero uses for its sync API key).
- [ ] Move the provider API keys (`apiKey*` prefs) into `Services.logins` too.
- [ ] Migrate existing plaintext prefs automatically on startup, then clear them.
- [ ] Note in the README: without a Zotero primary password, `key4.db` sits in the same profile folder, so this only protects against casual reading.

## Other providers

- [ ] Google AI Ultra plan sign-in. OpenClaw and opencode both use a standard Google OAuth flow (loopback + PKCE, scope `generative-language.peruserquota`) with a client id Google issued to each app. Find Google's documentation and how to obtain a client id. Requests run under the Gemini API unpaid-services data terms.
- [ ] Gemini free tier: change the default model to one with a free tier and add a hint in the prefs pane about getting a free key and the free-tier data terms.
- Google Antigravity (`agy`): not planned. The terms allow driving the unmodified CLI, but forbid using it as a raw model proxy for an inference backend, which is what a one-shot summary would be.
- Anthropic: API key only.
- Codex CLI client id for ChatGPT: not planned; the official Sign in with ChatGPT flow is used instead.

## Done

- [x] v1.3.0: SuperGrok subscription sign-in (`grokOAuth`), tested in Zotero 11 beta.
- [x] v1.3.0: ChatGPT subscription sign-in (`openaiOAuth`) with the official Sign in with ChatGPT flow, tested in Zotero 11 beta.
- [x] v1.3.0: progress popup now closes after a run finishes.
- [x] Toolkit upgraded to v6 (PR #14, closes #13): removes the `zotero://plugin` and `zotero://ztoolkit-debug` handlers that toolkit 5 registered.
