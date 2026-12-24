/**
 * `@aparte/react-native` — an AI chat screen for Expo apps, drawn with native components over
 * core's `AparteChatSession`. The session holds the conversation, its turns and what waits for the
 * person; nothing here decides anything about them.
 *
 * Experimental: a name may change in a 0.x.
 */
export { AparteChat, type AparteChatProps } from './chat.js';
export { useChatSession, useSessionSnapshot, useChatMessage, type UseChatSessionOptions } from './hooks.js';
export { AparteMarkdown, type AparteMarkdownProps } from './markdown.js';
export { aparteLightTheme, aparteDarkTheme, type AparteTheme } from './theme.js';
export { keyValueStorage, type AparteKeyValue } from './storage.js';
export type { AparteNativeKit } from './kit.js';
