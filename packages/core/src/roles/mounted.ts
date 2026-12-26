/**
 * Mounting a kit's components: when (near the screen, once the thread holds still), where what
 * floats goes (one layer per chat, and one per dialog), and taking them away. A kit carries this
 * engine (`defineKit()`), so a page whose kit has no component does not load it.
 */
import type { Role, RoleProps } from './contract.js';
import { belongs, LAYER_ATTR, ORIGIN, page, upOf, warnOnce, type Placed } from './page.js';
import type { AparteKit, AparteMountedView, Drawing, RoleHost, RoleMount, RoleSlot } from './web.js';

const NEAR_PX = 800;
const FAR_FOR_MS = 300;
/** Components mounted in one frame, nearest first: a jump in a long transcript stays smooth. */
const MOUNTS_PER_FRAME = 8;
const WAITS = 'aparte-role-waits';

// ─── Where what floats goes ──────────────────────────────────────────────────

/**
 * One layer per chat, then one per dialog's content. It stays IN it, so it wears its colours, its
 * theme and its language, and the browser draws it above the page (`popover`). Where there is no
 * `popover` (jsdom), it is a plain element there.
 */
class Level {
    private el: HTMLElement | null = null;
    private side: 'ltr' | 'rtl' | null = null;
    /** Components that live in it: the last one takes the layer away. */
    users = 0;
    constructor(public root: Element) {}

    get dir(): 'ltr' | 'rtl' { return this.side ??= getComputedStyle(this.root).direction === 'rtl' ? 'rtl' : 'ltr'; }
    /** Read again at the next drawing: a page may change its reading direction. */
    turn(): void { this.side = null; }
    get made(): HTMLElement | null { return this.el; }
    get layer(): HTMLElement {
        if (!this.el) {
            this.el = this.root.ownerDocument.createElement('div');
            this.el.className = 'aparte-layer';
            this.el.setAttribute(LAYER_ATTR, '');
            this.el.setAttribute('popover', 'manual');
        }
        this.show();
        return this.el;
    }
    /** In its place and shown. */
    show(): void {
        const { el, root } = this;
        if (!el || !root.isConnected) return;
        if (!root.contains(el)) root.append(el);
        if ('showPopover' in el && !el.matches(':popover-open')) el.showPopover();
    }
    /**
     * Something opens in it: above whatever came to the top since (the app's own dialog). Hidden
     * and shown in one go, with nothing read between: what it holds plays no entrance again.
     */
    raise(): void {
        this.side = null;
        const { el } = this;
        if (el?.isConnected && 'showPopover' in el && el.matches(':popover-open')) el.hidePopover();
        this.show();
    }
    leave(): void { if (--this.users === 0) { this.el?.remove(); this.el = null; this.out(); } }
    private out(): void { if (levels.get(this.root) === this) levels.delete(this.root); }
    /** What holds it is another element now. The layer stays the same one: a kit may have kept it. */
    move(root: Element): void {
        this.out();
        this.root = root;
        this.side = null;
        if (!levels.has(root)) levels.set(root, this);
    }

    static rootOf(box: Element, owner: Element): Element {
        let root: Element | null = null;
        // The content of a dialog, or the nearest chat; for a list or a launcher, the outermost of
        // our elements. Never out of a shadow root: a kit's sheet is in it.
        for (let at: Node | null = box; at instanceof Element; at = at.parentNode) {
            if (at.matches('aparte-chat, [data-aparte-chat], [data-aparte-host]') || (at as Placed)[ORIGIN]) { root = at; break; }
            if (at.localName.startsWith('aparte-')) root = at;
        }
        return root ?? (owner === box ? box.parentElement ?? box : owner);
    }
    static of(box: Element, owner: Element): Level {
        const root = Level.rootOf(box, owner);
        let level = levels.get(root);
        if (!level) levels.set(root, (level = new Level(root)));
        return level;
    }
}
const levels = new Map<Element, Level>();

// ─── Near the screen ─────────────────────────────────────────────────────────

const scrollers = new WeakMap<Element, Element | null>();
/** What scrolls around it. Looked for once a thread and once a list: a menu's own row is not what scrolls it. */
function scrollerOf(el: Element): Element | null {
    const parent = (el.closest('.aparte-conv-item') ?? el).parentElement;
    if (!parent) return null;
    let found = scrollers.get(parent);
    if (found === undefined) {
        found = null;
        for (let at: Element | null = parent; at && at !== document.body; at = at.parentElement) {
            if (/auto|scroll/.test(getComputedStyle(at).overflowY)) { found = at; break; }
        }
        scrollers.set(parent, found);
    }
    return found;
}

/** One observer a scroller, gone with it; the page's own beside them. */
const watchers = new WeakMap<Element, IntersectionObserver>();
let pageWatcher: IntersectionObserver | undefined;
const watched = new WeakMap<Element, Set<Mounted>>();
function watcherFor(root: Element | null): IntersectionObserver {
    let one = root ? watchers.get(root) : pageWatcher;
    if (!one) {
        one = new IntersectionObserver((entries) => {
            for (const e of entries) for (const m of watched.get(e.target) ?? []) m.sees(e.isIntersecting);
            pump();
        }, { root, rootMargin: `${NEAR_PX}px 0px` });
        if (root) watchers.set(root, one); else pageWatcher = one;
    }
    return one;
}

/** Threads that hold still. One just filled moves for a few frames while it finds its bottom: mounting then paints it out of place. */
const still = new WeakSet<Element>();
const settling = new WeakMap<Element, { height: number; top: number; same: number; left: number }>();
const STILL_FRAMES = 3;
const STILL_AT_MOST = 30;
function holdsStill(root: Element): boolean {
    if (still.has(root)) return true;
    const was = settling.get(root);
    const now = { height: root.scrollHeight, top: root.scrollTop, same: 0, left: (was?.left ?? STILL_AT_MOST) - 1 };
    if (was && was.height === now.height && was.top === now.top) now.same = was.same + 1;
    settling.set(root, now);
    if (now.same < STILL_FRAMES && now.left > 0) return false;
    settling.delete(root);
    still.add(root);
    return true;
}

const shown = new Set<Mounted>();
const queue = new Set<Mounted>();
let pumping = false;
function pump(): void {
    if (pumping || queue.size === 0) return;
    pumping = true;
    const again = (): number => requestAnimationFrame(() => { pumping = false; pump(); });
    const roots = new Set([...queue].map((m) => scrollerOf(m.watched!)).filter((r) => r?.isConnected) as Element[]);
    for (const root of roots) if (![...shown].some((m) => root.contains(m.host.box))) still.delete(root);
    // Each thread is looked at in each frame, and waits for itself alone.
    const moving = new Set<Element | null>([...roots].filter((r) => !holdsStill(r)));
    const calm = [...queue].filter((m) => !moving.has(scrollerOf(m.watched!)));
    const middle = innerHeight / 2;
    const far = new Map(calm.map((m) => { const r = m.watched!.getBoundingClientRect(); return [m, Math.max(r.top - middle, middle - r.bottom, 0)]; }));
    for (const m of calm.sort((a, b) => far.get(a)! - far.get(b)!).slice(0, MOUNTS_PER_FRAME)) m.now();
    again();
}

// ─── One component ───────────────────────────────────────────────────────────

/** Asked in a box that is not in the page yet, or in a dialog that is closed. */
const offPage = new Set<Mounted>();
const cameOrLeft = (): void => {
    for (const m of [...offPage]) m.arrived();
    for (const level of levels.values()) if (level.made) level.show();
};

/**
 * WebKit can leave an entrance at its first picture, which is often invisible, until something asks
 * for a frame.
 */
const wake = (): void => { globalThis.requestAnimationFrame?.(() => requestAnimationFrame(() => {})); };

class Mounted implements Drawing {
    ready = false;
    slot: RoleSlot | null = null;
    /** What tells that the screen comes near: its message, or its own box. `null`: drawn at once. */
    watched: Element | null = null;
    private view: AparteMountedView<RoleProps<HTMLElement>[Role]> | null = null;
    private level: Level | null = null;
    private near = false;
    private watcher: IntersectionObserver | null = null;
    private far: ReturnType<typeof setTimeout> | null = null;
    /** A choice made in it is acting (`slot.picked`). */
    private acting = false;
    private cutting = false;
    private over = false;

    constructor(readonly host: RoleHost, private readonly how: RoleMount<Role>, private readonly kit: AparteKit) {}

    get mounted(): boolean { return this.slot !== null; }
    get layer(): HTMLElement | null { return this.level?.made ?? null; }
    /** Where what it opens floats. If its element was moved out of what held the layer, and nothing of ours is left there, the layer follows. */
    private get here(): Level {
        const level = this.level!;
        const { box, owner } = this.host;
        const { root } = level;
        if (box.isConnected && !root.contains(box) && !(root.isConnected && [...shown].some((m) => m.level === level && root.contains(m.host.box)))) level.move(Level.rootOf(box, owner));
        return level;
    }

    start(): void {
        page.moved.add(cameOrLeft);
        if (this.host.box.isConnected) this.approach(); else offPage.add(this);
    }
    arrived(): void {
        if (!this.host.box.isConnected || !offPage.delete(this)) return;
        if (this.host.kitMoved) { this.host.undraw(); this.host.draw(); } else this.approach();
    }
    /** At once, but in a thread or in the list of conversations: there, once it is near the screen. */
    private approach(): void {
        const { box, busy } = this.host;
        const waits = typeof IntersectionObserver !== 'undefined' && box.closest('aparte-chat-viewport, .aparte-viewport-container, .aparte-conv-item');
        // The message, not the box: the browser skips the inside of a message far away.
        let el: HTMLElement | null = waits ? box.closest<HTMLElement>('aparte-chat-bubble') ?? box : null;
        // A place the layout does not see is never near: what is around it is. It sees a message, and a row of the list: a style
        // read after each one that is put makes the browser work them all out again, a thousand times for a thousand.
        const laidOut = el?.closest('aparte-chat-bubble, .aparte-conv-item');
        while (!laidOut && el?.parentElement && getComputedStyle(el).display === 'contents') el = el.parentElement;
        this.watched = el;
        if (!el || busy) this.now(); else box.classList.add(WAITS);
        if (!el || this.over) return; // or it failed, and the browser's element is there
        const set = watched.get(el) ?? new Set();
        watched.set(el, set.add(this));
        this.watcher = watcherFor(scrollerOf(el));
        this.watcher.unobserve(el); // observed again, it answers again
        this.watcher.observe(el);
    }
    /** The screen came near, or went away. */
    sees(near: boolean): void {
        this.near = near;
        if (!near) { queue.delete(this); this.checkFar(); return; }
        if (this.far) clearTimeout(this.far);
        this.far = null;
        if (!this.slot) queue.add(this);
    }
    /** Far for a moment, nothing of it open nor focused: its component goes, its place stays. */
    private checkFar(): void {
        if (this.near || this.far || !this.slot || !this.watched) return;
        this.far = setTimeout(() => {
            this.far = null;
            if (this.near || !this.slot) return;
            if (this.host.busy) { this.checkFar(); return; }
            this.takeDown();
            this.host.box.classList.add(WAITS);
        }, FAR_FOR_MS);
    }

    now(): void {
        const { host, how, kit } = this;
        const { box } = host;
        queue.delete(this);
        if (this.slot || !box.isConnected) return;
        offPage.delete(this);
        box.classList.remove(WAITS);
        const level = (this.level = Level.of(box, host.owner));
        level.users++;
        if (host.open) level.raise();
        shown.add(this);
        this.ready = false;
        let broken: { error: unknown } | null = null;
        let mounting = true;
        const mine = (): boolean => this.slot === slot;
        const here = (): Level => (mine() ? this.here : level);
        const acting = (): boolean => this.acting;
        // A framework asks a turn later: a message may be gone by then, and nothing is around it any more.
        const around = outletOf(box, kit);
        const slot: RoleSlot = (this.slot = {
            role: host.kind.role,
            // One that was taken down and draws once more has nowhere to float.
            get layer() { return mine() ? here().layer : box.ownerDocument.createElement('div'); },
            get dir() { return here().dir; },
            get parent() { return parentOf(box); },
            get outlet() { return outletOf(box, kit) ?? around; },
            get picked() { return acting(); },
            icon: (name) => host.icon(name),
            ready: () => { if (!mine()) return; this.ready = true; this.cut(); if (host.open) wake(); host.flush(); },
            gone: () => host.left(),
            failed: (error) => { if (!mine()) return; if (mounting) broken = { error }; else host.failed(error); },
        });
        const given = host.props;
        let view: typeof this.view = null;
        try { view = (how as (b: HTMLElement, p: unknown, s: RoleSlot) => typeof this.view)(box, given, slot); } catch (error) { broken = { error }; }
        mounting = false;
        // What it did as it was mounted (the focus it took, say) ended this very role.
        if (!mine()) { this.end(view); return; }
        this.view = view;
        if (broken) host.failed((broken as { error: unknown }).error);
        else if (this.slot && host.props !== given) this.update(host.props);
    }
    update(props: RoleProps<HTMLElement>[Role]): void {
        // Waiting far from the screen, and something of it opens: the person is to see it now.
        if (!this.view) { if (this.host.open) this.now(); return; }
        this.ready = false;
        this.level!.turn();
        try { this.view.update(props); } catch (error) { this.host.failed(error); }
    }
    surface(what: 'open' | 'picked' | 'acted' | 'closed'): void {
        this.acting = what === 'picked';
        if (what === 'open') { if (this.slot) this.here.raise(); return; }
        if (what === 'acted') return;
        this.layer?.toggleAttribute('data-aparte-picked', what === 'picked');
        if (what === 'closed') this.checkFar();
    }
    /**
     * A choice was made in it: it leaves at once, so what is typed next goes where the choice led.
     * Its exit is ended as soon as it starts, at each frame until it has closed: by a stylesheet or
     * by a script, in the page or in the shadow root of a component.
     */
    private cut(): void {
        // jsdom, where an app tests its kit, has no animation to end.
        if (!this.layer?.hasAttribute('data-aparte-picked') || !this.layer.getAnimations) return;
        const end = (root: Element | ShadowRoot): void => {
            const all = root instanceof Element ? root.getAnimations({ subtree: true }) : root.getAnimations();
            for (const a of all) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
            for (const el of root.querySelectorAll('*')) if (el.shadowRoot) end(el.shadowRoot);
        };
        end(this.layer);
        if (!this.cutting) {
            this.cutting = true;
            requestAnimationFrame(() => { this.cutting = false; this.cut(); });
        }
    }
    private takeDown(): void {
        const { view } = this;
        if (!this.slot) return;
        this.view = this.slot = null;
        this.ready = this.acting = false;
        shown.delete(this);
        this.end(view);
        this.level!.leave();
        this.level = null;
    }
    private end(view: typeof this.view): void {
        const { kit, host } = this;
        try { view?.destroy(); } catch (error) { warnOnce(`the kit "${kit.name}" failed as it left "${host.kind.role}"`, error); host.box.replaceChildren(); }
    }
    rest(): void { this.takeDown(); offPage.add(this); }
    destroy(): void {
        this.over = true;
        this.takeDown();
        offPage.delete(this);
        queue.delete(this);
        if (this.far) clearTimeout(this.far);
        this.host.box.classList.remove(WAITS);
        const set = this.watched && watched.get(this.watched);
        if (!this.watched || !set?.delete(this) || set.size) return;
        watched.delete(this.watched);
        this.watcher?.unobserve(this.watched);
    }
}

function parentOf(box: Element): RoleSlot | null {
    for (let at: Node | null = box; at; at = at.parentNode) {
        const dialog = (at as Placed)[ORIGIN];
        if (dialog) return (page.boxes.get(dialog) as unknown as { drawing: Partial<Mounted> | null } | undefined)?.drawing?.slot ?? null;
    }
    return null;
}
function outletOf(box: Element, { outlet }: AparteKit): unknown {
    if (outlet) for (let at: Node | null = box; at; at = upOf(at)) {
        const found = (at as unknown as Record<symbol, unknown>)[outlet];
        if (found !== undefined && found !== null) return found;
    }
    return null;
}

/**
 * A kit whose roles are components to mount: the same table, with what mounts them.
 *
 * `contract` is a number written in YOUR file, the one the kit was written for. Never import it:
 * an old file would then claim the new one.
 */
export function defineKit(kit: Omit<AparteKit, 'engine'>): AparteKit {
    return { ...kit, engine: (host, how, of) => new Mounted(host, how, of) };
}

/** What is asked for now, to check a kit's clean-up; `stray`: its owner is on the page, its box is not. */
export function mountedRoles(): { live: number; mounted: number; stray: { role: Role; box: HTMLElement }[] } {
    const all = [...page.lives];
    return { live: all.length, mounted: shown.size, stray: all.filter((l) => !belongs(l.box)).map((l) => ({ role: l.kind.role, box: l.box })) };
}
