// Components barrel export
export { AparteChat, type AparteMessageLayout } from './chat/index.js';
export { AparteChatBubble, populateBubbleFromMessage } from './bubble/index.js';
export type { SyncableBubble } from './bubble/index.js';
export { AparteChatStatus } from './status/index.js';
export { AparteChatViewport } from './viewport/index.js';

// Composer primitives
export { AparteComposer, AparteComposerInput, AparteComposerSend, AparteComposerCancel, AparteComposerAttachments, AparteComposerAddAttachment, AparteComposerAction, AparteComposerToolbar } from './composer/index.js';
export type { AparteComposerEventMap, AparteComposerEventType, AparteComposerState, AparteComposerChangeEventDetail, AparteComposerLayout, AparteComposerPanelMode, AparteQueuedMessage, AparteTypeToFocus, AparteActionClickEventDetail } from './composer/index.js';

// Conversation list primitive
export { AparteConversationList, APARTE_CONVERSATION_DRAG_TYPE } from './conversation-list/index.js';
export type { AparteConversationListItem, AparteConversationMetaRenderer, AparteConversationSelectDetail, AparteConversationDeleteDetail, AparteConversationArchiveDetail, AparteConversationPinDetail, AparteConversationRenameDetail, AparteConversationStatus, AparteConversationStatusDetail, AparteConversationGroup, AparteConversationMoveDetail } from './conversation-list/index.js';

// Prompt starters
export { AparteSuggestions, setupSuggestionBlocks, SUGGESTIONS_BLOCK_LANGUAGE } from './suggestions/index.js';
export type { AparteSuggestion, AparteSuggestionEventDetail } from './suggestions/index.js';

// Context-window gauge
export { AparteContext } from './context/index.js';
export type { AparteContextLevel, AparteContextThresholdEventDetail } from './context/index.js';

// The ticks beside the transcript
export { AparteScrollRail } from './scroll-rail/index.js';
export type { AparteScrollRailJumpDetail, AparteScrollRailEvery } from './scroll-rail/index.js';

// The shell's column
export { AparteSidebar } from './sidebar/index.js';
export type { AparteSidebarToggleDetail } from './sidebar/index.js';

// The shell's seam
export { AparteSplit } from './split/index.js';
export type { AparteSplitResizeDetail } from './split/index.js';

// A page beside the chat
export { AparteBrowser } from './browser/index.js';
export type { AparteBrowserNavigateDetail, AparteBrowserPage, AparteBrowserPoint, AparteBrowserStart } from './browser/index.js';
// What goes beside the chat, a tab each
export { AparteViews, registerView } from './views/index.js';
export type { AparteOpenView, AparteView, AparteViewChange, AparteViewCloseDetail, AparteViewInit, AparteViewItem, AparteViewMounted, AparteViewOpen, AparteViewsCause, AparteViewsChangeDetail, AparteViewsState, AparteViewType } from './views/index.js';

// The chat that floats in a corner
export { AparteLauncher } from './launcher/index.js';
export type { AparteLauncherToggleDetail } from './launcher/index.js';
