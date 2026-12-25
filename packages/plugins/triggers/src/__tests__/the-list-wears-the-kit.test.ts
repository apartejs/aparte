/**
 * The list "/" opens stays the plugin's own to draw, since the focus never leaves the message box.
 * It wears what the menus around it wear: our kit's, the plain drawing with no kit, or the classes
 * an app's library gives.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig, type AparteKit } from '@aparte/core';
import '../aparte-triggers.js';
import type { AparteTriggers } from '../aparte-triggers.js';
import type { AparteTrigger, AparteTriggerItem } from '../types.js';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';

afterEach(() => {
    document.body.replaceChildren();
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
});

const ITEMS: AparteTriggerItem[] = [
    { id: 'compact', label: 'Compact', description: 'Shorten it', group: 'Chat', badge: 'New' },
    { id: 'model', label: 'Model', group: 'Chat', children: [{ id: 'a', label: 'A' }] },
];

/** The list open on "/": its class, and the classes of each piece in it. */
async function opened(kit: AparteKit | null, items: AparteTrigger['items'] = ITEMS): Promise<{ list: HTMLElement; of(selector: string): string }> {
    aparteGlobalConfig.setKit(kit);
    const composer = document.createElement('aparte-composer');
    composer.innerHTML = '<aparte-triggers></aparte-triggers><aparte-composer-input></aparte-composer-input>';
    document.body.append(composer);
    const element = composer.querySelector('aparte-triggers') as AparteTriggers;
    element.triggers = [{ char: '/', at: 'message', debounce: 0, items }];
    const editor = composer.querySelector<HTMLElement>('.aparte-ci-editor')!;
    editor.textContent = '/';
    const range = document.createRange();
    range.setStart(editor.firstChild!, 1);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const list = element.querySelector<HTMLElement>('[role="listbox"]')!;
    return { list, of: (selector) => list.querySelector(selector)!.className };
}
const PIECES: Record<string, string> = {
    item: '[role="option"]', body: '[role="option"] > span:has(> span)', description: '[role="option"] > span > span', group: '[role="presentation"]', chevron: '[aria-haspopup] > span:last-child', badge: '[role="option"] > span + span',
};

describe('the list of commands', () => {
    it.each([
        ['our kit, as it always has', aparteKit, { panel: 'aparte-menu', item: 'aparte-menu__item', body: 'aparte-menu__body', description: 'aparte-menu__description', group: 'aparte-menu__label', chevron: 'aparte-menu__chevron', badge: 'aparte-badge aparte-badge--sm aparte-menu__badge' }],
        ['the plain drawing with no kit', null, { panel: 'aparte-n-menu', item: 'aparte-n-item', body: 'aparte-n-body', description: 'aparte-n-note', group: 'aparte-n-group', chevron: 'aparte-n-chevron', badge: 'aparte-n-badge' }],
        ['the classes of a library', libraryKit({ menu: { panel: 'lib-menu', item: 'lib-item', body: 'lib-body', description: 'lib-note', group: 'lib-group', chevron: 'lib-chevron', badge: 'lib-badge' } }), { panel: 'lib-menu', item: 'lib-item', body: 'lib-body', description: 'lib-note', group: 'lib-group', chevron: 'lib-chevron', badge: 'lib-badge' }],
    ] as const)('wears %s', async (_name, kit, wanted) => {
        const { list, of } = await opened(kit);
        const { panel, ...pieces } = wanted;
        expect(list.className).toBe(panel);
        for (const [piece, worn] of Object.entries(pieces)) expect(of(PIECES[piece]!), piece).toBe(worn);
        // The row the keyboard is on says so, whoever draws it.
        expect(list.querySelector('[aria-selected="true"]')!.textContent).toContain('Compact');
        expect(list.querySelector(PIECES['badge']!)!.textContent).toBe('New');
    });

    it('says that a list is on its way in the voice of the kit in place', async () => {
        for (const [kit, worn] of [[aparteKit, 'aparte-menu__status'], [null, 'aparte-n-note']] as const) {
            const { of } = await opened(kit, () => new Promise(() => {}));
            expect(of('[role="status"]')).toBe(worn);
            document.body.replaceChildren();
        }
    });
});
