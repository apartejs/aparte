/**
 * What a chat waits for from a person: one list, whatever the kind, and one answer per id.
 *
 * The panel over the composer is a view of it, like an inbox of the app's own: both answer through
 * {@link ChatWaits.answer}, and the first one is the answer. No page here.
 */
import type { AparteElicitationSchema } from '../elicitation/schema.js';
import type { AparteApprovalScope } from '../types/tools.js';

/**
 * Somebody must answer before the reply goes on. A new `kind` may be added in a minor: give your
 * `switch` a default.
 */
export type AparteWaiting = AparteWaitingApproval | AparteWaitingQuestion;

/** A tool call the person allows or refuses. */
export interface AparteWaitingApproval {
    readonly kind: 'approval';
    /** What {@link AparteChatSession.answer} takes: the call's id. */
    readonly id: string;
    /** The reply that asks. */
    readonly messageId: string;
    /** The tool, as the model named it. */
    readonly name: string;
    readonly input: Readonly<Record<string, unknown>>;
    /** The sub-agent whose call this is; absent for the reply's own. */
    readonly agent?: { readonly id: string; readonly name?: string };
    /** `'saved'`: asked before a reload, or in another page. */
    readonly origin: 'live' | 'saved';
    /** The person had said yes and the page closed before the end was saved: the tool may have acted already. */
    readonly mayHaveRun?: true;
    /** The wider yes the rule offers, in the order to show them, between yes and no. */
    readonly scopes?: readonly AparteApprovalScope[];
}

/** A value a tool asks for (`ask_user`). */
export interface AparteWaitingQuestion {
    readonly kind: 'question';
    readonly id: string;
    readonly messageId?: string;
    /** The question, in the language of the moment it is read. */
    readonly message: string;
    /** What to collect: one choice, a text, a yes or no, or a form of several. */
    readonly schema: AparteElicitationSchema;
    readonly origin: 'live';
}

/**
 * `accept`: an approval runs the call, `content` (an object) merged into its input; a question
 * takes `content` as its value, in the shape its `schema` says. `scope`: the id of the wider yes
 * taken, one of the approval's `scopes`; with a `content` that changes the call, that call alone is
 * allowed. `decline`: a refusal. `reason` is the person's own words, and the model reads them.
 */
export type AparteWaitingAnswer =
    | { readonly action: 'accept'; readonly content?: unknown; readonly scope?: string }
    | { readonly action: 'decline'; readonly reason?: string };

/**
 * The place where a person is asked: the panel over a composer. It rejects with a `reason` of
 * `'no-presenter'` when it turns out nobody can be asked there. `request` is what the asker wrote,
 * for a view that knows how to draw it; `signal` ends when the item waits here no more.
 */
export type WaitView = (item: AparteWaiting, request: unknown, signal: AbortSignal) => Promise<AparteWaitingAnswer>;

export interface WaitOptions {
    signal?: AbortSignal | undefined;
    /** Handed to the view as it is. */
    request?: unknown;
    /** A place to ask that this request brings with it. The chat's own view is then left out of it. */
    present?: ((signal: AbortSignal) => Promise<AparteWaitingAnswer>) | undefined;
    /** Before an answer counts: `false` when somebody else, in another page, answered first. */
    claim?: ((answer: AparteWaitingAnswer) => Promise<boolean>) | undefined;
}

/** It ended with no answer here: a stop, nobody to ask, or another page was first. */
export class WaitAbortError extends Error {
    override readonly name = 'AbortError';
    constructor(readonly reason: 'aborted' | 'nobody' | 'elsewhere') {
        super(reason === 'nobody' ? 'Nobody can be asked.' : reason === 'elsewhere' ? 'It was answered in another page.' : 'The request ended without an answer.');
    }
}

/** The chat each tool call runs for, by the call's signal: what a tool asks is its chat's, whatever the element it holds shows by then. */
const askers = new WeakMap<AbortSignal, ChatWaits>();
export const asksThrough = (signal: AbortSignal, waits: ChatWaits): void => { askers.set(signal, waits); };
const LISTS = Symbol.for('aparte.sessionWaits');
/** Let {@link waitsOf} find the list of a session. A slot, as a store's own. */
export const offerWaits = (session: object, waits: ChatWaits): void => { Object.defineProperty(session, LISTS, { value: waits }); };
/** The list a request goes on, by the session it names, else by its call's signal. */
export const waitsOf = ({ session, signal }: { session?: object | undefined; signal?: AbortSignal | undefined }): ChatWaits | undefined =>
    (session as { [LISTS]?: ChatWaits } | undefined)?.[LISTS] ?? (signal && askers.get(signal));

interface Entry {
    readonly item: AparteWaiting;
    /** Ask there from now on, and no more where it was asked before. `null`: nowhere, it waits. */
    show(view: WaitView | null): void;
    answer(answer: AparteWaitingAnswer): Promise<boolean>;
    stop(): void;
}

export class ChatWaits {
    private readonly _entries = new Map<string, Entry>();
    private _view: WaitView | null = null;
    private _list: readonly AparteWaiting[] = [];
    private readonly _listeners = new Set<() => void>();
    private _watched: () => boolean = () => false;
    /** Told when somebody can be asked from now on: what a closed page left waiting may come back. */
    onAsker: (() => void) | null = null;

    /** The person left while the reply goes on, and was asked at a panel: what waits is asked when they come back. */
    later = false;
    /** Whether an answer can come with no panel on the page now: the app itself reads the list, or the person will be back. */
    get watched(): boolean { return this.later || this._watched(); }
    watchedWhile(here: () => boolean): void {
        this._watched = here;
        this.onAsker?.();
    }

    /** What waits now, in the order it was asked. The same array until it changes. */
    get list(): readonly AparteWaiting[] { return this._list; }
    get hasView(): boolean { return this._view !== null; }

    subscribe(listener: () => void): () => void {
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }

    /** Ask here from now on, what already waits included. One view at a time: the one before closes its panel. */
    showIn(view: WaitView, unseen = false): () => void {
        this._view = view;
        for (const entry of [...this._entries.values()]) entry.show(view);
        // `unseen`: told to whoever gathers what waits, with nobody here to ask. What a closed page left open stays closed.
        if (!unseen) this.onAsker?.();
        return () => {
            if (this._view !== view) return;
            this._view = null;
            for (const entry of [...this._entries.values()]) entry.show(null);
        };
    }

    /** One answer per id: `false` when nothing waits under it, or when another page answered first. */
    answer(id: string, answer: AparteWaitingAnswer): Promise<boolean> {
        return this._entries.get(id)?.answer(answer) ?? Promise.resolve(false);
    }

    /** The reply was stopped: what it asked is over, a question asked with no signal of its own included. */
    stop(): void { for (const entry of [...this._entries.values()]) entry.stop(); }

    private _changed(): void {
        this._list = [...this._entries.values()].map((e) => e.item);
        for (const listener of [...this._listeners]) listener();
    }

    /** Ask, and wait. Rejects when it ends with no answer. */
    open(asked: AparteWaiting, { signal, request, present, claim }: WaitOptions = {}): Promise<AparteWaitingAnswer> {
        if (signal?.aborted) return Promise.reject(new WaitAbortError('aborted'));
        // Two agents of a turn may each number their calls from one.
        let id = asked.id;
        for (let n = 2; this._entries.has(id); n++) id = `${asked.id}_${n}`;
        const item = id === asked.id ? asked : { ...asked, id };
        return new Promise((resolve, reject) => {
            /** Where it is asked now. Ended, what that place still says is heard no more. */
            let asking: AbortController | null = null;
            // Out of the list at once: a second answer finds nothing.
            const leave = (): boolean => {
                if (!this._entries.delete(id)) return false;
                asking?.abort();
                this._changed();
                return true;
            };
            const over = (): void => signal?.removeEventListener('abort', onStop);
            const fail = (error: unknown): void => { if (leave()) { over(); reject(error); } };
            // Heard during a claim too: a store that never answers does not hold a Stop.
            const onStop = (): void => { leave(); over(); reject(new WaitAbortError('aborted')); };
            const answer = async (given: AparteWaitingAnswer): Promise<boolean> => {
                if (!leave()) return false;
                const mine = claim ? await claim(given) : true;
                if (signal?.aborted) return false;
                over();
                if (mine) resolve(given); else reject(new WaitAbortError('elsewhere'));
                return mine;
            };
            const ask = (put: (signal: AbortSignal) => Promise<AparteWaitingAnswer>): void => {
                const here = asking = new AbortController();
                // A view that throws is one that refused to ask.
                new Promise<AparteWaitingAnswer>((given) => { given(put(here.signal)); }).then(
                    (given) => {
                        if (asking !== here) return;
                        // It closed on its own answer: its signal says that a question ended without one.
                        asking = null;
                        void answer(given);
                    },
                    (error: unknown) => {
                        if (asking !== here) return;
                        // A view that turned out to have no panel is no answer: the app that reads
                        // the list may still give one.
                        if ((error as { reason?: unknown } | null)?.reason === 'no-presenter' && this.watched) return;
                        fail(error);
                    },
                );
            };
            const show = (view: WaitView | null): void => {
                if (present) return;
                asking?.abort();
                asking = null;
                if (view) ask((stop) => view(item, request, stop));
            };
            this._entries.set(id, { item, show, answer, stop: onStop });
            signal?.addEventListener('abort', onStop, { once: true });
            this._changed();
            // Answered, or stopped, by whoever heard of it just now.
            if (!this._entries.has(id)) return;
            if (present) ask(present);
            else if (this._view) show(this._view);
            // Nobody at all: it ends, where it would wait for ever.
            else if (!this.watched) fail(new WaitAbortError('nobody'));
        });
    }
}
