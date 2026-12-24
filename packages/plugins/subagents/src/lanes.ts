/**
 * The lanes: each sub-agent's conversation, kept apart from the reply and saved on the
 * segment that stands for it.
 *
 * Core keeps a sub-agent's events out of the reply and hands every event of the run to the
 * observers of `observeRunEvents`. This observer gives each sub-agent a lane: a segment list
 * (`createSegmentList`) written by a stream adapter of core's own (`createStreamAdapter`), fed
 * the sub-agent's events with their `agentId` taken off, so the lane holds exactly what a
 * reply would — text, reasoning, its tool calls, stamped the same way.
 *
 * A lane lives on its ANCHOR, the segment that stands for the sub-agent: the call that opened
 * it (`tool-<toolCallId>`, in a field `subagent`), or — with no call, or for the second
 * sub-agent of one call — a `subagent` segment of the plugin's own, added to the reply. A
 * sub-agent of a sub-agent follows the same two rules inside its parent's lane. The anchor is
 * written once per animation frame while text streams, and at once for everything a person
 * must see or the conversation must keep: a new segment, a tool's state, the sub-agent's end,
 * the run's end or pause — the conversation is saved on those, so the lane is on the segment
 * before anyone saves it.
 *
 * Memory is per reply, emptied when its run ends (done, stopped, failed), kept across a pause
 * (the run resumes into the same reply), and capped.
 */
import {
    createSegmentList,
    createStreamAdapter,
    sessionOf,
    type AparteMessage,
    type AparteRunEventContext,
    type AparteSegment,
    type AparteSegmentList,
    type AparteStreamRunEmitter,
    type AparteStreamRunEvent,
    type AparteToolCallSegment,
    type StreamAdapterTarget,
} from '@aparte/core';
import { subagentOf, subagentStatus } from './status.js';
import { stepEnded, stepStarted, stepUpdated, stepsEnded } from './steps.js';
import { lineMoved } from './open.js';
import {
    SUBAGENT_SEGMENT_TYPE,
    type AparteSubagent,
    type AparteSubagentStatus,
    type AparteSubagentSegment,
} from './types.js';

/** Replies followed at once by one setup: past this, the oldest is forgotten (a run nobody ended). */
const MAX_RUNS = 64;
/** Sub-agents in one reply: past this, a new one is not drawn. */
const MAX_LANES = 512;
/** Events held for sub-agents not announced yet, per reply. */
const MAX_EARLY = 2000;

/** Events written at the next frame: the ones that only grow what is already there. */
const COALESCED = new Set<AparteStreamRunEvent['type']>(['text-delta', 'thinking-delta', 'sources', 'text-flush', 'turn-start', 'tool-output']);

/** A call's state that a person or the turn is still waiting on. */
const isOpen = (status: AparteToolCallSegment['status'] | undefined): boolean =>
    (status ?? 'pending') === 'pending' || status === 'awaiting-approval';

/** A sub-agent's anchor, just written: which chat, which reply, which agent, and the segment as it is now. */
export interface LaneWrite {
    readonly target: object;
    readonly targetId?: string;
    readonly messageId: string;
    readonly agentId: string;
    readonly anchor: AparteSegment;
}

/**
 * The last anchor written for each sub-agent of a run still going, by reply and agent: what a
 * view opened in the middle of a run reads before the next write reaches it — the chat a
 * framework mirrors may not hold the lane yet. Dropped when the run ends: the conversation
 * holds it then.
 */
const lastWrites = new Map<string, LaneWrite>();
const writeKey = (messageId: string, agentId: string): string => `${messageId}\u0000${agentId}`;

/** The last anchor written for this sub-agent while its run goes on, if any. */
export function lastLaneWrite(messageId: string, agentId: string): LaneWrite | undefined {
    return lastWrites.get(writeKey(messageId, agentId));
}

/** Who hears every anchor written, from every setup: the standalone views. */
const laneWatchers = new Set<(write: LaneWrite) => void>();

/**
 * Hear every sub-agent's anchor as it is written — once a frame while it streams, at once
 * for everything else. What `<aparte-subagent-view>` follows a live sub-agent with.
 */
export function watchLaneWrites(fn: (write: LaneWrite) => void): () => void {
    laneWatchers.add(fn);
    return () => { laneWatchers.delete(fn); };
}

/**
 * Who draws a reply's sub-agents, when two setups hear the same run (one on a chat's config,
 * one on the global): the first to see a sub-agent's event, which is the chat's — observers
 * are called the chat's config first. Per target, per reply.
 */
const claims = new WeakMap<object, Map<string, object>>();

function claim(target: object, messageId: string, owner: object): boolean {
    let byMessage = claims.get(target);
    if (!byMessage) claims.set(target, (byMessage = new Map()));
    const holder = byMessage.get(messageId);
    if (holder) return holder === owner;
    byMessage.set(messageId, owner);
    return true;
}

function release(target: object, messageId: string, owner: object): void {
    const byMessage = claims.get(target);
    if (byMessage?.get(messageId) === owner) byMessage.delete(messageId);
}

/** Once per animation frame where there is one (a page), else on a short timer (Node, a worker). */
function nextFrame(fn: () => void): () => void {
    if (typeof requestAnimationFrame === 'function') {
        const handle = requestAnimationFrame(fn);
        return () => cancelAnimationFrame(handle);
    }
    const handle = setTimeout(fn, 16);
    return () => clearTimeout(handle);
}

interface Lane {
    readonly id: string;
    name?: string;
    description?: string;
    model?: string;
    readonly parentId?: string;
    /** The call that opened it, as its `agent-start` named it: a re-announce on another call is another sub-agent. */
    /** Set again when a lane heard before its call moves onto it (`moveOntoCall`), as its anchor is. */
    toolCallId?: string;
    status: AparteSubagentStatus;
    result?: string;
    error?: string;
    /** Its conversation, and the adapter that writes it. */
    readonly list: AparteSegmentList;
    readonly emit: AparteStreamRunEmitter;
    /** Where its anchor lives: the reply, or its parent's lane. */
    readonly host: Lane | null;
    anchorId: string;
    anchorKind: 'call' | 'own';
    /** The anchor exists: its call's row was added. */
    ready: boolean;
    /** Its own anchor streams while it works. */
    streaming: boolean;
    /** Its calls waiting for a person. */
    readonly asking: Set<string>;
    /** The plugin set the spawning call to `awaiting-approval`, and owes it its `pending` back. */
    holding: boolean;
    readonly depth: number;
    /** The run's pauses when it was heard: one heard before its call is in the same stretch. */
    readonly heardIn: number;
}

interface Run {
    readonly messageId: string;
    /** What stays the same for its chat whoever shows it: who draws this reply is written there. */
    readonly seat: object;
    /** As the run named it: what a view beside the chat compares. */
    readonly given: AparteRunEventContext['target'];
    readonly target: StreamAdapterTarget;
    readonly targetId?: string;
    readonly lanes: Map<string, Lane>;
    /** The sub-agent each call opened, per host (`''` for the reply, else the parent's id). */
    readonly callAgents: Map<string, string>;
    /** Events for sub-agents not announced yet (a resume after a reload). */
    readonly early: Map<string, AparteStreamRunEvent[]>;
    earlyCount: number;
    /** Lanes whose call has not been started yet, by host and call. */
    readonly awaitingRow: Map<string, Lane[]>;
    /** Lanes whose call's row was just started: ready once the reply has added it. */
    rowsDue: Lane[];
    readonly dirty: Set<Lane>;
    cancelFrame: (() => void) | null;
    closed: boolean;
    unlisten: () => void;
    /** How many times it paused (`run-suspended`) and went on in this page. */
    pauses: number;
}

/** Cancel the frame a run's writes wait for, if any. */
function stopFrame(run: Run): void {
    const cancel = run.cancelFrame;
    run.cancelFrame = null;
    cancel?.();
}

const hostKey = (host: Lane | null, toolCallId: string): string => `${host?.id ?? ''}\u0000${toolCallId}`;

/** The plugin segment that stands for a sub-agent no call opened. */
const ownSegmentId = (agentId: string): string => `subagent-${agentId}`;

/** That id, or one beside it when the host holds it already: a reused id's first sub-agent keeps its own. */
function freeOwnId(segments: readonly AparteSegment[] | undefined, agentId: string): string {
    const base = ownSegmentId(agentId);
    let id = base;
    for (let n = 2; segments?.some((s) => s.id === id); n += 1) id = `${base}-${n}`;
    return id;
}

/** The chat of a run, by what stays the same while its element shows another conversation. */
const seatOf = (ctx: AparteRunEventContext): object => sessionOf(ctx.target as unknown as Element) ?? ctx.target;
/** The reply of a run, as its chat holds it now. */
const replyIn = (ctx: AparteRunEventContext): AparteMessage | undefined =>
    (sessionOf(ctx.target as unknown as Element) ?? ctx.target as StreamAdapterTarget).getMessage?.(ctx.messageId);

/**
 * The chat a run writes in: its session when it has one, which stays that conversation's while the
 * element shows another. An element of the app's own is written through its own methods.
 *
 * Every write is on the reply of the run, by its id. A segment's id says it within one reply only: a
 * server that sends no ids has its calls numbered anew in each.
 */
function chatOfRun(ctx: AparteRunEventContext): StreamAdapterTarget {
    const session = sessionOf(ctx.target as unknown as Element);
    if (!session) return ctx.target as StreamAdapterTarget;
    const { target, messageId } = ctx;
    const ears = new Map<unknown, () => void>();
    return {
        id: ctx.targetId ?? '',
        getMessage: (id: string) => session.getMessage(id),
        getMessages: () => [...session.getMessages()],
        addSegment: (s: AparteSegment) => session.addSegment(messageId, s),
        updateSegment: (id: string, u: Partial<AparteSegment>) => session.updateSegment(messageId, id, u),
        removeSegment: (id: string) => session.removeSegment(messageId, id),
        // A chat nothing shows says nothing on the page.
        dispatchEvent: (e: Event) => (sessionOf(target as unknown as Element) === session ? (target as unknown as EventTarget).dispatchEvent(e) : true),
        addEventListener(type: string, run: (e: Event) => void) {
            const name = type.replace('aparte-', '') as 'message-done';
            ears.set(run, chain(ears.get(run), session.on(name, (detail) => run({ detail } as unknown as Event))));
        },
        removeEventListener(_type: string, run: (e: Event) => void) { ears.get(run)?.(); ears.delete(run); },
    } as unknown as StreamAdapterTarget;
}
const chain = (a: (() => void) | undefined, b: () => void) => (): void => { a?.(); b(); };

/** The observer of one setup, and what forgets everything it follows. */
export function createLanes(): { observe: (event: AparteStreamRunEvent, ctx: AparteRunEventContext) => void; dispose: () => void } {
    const owner = {};
    const runs = new Map<string, Run>();
    /** Replies whose run is over, the latest few: a late event for one opens nothing. */
    const over = new Set<string>();

    /** The reply's segments as the target holds them; `undefined` when the target cannot say. */
    const replySegments = (run: Run): readonly AparteSegment[] | undefined => {
        const t = run.target as { getMessage?: (id: string) => AparteMessage | undefined; getMessages?: () => AparteMessage[] };
        try {
            const message = t.getMessage?.(run.messageId) ?? t.getMessages?.()?.find((m) => m.id === run.messageId);
            return message ? (message.segments ?? []) : undefined;
        } catch {
            return undefined;
        }
    };

    const hostSegments = (run: Run, host: Lane | null): readonly AparteSegment[] | undefined =>
        (host ? host.list.segments : replySegments(run));

    const anchorOf = (run: Run, lane: Lane): AparteSegment | undefined =>
        hostSegments(run, lane.host)?.find((s) => s.id === lane.anchorId);

    /** Whether it, or a sub-agent of it, waits for a person. */
    const isWaiting = (run: Run, lane: Lane): boolean => {
        if (lane.status === 'waiting' || lane.asking.size > 0) return true;
        for (const other of run.lanes.values()) {
            if (other.host === lane && (other.status === 'running' || other.status === 'waiting') && isWaiting(run, other)) return true;
        }
        return false;
    };

    const snapshot = (run: Run, lane: Lane): AparteSubagent => ({
        id: lane.id,
        ...(lane.name !== undefined ? { name: lane.name } : {}),
        ...(lane.description !== undefined ? { description: lane.description } : {}),
        ...(lane.model !== undefined ? { model: lane.model } : {}),
        status: lane.status === 'running' && isWaiting(run, lane) ? 'waiting' : lane.status,
        ...(lane.result !== undefined ? { result: lane.result } : {}),
        ...(lane.error !== undefined ? { error: lane.error } : {}),
        ...(lane.parentId !== undefined ? { parentId: lane.parentId } : {}),
        segments: lane.list.segments as AparteSegment[],
    });

    /**
     * Write a segment of the reply or of a lane — never another reply's. Never after the run
     * either, and that is `flush`'s to refuse: it is the one way here, through `writeAnchor`.
     */
    const write = (run: Run, host: Lane | null, segmentId: string, updates: Record<string, unknown>): void => {
        if (host) {
            host.list.updateSegment?.(segmentId, updates as Partial<AparteSegment>);
            return;
        }
        // The target writes "the reply being streamed"; a reply it can read must hold the
        // segment, or the write would land on another one.
        const segments = replySegments(run);
        if (segments && !segments.some((s) => s.id === segmentId)) return;
        run.target.updateSegment?.(segmentId, updates as Partial<AparteSegment>);
    };

    const writeAnchor = (run: Run, lane: Lane): void => {
        const updates: Record<string, unknown> = { subagent: snapshot(run, lane) };
        if (lane.anchorKind === 'own') {
            updates['isStreaming'] = lane.streaming;
        } else {
            // While it waits for a person, the call that opened it says so: no dots, no fold.
            const call = anchorOf(run, lane) as AparteToolCallSegment | undefined;
            if (call && isOpen(call.status)) {
                const waiting = isWaiting(run, lane);
                if (waiting && call.status !== 'awaiting-approval') {
                    updates['status'] = 'awaiting-approval';
                    // It runs: the question is its sub-agent's. A page closed there does not ask about this call.
                    updates['mayHaveRun'] = true;
                    lane.holding = true;
                } else if (!waiting && lane.holding && call.status === 'awaiting-approval') {
                    updates['status'] = 'pending';
                    updates['mayHaveRun'] = undefined;
                    lane.holding = false;
                }
            }
        }
        write(run, lane.host, lane.anchorId, updates);
        if (run.closed) return;
        // The anchor as the conversation holds it now; a host that cannot be read gets the
        // plugin's own shape, which reads the same state.
        const anchor = anchorOf(run, lane) ?? {
            id: lane.anchorId, type: SUBAGENT_SEGMENT_TYPE, subagent: updates['subagent'], isStreaming: lane.streaming,
        } as AparteSubagentSegment;
        const note: LaneWrite = {
            target: run.given,
            ...(run.targetId !== undefined ? { targetId: run.targetId } : {}),
            messageId: run.messageId,
            agentId: lane.id,
            anchor,
        };
        lastWrites.set(writeKey(run.messageId, lane.id), note);
        for (const fn of [...laneWatchers]) {
            try {
                fn(note);
            } catch (err) {
                console.error('[aparte] a sub-agent view threw', err);
            }
        }
    };

    /** Write every lane that changed, a sub-agent before the parent whose lane holds it. */
    const flush = (run: Run): void => {
        if (run.closed) return;
        stopFrame(run);
        for (let guard = 0; run.dirty.size > 0 && guard < 10_000; guard += 1) {
            let deepest: Lane | undefined;
            for (const lane of run.dirty) if (!deepest || lane.depth > deepest.depth) deepest = lane;
            run.dirty.delete(deepest!);
            if (deepest!.ready) writeAnchor(run, deepest!);
        }
        // Writing a parent's lane scheduled a frame there is nothing left for.
        stopFrame(run);
    };

    const schedule = (run: Run): void => {
        if (run.cancelFrame || run.closed) return;
        run.cancelFrame = nextFrame(() => {
            run.cancelFrame = null;
            flush(run);
        });
    };

    // Named as core's own helper is, and with its contract: on the chat, bubbling, composed,
    // stamped with the chat's id. The events reference reads where an event goes out from this name.
    const dispatchLifecycleEvent = (run: Run, name: string, detail: Record<string, unknown>): void => {
        if (typeof CustomEvent !== 'function') return;
        const id = run.targetId ?? ((run.target as { id?: unknown }).id || undefined);
        try {
            run.target.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail: { targetId: id, ...detail } }));
        } catch { /* a target that cannot dispatch hears nothing */ }
    };

    const dispatchEnd = (run: Run, lane: Lane, status: AparteSubagentStatus, reason?: string): void =>
        dispatchLifecycleEvent(run, 'aparte-subagent-end', { messageId: run.messageId, agentId: lane.id, status, ...(reason !== undefined ? { reason } : {}) });

    /** The lane's open segments, settled: its text streams no more, and at the run's end its open calls stop. */
    const settleLane = (lane: Lane, calls: boolean): void => {
        // Its last words first: what its parser still holds (a delta ending on a backtick) is
        // handed over, as at the end of a reply. A server that sends no `text-flush` before
        // `agent-end` lost them from the transcript (apartejs/aparte#275); one that does
        // leaves the parser empty, and this adds nothing.
        lane.emit({ type: 'text-flush' } as AparteStreamRunEvent);
        for (const segment of lane.list.segments) {
            if (segment.type === 'tool_call') {
                if (calls && isOpen((segment as AparteToolCallSegment).status)) {
                    lane.list.updateSegment?.(segment.id, { status: 'aborted' } as Partial<AparteSegment>);
                }
            } else if (segment.isStreaming === true) {
                lane.list.updateSegment?.(segment.id, { isStreaming: false });
            }
        }
    };

    /** The run is over: everything written one last time, then forgotten. */
    const close = (run: Run): void => {
        if (run.closed) return;
        for (const lane of run.lanes.values()) {
            const working = lane.status === 'running' || lane.status === 'waiting';
            stepsEnded(run.messageId, lane.id);
            settleLane(lane, true);
            lane.streaming = false;
            run.dirty.add(lane);
            if (working) dispatchEnd(run, lane, 'stopped');
        }
        flush(run);
        forget(run);
    };

    /** Drop a run without writing anything. */
    const forget = (run: Run): void => {
        for (const lane of run.lanes.values()) {
            stepsEnded(run.messageId, lane.id);
            lastWrites.delete(writeKey(run.messageId, lane.id));
        }
        run.closed = true;
        stopFrame(run);
        run.unlisten();
        release(run.seat, run.messageId, owner);
        if (runs.get(run.messageId) === run) runs.delete(run.messageId);
        over.add(run.messageId);
        if (over.size > MAX_RUNS) over.delete(over.values().next().value!);
    };

    const markDirty = (run: Run, lane: Lane, now: boolean): void => {
        run.dirty.add(lane);
        if (now) flush(run);
        else schedule(run);
    };

    /** The rows started since the last event are in the reply now: their lanes can be written. */
    const settleDueRows = (run: Run): void => {
        if (run.rowsDue.length === 0) return;
        const due = run.rowsDue;
        run.rowsDue = [];
        for (const lane of due) {
            lane.ready = true;
            run.dirty.add(lane);
        }
        flush(run);
    };

    /** A call was started: a sub-agent announced before it can be written now. */
    const callStarted = (run: Run, host: Lane | null, toolCallId: string): void => {
        const key = hostKey(host, toolCallId);
        const held = run.awaitingRow.get(key);
        if (!held) return;
        run.awaitingRow.delete(key);
        if (host) {
            // A lane's call is in its list as soon as its adapter is fed.
            for (const lane of held) { lane.ready = true; run.dirty.add(lane); }
            flush(run);
            return;
        }
        // The reply's row is added AFTER the observers hear `tool-start`: ready on the next
        // event, or once this one has been handled.
        run.rowsDue.push(...held);
        queueMicrotask(() => settleDueRows(run));
    };

    const listen = (run: Run): (() => void) => {
        const target = run.target as Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>;
        if (typeof target.addEventListener !== 'function' || typeof target.removeEventListener !== 'function') return () => {};
        const mine = (e: Event): boolean => (e as CustomEvent<{ messageId?: unknown }>).detail?.messageId === run.messageId;
        const onEnd = (e: Event): void => { if (mine(e)) close(run); };
        // A pause keeps the lanes, and written: the conversation is saved on this event. The
        // reply's own segments were just settled with the message, so a sub-agent still
        // working gets its own segment back open.
        const onPause = (e: Event): void => {
            if (!mine(e)) return;
            for (const lane of run.lanes.values()) run.dirty.add(lane);
            flush(run);
        };
        // Capture, on the target itself: before the chat's own listeners, which save.
        const ends = ['aparte-message-done', 'aparte-message-aborted', 'aparte-message-error'];
        for (const name of ends) target.addEventListener!(name, onEnd, true);
        target.addEventListener!('aparte-message-paused', onPause, true);
        return () => {
            for (const name of ends) target.removeEventListener!(name, onEnd, true);
            target.removeEventListener!('aparte-message-paused', onPause, true);
        };
    };

    const openRun = (ctx: AparteRunEventContext): Run | undefined => {
        const seat = seatOf(ctx);
        if (!claim(seat, ctx.messageId, owner)) return undefined;
        if (runs.size >= MAX_RUNS) {
            const oldest = runs.values().next().value;
            if (oldest) forget(oldest);
        }
        const run: Run = {
            messageId: ctx.messageId,
            seat,
            target: chatOfRun(ctx),
            given: ctx.target,
            ...(ctx.targetId !== undefined ? { targetId: ctx.targetId } : {}),
            lanes: new Map(),
            callAgents: new Map(),
            early: new Map(),
            earlyCount: 0,
            awaitingRow: new Map(),
            rowsDue: [],
            dirty: new Set(),
            cancelFrame: null,
            closed: false,
            unlisten: () => {},
            pauses: 0,
        };
        run.unlisten = listen(run);
        runs.set(ctx.messageId, run);
        return run;
    };

    /** What the host already holds for this sub-agent: a lane saved before a reload, resumed now. */
    const savedAnchor = (segments: readonly AparteSegment[] | undefined, agentId: string, toolCallId?: string): AparteSegment | undefined => {
        if (!segments) return undefined;
        return segments.find((s) => s.id === ownSegmentId(agentId) && subagentOf(s)?.id === agentId)
            ?? (toolCallId
                ? segments.find((s) => s.id === `tool-${toolCallId}` && subagentOf(s)?.id === agentId)
                // Named again with no call (an AG-UI runner meeting a tagged event after a
                // reload): the call it was saved on, while a sub-agent under its id still waits
                // or works there. Only the call it named was looked for, and it got a second line.
                : [...segments].reverse().find((s) => s.type === 'tool_call' && subagentOf(s)?.id === agentId && goesOn(s)));
    };

    /**
     * The saved line of a sub-agent anywhere in the reply, with the saved sub-agents it sits
     * under, outermost first. One a sub-agent opened is saved in that one's transcript: looked
     * for in the reply's own segments only, it was never found, and its resumed work went to a
     * second, top-level line.
     */
    const savedDeep = (
        segments: readonly AparteSegment[] | undefined,
        agentId: string,
        toolCallId?: string,
        under: AparteSegment[] = [],
    ): { anchor: AparteSegment; under: AparteSegment[] } | undefined => {
        const here = savedAnchor(segments, agentId, toolCallId);
        if (here) return { anchor: here, under };
        for (const segment of segments ?? []) {
            const inner = subagentOf(segment)?.segments;
            if (!inner?.length) continue;
            const found = savedDeep(inner, agentId, toolCallId, [...under, segment]);
            if (found) return found;
        }
        return undefined;
    };

    /**
     * Take up the saved sub-agents a nested one sits under, outermost first, so its line is found
     * in its parent's transcript. Returns the id of the one it sits directly under.
     */
    const takeUpUnder = (run: Run, under: AparteSegment[], ctx: AparteRunEventContext): string | undefined => {
        let parentId: string | undefined;
        for (const anchor of under) {
            const agent = subagentOf(anchor);
            if (!agent) return parentId;
            if (!run.lanes.has(agent.id)) {
                const call = anchor.type === 'tool_call' ? (anchor as AparteToolCallSegment).toolCall?.id : undefined;
                startAgent(run, {
                    type: 'agent-start',
                    agentId: agent.id,
                    ...(parentId ? { parentAgentId: parentId } : {}),
                    ...(call ? { toolCallId: call } : {}),
                }, ctx);
            }
            parentId = agent.id;
        }
        return parentId;
    };

    /**
     * A lane on a line of its own, moved onto a call of its host: its line taken out, the call's
     * row its anchor from now on. Only when the row is there and no other sub-agent holds it;
     * otherwise nothing moves and the caller treats the announcement as it would have.
     */
    const moveOntoCall = (run: Run, lane: Lane, toolCallId: string): boolean => {
        const segments = hostSegments(run, lane.host);
        const callId = `tool-${toolCallId}`;
        const key = hostKey(lane.host, toolCallId);
        const row = segments?.find((s) => s.id === callId);
        if (!row || run.callAgents.has(key) || (subagentOf(row) && subagentOf(row)!.id !== lane.id)) return false;
        const target = (lane.host ? lane.host.list : run.target) as { removeSegment?: (id: string) => void };
        if (!target.removeSegment) return false;
        target.removeSegment(lane.anchorId);
        // What named its own line names its call now: a view opened on it follows it there.
        lineMoved(run.messageId, `own:${lane.anchorId}`, toolCallId);
        lane.anchorKind = 'call';
        lane.anchorId = callId;
        lane.toolCallId = toolCallId;
        run.callAgents.set(key, lane.id);
        return true;
    };

    /** A saved sub-agent a resume can take up: one that was waiting or working when it was saved. */
    const goesOn = (anchor: AparteSegment): boolean => {
        const status = subagentStatus(anchor);
        return status === 'waiting' || status === 'running';
    };

    /** A lane whose id a new sub-agent now carries: settled as it stands, written, and no longer reached by its id. */
    const retire = (run: Run, lane: Lane): void => {
        run.lanes.delete(lane.id);
        stepsEnded(run.messageId, lane.id);
        if (lane.status === 'running' || lane.status === 'waiting') {
            lane.status = 'stopped';
            settleLane(lane, true);
            lane.streaming = false;
            dispatchEnd(run, lane, 'stopped');
        }
        markDirty(run, lane, true);
    };

    const startAgent = (run: Run, e: Extract<AparteStreamRunEvent, { type: 'agent-start' }>, ctx: AparteRunEventContext): void => {
        const known = run.lanes.get(e.agentId);
        /*
         * A resumed sub-agent is re-announced on the call that opened it (AG-UI), or on none:
         * the same lane, working again. On ANOTHER call it is another sub-agent under a reused
         * id — a backend that mints ids per request names a resume's first one like the paused
         * run's — and taking it for the first one resumed wrote its name and its text on the
         * first one's line. The first one is over; the new one gets a line of its own.
         * With no call (a detached sub-agent), a finished one is the tell: nothing resumes a
         * sub-agent that ended, so its id announced again is a new one. Only one left waiting
         * or running goes on.
         */
        const over = known !== undefined && (known.status === 'done' || known.status === 'failed' || known.status === 'stopped' || known.status === 'partial');
        // Heard before it named its call (an AG-UI agent's tagged event ahead of SUBAGENT_STARTED):
        // a line of its own, still at work, now announced on a call of its host. The same sub-agent:
        // it moves onto that call, rather than being taken for another under the same id, which
        // read the first line Stopped and split what it said across two lines. Moved, it carries
        // that call, and goes on below as any lane announced again; not moved, it is retired.
        // Only in the stretch of the run that heard it: one left waiting by a pause is a line of
        // its own for good, and the resume's sub-agent under its id on a call is another one.
        if (known && !over && known.toolCallId === undefined && known.anchorKind === 'own' && e.toolCallId !== undefined && known.heardIn === run.pauses) {
            moveOntoCall(run, known, e.toolCallId);
        }
        const reused = known !== undefined && (e.toolCallId !== undefined ? e.toolCallId !== known.toolCallId : over);
        if (known && reused) retire(run, known);
        if (known && !reused) {
            known.status = 'running';
            delete known.result;
            delete known.error;
            if (e.name !== undefined) known.name = e.name;
            if (e.description !== undefined) known.description = e.description;
            if (e.model !== undefined) known.model = e.model;
            known.streaming = true;
            announce(run, known, e.toolCallId);
            markDirty(run, known, true);
            return;
        }
        if (run.lanes.size >= MAX_LANES) return;

        // Announced again with no parent (an AG-UI runner meeting a tagged event after a reload),
        // while its saved line sits in a saved sub-agent's transcript: that one is taken up first,
        // and this one goes on under it.
        if (!e.parentAgentId && !known && !savedAnchor(hostSegments(run, null), e.agentId, e.toolCallId)) {
            const deep = savedDeep(hostSegments(run, null), e.agentId, e.toolCallId);
            if (deep && deep.under.length > 0 && goesOn(deep.anchor)) {
                const parentAgentId = takeUpUnder(run, deep.under, ctx);
                if (parentAgentId && run.lanes.has(parentAgentId)) {
                    startAgent(run, { ...e, parentAgentId }, ctx);
                    return;
                }
            }
        }

        const host = e.parentAgentId ? (run.lanes.get(e.parentAgentId) ?? null) : null;
        const segments = hostSegments(run, host);
        // What the host holds under this id is the retired one's, never this one's to adopt.
        const saved = reused ? undefined : savedAnchor(segments, e.agentId, e.toolCallId);
        // Named again with no call, found on the call it was saved on: that call is its.
        const toolCallId = e.toolCallId ?? (saved?.type === 'tool_call' ? (saved as AparteToolCallSegment).toolCall?.id : undefined);
        const callKey = toolCallId ? hostKey(host, toolCallId) : '';
        const callId = toolCallId ? `tool-${toolCallId}` : '';
        const callTaken = callKey !== '' && (run.callAgents.has(callKey)
            || !!segments?.some((s) => s.id === callId && subagentOf(s) && subagentOf(s)!.id !== e.agentId));
        const onCall = saved ? saved.type === 'tool_call' : callKey !== '' && !callTaken;
        if (onCall) run.callAgents.set(callKey, e.agentId);

        const previous = saved ? subagentOf(saved) : undefined;
        // A saved line taken up is a pause resumed: its calls waiting for an approval stay open.
        const list = createSegmentList({ messageId: run.messageId, ...(previous ? { segments: previous.segments, paused: true } : {}), config: ctx.config });
        const lane: Lane = {
            id: e.agentId,
            ...(e.name !== undefined ? { name: e.name } : previous?.name !== undefined ? { name: previous.name } : {}),
            ...(e.description !== undefined ? { description: e.description } : previous?.description !== undefined ? { description: previous.description } : {}),
            ...(e.model !== undefined ? { model: e.model } : previous?.model !== undefined ? { model: previous.model } : {}),
            ...(e.parentAgentId !== undefined ? { parentId: e.parentAgentId } : {}),
            ...(toolCallId !== undefined ? { toolCallId } : {}),
            status: 'running',
            list,
            // Not observed: every observer heard these events from the reply's adapter already.
            emit: createStreamAdapter({ target: list, config: ctx.config, messageId: run.messageId, observe: false }),
            host,
            anchorId: onCall ? callId : saved ? saved.id : freeOwnId(segments, e.agentId),
            anchorKind: onCall ? 'call' : 'own',
            ready: true,
            streaming: true,
            asking: new Set(),
            // A saved call that opened a sub-agent and reads "waiting" was marked so by this plugin,
            // while its sub-agent asked: taken up after a reload, it is the lane's to give back,
            // or it read "awaiting approval" while the sub-agent worked again.
            holding: saved?.type === 'tool_call' && (saved as AparteToolCallSegment).status === 'awaiting-approval',
            depth: host ? host.depth + 1 : 0,
            heardIn: run.pauses,
        };
        run.lanes.set(lane.id, lane);
        list.onChange(() => {
            if (!run.closed) {
                run.dirty.add(lane);
                schedule(run);
            }
        });

        if (lane.anchorKind === 'call' && !saved && segments && !segments.some((s) => s.id === lane.anchorId)) {
            // Announced before its call was started: written once the call's row is there.
            lane.ready = false;
            const key = callKey;
            run.awaitingRow.set(key, [...(run.awaitingRow.get(key) ?? []), lane]);
        } else if (lane.anchorKind === 'own' && !saved && !run.closed) {
            const segment: AparteSubagentSegment = {
                id: lane.anchorId,
                type: SUBAGENT_SEGMENT_TYPE,
                subagent: snapshot(run, lane),
                isStreaming: true,
            };
            if (host) host.list.addSegment?.(segment);
            else run.target.addSegment?.(segment);
        }

        announce(run, lane, toolCallId);
        // What arrived for it before it was announced.
        const early = run.early.get(lane.id);
        if (early) {
            run.early.delete(lane.id);
            run.earlyCount -= early.length;
            for (const event of early) feed(run, lane, event);
        }
        markDirty(run, lane, true);
    };

    const announce = (run: Run, lane: Lane, toolCallId: string | undefined): void =>
        dispatchLifecycleEvent(run, 'aparte-subagent-start', {
            messageId: run.messageId,
            agentId: lane.id,
            ...(lane.name !== undefined ? { name: lane.name } : {}),
            ...(lane.description !== undefined ? { description: lane.description } : {}),
            ...(toolCallId !== undefined ? { toolCallId } : {}),
            ...(lane.parentId !== undefined ? { parentId: lane.parentId } : {}),
            ...(lane.model !== undefined ? { model: lane.model } : {}),
        });

    const endAgent = (run: Run, e: Extract<AparteStreamRunEvent, { type: 'agent-end' }>): void => {
        const lane = run.lanes.get(e.agentId);
        if (!lane) return;
        lane.status = e.status;
        if (e.result !== undefined) lane.result = e.result;
        if (e.error !== undefined) lane.error = e.error;
        // Waiting is not over: its text and its calls stay as they are, its segment streams on.
        if (e.status !== 'waiting') {
            stepsEnded(run.messageId, lane.id);
            settleLane(lane, false);
            lane.streaming = false;
        }
        dispatchEnd(run, lane, e.status, e.reason);
        markDirty(run, lane, true);
    };

    /** One of the sub-agent's own events, into its lane — without its `agentId`, as a reply's. */
    const feed = (run: Run, lane: Lane, e: AparteStreamRunEvent): void => {
        const { agentId: _owner, ...event } = e as AparteStreamRunEvent & { agentId?: string };
        if ('toolCallId' in event && typeof event.toolCallId === 'string') {
            if (event.type === 'tool-awaiting-approval') lane.asking.add(event.toolCallId);
            else if (event.type !== 'tool-start') lane.asking.delete(event.toolCallId);
        }
        // Its step is said on its line, live, and kept out of its conversation: the line reads
        // it at the draw this event's write brings about.
        if (event.type === 'step-start') stepStarted(run.messageId, lane.id, event.name, event.detail);
        else if (event.type === 'step-update') stepUpdated(run.messageId, lane.id, event.name, event.detail);
        else if (event.type === 'step-end') stepEnded(run.messageId, lane.id, event.name);
        const before = lane.list.segments.length;
        lane.emit(event as AparteStreamRunEvent);
        if (event.type === 'tool-start') callStarted(run, lane, event.toolCallId);
        const now = !COALESCED.has(event.type) || lane.list.segments.length !== before;
        markDirty(run, lane, now);
    };

    const observe = (event: AparteStreamRunEvent, ctx: AparteRunEventContext): void => {
        const agentId = (event as { agentId?: unknown }).agentId;
        const attributed = typeof agentId === 'string' || event.type === 'agent-start' || event.type === 'agent-end';
        let run = runs.get(ctx.messageId);
        // The same reply, whoever shows it now: a chat answered by another client has a session of its own over it.
        if (run && run.given !== ctx.target && run.target.getMessage?.(run.messageId) !== replyIn(ctx)) return;
        if (!run) {
            if (!attributed || over.has(ctx.messageId)) return;
            run = openRun(ctx);
            if (!run) return;
        }
        settleDueRows(run);

        if (!attributed) {
            switch (event.type) {
                case 'tool-start':
                    callStarted(run, null, event.toolCallId);
                    break;
                case 'run-suspended':
                    for (const lane of run.lanes.values()) run.dirty.add(lane);
                    flush(run);
                    run.pauses += 1;
                    break;
                case 'run-done':
                case 'run-aborted':
                    close(run);
                    break;
                default:
                    break;
            }
            return;
        }
        if (event.type === 'agent-start') {
            startAgent(run, event, ctx);
            return;
        }
        if (event.type === 'agent-end') {
            endAgent(run, event);
            return;
        }
        // A sub-agent never ends the run, nor its own lane's reply.
        if (event.type === 'run-start' || event.type === 'run-done' || event.type === 'run-aborted' || event.type === 'run-suspended') return;
        const lane = run.lanes.get(agentId as string);
        if (lane) {
            feed(run, lane, event);
            return;
        }
        // Saved before a reload and resumed without being announced again (an AG-UI agent
        // answering its call through a ticket): its saved line takes it up, while it was waiting
        // or working. Held "until it is announced", its events were dropped at the run's end,
        // and the transcript kept a call that ran as waiting, then Stopped.
        const deep = savedDeep(hostSegments(run, null), agentId as string);
        if (deep && goesOn(deep.anchor)) {
            const saved = deep.anchor;
            const call = saved.type === 'tool_call' ? (saved as AparteToolCallSegment).toolCall?.id : undefined;
            const parentAgentId = takeUpUnder(run, deep.under, ctx);
            startAgent(run, {
                type: 'agent-start',
                agentId: agentId as string,
                ...(parentAgentId ? { parentAgentId } : {}),
                ...(call ? { toolCallId: call } : {}),
            }, ctx);
            const resumed = run.lanes.get(agentId as string);
            if (resumed) {
                feed(run, resumed, event);
                return;
            }
        }
        // Not announced yet (a resume after a reload): held until it is.
        if (run.earlyCount >= MAX_EARLY) return;
        run.early.set(agentId as string, [...(run.early.get(agentId as string) ?? []), event]);
        run.earlyCount += 1;
    };

    return {
        observe,
        dispose: () => {
            for (const run of [...runs.values()]) forget(run);
        },
    };
}
