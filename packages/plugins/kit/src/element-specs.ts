/**
 * Each of the four elements described for a framework: an `AparteElementSpec`.
 *
 * React makes a component of one (`createAparteElement(selectElement)`), and Vue and Svelte type the tag
 * from its type (`AparteVueElement<typeof selectElement>`). Written by hand, since in 1.x the elements are
 * core's and so is their manifest: `__tests__/specs-match-the-manifest.test.ts` holds the two together.
 */
import type { AparteElementAttributes, AparteElementSpec } from '@aparte/core';
import type { AparteOptgroupToggleEventDetail, AparteSelectChangeDetail } from './types.js';

/** The spec of `<aparte-optgroup>`. */
export const optgroupElement: AparteElementSpec<
    AparteElementAttributes['aparte-optgroup'],
    Record<never, never>,
    {
        /** The group was collapsed or expanded. */
        'aparte-optgroup-toggle': { name: 'optgroupToggle'; detail: AparteOptgroupToggleEventDetail };
    }
> = {
    tag: 'aparte-optgroup',
    attributes: ['label', 'collapsible', 'collapsed', 'loading'],
    properties: [],
    events: [
        ['aparte-optgroup-toggle', 'optgroupToggle'],
    ],
    initial: [],
};

/** The spec of `<aparte-option>`. */
export const optionElement: AparteElementSpec<
    AparteElementAttributes['aparte-option'],
    Record<never, never>,
    Record<never, never>
> = {
    tag: 'aparte-option',
    attributes: ['value', 'disabled', 'selected', 'data-status'],
    properties: [],
    events: [],
    initial: [],
};

/** The spec of `<aparte-progress-spinner>`. */
export const progressSpinnerElement: AparteElementSpec<
    AparteElementAttributes['aparte-progress-spinner'],
    Record<never, never>,
    Record<never, never>
> = {
    tag: 'aparte-progress-spinner',
    attributes: ['value'],
    properties: [],
    events: [],
    initial: [],
};

/** The spec of `<aparte-select>`. */
export const selectElement: AparteElementSpec<
    AparteElementAttributes['aparte-select'],
    Record<never, never>,
    {
        /** The dropdown opened. No detail. */
        'aparte-select-open': { name: 'selectOpen'; detail: null };
        /** The dropdown closed. No detail. */
        'aparte-select-close': { name: 'selectClose'; detail: null };
        /** The person chose an option; carries the new value, its label and the previous value. A value set by code (the `value` property or attribute) fires nothing, as on a native select. */
        'aparte-select-change': { name: 'selectChange'; detail: AparteSelectChangeDetail };
    }
> = {
    tag: 'aparte-select',
    attributes: ['value', 'placeholder', 'disabled', 'searchable', 'open'],
    properties: [],
    events: [
        ['aparte-select-open', 'selectOpen'],
        ['aparte-select-close', 'selectClose'],
        ['aparte-select-change', 'selectChange'],
    ],
    initial: [],
};
