# Directions: native PDF input and an agent skill

Status: discussion draft. Items marked "unverified" have not been tested yet; see "Findings" for what has been.

## Problem

The plugin extracts text from the first 20 pages of a PDF (`MAX_PAGES` in `pdfExtract.ts`) and cuts it to 100,000 characters (30,000 for Ollama) in `llmApi.ts`. Figures, tables rendered as images and scanned pages never reach the model. Current models read PDFs and images and have much larger context windows.

Two directions are on the table. They serve different users and do not exclude each other.

## Direction 2: send the PDF to the model from the plugin

The user flow stays the same: right-click, generate summary. This is item 2 under "Next" in `TODO.md`.

### Provider support

Rows marked "confirmed" were tested on 2026-12-05 (see "Findings"). The rest are unverified and need a probe with a real account.

| Provider         | PDF as input                                                           |
| ---------------- | ---------------------------------------------------------------------- |
| ChatGPT plan     | Confirmed: `input_file` with base64 `file_data` on `/v1/responses`     |
| SuperGrok        | Confirmed, but only on `/v1/responses`; chat completions rejects files |
| Grok (API key)   | Unverified; expected to match SuperGrok (same API, no key to test)     |
| OpenAI (API key) | Unverified; expected to work on the Responses API                      |
| Anthropic        | Unverified; expected to work: `document` block in the Messages API     |
| Gemini           | Unverified; expected on the native API, unknown on the compatible one  |
| Ollama           | No PDF. Page images for vision models, or text extraction              |

### Design points

- Add an input-mode setting: text (current behaviour) or PDF. A full PDF costs far more tokens per paper, which matters most on subscription plans.
- Keep text extraction as the fallback for Ollama, models without file input and files over the provider's size or page limit.
- Replace the fixed 20-page / 100,000-character limits with per-provider limits.
- Decide what to do with books and theses that exceed even the larger limits.

## Direction 1: a skill for agent harnesses

A skill (Claude Code, oh-my-pi and similar) that uses a local Zotero MCP server: find the item, hand the whole PDF to a subagent, produce the summary in the plugin's note format, and write it back to the item as a child note.

### What it gains

- No page or character limit other than the agent's own context.
- No provider sign-in or API code to maintain; the model and the allowance are whatever the user's agent already has.
- The prompt and the note layout can be taken from `prompts.ts`.

### Writing the note back

Zotero 11 beta's local API accepts writes (see "Findings"), so the skill can create the note without this plugin. Still open:

- Zotero 8 to 10: whether their local API accepts writes has not been checked. If it does not, those versions need the Web API (API key and sync) or a plugin that creates the note.
- Whether any existing Zotero MCP server uses the new write endpoints. If none does, the skill can call the local API with `curl`, or ship a small MCP server.
- A note has not actually been created through the local API yet. That needs the user to click Allow in Zotero.

### Costs

- Only people who already use an agent harness can use it.
- Batch runs over many papers need progress and failure handling defined in the skill.

## Proposed order

1. Build direction 2 for ChatGPT plan and SuperGrok, which are confirmed. Other providers stay on text extraction until each is probed.
2. Create one test note through the local API to finish checking the write-back path.
3. Build direction 1 as a separate skill.

## Implemented so far

The right-click menu has two items, "Generate AI Summary (read PDF)" and "Generate AI Summary (text only)". PDF mode is wired for ChatGPT plan and SuperGrok (tested through the plugin's own code in Zotero 11 beta with the test PDF below) and for the OpenAI and xAI API-key providers (same APIs, untested). Other providers show a message asking the user to use text mode.

## Findings

Tested on 2026-12-05 in Zotero 11.0-beta.6 on Windows, through the dev server, with the signed-in ChatGPT and SuperGrok accounts. No API keys were available, so the API-key providers were not tested.

The test file was a 2-page, 68 KB PDF. Page 1 has text and a bar chart embedded as an image; the bar values (37, 82, 54) are not in the text layer. Page 2 is an image-only "scanned" page with a code word and a sample size. Text extraction returns none of these five facts.

### PDF input

| Route                                  | Result                                                              |
| -------------------------------------- | ------------------------------------------------------------------- |
| ChatGPT plan, `/v1/responses`, PDF     | 200. All five facts correct. 4,471 input tokens. Model `gpt-6-luna` |
| ChatGPT plan, `/v1/responses`, PNG     | 200. Chart values correct. 1,068 input tokens                       |
| SuperGrok, `/v1/responses`, PDF        | 200. All five facts correct. 7,016 input tokens. Model `grok-4.7`   |
| SuperGrok, `/v1/chat/completions`, PDF | 400: "File content is not supported on /v1/chat/completions"        |
| SuperGrok, `/v1/chat/completions`, PNG | 200. Chart values correct. 2,139 input tokens                       |

Request shape that worked for both PDF routes:

```json
{
  "role": "user",
  "content": [
    {
      "type": "input_file",
      "filename": "paper.pdf",
      "file_data": "data:application/pdf;base64,..."
    },
    { "type": "input_text", "text": "..." }
  ]
}
```

Notes for the implementation:

- SuperGrok must move from chat completions to `/v1/responses` to send a PDF. xAI handles the file with a server-side document search tool (`document_search_calls: 1` in the usage), and the response contains the tool's extracted page text as well as the answer, so the parser must take only the final message.
- The ChatGPT route needs no change of endpoint; only the `content` list changes.
- Not yet tested: size and page limits, a real paper of 20 pages or more, and how much of the plan allowance a full paper uses.

### Zotero local API

- In Zotero 11 beta the local API is not read-only. Items, collections, searches and tags accept `POST`, `PUT`, `PATCH` and `DELETE`, including `POST /api/users/0/items/<key>/children`.
- A write needs two headers:
  - `Zotero-Server-ID`: returned as a response header by `GET /api/`. Without it a write gets 428.
  - `Zotero-API-Key` (or `Authorization: Bearer`): obtained from `POST /api/local/authorize` with `{"appName": "..."}`. Zotero shows a dialog with Allow, Deny and Always Allow. Without a key a write gets 401.
- An attachment's JSON has an `enclosure` link with a `file://` path to the PDF, so an agent can read the file from disk.
- Read from the source of the running Zotero and from the status codes above. No key was requested and no item was written.

### Dev server and the profile

`npm start` against a real profile adds about 28 prefs to its `prefs.js` and leaves them there. Among them: `extensions.zotero.httpServer.port` set to 23124 (the browser connector and Better BibTeX expect 23119) and `app.update.enabled` set to false. They were removed after this session. Use a separate development profile, or clean up afterwards.
