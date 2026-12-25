// @vitest-environment jsdom
/**
 * Among radios an arrow chooses as it moves, so it is not asking to write: "Other…" opens its field,
 * and the focus stays in the group until a click or Space says so (WCAG 3.2.2). A browser sends a
 * `click` with that arrow, which is why the key decides and not the click.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig } from '../../config/index.js';
import { aparteKit } from '../../roles/aparte-kit.js';
import type { AparteKit } from '../../roles/index.js';
import { byName, reachable } from '../../__tests__/role-hooks.js';
import { buildElicitationPanel } from '../panel.js';
import type { AparteElicitationSchema } from '../types.js';

afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.setKit(aparteKit); });

const DAYS = [{ value: 'mo', label: 'Monday' }, { value: 'tu', label: 'Tuesday' }];
const open = (schema: AparteElicitationSchema): HTMLElement => {
    const built = buildElicitationPanel('Which day?', schema, vi.fn());
    document.body.append(built.el);
    built.focus();
    return built.el;
};
const key = (type: 'keydown' | 'keyup', name: string): void => { document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true })); };
/** What a browser does with an arrow in a group of radios: the key, the next one focused and clicked, the key up. */
const arrowOnto = (radio: HTMLElement): void => { key('keydown', 'ArrowDown'); radio.focus(); radio.click(); key('keyup', 'ArrowDown'); };
const field = (panel: HTMLElement): HTMLElement | undefined => reachable(panel, 'textbox')[0];

describe.each<[string, AparteKit | null]>([['with aparté\'s look', aparteKit], ['with no kit', null]])('%s', (_, kit) => {
    it('an arrow onto "Other…" opens the field and leaves the focus on it; a click then writes', () => {
        aparteGlobalConfig.setKit(kit);
        const panel = open({ type: 'enum', options: DAYS, default: 'tu' });
        const other = byName<HTMLInputElement>(panel, 'radio', 'Other…');
        expect(document.activeElement, 'opened on the answer already chosen').toBe(byName(panel, 'radio', 'Tuesday'));
        arrowOnto(other);
        expect(other.checked).toBe(true);
        expect(field(panel)).toBeDefined();
        expect(document.activeElement).toBe(other);
        arrowOnto(byName(panel, 'radio', 'Monday'));
        expect(field(panel), 'gone with the choice').toBeUndefined();
        other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        other.click();
        expect(document.activeElement).toBe(field(panel));
    });

    it('ticking another day beside "Other…" does not send the focus back to the field', () => {
        aparteGlobalConfig.setKit(kit);
        const panel = open({ type: 'enum', options: DAYS, multiple: true });
        byName(panel, 'checkbox', 'Other…').click();
        expect(document.activeElement).toBe(field(panel));
        const monday = byName<HTMLInputElement>(panel, 'checkbox', 'Monday');
        monday.focus();
        monday.click();
        expect(monday.checked).toBe(true);
        expect(document.activeElement).toBe(monday);
    });
});
