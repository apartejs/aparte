/**
 * `@aparte/core/logic` — the chat's logic, without a page.
 *
 * The settings, a conversation and its branches, the stream parser, the saved conversations, the
 * transports and the runners: what a server, a worker or a mobile app needs to hold a chat it
 * draws itself. Nothing here, nor anything it reaches, reads the DOM: `tsconfig.logic.json`
 * compiles this file without the DOM library.
 *
 * There is no shared config on purpose: create an `AparteLogicConfig` and pass it. On a page, the
 * other names are on the root, beside `AparteConfig`, which extends it, and `aparteGlobalConfig`.
 */

// ── Settings ────────────────────────────────────────────────────────────────
export { AparteLogicConfig } from './config/logic-config.js';
export type {
    AparteKeyProvider, AparteModelPreference, AparteModelPreferenceProvider, AparteSystemPromptVarsProvider,
} from './config/logic-config.js';
export { createModelCatalogue, type AparteModelCatalogueOptions } from './config/model-catalogue.js';
export { APARTE_DEFAULT_LOCALE, type AparteLocale, type AparteLocaleExtensions } from './config/locale.js';
export type {
    AparteAIModel, AparteAIProvider, AparteAIProviderConfigField, AparteAIProviderConfigSchema, AparteAIProviderMetadata,
    AparteModelConfig, AparteModelReasoning, AparteReasoningOption, ModelLoadProgress, ModelStatus,
} from './types/model-provider.js';
export type {
    AparteApprovalPolicy, AparteApprovalRuling, AparteApprovalScope, AparteTool, AparteToolCall, AparteToolContext, AparteToolHandler,
    AparteToolInputLine, AparteToolResult, AparteToolRun, AparteTurnContext,
} from './types/tools.js';
export type {
    AparteCompactDoneEventDetail, AparteCompactor, AparteCompactorOutcome, AparteCompactorReason, AparteCompactorRequest,
} from './types/compactor.js';
export type { AparteStreamBlock, AparteStreamBlockMatch } from './types/stream-blocks.js';

// ── What a kit is asked to draw: roles, values and callbacks, no DOM ────────
export type {
    ActionItem, ActionItemAsk, ChoiceOption, DialogAction, Emphasis, IconName, MenuBody, MenuBodyAsk, MenuEntry,
    MenuEntryAsk, MenuItem, OpenCause, Opens, Point, Role, RoleAsk, RoleProps, SelectGroup, SelectOption, Size, TabItem,
    Tone,
} from './roles/contract.js';
// The three a native screen asks for. On a page, core fills an ask itself: `mountButton()` and its siblings, on the root.
export { fillActions, fillButton, fillField } from './roles/fill.js';
// What a person reads before they say yes to a call: on a page, the approval panel writes it with these.
export { describeToolInput, toolInputLines } from './utils/tool-input.js';
export { showHidden } from './utils/hidden-text.js';

// ── A conversation: its messages, its parser, its storage, what the model reads of it ──
export { AparteMessageRepository, type ExportedMessageRepository } from './runtime/message-repository.js';
export { AparteStreamParser, parseMarkdownToSegments } from './parsers/aparte-stream-parser.js';
export type {
    AparteParserResult, AparteParserState, AparteStreamParserOptions, AparteThinkingDelimiterPair,
} from './parsers/aparte-stream-parser.js';
export { parseAparteEventStream, type ParseAparteEventStreamOptions } from './parsers/aparte-event-stream.js';
export { AparteConversationManager } from './conversations/conversation-manager.js';
export type {
    AparteConversationTitleProvider, AparteConversationsListener, ConversationManagerOptions,
} from './conversations/conversation-manager.js';
export { APARTE_CONVERSATION_SCHEMA_VERSION } from './conversations/types.js';
export type {
    AparteAttachmentRow, AparteConversation, AparteConversationMeta, AparteStorageAdapter,
} from './conversations/types.js';
export { historyFromCheckpoint } from './context/checkpoint.js';
export { estimateTokens, estimateWireTokens, measureContext } from './context/measure.js';
export type { AparteContextMeasure, AparteContextMeasureInput } from './context/measure.js';
export { withoutAbandonedTurns } from './client/wire-history.js';

// ── A chat: the conversation, its turns, what waits for a person ─────────────
export { createChatSession } from './session/create-chat-session.js';
export { linkConversation, type AparteConversationLink, type AparteConversationLinkOptions } from './conversations/link-conversation.js';
export type {
    AparteActResult, AparteChatSession, AparteDraft, AparteFileRef, AparteMessageAbilities, ApartePorts, AparteQueuedDraft,
    AparteSessionEvents, AparteSessionOptions, AparteSessionSnapshot, AparteTurnOptions, AparteUnsubscribe, AparteWaiting,
    AparteWaitingAnswer, AparteWaitingApproval, AparteWaitingQuestion,
} from './types/session.js';
export type {
    AparteElicitationBooleanField, AparteElicitationEnumField, AparteElicitationField, AparteElicitationObjectSchema,
    AparteElicitationSchema, AparteElicitationStringField,
} from './elicitation/schema.js';
export type { AparteToolApprovalResolver } from './session/options.js';

// ── A turn: the runners, the transports, the errors ─────────────────────────
export { createAgentStreamRunner, type AgentStreamRunnerOptions } from './client/agent-runner.js';
export { toolRefusal, runSubAgent, startSubAgent } from './client/run-events.js';
export type {
    AparteStreamRunEmitter, AparteStreamRunEvent, AparteStreamRunner, AparteStreamRunOptions, StreamAdapterTarget,
} from './client/run-events.js';
export { readableToAsyncIterable } from './client/readable.js';
export { AparteDirectTransport, type DirectTransportOptions } from './transport/direct-transport.js';
export { AparteBackendTransport, type BackendTransportOptions } from './transport/backend-transport.js';
export { isFormatAdapter } from './transport/types.js';
export type {
    AparteFormatAdapter, AparteTransport, AparteTransportContext, AparteVendorRequest,
} from './transport/types.js';
export { APARTE_STREAM_END_HEADER } from './transport/stream-end.js';
export { AparteError, AparteErrorCode } from './types/errors.js';
/** What a person reads for a failed reply. On a page, core's own error card says it. */
export { errorSentence } from './utils/error-sentence.js';

// ── Reading a message ───────────────────────────────────────────────────────
export { contentToText } from './types/chat.js';
export type {
    AparteChatMessage, AparteChatRequest, AparteChatResponse, AparteContentPart, AparteFinishReason, AparteImagePart,
    AparteReasoning, AparteRequestMeta, AparteStreamEvent, AparteStreamEventMap, AparteTextPart, AparteUsage,
} from './types/chat.js';
export type {
    AparteAttachment, AparteAuthor, AparteBubbleRole, AparteComposerToken, AparteContextSummary, AparteDeferredCall,
    AparteMessage, AparteMessageKind, AparteMessageToken, AparteStatus,
} from './types/models.js';
export type {
    AparteActivitySegment, AparteCitation, AparteCodeSegment, AparteCustomSegment, AparteErrorSegment, AparteSegment,
    AparteSegmentBase, AparteSegmentDefaults, AparteSegmentTiming, AparteSegmentTypes, AparteSource, AparteTextSegment,
    AparteThinkingSegment, AparteToolCallSegment,
} from './types/segments.js';
export { isSegmentSettled, segmentTiming, segmentDuration } from './utils/segments.js';
export { createSegmentList, type AparteSegmentList } from './utils/segment-list.js';
export { isAwaitingReply } from './utils/is-awaiting-reply.js';
export { isModelReply, authorTypeOf } from './utils/is-model-reply.js';
export { pluralize } from './utils/plural.js';
export { formatDuration } from './utils/format-duration.js';
export { uuid } from './utils/uuid.js';
