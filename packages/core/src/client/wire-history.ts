/**
 * What one message contributes to the history a turn sends — its tool calls included.
 *
 * A reply goes out in the order it was shown, so a tool's result stays in the model's
 * context on later turns: the text before some calls and those calls as an assistant
 * envelope, each call's answer as a `tool` message, the text after them as the next
 * envelope.
 *
 * Every call is answered, because a provider rejects a request that declares a call
 * with no `tool` message after it: a refusal sends its reason, a crash its error line,
 * and a call that never finished — stopped, still pending — a fixed sentence saying so.
 */
import { endOf } from '../utils/end-of.js';
import type { AparteAttachment, AparteMessage } from '../types/models.js';
import type { AparteChatMessage, AparteContentPart } from '../types/chat.js';
import type { AparteErrorSegment, AparteSegment, AparteToolCallSegment } from '../types/segments.js';
import { AparteErrorCode } from '../types/errors.js';
import { fenceFor } from '../parsers/fence.js';
import { isModelReply } from '../utils/is-model-reply.js';

/** What a compaction summary goes out under, so the model reads it as context and not as the user's words. */
export const COMPACTION_PREAMBLE =
    'The earlier part of this conversation was compacted. This is a summary of what came before; continue from it.';

/** A summary as the model reads it: the preamble, then the text. */
export const underPreamble = (text: string): string => `${COMPACTION_PREAMBLE}\n\n${text}`;

/**
 * The messages that open with a checkpoint's summary, and that opening. Beside the message
 * rather than on it: a field on the message would reach every backend that hands
 * `messages` to a model API as they are, and one that checks its input refuses a field it
 * does not know. The request names it in `_meta.historySummary` instead.
 */
const summaries = new WeakMap<AparteChatMessage, string>();

/** A checkpoint's summary as a history opens with it: a `user` message under the preamble, known as one. */
export function summaryMessage(text: string): AparteChatMessage {
    const message: AparteChatMessage = { role: 'user', content: underPreamble(text) };
    summaries.set(message, message.content as string);
    return message;
}

/** What a history opens with in place of the turns before its checkpoint, when it does: see `summaryMessage`. */
export function historySummaryOf(messages: readonly AparteChatMessage[]): string | undefined {
    for (const message of messages) {
        const summary = summaries.get(message);
        if (summary !== undefined) return summary;
    }
    return undefined;
}

/**
 * Merge ADJACENT messages of the same role into one, so the roles a model receives alternate.
 *
 * Strict chat templates (Gemma 2/3, Mistral, llama.cpp with `--jinja`, vLLM) reject two
 * `user` turns in a row, and once one is in the history every following turn fails the
 * same way. Ordinary situations produce it: a compaction (the summary is a `user` message
 * and the turns kept after it usually start with one), a failed turn (its user message
 * stays in the transcript, its error reply is not sent, and the user writes again), two
 * people writing in a row, and an advisor's message — sent as `assistant`, the service's
 * voice — right after the AI's reply or another advisor's.
 *
 * `user` messages merge, and `assistant` ones that carry no tool calls. A `system`, a
 * `tool`, or an `assistant` with calls carries structure (the calls and the ids that
 * answer them) that concatenating would destroy. Text joins with a blank line; parts
 * concatenate with a text separator between them; a string beside parts becomes a text
 * part, so an image keeps its place. The merged message keeps `name` only when its parts
 * all had the same one. A history that already alternates comes back as the same messages.
 */
export function mergeAdjacentMessages(messages: AparteChatMessage[]): AparteChatMessage[] {
    const asParts = (c: AparteChatMessage['content']): AparteContentPart[] =>
        typeof c === 'string' ? [{ type: 'text', text: c }] : c;
    const mergeable = (m: AparteChatMessage | undefined): boolean =>
        m !== undefined && (m.role === 'user' || (m.role === 'assistant' && !m.toolCalls?.length));
    const out: AparteChatMessage[] = [];
    for (const m of messages) {
        const prev = out[out.length - 1];
        if (!prev || prev.role !== m.role || !mergeable(prev) || !mergeable(m)) {
            out.push(m);
        } else {
            const { name: _prevName, ...base } = prev;
            // One author for the whole message keeps the name. Two authors cannot share one, and
            // dropping it would put an advisor's words in the AI's mouth: each named author's
            // words open with their name instead ("Marie: …"); unnamed words stay as they are.
            const sameAuthor = prev.name === m.name;
            const said = (msg: AparteChatMessage): AparteChatMessage['content'] => {
                if (sameAuthor || !msg.name) return msg.content;
                return typeof msg.content === 'string'
                    ? `${msg.name}: ${msg.content}`
                    : [{ type: 'text', text: `${msg.name}: ` }, ...msg.content];
            };
            const before = said(prev);
            const after = said(m);
            const merged: AparteChatMessage = typeof before === 'string' && typeof after === 'string'
                ? { ...base, content: `${before}\n\n${after}` }
                : { ...base, content: [...asParts(before), { type: 'text', text: '\n\n' }, ...asParts(after)] };
            if (sameAuthor && prev.name !== undefined) merged.name = prev.name;
            // A summary joined to the next message still opens it.
            const summary = summaries.get(prev);
            if (summary !== undefined) summaries.set(merged, summary);
            out[out.length - 1] = merged;
        }
    }
    return out;
}

/** The answer a call that never finished gives the model. */
export const STOPPED_TOOL_TEXT = 'The tool call was stopped before it ran.';

/**
 * What a call still running when the page closed (`abortCause: 'page'`) tells the model: a call
 * a server ran may have finished after the page went, and "stopped before it ran" would have
 * the model run it again.
 */
export const INTERRUPTED_TOOL_TEXT = 'The page closed while this tool call was running; it may have run.';

/** What a call stopped or timed out while it RAN gives the model: it may have changed something. */
export const CUT_TOOL_TEXT = 'The tool call was stopped while it was running; it may have changed something.';

/** What a call allowed before the page closed gives the model, when the person refuses to have it run again. */
export const NOT_AGAIN_TOOL_TEXT = 'The user had allowed this tool call before the page closed, so it may have run already. The user does not want it run again.';

/** How much of what a cut call had written the model reads: its end. */
const CUT_OUTPUT_KEPT = 2000;

/** In place of the results of a reply that filled the context: what was done stays known, the room is freed. */
export const DROPPED_RESULT_TEXT = 'The result was dropped to make room. Call the tool again if you need it.';

/** In place of the results of a reply whose request was refused: one of them may be what is refused. */
export const REFUSED_RESULT_TEXT = 'The result was left out: the request that carried it was refused. Call the tool again if you need it.';

/** In place of the calls of a reply whose request was refused twice: what was called stays known. */
export const callsLeftOut = (reply: AparteMessage): string =>
    `(Tools were called here: ${[...new Set((reply.segments ?? []).flatMap((s) => (s.type === 'tool_call' ? [(s as AparteToolCallSegment).toolCall.name] : [])))].join(', ')}. What they were given and what they answered is left out: the requests that carried it were refused.)`;

/** The answer a call that ran and returned nothing gives the model — not "stopped", or it tries again. */
export const EMPTY_TOOL_TEXT = 'The tool returned no output.';

/** A name no tool had when it was called: the loop's own sentence (`runStreamAgent`), word for word. */
export const noToolText = (name: string): string => `There is no tool named ${name} here.`;

function answerOf(segment: AparteToolCallSegment): string {
    const result = segment.result?.trim();
    /** Cut while it ran: it may have acted, and the end of what it wrote says how far it went. */
    const cut = (sentence: string): string => (result ? `${sentence} It had written:\n${endOf(result, CUT_OUTPUT_KEPT)}` : sentence);
    if (segment.status === 'resolved') return result || EMPTY_TOOL_TEXT;
    if (segment.status === 'failed') return result || 'The tool failed.';
    // Cut by the page while it ran: it may have run, and "stopped before it ran" would have the
    // model run it again.
    if (segment.status === 'aborted' && segment.abortCause === 'page') return cut(INTERRUPTED_TOOL_TEXT);
    if (segment.status === 'aborted' && segment.abortCause === 'no-handler') return noToolText(segment.toolCall.name);
    // One that had written had begun, whether or not whoever saved it says so: its words are never its result.
    if (segment.status === 'aborted') return segment.mayHaveRun || result ? cut(CUT_TOOL_TEXT) : STOPPED_TOOL_TEXT;
    if (segment.status === 'rejected') return result || STOPPED_TOOL_TEXT;
    return STOPPED_TOOL_TEXT;
}

/** A paused call still waiting for its answer — the one a resume leaves open for the server. */
export const isOpenDeferred = (segment: AparteSegment): segment is AparteToolCallSegment =>
    segment.type === 'tool_call'
    && Boolean((segment as AparteToolCallSegment).deferred)
    && ((segment as AparteToolCallSegment).status === 'awaiting-approval' || (segment as AparteToolCallSegment).status === 'pending');

/**
 * A call a resume leaves open: a paused one, and one not finished — still RUNNING, or
 * WAITING for a person with no ticket of its own: the call that opened a sub-agent paused
 * under it is not finished (a plugin may mark it waiting while the sub-agent's question is
 * up), and answering it `STOPPED_TOOL_TEXT` would tell the model it never ran. A server loop
 * never pauses on an unfinished call without its ticket (each call has settled or carries
 * one by then), so its resume is unchanged.
 */
export const isLeftOpen = (segment: AparteSegment): segment is AparteToolCallSegment =>
    segment.type === 'tool_call'
    && ((segment as AparteToolCallSegment).status === 'pending' || (segment as AparteToolCallSegment).status === 'awaiting-approval');

/**
 * `textOf` turns a run of non-call segments into the text a model reads back — the
 * client's own reconstruction, so a fence or an artifact reads the same whether a call
 * sits beside it or not.
 */
export function wireTurns(
    message: AparteMessage,
    textOf: (segments: AparteSegment[]) => string,
    options: {
        /**
         * Leave this message's paused calls unanswered — and its calls still running: the
         * request that RESUMES them sends the envelope with those calls open, for the
         * server to answer them.
         */
        openDeferred?: boolean;
        /** The model is asked to go on from here: what this step wrote after its calls is said with them, or the request would end on the model's own words. */
        goesOn?: boolean;
        /** What stands for each result longer than it: the reply filled the context, or was refused with them. */
        inPlaceOfResults?: string | undefined;
    } = {},
): AparteChatMessage[] {
    const segments = message.segments ?? [];
    if (message.role !== 'assistant' || !segments.some((s) => s.type === 'tool_call')) {
        const content = textOf(segments) || (typeof message.content === 'string' ? message.content : '');
        return content ? [{ role: message.role as AparteChatMessage['role'], content }] : [];
    }
    const out: AparteChatMessage[] = [];
    let texts: AparteSegment[] = [];
    let calls: AparteToolCallSegment[] = [];
    const flush = (): void => {
        const content = textOf(texts);
        if (calls.length === 0) {
            if (content) out.push({ role: 'assistant', content });
        } else {
            out.push({
                role: 'assistant',
                content,
                toolCalls: calls.map((c) => ({ id: c.toolCall.id, name: c.toolCall.name, input: c.toolCall.input })),
            });
            for (const c of calls) {
                if (options.openDeferred && isLeftOpen(c)) continue;
                const answer = answerOf(c);
                const { inPlaceOfResults: stand } = options;
                out.push({ role: 'tool', content: stand !== undefined && answer.length > stand.length ? stand : answer, toolCallId: c.toolCall.id, toolName: c.toolCall.name });
            }
        }
        texts = [];
        calls = [];
    };
    // Once a call is left open, the rest of the reply joins its envelope. The paused run
    // wrote ONE envelope for its turn, text after the calls included, and the server
    // resumes the calls that END the history: a second envelope after an open call is a
    // call left unanswered, and trailing text ends the history on no call at all.
    let open = false;
    for (const segment of segments) {
        if (segment.type === 'tool_call') {
            calls.push(segment as AparteToolCallSegment);
            if (options.openDeferred && isLeftOpen(segment)) open = true;
        } else {
            if (calls.length > 0 && !open) flush();
            texts.push(segment);
        }
    }
    const step = options.goesOn && calls.length === 0 ? out.filter((m) => m.toolCalls?.length).at(-1) : undefined;
    if (step) step.content = [step.content, textOf(texts)].filter(Boolean).join('\n');
    else flush();
    return out;
}

/**
 * A turn that has not finished yet. `status` is OPTIONAL on `AparteMessage`, so
 * the question the history gates can ask is "is this still in flight?", never
 * "is this completed?".
 *
 * The gates ask the first, because a host that SEEDS a transcript
 * — restoring a saved conversation, hydrating a server-rendered one — has no
 * reason to invent a status for turns that are already over. Asking "is this
 * completed?" would leave the cutoff at 0 and slice away the whole transcript: the
 * model would get the new question with no context, and nothing in the UI would say
 * so, because the viewport still shows every message.
 */
export const isInFlight = (m: AparteMessage): boolean => m.status === 'streaming' || m.status === 'pending';

/**
 * Segments → the text a model can read back.
 *
 * Fences and the language tag are kept. Without them the model re-reads its own
 * code as prose — which is how it starts explaining a snippet it believes it
 * wrote in English. A block that shows fences of its own takes a longer one, or it
 * would end at the first it shows.
 *
 * A type core does not know — a registered block grammar's (an artifact, a
 * citation, a file), a consumer's custom segment — follows one rule: its
 * `content` if it has one, else its `fallback`, else nothing. Dropping such a
 * segment would make a document the model had just produced invisible on the very
 * next turn, so it could not be asked to change the thing it had built. An artifact
 * is a plugin's type like any other and follows this rule. Such a segment may also say
 * what goes around its content (`wire`): the tag a grammar read it from, with the id the
 * model needs to name it again.
 *
 * `activity` stays out too: it is progress shown to a person, and its content the agent's data.
 *
 * `thinking` and `tool_call` stay out on purpose — the first is the model's own
 * scratchpad, and most APIs neither want it back nor bill for it kindly; the
 * second is not text: `wireMessages` sends a reply's calls as the assistant's
 * `toolCalls` and the `tool` messages answering them (`wireTurns`).
 */
export function segmentsToWireText(segments: AparteMessage['segments']): string {
    if (!segments?.length) return '';
    const parts: string[] = [];
    for (const segment of segments) {
        const content = (segment as { content?: string }).content;
        if (segment.type === 'text') {
            if (content) parts.push(content);
        } else if (segment.type === 'code') {
            const lang = (segment as { language?: string }).language ?? '';
            const fence = fenceFor(content ?? '');
            parts.push(`${fence}${lang}\n${content ?? ''}\n${fence}`);
        } else if (segment.type === 'thinking' || segment.type === 'tool_call' || segment.type === 'error' || segment.type === 'activity') {
            // An activity is shown to a person, never read back by the model: named here, because
            // the rule below would send its content.
            continue;
        } else if (typeof content === 'string' && content) {
            // What the segment says goes around its content (`AparteSegmentBase.wire`).
            const wire = (segment as { wire?: { before?: unknown; after?: unknown } }).wire;
            const before = wire && typeof wire.before === 'string' ? wire.before : '';
            const after = wire && typeof wire.after === 'string' ? wire.after : '';
            parts.push(`${before}${content}${after}`);
        } else {
            const fallback = (segment as { fallback?: string }).fallback;
            if (fallback) parts.push(fallback);
        }
    }
    return parts.join('\n').trim();
}

/**
 * What the model is told it said last turn — reconstructed from what was
 * RENDERED, not from the raw-text field.
 *
 * The segments are what the reader saw, so they come first. `content` is the
 * fallback, and that is not vestigial: a non-streaming transport writes the whole
 * reply there and creates no segments at all.
 */
function extractWireText(message: AparteMessage): string {
    const rendered = segmentsToWireText(message.segments);
    if (rendered) return rendered;
    if (typeof message.content === 'string' && message.content) return message.content;
    return '';
}

/**
 * A message's text as the MODEL should read it — the one mapper both history
 * paths use, so the compaction preamble cannot be applied on retry and edit and
 * forgotten on the ordinary send, which is what the first review of this feature
 * caught: the summary went out on every normal turn as something the user said.
 */
export function messageWireText(message: AparteMessage): string {
    const text = extractWireText(message);
    return message.compaction ? underPreamble(text) : text;
}

/**
 * What a cut reply is carried on from (`aparte-continue`), or `null` where Continue cannot
 * carry it on honestly — the one rule the bubble's button and the client both read, so the
 * button is never drawn where the click would do nothing:
 * - nothing written yet (the cut came while the model reasoned): there is nothing to go on from;
 * - a tool call in it: the request would carry the reply's words without the call and its
 *   result, and a call the page closed on may have run — carrying on could run it again.
 *
 * A code block it stopped in goes back open: a cut lands inside the code far more often than
 * right after its fence. The error a failed Continue left under the reply is not part of it.
 */
export function continuationOf(segments: AparteMessage['segments']): string | null {
    const written = (segments ?? []).filter((s) => s.type !== 'error');
    if (written.some((s) => s.type === 'tool_call')) return null;
    const text = segmentsToWireText(written);
    if (!text.trim()) return null;
    return written.at(-1)?.type === 'code' ? text.replace(/\n`{3,}$/, '') : text;
}

/**
 * The codes after which the same request fails again: too long for the window, refused by
 * the provider's policy, malformed. Every other code is a moment — the network, the
 * provider, a rate limit, a key — that the same request can get past.
 */
const FAILS_AGAIN: ReadonlySet<string> = new Set([
    AparteErrorCode.USAGE_CONTEXT_EXCEEDED,
    AparteErrorCode.PROVIDER_POLICY,
    AparteErrorCode.USAGE_BAD_REQUEST,
    AparteErrorCode.USAGE_TOO_LARGE,
]);

/** The error a reply ended on, if it names one. */
const errorOf = (reply: AparteMessage): AparteErrorSegment | undefined =>
    reply.segments?.filter((s): s is AparteErrorSegment => s.type === 'error').at(-1);

/**
 * Whether a reply that failed had called a tool: files may be written, a command may have run.
 * What it did goes out as in any other reply, or the model starts the work again.
 */
const didWork = (reply: AparteMessage): boolean => Boolean(reply.segments?.some((s) => s.type === 'tool_call'));

/**
 * Whether a reply was cut, maybe before the model went on from what its calls gave: it failed, somebody
 * stopped it, or one of its calls ended it (its time, its turns). Nobody knows yet that a provider accepts
 * those results. One that ended on a call for want of anything to add was accepted.
 */
const wasNotRead = (reply: AparteMessage): boolean =>
    didWork(reply) && (reply.status === 'error' || reply.interrupted !== undefined
        || (reply.segments!.at(-1)!.type === 'tool_call' && reply.segments!.some((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).status === 'aborted')));

/**
 * Whether a reply that failed can go on from where it stands: it had called tools, every call has its
 * answer, and the failure is one the same request can get past. The work done is kept, and the model is
 * asked for the next step. The bubble's button and the session read this one rule.
 */
export function goesOnAfterFailure(segments: AparteMessage['segments']): boolean {
    const last = segments?.at(-1);
    if (last?.type !== 'error') return false;
    const { code } = last as AparteErrorSegment;
    if (code !== undefined && (FAILS_AGAIN.has(code) || code === AparteErrorCode.MAX_TURNS_EXCEEDED)) return false;
    const calls = segments!.filter((s): s is AparteToolCallSegment => s.type === 'tool_call');
    return calls.length > 0 && calls.every((c) => c.status !== 'pending' && c.status !== 'awaiting-approval');
}

/** Whether the same request would be refused again. */
const wasRefused = (reply: AparteMessage): boolean => FAILS_AGAIN.has(errorOf(reply)?.code ?? '');

/**
 * Whether a request failed and nobody knows why: no code, none anybody knew, or one of the app's own. It
 * may be a refusal. Not a failure of the page before the request left (a file, a key it could not read):
 * the reply then has neither the model it was asked of nor what the request weighed.
 */
function saysNothing(reply: AparteMessage): boolean {
    const error = errorOf(reply);
    if (reply.model === undefined && reply.contextEstimate === undefined) return false;
    return !error?.code || error.code === AparteErrorCode.UNKNOWN_ERROR || error.appCode !== undefined;
}

/** What stands for the long results of a reply that `failed` shows a provider refuses. */
const standsFor = (failed: AparteMessage): string =>
    (errorOf(failed)?.code === AparteErrorCode.USAGE_CONTEXT_EXCEEDED ? DROPPED_RESULT_TEXT : REFUSED_RESULT_TEXT);

/**
 * Whether a failed reply takes the messages that asked it out of every later request.
 *
 * Decided by the code its error carries (`AparteErrorSegment.code`, the last one): a code
 * the same request meets again drops them, or they would fail every turn after them. A
 * failure with no code (a transcript a host seeded) is one the request can get past.
 *
 * And a message that carried files: the history sends a message's text, never the files a
 * send read, so keeping it would send the text without them — a question about an image
 * the model is not shown.
 */
function failedForGood(reply: AparteMessage, asked: readonly AparteMessage[]): boolean {
    return wasRefused(reply) || asked.some((m) => (m.attachments?.length ?? 0) > 0);
}

/**
 * The messages, without the turns a later request gives up on: each reply that failed for
 * good and the messages that asked it — every user message since the last reply that did
 * not fail, since a failure the request got past sends its message again with the next one.
 *
 * A reply that had called a tool stays, whatever it failed on: files may be written, a command may
 * have run, and a model that is not told starts the work again. Its results may be what is refused:
 * see {@link sift}.
 *
 * A compaction summary message is part of no turn and always stays.
 *
 * Every other message stays, a failure the request can get past included: its message goes
 * with the next one (`mergeAdjacentMessages` joins the two), from the very next request
 * on, as a retry or an edit sends it, and its reply is sent as nothing (`wireMessages`).
 *
 * The one rule for send, retry, edit, a resume, the context gauge and a compaction, so the
 * history a server is sent never changes under it from one request to the next.
 *
 * @example
 * // U1's reply failed on the network: U1 goes with U2. Refused by the policy: it is gone.
 * withoutAbandonedTurns([u0, a0, u1, a1Failed, u2]);
 */
export function withoutAbandonedTurns(messages: readonly AparteMessage[]): AparteMessage[] {
    return sift(messages).messages;
}

/**
 * {@link withoutAbandonedTurns}, and the replies that go on with less, `without`: the words that stand for
 * their long results, or `null` for one whose calls are only named.
 *
 * No model has read yet what the calls of a reply that was cut gave, and a request may be refused for it:
 * for its size, its words, its shape. Each request that carries it and is refused, or fails before a word
 * without saying that it was for a moment, takes one more thing out: its long results, then all but the
 * names of its calls, and after a third refusal the turn, or no message would ever pass again. That
 * message may have been refused for its own words, so what was done stays known as long as it can.
 *
 * `failed`: the replies to the last of them that failed, asked again one after the other.
 */
function sift(messages: readonly AparteMessage[], failed: readonly AparteMessage[] = []): { messages: AparteMessage[]; without: Map<AparteMessage, string | null> } {
    const dropped = new Set<AparteMessage>();
    const without = new Map<AparteMessage, string | null>();
    let asked: AparteMessage[] = [];
    /** The last turn that did work, until the model answers a request that carries it. */
    let unread: { turn: AparteMessage[]; reply: AparteMessage; refusals: number } | null = null;
    const refusedWith = (m: AparteMessage): void => {
        if (!unread || !(wasRefused(m) || saysNothing(m))) return;
        unread.refusals += 1;
        if (unread.refusals === 1) without.set(unread.reply, standsFor(m));
        else if (unread.refusals === 2) without.set(unread.reply, null);
        else if (wasRefused(m)) {
            for (const a of unread.turn) dropped.add(a);
            unread = null;
        }
    };
    for (const m of messages) {
        if (m.role === 'user') {
            // A compaction summary (`compaction: true`) asks nothing: it stands for the turns
            // before it, and dropping it with a failed turn would lose them for good.
            if (!m.compaction) asked.push(m);
        } else if (m.role === 'assistant' && !isModelReply(m)) {
            // An advisor's message answers the person: what it answered is not the AI's to
            // lose when the AI's next reply fails. (Notices are gone before this.)
            asked = [];
        } else if (isModelReply(m)) {
            if (m.status !== 'error' || didWork(m)) {
                if (wasNotRead(m)) {
                    unread = { turn: [...asked, m], reply: m, refusals: 0 };
                    if (m.status === 'error' && wasRefused(m)) refusedWith(m);
                }
                // One stopped before its first word says nothing of what the provider accepts.
                else if (didWork(m) || messageWireText(m)) unread = null;
                asked = [];
                continue;
            }
            // It said something: the request was accepted, and broke after.
            if (messageWireText(m)) unread = null;
            else refusedWith(m);
            if (failedForGood(m, asked)) {
                for (const a of [...asked, m]) dropped.add(a);
                asked = [];
            }
        }
    }
    for (const m of failed) if (m.status === 'error' && !didWork(m) && !messageWireText(m)) refusedWith(m);
    return { messages: dropped.size === 0 ? [...messages] : messages.filter((m) => !dropped.has(m)), without };
}

/**
 * The one rule for what a list of messages contributes to the wire.
 *
 * Not the slice — the contribution: a role the wire has (`user`/`assistant`), a
 * turn that neither failed nor is still in flight, and text that is not empty. A user
 * message whose reply failed for good is left out as well (`withoutAbandonedTurns`). A reply
 * that called tools goes out as the calls and their answers, in the order it showed
 * them (`wireTurns`); every other message keeps its one text, compaction preamble
 * included.
 *
 * Files are not sent again from the history, but for the message a retry or an edit sends
 * again (`resent`). A user message with no text and files stands as their names
 * (`attachedNote`), not as nothing.
 *
 * `messageWireText` (not `m.content`): assistant replies stream their text into
 * `segments`, leaving `content` as '', so without flattening every reply would be
 * empty here and the drop below would swallow the whole transcript.
 *
 * Pure, so the client that SENDS this history and the measure that ESTIMATES it
 * (`estimateWireTokens`) read the same serialisation and cannot drift.
 */
export function wireMessages(
    messages: AparteMessage[],
    /**
     * The parts to send with these user messages, by id: the files a retry or an edit read
     * back for the message it sends again. Every other message goes as its text.
     */
    resent?: ReadonlyMap<string, readonly AparteContentPart[]>,
    /** The replies to the last of them that failed, one after the other, when it is asked again. */
    failed?: readonly AparteMessage[],
): AparteChatMessage[] {
    // A notice ("Marie joined") is shown, never said to the model.
    const { messages: kept, without } = sift(messages.filter((m) => m.kind === undefined), failed);
    return ownIds(kept
        .filter((m) => {
            if (m.role !== 'user' && m.role !== 'assistant') return false;
            return (m.status !== 'error' || didWork(m)) && !isInFlight(m);
        })
        .flatMap((m): AparteChatMessage[] => {
            // Who wrote it, for a wire that has a place for it: never on a tool result.
            const named = <T extends AparteChatMessage>(c: T): T =>
                m.author?.name && (c.role === 'user' || c.role === 'assistant') ? { ...c, name: m.author.name } : c;
            if (m.role === 'assistant' && m.segments?.some((s) => s.type === 'tool_call')) {
                const stands = without.get(m);
                return stands === null ? [named({ role: 'assistant', content: [messageWireText(m), callsLeftOut(m)].filter(Boolean).join('\n\n') })]
                    : wireTurns(m, segmentsToWireText, { inPlaceOfResults: stands }).map(named);
            }
            const content = messageWireText(m);
            if (m.role === 'user') {
                const parts = resent?.get(m.id);
                if (parts?.length) return [named({ role: 'user', content: userContent(content, parts) })];
                if (!content && m.attachments?.length) return [named({ role: 'user', content: attachedNote(m.attachments) })];
            }
            return content ? [named({ role: m.role as 'user' | 'assistant', content })] : [];
        }));
}

/**
 * Each call under an id of its own. A conversation saved before the loop saw to it may hold the same one in
 * two replies: a server that sends none has them numbered anew in each, and some vendors refuse two alike.
 * `elsewhere`: ids that others of the request keep.
 */
export function ownIds(messages: AparteChatMessage[], elsewhere: readonly string[] = []): AparteChatMessage[] {
    const taken = new Set<string>(elsewhere);
    /** By the id each had: those it goes under, in the order of the calls, as their answers come. */
    let now = new Map<string, string[]>();
    return messages.map((m) => {
        if (!m.toolCalls?.length) {
            const id = m.toolCallId === undefined ? undefined : now.get(m.toolCallId)?.shift();
            return id === undefined || id === m.toolCallId ? m : { ...m, toolCallId: id };
        }
        now = new Map();
        const toolCalls = m.toolCalls.map((call) => {
            let { id } = call;
            for (let n = 2; taken.has(id); n++) id = `${call.id}_${n}`;
            taken.add(id);
            now.set(call.id, [...(now.get(call.id) ?? []), id]);
            return id === call.id ? call : { ...call, id };
        });
        return toolCalls.some((call, i) => call !== m.toolCalls![i]) ? { ...m, toolCalls } : m;
    });
}

/**
 * A person's message as a request carries it: the text, then the files inlined as parts.
 * A message that is only files goes as its parts, without an empty text part beside them:
 * some APIs refuse an empty text block (Anthropic's among them).
 */
export function userContent(text: string, parts?: readonly AparteContentPart[]): AparteChatMessage['content'] {
    if (!parts || parts.length === 0) return text;
    return text ? [{ type: 'text', text }, ...parts] : [...parts];
}

/**
 * What a message with no text stands as when its files are not sent again: the names of
 * its files. Without it the message vanished from the history, and the model read an
 * answer that followed no question.
 */
export function attachedNote(attachments: readonly Pick<AparteAttachment, 'name'>[]): string {
    return `[Attached: ${attachments.map((a) => a.name).join(', ')}]`;
}
