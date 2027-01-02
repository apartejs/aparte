/**
 * `@aparte/svelte`: the chat for Svelte 5 — runes, snippets, a bindable `messages`, callback props.
 *
 * The package publishes its `.svelte` files rather than a prebuilt bundle, so the consumer's own
 * compiler handles them. `@aparte/svelte/runes`, where these lived in 1.x beside a component in
 * Svelte 4's syntax, is another name for this entry.
 */
export { default as AparteChat } from './runes/AparteChat.svelte';
export { default as AparteUi } from './runes/AparteUi.svelte';
// Your components in tool calls and segments: a snippet, mounted with your contexts.
export { default as AparteToolUI } from './runes/AparteToolUI.svelte';
export { default as AparteSegmentUI } from './runes/AparteSegmentUI.svelte';
// And as a view beside the chat, a tab each.
export { default as AparteViewUI } from './runes/AparteViewUI.svelte';
export type { AparteToolCallView, AparteView } from '@aparte/core';
export { AparteConversations, createConversations } from './runes/conversations.svelte.js';
export type { AparteUiProps, AparteUiHandle } from './types.js';
export type { AparteChatProps } from './runes/types.js';
export type { AparteChatImperativeApi } from '@aparte/core';
export { createAparteClient } from './runes/client.js';
export { createAparteSession, sessionMessage, sessionSnapshot } from './runes/chat-session.svelte.js';
export type { AparteSessionSetup } from './runes/chat-session.svelte.js';
export type {
    AparteMessage,
    AparteSendEventDetail,
    AparteActionEventDetail,
    AparteSegment,
    AparteTextSegment,
    AparteCodeSegment,
    AparteThinkingSegment,
} from './types.js';
// Every element of core typed in a Svelte template: this entry alone brings it.
export type { AparteSvelteElements, AparteSvelteElement } from './elements.js';
