/**
 * Three buttons of a diff say more than one word, so the plugin draws them: a file's header holds
 * its path, an action of a hunk is named with its lines, a fold counts what it hides. They wear
 * what the buttons around them wear, and follow a kit set later with the focus where it was.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import { FORTY, mount } from './harness.js';

afterEach(() => {
    document.body.replaceChildren();
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
});

const PLACES = ['aparte-diff-file__toggle', 'aparte-diff-hunk__action', 'aparte-diff-fold__show'];

describe.each(PLACES)('%s', (own) => {
    it('wears our kit as it always has, and any kit set later', () => {
        const el = mount(FORTY);
        el.hunkActions = [{ id: 'revert', label: 'Revert' }];
        const here = (): HTMLElement => el.querySelector<HTMLElement>(`.${own}`)!;
        expect([...here().classList]).toEqual(expect.arrayContaining(['aparte-btn', 'aparte-btn--ghost', 'aparte-btn--sm', own]));
        here().focus();
        for (const [kit, worn] of [[null, 'aparte-n-btn aparte-n-btn--quiet aparte-n-btn--sm'], [libraryKit(), 'aparte-n-btn'], [libraryKit({ button: { root: 'lib' } }), 'lib'], [aparteKit, 'aparte-btn']] as const) {
            aparteGlobalConfig.setKit(kit);
            expect([...here().classList]).toEqual(expect.arrayContaining([...worn.split(' '), own]));
            expect(here().className.match(/(^|\s)(aparte-btn|aparte-n-btn|lib)(?=\s|$)/g)).toHaveLength(1);
            expect(document.activeElement).toBe(here());
        }
    });
});
