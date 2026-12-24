/**
 * What the root defines: every element of core. A class file defines nothing on import, so a
 * bundler may drop the ones an app does not name; the root calls this.
 */
import { defineOption } from './primitives/select/aparte-option.js';
import { defineOptgroup } from './primitives/select/aparte-optgroup.js';
import { defineSelect } from './primitives/select/aparte-select.js';
import { defineProgressSpinner } from './primitives/progress-spinner/aparte-progress-spinner.js';
import { defineAllElements } from './elements.js';

/** In the order a page has always seen: a select finds its options upgraded. */
export function defineAll(): void {
    defineOption();
    defineOptgroup();
    defineSelect();
    defineProgressSpinner();
    defineAllElements();
}
