import type { Injector } from '@angular/core';

/** What a component or a directive leaves on its element: the injector an Angular kit draws with (`@aparte/angular/kit`). */
const OUTLET = Symbol.for('aparte.angular');

export function leaveOutlet(element: Element, injector: Injector): void {
    (element as unknown as Record<symbol, unknown>)[OUTLET] = injector;
}
