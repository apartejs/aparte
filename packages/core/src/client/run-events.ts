/**
 * What a run says and what drives it: the types a runner, a tool handler and the stream adapter
 * share, and engine's helpers under core's name. Nothing here draws, so the server handler, the
 * runners and the config read it without loading a renderer.
 */
import type { AparteMessage } from '../types/models.js';
import type { AparteSegment } from '../types/segments.js';
import type { AparteUsage } from '../types/chat.js';
import type { Event } from '../types/dom.js';
import type { StreamRunEvent, StreamRunEmitter, StreamRunOptions, StreamUsage } from '@aparte/engine';
import { toolRefusal as engineToolRefusal, runSubAgent as engineRunSubAgent, startSubAgent as engineStartSubAgent } from '@aparte/engine';

/**
 * The DOM-free run events `@aparte/engine`'s `runStreamAgent` emits — engine's
 * `StreamRunEvent`, under core's name. See `packages/engine/src/agent/stream-events.ts`
 * for the per-event documentation.
 */
export type AparteStreamRunEvent = StreamRunEvent;

/**
 * What a refused tool call tells the model, and who refused it — engine's `toolRefusal`,
 * under core's roof. `reason` is the sentence the model reads (the refuser's own, else
 * the person's words quoted, else "Tool execution was rejected by the user."); `by` and
 * `instruction` are what a row shows the person.
 *
 * For a runner that answers an agent the loop does not run (an AG-UI agent, a server):
 * it writes the sentence the loop writes, so the model reads one refusal however it ran.
 *
 * @example
 * toolRefusal({ instruction: 'use the staging bucket' });
 * // → { reason: 'The user rejected this tool call and said: use the staging bucket',
 * //     by: 'person', instruction: 'use the staging bucket' }
 */
export const toolRefusal: typeof engineToolRefusal = engineToolRefusal;

/**
 * Run a sub-agent from inside a tool handler — engine's `runSubAgent`, under core's roof.
 * `run` is the handler's `context.run`, `signal` its second argument; `request` is the
 * sub-agent's own conversation. Its events reach the page as the sub-agent's: kept out of
 * the reply, and handed to the observers of {@link AparteConfig.observeRunEvents}.
 *
 * Resolves `{ status, text }` and never rejects for a sub-agent that failed, so the tool
 * decides what the model reads. A handler called without a run (a browser tool answering
 * a paused server run) has nothing to open one from, and rejects with a clear error.
 *
 * @example
 * aparteGlobalConfig.registerTool(researchTool, async (call, signal, context) => {
 *   const child = await runSubAgent(context!.run!, {
 *     name: 'researcher',
 *     request: { modelId: 'your-model', messages: [{ role: 'user', content: String(call.input['task']) }] },
 *   }, signal);
 *   return { toolCallId: call.id, content: child.text };
 * });
 */
export const runSubAgent: typeof engineRunSubAgent = engineRunSubAgent;

/**
 * Start a sub-agent in the background, from inside a tool handler — engine's `startSubAgent`.
 * The handler answers at once and the model goes on, writing and calling tools, while the
 * sub-agent works on its own line; the reply does not end before it is back. Once the model
 * has nothing more to say, the loop waits for the sub-agents still at work, tells the model
 * how each ended, and asks it again. A Stop, a pause of the run, the turn limit or a crash
 * stop it.
 *
 * @example
 * aparteGlobalConfig.registerTool(researchTool, async (call, _signal, context) => {
 *   startSubAgent(context!.run!, {
 *     name: 'researcher',
 *     request: { modelId: 'your-model', messages: [{ role: 'user', content: String(call.input['task']) }] },
 *   });
 *   return { toolCallId: call.id, content: 'The researcher is on it; its answer comes back to you.' };
 * });
 */
export const startSubAgent: typeof engineStartSubAgent = engineStartSubAgent;

/** Synchronous, ordered event sink — engine's `StreamRunEmitter`. */
export type AparteStreamRunEmitter = StreamRunEmitter;

/**
 * Options for an injected {@link AparteStreamRunner} — engine's `StreamRunOptions`.
 * `AparteClient` builds these from its config / provider / transport and hands them
 * to the runner; core's request, message and tool types are assignable to the
 * structural ones the engine declares, and that assignment is checked where it is
 * made rather than in a guard beside it.
 */
export type AparteStreamRunOptions = StreamRunOptions;

/**
 * A headless structured-stream loop injected via `AparteClientOptions.streamRunner`
 * — the seam by which a host wraps or replaces the loop `AparteClient` runs,
 * which is `@aparte/engine`'s `runStreamAgent` by default.
 *
 * `runStreamAgent` IS this type — pass it, do not cast it. The alias makes any drift
 * between the two packages' message types a typecheck error in the composition itself.
 */
export type AparteStreamRunner = (opts: AparteStreamRunOptions) => Promise<StreamUsage | undefined>;

/**
 * The imperative surface the adapter drives (subset of `AparteChatTargetElement`).
 * Every method is optional so a partial/mock target degrades gracefully.
 */
export interface StreamAdapterTarget {
    updateMessage?(id: string, updates: Partial<AparteMessage>): void;
    updateLastMessage?(content: string, options?: { append?: boolean }): void;
    addSegment?(segment: AparteSegment): void;
    updateSegment?(segmentId: string, updates: Partial<AparteSegment>): void;
    typeName?(text: string): void;
    setUsage?(id: string, usage: AparteUsage): void;
    /**
     * The step the reply is on, live: its name while one is open (the latest one opened),
     * `null` once none is. Told only when it changes, and `null` when the run ends. Never
     * stored — a target that shows nothing of it leaves it out.
     */
    /** The step the reply is on (`null`: none), with what it is about, for its label. */
    setStep?(id: string, name: string | null, detail?: Record<string, unknown>): void;
    /**
     * The message as the target holds it, read for its segments: a reply that resumes after a
     * pause is written by a NEW adapter, and what the paused run placed is found there — an
     * activity sent again under the same id is that one going on, updated in place. The
     * viewport and a wrapper's host have it. A target with neither this nor `segments` is
     * written as if the reply were new.
     */
    getMessage?(id: string): AparteMessage | undefined;
    /**
     * The segments, when the target is itself one list rather than a chat (`createSegmentList`,
     * a sub-agent's conversation): read for the same reason as `getMessage`. Not a message: a
     * list is not a chat that can be asked for one.
     */
    readonly segments?: readonly AparteSegment[];
    dispatchEvent(event: Event): boolean;
}
