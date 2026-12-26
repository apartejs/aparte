/**
 * `@aparte/core/elements` where there is no page: a server, a worker. The functions do nothing, since
 * there is no `customElements`, and the classes are types, since each extends `HTMLElement`.
 *
 * @packageDocumentation
 */
export type {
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
} from './index.node.js';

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
