/**
 * @aparte/kit — aparté's own look, in two lines:
 *
 *     import '@aparte/kit/styles.css';
 *     setupAparteKit();
 *
 * The sheet draws the chat; `setupAparteKit()` gives its classes to the buttons, menus, dialogs and
 * fields the chat asks a kit for, and defines the searchable list. Importing this module does neither.
 *
 * It imports no sheet, on purpose. A bundler in development writes a sheet where the module that
 * imports it is run, which is after the page has loaded core's: the kit's rules would then come last,
 * and win where the chat dresses a button of its own (the header's button came back beside an open
 * sidebar). One file, loaded by name, has one order.
 *
 * @packageDocumentation
 */
import './element-map.js';

export { setupAparteKit } from './setup.js';
export { aparteKit } from './kit.js';
export { AparteSelect, AparteOption, AparteOptgroup, type AparteSelectChangeDetail, type AparteOptgroupToggleEventDetail } from './select/index.js';
export { AparteProgressSpinner } from './progress-spinner/index.js';

// Each element described for a framework: `createAparteElement(selectElement)` in React,
// `AparteVueElement<typeof selectElement>` and `AparteSvelteElement<typeof selectElement>` in Vue and
// Svelte. Data only, generated from the manifest: it defines nothing.
export { selectElement, optionElement, optgroupElement, progressSpinnerElement } from './generated/element-specs.js';
export type { AparteSelectAttributes, AparteOptionAttributes, AparteOptgroupAttributes, AparteProgressSpinnerAttributes } from './generated/element-attributes.js';
