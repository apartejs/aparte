// @vitest-environment jsdom
/**
 * A press on the tab of a question goes on into it, whatever pressed and whoever drew the tab; an
 * arrow stays among the tabs. A finger's click comes a moment after it is up, and some libraries
 * change tab as the pointer goes down: neither may leave the focus on the tab, nor give it first
 * to the question that is leaving, which on a phone opens the keyboard for nothing.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig } from '../../config/index.js';
import { defineKit } from '../../kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import type { AparteKit, RoleMount } from '../../roles/index.js';
import { byName, reachable } from '../../__tests__/role-hooks.js';
import { buildElicitationPanel } from '../panel.js';

/** Changes tab as the pointer goes down, as Radix and Base UI do. */
const tabs: RoleMount<'tabs'> = (box, first, slot) => {
    let props = first;
    const draw = (): void => {
        for (const i of props.items) {
            const el = box.querySelector<HTMLElement>(`[data-aparte-part="${i.id}"]`) ?? box.appendChild(document.createElement('div'));
            el.textContent = i.label;
            el.tabIndex = 0;
            el.setAttribute('role', 'tab');
            el.setAttribute('data-aparte-part', i.id);
            el.onmousedown = () => { if (props.value !== i.id) props.onValue(i.id); };
        }
        slot.ready();
    };
    draw();
    return { update(next) { props = next; draw(); }, destroy() { box.replaceChildren(); } };
};
const KITS: [string, AparteKit | null][] = [['with aparté\'s look', aparteKit], ['with no kit', null], ['with a library that changes tab at once', defineKit({ contract: 1, name: 'early', roles: { tabs } })]];

const wait = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const send = (el: Element, type: string, init: MouseEventInit & { pointerType?: string } = {}): void => {
    el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, ...init }), { pointerType: init.pointerType }));
};
/** What a browser sends, and the focus it gives to what was pressed. */
const presses: Record<string, (tab: HTMLElement) => Promise<void>> = {
    async mouse(tab) {
        send(tab, 'pointerdown', { pointerType: 'mouse' });
        send(tab, 'mousedown');
        tab.focus();
        await wait();
        send(tab, 'pointerup', { pointerType: 'mouse' });
        send(tab, 'mouseup');
        send(tab, 'click', { detail: 1 });
    },
    async finger(tab) {
        send(tab, 'pointerdown', { pointerType: 'touch' });
        await wait();
        send(tab, 'pointerup', { pointerType: 'touch' });
        await wait(); // then what stands for a mouse
        send(tab, 'mousedown');
        tab.focus();
        send(tab, 'mouseup');
        send(tab, 'click', { detail: 1 });
    },
};

let panel: HTMLElement;
let entered: string[];
const open = (): void => {
    const built = buildElicitationPanel('Your trip', { type: 'object', properties: { a: { type: 'string', title: 'Why?', header: 'Why' }, b: { type: 'string', title: 'When?', header: 'When' } } }, () => { /* read on submit */ });
    panel = document.body.appendChild(built.el);
    built.focus();
    entered = [];
    panel.addEventListener('focusin', (e) => { const name = (e.target as Element).getAttribute('aria-label'); if (name) entered.push(name); });
};
beforeEach(() => { entered = []; });
afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.setKit(aparteKit); });

describe.each(KITS)('%s', (_, kit) => {
    it.each(Object.entries(presses))('a %s goes on into the question of the tab, and into no other', async (_name, press) => {
        aparteGlobalConfig.setKit(kit);
        open();
        await press(byName(panel, 'tab', 'When'));
        await wait();
        expect(entered).toEqual(['When?']);
        expect(document.activeElement).toBe(reachable(panel, 'textbox')[0]);
        // On the tab one is on already, too.
        entered = [];
        await press(byName(panel, 'tab', 'When'));
        await wait();
        expect(entered).toEqual(['When?']);
    });

    it('a screen reader\'s click does too', async () => {
        aparteGlobalConfig.setKit(kit);
        open();
        const tab = byName(panel, 'tab', kit && !kit.engine || !kit ? 'When' : 'Why');
        tab.focus();
        tab.click();
        await wait();
        expect(document.activeElement).toBe(reachable(panel, 'textbox')[0]);
    });
});

it('an arrow stays among them in a library that moves a moment after the key, already up', async () => {
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'late', roles: { tabs: (box, props, slot) => {
        const view = tabs(box, props, slot);
        let now = props;
        box.addEventListener('keydown', () => setTimeout(() => { now.onValue('1'); box.querySelector<HTMLElement>('[data-aparte-part="1"]')!.focus(); }, 5));
        return { update(next) { now = next; view.update(next); }, destroy: () => view.destroy() };
    } } }));
    open();
    const why = byName(panel, 'tab', 'Why');
    why.focus();
    for (const type of ['keydown', 'keyup']) why.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await wait(80);
    expect(document.activeElement).toBe(byName(panel, 'tab', 'When'));
});

it('an arrow stays among the tabs', async () => {
    open();
    const why = byName(panel, 'tab', 'Why');
    why.focus();
    why.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await wait();
    expect(document.activeElement).toBe(byName(panel, 'tab', 'When'));
    document.activeElement!.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    await wait();
    expect(document.activeElement).toBe(byName(panel, 'tab', 'Why'));
    expect(entered).toEqual([]);
});
