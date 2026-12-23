/** What a wrapper leaves on its element: the contexts of the place it is in, which a Svelte kit draws with. */
export const OUTLET = Symbol.for('aparte.svelte');

export function leaveOutlet(element: Element, contexts: Map<unknown, unknown>): void {
    (element as unknown as Record<symbol, unknown>)[OUTLET] = contexts;
}
