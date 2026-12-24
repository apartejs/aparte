/**
 * A run's events become writes: the half of the agent loop that knows what a reply looks like.
 *
 * `@aparte/engine`'s `runStreamAgent` is the headless loop: it emits high-level run events. This
 * is the other half: it cuts the text into segments with the real `AparteStreamParser`, places a
 * tool's row, a source, a step, and writes them on the target it is given. What it says to the
 * app (a lifecycle event, an observer, a tool's styles) goes through its options, so it runs with
 * no page; `client/stream-adapter.ts` plugs those into a page.
 *
 * DEPENDENCY DIRECTION: `@aparte/core` depends on `@aparte/engine` — first-party, so
 * the zero-third-party-dependency promise is untouched — never the reverse. The
 * run-event contract is engine's: {@link AparteStreamRunEvent} and its siblings
 * (`run-events.ts`) are `StreamRunEvent` & co under core's names, so there is nothing to keep in
 * sync by hand.
 */

import { AparteStreamParser } from '../parsers/aparte-stream-parser.js';
import { segmentContentUpdate } from '../utils/segments.js';
import { endOf } from '../utils/end-of.js';
import { rowIdOf } from './row-of-a-call.js';
import type { AparteLogicConfig } from '../config/logic-config.js';
import type {
    AparteActivitySegment,
    AparteCitation,
    AparteSegment,
    AparteSource,
    AparteThinkingSegment,
    AparteToolCallSegment,
} from '../types/segments.js';
import type { AparteStreamRunEvent, AparteStreamRunEmitter, StreamAdapterTarget } from '../client/run-events.js';
import { uuid } from '../utils/uuid.js';
import { AparteErrorCode } from '../types/errors.js';

/** What a reply is written with. The first five are `createStreamAdapter`'s, documented there. */
export interface ReplyWriterOptions {
    target: StreamAdapterTarget;
    config: AparteLogicConfig;
    messageId: string;
    conversationId?: string | undefined;
    resumeLast?: boolean | 'word' | undefined;
    /** Say a lifecycle event of the reply. */
    emit(type: string, detail: Record<string, unknown>): void;
    /** The config of the chat the reply is in, asked again at each use. */
    chatConfig(): AparteLogicConfig;
    /** Hand an event to whoever observes runs: whether anyone does. */
    observe(event: AparteStreamRunEvent): boolean;
    /** A tool is about to get its row. */
    toolStarting(name: string): void;
}

/**
 * The writer of one reply: a synchronous {@link AparteStreamRunEmitter} to hand to
 * `runStreamAgent` as its `emitter`.
 */
export function createReplyWriter(opts: ReplyWriterOptions): AparteStreamRunEmitter {
    const { target, config, messageId, conversationId, emit: emitLifecycleEvent } = opts;
    // Which turn a call that waits for a person belongs to, on the event that says it waits.
    const turnOf = { messageId, ...(conversationId ? { conversationId } : {}) };

    // Per-turn streaming state (reset on `turn-start`, mirroring `_streamLoop`
    // creating a fresh parser / maps each outer iteration).
    let parser = new AparteStreamParser({ blocks: config.getStreamBlocks() });
    let streaming = new Set<string>();
    let thinkingId: string | null = null;
    // The segment a continued reply carries on in: taken back now, for a run that starts no
    // model call, and again by the first `turn-start`, whose new parser would otherwise drop it.
    let resumeFrom = opts.resumeLast ? target.getMessage?.(messageId)?.segments?.at(-1) ?? null : null;
    // What a new answer is joined to (`resumeLast: 'word'`), until its first words arrive.
    let seam = opts.resumeLast === 'word' && resumeFrom?.type === 'text' ? String(resumeFrom.content ?? '') : null;
    const takeBack = (): void => {
        if (!resumeFrom) {
            seam = null;
            return;
        }
        parser.resume(resumeFrom);
        if (parser.getState().activeSegment) streaming.add(resumeFrom.id);
    };
    takeBack();
    // Each call's segment as `tool-start` built it: a call this run did not start is one a
    // paused run left (see `settle`).
    const toolSegments = new Map<string, AparteToolCallSegment>();
    /** By call: what each has written while it runs. */
    const written = new Map<string, string>();
    const rowsNow = () => (target.getMessage ? target.getMessage(messageId)?.segments : target.segments);
    const rowOf = (toolCallId: string): string => rowIdOf(rowsNow(), toolCallId);
    // The rows drawn `queued` that have not gone on yet: the first change of each takes the
    // mark off. Only theirs, so a step where nothing waits writes what it always wrote.
    const queued = new Set<string>();
    const unqueued = <U extends Partial<AparteToolCallSegment>>(id: string, update: U): U =>
        (queued.delete(id) ? { ...update, queued: undefined } : update);
    // A call this run never started is one a paused run left — a resume replays no
    // `tool-start`. Settling it ends the pause, so its row drops `deferred`, and the
    // server's ticket with it: a saved conversation keeps no answered call "paused".
    const settle = (toolCallId: string, update: Partial<AparteToolCallSegment>): void => {
        const id = rowOf(toolCallId);
        target.updateSegment?.(id, unqueued(id, toolSegments.has(id) ? update : { ...update, deferred: undefined }) as Partial<AparteSegment>);
    };
    let thinkingContent = '';
    let thinkingCollapsed = false;

    // What this model call streamed — its text, the segments the parser cut it into, in
    // order, and the sources it cited — to place each citation in the text segment it falls
    // in (see `placeSources`).
    let callText = '';
    let callTexts = new Map<string, { text: boolean; content: string }>();
    let callSources: AparteSource[] = [];
    let callCitations: AparteCitation[] = [];
    // The segments given a list last time: a later placement that moves it takes it back.
    let given = new Set<string>();
    // Every segment with a body counts, a code block or a reasoning block as much as text:
    // finding the next text segment from the end of the one before would search through it.
    const noteText = (segment: AparteSegment): void => {
        const content = (segment as { content?: unknown }).content;
        if (typeof content === 'string') callTexts.set(segment.id, { text: segment.type === 'text', content });
    };

    /**
     * Give each text segment the sources it cites. A provider's offsets are into the text the
     * call streamed; the parser cut that text at fences and blocks, so each segment is found
     * in it in order, and a citation goes to the segment its end falls in, rebased onto that
     * segment's `content`. It is found a line at a time: a code block in a list, and the text
     * of the item after it, come without the indentation the call wrote. A source no placed
     * citation names — the AI SDK's carry no position, and a passage in a code block gets no
     * chip — joins the last text segment's list, where it is shown without a chip.
     */
    const placeSources = (): void => {
        if (callSources.length === 0) return;
        let cursor = 0;
        const spans = [...callTexts].map(([id, { text, content }]) => {
            const lines: { at: number; start: number; length: number }[] = [];
            let at = 0;
            for (const line of content.split('\n')) {
                const start = callText.indexOf(line, cursor);
                if (start >= 0) {
                    lines.push({ at, start, length: line.length });
                    cursor = start + line.length;
                }
                at += line.length + 1;
                if (at <= content.length && callText[cursor] === '\n') cursor++;
            }
            return { id, text, lines, start: lines[0]?.start ?? -1, end: cursor, citations: [] as AparteCitation[] };
        }).filter((s) => s.text);
        if (spans.length === 0) return;
        /** An offset in the call's text, as an offset in the segment's content. */
        const rebase = (span: typeof spans[number], offset: number): number => {
            const line = span.lines.filter((l) => l.start < offset).at(-1) ?? span.lines[0]!;
            return line.at + Math.max(0, Math.min(line.length + 1, offset - line.start));
        };
        const placed = new Set<string>();
        for (const citation of callCitations) {
            // An end exactly where a segment starts closes nothing in it.
            const span = spans.find((s) => s.start >= 0 && citation.end > s.start && citation.end <= s.end);
            if (!span) continue;
            const end = rebase(span, citation.end);
            const start = citation.start === undefined ? undefined : Math.min(end, rebase(span, citation.start));
            span.citations.push({ ...citation, end, ...(start === undefined ? {} : { start }) });
            for (const id of citation.sources) placed.add(id);
        }
        const last = spans[spans.length - 1]!;
        const now = new Set<string>();
        for (const span of spans) {
            const named = new Set(span.citations.flatMap((c) => c.sources));
            const sources = callSources.filter((s) => named.has(s.id) || (span === last && !placed.has(s.id)));
            if (sources.length === 0) {
                if (given.has(span.id)) target.updateSegment?.(span.id, { sources: undefined, citations: undefined } as Partial<AparteSegment>);
                continue;
            }
            now.add(span.id);
            target.updateSegment?.(span.id, { sources, citations: span.citations } as Partial<AparteSegment>);
        }
        given = now;
    };

    /**
     * The reasoning block has ended: the model moved on, to its answer or to a tool call.
     *
     * Reasoning arrived on its OWN channel (`reasoning_content`), so it never passes through
     * the parser and has no closing delimiter. Its end in band is exactly this: the provider
     * started sending answer text, or a call, so it has stopped sending reasoning. Saying
     * `isStreaming: false` here is what lets a UI show the block's duration, and stop its
     * shimmer, WHILE the answer streams or the tool runs, instead of holding "Thinking" on
     * screen until the turn ends. `endedAt` is unaffected — it was frozen by the last
     * reasoning delta. Folded unless the app keeps reasoning open (`setSegmentDefaults`) —
     * read from the CHAT's config, the one that opened the block on insert: a client on the
     * global config also answers a chat with its own, and reading the client's here snapped
     * an open block shut at the first answer token. Once per block.
     *
     * `fold` only at the answer: a tool call or a new step settles the block without
     * closing it — the answer is the moment it gives way. Not to the reader who opened it:
     * the bubble knows, and leaves that one open (`_applySegmentUpdate`).
     */
    const settleThinking = (fold: boolean): void => {
        if (!thinkingId || thinkingCollapsed) return;
        const keepOpen = !fold || opts.chatConfig().getSegmentDefaults('thinking')?.collapsed === false;
        target.updateSegment?.(thinkingId, keepOpen ? { isStreaming: false } : { collapsed: true, isStreaming: false });
        thinkingCollapsed = true;
    };

    // The reply's steps still open, in the order they opened: the latest shows, and when it
    // ends the one before it shows again. Live only — nothing of it reaches the message.
    // A step's `detail` is what it is about, handed to its label; `step-update` replaces it.
    const steps: { name: string; detail?: Record<string, unknown> }[] = [];
    let shownStep: { name: string; detail?: Record<string, unknown> } | null = null;
    const showStep = (): void => {
        const next = steps.at(-1) ?? null;
        // The entry, not its detail: an update makes a new one, so a detail changed in place
        // (the same object handed again) is drawn again too.
        if (next === shownStep) return;
        shownStep = next;
        if (next?.detail) target.setStep?.(messageId, next.name, next.detail);
        else target.setStep?.(messageId, next?.name ?? null);
    };
    const endSteps = (): void => {
        steps.length = 0;
        showStep();
    };

    /** The text the parser holds is final: written, and the sources placed again over it. */
    const flushText = (): void => {
        const finals = parser.finalize();
        for (const s of finals) {
            noteText(s);
            if (!streaming.has(s.id)) target.addSegment?.(s);
            else if ('content' in s) target.updateSegment?.(s.id, segmentContentUpdate(s));
        }
        // The segments are final now: place again what came before them.
        placeSources();
    };

    // The reply's activities, by segment id: a later event with the same id updates the segment
    // the first one placed — this run's, or the run's before a pause, read off the reply.
    const activities = new Set<string>();
    const placed = (id: string): boolean => {
        if (activities.has(id)) return true;
        if (!rowsNow()?.some((s) => s.id === id)) return false;
        activities.add(id);
        return true;
    };

    const handle = (e: AparteStreamRunEvent): void => {
        switch (e.type) {
            case 'step-start':
                steps.push(e.detail ? { name: e.name, detail: e.detail } : { name: e.name });
                showStep();
                break;

            case 'step-update': {
                // The latest open step of that name says something new; none open, nothing to say.
                const at = steps.map((s) => s.name).lastIndexOf(e.name);
                if (at >= 0) steps[at] = e.detail ? { name: e.name, detail: e.detail } : { name: e.name };
                showStep();
                break;
            }

            case 'step-end': {
                const at = steps.map((s) => s.name).lastIndexOf(e.name);
                if (at >= 0) steps.splice(at, 1);
                showStep();
                break;
            }

            case 'run-start':
                target.updateMessage?.(messageId, { status: 'streaming' });
                break;

            case 'turn-start':
                // The call before this one is over, so is its text: what the parser still holds
                // (a delta ending on a backtick, the start of a tag) is handed over before the
                // parser is replaced. aparté's runner sends `text-flush` first; a server loop of
                // its own may not, and the words were lost (apartejs/aparte#275). After a
                // `text-flush` the parser holds nothing, so this adds nothing twice.
                flushText();
                // A step that was reasoning only (an AG-UI run that finished on it) ends here.
                settleThinking(false);
                parser = new AparteStreamParser({ blocks: config.getStreamBlocks() });
                streaming = new Set();
                takeBack();
                resumeFrom = null;
                callText = '';
                callTexts = new Map();
                // Sources a call had no text segment to give to (it streamed only a code
                // block, or only a tool call) wait for the reply's next text, listed without
                // a chip: their offsets were into that call's text. Renamed, because the
                // next call numbers its own sources from the same `s1`.
                callSources = given.size === 0 ? callSources.map((s) => ({ ...s, id: `${s.id}~` })) : [];
                callCitations = [];
                given = new Set();
                thinkingId = null;
                thinkingContent = '';
                thinkingCollapsed = false;
                break;

            case 'thinking-delta': {
                // Reasoning after its block was settled (the answer started, or a tool was
                // called) is a block of its own, after what came since. Only `turn-start` used
                // to clear the block, so later reasoning in the same turn grew a block that read
                // "Thought for 3s", folded, above the calls made since: a server loop sending one
                // `turn-start` per run (apartejs/aparte#272), or a model that reasons again after
                // it starts answering, within one call.
                if (thinkingId && thinkingCollapsed) {
                    thinkingId = null;
                    thinkingContent = '';
                    thinkingCollapsed = false;
                }
                thinkingContent += e.delta;
                if (!thinkingId) {
                    // No `collapsed` of its own: a field the producer sets beats the app's
                    // `setSegmentDefaults('thinking', …)`, and `true` here meant a streaming
                    // reasoning block could never arrive open. Left unset it renders closed,
                    // as before, unless the app asked for it open.
                    // `isStreaming: true`: the block is arriving, which is what a renderer reads
                    // for it (the label's shimmer). It was left unset and only ever written
                    // `false`, so "still arriving" was never true on this path.
                    const seg: AparteThinkingSegment = {
                        id: `think-${uuid()}`,
                        type: 'thinking',
                        content: thinkingContent,
                        isStreaming: true,
                    };
                    thinkingId = seg.id;
                    streaming.add(seg.id);
                    target.addSegment?.(seg);
                } else {
                    target.updateSegment?.(thinkingId, { content: thinkingContent });
                }
                break;
            }

            case 'text-delta': {
                // Collapse the thinking block when response text starts.
                settleThinking(true);
                let delta = e.delta;
                if (seam !== null && delta) {
                    if (/[\p{L}\p{N}.,;:!?)\]]$/u.test(seam) && /^[\p{L}\p{N}]/u.test(delta)) delta = ` ${delta}`;
                    seam = null;
                }
                callText += delta;
                const result = parser.parse(delta);
                for (const segment of result.segments) {
                    noteText(segment);
                    if (!streaming.has(segment.id)) {
                        target.addSegment?.(segment);
                        streaming.add(segment.id);
                    } else if ('content' in segment) {
                        target.updateSegment?.(segment.id, segmentContentUpdate(segment));
                    }
                }
                const active = parser.getState().activeSegment;
                if (active) {
                    noteText(active);
                    if (!streaming.has(active.id)) {
                        target.addSegment?.(active);
                        streaming.add(active.id);
                    } else {
                        target.updateSegment?.(active.id, segmentContentUpdate(active));
                    }
                } else if (result.segments.length === 0) {
                // Nothing: see the note on the other feeder. The parser is holding
                // an ambiguous prefix, and writing it here duplicated it into
                // `message.content`, which history preferred over the segments.
                }
                break;
            }

            case 'text-flush':
                flushText();
                break;

            case 'activity': {
                const id = `activity-${e.id}`;
                if (placed(id)) {
                    // The same activity again, whole: its segment changes in place, never a second
                    // one — a resumed run's included, which is a new adapter on the same reply.
                    target.updateSegment?.(id, { activityType: e.activityType, content: e.content } as Partial<AparteSegment>);
                    break;
                }
                activities.add(id);
                // Where it first arrived: the text before it ends there, and what follows is
                // written after it, as around a tool call.
                flushText();
                const segment: AparteActivitySegment = { id, type: 'activity', activityId: e.id, activityType: e.activityType, content: e.content };
                target.addSegment?.(segment);
                break;
            }

            case 'sources': {
                // A source sent again is the same one, completed; a citation sent again is not a second one.
                const byId = new Map(callSources.map((s) => [s.id, s]));
                for (const s of Array.isArray(e.sources) ? e.sources : []) byId.set(s.id, { ...byId.get(s.id), ...s });
                callSources = [...byId.values()];
                const seen = new Set(callCitations.map((c) => JSON.stringify([c.start, c.end, c.marker, c.sources])));
                for (const c of Array.isArray(e.citations) ? e.citations : []) {
                    const key = JSON.stringify([c.start, c.end, c.marker, c.sources]);
                    if (!seen.has(key)) { seen.add(key); callCitations.push(c); }
                }
                placeSources();
                break;
            }

            case 'tool-start': {
                // A call ends the reasoning before it, as answer text does.
                settleThinking(false);
                // And the text before it, as an activity does: what the model writes after the
                // call, in the same model call, is written after the row. Left open, it grew the
                // segment above the call, so the answer read as if it came before the tool ran
                // (a provider streaming text, a call, then text: scenario, Gemini).
                flushText();
                const toolSeg: AparteToolCallSegment = {
                    id: `tool-${e.toolCallId}`,
                    type: 'tool_call',
                    toolCall: { id: e.toolCallId, name: e.name, input: e.input as Record<string, unknown> },
                    status: 'pending',
                    // Read while it cannot go on yet: its row now, where the model wrote it.
                    ...(e.queued ? { queued: true as const } : {}),
                };
                toolSegments.set(toolSeg.id, toolSeg);
                if (e.queued) queued.add(toolSeg.id);
                opts.toolStarting(e.name);
                // Always added, whatever it draws. A call a renderer or a display hides
                // used to be left out of the message, and the history a later turn sends
                // is rebuilt from its segments — so the model lost the call it had made,
                // and a reload drew the default row for it. Hiding is the row's business:
                // the call draws an empty placeholder (see the tool_call renderer).
                target.addSegment?.(toolSeg);
                break;
            }

            case 'tool-running': {
                // A queued call goes on: it is a running row from here. One a page left queued when it closed too.
                const id = rowOf(e.toolCallId);
                if (queued.delete(id) || (rowsNow()?.find((s) => s.id === id) as AparteToolCallSegment | undefined)?.queued) target.updateSegment?.(id, { queued: undefined } as Partial<AparteSegment>);
                break;
            }

            case 'tool-awaiting-approval':
                target.updateSegment?.(rowOf(e.toolCallId), unqueued(rowOf(e.toolCallId), { status: 'awaiting-approval' as const }) as Partial<AparteSegment>);
                emitLifecycleEvent('aparte-tool-approval-request', { toolCallId: e.toolCallId, toolName: e.name, input: e.input, ...turnOf });
                break;

            case 'tool-approved':
                settle(e.toolCallId, { status: 'pending' });
                break;

            case 'tool-rejected':
                settle(e.toolCallId, {
                    status: 'rejected',
                    result: e.reason,
                    ...(e.by ? { refusal: e.instruction ? { by: e.by, instruction: e.instruction } : { by: e.by } } : {}),
                });
                break;

            case 'tool-resolved':
                settle(e.toolCallId, {
                    status: 'resolved',
                    result: e.result,
                    ...(e.structuredResult !== undefined ? { structuredResult: e.structuredResult } : {}),
                });
                break;

            case 'tool-output': {
                // What the call has written so far, on its row, for the person: its result takes the place at the end.
                const text = endOf((written.get(e.toolCallId) ?? '') + e.delta, OUTPUT_KEPT);
                written.set(e.toolCallId, text);
                target.updateSegment?.(rowOf(e.toolCallId), { result: text } as Partial<AparteSegment>);
                break;
            }

            case 'tool-aborted': {
                // Allowed before its page closed, and asked about again since: it may have run then.
                const allowed = (rowsNow()?.find((s) => s.id === rowOf(e.toolCallId)) as AparteToolCallSegment | undefined)?.approved;
                settle(e.toolCallId, { status: 'aborted', ...(e.cause ? { abortCause: e.cause } : {}), ...(e.mayHaveRun || allowed ? { mayHaveRun: true as const } : {}) });
                break;
            }

            case 'tool-failed':
                // The call failed: the row settles on its one line, with the facts behind it when
                // the runner sent some, as a resolved call keeps them. The run goes on, unless the
                // app ends it there (`onToolError`): the message's error card follows then.
                settle(e.toolCallId, {
                    status: 'failed',
                    result: e.error,
                    ...(e.structuredResult !== undefined ? { structuredResult: e.structuredResult } : {}),
                });
                break;

            case 'turn-limit-exceeded':
                if (e.scope === 'global') {
                    target.addSegment?.({
                        id: `max-turns-${uuid()}`,
                        type: 'error',
                        // The CHAT's text, in its language — resolved from the target, as the
                        // reasoning default is: a client on the global config also answers a
                        // chat with its own.
                        content: opts.chatConfig().t(e.reason === 'repeat' ? 'turnsRepeating' : 'maxTurnsReached').replace('{n}', () => String(e.limit)),
                        code: AparteErrorCode.MAX_TURNS_EXCEEDED,
                    });
                } else if (e.toolCallId) {
                    settle(e.toolCallId, { status: 'aborted', abortCause: 'turn-limit' });
                }
                break;


            case 'run-aborted':
                // The run's end is its text's end, as at `turn-start` (#275): what was written
                // before the stop stays, all of it.
                flushText();
                endSteps();
                emitLifecycleEvent('aparte-message-aborted', { messageId });
                break;

            case 'run-suspended': {
                flushText();
                endSteps();
                // A server loop paused: each pending call records why it waits and the
                // server's ticket (the wire adds `ticket` to this event), so the paused
                // call lives in the conversation the app saves and a reload can answer it.
                const ticket = (e as { ticket?: unknown }).ticket;
                for (const p of e.pending) {
                    // A sub-agent's call is not a row of the reply: nothing here to mark, and a
                    // row of the reply that shared its id must not take its ticket.
                    if (p.agentId != null) continue;
                    const id = rowOf(p.toolCallId);
                    const deferred = { reason: p.reason, ...(typeof ticket === 'string' ? { ticket } : {}) };
                    // Every call is in the message — started here at `tool-start`, or by the run
                    // that paused first — so a pause is always an update of its row. A queued one
                    // waits for the resume now, which `deferred` says.
                    target.updateSegment?.(id, unqueued(id, { deferred }) as Partial<AparteSegment>);
                }
                // The RUN is over; the TURN goes on, through the run that resumes it.
                target.updateMessage?.(messageId, { status: 'completed' });
                if (e.usage) {
                    try { target.setUsage?.(messageId, e.usage); } catch { /* target may not implement setUsage */ }
                }
                // Said once the paused calls are on the reply, so whoever saves the
                // conversation saves them: a reload answers a pause only if it was kept.
                emitLifecycleEvent('aparte-message-paused', { messageId });
                break;
            }

            case 'run-done':
                flushText();
                endSteps();
                // Persisted with the message, so a reload shows a cut-off reply as cut off.
                target.updateMessage?.(messageId, {
                    status: 'completed',
                    ...(e.finishReason ? { finishReason: e.finishReason } : {}),
                });
                if (e.usage) {
                    try { target.setUsage?.(messageId, e.usage); } catch { /* target may not implement setUsage */ }
                }
                break;
        }
    };

    /*
     * The router. A sub-agent's event — one that carries an `agentId`, and `agent-start` /
     * `agent-end` — never reaches the reply's own handling, observed or not: its text is not
     * the reply's, its `turn-start` must not reset the reply's parser, its calls are not the
     * reply's rows, and a run-level event it carries (a hand-written backend) does not end
     * the reply. Here, at the top of the emitter, so every writer — the client's three, an
     * app's own — routes the same way.
     */
    return (e: AparteStreamRunEvent): void => {
        const observed = opts.observe(e);
        const agentId = (e as { agentId?: unknown }).agentId;
        if (agentId == null && e.type !== 'agent-start' && e.type !== 'agent-end') {
            handle(e);
            return;
        }
        const chat = opts.chatConfig();
        if (!observed && !warnedConfigs.has(chat)) {
            warnedConfigs.add(chat);
            console.warn(
                `[aparte] A sub-agent's events arrived (agent "${String(agentId)}") and nothing draws them: `
                + 'they are kept out of the reply and not shown. Add @aparte/plugin-subagents (setupSubagents()) '
                + 'to show one line per sub-agent, or hear them with config.observeRunEvents().',
            );
        }
        // Somebody must still be asked: an app that presents decisions itself listens for
        // this. The one event the router answers itself — the reply has no row for the call.
        if (e.type === 'tool-awaiting-approval') {
            emitLifecycleEvent('aparte-tool-approval-request', { toolCallId: e.toolCallId, toolName: e.name, input: e.input, agentId, ...turnOf });
        }
    };
}

/** How much of what a running call writes its row holds: the end. */
const OUTPUT_KEPT = 100_000;

/** The configs already told that a sub-agent's events went undrawn: once each. */
const warnedConfigs = new WeakSet<AparteLogicConfig>();
