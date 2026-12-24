/** What the roles of a page share, and the way up from one: through a dialog's content to its dialog. */
import type { AnyLive } from './engine.js';
import type { menuPanel } from './menu.js';
import type { Surface } from './opening.js';
import { ROLE_CONTRACT } from './contract.js';

/** On the page, not in the module: two copies of core (a plugin that bundled its own) share it. */
interface Page {
    lives: Set<AnyLive>;
    owners: Map<Element, Set<AnyLive>>;
    boxes: WeakMap<Element, AnyLive>;
    warned: Set<string>;
    /** Counts the openings: what opened later holds the focus now. */
    turns: number;
    opened: Set<Surface>;
    /** Closed, and still on the screen. What core opens or focuses next waits for the last of them. */
    leaving: Set<Surface>;
    waiting: Set<AnyLive>;
    /** The last focus asked for: an older one still waiting gives way. */
    wish: AnyLive | null;
    /** The browser has no menu: ours, for the action of a row, once `actionMenu()` was called. */
    panel: typeof menuPanel | null;
    /** Told when something came to the page, or left it. */
    moved: Set<() => void>;
}
const PAGE = Symbol.for(`aparte.roles.${ROLE_CONTRACT}`);
export const page: Page = ((globalThis as Record<symbol, unknown>)[PAGE] ??= {
    lives: new Set(), owners: new Map(), boxes: new WeakMap(), warned: new Set(), turns: 0,
    opened: new Set(), leaving: new Set(), waiting: new Set(), wish: null, panel: null, moved: new Set(),
}) as Page;

/** On the content of a dialog: the box of its dialog, wherever the kit put it, or while it is off the page. */
export const ORIGIN = Symbol.for('aparte.roles.origin');
export type Placed = Node & { [ORIGIN]?: Element };

/** One step up, as the chat sees it. */
export function upOf(node: Node): Node | null {
    return (node as Placed)[ORIGIN] ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
}
/**
 * On the page, or in a content that will be. Asked a moment after an element left: the page itself
 * may be gone by then (a test runner takes it down between two files), with nothing left to clean.
 */
export function belongs(node: Node): boolean {
    if (typeof document === 'undefined') return true;
    for (let at: Node | null = node; at; at = upOf(at)) if (at.nodeType === Node.DOCUMENT_NODE) return true;
    return false;
}

export const LAYER_ATTR = 'data-aparte-layer';
/** An event that happened in what a kit floats: never the chat's shortcut, nor its typing. */
export function fromLayer(event: Event): boolean {
    return event.composedPath().some((n) => n instanceof Element && n.hasAttribute(LAYER_ATTR));
}

export type Fn = (...args: never[]) => unknown;
/** The app's code, called from a component: its error is the app's, not the kit's. */
export function safe(fn: Fn, ...args: unknown[]): void {
    try { (fn as (...a: unknown[]) => unknown)(...args); } catch (error) {
        if (typeof reportError === 'function') reportError(error); else console.error(error);
    }
}
export function warnOnce(message: string, ...more: unknown[]): void {
    if (page.warned.has(message)) return;
    page.warned.add(message);
    console.warn(`[aparte] ${message}`, ...more);
}
