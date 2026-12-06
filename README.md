# Zotero AI Notes

[![zotero target version](https://img.shields.io/badge/Zotero-8%E2%80%9311-green?style=flat-square&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=flat-square&logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg?style=flat-square)](https://www.gnu.org/licenses/agpl-3.0)

Generate AI-powered structured summaries for academic papers in Zotero. Works with Grok, OpenAI, Claude, Gemini and local Ollama models, using either an API key or your existing SuperGrok or ChatGPT subscription.

## Features

- **AI Paper Summaries** - Right-click any paper to generate a structured summary including research purpose, methodology, key contributions, results, and strengths/limitations
- **Two Input Modes** - Send the PDF file itself so the model reads figures, tables and scanned pages (ChatGPT and Grok), or send extracted text (all providers, first 20 pages)
- **Abstract Fallback** - If no PDF is available, uses the paper's abstract
- **Batch Processing** - Select multiple papers and generate summaries for all at once
- **Smart Deduplication** - Skips papers that already have a summary from the same or a better source; a text-based summary is replaced when you ask for the PDF to be read
- **Multiple Providers** - Grok (xAI), OpenAI, Anthropic (Claude), Gemini (Google) and Ollama (local)
- **Subscription Sign-in** - Use a SuperGrok / X Premium or ChatGPT plan instead of an API key
- **Dynamic Model Selection** - Fetches the models available to your account in preferences
- **Native Citation Keys** - Uses Zotero's built-in `citationKey` field (also accepts `citationkey`), then Extra-field and Better BibTeX fallbacks
- **Bilingual** - English and Traditional Chinese (zh-TW) localization

## Installation

1. Download the latest `.xpi` file from [Releases](https://github.com/haobbc/zotero-ai-notes/releases)
2. In Zotero: Tools → Add-ons → Install Add-on From File → select the `.xpi`
3. Restart Zotero

## Setup

1. In Zotero: Edit → Settings → Zotero AI Notes
2. Choose a provider
3. Enter its API key, or sign in if it is a subscription provider
4. Select a model (click the refresh button to load available models)

### Providers

| Provider                      | How you connect                                                        |
| ----------------------------- | ---------------------------------------------------------------------- |
| Grok (xAI)                    | API key from the [xAI Console](https://console.x.ai/)                  |
| Grok (SuperGrok subscription) | **Log in with SuperGrok**, then approve the code shown in your browser |
| OpenAI                        | API key from the [OpenAI Platform](https://platform.openai.com/)       |
| ChatGPT (subscription)        | **Continue with ChatGPT**, then approve in your browser                |
| Anthropic (Claude)            | API key from the [Claude Console](https://console.anthropic.com/)      |
| Gemini (Google)               | API key from [Google AI Studio](https://aistudio.google.com/)          |
| Ollama (Local)                | No key; needs Ollama running on `localhost:11434`                      |

### Subscription sign-in

- Each user signs in with their own account. Usage counts against that account's plan, and nothing is shared between users.
- **ChatGPT** uses OpenAI's official [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) flow for open-source apps. Your plan's usage limit is shared with the other apps that use it; check it under **Manage usage** in the settings pane ([chatgpt.com/settings/usage](https://chatgpt.com/settings/usage)).
- **SuperGrok** uses xAI's device-code login and needs a SuperGrok or X Premium plan that xAI allows API access for.
- Sign-in tokens and API keys are stored in your Zotero profile's preferences in plain text. Use **Log out** / **Sign out** to remove a sign-in.

### Free Gemini API key

A Google AI Studio project without billing gets a free tier for some Gemini models. On the free tier Google may use your prompts and responses to improve its products, so avoid it for unpublished manuscripts.

## Usage

1. Select one or more papers in your Zotero library
2. Right-click and choose one of:
   - **Generate AI Summary (read PDF)** - sends the PDF file. Works with ChatGPT and Grok (subscription or API key). Uses more of your plan allowance or API credit per paper.
   - **Generate AI Summary (text only)** - sends text extracted from the first 20 pages. Works with every provider.
3. Wait for processing - a progress window shows status for each item
4. The summary is created as a child note with structured sections

### Generated Summary Structure

Each summary note includes:

- **Research Purpose** (研究目的)
- **Methodology** (研究方法)
- **Key Contributions** (主要貢獻)
- **Experimental Results** (實驗結果)
- **Strengths & Limitations** (優缺點)

Notes are tagged with `auto-generated` and `source:pdf` or `source:abstract`.

## Requirements

- **Zotero 8+** (compatible through Zotero 11; uses the native `citationKey` field when present)
- An API key or subscription for one of the [providers](#providers), or a local Ollama install

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) (LTS)
- [Zotero 8 or later](https://www.zotero.org/)

### Setup

```bash
git clone https://github.com/haobbc/zotero-ai-notes.git
cd zotero-ai-notes
npm install
cp .env.example .env
# Edit .env with your Zotero binary and profile paths
```

### Dev Mode

```bash
npm start    # Start Zotero with hot reload
```

### Build

```bash
npm run build    # Build .xpi to .scaffold/build/
```

### Project Structure

```
src/
├── index.ts                  # Entry point
├── addon.ts                  # Addon class
├── hooks.ts                  # Lifecycle hooks
├── modules/
│   ├── menu.ts               # Context menu + processing
│   ├── llmApi.ts             # Provider API clients + model listing
│   ├── xaiOAuth.ts           # SuperGrok sign-in (device code)
│   ├── openaiOAuth.ts        # ChatGPT sign-in (loopback + PKCE)
│   ├── pdfExtract.ts         # PDF text extraction
│   ├── prompts.ts            # LLM prompts + HTML formatting
│   ├── noteCreator.ts        # Zotero note CRUD
│   └── preferenceScript.ts   # Preferences UI
└── utils/
    ├── citationKey.ts        # Citation key lookup + fallbacks
    ├── locale.ts             # i18n helpers
    ├── prefs.ts              # Preference helpers
    ├── ztoolkit.ts           # ZoteroToolkit init
    └── window.ts             # Window utilities
```

## License

[AGPL-3.0-or-later](LICENSE)
