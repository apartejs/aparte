// @vitest-environment jsdom
/** The two controls of the launcher's header are asked of the chat's kit: one press acts once, and they come and go with it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { mountedRoles } from '../../../kit.js';
import { byName, nothingLeft, reachable } from '../../../__tests__/role-hooks.js';
import { kit, turn } from '../../../roles/__tests__/fake-kit.js';
import type { AparteLauncher } from '../aparte-launcher.js';

const mount = (attrs: string, inside = '<div><div id="composer" role="textbox" tabindex="0"></div></div>'): AparteLauncher => {
    document.body.innerHTML = `<aparte-launcher heading="Help" ${attrs}>${inside}</aparte-launcher>`;
    return document.querySelector('aparte-launcher') as AparteLauncher;
};
let own: ReturnType<typeof aparteGlobalConfig.getKit>;
beforeEach(() => { own = aparteGlobalConfig.getKit(); });
afterEach(async () => {
    document.body.innerHTML = '';
    aparteGlobalConfig.setKit(own ?? null);
    await turn(150);
    nothingLeft();
});

describe('the launcher\'s header', () => {
    it('one press closes, one press enlarges, on the button or on what wears its mark', () => {
        const el = mount('open maximizable');
        const said = vi.fn();
        el.addEventListener('aparte-launcher-toggle', said);
        byName(el, 'button', 'Expand the chat').click();
        expect(el.maximized).toBe(true);
        el.querySelector<HTMLElement>('.aparte-launcher__maximize')!.click();
        expect(el.maximized).toBe(false);
        byName(el.querySelector('.aparte-launcher__header')!, 'button', 'Close the chat').click();
        expect(el.open).toBe(false);
        expect(said).toHaveBeenCalledTimes(3);
    });

    it('gives its places back when the card brings a header of its own, and asks for them again without it', async () => {
        const el = mount('open');
        const before = mountedRoles().live;
        el.header = false;
        expect(mountedRoles().live).toBe(before - 2);
        el.header = true;
        expect(reachable(el.querySelector('.aparte-launcher__header')!, 'button')).toHaveLength(1);
        el.remove();
        await turn(150);
        expect(mountedRoles().live).toBe(0);
        document.body.append(el);
        byName(el.querySelector('.aparte-launcher__header')!, 'button', 'Close the chat').click();
        expect(el.open).toBe(false);
    });

    it('drawn by a component, a click on it closes the chat too', () => {
        aparteGlobalConfig.setKit(kit());
        const el = mount('open');
        el.querySelector<HTMLElement>('.aparte-launcher__close [data-aparte-part="root"]')!.click();
        expect(el.open).toBe(false);
    });
});
