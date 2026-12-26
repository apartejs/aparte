/**
 * `@aparte/kit/browser`: the page's entry by its name, for the tests of an app. They run on Node, which
 * gives the entry without elements, and an alias stops at the app's own files: this one names core's
 * `/browser` by itself. A page has no use for it: `index.ts` is the same, and imports core as an app does.
 *
 * @packageDocumentation
 */
import * as core from '@aparte/core/browser';

// As in `index.ts`: named again, so that core's notice does not follow.
/** `<aparte-select>`: a list to choose from, with groups and a search field. */
export const AparteSelect: typeof core.AparteSelect = core.AparteSelect;
export type AparteSelect = core.AparteSelect;
/** `<aparte-option>`: a choice of an `<aparte-select>`. */
export const AparteOption: typeof core.AparteOption = core.AparteOption;
export type AparteOption = core.AparteOption;
/** `<aparte-optgroup>`: a named group of choices. */
export const AparteOptgroup: typeof core.AparteOptgroup = core.AparteOptgroup;
export type AparteOptgroup = core.AparteOptgroup;
/** `<aparte-progress-spinner>`: a ring that waits, or fills. */
export const AparteProgressSpinner: typeof core.AparteProgressSpinner = core.AparteProgressSpinner;
export type AparteProgressSpinner = core.AparteProgressSpinner;

export { optgroupElement, optionElement, progressSpinnerElement, selectElement } from './element-specs.js';
export type * from './types.js';

export { setupAparteKit } from './setup.js';
