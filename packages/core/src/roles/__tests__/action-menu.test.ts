// @vitest-environment jsdom
/**
 * The menu of a row's action comes with `actionMenu()`: a chat whose actions have none does not
 * carry a menu. In TypeScript forgetting it does not compile (`pnpm typecheck:tests` reads the end of this file); in
 * JavaScript the button still acts, and the console says what to write.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import type { AparteAction } from '../../config/action-provider.js';
import { actionMenu, mountActions, type ActionItemAsk } from '../index.js';
import { page } from '../page.js';

let row: HTMLElement;
beforeEach(() => {
    document.body.innerHTML = '<div data-aparte-chat><div></div></div>';
    row = document.querySelector('div > div')!;
    aparteGlobalConfig.setKit(null);
    page.warned.clear();
    page.panel = null; // as in a page where nobody called it
});
const ask = (menu: unknown, onAct: (id: string) => void) => ({ label: 'R', items: [{ id: 'm', label: 'More', menu: menu as never }], onAct });
const button = (): HTMLButtonElement => row.querySelector('button')!;

it('through actionMenu(), the button opens it and the row does not act', () => {
    const [row1, picked] = [vi.fn(), vi.fn()];
    mountActions(row, ask(actionMenu({ entries: [{ id: 'a', label: 'A' }], onAct: picked }), row1), { owner: row });
    expect(button().getAttribute('aria-haspopup')).toBe('menu');
    button().click();
    expect(button().getAttribute('aria-expanded')).toBe('true');
    row.querySelector<HTMLElement>('[role="menuitem"]')!.click();
    expect(picked).toHaveBeenCalledWith('a');
    expect(row1).not.toHaveBeenCalled();
});

it('written plain in JavaScript, the button acts, promises no menu, and it is said once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const acted = vi.fn();
    const handle = mountActions(row, ask({ entries: [], onAct() {} }, acted), { owner: row });
    handle.update(ask({ entries: [{ id: 'a', label: 'A' }], onAct() {} }, acted));
    expect(button().hasAttribute('aria-haspopup')).toBe(false);
    button().click();
    expect(acted).toHaveBeenCalledWith('m');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('actionMenu({');
    warn.mockRestore();
});

it('a plain object is not a menu, in an action nor in a row (types)', () => {
    const good: AparteAction = {
        id: 'a', label: 'A', icon: 'copy', zones: ['bubble'],
        menu: actionMenu({ entries: ({ messageId }) => [{ id: messageId, label: messageId }], onAct: (id, context) => { id.trim(); context.rect()?.top.toFixed(); } }),
    };
    const item: ActionItemAsk = { id: 'a', label: 'A', menu: actionMenu({ entries: null, onAct() {} }) };
    // @ts-expect-error -- the menu was not made by actionMenu()
    const bad: AparteAction = { id: 'a', label: 'A', icon: 'copy', zones: ['bubble'], menu: { entries: () => [], onAct() {} } };
    // @ts-expect-error -- the same for a row's item
    const badItem: ActionItemAsk = { id: 'a', label: 'A', menu: { entries: null, onAct() {} } };
    expect([good, item, bad, badItem].every((one) => one.menu)).toBe(true);
});
