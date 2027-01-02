/**
 * `@aparte/core/elements`: each element's class, and the function that defines its tag.
 *
 * Importing this file defines nothing, so a bundler keeps the elements an app names and drops the
 * others. The root defines the chat's, `/all` the rest; a page that shows one of those takes it from here.
 * A server and React Native resolve `elements.node.ts`, where the same functions do nothing.
 *
 * @packageDocumentation
 */
import './types/event-map.js';
import './types/element-map.js';
import { listenForEscape } from './utils/escape-key.js';
import { drawnByAnother } from './utils/other-version.js';
import { warnOnce } from './roles/page.js';
import { defineIcon } from './primitives/icon/aparte-icon.js';
import { defineElicitation } from './components/elicitation/aparte-elicitation.js';
import { defineChat } from './components/chat/aparte-chat.js';
import { defineChatBubble } from './components/bubble/aparte-chat-bubble.js';
import { defineChatStatus } from './components/status/aparte-chat-status.js';
import { defineChatViewport } from './components/viewport/aparte-chat-viewport.js';
import { defineComposer } from './components/composer/aparte-composer.js';
import { defineComposerInput } from './components/composer/aparte-composer-input.js';
import { defineComposerSend } from './components/composer/aparte-composer-send.js';
import { defineComposerCancel } from './components/composer/aparte-composer-cancel.js';
import { defineComposerAttachments } from './components/composer/aparte-composer-attachments.js';
import { defineComposerAddAttachment } from './components/composer/aparte-composer-add-attachment.js';
import { defineComposerAction } from './components/composer/aparte-composer-action.js';
import { defineComposerToolbar } from './components/composer/aparte-composer-toolbar.js';
import { defineConversationList } from './components/conversation-list/aparte-conversation-list.js';
import { defineSuggestions } from './components/suggestions/aparte-suggestions.js';
import { defineContext } from './components/context/aparte-context.js';
import { defineScrollRail } from './components/scroll-rail/aparte-scroll-rail.js';
import { defineSidebar } from './components/sidebar/aparte-sidebar.js';
import { defineSplit } from './components/split/aparte-split.js';
import { defineViews } from './components/views/aparte-views.js';
import { defineBrowser } from './components/browser/aparte-browser.js';
import { defineLauncher } from './components/launcher/aparte-launcher.js';

export { AparteIcon, defineIcon } from './primitives/icon/aparte-icon.js';
export { AparteElicitation, defineElicitation } from './components/elicitation/aparte-elicitation.js';
export { AparteChat, defineChat } from './components/chat/aparte-chat.js';
export { AparteChatBubble, defineChatBubble } from './components/bubble/aparte-chat-bubble.js';
export { AparteChatStatus, defineChatStatus } from './components/status/aparte-chat-status.js';
export { AparteChatViewport, defineChatViewport } from './components/viewport/aparte-chat-viewport.js';
export { AparteComposer, defineComposer } from './components/composer/aparte-composer.js';
export { AparteComposerInput, defineComposerInput } from './components/composer/aparte-composer-input.js';
export { AparteComposerSend, defineComposerSend } from './components/composer/aparte-composer-send.js';
export { AparteComposerCancel, defineComposerCancel } from './components/composer/aparte-composer-cancel.js';
export { AparteComposerAttachments, defineComposerAttachments } from './components/composer/aparte-composer-attachments.js';
export { AparteComposerAddAttachment, defineComposerAddAttachment } from './components/composer/aparte-composer-add-attachment.js';
export { AparteComposerAction, defineComposerAction } from './components/composer/aparte-composer-action.js';
export { AparteComposerToolbar, defineComposerToolbar } from './components/composer/aparte-composer-toolbar.js';
export { AparteConversationList, defineConversationList } from './components/conversation-list/aparte-conversation-list.js';
export { AparteSuggestions, defineSuggestions } from './components/suggestions/aparte-suggestions.js';
export { AparteContext, defineContext } from './components/context/aparte-context.js';
export { AparteScrollRail, defineScrollRail } from './components/scroll-rail/aparte-scroll-rail.js';
export { AparteSidebar, defineSidebar } from './components/sidebar/aparte-sidebar.js';
export { AparteSplit, defineSplit } from './components/split/aparte-split.js';
export { AparteViews, defineViews } from './components/views/aparte-views.js';
export { AparteBrowser, defineBrowser } from './components/browser/aparte-browser.js';
export { AparteLauncher, defineLauncher } from './components/launcher/aparte-launcher.js';

/**
 * Define the fourteen elements a chat is made of. A tag that is already taken is left alone, so
 * calling it twice, or beside another copy of core, is fine.
 *
 * The order is the one a page has always seen: defining a tag upgrades what the page already
 * holds, so a chat finds its icons and its question panel upgraded.
 */
export function defineChatElements(): void {
    // Before an app opens the dialog it may put the chat in.
    listenForEscape();
    defineIcon();
    defineElicitation();
    defineChat();
    defineChatBubble();
    defineChatStatus();
    defineChatViewport();
    defineComposer();
    defineComposerInput();
    defineComposerSend();
    defineComposerCancel();
    defineComposerAttachments();
    defineComposerAddAttachment();
    defineComposerAction();
    defineComposerToolbar();
    if (drawnByAnother()) warnOnce('Two versions of aparté are on this page, and the other one defined the elements first: it draws the chats, without your kit. Load this one first, or move both to one version.');
}

/** Define the twenty-three elements of this entry: a chat's, and what goes around it. */
export function defineAllElements(): void {
    defineChatElements();
    defineConversationList();
    defineSuggestions();
    defineContext();
    defineScrollRail();
    defineSidebar();
    defineSplit();
    defineViews();
    defineBrowser();
    defineLauncher();
}
