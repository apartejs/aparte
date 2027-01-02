/**
 * aparté Angular wrapper
 * Standalone components + services over the framework-agnostic web components.
 */

// Configuration (a standalone provider function — no NgModule).
export { provideAparte, APARTE_CONFIG_TOKEN } from './lib/provide-aparte';
export type { ProvideAparteOptions, ApartePluginLoader } from './lib/provide-aparte';

// Components (standalone — import them directly).
export { AparteChatComponent } from './lib/aparte-chat.component';
export { AparteBubbleDirective } from './lib/aparte-bubble.directive';
// Your templates in tool calls and segments.
export { AparteToolUIDirective, AparteSegmentUIDirective } from './lib/aparte-tool-ui.directive';
export { AparteViewUIDirective } from './lib/aparte-view-ui.directive';
export { AparteUiComponent } from './lib/aparte-ui.component';
export type { AparteUiHandle, AparteUiProps } from './lib/aparte-ui.component';

// Typed directives, one per element: the real tag in the template with typed Inputs and
// one Output per event. GENERATED from core's custom-elements manifest at build time —
// hand-written, they were a parallel structure that nothing watched, so an attribute
// added to an element would be typed in the other three wrappers and silently missing
// here. `<aparte-ui>` stays for an element aparté does not define.
// A star, not a list: the list was hand-written under a comment explaining why the
// generator exists, and it omitted three of the twenty generated directives
// (`AparteContextDirective`, `AparteIconDirective`, `AparteSuggestionsDirective`) — the
// parallel structure nothing watched, again. The module exports only the directives
// and `APARTE_ELEMENT_DIRECTIVES`; its base class is deliberately unexported there.
export * from './generated/element.directives';

// Annex: client lifecycle + reactive conversation manager.
export { AparteAiService, APARTE_CLIENT_OPTIONS } from './lib/aparte-ai.service';
export { ConversationManagerService } from './lib/conversation-manager.service';
export { chatMessage, injectChatSession, sessionSnapshot } from './lib/chat-session';
export type { InjectChatSessionOptions } from './lib/chat-session';

// Public types — re-exported from `@aparte/core`, the single source of truth
// (the component used to re-declare `AparteMessage`/`AparteSendEventDetail` locally).
export type {
    AparteMessage,
    AparteSendEventDetail,
    AparteActionEventDetail,
    AparteSegment,
    AparteTextSegment,
    AparteCodeSegment,
    AparteThinkingSegment,
    // The imperative surface every wrapper exposes. Angular alone used to omit it,
    // while React and the other two each aliased it under a name of their own.
    AparteChatImperativeApi,
    // What `let-tool` holds in an `aparteToolUI` template.
    AparteToolCallView,
    // And `let-view` in an `aparteViewUI` template.
    AparteView,
} from '@aparte/core';

// Re-export aparteGlobalConfig for direct access (config without `provideAparte`).
export { aparteGlobalConfig } from '@aparte/core';
