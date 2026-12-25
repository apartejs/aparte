/**
 * One role in one box: which kit draws it, what it is told, who holds the focus, and what takes
 * the place of a component that fails. The browser's elements are drawn here; components are
 * mounted by the engine a kit carries (`@aparte/core/kit`), so a page without one does not load it.
 */
import { resolveConfig, type AparteConfigAware } from '../config/config-context.js';
import { kitFor } from './dress.js';
import { aparteGlobalConfig, type AparteConfig } from '../config/aparte-config.js';
import { cssEscape } from '../utils/css-escape.js';
import { ROLE_CONTRACT, type Opens, type Role, type RoleAsk, type RoleProps } from './contract.js';
import { focused, focusIn, give, outward, usable } from './focus.js';
import type { Draw, View } from './native-dom.js';
import { belongs, page, safe, upOf, warnOnce, type Fn } from './page.js';
import { PART, type AparteKit, type Drawing, type RoleHost, type RoleMount } from './web.js';

type Props<R extends Role> = RoleProps<HTMLElement>[R];
type Asked<R extends Role> = RoleAsk<HTMLElement>[R];

/** What makes a role one: each lives in its own module, with what it asks for and how the browser draws it. */
export interface RoleKind<R extends Role> {
    role: R;
    fill(ask: Asked<R>): Props<R>;
    native(box: HTMLElement, props: Props<R>, draw: Draw): View<Props<R>>;
    /** Acting shows a change of its own (a toggle): put back when nobody took it. */
    toggles?(props: Props<R>, id: unknown): boolean;
    /** What opens in it, by key: what the kit is told, and what was asked. */
    opens?(props: Props<R>, ask: Asked<R>): [key: string, told: Opens, asked: Partial<Opens>][];
    /** The part that opened it; `null`: whatever has the focus then. */
    opener?(ask: Asked<R>, key: string): string | null;
    /** Choosing this does not close it. */
    stays?(props: Props<R>, key: string, id: string): boolean;
}
export interface RoleOptions {
    /** When it leaves the page for good, so does the role. */
    owner: Element;
}
export interface RoleHandle<R extends Role> {
    /** The whole ask; the same one again tells the kit nothing. */
    update(ask: Asked<R>): void;
    /** The focus on a part, once it is drawn; no part: the first thing that takes it. `select` a field's text too. */
    focus(part?: string, select?: boolean): void;
    /** Where a part is, to sit something of ours beside it. */
    rect(part?: string): DOMRect | null;
    /** Twice is once. */
    destroy(): void;
}
/** An element, and the part of the role it is: a kit may draw the same part again as another element. */
export interface Place { live: AnyLive | null; part: string | null; el: HTMLElement | null }

/** How long a focus asked for waits for a part that is not drawn yet. */
const FOCUS_WAITS_MS = 400;

const plain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
/** `next`, with every part of `prev` that did not change kept as the same object: a kit compares by reference. */
export function share<T>(prev: T, next: T): T {
    if (Object.is(prev, next)) return prev;
    if (!plain(prev) || !plain(next) || Array.isArray(prev) !== Array.isArray(next)) return next;
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out: Record<string, unknown> = Array.isArray(next) ? ([] as unknown as Record<string, unknown>) : {};
    for (const k of keys) {
        out[k] = share(prev[k], next[k]);
        if (!(k in prev) || !Object.is(out[k], prev[k])) same = false;
    }
    return same ? prev : (out as T);
}

function iconsOf(v: unknown, into: string[] = []): string[] {
    if (plain(v)) for (const [k, x] of Object.entries(v)) {
        if (k === 'icon') { if (x) into.push(x as string); } else if (typeof x === 'object') iconsOf(x, into);
    }
    return into;
}
/** An icon nobody registered is no icon: whatever draws the button writes its words. */
function inWords(v: unknown, drawn: (name: string) => string): void {
    if (!plain(v)) return;
    const p = v as { icon?: string | null; iconOnly?: boolean };
    if (p.icon && !drawn(p.icon)) p.icon = null;
    if (p.iconOnly && !p.icon) p.iconOnly = false;
    for (const x of Object.values(v)) if (typeof x === 'object') inWords(x, drawn);
}
function iconOf(config: AparteConfig, name: string): string {
    if (name.startsWith('<')) return name; // an app's own drawing: `<aparte-composer-action icon="<svg…">`
    if (!name.startsWith('custom:')) return config.getIcon(name) ?? '';
    // An app's action: its own drawing, else a name of the icon set, else its fallback.
    const action = config.getActions('bubble').find((a) => `custom:${a.id}` === name);
    if (!action?.icon) return '';
    return action.icon.startsWith('<') ? action.icon : config.getIcon(action.icon) ?? action.iconFallback ?? '';
}
const iconSet = (config: AparteConfig): string =>
    Object.values(config.getIconProvider()).map((draw) => (typeof draw === 'function' ? draw() : '')).join('');

export function whereIs(el: HTMLElement | null): Place {
    // From the inside of a kit's own custom element, its host is the part.
    const at = outward(el, (e) => !!e.closest('[data-aparte-role]')) ?? el;
    const live = at ? page.boxes.get(at.closest('[data-aparte-role]') ?? at) ?? null : null;
    return { live, part: live ? at!.closest(`[${PART}]`)?.getAttribute(PART) ?? null : null, el };
}
/** What a role opens, by what it says of itself. */
export const SURFACE = '[role=menu], [role=dialog], [role=alertdialog]';
export const samePlace = (a: Place, b: Place): boolean => a.el === b.el || (!!a.live && a.live === b.live && a.part === b.part);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyLive = Live<any>;

export class Live<R extends Role = Role> implements RoleHost {
    props!: Props<R>;
    gone = false;
    protected drawing: Drawing | null = null;
    private kit: AparteKit | null = null;
    private icons = '';
    /** Core is taking the drawing away: a focus lost to that is not the person leaving. */
    private undrawing = false;
    protected readonly raw = new Map<string, Fn>();
    private readonly calls = new Map<string, Fn>();
    /** Which drawing this is: what the one before it still says is not heard. */
    private drawings = 0;
    /** The part the focus was on when the drawing was told to change. */
    protected held: string | null = null;
    private wanted: { part: string | null; select: boolean; from: Place; timer: ReturnType<typeof setTimeout> } | null = null;
    /** Where the focus goes if the drawing is gone and took it. */
    protected back: Place | null | undefined;
    private around: Element | null = null;
    private placed = false;

    constructor(readonly kind: RoleKind<R>, readonly box: HTMLElement, protected ask: Asked<R>, readonly owner: Element) {}

    start(): void {
        this.gone = false;
        this.box.setAttribute('data-aparte-role', this.kind.role);
        page.lives.add(this);
        page.boxes.set(this.box, this);
        // `attachConfig` tells every element it finds under the new boundary: a wrapper's `config`
        // comes after the first drawing.
        (this.box as Partial<AparteConfigAware>).aparteConfigChanged = () => told(this);
        let set = page.owners.get(this.owner);
        if (!set) page.owners.set(this.owner, (set = new Set()));
        set.add(this);
        this.around = this.owner.closest('aparte-chat, [data-aparte-chat]') ?? this.owner.parentElement;
        this.placed = this.box.isConnected;
        watchPage(this.owner);
        this.draw();
    }
    /** Asked for before its element was in the page, a list filled first: what is around it is known now. */
    private arrive(): void {
        this.placed = true;
        watchPage(this.owner);
        if (this.kitMoved) { this.undraw(); this.draw(); } else this.drawing?.arrived?.();
    }

    // ── what is asked ──

    /** Core's own state, put in the props before the kit sees them. */
    protected complete(_props: Props<R>): void {}
    private take(): void {
        const props = this.kind.fill(this.ask);
        this.complete(props);
        inWords(props, (name) => this.icon(name));
        this.wire(props as unknown as Record<string, unknown>, '');
        this.props = share(this.props, props);
    }
    /** One function per callback for the life of a drawing: it calls what was asked last. One that was taken down says nothing more. */
    protected wire(at: Record<string, unknown>, key: string): void {
        for (const [name, fn] of Object.entries(at)) {
            if (typeof fn !== 'function') continue;
            const path = `${key}/${name}`;
            this.raw.set(path, fn as Fn);
            let one = this.calls.get(path);
            if (!one) {
                const drawing = this.drawings;
                this.calls.set(path, (one = (...args: unknown[]) => {
                    if (!this.gone && this.drawings === drawing && !(this.undrawing && name === 'onLeave')) this.heard(key, name, this.raw.get(path)!, args);
                }));
            }
            at[name] = one;
        }
    }
    update(ask: Asked<R>): void {
        this.ask = ask;
        if (typeof document === 'undefined') return; // a timer, once the page is gone: a test that ended
        if (!this.gone) { if (!this.placed && this.box.isConnected) this.arrive(); this.sync(); }
        // Its owner left the page and came back (a tab kept in memory): the role comes back with it.
        else if (belongs(this.owner) && !page.boxes.has(this.box)) this.start();
    }
    /** Tell the drawing, if there is something to tell. `force`: it showed a change nobody took. */
    sync(force = false): void {
        if (this.gone || !this.drawing) return; // drawn again, it reads what was asked last
        const before = this.props;
        this.take();
        const icons = this.drawnIcons();
        if (this.props === before && icons === this.icons && !force) return;
        if (this.props === before) this.props = { ...before };
        this.icons = icons;
        this.hold();
        this.drawing.update(this.props);
        this.flush();
    }
    /** What the kit says. */
    protected heard(_key: string, name: string, app: Fn, args: unknown[]): void {
        if (name === 'onOpenChange' && args[0]) this.drawing?.surface?.('open'); // a list opens by itself
        const before = this.props;
        safe(app, ...args);
        // A request nobody took: a component that moved on its own is put back.
        if (this.props === before && (name === 'onValue' || this.kind.toggles?.(this.props, args[0]))) this.sync(true);
    }

    // ── focus ──

    private find(part: string | null): Element | null {
        if (!part) return this.box;
        const q = `[${PART}="${cssEscape(part)}"]`;
        const mine = (e: Element, orNobody: boolean): boolean => { const box = e.closest('[data-aparte-role]'); return box === this.box || (orNobody && !box); };
        return [...this.box.querySelectorAll(q)].find((e) => mine(e, false))
            ?? [...(this.drawing?.layer?.querySelectorAll(q) ?? [])].find((e) => mine(e, true)) ?? null;
    }
    private focusable(part: string | null): HTMLElement | null {
        const el = this.find(part);
        return el && focusIn(el);
    }
    focus(part: string | null, select: boolean): void {
        if (this.gone) return;
        page.wish?.unwish();
        page.wish = this;
        this.wanted = { part, select, from: whereIs(focused()), timer: this.patience() };
        this.drawing?.now?.();
        if (page.leaving.size) page.waiting.add(this);
        else this.flush();
    }
    private patience(): ReturnType<typeof setTimeout> {
        return setTimeout(() => {
            const w = this.wanted;
            if (!w) return;
            if (page.leaving.size) { w.timer = this.patience(); return; }
            // The part never came: the first thing of the role that takes the focus.
            this.wanted = null;
            if (focused() === null && !give(this.focusable(null), w.select)) this.focusAround();
        }, FOCUS_WAITS_MS);
    }
    private unwish(): void { if (this.wanted) clearTimeout(this.wanted.timer); this.wanted = null; }
    rect(part: string | null): DOMRect | null {
        return this.gone ? null : this.find(part)?.getBoundingClientRect() ?? null;
    }
    /** The part of this role the focus is on; `''`: on it, on no part; `undefined`: elsewhere. */
    private heldPart(): string | undefined {
        const el = outward(focused(), (e) => this.box.contains(e));
        if (el?.closest('[data-aparte-role]') !== this.box) return undefined;
        return el.closest(`[${PART}]`)?.getAttribute(PART) ?? '';
    }
    private hold(): void { this.held = this.heldPart() ?? this.held; }
    /** Something of it is open, or the focus is on it or on its way to it. */
    get busy(): boolean { return this.open || !!this.wanted || this.held !== null || this.heldPart() !== undefined; }
    get open(): boolean { return false; }

    /** What was asked last is drawn: the focus goes where it was asked, or back to the part it was on. */
    flush(): void {
        if (this.gone || !this.drawing?.ready) return;
        const w = this.wanted;
        if (w && !page.leaving.size) {
            const now = focused();
            if (now && usable(now) && !samePlace(whereIs(now), w.from)) this.unwish(); // the person went elsewhere
            else if (give(this.focusable(w.part), w.select)) { this.unwish(); this.held = null; }
        }
        const part = this.held;
        this.held = null;
        if (part === null || (focused() && usable(focused()!))) return;
        // On its way to what was asked for since, or to what opens.
        if (page.wish?.wanted || this.open) return;
        if (!give(this.focusable(part)) && !give(this.focusable(null))) this.focusAround();
    }
    /** What this waited for has left the screen. */
    resume(): void {
        const w = this.wanted;
        if (w) { w.from = whereIs(focused()); clearTimeout(w.timer); w.timer = this.patience(); }
        this.sync();
        this.flush();
    }
    /** The first thing around that takes the focus: the transcript or the field beside, never the page. */
    private focusAround(): void {
        const from = this.owner.isConnected ? this.owner : this.around;
        // A part of the page put to sleep takes no focus, and sends it nowhere else: the person is elsewhere.
        if (from?.closest('[inert]')) return;
        // In the composer, what one writes in: beside Send there may be the list of models, where a letter picks one.
        const input = from?.closest('aparte-composer')?.querySelector('aparte-composer-input');
        if (input && give(focusIn(input))) return;
        for (let at: Node | null = from; at; at = upOf(at)) {
            if (!(at instanceof Element) || at === document.body) continue;
            if (give(at.querySelector<HTMLElement>('.aparte-viewport-container[tabindex]')) || give(focusIn(at))) return;
        }
    }
    protected giveBack(opener: Place | null): void {
        const { live, part, el } = opener ?? {};
        // A row is drawn again meanwhile: by its part first, the element may be another one.
        if (live && !live.gone && give(live.focusable(part ?? null))) return;
        if (el?.isConnected && usable(el) && give(el)) return;
        this.focusAround();
    }
    /** A library that takes its component away a turn later may have taken the focus with it. */
    left(): void {
        setTimeout(() => {
            const at = focused();
            if (at && usable(at)) return;
            if (this.gone) { if (this.back !== undefined) this.giveBack(this.back); return; }
            const layer = this.drawing?.layer;
            const el = this.open ? this.box.querySelector(SURFACE) ?? (layer?.matches(SURFACE) ? layer : layer?.querySelector(SURFACE)) : null;
            if (el) give(focusIn(el)); else this.flush();
        }, 0);
    }

    // ── drawing ──

    /** Where this role is in the page, out of a content that is not. */
    private anchor(): Element {
        for (let at: Node | null = this.box; at; at = upOf(at)) if (at instanceof Element && at.isConnected) return at;
        return this.owner;
    }
    get config(): AparteConfig { return resolveConfig(this.anchor()); }
    icon(name: string): string { return iconOf(this.config, name); }
    private drawnIcons(): string {
        const names = iconsOf(this.props);
        if (names.length === 0) return '';
        const { config } = this; // once: it is looked up through the page
        return names.map((n) => iconOf(config, n)).join('\n');
    }
    get kitMoved(): boolean { return !this.gone && kitFor(this.anchor()) !== this.kit; }

    draw(): void {
        this.take();
        const kit = (this.kit = kitFor(this.anchor()));
        this.icons = this.drawnIcons();
        if (kit && kit.contract !== ROLE_CONTRACT) warnOnce(`the kit "${kit.name}" was written for contract ${kit.contract}, this is ${ROLE_CONTRACT}: the browser's elements are drawn`);
        const how = kit?.contract === ROLE_CONTRACT ? kit.roles[this.kind.role] : undefined;
        if (typeof how === 'function' && !kit!.engine) warnOnce(`the kit "${kit!.name}" mounts components: make it with defineKit(), from @aparte/core/kit. The browser's elements are drawn meanwhile`);
        this.drawing = typeof how === 'function' && kit!.engine
            ? kit!.engine(this, how as unknown as RoleMount<Role>, kit!)
            : this.natively(typeof how === 'object' ? kit!.roles : null);
        this.drawing.start?.();
        this.flush();
    }
    private natively(classes: AparteKit['roles'] | null): Drawing {
        const own = classes?.[this.kind.role] as { draw?: RoleKind<R>['native'] } | undefined;
        const { box } = this;
        const view = (own?.draw ?? this.kind.native)(box, this.props, {
            classes,
            get rtl() { return getComputedStyle(box).direction === 'rtl'; },
            icon: (name) => this.icon(name),
        });
        return { ready: true, get layer() { return view.layer ?? null; }, update: (props) => view.update(props as Props<R>), destroy: () => view.destroy() };
    }
    /** A component that throws leaves its place to the browser's element; its neighbours live on. */
    failed(error: unknown): void {
        if (this.gone) return;
        warnOnce(`the kit "${this.kit!.name}" failed on "${this.kind.role}": drawn with the browser's element`, error);
        this.undraw();
        this.box.replaceChildren();
        this.take();
        this.drawing = this.natively(null);
        this.flush();
    }
    /** The drawing goes; the role stays, with what is open and where the focus was. */
    undraw(): void {
        this.hold();
        this.undrawing = true;
        this.drawing?.destroy();
        this.undrawing = false;
        this.drawing = null;
        this.drawings++;
        this.calls.clear();
    }
    /** The dialog around it closed: no component lives in a dialog that is not there. */
    rest(): void { this.drawing?.rest?.(); }

    /** The focus was in it, and goes back there. `undefined`: it was elsewhere. */
    protected lost(): Place | null | undefined { return this.heldPart() !== undefined ? null : undefined; }
    leave(): void {
        if (this.gone) return;
        const at = focused();
        this.back = this.lost();
        this.gone = true; // nothing it says as it goes is heard
        this.undraw();
        this.held = null;
        this.unwish();
        page.waiting.delete(this);
        page.lives.delete(this);
        page.boxes.delete(this.box);
        delete (this.box as Partial<AparteConfigAware>).aparteConfigChanged;
        const set = page.owners.get(this.owner);
        set?.delete(this);
        if (set?.size === 0) page.owners.delete(this.owner);
        if (this.back !== undefined && (!focused() || focused() === at)) this.giveBack(this.back);
    }
}

// ─── The page ────────────────────────────────────────────────────────────────

/** Draw again whatever another kit draws now. */
function refreshKits(): void {
    const moved = [...page.lives].filter((l) => l.kitMoved);
    for (const l of moved) l.undraw();
    // What one of them told the app as it went may have ended another.
    for (const l of moved) if (!l.gone) l.draw();
}

/** Roles whose chat was given another config: all of them at once, when the sweep is over. */
const moving = new Set<AnyLive>();
function told(live: AnyLive): void {
    if (moving.size === 0) queueMicrotask(() => {
        const all = [...moving];
        moving.clear();
        refreshKits(); // the roles of a dialog that is closed were not told: they move with it
        for (const l of all) l.sync(); // another icon set
    });
    moving.add(live);
}

const observed = new WeakSet<Node>();
let sweeping = false;
function watchPage(owner: Element): void {
    if (typeof MutationObserver === 'undefined') return;
    const root = owner.getRootNode();
    const { host } = root as ShadowRoot;
    if (host) watchPage(host); // taken away with the host, nothing moves in the shadow root itself
    const target = root.nodeType === Node.DOCUMENT_NODE || host ? root : owner.ownerDocument;
    if (observed.has(target)) return;
    observed.add(target);
    new MutationObserver((records) => {
        for (const tell of page.moved) tell();
        if (sweeping || page.owners.size === 0 || !records.some((r) => r.removedNodes.length)) return;
        sweeping = true;
        setTimeout(() => { sweeping = false; for (const o of [...page.owners.keys()]) if (!belongs(o)) letGo(o); }, 100);
    }).observe(target, { childList: true, subtree: true });
}

const drawings = new WeakMap<AparteConfig, string>();
let listening = false;
function listen(): void {
    if (listening || typeof window === 'undefined') return;
    listening = true;
    drawings.set(aparteGlobalConfig, iconSet(aparteGlobalConfig));
    window.addEventListener('aparte-config-change', (e) => {
        refreshKits();
        // Another icon set: the names are the same, what they draw is not. (Words come with the next ask.)
        const config = (e as CustomEvent<{ config?: AparteConfig }>).detail?.config ?? aparteGlobalConfig;
        const [before, now] = [drawings.get(config), iconSet(config)];
        drawings.set(config, now);
        if (before !== now) for (const live of [...page.lives]) if (live.config === config) live.sync();
    });
}

/** Ask for a role. Place the box where you like; its inside belongs to the kit. */
export function mount<R extends Role>(live: Live<R>): RoleHandle<R> {
    listen();
    page.boxes.get(live.box)?.leave(); // asked twice in one box: the last one draws
    live.start();
    let here = true;
    return {
        update: (next) => { if (here) live.update(next); },
        focus: (part, select) => { if (here) live.focus(part ?? null, select ?? false); },
        rect: (part) => (here ? live.rect(part ?? null) : null),
        destroy: () => {
            if (!here) return;
            here = false;
            live.leave();
            if (!page.boxes.has(live.box)) live.box.removeAttribute('data-aparte-role');
        },
    };
}

/** Everything asked for by `owner` goes, the last asked first. */
export function letGo(owner: Element): void {
    for (const live of [...(page.owners.get(owner) ?? [])].reverse()) live.leave();
}

/**
 * Everything `owner` asked for goes, once it has left the page: call it in `disconnectedCallback`.
 * It looks at the end of the turn, and an owner that is back by then (a move takes an element out
 * and puts it back) keeps its roles as they are. One that comes back later draws them again at
 * its next `update`.
 */
export function releaseRoles(owner: Element): void {
    queueMicrotask(() => { if (!belongs(owner)) letGo(owner); });
}
