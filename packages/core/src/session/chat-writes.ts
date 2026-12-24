/**
 * What a turn reads and writes, every write naming its message. {@link ChatStore} is one.
 *
 * An element that is not aparté's (it has `appendMessage` and the rest, and no store) is written
 * through its own methods, whose segment writes mean "the reply in progress".
 */
import type { StreamAdapterTarget } from '../client/run-events.js';
import type { AparteUsage } from '../types/chat.js';
import type { AparteMessage } from '../types/models.js';
import type { AparteSegment } from '../types/segments.js';
import type { ChatQueue } from './chat-queue.js';
import type { SessionDraft } from './chat-session.js';
import { storeOf, type ChatKeeper, type LeftOpenCall, type StoreWriter } from './chat-store.js';
import type { ChatWaits } from './chat-waits.js';

export interface ChatWrites {
    getMessages(): AparteMessage[];
    /**
     * One message by id, from the whole TREE — unlike `getMessages()`, which returns only the
     * currently active path.
     *
     * The distinction is load-bearing rather than a convenience: a retry or an edit moves the
     * superseded reply off the active path while leaving it in the tree, so anything that looks a
     * message up by id through `getMessages()` silently fails to find one that still exists.
     */
    getMessage(id: string): AparteMessage | undefined;
    append(message: AparteMessage): void;
    update(id: string, updates: Partial<AparteMessage>): void;
    addSegment(messageId: string, segment: AparteSegment): void;
    updateSegment(messageId: string, segmentId: string, updates: Partial<AparteSegment>): void;
    setUsage(messageId: string, usage: AparteUsage): void;
    setStep(messageId: string, name: string | null, detail?: Record<string, unknown>): void;
    addSiblingOf(existingId: string, message: AparteMessage): string | null;
    removeAnswersTo(userMessageId: string): void;
    /** Beneath a message, or at the root: another version of a question. Absent, with the two below, where no store holds the chat. */
    insert?(parentId: string | null, message: AparteMessage): void;
    getParentId?(id: string): string | null | undefined;
    /** A message the person sent is in the chat. */
    sent?(messageId: string): void;
    /** What this chat waits for from a person, and what waits for the reply. Absent where no store holds the chat. */
    readonly waits?: ChatWaits;
    /** The last message shown has a call that waits for a person, whoever runs its loop. */
    readonly asks?: boolean;
    /** Something writes here on its own, whoever started it. */
    readonly busy?: boolean;
    /** Told when a chat of the page shows these messages, and when none does any more (`null`). */
    onSeat?(listener: (chat: object | null) => void): () => void;
    /** Told when the chat that shows these messages is put aside, and when it is back. */
    onAside?(listener: (away: boolean) => void): () => void;
    readonly queue?: ChatQueue;
    /** What sends in it, when code does. */
    drivenBy?(turn: { send(draft: SessionDraft): unknown; readonly modelRunsElsewhere?: boolean }): void;
    /** What has something under way in it: whoever leaves the chat, or closes it, stops it through the store. */
    atWork?(writer: StoreWriter): () => void;
    /** Where it is kept, and what a load found open in it. */
    readonly keeper?: ChatKeeper | null;
    readonly leftOpen?: Map<string, readonly LeftOpenCall[]>;
}

/** The methods of an element an app drives itself. Every one is optional: a partial target degrades gracefully. */
export interface ForeignChatElement {
    appendMessage?(message: AparteMessage): void;
    updateMessage?(id: string, updates: Partial<AparteMessage>): void;
    addSegment?(segment: AparteSegment): void;
    updateSegment?(segmentId: string, updates: Partial<AparteSegment>): void;
    setUsage?(id: string, usage: AparteUsage): void;
    setStep?(id: string, name: string | null, detail?: Record<string, unknown>): void;
    getMessage?(id: string): AparteMessage | undefined;
    getMessages?(): AparteMessage[];
    addSiblingOf?(existingId: string, newMessage: AparteMessage): string | null;
    truncateResponsesAfter?(userMessageId: string): void;
    truncateFrom?(id: string): void;
    /** Its segments, when the element is one reply rather than a chat. */
    readonly segments?: readonly AparteSegment[];
}

export function chatOf(element: ForeignChatElement): ChatWrites {
    const store = storeOf(element);
    if (store) return store;
    const getMessages = (): AparteMessage[] => element.getMessages?.() ?? [];
    return {
        getMessages,
        getMessage: (id) => element.getMessage?.(id) ?? getMessages().find((m) => m.id === id)
            ?? (!element.getMessage && !element.getMessages && element.segments
                ? { id, role: 'assistant', segments: element.segments as AparteSegment[], timestamp: 0 } : undefined),
        append: (message) => element.appendMessage?.(message),
        update(id, updates) {
            if (element.updateMessage) element.updateMessage(id, updates);
            // Nothing to update a message with: an error is still said, as a message of its own.
            else if (updates.status === 'error') element.appendMessage?.({ id, role: 'assistant', timestamp: Date.now(), ...updates });
        },
        addSegment: (_id, segment) => element.addSegment?.(segment),
        updateSegment: (_id, segmentId, updates) => element.updateSegment?.(segmentId, updates),
        setUsage: (id, usage) => element.setUsage?.(id, usage),
        setStep: (id, name, detail) => (detail ? element.setStep?.(id, name, detail) : element.setStep?.(id, name)),
        addSiblingOf: (existingId, message) => element.addSiblingOf?.(existingId, message) ?? null,
        removeAnswersTo(userMessageId) {
            if (element.truncateResponsesAfter) { element.truncateResponsesAfter(userMessageId); return; }
            const path = getMessages();
            const at = path.findIndex((m) => m.id === userMessageId);
            const next = at === -1 ? undefined : path[at + 1];
            if (next) element.truncateFrom?.(next.id);
        },
    };
}

/** The writes of ONE reply, in the shape the reply writer asks for: a segment write names no message there. */
export function replyTarget(chat: ChatWrites, messageId: string): StreamAdapterTarget {
    return {
        updateMessage: (id, updates) => chat.update(id, updates),
        addSegment: (segment) => chat.addSegment(messageId, segment),
        updateSegment: (segmentId, updates) => chat.updateSegment(messageId, segmentId, updates),
        setUsage: (id, usage) => chat.setUsage(id, usage),
        setStep: (id, name, detail) => chat.setStep(id, name, detail),
        getMessage: (id) => chat.getMessage(id),
        // Said by the turn's own `emit`: nothing is dispatched here.
        dispatchEvent: () => true,
    };
}
