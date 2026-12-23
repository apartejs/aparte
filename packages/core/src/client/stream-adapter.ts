/**
 * stream-adapter.ts — a reply written on a page.
 *
 * The writing itself is `session/reply-writer.ts`, which knows no page. This plugs it into one:
 * lifecycle events are dispatched from the target, the config is the one the chat's element
 * resolves, run-event observers are called, and a tool's stylesheet goes in with its first row.
 *
 * A consumer wires a runner through `AparteClientOptions.streamRunner` — the same pattern as
 * `approvalResolver` (HITL) — and an app with a loop of its own hands it this as its emitter.
 */

import { aparteGlobalConfig, type AparteConfig, type AparteRunEventObserver, type AparteRunEventContext } from '../config/aparte-config.js';
import { resolveConfig } from '../config/config-context.js';
import { injectToolRendererStyles } from '../renderers/tool-renderer-styles.js';
import { createReplyWriter } from '../session/reply-writer.js';
import { dispatchLifecycleEvent } from './lifecycle-events.js';
import type { AparteStreamRunEvent, AparteStreamRunEmitter, StreamAdapterTarget } from './run-events.js';

// Written where nothing draws, for the code that must not load a renderer; still named here.
export { toolRefusal, runSubAgent, startSubAgent } from './run-events.js';
export type { StreamAdapterTarget, AparteStreamRunEvent, AparteStreamRunEmitter, AparteStreamRunOptions, AparteStreamRunner } from './run-events.js';
export { readableToAsyncIterable } from './readable.js';

export interface CreateStreamAdapterOptions {
    /** The chat target element the events are rendered onto. */
    target: StreamAdapterTarget;
    /** Config for tool-renderer lookup + per-tool style injection. */
    config: AparteConfig;
    /** The streamed assistant message id (carried in the run events). */
    messageId: string;
    /**
     * The id of the CHAT the target belongs to, stamped on every lifecycle event the
     * adapter dispatches. The target is whatever renders — a shell's `.viewport`,
     * which has no id of its own — so it cannot be read off the target, and an
     * unstamped event is read as "for every chat on the page". Omitted, the dispatcher
     * falls back to `target.id`, which is right for the viewport-only chat shape.
     */
    targetId?: string;
    /**
     * The conversation the turn belongs to, for the lifecycle events that name it
     * (`aparte-tool-approval-request`). Absent when the chat has none.
     */
    conversationId?: string;
    /**
     * Whether the events this adapter is fed go to the observers of
     * {@link AparteConfig.observeRunEvents}. On by default: an adapter writing a reply is how
     * its run is heard. Pass `false` for an adapter fed events an observer handed you — a
     * sub-agent's, written into its own segment list: they reached every observer already,
     * from the reply's adapter, and a second copy without its `agentId` reads as the reply's.
     *
     * @example
     * // A sub-agent's conversation, written apart from the reply, heard once by the app.
     * const lane = createStreamAdapter({ target: createSegmentList({ messageId }), config, messageId, observe: false });
     */
    observe?: boolean;
    /**
     * Carry on in the message's last segment: the words that come add to the sentence (or the
     * code block) it ends in, instead of starting a segment after it. For a reply cut off and
     * then continued into the same message. Read from `target.getMessage(messageId)` when the
     * adapter is built, and taken back at the first model call only: a later call of the run
     * starts afresh, as it always does.
     *
     * `true` adds what comes as it is: the model was handed the reply so far as its own
     * (prefilled) and writes on token for token, the space before a new word included.
     * `'word'` is for a model asked anew, whose answer starts without that space: one goes
     * between when the reply ends on a word or a sentence's end and the answer starts on a word
     * ("north of" + "France." reads "north of France."). Only in a text segment — code is joined
     * as it comes.
     *
     * @example
     * // A host without AparteClient continuing a reply in place (see `continueRequest`).
     * const emit = createStreamAdapter({ target, config, messageId, resumeLast: true });
     */
    resumeLast?: boolean | 'word';
}

/**
 * Build the event → DOM adapter for one streamed message. Returns a synchronous
 * {@link AparteStreamRunEmitter} to hand to `runStreamAgent` as its `emitter`.
 * Reproduces the inline loop's `targetElement.*` call sequence exactly (validated
 * by the engine parity test against the real loop).
 */
export function createStreamAdapter(opts: CreateStreamAdapterOptions): AparteStreamRunEmitter {
    const { target, config, messageId, targetId, observe = true } = opts;
    // The chat's config: the one its element resolves (a client on the global config also
    // answers a chat with its own), else the adapter's.
    const chatConfig = (): AparteConfig =>
        (typeof Element !== 'undefined' && target instanceof Element ? resolveConfig(target) : config);
    return createReplyWriter({
        ...opts,
        chatConfig,
        emit: (type, detail) => dispatchLifecycleEvent(target, type, detail, targetId),
        // With `observe: false` the caller holds the events: nothing counts as unheard either.
        observe: observe
            ? runEventObservers(() => [chatConfig(), config, aparteGlobalConfig], { messageId, target, ...(targetId !== undefined ? { targetId } : {}) })
            : () => true,
        toolStarting: (name) => {
            const renderer = config.getToolRenderer(name);
            if (renderer) injectToolRendererStyles(name, renderer);
        },
    });
}

/**
 * Hand a reply's events to every observer of `configs`: the chat's config's first, then the
 * adapter's when it is another (a client given `{ config }` as a settings bag, with no boundary on
 * the page), then the global's — each observer once. Says whether anyone was there.
 */
function runEventObservers(
    configs: () => [chat: AparteConfig, ...others: AparteConfig[]],
    about: Omit<AparteRunEventContext, 'config'>,
): (event: AparteStreamRunEvent) => boolean {
    // An observer that threw, reported once for this reply rather than once per token.
    const reported = new Set<AparteRunEventObserver>();
    return (event) => {
        const [chat, ...others] = configs();
        const observers = new Set<AparteRunEventObserver>();
        for (const config of new Set([chat, ...others])) {
            for (const fn of config.getRunEventObservers()) observers.add(fn);
        }
        if (observers.size === 0) return false;
        const context: AparteRunEventContext = { ...about, config: chat };
        for (const fn of observers) {
            try {
                fn(event, context);
            } catch (error) {
                if (!reported.has(fn)) {
                    reported.add(fn);
                    console.error('[aparte] A run-event observer threw; the reply goes on without it. Further throws from it in this reply are not reported.', error);
                }
            }
        }
        return true;
    };
}
