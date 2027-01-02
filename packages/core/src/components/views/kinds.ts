/**
 * The kinds of view an app has, told once for a config: every `<aparte-views>` beside a chat of that
 * config lists them, whether it is in the page already or comes later.
 */
import { aparteGlobalConfig, type AparteConfig } from '../../config/aparte-config.js';
import type { IconName } from '../../roles/contract.js';
import type { AparteMountedView } from '../../types/tools.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import type { AparteViewInit } from './open-views.js';

/** Who changed what is open: the person, the app's own code, or the agent at work. */
export type AparteViewsCause = 'person' | 'app' | 'agent';

/** A view, as what draws it is told of it. */
export interface AparteView<D = unknown> {
    readonly id: string;
    readonly type: string;
    /** What its tab says. */
    readonly title: string;
    /** What it was opened on (`open(type, { data })`), or `undefined`. */
    readonly data: D | undefined;
    /** It is on screen: its tab is the one shown, in the conversation shown, and the pane is not hidden. */
    readonly shown: boolean;
    /** The conversation it was opened in; `null` for one that has no message yet. */
    readonly conversation: string | null;
    /** Say what is new about it: its name, its icon, what it is on, a short word on its tab (`badge`; `null` takes it away). */
    update(what: AparteViewChange): void;
    /** Close it. `aparte-view-close` can keep it open. */
    close(): void;
}

/** What a view may say of itself once it is open. */
export type AparteViewChange = Omit<AparteViewInit, 'id'> & { badge?: string | null };

/** What `mount` returns: how to update and take away what it drew. */
export interface AparteViewMounted<D = unknown> extends AparteMountedView<AparteView<D>> {
    /** The person opened it: put the focus where they start. Left out, what has `autofocus` (or `data-autofocus`, for React, which writes no `autofocus`) takes it, else its tab. */
    focus?(): void;
}

/** A thing of the conversation that a kind opens on: a document, a sub-agent. */
export interface AparteViewItem {
    /** One tab for each: choosing it again goes back to it. */
    readonly id: string;
    readonly label: string;
    /** Left out, its kind's. */
    readonly icon?: IconName;
    readonly data?: unknown;
}

/** A kind of view: what the `+` lists, and what fills the box of each one opened. */
export interface AparteViewType<D = unknown> {
    /** Yours: `'terminal'`. */
    id: string;
    label: string;
    /** A name of the icon set, or an SVG of yours (`<svg…`). */
    icon?: IconName;
    /** `'Ctrl+Shift+D'`, `'Mod+K'`: shown in the list, and heard on the page. It shows the view, or hides the pane when that view is the one shown. */
    keys?: string;
    /** One tab at most: choosing it again goes back to it. */
    unique?: boolean;
    /** Left out of the `+` when `false`: a kind that opens on something, from your own code. */
    listed?: boolean;
    /** A word after its name in the list: `'+43 −15'`. */
    hint?: string;
    /**
     * What a conversation has of this kind: listed by name at the end of the `+`, under "In this
     * conversation". Asked again as the list opens, and when the agent's tools answer.
     */
    items?(conversation: string | null): readonly AparteViewItem[];
    /** The tools it goes with. When the agent runs one, its tab joins the row, marked, and what is on screen stays. */
    follows?: readonly string[];
    /**
     * The tools whose lines in the chat open it: an Open button at the end of the line, by the tool's
     * name. The function says what it opens on, from the call; `null` for a call with nothing to open.
     */
    opens?: Readonly<Record<string, (call: AparteToolCallSegment) => AparteViewInit | null | undefined>>;
    /** Fill the box. Called once for each view opened; `destroy` when it closes. */
    mount(host: HTMLElement, view: AparteView<D>): AparteViewMounted<D>;
}


type Kinds = ReadonlyMap<string, AparteViewType<never>>;
const kinds = new WeakMap<AparteConfig, Map<string, AparteViewType<never>>>();
const NONE: Kinds = new Map();
const listeners = new Set<() => void>();

/**
 * Tell of a kind of view, for the chats on `config` (the page's, when it is left out). The same `id`
 * again replaces it, and the views open on it stay as they are: a name that changed, a new `hint`.
 *
 * Returns what takes it back: its views leave the screen, and wait for a kind of that name.
 *
 * @example
 * registerView({
 *   id: 'map', label: 'Map', icon: 'globe',
 *   mount(host, view) {
 *     const map = drawMap(host, view.data);
 *     return { update: (next) => map.go(next.data), destroy: () => map.remove() };
 *   },
 * });
 */
export function registerView<D = unknown>(type: AparteViewType<D>, config: AparteConfig = aparteGlobalConfig): () => void {
    const mine = type as unknown as AparteViewType<never>;
    let all = kinds.get(config);
    if (!all) kinds.set(config, (all = new Map()));
    all.set(type.id, mine);
    tell();
    return () => {
        if (all.get(type.id) !== mine) return;
        all.delete(type.id);
        tell();
    };
}

/** The kinds of one config. */
export const kindsOf = (config: AparteConfig): Kinds => kinds.get(config) ?? NONE;

/** Told when a kind comes, changes or goes, on any config. */
export function onKinds(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

const tell = (): void => { for (const listener of [...listeners]) listener(); };
