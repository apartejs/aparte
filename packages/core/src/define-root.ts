/**
 * What the root defines: the chat. A class file defines nothing on import, so a bundler may drop
 * the elements an app does not name; the root calls this. What goes around a chat is `/all`'s.
 */
import { defineOption } from './primitives/select/aparte-option.js';
import { defineOptgroup } from './primitives/select/aparte-optgroup.js';
import { defineSelect } from './primitives/select/aparte-select.js';
import { defineProgressSpinner } from './primitives/progress-spinner/aparte-progress-spinner.js';
import { defineChatElements } from './elements.js';

/** In the order a page has always seen: a select finds its options upgraded. */
export function defineRoot(): void {
    defineOption();
    defineOptgroup();
    defineSelect();
    defineProgressSpinner();
    defineChatElements();
}
