/**
 * `@aparte/kit` where there is no page: a server, a worker.
 *
 * The same names, so that an app's one call works on both sides: `setupAparteKit()` does nothing
 * there, the page calls it again, and the classes are types, since each extends `HTMLElement`.
 *
 * @packageDocumentation
 */
import './element-map.js';
import type { AparteConfig } from '@aparte/core';

export { aparteKit } from './kit.js';
export type { AparteSelect, AparteOption, AparteOptgroup, AparteSelectChangeDetail, AparteOptgroupToggleEventDetail } from './select/index.js';
export type { AparteProgressSpinner } from './progress-spinner/index.js';
export { selectElement, optionElement, optgroupElement, progressSpinnerElement } from './generated/element-specs.js';
export type { AparteSelectAttributes, AparteOptionAttributes, AparteOptgroupAttributes, AparteProgressSpinnerAttributes } from './generated/element-attributes.js';

let said = false;

/** Nothing to do without a page. A `customElements` here is a test runner's: it runs on Node, so it took this file. */
export function setupAparteKit(_config?: AparteConfig): () => void {
    if (!said && typeof customElements !== 'undefined') {
        said = true;
        console.warn("[aparte] setupAparteKit() did nothing: a test runner takes the server's file. Alias '@aparte/kit' to '@aparte/kit/browser' in its config.");
    }
    return () => undefined;
}
