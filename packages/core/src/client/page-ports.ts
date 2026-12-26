/**
 * What a chat's session asks of the page: {@link SessionPorts}, answered by the element the chat is
 * in, the config it resolves and the browser that reads its files.
 */
import type { AparteConfig, AparteRunEventContext } from '../config/aparte-config.js';
import { aparteGlobalConfig } from '../config/aparte-config.js';
import { resolveConfig } from '../config/config-context.js';
import { openConversationOf } from '../conversations/open-conversation.js';
import { chatIdOf } from '../interop/chat-events.js';
import { injectToolRendererStyles } from '../renderers/tool-renderer-styles.js';
import { storeOf } from '../session/chat-store.js';
import type { SessionFiles, SessionPorts } from '../session/ports.js';
import { filesToAttachments } from '../utils/files-to-attachments.js';
import { dispatchLifecycleEvent } from './lifecycle-events.js';
import { runEventObservers } from './run-event-observers.js';
import type { StreamAdapterTarget } from './run-events.js';

/** Where a chat is on the page, now: a conversation may be shown by another one later, or by none. */
export interface Seat {
    /** The element it is written through. While none shows it, the one that did. */
    at: HTMLElement;
    /** What stands for that element while none shows it. */
    away: HTMLElement | null;
}

/** `config` is the client's; the chat may resolve another, its own. `client`: what only it knows. */
export function pagePorts(seat: Seat, config: AparteConfig, client: Pick<SessionPorts, 'turnDone' | 'runsElsewhere' | 'session'>): SessionPorts {
    const store = storeOf(seat.at);
    // A target may be a stand-in and no element: the client's config is then the chat's.
    const chatConfig = (): AparteConfig => (seat.at instanceof Element ? resolveConfig(seat.at) : config);
    // One per reply, so an observer that throws is reported once for each. A chat writes one
    // reply at a time, or nearly.
    let observed: { messageId: string; tell: ReturnType<typeof runEventObservers> } | undefined;
    return {
        get target() { return seat.away ?? seat.at; },
        files: pageFiles,
        chatConfig,
        chatId: () => targetIdOf(seat.at),
        conversationId: () => (seat.away ? store?.conversationId : openConversationOf(seat.at)) ?? undefined,
        canAsk: () => !seat.away && chatConfig().canAskNear(seat.at),
        /**
         * Whether the AI answers in a conversation of this chat (`setAutoReply`): the client's
         * config and the chat's must both say so. A chat with its own config answered by the
         * page's client is turned off on its own config — the one its bubbles and composer read,
         * so the buttons they disable and the turns refused here never disagree.
         */
        autoReplies(conversationId) {
            if (!config.getAutoReply(conversationId)) return false;
            const chat = chatConfig();
            return chat === config || chat.getAutoReply(conversationId);
        },
        // Said by the chat when it is one of aparté's, from the element that speaks for it.
        emitLifecycleEvent: store?.say ?? ((type, detail) => dispatchLifecycleEvent(seat.at, type, detail, targetIdOf(seat.at))),
        observe(event, messageId) {
            if (observed?.messageId !== messageId) {
                observed = { messageId, tell: runEventObservers(() => [chatConfig(), config, aparteGlobalConfig], (): Omit<AparteRunEventContext, 'config'> => {
                    const targetId = targetIdOf(seat.at);
                    const session = client.session?.();
                    return { messageId, target: (seat.away ?? seat.at) as unknown as StreamAdapterTarget, ...(session ? { session } : {}), ...(targetId !== undefined ? { targetId } : {}) };
                }) };
            }
            return observed.tell(event);
        },
        toolStarting(name) {
            const renderer = config.getToolRenderer(name);
            if (renderer) injectToolRendererStyles(name, renderer);
        },
        warn: (message, ...error) => console.warn(message, ...error),
        ...client,
    };
}

/** `FileReader` and not `file.text()`: the test pages of an app (jsdom) have no other. */
const read = (file: File, how: 'readAsDataURL' | 'readAsText'): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader[how](file);
});

const pageFiles: SessionFiles = {
    attach: (files) => filesToAttachments([...files]),
    dataUrl: (file) => read(file, 'readAsDataURL'),
    text: (file) => read(file, 'readAsText'),
    /**
     * From the attachment's `blob` (the `File` a send keeps there), else from a `blob:` or `data:`
     * address — what a storage adapter rebuilds on reload. An address on the web is not fetched: a
     * retry makes no request the send did not make.
     */
    async reopen({ blob, name, type, url }) {
        // A file a store turned into JSON is an empty object.
        if (typeof blob?.size === 'number') return blob instanceof File ? blob : new File([blob], name, { type: type || blob.type });
        // The bytes, not the Blob `fetch` resolves: a File built from a Blob of another
        // realm (a test's, a frame's) holds its "[object Blob]" text instead.
        const bytes = /^(blob|data):/i.test(url ?? '')
            ? await fetch(url).then((r) => r.arrayBuffer()).catch(() => undefined)
            : undefined;
        return bytes && new File([bytes], name, { type });
    },
};

/**
 * Which chat a render target BELONGS to — the id the lifecycle events must carry.
 *
 * Not `target.id`: the target is whatever renders, and an `<aparte-chat>` shell
 * delegates that to its `.viewport`, which has no id. So every lifecycle event on
 * a shell-shaped chat went out unstamped, and the receive side reads a missing id
 * as "for every chat on the page" — deliberately, so a single-chat page needs no
 * wiring. On a two-chat page one chat's turn therefore drove every composer.
 *
 * The climb is the same rule `aparte-composer._ownTargetId` uses on the receive
 * side, and it has to be, or the two would disagree about which chat is which:
 * the nearest `aparte-chat` / `[data-aparte-chat]` ancestor (or the element
 * itself) that HAS an id. Deliberately not `chatBoundaryOf` — that returns the
 * boundary whether or not it is identified, and an id-less boundary must fall
 * through to the next one up rather than answer "no id".
 */
export function targetIdOf(el: HTMLElement): string | undefined {
    return chatIdOf(el) ?? (el.id || undefined);
}
