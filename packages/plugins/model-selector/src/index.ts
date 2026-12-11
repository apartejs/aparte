/**
 * @aparte/plugin-model-selector
 *
 * Model + provider selector for aparté chat interfaces. Importing this module
 * registers the `<aparte-model-selector>` and `<aparte-reasoning-selector>` custom
 * elements as a side effect.
 */

export { AparteModelSelector } from './aparte-model-selector.js';
// The reasoning level of the selected model, among the ones it declares. Absent for a model that declares none.
export { AparteReasoningSelector } from './aparte-reasoning-selector.js';

// Re-export types for convenience
export type {
    AparteAIProvider,
    AparteAIModel,
    AparteModelConfig,
    AparteModelChangeEventDetail,
    AparteModelReasoning,
    AparteReasoningOption,
    AparteReasoning,
} from '@aparte/core';

// The element described for a framework wrapper — `createAparteElement(modelSelectorElement)` in React,
// `AparteVueElement<typeof modelSelectorElement>` and `AparteSvelteElement<typeof modelSelectorElement>` in Vue and
// Svelte. Data only, generated from the manifest: it defines nothing.
export { modelSelectorElement, reasoningSelectorElement } from './generated/element-specs.js';

// "Regenerate with…": a reply of the AI written again by another model. Off until called.
export { setupRegenerateWith } from './regenerate-with.js';
