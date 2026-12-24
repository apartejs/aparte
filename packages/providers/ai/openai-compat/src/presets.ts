/**
 * Vendor presets for `createOpenAICompatProvider`: data, plus the `reasoning` writer of a
 * server that reads a level its own way (OpenRouter's object, llama.cpp's and vLLM's budgets).
 *
 * ```ts
 * aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider(presets.MISTRAL));
 * ```
 *
 * The exports of `vendors.ts` as one name, not an object made of them: Vite and webpack then keep
 * the presets an app names and leave the others out. esbuild keeps them all, which is what
 * `@aparte/provider-openai-compat/presets` is for.
 */
export * as presets from './vendors.js';
