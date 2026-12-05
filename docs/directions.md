# Directions: native PDF input and an agent skill

Status: discussion draft. Items marked "unverified" have not been tested yet.

## Problem

The plugin extracts text from the first 20 pages of a PDF (`MAX_PAGES` in `pdfExtract.ts`) and cuts it to 100,000 characters (30,000 for Ollama) in `llmApi.ts`. Figures, tables rendered as images and scanned pages never reach the model. Current models read PDFs and images and have much larger context windows.

Two directions are on the table. They serve different users and do not exclude each other.

## Direction 2: send the PDF to the model from the plugin

The user flow stays the same: right-click, generate summary. This is item 2 under "Next" in `TODO.md`.

### Provider support

All rows are unverified and need a probe with a real account before any code is written.

| Provider                   | PDF as input                                                        |
| -------------------------- | ------------------------------------------------------------------- |
| Anthropic                  | Expected to work: `document` block in the Messages API              |
| OpenAI (API key)           | Expected to work, but needs the Responses API, not chat completions |
| ChatGPT plan               | Unknown. This route only accepts `/v1/responses`                    |
| Gemini                     | Expected on the native API; unknown on the OpenAI-compatible one    |
| Grok (API key / SuperGrok) | Unknown                                                             |
| Ollama                     | No PDF. Page images for vision models, or text extraction           |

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

### Open question: writing the note back

Unverified: Zotero's local API (`localhost:23119/api`) is believed to be read-only. If so, creating the note needs one of:

1. The Zotero Web API with the user's API key, which requires sync and is not local.
2. A plugin inside Zotero that accepts the summary and creates the note.

Option 2 would turn the existing plugin into a thin bridge for the skill, which joins the two directions.

### Costs

- Only people who already use an agent harness can use it.
- Batch runs over many papers need progress and failure handling defined in the skill.

## Proposed order

1. Verify: PDF input per provider (probes, and in Zotero with the signed-in SuperGrok and ChatGPT accounts), and whether a local Zotero MCP server can create notes.
2. Build direction 2 for the providers that are confirmed; the rest stay on text extraction.
3. Build direction 1 as a separate skill once the write-back path is settled.

## Findings

To be filled in as the checks are done.
