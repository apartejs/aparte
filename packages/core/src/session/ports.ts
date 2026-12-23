/**
 * What a chat's logic asks of the page it runs on, and the only way it asks: the config of its
 * chat, a person's answer, the events an app hears, the files a browser reads. A page answers with
 * `client/page-ports.ts`; a test, a server or a mobile app writes its own.
 */
import type { StreamApprovalResolver } from '@aparte/engine';
import type { AparteStreamRunEvent } from '../client/run-events.js';
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { AparteAttachment } from '../types/models.js';
import type { AparteTurnContext } from '../types/tools.js';

/** The call a person is asked about. */
export type ApprovalCall = Parameters<StreamApprovalResolver>[0];
/** What they answered. */
export type ApprovalDecision = Awaited<ReturnType<StreamApprovalResolver>>;

export interface SessionPorts {
    /** Handed as it is to a tool, a compactor and an observer. The session never reads it. */
    readonly target: unknown;
    readonly files: SessionFiles;
    /** The config of the chat, asked again at each use: an app may attach another. */
    chatConfig(): AparteLogicConfig;
    /** The id of the chat, stamped on what is said of its turns. */
    chatId(): string | undefined;
    /** The conversation open in the chat. Read before a turn's first wait: a person may leave it. */
    conversationId(): string | undefined;
    /** Whether the assistant answers this conversation, or a person took it over. */
    autoReplies(conversationId: string | undefined): boolean;
    /** Ask a person about a call. Rejects when nobody can be asked. */
    ask(call: ApprovalCall, signal: AbortSignal, turn: AparteTurnContext): Promise<ApprovalDecision>;
    emitLifecycleEvent(type: string, detail: Record<string, unknown>): void;
    /** Hand a run's event to whoever observes runs: whether anyone does. */
    observe(event: AparteStreamRunEvent, messageId: string): boolean;
    /** A tool is about to get its row. */
    toolStarting(name: string): void;
    turnDone(): void;
    /**
     * Whether another chat runs into that reply already. One conversation can be open in two, and
     * what carries its last reply on is done once: twice, a server would answer it twice.
     */
    runsElsewhere(messageId: string): boolean;
}

export interface SessionFiles {
    /** The files of a message as it keeps them. */
    attach(files: readonly File[]): AparteAttachment[];
    /** A kept file, read back: never from an address of the web. */
    reopen(attachment: AparteAttachment): Promise<File | undefined>;
    dataUrl(file: File): Promise<string>;
    text(file: File): Promise<string>;
}
