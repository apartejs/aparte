/**
 * The hand every test of a part drawn by a role holds on with: a part by what it is and what it says, whoever drew it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig } from '../config/aparte-config.js';
import { aparteKit } from '../../../../packages/plugins/kit/src/kit.js';
import { mountButton, mountField, releaseRoles } from '../roles/index.js';
import { byName, lines, nameOf, nothingLeft, reachable, write } from './role-hooks.js';

let page: HTMLElement;
beforeEach(() => { page = document.body.appendChild(document.createElement('main')); });
/** Gone from the page, and it says so, as an element does in its `disconnectedCallback`. */
const goes = async (el: Element): Promise<void> => { el.remove(); releaseRoles(el); await Promise.resolve(); };
afterEach(async () => { await goes(page); aparteGlobalConfig.setKit(aparteKit); });
const box = (): HTMLElement => page.appendChild(document.createElement('span'));

describe('a part, by its role and its name', () => {
    it.each([
        ['the browser\'s button', () => { aparteGlobalConfig.setKit(null); mountButton(box(), { label: 'Retry', icon: 'retry', onAct() {} }, { owner: page }); }],
        ['our kit\'s, an icon alone', () => { mountButton(box(), { label: 'Retry', icon: 'retry', iconOnly: true, onAct() {} }, { owner: page }); }],
        ['a component\'s, which is no <button>', () => { box().innerHTML = '<div role="button" tabindex="0"><i aria-hidden="true">↻</i> Retry</div>'; }],
    ])('is found by the same call: %s', (_who, draw) => {
        draw();
        expect(nameOf(byName(page, 'button', 'Retry'))).toBe('Retry');
        expect(byName(page, 'button', /^ret/i)).toBe(byName(page, 'button', 'Retry'));
    });

    it('does not count the number that presses it, nor what a screen reader is not told', () => {
        mountButton(box(), { label: 'Allow', keys: '1', onAct() {} }, { owner: page });
        expect(reachable(page, 'button').map(nameOf)).toEqual(['Allow']);
    });

    it('is read piece by piece: what it is called, the word beside it, its second line', () => {
        mountButton(box(), { label: 'Always', badge: 'Suggested', description: 'git status', keys: '2', onAct() {} }, { owner: page });
        expect(lines(byName(page, 'button', 'Always Suggested'))).toEqual(['Always', 'Suggested', 'git status']);
    });

    it('takes the name another element gives it, then its own label', () => {
        page.innerHTML = '<b id="who">The reply</b><button aria-labelledby="who what"></button><b id="what">to copy</b><label>Title <input></label><button aria-label="Close">×</button>';
        expect(reachable(page, 'button').map(nameOf)).toEqual(['The reply to copy', 'Close']);
        expect(nameOf(byName(page, 'textbox', 'Title'))).toBe('Title');
    });

    it('leaves out what nobody can reach', () => {
        page.innerHTML = '<button hidden>a</button><div style="display: none"><button>a</button></div><div inert><button>b</button></div><div aria-hidden="true"><button>c</button></div><button>d</button><a role="button" href="#">e</a>';
        expect(reachable(page, 'button').map(nameOf)).toEqual(['d', 'e']);
    });

    it('says which names it saw when none is that one, and when two are', () => {
        page.innerHTML = '<button>Copy</button><button>Copy</button><button>Retry</button>';
        expect(() => byName(page, 'button', 'Delete')).toThrow('no button named Delete. Here: "Copy", "Copy", "Retry"');
        expect(() => byName(page, 'button', 'Copy')).toThrow('2 buttons named Copy. Here: "Copy", "Copy", "Retry"');
        expect(() => byName(box(), 'menuitem', 'Copy')).toThrow('no menuitem named Copy. Here: none');
    });
});

it('writes in a field as a person does: what was typed outlives the next ask', () => {
    let said = '';
    const ask = (label: string) => ({ label, value: said, onValue: (value: string) => { said = value; } });
    const field = mountField(box(), ask('Name'), { owner: page });
    write(byName(page, 'textbox', 'Name'), 'Ada');
    expect(said).toBe('Ada');
    field.update(ask('Your name'));
    expect((byName(page, 'textbox', 'Your name') as HTMLElement as HTMLInputElement).value).toBe('Ada');
});

it('says what a part left behind when its box went without it', async () => {
    const left = box();
    mountButton(left, { label: 'Close', onAct() {} }, { owner: page });
    nothingLeft();
    left.remove();
    expect(() => nothingLeft()).toThrow('left without its box: button');
    await goes(page);
    nothingLeft();
});
