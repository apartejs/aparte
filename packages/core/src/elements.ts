/**
 * `@aparte/core/elements`: each element's class, and the function that defines its tag, as 2.0 has them.
 *
 * In 1.x importing `@aparte/core` defines every element, and this entry imports it: a function here has
 * nothing left to do. Written today, `defineLauncher()` is the line 2.0 needs. A server resolves
 * `elements.node.ts`, where the same functions do nothing either.
 *
 * @packageDocumentation
 */
import './index.js';

export {
    AparteIcon,
    AparteElicitation,
    AparteChat,
    AparteChatBubble,
    AparteChatStatus,
    AparteChatViewport,
    AparteComposer,
    AparteComposerInput,
    AparteComposerSend,
    AparteComposerCancel,
    AparteComposerAttachments,
    AparteComposerAddAttachment,
    AparteComposerAction,
    AparteComposerToolbar,
    AparteConversationList,
    AparteSuggestions,
    AparteContext,
    AparteScrollRail,
    AparteSidebar,
    AparteSplit,
    AparteLauncher,
} from './index.js';

const defined = (): void => {};

/** `<aparte-icon>`, already defined in 1.x. */
export const defineIcon: () => void = defined;
/** `<aparte-elicitation>`, already defined in 1.x. */
export const defineElicitation: () => void = defined;
/** `<aparte-chat>`, already defined in 1.x. */
export const defineChat: () => void = defined;
/** `<aparte-chat-bubble>`, already defined in 1.x. */
export const defineChatBubble: () => void = defined;
/** `<aparte-chat-status>`, already defined in 1.x. */
export const defineChatStatus: () => void = defined;
/** `<aparte-chat-viewport>`, already defined in 1.x. */
export const defineChatViewport: () => void = defined;
/** `<aparte-composer>`, already defined in 1.x. */
export const defineComposer: () => void = defined;
/** `<aparte-composer-input>`, already defined in 1.x. */
export const defineComposerInput: () => void = defined;
/** `<aparte-composer-send>`, already defined in 1.x. */
export const defineComposerSend: () => void = defined;
/** `<aparte-composer-cancel>`, already defined in 1.x. */
export const defineComposerCancel: () => void = defined;
/** `<aparte-composer-attachments>`, already defined in 1.x. */
export const defineComposerAttachments: () => void = defined;
/** `<aparte-composer-add-attachment>`, already defined in 1.x. */
export const defineComposerAddAttachment: () => void = defined;
/** `<aparte-composer-action>`, already defined in 1.x. */
export const defineComposerAction: () => void = defined;
/** `<aparte-composer-toolbar>`, already defined in 1.x. */
export const defineComposerToolbar: () => void = defined;
/** `<aparte-conversation-list>`, already defined in 1.x. */
export const defineConversationList: () => void = defined;
/** `<aparte-suggestions>`, already defined in 1.x. */
export const defineSuggestions: () => void = defined;
/** `<aparte-context>`, already defined in 1.x. */
export const defineContext: () => void = defined;
/** `<aparte-scroll-rail>`, already defined in 1.x. */
export const defineScrollRail: () => void = defined;
/** `<aparte-sidebar>`, already defined in 1.x. */
export const defineSidebar: () => void = defined;
/** `<aparte-split>`, already defined in 1.x. */
export const defineSplit: () => void = defined;
/** `<aparte-launcher>`, already defined in 1.x. */
export const defineLauncher: () => void = defined;
/** The fourteen elements a chat is made of, already defined in 1.x. */
export const defineChatElements: () => void = defined;
/** The chat's, and what goes around it, already defined in 1.x. */
export const defineAllElements: () => void = defined;
