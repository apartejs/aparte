/**
 * What is read holds still while one goes back up a conversation.
 *
 * A message never drawn counts for 320 px (`contain-intrinsic-size`, bubble.css) and takes its real height as it comes in
 * from above: all that is under it moved by the difference, under the eyes and most often against the hand. The browser's
 * own anchoring is off on the thread (it fought the follow of a reply, shell.css), and would do for Chromium alone: Firefox
 * and WebKit went on jumping with it.
 *
 * Two things, so that a thread in motion is written to as little as can be:
 * - at rest, the messages above are drawn once, a few a frame, for as far as a flick goes. Each keeps the height it had
 *   (the `auto` of `contain-intrinsic-size`) and goes back to being skipped;
 * - whatever still changes above (a picture that arrives late, a hand that goes further), the scroll takes the difference
 *   in the very frame it happens: a ResizeObserver runs once the page is laid out and before it is painted. While a hand
 *   moves the thread, the nearest are therefore drawn from here: Firefox lays out one that comes in after that moment.
 *
 * Only for somebody who reads. A reply that is followed is pinned by the viewport, and nothing is asked here meanwhile. A
 * scroll that goes somewhere (a jump, a glide, Home, the thumb of the scrollbar) has a target that a write would miss.
 */

/**
 * How far above the view the heights are known before anybody goes there, in heights of the view: at rest, and under a
 * hand. Under a hand it is further than the browsers go by themselves (Chromium draws what is one and a half away).
 */
const AHEAD_AT_REST = 10;
const AHEAD_IN_MOTION = 2;
/** Messages drawn in one frame: at rest no more, and under a hand no fewer, for one write to the scroll does for them all. */
const A_LOT = 6;
/** Without a scroll for this long, the thread is at rest. */
const REST_MS = 150;

type Way = 'previousElementSibling' | 'nextElementSibling';

export interface ReadingPlacePorts {
    /** What scrolls. */
    surface(): HTMLElement | null;
    /** What holds the messages. */
    list(): HTMLElement | null;
    /** This child of the list is a message, or goes between two. */
    isRow(child: Element): boolean;
    /** The viewport is bringing the thread somewhere. */
    busy(): boolean;
    /** The position was moved for the reader, not by them. */
    moved(): void;
}

export class ReadingPlace {
    /** Those drawn once, whose height is known. */
    private _known = new WeakSet<Element>();
    /** Drawn from here: a lot for one frame at rest, the nearest ones while a hand moves the thread. */
    private readonly _drawn = new Set<Element>();
    /** The first message on the screen: the next search starts there. */
    private _first: Element | null = null;
    /** What is read, where it was on the screen, and where the thread was scrolled. */
    private _held: { el: Element; top: number; scrollTop: number } | null = null;
    private _byHand = false;
    /** Runs while the thread scrolls. */
    private _rest: ReturnType<typeof setTimeout> | null = null;
    private _width = 0;
    /** An element moved in the page starts again with another: a frame asked before that must do nothing. */
    private _released = false;
    private readonly _watched = new Set<Element>();
    private readonly _sizes = new ResizeObserver(() => {
        this._keep();
        if (this._drawn.size > 0 && this._rest === null) requestAnimationFrame(() => this._learn());
    });

    constructor(private readonly _ports: ReadingPlacePorts) {}

    /** The reader's hand on the thread. Home, End and the thumb of the scrollbar go somewhere: that is no reading. */
    hand(e: Event): void {
        this._byHand = e.type !== 'pointerdown' && !['Home', 'End'].includes((e as KeyboardEvent).key);
        this._restSoon();
    }

    /** The thread scrolled. A scroll event comes as a frame begins, before the page is laid out. */
    scrolled(following: boolean): void {
        // The scroll we made ourselves: what is read is where it was, and is held still.
        if (this._held && this._ports.surface()?.scrollTop === this._held.scrollTop) return;
        this._restSoon();
        this._held = null;
        if (following || !this._byHand || this._ports.busy()) return;
        this._look();
        this._draw(AHEAD_IN_MOTION);
    }

    /** Messages came or went, or the thread took another size: at another width, no height is known any more. */
    changed(): void {
        const width = this._ports.surface()?.clientWidth ?? 0;
        if (width !== this._width) this._known = new WeakSet();
        this._width = width;
        this._held = null;
        this._restSoon();
    }

    release(): void {
        this._released = true;
        if (this._rest !== null) clearTimeout(this._rest);
        this._sizes.disconnect();
        this._watched.clear();
        for (const row of this._drawn) this._show(row, false);
        this._held = this._first = null;
    }

    private _restSoon(): void {
        if (this._rest !== null) clearTimeout(this._rest);
        this._rest = setTimeout(() => {
            this._rest = null;
            this._byHand = false;
            // In a frame, so that nobody reads the page between a height and what the scroll makes of it.
            requestAnimationFrame(() => this._learn());
        }, REST_MS);
    }

    /** At rest: the messages above, a lot a frame, each asking for the next once it is laid out. */
    private _learn(): void {
        if (this._released || this._rest !== null || this._ports.busy()) return;
        this._look();
        this._draw(AHEAD_AT_REST, A_LOT);
    }

    /** Find the first message on the screen, and in it what is read: the first thing that begins in the view. */
    private _look(): void {
        this._held = null;
        const surface = this._ports.surface();
        const list = this._ports.list();
        if (!surface || !list || surface.clientHeight === 0) return;
        const view = surface.getBoundingClientRect();
        // From where it was: between two scrolls, it is a message or two away.
        let row = this._row(this._first?.parentElement === list ? this._first : list.lastElementChild, 'previousElementSibling');
        while (row && row.getBoundingClientRect().top > view.top) {
            const above = this._row(row.previousElementSibling, 'previousElementSibling');
            if (!above) break;
            row = above;
        }
        while (row && row.getBoundingClientRect().bottom <= view.top) row = this._row(row.nextElementSibling, 'nextElementSibling');
        this._first = row;
        // One that just came in is not drawn yet, so nobody was reading it.
        while (row && !isDrawn(row)) row = this._row(row.nextElementSibling, 'nextElementSibling');
        if (!row || row.getBoundingClientRect().top >= view.bottom) return;
        let el = firstIn(row, view.top);
        // All it shows may be its padding, or a hair: what is read is the next message, if one begins on the screen. A line cut
        // by the edge is still read, and may open under the pointer.
        const { top, bottom } = el.getBoundingClientRect();
        const shows = top >= view.top || (el !== row && el !== row.firstElementChild && bottom - view.top >= 2);
        const next = shows ? null : this._row(row.nextElementSibling, 'nextElementSibling');
        if (next && isDrawn(next) && next.getBoundingClientRect().top < view.bottom) el = next;
        this._held = { el, top: el.getBoundingClientRect().top, scrollTop: surface.scrollTop };
    }

    /** This one, or the next that way that takes room. */
    private _row(from: Element | null, way: Way): Element | null {
        for (let at = from; at; at = at[way]) if (this._ports.isRow(at) && at.getBoundingClientRect().height > 0) return at;
        return null;
    }

    /** Draw those not known yet, up to so many heights of the view above it, and watch the nearest. */
    private _draw(views: number, most = Infinity): void {
        const surface = this._ports.surface();
        if (!surface || !this._first) return;
        const { top: edge, height } = surface.getBoundingClientRect();
        // All read first, then written: a place read after a write lays the thread out once more.
        const near = new Set<Element>();
        const fresh = new Set<Element>();
        for (let row: Element | null = this._first; row && fresh.size < most; row = this._row(row.previousElementSibling, 'previousElementSibling')) {
            const { bottom } = row.getBoundingClientRect();
            if (bottom < edge - views * height && (fresh.size === 0 || fresh.size >= A_LOT)) break;
            if (!this._known.has(row)) fresh.add(row);
            if (fresh.has(row) || bottom >= edge - AHEAD_IN_MOTION * height) near.add(row);
        }
        const drawn = this._byHand ? near : fresh;
        for (const row of this._drawn) if (!drawn.has(row)) this._show(row, false);
        for (const row of drawn) if (!this._drawn.has(row)) this._show(row, true);
        for (const row of this._watched) {
            if (near.has(row)) continue;
            this._sizes.unobserve(row);
            this._watched.delete(row);
        }
        for (const row of near) {
            if (this._watched.has(row)) continue;
            this._sizes.observe(row, { box: 'border-box' });
            this._watched.add(row);
        }
        // Now, for what was just drawn: whoever read the page before the observer runs saw a thread shorter by all of it, that
        // the browser had left at its end.
        this._keep();
    }

    /** Draw a message wherever it is, or let it be skipped again out of view, at the height it was just given. */
    private _show(row: Element, drawn: boolean): void {
        const { style } = row as HTMLElement;
        style.contentVisibility = drawn ? 'visible' : '';
        // Firefox lays nothing out again for the first alone. Any value but the sheet's will do.
        style.containIntrinsicSize = drawn ? 'auto 321px' : '';
        if (drawn) {
            this._drawn.add(row);
            this._known.add(row);
        } else {
            this._drawn.delete(row);
            if (!row.getAttribute('style')) row.removeAttribute('style');
        }
    }

    /** A height changed, and nothing is painted yet: the scroll takes what it moved. */
    private _keep(): void {
        const surface = this._ports.surface();
        const held = this._held;
        if (!surface || !held?.el.isConnected || this._ports.busy()) return;
        // Scrolled by somebody else since, who knew where to; unless a thread that got shorter left it at its end.
        const end = surface.scrollHeight - surface.clientHeight;
        if (surface.scrollTop !== held.scrollTop && surface.scrollTop < end - 1) return;
        const by = held.el.getBoundingClientRect().top - held.top;
        // By so much, never to a place: Firefox drops the notch of the wheel it has not told the page yet.
        if (Math.abs(by) >= 1) surface.scrollBy({ top: by, behavior: 'instant' });
        this._ports.moved();
        held.scrollTop = surface.scrollTop;
    }
}

/** Its content is laid out: a message that is skipped has a height, and nothing in it has a place. */
function isDrawn(row: Element): boolean {
    return row.firstElementChild?.checkVisibility?.({ contentVisibilityAuto: true }) ?? true;
}

/**
 * The first thing in it that begins under the edge, as deep as it takes: a long reply fills the view, and a picture higher
 * up in it may arrive late. Not in a list of hundreds, such as the lines of a long file: it is asked at every scroll.
 */
function firstIn(el: Element, edge: number): Element {
    if (el.getBoundingClientRect().top >= edge || el.childElementCount > 200) return el;
    for (const child of el.children) {
        const { bottom, height } = child.getBoundingClientRect();
        if (height > 0 && bottom > edge) return firstIn(child, edge);
    }
    return el;
}
