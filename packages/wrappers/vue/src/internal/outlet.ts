import type { ComponentInternalInstance } from 'vue';

/** What a wrapper leaves on its element: itself, the component whose contexts a Vue kit draws with. */
export const OUTLET = Symbol.for('aparte.vue');

export function leaveOutlet(element: Element, self: ComponentInternalInstance | null): void {
    (element as unknown as Record<symbol, unknown>)[OUTLET] = self;
}
