/**
 * `@aparte/core/elements` where there is no page: a server, a worker, React Native.
 *
 * The same names, so that a call works on both sides: the functions do nothing, since there is no
 * `customElements` to define a tag in, and the classes are types, since each extends `HTMLElement`.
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
export type { AparteViews } from './components/views/aparte-views.js';
export type { AparteBrowser } from './components/browser/aparte-browser.js';
export type { AparteLauncher } from './components/launcher/aparte-launcher.js';

let said = false;

/**
 * Nothing to do without a page. A `customElements` here is a test runner's: it runs on Node, so it
 * took this file, and jsdom brought the DOM. Said once, unless the tag exists already.
 */
const noPage = (tag: string) => (): void => {
    if (said || typeof customElements === 'undefined' || customElements.get(tag)) return;
    said = true;
    console.warn(
        `[aparte] A DOM is present but '@aparte/core/elements' resolved to its DOM-free entry, so <${tag}> stays undefined. `
            + "Test runners hit this: they run on Node. Write `import '@aparte/core/browser'` in the setup file of your tests: "
            + 'it defines every element.',
    );
};

export const defineIcon: () => void = noPage('aparte-icon');
export const defineElicitation: () => void = noPage('aparte-elicitation');
export const defineChat: () => void = noPage('aparte-chat');
export const defineChatBubble: () => void = noPage('aparte-chat-bubble');
export const defineChatStatus: () => void = noPage('aparte-chat-status');
export const defineChatViewport: () => void = noPage('aparte-chat-viewport');
export const defineComposer: () => void = noPage('aparte-composer');
export const defineComposerInput: () => void = noPage('aparte-composer-input');
export const defineComposerSend: () => void = noPage('aparte-composer-send');
export const defineComposerCancel: () => void = noPage('aparte-composer-cancel');
export const defineComposerAttachments: () => void = noPage('aparte-composer-attachments');
export const defineComposerAddAttachment: () => void = noPage('aparte-composer-add-attachment');
export const defineComposerAction: () => void = noPage('aparte-composer-action');
export const defineComposerToolbar: () => void = noPage('aparte-composer-toolbar');
export const defineConversationList: () => void = noPage('aparte-conversation-list');
export const defineSuggestions: () => void = noPage('aparte-suggestions');
export const defineContext: () => void = noPage('aparte-context');
export const defineScrollRail: () => void = noPage('aparte-scroll-rail');
export const defineSidebar: () => void = noPage('aparte-sidebar');
export const defineSplit: () => void = noPage('aparte-split');
export const defineViews: () => void = noPage('aparte-views');
export const defineBrowser: () => void = noPage('aparte-browser');
export const defineLauncher: () => void = noPage('aparte-launcher');
export const defineChatElements: () => void = noPage('aparte-chat');
export const defineAllElements: () => void = noPage('aparte-chat');
