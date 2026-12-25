/**
 * Per-instance config resolution (Phase 2, step 1 — the seam only).
 *
 * `aparteGlobalConfig` is a page-wide singleton: one config for the whole page. That makes
 * two independent chats on one page impossible (changing the model of one
 * changes the other) and couples every component to global state.
 *
 * This module adds an OPTIONAL instance boundary without touching behaviour:
 * a host element can carry its own {@link AparteConfig} instance, and any
 * component resolves "its" config by walking up to the nearest such host —
 * falling back to the global singleton when there is none. Until a caller
 * attaches an instance config, `resolveConfig` always returns the global, so
 * single-chat apps are unaffected.
 *
 * Step 2 migrates the ~23 component read-sites from `aparteGlobalConfig.x()` to
 * `resolveConfig(this).x()`. This step just ships the mechanism + tests.
 */

import { aparteGlobalConfig, AparteConfig } from './aparte-config.js';
import { APARTE_HOST_ATTR, CONFIG_SLOT, configNear } from './config-slot.js';
import { cssEscape } from '../utils/css-escape.js';

export { APARTE_HOST_ATTR };


interface ConfigHost {
    [CONFIG_SLOT]?: AparteConfig;
}

/**
 * Implemented by an element that REGISTERS something on its config rather than
 * only reading from it — an elicitation presenter, a renderer, a listener keyed
 * on the config object.
 *
 * Reading is safe without this hook: `resolveConfig(this)` at every use site
 * always sees the current boundary. WRITING is not. A write happens once, into
 * whichever config was resolvable at that moment — and under all four wrappers
 * that moment is *before* the boundary exists, because `AparteChatHost.bind()`
 * runs from a post-mount hook. So the write lands on the global singleton and
 * the instance config never gets it.
 *
 * That is not hypothetical: `<aparte-elicitation>` registered its presenter at
 * connect, so under every wrapper `requestUserInput()` found no presenter on the
 * instance config and answered the model `cancel` — the model was told the user
 * refused while the user was shown nothing at all.
 *
 * Implement this and re-do the registration: move it off `previous`, put it on
 * `next`. Both {@link attachConfig} and {@link detachConfig} call it, so the same
 * method handles teardown, which is where the mirror-image leak lived.
 */
export interface AparteConfigAware {
    aparteConfigChanged(next: AparteConfig, previous: AparteConfig): void;
}

/**
 * Tell everything already inside `root` that its resolution just changed.
 *
 * A depth-first sweep rather than an event: an event dispatched on the boundary
 * does not reach descendants (events bubble up, not down), and one dispatched on
 * every descendant would be the same sweep with more ceremony. `root` itself is
 * included — a boundary element may also be a registrant.
 */
function notifyConfigChanged(root: HTMLElement, next: AparteConfig, previous: AparteConfig): void {
    if (next === previous) return;
    const call = (el: HTMLElement): void => {
        const hook = (el as Partial<AparteConfigAware>).aparteConfigChanged;
        if (typeof hook === 'function') hook.call(el, next, previous);
    };
    call(root);
    for (const el of root.querySelectorAll<HTMLElement>('*')) call(el);
}

/**
 * Attach an instance config to `el`, making it a resolution boundary: every
 * component inside `el` resolves to `config` instead of the global singleton.
 * Idempotent; pass the same element to replace its config.
 *
 * Anything already mounted inside `el` that implements {@link AparteConfigAware}
 * is told, because attaching a boundary silently rewrites what those children
 * resolve to and a registration they already made is now on the wrong object.
 */
export function attachConfig(el: HTMLElement, config: AparteConfig): void {
    bind(el, config, (el as unknown as ConfigHost)[CONFIG_SLOT] ?? resolveConfig(el.parentElement));
}
function bind(el: HTMLElement, config: AparteConfig, previous: AparteConfig): void {
    (el as unknown as ConfigHost)[CONFIG_SLOT] = config;
    el.setAttribute(APARTE_HOST_ATTR, '');
    notifyConfigChanged(el, config, previous);
}

/**
 * For a chat whose elements are a 1.x's: they look for their settings on the chat, then in the page
 * config of their own version. Ours is left on the chat, and they are told they read theirs before.
 */
export function lendTo(chat: HTMLElement, config: AparteConfig): void {
    bind(chat, config, theirPageConfig() ?? config);
}

/** The config attached to `el` itself, and to nothing above it. */
export const configOn = (el: Element): AparteConfig | undefined => (el as unknown as ConfigHost)[CONFIG_SLOT];

/**
 * Remove the instance-config boundary from `el` (e.g. in `disconnectedCallback`).
 * Components under `el` fall back to the next boundary up, or the global.
 *
 * Registrants are told BEFORE they would silently re-resolve elsewhere, which is
 * the half that leaked: a wrapper's `unbind()` detaches the boundary before the
 * framework removes the DOM, so by the time `disconnectedCallback` ran, the
 * element's own `resolveConfig(this)` already returned the global — its
 * "am I still the registered one?" guard compared against the wrong config, found
 * no match, and left the instance config holding a removed element for good.
 */
export function detachConfig(el: HTMLElement): void {
    const previous = (el as unknown as ConfigHost)[CONFIG_SLOT];
    delete (el as unknown as ConfigHost)[CONFIG_SLOT];
    el.removeAttribute(APARTE_HOST_ATTR);
    if (previous) notifyConfigChanged(el, resolveConfig(el.parentElement), previous);
}

/**
 * Resolve the config governing `el`: the nearest ancestor boundary's instance
 * config (including `el` itself), or {@link aparteGlobalConfig} when none is
 * present. Cheap — a single `closest()`.
 *
 * DO NOT cache this at `connectedCallback`. An earlier version of this comment
 * advised exactly that, and two elements followed it into a real bug: a framework
 * wrapper calls `AparteChatHost.bind()` — which is what runs `attachConfig` — from
 * its POST-mount hook (React `useEffect`, Vue `onMounted`, Svelte `onMount`,
 * Angular `ngAfterViewInit`), so children mounted in the same commit connect
 * BEFORE the boundary exists. A connect-time cache therefore freezes the global
 * config forever, and the `config` prop every wrapper advertises silently does
 * nothing for that element.
 *
 * Resolve it live, in a getter. `closest()` on a shallow tree is not a cost worth
 * a correctness bug — `aparte-chat-bubble` has done it that way from the start, and
 * it is the one element that was never affected.
 *
 * That advice covers READERS, and it is not enough on its own. An element that
 * WRITES to its config — registering a presenter, a renderer, a keyed listener —
 * cannot fix the ordering by resolving live, because the write already happened.
 * Those implement {@link AparteConfigAware} and re-register when told. The
 * reader/writer distinction is the one this file missed the first time round: the
 * sweep that applied the advice above fixed every reader and left both writers
 * broken.
 */
export function resolveConfig(el: Element | null | undefined): AparteConfig {
    return (configNear(el) as AparteConfig | undefined) ?? pageConfigFor(el);
}

/** The page's config of a 1.x, when one is here too. */
const theirPageConfig = (): AparteConfig | undefined => (globalThis as unknown as Record<symbol, AparteConfig | undefined>)[Symbol.for('aparte.globalConfig.1')];
/** The clients started on the page, every version's in one list: `client/chat-parts.ts` fills it. */
const STARTED = Symbol.for('aparte.clients');
interface Started { config: AparteConfig; page: boolean; scope?: string; given?: true }

/**
 * The page's config, for a chat that was given none: ours, unless the client that answers it came with
 * another version of aparté, which keeps a page config of its own. A chat is drawn with the settings of
 * whoever drives it, or its replies lose their Markdown and nobody is shown a question.
 */
function pageConfigFor(el: Element | null | undefined): AparteConfig {
    const theirs = theirPageConfig();
    if (!theirs) return aparteGlobalConfig;
    let driven = false;
    for (const client of (globalThis as { [STARTED]?: Iterable<Started> })[STARTED] ?? []) {
        // A session given to a chat says so in the same list. It asks this very function for its config.
        if (client.given || !client.page || (client.scope !== undefined && !el?.closest(`[id="${cssEscape(client.scope)}"]`))) continue;
        if (client.config === aparteGlobalConfig) return aparteGlobalConfig;
        driven ||= client.config === theirs;
    }
    return driven ? theirs : aparteGlobalConfig;
}

/** The page config a chat was last drawn with, when it was not ours. */
const drawnWith = new WeakMap<Element, AparteConfig>();

/** The client that answers `chat` changed version since it was drawn: what is in the chat reads other settings, and is told so. */
export function followDriver(chat: HTMLElement): void {
    if (configNear(chat)) return;
    const next = pageConfigFor(chat);
    const previous = drawnWith.get(chat) ?? aparteGlobalConfig;
    if (next === previous) return;
    drawnWith.set(chat, next);
    notifyConfigChanged(chat, next, previous);
}

// ─── Render context ──────────────────────────────────────────────────────────
// Segment/tool renderers are plain functions — `render(segment)` receives no
// element to resolve from. Instead, the component invoking them (e.g. the
// bubble) wraps the call in `runWithConfig(resolveConfig(this), …)`, and the
// renderer reads `contextConfig()`. Synchronous only: async continuations must
// capture the config BEFORE awaiting (`const cfg = contextConfig()` at the top).

let _renderConfig: AparteConfig | null = null;

/** Run `fn` with `config` as the ambient render config (restored after). */
export function runWithConfig<T>(config: AparteConfig, fn: () => T): T {
    const prev = _renderConfig;
    _renderConfig = config;
    try {
        return fn();
    } finally {
        _renderConfig = prev;
    }
}

/**
 * The ambient render config set by {@link runWithConfig}, else the config
 * resolved from `el` (when provided), else the global singleton. Capture it
 * synchronously at the top of a renderer — never after an `await`.
 */
export function contextConfig(el?: Element | null): AparteConfig {
    return _renderConfig ?? resolveConfig(el);
}
