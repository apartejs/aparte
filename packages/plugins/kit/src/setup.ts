import { aparteGlobalConfig, type AparteConfig } from '@aparte/core/headless';
import { aparteKit } from './kit.js';
import { defineOption } from './select/aparte-option.js';
import { defineOptgroup } from './select/aparte-optgroup.js';
import { defineSelect } from './select/aparte-select.js';
import { defineProgressSpinner } from './progress-spinner/aparte-progress-spinner.js';

/**
 * Give aparté's look to the chats of the page, or to one chat by its config. Call it once, where the
 * app sets the chat up; a chat already on the page is drawn again.
 *
 * It defines `<aparte-select>`, its option and its group, and `<aparte-progress-spinner>`, and sets
 * the kit of `config`. The stylesheet is yours to import: `@aparte/kit/styles.css`.
 *
 * @param config The page's settings unless you say otherwise.
 * @returns A function that gives the config back the kit it had.
 */
export function setupAparteKit(config: AparteConfig = aparteGlobalConfig): () => void {
    // The options first: a select finds them upgraded.
    defineOption();
    defineOptgroup();
    defineSelect();
    defineProgressSpinner();
    const before = config.getKit();
    config.setKit(aparteKit);
    return () => { if (config.getKit() === aparteKit) config.setKit(before); };
}
