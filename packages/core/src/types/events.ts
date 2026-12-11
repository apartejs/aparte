/**
 * Aparte Events
 * Event interfaces for component communication and control
 */

import type { AparteChatScoped } from '../interop/chat-events.js';
import type { AparteMessage, AparteMessageToken } from './models.js';
import type { AparteConfig } from '../config/aparte-config.js';
import type { AparteComposer } from '../components/composer/aparte-composer.js';
import type { AparteComposerInput } from '../components/composer/aparte-composer-input.js';
import type { AparteUsage, AparteFinishReason } from './chat.js';
import type { AparteError } from './errors.js';
import type { AparteActionZone } from '../config/action-provider.js';

// ─────────────────────────────────────────────────────────────────────────────
// User Input Events
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detail payload for aparte-send custom event
 * Emitted when user sends a message via the input component
 */
export interface AparteSendEventDetail {
    /** The message content being sent */
    content: string;

    /** Timestamp of the send action */
    timestamp: number;

    /**
     * ID of the chat this send belongs to: the composer's `target` attribute, or the id
     * of the `<aparte-chat>` / `[data-aparte-chat]` host above it — the same resolution
     * the composer's receive side (`_isForThisComposer`) uses, so the two halves of the
     * channel cannot disagree about which chat is which.
     * Used by AparteClient to find the host without DOM traversal.
     */
    targetId?: string;

    /** Files attached to this message (populated by composer attachments) */
    files?: File[];

    /**
     * Send THIS message to a specific model, overriding the config's default for one
     * turn — a per-message model picker.
     *
     * `AparteClient` honours both fields. The composer never sends them: dispatch your
     * own `aparte-send` with them, or set them on the detail from a listener that runs
     * before the client's (capture phase).
     */
    modelId?: string;
    /** The provider that `modelId` belongs to; defaults to the config's `defaultProvider`. */
    providerId?: string;

    /**
     * The tokens the draft held (see `AparteComposerToken`). `AparteClient` keeps them on the
     * user message and passes them to the request as `_meta.tokens`.
     */
    tokens?: AparteMessageToken[];

    /**
     * Data to go with this message and not in its text. `AparteClient` keeps it as the user
     * message's `metadata` and merges it into the request's `_meta`. The composer never sets
     * it: add it from a listener that runs before the client's (capture phase).
     */
    meta?: Record<string, unknown>;

    /**
     * The id of the message this send put in the transcript, written by whoever echoed it
     * (the conversation controller in the capture phase, else `AparteClient`). Read it in a
     * listener that runs after them — the bubble phase — to set a note on that message
     * (`updateMessage(messageId, { note: 'Read by Marie' })`) or to pair it with your
     * server's id. Absent until the message is echoed.
     */
    messageId?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Turn completion
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detail payload for `aparte-message-done`.
 * Dispatched when a turn finishes normally. Carries token usage when the provider
 * reports it.
 *
 * @event aparte-message-done
 */
export interface AparteMessageDoneEventDetail {
    /**
     * Id of the `<aparte-chat>` host that produced this turn, when it has one.
     *
     * Stamped by the client's lifecycle dispatcher on EVERY lifecycle event so
     * several chats on one page stay isolated — a composer reacts only to its own
     * host's turn.
     */
    targetId?: string;
    messageId: string;
    role: string;
    /** Token usage for the completed response, if reported by the provider. */
    usage?: AparteUsage;
    /** Why the model stopped writing, if the provider said — `'length'` means the reply is cut off. */
    finishReason?: AparteFinishReason;
}

// ─────────────────────────────────────────────────────────────────────────────
// Model selection
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detail payload for `aparte-model-change`.
 * Dispatched by `@aparte/plugin-model-selector` when the user picks a different
 * provider or model — the clearest cross-package contract in the set.
 *
 * @event aparte-model-change
 */
export interface AparteModelChangeEventDetail extends AparteChatScoped {
    /** Selected provider ID (e.g., 'openrouter', 'gemini') */
    providerId?: string;

    /** Selected model ID (e.g., 'gpt-4-turbo', 'claude-3-opus') */
    modelId: string;

    /** Previous model ID if changed */
    previousModelId?: string;

    /** Previous provider ID if changed */
    previousProviderId?: string;

    /**
     * `true` when the person picked it, in the list or through `/model`; `false` when code set
     * it (`setSelection()`) or the selector chose the first model (`auto-select`). Tells a pick
     * to confirm from the revert that undoes it: an app that asks before switching puts the old
     * model back with `setSelection()`, and that change comes back with `picked: false`.
     */
    picked?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Branching Events
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Per-message sibling metadata carried by `aparte-path-changed`.
 * `index` is 0-based; UI renders it as `index + 1 / count`.
 */
export interface AparteSiblingInfo {
    /** Message id */
    id: string;
    /** Total number of siblings (including this one). 1 = no branch picker. */
    count: number;
    /** 0-based position of this message among its siblings. */
    index: number;
}

/**
 * Detail payload for `aparte-link-click`.
 * Dispatched by the bubble, cancelable, when a link in a message body is about to be
 * followed — a link the MODEL wrote — and the same way for a source's link in a citation
 * card, which is drawn outside the message. `preventDefault()` on the event keeps the
 * browser from navigating, so a host routes the link itself (an external browser, a
 * confirmation, an embedded view) without intercepting the DOM. With no listener the
 * browser follows it, in a new tab by default (`AparteConfig.setLinkTarget`).
 *
 * @event aparte-link-click
 */
export interface AparteLinkClickEventDetail extends AparteChatScoped {
    /** The `href` as written on the anchor, after sanitization. */
    href: string;
    /** The anchor itself, for a host that wants its text or its `rel`. */
    anchor: HTMLAnchorElement;
    /** The message the link sits in, or `null` for a bubble mounted without one. */
    messageId: string | null;
}

/**
 * Detail payload for `aparte-branch-navigate`.
 * Dispatched by the bubble's branch-picker buttons; the viewport listens
 * (bubbling) and calls `navigateBranch(messageId, direction)` on its repo.
 *
 * @event aparte-branch-navigate
 */
export interface AparteBranchNavigateEventDetail extends AparteChatScoped {
    /** Message id whose siblings should be navigated */
    messageId: string;
    /** 'prev' = move to previous sibling, 'next' = move to next sibling */
    direction: 'prev' | 'next';
}

/**
 * Detail payload for `aparte-path-changed`.
 * Dispatched by the viewport in framework-managed mode after the active
 * path of the conversation tree changes (sibling switch, retry, edit, etc.).
 * Consumers (Angular wrapper) reconcile their signal/state from this payload.
 *
 * @event aparte-path-changed
 */
export interface ApartePathChangedEventDetail extends AparteChatScoped {
    /** Messages on the new active path, root → head. */
    messages: AparteMessage[];
    /** Sibling metadata, one entry per message on the path. */
    siblings: AparteSiblingInfo[];
}

/**
 * Detail payload for `aparte-continue`.
 * Dispatched by the Continue button under a reply cut off at the model's length limit (or by
 * the page closing on it). Picked up by the AparteClient, which asks the reply's provider to
 * carry it on (`continueRequest`) and streams what comes into the same message. A host
 * without AparteClient does the same with `createStreamAdapter({ resumeLast: true })`.
 *
 * @event aparte-continue
 */
export interface AparteContinueEventDetail {
    /** Message id of the cut reply to carry on. */
    messageId: string;
    /** Optional id of the host element (aparte-chat) — used by `scopeToTargetId`. */
    targetId?: string;
}

/**
 * Detail payload for `aparte-retry`.
 * Dispatched by the assistant bubble's "Retry" action. Picked up by the
 * AparteClient, which calls `addSiblingOf` on the target viewport and streams
 * a fresh response into the new sibling.
 *
 * @event aparte-retry
 */
export interface AparteRetryEventDetail {
    /** Message id of the assistant response being retried (its sibling will be created). */
    messageId: string;
    /** Optional id of the host element (aparte-chat) — used by `scopeToTargetId`. */
    targetId?: string;
    /**
     * Regenerate with THIS model, for this one turn — "Regenerate with…". `AparteClient`
     * honours both fields, as it does on `aparte-send`, and the new reply records them in
     * `message.model`; the chat's own model is left as it was. The bubble's Regenerate never
     * sends them.
     */
    modelId?: string;
    /** The provider that `modelId` belongs to; defaults to the config's `defaultProvider`. */
    providerId?: string;
}

/**
 * Detail payload for `aparte-edit`.
 * Dispatched by the user bubble after the user confirms an inline edit.
 * Picked up by the AparteClient, which truncates the existing responses to
 * this message and re-streams a new one.
 *
 * @event aparte-edit
 */
export interface AparteEditEventDetail {
    /** Message id of the user message being edited. */
    messageId: string;
    /** New content submitted by the user. */
    content: string;
    /** Optional id of the host element (aparte-chat) — used by `scopeToTargetId`. */
    targetId?: string;
}

/** The chat a command acts on. */
export interface AparteCommandScope {
    config: AparteConfig;
    composer: AparteComposer;
    /** The `<aparte-chat>` or `[data-aparte-chat]` above the composer. */
    chat: HTMLElement | null;
    /** The id `aparte-*` events name this chat by. */
    targetId: string | undefined;
}

/** What a command receives when it is chosen. */
export interface AparteCommandContext extends AparteCommandScope {
    query: string;
    input: AparteComposerInput;
    /** Say something beside the composer for a few seconds: why a command did nothing. */
    notify(text: string): void;
}

/** A command a plugin or an app adds to `@aparte/plugin-triggers`' menu. */
export interface AparteCommand {
    /** The same id twice: the last one answering wins. */
    id: string;
    /** What is typed after the trigger. Defaults to `id`. */
    name?: string;
    /** Defaults to the trigger followed by `name`. */
    label?: string;
    description?: string;
    /** A core icon's name, a short text such as an emoji, or an element. */
    icon?: string | HTMLElement;
    group?: string;
    /**
     * A short status at the end of the row, such as "Beta" or "On trial". It stays on the row
     * while the person filters the list, where the group's heading is gone.
     */
    badge?: string;
    keywords?: readonly string[];
    /** Lower comes first. Default 100. */
    order?: number;
    hidden?: boolean;
    /** Asked each time the menu opens. A command that cannot act here is not listed. */
    enabled?: (scope: AparteCommandScope) => boolean;
    run?: (context: AparteCommandContext) => void | Promise<void>;
    children?: readonly AparteCommand[] | ((scope: AparteCommandScope) => readonly AparteCommand[]);
}

/**
 * Detail payload for `aparte-collect-commands`, sent up when a menu of
 * `@aparte/plugin-triggers` opens. A plugin that has a command listens on `window`, checks
 * `config` is its own, and calls `add`. Core only names the shape: it reads none of it, and
 * neither side imports the other.
 *
 * @event aparte-collect-commands
 */
export interface AparteCollectCommandsEventDetail {
    config: AparteConfig;
    chat: HTMLElement | null;
    composer: AparteComposer;
    add(command: AparteCommand): void;
}

/**
 * Detail payload for `aparte-trigger-select`, sent when a row of
 * `@aparte/plugin-triggers`' menu is chosen. `preventDefault()` leaves the draft untouched.
 *
 * @event aparte-trigger-select
 */
export interface AparteTriggerSelectEventDetail extends AparteChatScoped {
    trigger: { char: string };
    item: { id: string; label: string; data?: unknown };
    query: string;
}

/**
 * Detail payload for `aparte-feedback-reason`: why a reply got a thumbs-down, picked from
 * `setBubbleActions({ feedbackReasons })`.
 *
 * @event aparte-feedback-reason
 */
export interface AparteFeedbackReasonEventDetail extends AparteChatScoped {
    messageId: string;
    reason: string;
}

/**
 * Detail payload for `aparte-feedback`.
 * Dispatched by the assistant bubble's thumbs-up / thumbs-down buttons.
 *
 * @event aparte-feedback
 */
export interface AparteFeedbackEventDetail extends AparteChatScoped {
    /** Message id receiving the feedback. */
    messageId: string;
    /** 'positive' for thumbs-up, 'negative' for thumbs-down. */
    value: 'positive' | 'negative';
}

/**
 * Detail payload for `aparte-action`.
 * Dispatched by a custom action button (registered via `aparteGlobalConfig.registerAction`)
 * in a message-bubble toolbar. Apps listen (bubbling) and dispatch on `actionId`.
 * Mirrors the built-in bubble events (retry/feedback) so custom actions are wired
 * the same way in every framework and in vanilla.
 *
 * @event aparte-action
 */
export interface AparteActionEventDetail {
    /** The registered action's id (from `AparteAction.id`). */
    actionId: string;
    /** Which zone the action was clicked in. */
    zone: AparteActionZone;
    /** Message id of the bubble the action was clicked on. */
    messageId?: string;
    /** Role of that bubble. */
    role?: 'user' | 'assistant';
    /** Optional host element id (aparte-chat) — same use as retry/edit's targetId. */
    targetId?: string;
}

/**
 * Detail payload for `aparte-message-info`.
 * Dispatched by the assistant bubble's info ("i") action button. Apps
 * listen (bubbling) and present a stats popover for the completed response.
 *
 * @event aparte-message-info
 */
export interface AparteMessageInfoEventDetail extends AparteChatScoped {
    /** Message id whose stats should be shown. */
    messageId: string;
    /** Token usage + timing for the message, when available. */
    usage?: AparteUsage;
}

// ─────────────────────────────────────────────────────────────────────────────
// Turn lifecycle
// ─────────────────────────────────────────────────────────────────────────────
//
// Every one of these was dispatched with a real payload and had no declared type,
// so a consumer reading `e.detail` wrote the `(e as CustomEvent).detail` cast the
// event map exists to remove — including in `guides/troubleshooting.md`, which
// printed that cast in a ```ts block.
//
// `targetId` is optional on all of them for one reason: the client's lifecycle
// dispatcher stamps `target.id || undefined`, so a single-instance page with no
// `id` on its `<aparte-chat>` broadcasts without one.

/**
 * Detail payload for `aparte-message-start`.
 * Dispatched when a turn begins, before the first token. The composer and the
 * conversation controller both use it to enter their streaming state.
 *
 * @event aparte-message-start
 */
export interface AparteMessageStartEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /** Id of the assistant message about to stream. */
    messageId: string;
    /** Role of the message being created — `'assistant'` in every current path. */
    role: string;
}

/**
 * Detail payload for `aparte-message-error`.
 * Dispatched when a turn fails. Four core components listen for it, and it is the
 * event `guides/troubleshooting.md` tells you to bind to surface a failure.
 *
 * @event aparte-message-error
 */
export interface AparteMessageErrorEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /** Id of the message that failed. */
    messageId: string;
    /** The failure, with its `code` — not a string, unlike `aparte-compact-error`. */
    error: AparteError;
}

/**
 * Detail payload for `aparte-message-paused`.
 * Dispatched when a server loop pauses the turn on calls only the page can answer — an
 * approval, a browser tool. The turn is not over (`aparte-message-done` follows the
 * resume), but the reply is worth saving now: its paused calls carry the server's
 * ticket, and a conversation saved here can still be answered after a reload. The
 * conversation manager persists on it.
 *
 * @event aparte-message-paused
 */
export interface AparteMessagePausedEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /** Id of the paused reply. */
    messageId: string;
}

/**
 * Detail payload for `aparte-transcript-change`.
 * Dispatched when the app writes into the transcript outside a turn — appends a message
 * (an advisor's reply, a notice) or updates one (a note) through the chat's host or its
 * viewport. Once per write; not for the AI's empty shell, not while a reply streams (the
 * turn's end saves everything). The conversation controller saves on it, so what the app
 * wrote survives a reload.
 *
 * @event aparte-transcript-change
 */
export interface AparteTranscriptChangeEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /** Id of the message written. */
    messageId: string;
    /** What was done to it. */
    change: 'append' | 'update';
}

/**
 * Detail payload for `aparte-message-resumed`.
 * Dispatched when a paused turn goes on: the page answered the paused calls (a person's
 * decision, a browser tool) and the run starts again, into the same reply. The other half
 * of `aparte-message-paused` — what the turn does between the two is wait for the page;
 * after this one, it runs again until `aparte-message-done`.
 *
 * @event aparte-message-resumed
 */
export interface AparteMessageResumedEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /** Id of the reply the run goes on in. */
    messageId: string;
}

/**
 * Detail payload for `aparte-message-aborted`.
 * Dispatched when the user stops a turn.
 *
 * @event aparte-message-aborted
 */
export interface AparteMessageAbortedEventDetail {
    /** Host element id, when the `<aparte-chat>` has one. */
    targetId?: string;
    /**
     * Id of the aborted message — OPTIONAL, and that is not laziness: the composer
     * dispatches this event on its own with only a `targetId`, because a user can
     * press Stop during the pre-flight window before any message id exists.
     */
    messageId?: string;
}

/**
 * Detail payload for `aparte-abort` — a COMMAND, not a notification.
 *
 * `AparteClient` listens for it on `window`; a bring-your-own-composer consumer
 * dispatches it to stop a stream. Nothing in core dispatches it on the consumer's
 * behalf, so its shape is documented here.
 *
 * @event aparte-abort
 */
export interface AparteAbortEventDetail {
    /** Which chat to stop. Omit on a single-chat page. */
    targetId?: string;
}

/**
 * Detail payload for `aparte-compact` — a COMMAND dispatched on `window` to ask for
 * the conversation so far to be summarised.
 *
 * A host dispatches it from a button, and the context gauge's Retry does when no compactor
 * is registered; `@aparte/plugin-compaction` is what answers it. Core itself neither
 * listens for it nor compacts — the events below are the plugin's.
 *
 * @event aparte-compact
 */
export interface AparteCompactEventDetail {
    /** Which chat to compact. Omit on a single-chat page. */
    targetId?: string;
    /**
     * `true` when the request is an automatic one, made without a person asking (an app's
     * own trigger). The plugin counts such a request against its back-off (two failures stop
     * the automatic attempts), which a button's request never is.
     */
    auto?: boolean;
}

/**
 * Detail payload for `aparte-compact-start` — the summarisation began. The point for a
 * host to show a spinner: summarising a long conversation is a model call and takes as
 * long as one.
 *
 * @event aparte-compact-start
 */
export interface AparteCompactStartEventDetail {
    /** The chat being compacted, when it has an id. */
    targetId?: string;
    /**
     * The message the checkpoint will sit on — the first message kept verbatim. The
     * transcript draws its "Summarising the context…" line above that message while the
     * summary is being written.
     */
    messageId?: string;
}

/**
 * Detail payload for `aparte-compact-done`.
 *
 * A union flattened to optional fields, because the two outcomes carry different
 * payloads and a consumer cannot guess which: nothing to compact sends
 * `{ skipped: true, reason }`, a real compaction sends `{ summary, kept, dropped }`.
 *
 * @event aparte-compact-done
 */
export interface AparteCompactDoneEventDetail {
    /** `true` when there was nothing worth summarising; the other two are absent. */
    skipped?: boolean;
    /**
     * Why it was skipped: `empty` (no messages), `nothing-to-drop` (the selector kept
     * everything), `running` (a compaction was already in flight), `streaming` (a turn
     * is in flight in the transcript), `no-window` (the model declares no context window
     * and nothing else sizes the summary request).
     */
    reason?: 'empty' | 'nothing-to-drop' | 'running' | 'streaming' | 'no-window';
    /** The summary that replaced the compacted turns. */
    summary?: string;
    /** How many messages were kept verbatim after the summary. */
    kept?: number;
    /** How many messages the summary replaced. */
    dropped?: number;
    /** The chat that was compacted, when it has an id — so a gauge on a multi-chat page resets only its own. */
    targetId?: string;
    /**
     * The message that now carries the checkpoint (`AparteMessage.contextSummary`), or,
     * on a restore, the message whose separator Restore was pressed on.
     */
    messageId?: string;
    /** How many messages of the path the checkpoint stands for, an earlier summary's included. */
    count?: number;
    /**
     * `true` when this is not a compaction but a Restore: every checkpoint was removed
     * from the transcript and the model reads the original messages again. `summary`,
     * `kept` and `dropped` are absent.
     */
    restored?: boolean;
}

/**
 * Detail payload for `aparte-compact-error`.
 *
 * Note the asymmetry with `aparte-message-error`, which is deliberate rather than
 * hidden: `error` here is a plain string, not an `AparteError`.
 *
 * @event aparte-compact-error
 */
export interface AparteCompactErrorEventDetail {
    /** Human-readable failure reason. */
    error: string;
    /** The chat the compaction was for, when it has an id. */
    targetId?: string;
    /**
     * The message the failed checkpoint would have sat on, when it got that far — the
     * transcript turns its "Summarising the context…" line into a failure with a Retry.
     */
    messageId?: string;
    /**
     * The compaction was cancelled — a Stop, an `abort()`, a Restore — rather than failed.
     * Nothing went wrong and nothing is offered: the transcript and the gauge clear their
     * "Summarising the context…" instead of showing a failure with a Retry, which would
     * bring back a summary the person just turned away.
     */
    aborted?: true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Host-handler events (ratified decision #8, tier b — opt-in, off by default)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detail payload for `aparte-attachment-preview`.
 * Dispatched when a user clicks an image tile, once `setHostHandlers({ attachmentPreview:
 * true })` has declared that you will open a lightbox — or, with `filePreview: true`, a
 * file tile in a sent message whose URL a tab can open. Without the declaration the tile
 * is not interactive at all.
 *
 * @event aparte-attachment-preview
 */
export interface AparteAttachmentPreviewEventDetail extends AparteChatScoped {
    /** Object URL or remote URL of the image or the file. */
    url: string;
    /** File name, or `''` when the attachment carries none. */
    name: string;
    /** The MIME type, `''` when unknown: an image to show in a lightbox, another file to open in a tab. */
    type: string;
}


/**
 * Detail for `aparte-approval-mode-change` — dispatched by `@aparte/plugin-approval`'s
 * `<aparte-approval-mode>` after the person switched the approval mode. Bubbles and
 * crosses shadow roots, so a host can persist the choice from any ancestor.
 *
 * Declared here, like `aparte-model-change`, because a listener in any framework reads
 * `e.detail` through the typed event map. The values are the plugin's four modes
 * (`plan`, `ask`, `auto-edit`, `auto`); typed as strings so core names none of them.
 *
 * @event aparte-approval-mode-change
 */
export interface AparteApprovalModeChangeEventDetail extends AparteChatScoped {
    /** The mode just switched to. */
    mode: string;
    /** The mode it replaced. */
    previousMode: string;
}
