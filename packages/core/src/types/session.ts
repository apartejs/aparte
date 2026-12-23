/**
 * A chat with no page under it: one conversation, its versions, the reply being written, what
 * waits for a person and what waits its turn. A page shows it, a phone shows it, a script drives it.
 */
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import type { AparteWaiting, AparteWaitingAnswer } from '../session/chat-waits.js';
import type { SessionOptions } from '../session/options.js';
import type { AparteFinishReason, AparteUsage } from './chat.js';
import type { AparteError } from './errors.js';
import type { AparteMessage, AparteMessageToken } from './models.js';
import type { AparteSegment } from './segments.js';

export type { AparteWaiting, AparteWaitingAnswer, AparteWaitingApproval, AparteWaitingQuestion } from '../session/chat-waits.js';

export type AparteUnsubscribe = () => void;

/** A file to send. A browser's `File` is one; elsewhere, `ports.readFile` reads it. */
export interface AparteFileRef {
    readonly name: string;
    readonly type: string;
    readonly size?: number;
    readonly uri?: string;
}

/** A message to send. */
export interface AparteDraft {
    content: string;
    files?: readonly AparteFileRef[];
    tokens?: readonly AparteMessageToken[];
    meta?: Record<string, unknown>;
    providerId?: string;
    modelId?: string;
}
/** A message that waits for the reply being written to end. */
export interface AparteQueuedDraft extends AparteDraft { readonly id: string }

/** What the place a session runs in gives it. All of it is optional. */
export interface ApartePorts {
    /** When to tell the readers. On a page, give a frame. Absent: a microtask. Returns what cancels it. */
    schedule?(publish: () => void): () => void;
    /** Read a file that is no `File` of a browser. */
    readFile?(file: AparteFileRef, as: 'dataUrl' | 'text'): Promise<string>;
    /**
     * Take `name` and get back what lets go of it; `null` at once when somebody else has it
     * (`wait`: once they let go). One holder per name, across everything that shares the storage.
     * Absent: Web Locks where the platform has them, else this page alone.
     */
    lock?(name: string, wait?: boolean): Promise<(() => void) | null>;
    /**
     * Take `name` and get back what lets go of it; `null` at once when somebody else has it
     * (`wait`: once they let go). One holder per name, across everything that shares the storage:
     * it is what keeps two pages from running one approved call twice. Absent: Web Locks where the
     * platform has them, else this page alone.
     */
    lock?(name: string, wait?: boolean): Promise<(() => void) | null>;
    /** Where a warning goes. Absent: the console. */
    warn?(message: string, error?: unknown): void;
}

/** Never moves while a text arrives: the same object until something of it changes. */
export interface AparteSessionSnapshot {
    readonly conversationId: string | null;
    readonly messageIds: readonly string[];
    readonly status: 'idle' | 'running' | 'waiting';
    /** The reply being written, or about to be: its key or its files are being read. */
    readonly runningId: string | null;
    /** Everything a person must answer, in the order it was asked. */
    readonly waiting: readonly AparteWaiting[];
    readonly queue: readonly AparteQueuedDraft[];
    /** The reply was stopped or failed: what waits no longer leaves on its own, until `sendQueued()` or another `send`. */
    readonly queueHeld: boolean;
}

/** What a person may do with a message now. */
export interface AparteMessageAbilities {
    readonly retry: boolean;
    readonly edit: boolean;
    readonly continue: boolean;
    readonly versions: { readonly index: number; readonly count: number };
}

/**
 * `ended`: the reply is over, well, stopped or failed: its `status`, and `message-done` or
 * `message-error`, say which. `queued`: it waits its turn. `refused`: nothing moved. Another outcome may
 * be added in a minor: give your `switch` a default.
 */
export interface AparteActResult {
    readonly outcome: 'ended' | 'queued' | 'refused';
    /** The reply. `null`: there is none, no provider could answer. For `queued`, the id it has in `queue`. */
    readonly messageId: string | null;
}

export interface AparteSessionEvents {
    'sent': { readonly messageId: string };
    'message-start': { readonly messageId: string };
    'message-done': { readonly messageId: string; readonly usage?: AparteUsage; readonly finishReason?: AparteFinishReason };
    'message-error': { readonly messageId: string; readonly error: AparteError };
    'message-aborted': { readonly messageId: string };
    'message-paused': { readonly messageId: string };
    'message-resumed': { readonly messageId: string };
}

/** Every option of a turn that needs no page: what `AparteClientOptions` holds too. */
export type AparteTurnOptions = Omit<SessionOptions, 'echoUserMessage'>;

export interface AparteSessionOptions extends AparteTurnOptions {
    config: AparteLogicConfig;
    /** The chat's own name, not its conversation's. Absent: one is made. */
    id?: string;
    initial?: readonly AparteMessage[] | ExportedMessageRepository;
    ports?: ApartePorts;
    /**
     * A send while a reply is written: it waits its turn, cuts the reply, or is refused.
     * @default 'queue'
     */
    whenBusy?: 'queue' | 'replace' | 'refuse';
}

/** One chat: what it holds, what it does, and who hears of it. {@link createChatSession} makes one. */
export interface AparteChatSession {
    readonly id: string;
    readonly config: AparteLogicConfig;
    /** Over: every action is refused from now on, and nobody is told of a write. */
    readonly disposed: boolean;

    // ── read ──
    getSnapshot(): AparteSessionSnapshot;
    getMessage(id: string): AparteMessage | undefined;
    getMessages(): readonly AparteMessage[];
    can(messageId: string): AparteMessageAbilities;
    /**
     * Told when the snapshot changes. From the first call on, somebody reads what waits for a person: an
     * approval waits for `answer()`, even while nobody listens, until `stop()` or `dispose()`.
     */
    subscribe(listener: () => void): AparteUnsubscribe;
    subscribeMessage(id: string, listener: () => void): AparteUnsubscribe;
    subscribeMessages(listener: () => void): AparteUnsubscribe;
    /** Each piece of text, at once: not on the `schedule` of the rest. `length`: the whole text's, `append` included. */
    onDelta(listener: (delta: { readonly messageId: string; readonly segmentId: string; readonly append: string; readonly length: number }) => void): AparteUnsubscribe;
    on<K extends keyof AparteSessionEvents>(type: K, listener: (event: AparteSessionEvents[K]) => void): AparteUnsubscribe;

    // ── act: each promise settles when the reply is over ──
    send(draft: string | AparteDraft): Promise<AparteActResult>;
    /** Always gives the hand back. What waits its turn is held. */
    stop(): void;
    retry(messageId: string, model?: { providerId?: string; modelId?: string }): Promise<AparteActResult>;
    /** `'branch'` (default): the message as it was, and its answers, stay as another version. */
    edit(messageId: string, content: string, options?: { mode?: 'branch' | 'replace' }): Promise<AparteActResult>;
    continue(messageId: string): Promise<AparteActResult>;
    switchVersion(messageId: string, to: 'prev' | 'next'): boolean;
    /**
     * Answer what waits, by its id. `false`: nothing waits under it any more, or another page
     * answered first. A promise, because the other pages have to be asked.
     */
    answer(waitingId: string, answer: AparteWaitingAnswer): Promise<boolean>;
    /** Ask again what a closed page left waiting in the last reply. */
    resume(): Promise<AparteActResult>;
    /** Take one queued message back, or all of them. */
    takeQueued(id?: string): AparteQueuedDraft[];
    /** Let a held queue go: the first message now, or once the reply being written has ended. */
    sendQueued(): Promise<AparteActResult>;
    /** What is being typed and not sent. Tells nobody: the field that shows it is the reader. */
    draft: string;

    // ── write oneself: every write names its message ──
    append(message: AparteMessage): void;
    update(messageId: string, updates: Partial<AparteMessage>): void;
    addSegment(messageId: string, segment: AparteSegment): void;
    updateSegment(messageId: string, segmentId: string, updates: Partial<AparteSegment>): void;
    removeSegment(messageId: string, segmentId: string): void;
    removeFrom(messageId: string): void;
    /** Another list: the reply being written stops, the queue goes. */
    setMessages(messages: readonly AparteMessage[]): void;
    importTree(tree: ExportedMessageRepository): void;
    exportTree(): ExportedMessageRepository;

    /** Keep it alive while something shows it; the last release disposes of it, a moment later (StrictMode). */
    activate(): AparteUnsubscribe;
    /** Stop the reply and let go of everything. For whoever created it. */
    dispose(): void;
}
