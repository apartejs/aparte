/**
 * `@aparte/kit` where there is no page: a server, a worker. The same names, so an app's one call works
 * on both sides. The classes are types here, since each extends `HTMLElement`.
 *
 * @packageDocumentation
 */
import type * as core from '@aparte/core';
import type { AparteConfig } from '@aparte/core';

export type AparteSelect = core.AparteSelect;
export type AparteOption = core.AparteOption;
export type AparteOptgroup = core.AparteOptgroup;
export type AparteProgressSpinner = core.AparteProgressSpinner;

export { optgroupElement, optionElement, progressSpinnerElement, selectElement } from './element-specs.js';
export type * from './types.js';

/** Nothing to do, here as on the page of a 1.x. */
export function setupAparteKit(_config?: AparteConfig): () => void {
    return () => undefined;
}
