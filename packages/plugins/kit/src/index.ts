/**
 * `@aparte/kit` in 1.x: the lines of 2.0, to write today.
 *
 * In 2.0 aparté's look is a package of its own, and an app says it wants it: this sheet in place of
 * core's, and one call. In 1.x core still draws that look and defines every element, so the sheet is
 * core's, the call does nothing, and the names below are core's own.
 *
 * @packageDocumentation
 */
import * as core from '@aparte/core';
import type { AparteConfig } from '@aparte/core';

// Named again rather than re-exported: core marks these four deprecated, and a plain re-export would
// strike through the name that replaces them.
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

/**
 * Give aparté's look to the chats of the page, or to one chat by its config. In 1.x every chat has it
 * already and this does nothing: write it once, where the chat is set up, and 2.0 finds it there.
 *
 * @returns A function that takes the look back, in 2.0. It does nothing here.
 */
export function setupAparteKit(_config?: AparteConfig): () => void {
    return () => undefined;
}
