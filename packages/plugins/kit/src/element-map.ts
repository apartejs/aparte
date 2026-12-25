/** `querySelector('aparte-select')` and an event's `detail`, typed where this package is installed. */
import type { AparteSelect, AparteSelectChangeDetail } from './select/aparte-select.js';
import type { AparteOption } from './select/aparte-option.js';
import type { AparteOptgroup, AparteOptgroupToggleEventDetail } from './select/aparte-optgroup.js';
import type { AparteProgressSpinner } from './progress-spinner/aparte-progress-spinner.js';

interface KitEventMap {
    'aparte-select-change': CustomEvent<AparteSelectChangeDetail>;
    'aparte-optgroup-toggle': CustomEvent<AparteOptgroupToggleEventDetail>;
}

declare global {
    interface HTMLElementTagNameMap {
        'aparte-select': AparteSelect;
        'aparte-option': AparteOption;
        'aparte-optgroup': AparteOptgroup;
        'aparte-progress-spinner': AparteProgressSpinner;
    }
    interface HTMLElementEventMap extends KitEventMap {}
    interface DocumentEventMap extends KitEventMap {}
    interface WindowEventMap extends KitEventMap {}
}
