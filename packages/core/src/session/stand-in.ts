/**
 * What a tool, a compactor or an observer is handed as its chat (`context.target`) where no element
 * shows it: its messages, through the methods a chat element has, its config and its store. It is on
 * no page, and says nothing there.
 */
import { CONFIG_SLOT } from '../config/config-slot.js';
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { AparteMessage } from '../types/models.js';
import type { AparteSegment } from '../types/segments.js';
import { offerStore, type ChatStore } from './chat-store.js';

export function standIn(store: ChatStore, config: () => AparteLogicConfig, id: () => string): object {
    /**
     * A segment write that names no reply means the one in progress, as on an element; else the latest that
     * holds the segment: a server that sends no ids has its calls numbered anew in each reply.
     */
    const replyOf = (segmentId?: string): string => {
        const holds = (m: AparteMessage | undefined): boolean => Boolean(m?.segments?.some((s) => s.id === segmentId));
        const running = store.streamingId;
        if (segmentId && !(running && holds(store.getMessage(running)))) {
            const latest = store.getAllMessages().filter(holds).at(-1);
            if (latest) return latest.id;
        }
        return running || store.getMessages().at(-1)?.id || '';
    };
    const target = {
        get id() { return id(); },
        // Asked for its chat's name (`chatIdOf`), it is one, with the id of the chat that was left.
        localName: 'aparte-chat', getAttribute: () => null, hasAttribute: () => false,
        isConnected: false, parentElement: null,
        get [CONFIG_SLOT]() { return config(); },
        // Asked for the boundary of its config, it is its own.
        closest: (selector: string): object | null => (selector === '[data-aparte-host]' ? target : null),
        querySelector: () => null, querySelectorAll: () => [],
        dispatchEvent: () => true, addEventListener() { /* nothing is said here */ }, removeEventListener() { /* nothing is said here */ },
        getMessages: () => store.getMessages(),
        getMessage: (messageId: string) => store.getMessage(messageId),
        appendMessage: (message: AparteMessage) => store.append(message),
        updateMessage: (messageId: string, updates: Partial<AparteMessage>) => store.update(messageId, updates),
        addSegment: (segment: AparteSegment) => store.addSegment(replyOf(), segment),
        updateSegment: (segmentId: string, updates: Partial<AparteSegment>) => store.updateSegment(replyOf(segmentId), segmentId, updates),
        removeSegment: (segmentId: string) => store.removeSegment(replyOf(segmentId), segmentId),
        appendToSegment: (segmentId: string, content: string) => store.appendToSegment(replyOf(segmentId), segmentId, content),
    };
    offerStore(target, () => store);
    return target;
}
