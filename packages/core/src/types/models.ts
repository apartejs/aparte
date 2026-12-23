/**
 * Aparte Models
 * Core data structures for message handling and attachments
 */

import type { AparteSegment } from './segments.js';
import type { AparteReasoning } from './chat.js';
import type { AparteConfig } from '../config/aparte-config.js';

// ─────────────────────────────────────────────────────────────────────────────
// Flow States
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generic status type for flow management
 * Used to drive loading indicators, error states, and transitions
 * without coupling to any specific data source
 */
export type AparteStatus = 'idle' | 'pending' | 'streaming' | 'completed' | 'error' | 'success';

// ─────────────────────────────────────────────────────────────────────────────
// Roles & Basic Types
// ─────────────────────────────────────────────────────────────────────────────

/** Role of a message sender in the conversation */
export type AparteBubbleRole = 'user' | 'assistant';

// ─────────────────────────────────────────────────────────────────────────────
// Attachments (Media Support)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Attachment interface for media and file support
 * Future-proof structure for images, audio, documents, etc.
 */
export interface AparteAttachment {
    /** Unique identifier for the attachment */
    id: string;

    /** Display name of the attachment */
    name: string;

    /** MIME type (e.g., 'image/png', 'application/pdf') */
    type: string;

    /** URL or data URI to access the attachment */
    url: string;

    /** Optional file size in bytes */
    size?: number;

    /** Optional thumbnail URL for previews */
    thumbnailUrl?: string;

    /** Optional metadata for custom properties */
    metadata?: Record<string, unknown>;

    /**
     * Binary payload. Set at message-creation time (File from upload) so the
     * persistence adapter can save it to its attachments table. Stripped from
     * the serialised message row — the adapter reconstructs `url` via
     * `URL.createObjectURL(blob)` on hydration. Not serialised to JSON.
     *
     * A retry or an edit reads the file back from here to send it again, else from a
     * `blob:` or `data:` `url`; an `https:` url is not fetched, and the file does not go.
     */
    blob?: Blob;
}

// ─────────────────────────────────────────────────────────────────────────────
// Messages
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Action Bar Config
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Names of the individual action-bar buttons, used for explicit per-role
 * ordered configuration (see `AparteBubbleActionsConfig.user` / `.assistant`).
 */
export type AparteBubbleActionName = 'copy' | 'edit' | 'retry' | 'thumbUp' | 'thumbDown' | 'info';

/**
 * Controls which action buttons are rendered in message bubbles.
 * Pass to `aparteGlobalConfig.setBubbleActions()` to customise or disable actions.
 *
 * **Every button is off by default.** Copy is the one core honors alone — turn it on
 * with `{ copy: true }`. Every other button needs someone outside core to honor it —
 * `AparteClient` (retry, edit) or your own listener (feedback, info). A button nobody
 * answers is a lie told to the user, so aparté ships them off and you turn on what you
 * handle:
 *
 * ```ts
 * aparteGlobalConfig.setBubbleActions({ copy: true });                // core copies on its own
 * aparteGlobalConfig.setBubbleActions({ retry: true, edit: true });   // you run AparteClient
 * ```
 *
 * Two ways to configure:
 * - Global flags (`copy`/`retry`/`edit`/`feedback`/`info`) — role-aware defaults.
 * - Explicit per-role ordered sets (`user`/`assistant`) — when provided for a
 *   role, they fully replace the flag-derived set for that role: buttons render
 *   in exactly the given order, and naming a button there IS the opt-in (the flag
 *   is not consulted). Lets a theme match a specific product 1:1.
 */
/** See `AparteConfig.setTurnSummary`. */
export interface AparteTurnSummaryOptions {
    /**
     * Keep a fold open while its steps run, and close it when they are done (default: closed).
     * It stays open when the reader touched it, or has one of its steps open.
     */
    openWhileRunning?: boolean;
    /**
     * The fold's line in your words: called with the steps the fold holds (its reasoning and
     * its tool calls, in order) each time they change. A string replaces "Working" / "Worked
     * 9 s · 7 tools" and the name of the step running beside it; `null` or `undefined` keeps
     * core's line. `@aparte/plugin-subagents` ships one, `subagentsTurnLabel`, that counts a
     * fold's sub-agents by state.
     */
    label?: (steps: readonly AparteSegment[], context: AparteTurnLabelContext) => string | null | undefined;
}

/** What a {@link AparteTurnSummaryOptions.label} function is told besides the steps. */
export interface AparteTurnLabelContext {
    /** Whether the fold is still working: one of its calls runs, or it ends a reply still streaming. */
    running: boolean;
    /** The chat's config: its locale (`t()`, `getLocale()`), for words in the chat's language. */
    config: AparteConfig;
}

export interface AparteBubbleActionsConfig {
    /** Copy message text to clipboard — the one action core honors alone. Default: false */
    copy?: boolean;
    /** Retry / regenerate the response (assistant bubbles). Needs a host to re-send. Default: false */
    retry?: boolean;
    /** Edit the sent message inline (user bubbles). Needs a host to keep the new text. Default: false */
    edit?: boolean;
    /** Thumbs-up / thumbs-down feedback (assistant bubbles). Needs a listener. Default: false */
    feedback?: boolean;
    /**
     * Reasons to offer after a thumbs-down, in your words and language. One press sends
     * `aparte-feedback-reason`; `aparte-feedback` has already gone out with the thumb.
     */
    feedbackReasons?: readonly string[];
    /**
     * The details ("i") button, which opens the **app-owned** stats popover by
     * emitting `aparte-message-info` (assistant bubbles). Rendered only when the
     * message also carries a `usage` — no numbers, nothing to show. Default: false
     */
    info?: boolean;
    /** Explicit, ordered action set for USER bubbles. Example: `['edit', 'copy']`. */
    user?: AparteBubbleActionName[];
    /** Explicit, ordered action set for ASSISTANT bubbles. Example: `['copy', 'thumbUp', 'thumbDown', 'retry']`. */
    assistant?: AparteBubbleActionName[];
}

/**
 * The affordances core RENDERS but cannot COMPLETE — each one only asks, through a
 * DOM event, and the app does the work. Declare what your app actually handles
 * with `aparteGlobalConfig.setHostHandlers()`; everything else stays out of the UI
 * rather than showing a control that answers to nobody.
 *
 * ```ts
 * aparteGlobalConfig.setHostHandlers({ attachmentPreview: true });   // you open a lightbox
 * ```
 *
 * These are declarations, not callbacks: the event (`aparte-attachment-preview`)
 * is unchanged, and you keep listening for it wherever you already do.
 */
export interface AparteHostHandlersConfig {
    /**
     * Clicking an image attachment asks for a full-size preview
     * (`aparte-attachment-preview`) — core owns no lightbox. Until declared, the
     * tile is inert and is not signalled as a button. Default: false
     */
    attachmentPreview?: boolean;
    /**
     * Clicking a file — not an image — in a sent message asks for it to be opened, with the
     * same `aparte-attachment-preview` and its `type`. Its own declaration, so a lightbox
     * written for images is never handed a PDF: you claim files when you open them, in a
     * new tab for instance. Only a file whose URL a tab can open (an object URL, a remote
     * one) becomes a button. Default: false
     */
    filePreview?: boolean;
}

/**
 * A checkpoint over a kept history: what the model reads in place of the messages
 * before the one that carries it. Written by whoever summarises
 * (`@aparte/plugin-compaction`, or a host summarising by other means) onto the first
 * kept message as `AparteMessage.contextSummary`.
 */
export interface AparteContextSummary {
    /** What the model reads in place of every message before this one on the path. */
    summary: string;

    /** How many messages of the path the summary stands for — the separator's "N". */
    count: number;

    /** When the summary was written, in epoch milliseconds. */
    createdAt: number;

    /**
     * The summary stands for the message that carries it too: the history the model reads
     * starts AFTER it, and the separator is drawn under it. For a host that summarised
     * everything so far, the last answer included, and has only that answer to put the
     * checkpoint on. Never on the question being answered: on a last `user` message it reads
     * as an ordinary checkpoint. `count` counts the carrier then.
     */
    includesSelf?: boolean;
}

/**
 * Core message structure for the chat
 * Supports both simple content and rich multi-segment content
 */
/**
 * A call a paused server run left waiting, kept on its reply (`AparteMessage.deferredCalls`)
 * because no row of the reply holds it: a sub-agent's. What a reload needs to ask it again —
 * the call, why it waits, whose it is, and the server's ticket.
 */
export interface AparteDeferredCall {
    toolCallId: string;
    name: string;
    input: Record<string, unknown>;
    /** Why it waits: a person's decision (`approval`), a tool the page runs (`external`), its turn (`queued`). */
    reason: 'approval' | 'external' | 'queued';
    /** The sub-agent whose call it is. */
    agentId?: string;
    /** That sub-agent's name, as its `agent-start` gave it: what the question says about who asks. */
    agentName?: string;
    /** The server's continuation ticket, opaque to the page. */
    ticket?: string;
}

export interface AparteMessage {
    /** Unique identifier for the message */
    id: string;

    /** Role of the message sender */
    role: AparteBubbleRole;

    /**
     * Simple text content (for basic messages)
     * Use `segments` for rich content with multiple parts
     */
    content?: string;

    /**
     * Rich content segments (thinking, code, tool calls, artifacts, …)
     * Takes precedence over `content` if provided
     */
    segments?: AparteSegment[];

    /** Unix timestamp of message creation */
    timestamp: number;

    /** Whether the message is still being streamed */
    isStreaming?: boolean;

    /** Current status of the message */
    status?: AparteStatus;

    /** Optional attachments (images, files, etc.) */
    attachments?: AparteAttachment[];

    /** Token usage + timing reported by the provider for assistant messages. */
    usage?: import('./chat.js').AparteUsage;

    /**
     * Why the model stopped writing this reply, when the provider said. Kept with the
     * message, so a reply cut off at the length limit (`'length'`) still says so after a
     * reload.
     */
    finishReason?: import('./chat.js').AparteFinishReason;

    /**
     * `'page'`: the page stopped following this reply while it was being written — it closed,
     * was hidden, or moved to another conversation — and what is here is what had arrived by
     * then. The conversation controller writes it on the copy it
     * saves mid-stream (never on the live message), and the bubble says so under the reply. The
     * end of the turn saves the reply without it.
     */
    interrupted?: 'page';

    /**
     * The provider, model, temperature and reasoning level an assistant turn ran on, written
     * by `AparteClient` when the turn starts. A turn a server paused is resumed on them after
     * a reload (`resumeDeferred`), and Continue goes on at the same level, not at whatever is
     * selected by then. `reasoning` is there only when the model declared the level picked.
     */
    model?: { providerId: string; modelId: string; temperature?: number; reasoning?: AparteReasoning };

    /**
     * Calls a paused server run left waiting that have no row in this reply — a
     * sub-agent's, which its own line draws, not the reply. Written by `AparteClient` when
     * the run pauses and saved with the conversation, like a row's `deferred`, so a reload
     * asks them again (`resumeDeferred`), under the sub-agent's name. Removed once the
     * pause is answered, or closed by a Stop or a new message.
     */
    deferredCalls?: AparteDeferredCall[];

    /**
     * This message is the summary `@aparte/plugin-compaction` injected in place of the
     * turns it summarised (a host that summarises by other means sets the flag too). Its role is `user` — the summary is context handed to the
     * model, and a `system` message mid-conversation is refused by some providers —
     * but it is not something the user said: the bubble draws a separator in its place
     * ("Earlier messages were summarised", with the summary behind Show summary; no
     * count and no Restore, since an older compaction replaced the turns) and the history
     * sends it under a fixed preamble saying what it is. A compaction that keeps the
     * messages writes {@link AparteMessage.contextSummary} instead.
     */
    compaction?: true;

    /**
     * A checkpoint: from this message on, the model reads `contextSummary.summary` in
     * place of every message before it on the path. Nothing before it is deleted — the
     * reader still scrolls up to them, a host still stores them — only what goes to the
     * model is shortened (`historyFromCheckpoint`). It sits on the first KEPT message,
     * which is a `user` message, so the history still alternates its roles.
     *
     * Absent and `undefined` mean the same thing: no checkpoint here.
     */
    contextSummary?: AparteContextSummary;

    /**
     * The estimate, in tokens, of the request that produced this reply, recorded by
     * `AparteClient` when it sends. Read back beside the provider's real input count
     * (`usage.inputTokens`) to calibrate the context measure: the ratio of the two says
     * how far the character heuristic is off for this model and this conversation.
     * Absent when the request carried a part the heuristic cannot count (an image).
     */
    contextEstimate?: number;

    /**
     * The tokens this message was written with (mentions, a picked file), each with its
     * place in `content`. The bubble draws them as they looked in the composer.
     */
    tokens?: AparteMessageToken[];

    /** Optional metadata for custom properties */
    metadata?: Record<string, unknown>;

    /**
     * Who wrote the message, when it is not simply "the person" or "the assistant": an
     * advisor who takes over from the AI, an expert who joins, a named agent. `role` still
     * says which side of the conversation it is on; `author` says who. Without it, nothing
     * changes.
     */
    author?: AparteAuthor;

    /**
     * What kind of row the message is. `'notice'`: an event in the conversation ("Marie
     * joined the conversation"), drawn as a line with `content` as its text — not a bubble,
     * never sent to the model, never a reply.
     */
    kind?: AparteMessageKind;

    /**
     * A short line under the message, set by the app and changed at any time ("Read by
     * Marie", "Translated automatically"). Shown, stored, never sent to the model.
     */
    note?: string;
}

/**
 * Who wrote a message (`AparteMessage.author`).
 *
 * @example
 * { name: 'Marie', type: 'human', avatar: '/avatars/marie.png', id: 'agent-12' }
 */
export interface AparteAuthor {
    /** Who wrote it: shown above the bubble, and read as "Message from {name}". */
    name: string;
    /**
     * `'ai'`: a model wrote it; `'human'`: a person did. Decides what core offers on the
     * message (a human's words are not regenerated). Default: `'ai'` on the assistant
     * side, `'human'` on the user side.
     */
    type?: 'ai' | 'human';
    /** An image for the avatar. When set, it is drawn in place of the avatar provider's. */
    avatar?: string;
    /** The app's own id for this author — what an avatar provider or a server keys on. */
    id?: string;
}

/** The kinds of row a message can be besides a bubble (`AparteMessage.kind`). */
export type AparteMessageKind = 'notice';

/** How the upload of a picked file is going (`composer.setAttachmentState`). */
export interface AparteAttachmentState {
    status: 'uploading' | 'done' | 'error';
    /** From 0 to 100. Without it, an `uploading` file shows a moving bar. */
    progress?: number;
}

/** A pill in the composer: what it shows, and what the message says in its place. */
export interface AparteComposerToken {
    /** What the pill shows. */
    label: string;
    /** What the message contains in its place. Defaults to `label`. */
    text?: string;
    /** A name of your own, `mention` or `file`. Reaches the page as `data-kind` on the pill. */
    kind?: string;
    /** Whatever the app wants back with the message: an id, a path. Never shown; must survive JSON. */
    data?: unknown;
}

/** A token of a sent message, with where it sits in `content` (end excluded). */
export interface AparteMessageToken extends AparteComposerToken {
    text: string;
    start: number;
    end: number;
}

/** The caret in a draft. Offsets count one unit per character, per line break and per token. */
export interface AparteComposerCaret {
    /** The draft, where each token is one U+FFFC character. */
    text: string;
    offset: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Configuration options for AparteChatViewport */
export interface AparteViewportConfig {
    /** Threshold in pixels for smart scroll detection */
    scrollThreshold?: number;

    /**
     * DOM render cap: the max number of bubbles kept in the DOM at once (a perf
     * ceiling for very long conversations). This does NOT evict messages from the
     * conversation model — the full tree and its persistence snapshot stay intact.
     * Defaults to 1000.
     */
    maxRenderedBubbles?: number;

    /**
     * Duration in milliseconds to freeze spacer recalculation after resetSpacer().
     * Set this to the duration of any CSS layout transition in the host app
     * (e.g. the flex animation that moves the composer from center to bottom).
     * Defaults to 0 (no freeze). Example: 350 when `transition: flex 0.3s ease` is used.
     */
    layoutTransitionMs?: number;
}

/** Configuration options for the composer input. */
export interface AparteInputConfig {
    /** Placeholder text for the input */
    placeholder?: string;

    /** Maximum height in pixels for auto-expand */
    maxHeight?: number;

    /** Minimum height in pixels */
    minHeight?: number;
}

/**
 * Marks a message whose `segments` were DERIVED from its `content` on display (the
 * viewport parses a markdown string into segments so a stored reply renders like the
 * stream did). The manager reads it to compare messages without those segments: a
 * conversation merely opened and left must not count as changed, or it re-saves and
 * floats to the top of the list. Set as a non-enumerable property, so a spread or a
 * JSON round-trip never carries it into storage.
 */
export const APARTE_DERIVED_SEGMENTS: unique symbol = Symbol.for('aparte.derivedSegments');
