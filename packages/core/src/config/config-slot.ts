/** Where an element, or what stands for one, holds the config of the chat it bounds. `Symbol.for`: two copies of core on a page agree. */
export const CONFIG_SLOT: unique symbol = Symbol.for('aparte.instanceConfig') as never;

/** Marks an element as an instance-config boundary (used by `closest()`). */
export const APARTE_HOST_ATTR = 'data-aparte-host';

/** What this walk reads of an element, or of what stands for one. */
interface Holder { closest?(selector: string): object | null; readonly parentElement?: unknown }

/** The config the chat `el` is in was given, if it was given one. `resolveConfig` says what the page's is otherwise. */
export function configNear(el: unknown): object | undefined {
    type Host = Holder & { [CONFIG_SLOT]?: object };
    const selector = `[${APARTE_HOST_ATTR}]`;
    let host = (el as Host | null | undefined)?.closest?.(selector) as Host | null | undefined;
    // Only `attachConfig` fills the slot. An element that merely WEARS the attribute (a
    // `<div data-aparte-host>` in a reply, a server-rendered host a wrapper has not bound
    // yet) is not a boundary: walking past it keeps what is inside it on the chat's config
    // rather than the page's.
    while (host && !host[CONFIG_SLOT]) host = (host.parentElement as Host | null | undefined)?.closest?.(selector) as Host | null | undefined;
    return host?.[CONFIG_SLOT];
}
