/**
 * aparté Svelte wrapper — Svelte 4 AND 5, from one shipped source.
 *
 * The package publishes its `.svelte` files rather than a prebuilt bundle, so the
 * consumer's own compiler handles them: no prebuilt artifact can serve both majors.
 * Both are proven in a browser (`apps/examples/svelte4` and `svelte5`).
 */

// What is written in Svelte 4's syntax leaves in 2.0, where the root is what `/runes` is today.
export {
    /** @deprecated In Svelte 4's syntax, which leaves in 2.0: import it from `@aparte/svelte/runes`, in Svelte 5. */
    default as AparteChat,
} from './AparteChat.svelte';

// Idiomatic ergonomics: a store factory that owns the messages store.
export {
    /** @deprecated Leaves in 2.0: hold the messages in `$state`, with `<AparteChat bind:messages />` from `@aparte/svelte/runes`. */
    createAparteChat,
} from './stores/aparteChat.js';
export type {
    /** @deprecated Leaves in 2.0 with `createAparteChat`: hold the messages in `$state`, with `<AparteChat bind:messages />` from `@aparte/svelte/runes`. */
    AparteChatStore,
} from './stores/aparteChat.js';
// The imperative surface `<AparteChat>` exposes (its `export function`s),
// re-exported straight from `@aparte/core` — the single source of truth. It used
// to be aliased here as `AparteChatInstance` and as `AparteChatHandle` in React:
// one contract wearing three names in a suite that ships all four together.
export type { AparteChatImperativeApi } from '@aparte/core';

// Annex: client lifecycle, reactive conversation manager, universal proxy.
export { createAparteClient } from './stores/aparteClient.js';
export {
    /** @deprecated Leaves in 2.0: use `createConversations`, from `@aparte/svelte/runes`. */
    createConversationManager,
} from './stores/conversationManager.js';
export {
    /** @deprecated In Svelte 4's syntax, which leaves in 2.0: import it from `@aparte/svelte/runes`, in Svelte 5. */
    default as AparteUi,
} from './AparteUi.svelte';
export type { AparteUiProps, AparteUiHandle } from './types.js';

export type {
    AparteMessage,
    AparteSendEventDetail,
    AparteActionEventDetail,
    AparteSegment,
    AparteTextSegment,
    AparteCodeSegment,
    AparteThinkingSegment
} from './types.js';

// Custom-element types for Svelte templates: every element of core, typed (see elements.ts).
export type { AparteSvelteElements, AparteSvelteElement } from './elements.js';
