/**
 * Which views are open beside a chat, in one conversation: opening one more, going back to one,
 * closing, naming, and what is given back the next time. Rules only: nothing here draws.
 */
import type { IconName } from '../../roles/contract.js';

/** One open view, as an app keeps it: plain data. */
export interface AparteOpenView {
    readonly id: string;
    /** The kind it was opened from (`registerView`). */
    readonly type: string;
    /** Its own name, when it is not its kind's: a file's, a page's title. */
    readonly label?: string;
    readonly icon?: IconName;
    /** What it was opened on: whatever its kind reads. Keep it JSON if you save it. */
    readonly data?: unknown;
    /** Told apart from the ones with the same name: `2` reads "Terminal 2". Absent for the first. */
    readonly number?: number;
}

/** What is open beside the chat, to keep and to give back (`AparteViews.state`). */
export interface AparteViewsState {
    /** In the order of their tabs. */
    readonly open: readonly AparteOpenView[];
    /** The `id` of the one shown, or `null`. */
    readonly shown: string | null;
    /** The pane is on screen. */
    readonly visible: boolean;
}

/** What `open` and `update` may say about a view. */
export type AparteViewInit = Partial<Pick<AparteOpenView, 'id' | 'label' | 'icon' | 'data'>>;

/** What this needs to know of a kind. */
export interface Kind {
    readonly label: string;
    readonly unique?: boolean;
}

export class OpenViews {
    open: AparteOpenView[] = [];
    visible = false;
    private _shown: string | null = null;
    /** The ids shown, the last one last. */
    private _looked: string[] = [];
    private _made = 0;
    /** The ids made here, for a view opened without one: kept under the same, another view has it by chance. */
    private readonly _ours = new Set<string>();

    /** `kindOf` answers `null` for a kind nobody has told of yet: its views wait, and are kept. */
    constructor(private readonly _kindOf: (type: string) => Kind | null) {}

    get shown(): string | null {
        return this._shown;
    }

    set shown(id: string | null) {
        this._shown = id;
        this._looked = this._looked.filter((one) => one !== id && this.find(one));
        if (id !== null) this._looked.push(id);
    }

    get state(): AparteViewsState {
        return { open: this.open.map((view) => ({ ...view })), shown: this._shown, visible: this.visible };
    }

    set state(state: AparteViewsState | null | undefined) {
        this.open = [];
        this._looked = [];
        for (const view of Array.isArray(state?.open) ? (state.open as (Partial<AparteOpenView> | null)[]) : []) {
            if (typeof view?.type !== 'string') continue;
            const id = typeof view.id === 'string' && !this.find(view.id) ? view.id : this._id(view.type);
            const number = typeof view.number === 'number' ? view.number : undefined;
            // An icon is a name or the app's own markup, and what was kept is data: its name only, else its kind's.
            const { icon, ...kept } = view;
            const named = typeof icon === 'string' && /^[\w:-]+$/.test(icon) ? { icon } : {};
            this._put({ ...kept, ...named, id, type: view.type }, number);
        }
        this.visible = state?.visible === true;
        this.shown = this.find(state?.shown ?? null)?.id ?? this.open[0]?.id ?? null;
    }

    /**
     * What was kept came late: it takes its place before what was opened meanwhile. One that is both (the `id` its opener
     * gave it, or a kind that opens once) is the one that is open, where it was kept, and keeps what nothing new was said of.
     */
    putBefore(kept: AparteViewsState): void {
        const now = this.open, looked = this.visible ? this._shown : null;
        this.state = kept;
        const name = (at: number, view: AparteOpenView): void => {
            const was = this.open[at]!;
            this.open[at] = view;
            if (this._shown === was.id) this.shown = view.id;
        };
        for (const view of now) {
            const same = this.open.findIndex((one) => one.type === view.type
                && ((one.id === view.id && !this._ours.has(view.id)) || this._kindOf(view.type)?.unique === true));
            // Another was kept under its id, which what is open is known by.
            const taken = this.open.findIndex((one, at) => one.id === view.id && at !== same);
            if (taken >= 0) name(taken, { ...this.open[taken]!, id: this._id(this.open[taken]!.type) });
            if (same < 0) { this._put(view); continue; }
            const { number } = this.open[same]!;
            name(same, { ...this.open[same]!, ...view });
            this.open[same] = shape(this.open[same]!, view.label ? this._free(this.open[same]!) : number);
        }
        // Somebody looks at one already: it stays on screen.
        if (looked === null) return;
        this.shown = looked;
        this.visible = true;
    }

    /** The views that can be drawn: their kind is known. */
    get ready(): AparteOpenView[] {
        return this.open.filter((view) => this._kindOf(view.type) !== null);
    }

    /** The one to draw: the one shown, or the first that can be while it waits for its kind. `null`: the list of kinds. */
    get current(): AparteOpenView | null {
        if (this._shown === null) return null;
        const ready = this.ready;
        return ready.find((view) => view.id === this._shown) ?? ready[0] ?? null;
    }

    find(id: string | null): AparteOpenView | undefined {
        return this.open.find((view) => view.id === id);
    }

    /** The one of a kind looked at last, or its first; `null` when none is open. */
    lastOf(type: string): string | null {
        const mine = this.open.filter((view) => view.type === type).map((view) => view.id);
        return this._looked.filter((id) => mine.includes(id)).pop() ?? mine[0] ?? null;
    }

    /** What its tab says. */
    titleOf(view: AparteOpenView): string {
        return view.number ? `${this._name(view)} ${view.number}` : this._name(view);
    }

    /**
     * Open one more, or go back to it: the same `id`, or a kind that opens once. `behind`: it joins
     * the row without taking the place of what is looked at, the list of kinds too.
     */
    add(type: string, init: AparteViewInit = {}, behind = false): AparteOpenView {
        const unique = this._kindOf(type)?.unique === true;
        const mine = this.open.filter((view) => view.type === type);
        // An id is its kind's: the same one given to another kind is another view.
        const taken = init.id !== undefined && this.open.some((view) => view.id === init.id && view.type !== type);
        const wanted = taken ? `${type}:${init.id}` : init.id;
        const there = unique ? mine[0] : mine.find((view) => view.id === wanted);
        let id: string;
        if (there) {
            id = there.id;
            this.change(id, init);
        } else {
            id = wanted ?? (unique && !this.find(type) ? type : this._id(type));
            this._put({ ...init, id, type });
        }
        if (!behind || (this._shown === null && !this.visible)) this.shown = id;
        return this.find(id)!;
    }

    /** What is new about a view. A name it already has keeps its number. */
    change(id: string, what: Omit<AparteViewInit, 'id'>): void {
        const at = this.open.findIndex((view) => view.id === id);
        const was = this.open[at];
        if (!was) return;
        const { label = was.label, icon = was.icon, data = was.data } = what;
        const next = { ...was, label, icon, data };
        this.open[at] = this._name(next) === this._name(was) ? shape(next, was.number) : shape(next, this._free(next));
    }

    /** Close one; the neighbour takes its place. `false`: it was not there. */
    remove(id: string): boolean {
        const at = this.open.findIndex((view) => view.id === id);
        if (at < 0) return false;
        this.open.splice(at, 1);
        const neighbour = this.open[Math.min(at, this.open.length - 1)]?.id ?? null;
        this.shown = this._shown === id ? neighbour : this._shown;
        return true;
    }

    private _put(view: AparteOpenView, number = this._free(view)): void {
        this.open.push(shape(view, number));
    }

    private _name(view: AparteOpenView): string {
        return view.label || this._kindOf(view.type)?.label || view.type;
    }

    /** The smallest number none of the others with this name has; the first goes without. */
    private _free(view: AparteOpenView): number | undefined {
        const name = this._name(view);
        const taken = this.open.filter((one) => one.id !== view.id && this._name(one) === name).map((one) => one.number ?? 1);
        let number = 1;
        while (taken.includes(number)) number++;
        return number === 1 ? undefined : number;
    }

    private _id(type: string): string {
        let id: string;
        do id = `${type}-${++this._made}`; while (this.find(id));
        this._ours.add(id);
        return id;
    }
}

/** Only what is said, so the state an app keeps carries no empty key. */
function shape(view: AparteOpenView, number: number | undefined): AparteOpenView {
    const { id, type, label, icon, data } = view;
    return {
        id, type,
        ...(label ? { label } : {}), ...(icon ? { icon } : {}), ...(data === undefined ? {} : { data }), ...(number && number > 1 ? { number } : {}),
    };
}
