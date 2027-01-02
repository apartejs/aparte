/**
 * A panel in a tab beside the chat (`<aparte-views>`): the tab is a region of its name already, so the
 * panel is not a second one. Anywhere else it is the region.
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../panel.js';

afterEach(() => { document.body.replaceChildren(); });

describe('an artifact panel in a tab beside the chat', () => {
    it('leaves the landmark to the tab, and keeps its name', () => {
        document.body.innerHTML = '<aparte-views><div role="region"><aparte-artifact-panel label="Notes"></aparte-artifact-panel></div></aparte-views><aparte-artifact-panel label="Notes"></aparte-artifact-panel>';
        const [inTab, alone] = document.querySelectorAll('aparte-artifact-panel');
        expect(inTab!.getAttribute('role')).toBe('group');
        expect(inTab!.getAttribute('aria-label')).toBe('Notes');
        expect(alone!.getAttribute('role')).toBe('region');
    });
});
