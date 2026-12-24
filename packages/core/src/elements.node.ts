/**
 * `@aparte/core/elements` where there is no page: a server, a worker, React Native.
 *
 * The same names, so that one import line works on both sides: the functions do nothing, since there
 * is no `customElements` to define a tag in, and the classes are types, since each extends
 * `HTMLElement`.
 *
 * @packageDocumentation
 */
// Types alone, as in the page's entry: `querySelector('aparte-…')` and an event's `detail`.
import './types/event-map.js';
import './types/element-map.js';
export type { AparteIcon } from './primitives/icon/aparte-icon.js';
export type { AparteElicitation } from './components/elicitation/aparte-elicitation.js';
export type { AparteChat } from './components/chat/aparte-chat.js';
export type { AparteChatBubble } from './components/bubble/aparte-chat-bubble.js';
export type { AparteChatStatus } from './components/status/aparte-chat-status.js';
export type { AparteChatViewport } from './components/viewport/aparte-chat-viewport.js';
export type { AparteComposer } from './components/composer/aparte-composer.js';
export type { AparteComposerInput } from './components/composer/aparte-composer-input.js';
export type { AparteComposerSend } from './components/composer/aparte-composer-send.js';
export type { AparteComposerCancel } from './components/composer/aparte-composer-cancel.js';
export type { AparteComposerAttachments } from './components/composer/aparte-composer-attachments.js';
export type { AparteComposerAddAttachment } from './components/composer/aparte-composer-add-attachment.js';
export type { AparteComposerAction } from './components/composer/aparte-composer-action.js';
export type { AparteComposerToolbar } from './components/composer/aparte-composer-toolbar.js';
export type { AparteConversationList } from './components/conversation-list/aparte-conversation-list.js';
export type { AparteSuggestions } from './components/suggestions/aparte-suggestions.js';
export type { AparteContext } from './components/context/aparte-context.js';
export type { AparteScrollRail } from './components/scroll-rail/aparte-scroll-rail.js';
export type { AparteSidebar } from './components/sidebar/aparte-sidebar.js';
export type { AparteSplit } from './components/split/aparte-split.js';
export type { AparteLauncher } from './components/launcher/aparte-launcher.js';

const noPage = (): void => {};

export const defineIcon: () => void = noPage;
export const defineElicitation: () => void = noPage;
export const defineChat: () => void = noPage;
export const defineChatBubble: () => void = noPage;
export const defineChatStatus: () => void = noPage;
export const defineChatViewport: () => void = noPage;
export const defineComposer: () => void = noPage;
export const defineComposerInput: () => void = noPage;
export const defineComposerSend: () => void = noPage;
export const defineComposerCancel: () => void = noPage;
export const defineComposerAttachments: () => void = noPage;
export const defineComposerAddAttachment: () => void = noPage;
export const defineComposerAction: () => void = noPage;
export const defineComposerToolbar: () => void = noPage;
export const defineConversationList: () => void = noPage;
export const defineSuggestions: () => void = noPage;
export const defineContext: () => void = noPage;
export const defineScrollRail: () => void = noPage;
export const defineSidebar: () => void = noPage;
export const defineSplit: () => void = noPage;
export const defineLauncher: () => void = noPage;
export const defineChatElements: () => void = noPage;
export const defineAllElements: () => void = noPage;
