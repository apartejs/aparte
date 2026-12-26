/** A role that opens something: a menu, a dialog, a row whose action has a menu. */
import type { OpenCause, Opens, Role, RoleAsk, RoleProps } from './contract.js';
import { focused, give, usable } from './focus.js';
import { Live, samePlace, SURFACE, whereIs, type Place } from './engine.js';
import { page, safe, type Fn } from './page.js';

/** One thing that opens: the menu, the dialog, or the menu of one action. */
export interface Surface {
    open: boolean;
    /** On screen, from its opening until the kit says `onClosed`. */
    shown: boolean;
    /** Asked to open while another one was still leaving. */
    due: boolean;
    /** A choice was made in it, or it closed without one: a click on what is leaving is no choice. */
    picked: boolean;
    /** The choice is acting now. */
    acting: boolean;
    /** `onClosed` is owed to the asker. */
    owed: boolean;
    opener: Place | null;
    /** What the choice gave the focus to: it keeps it, whatever the library does as it leaves. */
    went: HTMLElement | null;
    timer: ReturnType<typeof setTimeout> | undefined;
    turn: number;
}

/** For a kit that never says `onClosed`: what comes next waits no longer than this. */
const CLOSED_AT_MOST_MS = 1000;
/** Unless it is still on the screen: a long exit, or a page that draws slowly. So many times more. */
const STILL_THERE = 5;

/** The last thing that was leaving has left. */
function release(): void {
    if (page.leaving.size) return;
    const all = [...page.waiting];
    page.waiting.clear();
    for (const live of all) live.resume();
}

export class Opening<R extends Role> extends Live<R> {
    private readonly surfaces = new Map<string, Surface>();
    private lastAt: unknown = null;
    /** What was closed when its owner left the page: back, it is not open again. */
    private shutBefore = new Set<string>();
    /** The kit asked, in the person's gesture: nothing holds the opening. */
    private answering = false;

    override get open(): boolean { return [...this.surfaces.values()].some((s) => s.shown); }
    private asked(key: string): Partial<Opens> | undefined {
        return this.kind.opens!(this.props, this.ask).find(([k]) => k === key)?.[2];
    }

    protected override complete(props: RoleProps<HTMLElement>[R]): void {
        const at = (this.ask as RoleAsk<HTMLElement>['menu']).at ?? null;
        const pointed = at !== null && at !== this.lastAt;
        this.lastAt = at;
        const all = this.kind.opens!(props, this.ask);
        for (const [key, told, asked] of all) {
            let s = this.surfaces.get(key);
            let wants = asked.open ?? (pointed || (s ? s.open || s.due : told.open && !this.shutBefore.has(key)));
            if (!s) this.surfaces.set(key, (s = { open: false, shown: false, due: false, picked: false, acting: false, owed: false, opener: null, went: null, timer: undefined, turn: 0 }));
            s.due = wants && !s.open && !this.answering && [...page.leaving].some((o) => o !== s);
            if (s.due) { page.waiting.add(this); wants = false; }
            if (wants !== s.open) this.turn(key, s, wants);
            told.open = s.open;
        }
        for (const [key, s] of this.surfaces) if (!all.some(([k]) => k === key)) {
            // Its action goes with its menu open: the focus that is in it comes back to the row.
            if (s.shown && this.drawing?.layer?.contains(focused())) this.held = '';
            this.drop(s);
            this.surfaces.delete(key);
        }
    }
    protected override wire(at: Record<string, unknown>, key: string): void {
        super.wire(at, key);
        for (const [inner, told] of this.kind.opens!(at as unknown as RoleProps<HTMLElement>[R], this.ask)) if (inner) super.wire(told as unknown as Record<string, unknown>, inner);
    }
    override sync(force = false): void {
        super.sync(force);
        // No component to say it has closed: it was never on the screen.
        if (this.drawing && !this.drawing.ready && !this.drawing.mounted) this.shut();
    }

    protected override heard(key: string, name: string, app: Fn, args: unknown[]): void {
        const s = this.surfaces.get(key);
        if (s && name === 'onOpenChange') this.request(key, s, args[0] as boolean, (args[1] as OpenCause) ?? 'other');
        else if (s && name === 'onClosed') this.closed(key, s);
        else if (s && name === 'onAct') this.pick(key, s, args[0] as string, app);
        else super.heard(key, name, app, args);
    }

    private turn(key: string, s: Surface, open: boolean): void {
        s.open = open;
        clearTimeout(s.timer);
        if (open) {
            page.opened.add(s);
            page.leaving.delete(s);
            s.due = s.picked = s.owed = false;
            s.went = null;
            s.turn = ++page.turns;
            const part = this.kind.opener?.(this.ask, key) ?? null;
            s.opener = part === null ? whereIs(focused()) : { live: this, part, el: null };
            if (!s.shown) { s.shown = true; this.mark(); this.drawing?.surface?.('open'); }
        } else {
            page.opened.delete(s);
            page.leaving.add(s);
            s.owed = true;
            // A click on what is leaving is no answer. Not at once: a library may say it closes just before what was chosen.
            setTimeout(() => { if (!s.open) s.picked = true; }, 0);
            this.wait(key, s, STILL_THERE);
        }
    }
    private wait(key: string, s: Surface, more: number): void {
        s.timer = setTimeout(() => {
            if (more && this.drawing?.layer?.querySelector(SURFACE)) this.wait(key, s, more - 1);
            else this.closed(key, s);
        }, CLOSED_AT_MOST_MS);
    }
    private mark(): void { this.box.toggleAttribute('data-aparte-shown', this.open); }

    /** The kit asks to open or close. */
    private request(key: string, s: Surface, open: boolean, cause: OpenCause): void {
        if (open === s.open) return;
        const controlled = this.asked(key)?.open !== undefined;
        if (!controlled) this.turn(key, s, open);
        this.answering = true;
        // Told first: what it answers with (the entries, on opening) is drawn with the opening.
        safe(this.raw.get(`${key}/onOpenChange`)!, open, cause);
        this.sync(controlled && s.open !== open);
        this.answering = false;
    }
    /**
     * A choice acts at once, in the person's gesture: the browser lets it copy or open a window
     * then, and not later. It is told to close first, and what it leaves with is cut short.
     */
    private pick(key: string, s: Surface, id: string, act: Fn): void {
        if (s.picked) return;
        if (this.kind.stays!(this.props, key, id)) { safe(act, id); this.sync(); return; }
        s.picked = s.acting = true;
        if (s.shown) this.drawing?.surface?.('picked');
        if (s.open) {
            this.request(key, s, false, 'pick');
            if (s.open) { s.picked = false; this.drawing?.surface?.('closed'); } // the asker keeps it open
        }
        const before = focused();
        safe(act, id);
        this.drawing?.surface?.('acted');
        const after = focused();
        if (after !== before && after && !this.box.contains(after) && !this.drawing?.layer?.contains(after)) s.went = after;
        s.acting = false;
        // Gone already: what the act took the focus to may have gone too (a copy, by a field of its own).
        if (!s.open && !s.shown) this.settle(key, s);
    }
    /** It left the screen, or took too long to say so. */
    private closed(key: string, s: Surface): void {
        if (s.open || !s.shown) return;
        clearTimeout(s.timer);
        s.shown = false;
        this.mark();
        this.away();
        this.drawing?.surface?.('closed');
        // A component gives the focus back after it says it closed: core looks once it had its turn.
        if (this.drawing?.mounted) s.timer = setTimeout(() => this.settle(key, s), 0); else this.settle(key, s);
    }
    /** The focus back, unless something opened since holds it. */
    private settle(key: string, s: Surface): void {
        const at = focused();
        const nowhere = !at || !usable(at);
        if (![...page.opened].some((o) => o.turn > s.turn)) {
            if (s.went && usable(s.went) && (nowhere || (s.opener && samePlace(whereIs(at), s.opener)))) give(s.went);
            else if (nowhere) this.giveBack(s.opener);
        }
        if (!s.acting) this.clear(key, s);
    }
    private clear(key: string, s: Surface): void {
        page.leaving.delete(s);
        if (s.owed && !this.gone) { s.owed = false; safe(this.raw.get(`${key}/onClosed`)!); }
        release();
    }
    /** What a surface leaves with. */
    protected away(): void {}
    private shut(): void {
        for (const [key, s] of this.surfaces) if (!s.open && s.shown) this.closed(key, s);
    }
    private drop(s: Surface): void {
        clearTimeout(s.timer);
        // The layer is the whole chat's: what this one was leaving with is not left on it.
        if (s.shown) this.drawing?.surface?.('closed');
        s.shown = s.open = false;
        page.opened.delete(s);
        if (page.leaving.delete(s)) queueMicrotask(release); // what waited for it waits no more
        this.mark();
    }

    override undraw(): void { this.shut(); super.undraw(); }
    override rest(): void {
        for (const [key, s] of this.surfaces) if (s.open && this.asked(key)?.open === undefined) this.request(key, s, false, 'other');
        super.rest();
        this.shut();
    }
    protected override lost(): Place | null | undefined {
        const all = [...this.surfaces.values()];
        // Or it is closing, and what opened it has not had the focus back yet: a library may take what
        // it drew off the page a moment before it says so.
        const s = all.find((o) => o.shown) ?? all.find((o) => o.owed);
        const inside = super.lost() !== undefined || (!!s && (!!this.drawing?.layer?.contains(focused()) || (!s.open && !focused())));
        return inside ? (s?.opener && s.opener.live !== this ? s.opener : null) : undefined;
    }
    /**
     * The role ends with something of it open. Its component is on the screen until the library takes
     * it away, a turn later, and until then it may pull back into itself the focus that was given
     * elsewhere: whatever got it meanwhile has it again once the component is gone.
     */
    private follow(): void {
        const layer = this.drawing?.layer;
        const heard = (e: FocusEvent): void => {
            const to = e.composedPath()[0];
            if (to instanceof HTMLElement && !layer?.contains(to)) this.back = whereIs(to);
        };
        // Its own window, not the global: the page may be gone by then (a test runner takes it down).
        const view = this.box.ownerDocument.defaultView;
        view?.addEventListener('focusin', heard, true);
        setTimeout(() => view?.removeEventListener('focusin', heard, true), CLOSED_AT_MOST_MS);
    }
    override leave(): void {
        if (this.gone) return;
        if (this.open && this.drawing?.mounted) this.follow();
        super.leave();
        this.shutBefore = new Set([...this.surfaces].filter(([, s]) => !s.open && !s.due).map(([key]) => key));
        for (const s of this.surfaces.values()) this.drop(s);
        this.surfaces.clear();
        release();
    }
}
