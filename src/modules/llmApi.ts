/**
 * Unified LLM API client supporting multiple providers
 */

import {
  SUMMARY_PROMPT,
  SYSTEM_MESSAGE,
  PDF_ATTACHED_TEXT,
  PaperSummary,
} from "./prompts";

// Provider types
export type ProviderId =
  | "grok"
  | "grokOAuth"
  | "openai"
  | "openaiOAuth"
  | "anthropic"
  | "gemini"
  | "ollama";

export interface ProviderConfig {
  name: string;
  baseUrl: string;
  defaultModel: string;
}

export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  grok: {
    name: "Grok (xAI)",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-4",
  },
  grokOAuth: {
    name: "Grok (SuperGrok subscription)",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-4.3",
  },
  openai: {
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
  },
  openaiOAuth: {
    name: "ChatGPT (subscription)",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-6.2-sol",
  },
  anthropic: {
    name: "Anthropic (Claude)",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-6",
  },
  gemini: {
    name: "Gemini (Google)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
  },
  ollama: {
    name: "Ollama (Local)",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "llama3.2",
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export interface ModelInfo {
  id: string;
  owned_by?: string;
}

// OpenAI-compatible response
interface OpenAIResponse {
  choices: Array<{
    message: { content: string };
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

// Anthropic Messages API response
interface AnthropicResponse {
  content: Array<{
    type: string;
    text: string;
  }>;
  usage?: {
    input_tokens: number;
    output_tokens: number;
  };
}

/** A PDF to attach to the request instead of extracted text. */
export interface PdfFile {
  filename: string;
  base64: string;
}

/**
 * Providers that can take the PDF itself. All of them use the Responses API
 * for this. Tested with the two subscription providers; "grok" and "openai"
 * use the same APIs with an API key and have not been tested.
 */
const PDF_FILE_PROVIDERS: ProviderId[] = [
  "openaiOAuth",
  "grokOAuth",
  "openai",
  "grok",
];

export function supportsPdfFile(provider: ProviderId): boolean {
  return PDF_FILE_PROVIDERS.includes(provider);
}

/**
 * Generate a paper summary from the PDF file itself, so that figures, tables
 * and scanned pages reach the model.
 */
export async function generateSummaryFromPdf(
  pdf: PdfFile,
  apiKey: string,
  model: string,
  provider: ProviderId,
): Promise<PaperSummary> {
  if (!supportsPdfFile(provider)) {
    throw new Error(`${PROVIDERS[provider].name} cannot take a PDF file`);
  }
  const prompt = SUMMARY_PROMPT.replace("{text}", PDF_ATTACHED_TEXT);

  ztoolkit.log(
    `Calling ${provider} API with model: ${model}, PDF file: ${pdf.filename}`,
  );
  const result = await callResponses(
    PROVIDERS[provider].baseUrl,
    apiKey,
    model,
    prompt,
    // The ChatGPT-plan route only accepts streamed requests.
    { pdf, stream: provider === "openaiOAuth" },
  );
  if (result.usage) {
    ztoolkit.log(`Token usage - ${result.usage}`);
  }
  return parseSummary(result.content);
}

/**
 * Generate a paper summary using the selected provider
 */
export async function generateSummary(
  text: string,
  apiKey: string,
  model: string,
  provider: ProviderId = "grok",
): Promise<PaperSummary> {
  // Ollama local models have smaller context windows
  const maxChars = provider === "ollama" ? 30000 : 100000;
  const truncatedText = text.slice(0, maxChars);
  const prompt = SUMMARY_PROMPT.replace("{text}", truncatedText);

  ztoolkit.log(`Calling ${provider} API with model: ${model}`);
  ztoolkit.log(`Text length: ${truncatedText.length} characters`);

  let content: string;
  let usage: string | undefined;

  if (provider === "anthropic") {
    const result = await callAnthropic(apiKey, model, prompt);
    content = result.content;
    usage = result.usage;
  } else if (provider === "openaiOAuth") {
    const result = await callResponses(
      PROVIDERS.openaiOAuth.baseUrl,
      apiKey,
      model,
      prompt,
      { stream: true },
    );
    content = result.content;
    usage = result.usage;
  } else if (provider === "ollama") {
    const result = await callOllama(model, prompt);
    content = result.content;
    usage = result.usage;
  } else {
    const result = await callOpenAICompatible(
      PROVIDERS[provider].baseUrl,
      apiKey,
      model,
      prompt,
    );
    content = result.content;
    usage = result.usage;
  }

  if (usage) {
    ztoolkit.log(`Token usage - ${usage}`);
  }

  return parseSummary(content);
}

/**
 * Parse and validate the model's JSON answer.
 */
function parseSummary(content: string): PaperSummary {
  try {
    const summary = JSON.parse(content) as PaperSummary;

    if (
      !summary.purpose ||
      !summary.methodology ||
      !summary.key_contributions ||
      !summary.results ||
      !summary.strengths_limitations
    ) {
      throw new Error("Missing required fields in response");
    }

    return summary;
  } catch (e) {
    ztoolkit.log(`Failed to parse response: ${content}`);
    throw new Error(
      `Failed to parse API response: ${e instanceof Error ? e.message : "Unknown error"}`,
      { cause: e },
    );
  }
}

/**
 * Call OpenAI-compatible API (Grok, OpenAI, Gemini, Ollama)
 */
async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<{ content: string; usage?: string }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_MESSAGE },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    ztoolkit.log(`API error: ${response.status} - ${errorText}`);
    throw new Error(
      `API request failed: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as unknown as OpenAIResponse;

  if (!data.choices || data.choices.length === 0) {
    throw new Error("No response from API");
  }

  return {
    content: data.choices[0].message.content,
    usage: data.usage
      ? `Prompt: ${data.usage.prompt_tokens}, Completion: ${data.usage.completion_tokens}, Total: ${data.usage.total_tokens}`
      : undefined,
  };
}

/** One item of a Responses API `output` list. */
interface ResponsesOutputItem {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
}

/** Text of the final assistant message in a Responses API `output` list. */
function finalMessageText(output: ResponsesOutputItem[] | undefined): string {
  const messages = (output ?? []).filter((o) => o.type === "message");
  const last = messages[messages.length - 1];
  return (last?.content ?? [])
    .filter((c) => c.type === "output_text")
    .map((c) => c.text ?? "")
    .join("");
}

/**
 * Call the Responses API (`/v1/responses`), optionally with a PDF attached.
 *
 * - The ChatGPT-plan route ("Sign in with ChatGPT") only accepts streamed,
 *   unstored requests, takes `input` as a list of messages, and rejects
 *   `temperature`. chat/completions is not allowed there.
 * - xAI only accepts files here, not on chat/completions. It reads the file
 *   with a server-side tool whose output is also in the response, so only the
 *   final assistant message is used.
 */
async function callResponses(
  baseUrl: string,
  accessToken: string,
  model: string,
  prompt: string,
  options: { pdf?: PdfFile; stream: boolean },
): Promise<{ content: string; usage?: string }> {
  const userContent: Array<Record<string, string>> = [];
  if (options.pdf) {
    userContent.push({
      type: "input_file",
      filename: options.pdf.filename,
      file_data: `data:application/pdf;base64,${options.pdf.base64}`,
    });
  }
  userContent.push({ type: "input_text", text: prompt });

  const response = await fetch(`${baseUrl}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      model,
      store: false,
      stream: options.stream,
      instructions: SYSTEM_MESSAGE,
      input: [{ role: "user", content: userContent }],
      text: { format: { type: "json_object" } },
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    ztoolkit.log(`Responses API error: ${response.status} - ${raw}`);
    throw new Error(
      `API request failed: ${response.status} ${raw.slice(0, 200)}`,
    );
  }

  type Usage = { input_tokens?: number; output_tokens?: number };
  const formatUsage = (u: Usage | undefined) =>
    u
      ? `Input: ${u.input_tokens ?? 0}, Output: ${u.output_tokens ?? 0}`
      : undefined;

  if (!options.stream) {
    const data = JSON.parse(raw) as {
      output?: ResponsesOutputItem[];
      usage?: Usage;
      error?: { message?: string };
    };
    const content = finalMessageText(data.output);
    if (!content) {
      throw new Error(
        `No response from API${data.error?.message ? `: ${data.error.message}` : ""}`,
      );
    }
    return { content, usage: formatUsage(data.usage) };
  }

  // Server-sent events: one JSON object per "data:" line.
  let content = "";
  let completedText = "";
  let usage: string | undefined;
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    let ev: {
      type?: string;
      delta?: string;
      message?: string;
      response?: {
        error?: { message?: string };
        output?: ResponsesOutputItem[];
        usage?: Usage;
      };
    };
    try {
      ev = JSON.parse(line.slice(5));
    } catch {
      continue; // "[DONE]" or keep-alive
    }
    if (ev.type === "response.output_text.delta") {
      content += ev.delta ?? "";
    } else if (ev.type === "response.completed") {
      completedText = finalMessageText(ev.response?.output);
      usage = formatUsage(ev.response?.usage);
    } else if (ev.type === "response.failed" || ev.type === "error") {
      throw new Error(
        `Request failed: ${ev.response?.error?.message ?? ev.message ?? "unknown error"}`,
      );
    }
  }

  content = completedText || content;
  if (!content) throw new Error("No response from API");
  return { content, usage };
}

/**
 * Call Anthropic Messages API
 */
async function callAnthropic(
  apiKey: string,
  model: string,
  prompt: string,
): Promise<{ content: string; usage?: string }> {
  const response = await fetch(`${PROVIDERS.anthropic.baseUrl}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: SYSTEM_MESSAGE,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    ztoolkit.log(`Anthropic API error: ${response.status} - ${errorText}`);
    throw new Error(
      `API request failed: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as unknown as AnthropicResponse;

  if (!data.content || data.content.length === 0) {
    throw new Error("No response from Anthropic API");
  }

  const textBlock = data.content.find((b) => b.type === "text");
  if (!textBlock) {
    throw new Error("No text content in Anthropic response");
  }

  return {
    content: textBlock.text,
    usage: data.usage
      ? `Input: ${data.usage.input_tokens}, Output: ${data.usage.output_tokens}`
      : undefined,
  };
}

/**
 * Call Ollama native API (supports num_ctx for context window)
 */
async function callOllama(
  model: string,
  prompt: string,
): Promise<{ content: string; usage?: string }> {
  // Structured output schema — forces the model to return the correct fields
  const outputSchema = {
    type: "object",
    properties: {
      purpose: { type: "string" },
      methodology: { type: "string" },
      key_contributions: { type: "string" },
      results: { type: "string" },
      strengths_limitations: { type: "string" },
    },
    required: [
      "purpose",
      "methodology",
      "key_contributions",
      "results",
      "strengths_limitations",
    ],
  };

  const response = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_MESSAGE },
        { role: "user", content: prompt },
      ],
      format: outputSchema,
      stream: false,
      think: true,
      options: { num_ctx: 32768, temperature: 0.2 },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    ztoolkit.log(`Ollama API error: ${response.status} - ${errorText}`);
    throw new Error(
      `API request failed: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as unknown as {
    message: { role: string; content: string; thinking?: string };
    prompt_eval_count?: number;
    eval_count?: number;
  };

  if (!data.message || !data.message.content) {
    throw new Error("No response from Ollama");
  }

  if (data.message.thinking) {
    ztoolkit.log(`Thinking trace: ${data.message.thinking.slice(0, 200)}...`);
  }

  return {
    content: data.message.content,
    usage:
      data.prompt_eval_count != null
        ? `Prompt: ${data.prompt_eval_count}, Completion: ${data.eval_count ?? 0}`
        : undefined,
  };
}

/**
 * Fetch available models from the selected provider
 */
export async function fetchModels(
  apiKey: string,
  provider: ProviderId = "grok",
): Promise<ModelInfo[]> {
  if (provider === "anthropic") {
    return fetchAnthropicModels(apiKey);
  }

  if (provider === "gemini") {
    return fetchGeminiModels(apiKey);
  }

  if (provider === "openaiOAuth") {
    return fetchChatGPTModels(apiKey);
  }

  // OpenAI-compatible (Grok, Grok OAuth, OpenAI, Ollama)
  const baseUrl = PROVIDERS[provider].baseUrl;
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/models`, {
    method: "GET",
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch models: ${response.status} - ${errorText}`,
    );
  }

  const data = (await response.json()) as unknown as { data: ModelInfo[] };
  const models = data.data || [];
  if (provider === "grok" || provider === "grokOAuth") {
    // Image/video generation models cannot produce text summaries
    return models.filter((m) => !m.id.startsWith("grok-imagine"));
  }
  return models;
}

/**
 * Fetch the models a ChatGPT plan can use. The shape differs from the API-key
 * endpoint: `{ models: [{ slug, visibility }] }`; only "list" ones are selectable.
 */
async function fetchChatGPTModels(accessToken: string): Promise<ModelInfo[]> {
  const response = await fetch(`${PROVIDERS.openaiOAuth.baseUrl}/models`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch ChatGPT models: ${response.status} - ${errorText}`,
    );
  }

  const data = (await response.json()) as unknown as {
    models?: Array<{ slug?: string; visibility?: string }>;
  };
  return (data.models || [])
    .filter((m) => m.slug && m.visibility === "list")
    .map((m) => ({ id: m.slug as string, owned_by: "openai" }));
}

/**
 * Fetch models from Anthropic API
 */
async function fetchAnthropicModels(apiKey: string): Promise<ModelInfo[]> {
  const response = await fetch(
    `${PROVIDERS.anthropic.baseUrl}/models?limit=100`,
    {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch Anthropic models: ${response.status} - ${errorText}`,
    );
  }

  const data = (await response.json()) as unknown as {
    data: Array<{ id: string; display_name?: string }>;
  };
  return (data.data || []).map((m) => ({ id: m.id }));
}

/**
 * Fetch models from Gemini API (native endpoint)
 */
async function fetchGeminiModels(apiKey: string): Promise<ModelInfo[]> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
    { method: "GET" },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch Gemini models: ${response.status} - ${errorText}`,
    );
  }

  const data = (await response.json()) as unknown as {
    models: Array<{
      name: string;
      displayName: string;
      supportedGenerationMethods: string[];
    }>;
  };

  // Filter to models that support generateContent, strip "models/" prefix
  return (data.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => ({
      id: m.name.replace("models/", ""),
      owned_by: "google",
    }));
}
