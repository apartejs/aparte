/**
 * Vendor DATA for well-known OpenAI-compatible endpoints, one export each: what
 * `@aparte/provider-openai-compat/presets` serves, and what `presets` gathers.
 *
 * A preset is nothing but an `OpenAICompatProviderOptions` literal: base URL +
 * branding (icon/color/helpUrl) carried over from the retired per-vendor
 * packages. No code varies per vendor — that is the whole point.
 *
 * ```ts
 * import { MISTRAL } from '@aparte/provider-openai-compat/presets';
 * aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider(MISTRAL));
 * ```
 *
 * One export each, so an app that takes one leaves the others out of its bundle: nothing here
 * may run when the file loads, or a bundler has to keep it.
 *
 * Local servers (LM Studio, Ollama) are served through their OpenAI-compat
 * `/v1` endpoints — same format, `isLocal` just relaxes the key requirement.
 */

import type { OpenAICompatProviderOptions } from './index.js';

export const OPENAI: OpenAICompatProviderOptions = {
    id: 'openai',
    baseURL: 'https://api.openai.com/v1',
    name: 'OpenAI',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"/><path d="M12 6v6l4 2"/></svg>`,
    color: '#10a37f',
    description: 'GPT-4o, GPT-4 Turbo, and the O1 reasoning models',
    helpUrl: 'https://platform.openai.com/api-keys',
    // OpenAI's own API takes a participant name: who wrote a message reaches the model.
    sendNames: true,
    maxTokensField: 'max_completion_tokens',
};

export const MISTRAL: OpenAICompatProviderOptions = {
    id: 'mistral',
    baseURL: 'https://api.mistral.ai/v1',
    name: 'Mistral AI',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l4 22-4-8-4 8 4-22z"/></svg>`,
    color: '#fd7e14',
    description: 'European AI: Mistral Large, Mixtral, Codestral',
    helpUrl: 'https://console.mistral.ai/api-keys/',
};

export const ZAI: OpenAICompatProviderOptions = {
    id: 'zai',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    name: 'Z.ai (Zhipu)',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
    color: '#6366f1',
    description: "Access Zhipu AI's free GLM models",
    hasFreeModels: true,
    helpUrl: 'https://open.bigmodel.cn',
};

/** The page's origin, or nothing where there is no page. Read in a call a bundler may drop. */
const pageOrigin = (): string => globalThis.location?.origin ?? '';

export const OPENROUTER: OpenAICompatProviderOptions = {
    id: 'openrouter',
    baseURL: 'https://openrouter.ai/api/v1',
    name: 'OpenRouter',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>`,
    color: '#000000',
    description: 'Access 100+ AI models through a single API',
    hasFreeModels: true,
    helpUrl: 'https://openrouter.ai/keys',
    // OpenRouter attribution headers (sent on chat + model fetch).
    extraHeaders: {
        'HTTP-Referer': /* @__PURE__ */ pageOrigin(),
        'X-Title': 'aparté',
    },
    // OpenRouter's own field: `reasoning: { effort }` for a word, `{ max_tokens }` for a budget
    // (it turns one into the other for a model that takes only the other).
    reasoning: (value) => ({ reasoning: typeof value === 'number' ? { max_tokens: value } : { effort: value } }),
};

// Perplexity's Sonar models answer from a web search and cite what they read: the sources
// arrive as `citations` / `search_results` on the chunk and the text carries `[1]`, `[2]`
// markers, which this adapter turns into a `sources` event. There is no `GET /models` to
// ask, so the list is declared here and both `getModels()` and `fetchModels()` serve it.
// The icon is generic line art (a magnifier), not their mark.
export const PERPLEXITY: OpenAICompatProviderOptions = {
    id: 'perplexity',
    baseURL: 'https://api.perplexity.ai',
    name: 'Perplexity',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>`,
    color: '#20808d',
    description: 'Sonar models that search the web and cite their sources',
    helpUrl: 'https://www.perplexity.ai/settings/api',
    listsModels: false,
    models: [
        { id: 'sonar', name: 'Sonar', capabilities: ['streaming'] },
        { id: 'sonar-pro', name: 'Sonar Pro', capabilities: ['streaming'] },
        { id: 'sonar-reasoning-pro', name: 'Sonar Reasoning Pro', capabilities: ['streaming'] },
        { id: 'sonar-deep-research', name: 'Sonar Deep Research', capabilities: ['streaming'] },
    ],
};

export const LMSTUDIO: OpenAICompatProviderOptions = {
    id: 'lmstudio',
    baseURL: 'http://localhost:1234/v1',
    name: 'LM Studio',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6H9z"/><path d="M9 1h1v3h-1zM14 1h1v3h-1zM9 20h1v3h-1zM14 20h1v3h-1zM20 9h3v1h-3zM20 14h3v1h-3zM1 9h3v1H1zM1 14h3v1H1z"/></svg>`,
    color: '#444444',
    description: 'Run LLMs locally with the LM Studio app',
    hasFreeModels: true,
    isLocal: true,
    server: 'lmstudio',
    helpUrl: 'https://lmstudio.ai/',
};

// Ollama through its OpenAI-compat endpoint (`/v1`), NOT its native `/api/chat`.
// Same chat-completions format as everyone else; the native-protocol niceties
// (inline base64 images, Ollama-shaped tool calls, keep_alive) don't apply —
// see the README's Ollama section for the behavioural delta.
export const OLLAMA: OpenAICompatProviderOptions = {
    id: 'ollama',
    baseURL: 'http://localhost:11434/v1',
    name: 'Ollama',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 0 1 10 10 10 10 0 0 1-10 10 10 10 0 0 1-10-10 10 10 0 0 1 10-10zM12 11l4 2-4 2-4-2 4-2zM12 6v5M12 15v3"/></svg>`,
    color: '#57534e',
    description: 'Run LLMs locally — free and fully private',
    hasFreeModels: true,
    isLocal: true,
    server: 'ollama',
    helpUrl: 'https://ollama.com/',
};

// llama.cpp's `llama-server` and vLLM both serve `/v1/chat/completions` on their own
// port. The icons are generic line art (a chip, a stack of layers), not either project's mark.
export const LLAMACPP: OpenAICompatProviderOptions = {
    id: 'llamacpp',
    baseURL: 'http://localhost:8080/v1',
    name: 'llama.cpp',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h2M7 12h6M7 15h4"/></svg>`,
    color: '#64748b',
    description: 'Run GGUF models locally with llama-server',
    hasFreeModels: true,
    isLocal: true,
    server: 'llamacpp',
    helpUrl: 'https://github.com/ggml-org/llama.cpp',
    // A token budget as `llama-server` reads it per request; a word goes as `reasoning_effort`.
    reasoning: (value) => (typeof value === 'number' ? { reasoning_budget_tokens: value } : undefined),
};

export const VLLM: OpenAICompatProviderOptions = {
    id: 'vllm',
    baseURL: 'http://localhost:8000/v1',
    name: 'vLLM',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>`,
    color: '#6b7280',
    description: 'Serve open models from your own GPU with vLLM',
    hasFreeModels: true,
    isLocal: true,
    server: 'vllm',
    helpUrl: 'https://docs.vllm.ai/',
    // A token budget as vLLM reads it per request (with a `--reasoning-parser`); a word goes as
    // `reasoning_effort`.
    reasoning: (value) => (typeof value === 'number' ? { thinking_token_budget: value } : undefined),
};
