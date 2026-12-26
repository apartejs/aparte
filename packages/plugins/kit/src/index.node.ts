/**
 * `@aparte/kit` where there is no page: a server, a worker. The same names, so an app's one call works
 * on both sides. The classes are types here, since each extends `HTMLElement`.
 *
 * @packageDocumentation
 */
import type * as core from '@aparte/core';

export type AparteSelect = core.AparteSelect;
export type AparteOption = core.AparteOption;
export type AparteOptgroup = core.AparteOptgroup;
export type AparteProgressSpinner = core.AparteProgressSpinner;

export { optgroupElement, optionElement, progressSpinnerElement, selectElement } from './element-specs.js';
export type * from './types.js';

export { setupAparteKit } from './setup.js';
