/**
 * @aparte/core — Node.js / SSR-safe entry point.
 *
 * Resolved via the `node` export condition, so `import '@aparte/core'` in Node
 * (Next.js / Nuxt / Angular Universal / SvelteKit server, tsx, CLI tools) loads
 * THIS module instead of the browser entry — and via `worker`, `workerd`,
 * `edge-light`, `deno` and `bun` for a Cloudflare Worker, an edge route or a
 * `target: 'webworker'` build. A worker built with the page's conditions imports it
 * by name, as `@aparte/core/headless`. It exposes the same public API
 * surface MINUS the Web Components and CSS side-effects — importing the real
 * `index.ts` in Node throws `HTMLElement is not defined` because the custom
 * elements extend `HTMLElement` at module scope.
 *
 * Everything re-exported here is DOM-free at import time. Custom-element CLASSES
 * (AparteChatBubble, AparteComposer*, …) are intentionally NOT exported
 * as runtime values — they only exist in the browser build. Their TYPES are
 * re-exported (types are erased, so they never pull DOM at runtime), which keeps
 * TypeScript consumers fully typed on the server; `registerAllComponents()` is a
 * no-op here (there is nothing to register without a DOM).
 */

// ── Types (erased at runtime — always safe, mirror index.ts) ────────────────
export type {
    AparteBubbleRole,
    AparteMessage,
    AparteAuthor,
    AparteMessageKind,
    AparteContextSummary,
    AparteCompactor,
    AparteCompactorRequest,
    AparteCompactorOutcome,
    AparteCompactorReason,
    AparteContentParser,
    AparteStreamBlock,
    AparteStreamBlockMatch,
    AparteSendEventDetail,
    AparteViewportConfig,
    AparteInputConfig,
    AparteThemeVariables,
    AparteStatus,
    AparteAttachment,
    AparteBubbleActionsConfig,
    AparteTurnSummaryOptions,
    AparteTurnLabelContext,
    AparteComposerToken,
    AparteAttachmentState,
    AparteMessageToken,
    AparteDeferredCall,
    AparteComposerCaret,
    AparteBubbleActionName,
    AparteSegment,
    AparteSegmentTypes,
    AparteSegmentType,
    AparteTextSegment,
    AparteSource,
    AparteCitation,
    AparteThinkingSegment,
    AparteCodeSegment,
    AparteSegmentRenderer,
    AparteSegmentMount,
    AparteCustomSegment,
    AparteToolCallSegment,
    AparteActivitySegment,
    AparteActivityRenderer,
    // The same five the browser barrel gained, and they belong here for the same reason:
    // a type has no DOM. `AparteSegmentBase` is the constraint on the exported
    // `AparteSegmentRenderer<T>`, so an SSR consumer writing a renderer for a segment type
    // of its own could not name what it extends. `check:node-barrel-types` is what caught
    // the omission — the browser barrel alone would have compiled fine and failed on the
    // `node` condition only.
    AparteSegmentBase,
    AparteSegmentDefaults,
    AparteSegmentTiming,
    AparteErrorSegment,
    // The detail of the `aparte-segment-update` event. It reached types/index.ts and
    // stopped there — and types/index.ts is not an entry point, so a consumer could
    // bind the event (it is in the published event table) and never name its detail.
    AparteSegmentUpdateEventDetail,
    AparteAIProvider,
    AparteAIModel,
    AparteAIProviderConfigField,
    AparteAIProviderMetadata,
    AparteAIProviderConfigSchema,
    AparteModelConfig,
    AparteModelReasoning,
    AparteReasoningOption,
    ModelStatus,
    ModelLoadProgress,
    AparteModelChangeEventDetail,
    AparteApprovalModeChangeEventDetail,
    AparteMessageDoneEventDetail,
    AparteMessageStartEventDetail,
    AparteMessageErrorEventDetail,
    AparteMessageAbortedEventDetail,
    AparteMessagePausedEventDetail,
    AparteTranscriptChangeEventDetail,
    AparteMessageResumedEventDetail,
    AparteAbortEventDetail,
    AparteCompactEventDetail,
    AparteCompactDoneEventDetail,
    AparteCompactStartEventDetail,
    AparteCompactErrorEventDetail,
    AparteAttachmentPreviewEventDetail,
    AparteLinkClickEventDetail,
    AparteMessageInfoEventDetail,
    AparteSiblingInfo,
    AparteBranchNavigateEventDetail,
    ApartePathChangedEventDetail,
    AparteRetryEventDetail,
    AparteContinueEventDetail,
    AparteEditEventDetail,
    AparteFeedbackEventDetail,
    AparteFeedbackReasonEventDetail,
    AparteCollectCommandsEventDetail,
    AparteTriggerSelectEventDetail,
    AparteCommand,
    AparteCommandScope,
    AparteCommandContext,
    AparteActionEventDetail,
    AparteChatRequest,
    AparteReasoning,
    AparteRequestMeta,
    AparteChatResponse,
    AparteChatMessage,
    AparteContentPart,
    AparteTextPart,
    AparteImagePart,
    AparteStreamEvent,
    AparteStreamEventMap,
    AparteUsage,
    AparteFinishReason,
    AparteTool,
    AparteToolCall,
    AparteApprovalPolicy,
    AparteApprovalRuling,
    AparteApprovalScope,
    AparteToolResult,
    AparteToolHandler,
    AparteToolContext,
    AparteToolRun,
    AparteToolRenderer,
    AparteToolSummary,
    AparteToolInputFormatter,
    AparteToolInputLine,
    AparteToolMatcher,
    AparteToolDisplay,
    AparteToolDetails,
    AparteToolLine,
    AparteToolLineOpen,
    AparteToolCallView,
    AparteMountedView,
    AparteToolMount,
    AparteToolApprovalRequestDetail,
    AparteChatImperativeApi,
    AparteUiHandle,
    AparteElementAttributes,
    AparteElementTagName,
    AparteAttrValue,
    AparteTemplateAttrs,
    AparteNoAttributes,
    AparteChatAttributes,
    AparteChatViewportAttributes,
    AparteChatBubbleAttributes,
    AparteChatStatusAttributes,
    AparteComposerAttributes,
    AparteComposerInputAttributes,
    AparteComposerActionAttributes,
    AparteComposerAddAttachmentAttributes,
    AparteComposerSendAttributes,
    AparteComposerToolbarAttributes,
    AparteConversationListAttributes,
    AparteContextAttributes,
    AparteIconAttributes,
    AparteScrollRailAttributes,
    AparteSidebarAttributes,
    AparteSplitAttributes,
    AparteBrowserAttributes,
    AparteViewsAttributes,
    AparteLauncherAttributes,
    AparteSuggestionsAttributes,
} from './types/index.js';
export { AparteErrorCode, AparteError, contentToText } from './types/index.js';

// Custom-element TYPES (erased) — keep server consumers fully typed.
//
// The element CLASSES too, as types: `frameworks/elements.md` promises the `node`
// condition keeps "every type", and a server-side consumer typing a ref
// (`ref: AparteChat`) or a wrapper's imperative surface needs the class's instance
// type without its `HTMLElement` runtime. `export type` erases the value, so nothing
// here touches the DOM at import.
export type {
    AparteChat, AparteChatBubble, AparteChatViewport, AparteChatStatus,
    AparteComposer, AparteComposerInput, AparteComposerSend, AparteComposerCancel,
    AparteComposerAttachments, AparteComposerAddAttachment, AparteComposerAction, AparteComposerToolbar,
    AparteSuggestions, AparteContext, AparteConversationList, AparteScrollRail, AparteSidebar,
    AparteSplit, AparteViews, AparteBrowser, AparteLauncher,
} from './components/index.js';
export type { AparteScrollRailJumpDetail, AparteScrollRailEvery, AparteSidebarToggleDetail } from './components/index.js';
export type { AparteSplitResizeDetail } from './components/index.js';
// Drawing one needs a page; telling of it does not, and a component written for both does it on both.
export { registerView } from './components/views/kinds.js';
export type { AparteOpenView, AparteView, AparteViewChange, AparteViewCloseDetail, AparteViewInit, AparteViewItem, AparteViewMounted, AparteViewOpen, AparteViewsCause, AparteViewsChangeDetail, AparteViewsState, AparteViewType } from './components/index.js';
export type { AparteBrowserNavigateDetail, AparteBrowserPage, AparteBrowserPoint, AparteBrowserStart } from './components/index.js';
export type { AparteLauncherToggleDetail } from './components/index.js';
export type { AparteElicitation } from './components/elicitation/aparte-elicitation.js';
export type { AparteIcon } from './primitives/icon/aparte-icon.js';
export type { SyncableBubble, AparteComposerEventMap, AparteComposerEventType, AparteComposerState, AparteComposerChangeEventDetail, AparteComposerLayout, AparteMessageLayout, AparteComposerPanelMode, AparteQueuedMessage, AparteTypeToFocus, AparteActionClickEventDetail } from './components/index.js';
export type { AparteConversationListItem, AparteConversationMetaRenderer, AparteConversationSelectDetail, AparteConversationDeleteDetail, AparteConversationArchiveDetail, AparteConversationPinDetail, AparteConversationRenameDetail, AparteConversationStatus, AparteConversationStatusDetail, AparteConversationGroup, AparteConversationMoveDetail } from './components/index.js';
// The drag type of a conversation row: a constant, DOM-free, for a server-rendered drop target too.
export { APARTE_CONVERSATION_DRAG_TYPE } from './components/conversation-list/drag-type.js';
export type { AparteSuggestion, AparteSuggestionEventDetail } from './components/index.js';
// From its own file, not the components barrel: it registers a code language on a config and
// touches no DOM at import, so a server can set it up beside the rest of its config.
export { setupSuggestionBlocks, SUGGESTIONS_BLOCK_LANGUAGE } from './components/suggestions/suggestion-blocks.js';
export { setupQuoteSelection } from './components/viewport/quote-selection.js';
export type { AparteContextLevel, AparteContextThresholdEventDetail } from './components/index.js';

// ── Renderers (produce HTML strings; DOM-free at import) ────────────────────
export {
    registerSegmentRenderer,
    unregisterSegmentRenderer,
    getSegmentRenderer,
    collectRendererStyles,
    registerDefaultRenderers,
    installDefaultRenderersOnce,
    declineDefaultRenderers,
    getAllRenderers,
    overrideSegmentRenderer,
    defineMountedToolRenderer,
    defineMountedSegmentRenderer,
    toToolCallView,
    renderCodeLanguages,
    renderCitations,
} from './renderers/index.js';
export type { AparteRenderCodeLanguagesOptions } from './renderers/index.js';

// `populateBubbleFromMessage` is a plain helper — import it from its own module,
// NOT the components barrel (which would pull in the HTMLElement classes).
export { populateBubbleFromMessage } from './components/bubble/bubble-sync.js';

// ── Conversations (types, adapter contract, manager, controller) ────────────
export type {
    AparteConversation,
    AparteConversationMeta,
    AparteStorageAdapter,
    AparteAttachmentRow,
    AparteConversationLoadedDetail,
} from './conversations/index.js';
export { APARTE_CONVERSATION_SCHEMA_VERSION } from './conversations/index.js';
export {
    AparteConversationManager,
    type ConversationManagerOptions,
    type AparteConversationsListener,
    type AparteConversationTitleProvider,
} from './conversations/index.js';
export {
    AparteConversationController,
    type AparteChatBinding,
    type AparteConversationControllerOptions,
} from './conversations/index.js';

// ── Framework-agnostic chat-host orchestrator (every wrapper binds to it) ───
export {
    AparteChatHost,
    type AparteChatHostBinding,
    type AparteChatHostOptions,
} from './host/index.js';

// ── Parsers ─────────────────────────────────────────────────────────────────
export { AparteStreamParser, parseMarkdownToSegments, parseAparteEventStream } from './parsers/index.js';
export type { AparteStreamParserOptions, AparteThinkingDelimiterPair, AparteParserState, AparteParserResult, ParseAparteEventStreamOptions } from './parsers/index.js';

// Transport seam — DOM-free (fetch-based), so the whole seam is SSR-safe. The
// server-side `/api/chat` handler AND both client transports live here; a browser
// never runs the handler, and the transports touch no DOM at import. Mirrored in
// full so a wrapper barrel re-exporting a transport can't crash under SSR.
export { AparteDirectTransport, AparteBackendTransport, createAparteChatHandler, createAparteAgentHandler, isFormatAdapter, APARTE_STREAM_END_HEADER } from './transport/index.js';
export type {
    AparteTransport,
    AparteTransportContext,
    AparteFormatAdapter,
    AparteVendorRequest,
    BackendTransportOptions,
    DirectTransportOptions,
    AparteChatHandlerOptions,
    AparteAgentHandlerOptions,
    AparteAgentTool,
    AparteAgentRequestBody,
} from './transport/index.js';

// ── Config ──────────────────────────────────────────────────────────────────
export { aparteGlobalConfig, AparteConfig, APARTE_DEFAULT_BUBBLE_ACTIONS, APARTE_DEFAULT_HOST_HANDLERS, onRenderersChange } from './config/index.js';
export type { AparteConfigChangeEventDetail } from './config/index.js';
export { resolveConfig, attachConfig, detachConfig, runWithConfig, contextConfig, APARTE_HOST_ATTR } from './config/index.js';
export { subscribeConfigChange, APARTE_CONFIG_CHANGE } from './config/index.js';
export { createModelCatalogue } from './config/index.js';
export type { AparteModelCatalogueOptions } from './config/index.js';
export type { AparteConfigAware } from './config/index.js';
export type {
    AparteMarkdownProvider,
    AparteStreamingMarkdownProvider,
    AparteStreamingMarkdownRenderer,
    AparteCodeLanguageRenderer,
    AparteCodeLanguageContext,
    AparteHighlightProvider,
    AparteSystemPromptVarsProvider,
    AparteLocale,
    AparteLocaleExtensions,
    AparteAction,
    AparteActionContext,
    AparteActionZone,
    ActionMenuAsk,
    AparteIconProvider,
    AparteIconName,
    AparteCoreIconName,
    AparteAvatarProvider,
    AparteStatusRenderer,
    AparteErrorRenderer,
    AparteAttachmentRenderer,
    AparteElicitationFieldRenderer,
    AparteElicitationFieldContext,
    AparteElicitationFieldControl,
    AparteSiblingNavRenderer,
    AparteBubbleShellRenderer,
    AparteStepLabel,
    AparteStepLabelContext,
    AparteModelPreference,
    AparteModelPreferenceProvider,
    AparteSanitizer,
    AparteImageDecision,
    AparteImagePolicy,
    AparteLinkDecision,
    AparteLinkTarget,
    AparteReplyMarkup,
} from './config/index.js';
export { APARTE_DEFAULT_ICON_FALLBACKS, APARTE_DEFAULT_LOCALE, defaultSanitizer, isSafeUrl } from './config/index.js';

// ── Client + runtime ─────────────────────────────────────────────────────────
export { AparteClient } from './client/aparte-client.js';
export { historyFromCheckpoint } from './context/checkpoint.js';
export { estimateTokens, estimateWireTokens, measureContext } from './context/measure.js';
export { withoutAbandonedTurns } from './client/wire-history.js';
export type { AparteContextMeasure, AparteContextMeasureInput } from './context/measure.js';
export type { AparteClientOptions, AparteToolApprovalResolver } from './client/aparte-client.js';
export type { AparteTurnContext } from './types/tools.js';
export { createStreamAdapter, readableToAsyncIterable } from './client/stream-adapter.js';
export { toolRefusal, runSubAgent, startSubAgent } from './client/stream-adapter.js';
export type { AparteRunEventContext, AparteRunEventObserver } from './config/aparte-config.js';
export { createAgentStreamRunner, type AgentStreamRunnerOptions } from './client/agent-runner.js';
export type { AparteStreamRunEvent, AparteStreamRunEmitter, StreamAdapterTarget, CreateStreamAdapterOptions, AparteStreamRunner, AparteStreamRunOptions } from './client/stream-adapter.js';
export { AparteMessageRepository } from './runtime/message-repository.js';
export type { ExportedMessageRepository } from './runtime/message-repository.js';

// ── Wrapper interop (DOM-free helpers the four wrappers' AparteUi value-imports) ─
// `applyElementProps`/`APARTE_DEFAULT_UI_EVENTS` are pure (a string array + a function that
// only touches its `HTMLElement` argument when CALLED, never at import). They MUST be
// on the Node surface: every wrapper barrel re-exports `AparteUi`, which value-imports
// these two — omit them here and any SSR toolchain resolving the `node` condition
// crashes the whole barrel with "does not provide an export named 'applyElementProps'".
export { applyElementProps, APARTE_DEFAULT_UI_EVENTS } from './interop/element-props.js';
// Pure the same way: they read and dispatch on the element they are handed, only when called.
export { chatIdOf, dispatchChatEvent } from './interop/chat-events.js';
export type { AparteChatScoped } from './interop/chat-events.js';
export type {
    AparteElementSpec, AparteElementSpecEvent, AparteElementSpecEvents,
    AparteSpecAttributes, AparteSpecProperties, AparteSpecEvents,
} from './interop/element-spec.js';
// A type, so it costs nothing here and its absence WAS a compile error for an SSR
// consumer — `check:node-barrel-types` caught it the moment the browser barrel gained it.
export type { AparteUiEventName } from './interop/element-props.js';
// Same rule: DOM-free at import (it only reaches for `URL.createObjectURL` when
// CALLED, which is a browser-side concern), so it belongs on the SSR surface too.
export { filesToAttachments, revokeAttachmentUrls } from './utils/files-to-attachments.js';

/*
 * The global type augmentations, which only the BROWSER entry pulled in.
 *
 * TypeScript applies the `node` export condition under `moduleResolution: node16`
 * / `nodenext`, so a consumer in that mode resolves `index.node.d.ts` — and
 * silently lost typed `e.detail` on every aparté event and typed
 * `querySelector('aparte-…')`. Not a runtime concern and not an SSR hazard: both
 * modules are `import type` throughout, so nothing is emitted and no DOM global is
 * touched. `check:node-barrel-types` diffed export NAMES, which an augmentation
 * has none of, so it saw nothing.
 */
import './types/event-map.js';
import './types/element-map.js';
// Is a message waiting for a reply? Shared by the viewport, the four wrappers and
// any consumer rendering its own bubble — one rule, so they can't disagree.
export { isAwaitingReply } from './utils/is-awaiting-reply.js';
export { isModelReply, authorTypeOf } from './utils/is-model-reply.js';
export { escapeHtml, escapeAttr } from './utils/escape.js';
export { showHidden } from './utils/hidden-text.js';
// Same reasoning as the browser barrel: the gate script and the customization
// guide both tell a renderer author to use `cssEscape` for a selector, so it has to
// be importable. It touches no DOM, so the SSR barrel carries it too.
export { cssEscape } from './utils/css-escape.js';
export { placeFloating } from './utils/place-floating.js';
export type { AparteFloatingOptions } from './utils/place-floating.js';
// They touch the DOM only when called, so a server can import them beside the markup it renders.
export { enhanceMenu, enhanceContextMenu } from './utils/menu.js';
export { showToast, type AparteToast, type AparteToastOptions, type AparteToastTone, type AparteToastCorner } from './utils/toast.js';
export type { AparteMenuOptions, AparteContextMenuOptions, AparteMenuSelectDetail } from './utils/menu.js';
export { enhanceTabs } from './utils/tabs.js';
export type { AparteTabsOptions, AparteTabChangeDetail } from './utils/tabs.js';
export { uuid } from './utils/uuid.js';
export { copyText } from './utils/copy-text.js';
// Pure and DOM-free, so the SSR barrel carries it too — and that is the point: a
// consumer can assert their own duration logic in Node, with no browser.
export { isSegmentSettled, segmentTiming, segmentDuration } from './utils/segments.js';
// A segment list a stream adapter writes into, stamped like a message's — what a plugin keeps
// a sub-agent's conversation in — and the plural and duration a turn's fold reads, so a line
// of a plugin's own counts and times as core's does. All DOM-free.
export { createSegmentList, type AparteSegmentList } from './utils/segment-list.js';
export { pluralize } from './utils/plural.js';
export { formatDuration } from './utils/format-duration.js';
// The PARAMETER types of two documented setters. They existed and were the declared
// argument types, but were not exported — so anyone typing a settings layer over
// `setHostHandlers` / `setKeyProvider` had to re-declare the shape by hand.
export type { AparteHostHandlersConfig } from './types/models.js';
export type { AparteKeyProvider } from './config/aparte-config.js';

// Elicitation (human-in-the-loop typed input) — DOM-free at import.
export { requestUserInput, buildElicitationPanel, buildApprovalPanel, AparteElicitationAbortError } from './elicitation/index.js';

// Export the chat as an object, with no page under it
export { createChatSession } from './session/create-chat-session.js';
export { sessionOf } from './client/session-of.js';
export { attachSession } from './client/attach-session.js';
export { linkConversation, type AparteConversationLink, type AparteConversationLinkOptions } from './conversations/link-conversation.js';
export type {
    AparteActResult, AparteChatSession, AparteDraft, AparteFileRef, AparteMessageAbilities, ApartePorts, AparteQueuedDraft,
    AparteSessionEvents, AparteSessionOptions, AparteSessionSnapshot, AparteTurnOptions, AparteUnsubscribe, AparteWaiting,
    AparteWaitingAnswer, AparteWaitingApproval, AparteWaitingQuestion,
} from './types/session.js';
export type {
    AparteElicitationSchema,
    AparteElicitationField,
    AparteElicitationEnumField,
    AparteElicitationBooleanField,
    AparteElicitationStringField,
    AparteElicitationObjectSchema,
    AparteElicitationRequest,
    AparteElicitationResult,
    AparteElicitationPending,
    AparteElicitationPresenter,
    AparteApprovalOption,
    AparteApprovalAnswer,
    BuiltApprovalPanel,
    BuiltElicitationPanel,
} from './elicitation/index.js';

/**
 * No-op on the server: custom elements only exist in the browser, where the
 * real `index.ts` registers them at import time. Wrappers can call this
 * unconditionally without a `typeof window` guard.
 *
 * With ONE thing to say. A `customElements` here means a DOM is present and this
 * DOM-free entry was still the one that resolved — which is a test runner: vitest,
 * jest and friends run on Node, so they take the `node` export condition, and jsdom
 * then supplies the registry. Nothing upgrades, `<aparte-chat>` stays an
 * `HTMLElement`, and every assertion about an element's own properties fails for a
 * reason nothing on the page explains. The escape is `@aparte/core/browser`, which is
 * why that entry exists; before it, the only way out was to reach into this package's
 * `src/`. One warning, not a throw: the environment is legal, only surprising.
 */
export function registerAllComponents(): void {
    if (typeof customElements !== 'undefined') {
        console.warn(
            "[aparte] A DOM is present but '@aparte/core' resolved to its DOM-free Node entry, "
                + 'so no <aparte-*> element will upgrade. Test runners hit this: they run on Node, '
                + "so they take the 'node' export condition. Point your runner at '@aparte/core/browser', "
                // The bare specifier only: a string alias is a PREFIX, and would send
                // '@aparte/core/icons' to '@aparte/core/browser/icons', which does not exist.
                + "matching the bare specifier only (vitest: test.alias "
                + "[{ find: /^@aparte\\/core(\\/all)?$/, replacement: '@aparte/core/browser' }]).",
        );
    }
}
// A plugin imports these on a server too, and calls them once there is a page.
export * from './roles/index.js';
// Pure until called; the browser entry calls it at import.
export { installDialogTriggersOnce } from './interop/dialog-triggers.js';
// A wrapper imports the release on the server too, and calls it only once mounted in a browser.
export { deferHydrationOf, releaseDeferredHydration } from './interop/defer-hydration.js';
