/**
 * `@aparte/svelte/runes` — the Svelte 5 components: runes, snippets, a bindable `messages`,
 * callback props. The Svelte 4 components stay at the package root.
 */
export { default as AparteChat } from './AparteChat.svelte';
export { default as AparteUi } from './AparteUi.svelte';
// Your components in tool calls and segments: a snippet, mounted with your contexts.
export { default as AparteToolUI } from './AparteToolUI.svelte';
export { default as AparteSegmentUI } from './AparteSegmentUI.svelte';
export type { AparteToolCallView } from '@aparte/core';
export { AparteConversations, createConversations } from './conversations.svelte.js';
export type { AparteUiProps, AparteUiHandle } from '../types.js';
export type { AparteChatProps } from './types.js';
export type { AparteChatImperativeApi } from '@aparte/core';
export { createAparteClient } from '../stores/aparteClient.js';
export { createAparteSession, sessionMessage, sessionSnapshot } from './chat-session.svelte.js';
export type { AparteSessionSetup } from './chat-session.svelte.js';
export type {
    AparteMessage,
    AparteSendEventDetail,
    AparteActionEventDetail,
    AparteSegment,
    AparteTextSegment,
    AparteCodeSegment,
    AparteThinkingSegment,
} from '../types.js';
// Every element of core typed in a Svelte template — this entry alone must bring it.
export type { AparteSvelteElements, AparteSvelteElement } from '../elements.js';
