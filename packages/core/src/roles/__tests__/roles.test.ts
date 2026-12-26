// @vitest-environment jsdom
/**
 * The engine of the roles, and the one a kit of components carries: what a real browser is not
 * needed for. What needs one (hit-testing, exit animations, the top layer) is in the conformance suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig, AparteConfig } from '../../config/aparte-config.js';
import { attachConfig, detachConfig } from '../../config/config-context.js';
import { mountedRoles } from '../../kit.js';
import { actionMenu, mountActions, mountButton, mountDialog, mountField, mountMenu, releaseRoles, type RoleSlot } from '../index.js';
import { letGo } from '../engine.js';
import { page } from '../page.js';
import { component, forget, kit, part, seen, turn, type Any } from './fake-kit.js';

let chat: HTMLElement;
const box = (into: Element = chat): HTMLElement => into.appendChild(document.createElement('div'));

beforeEach(() => {
    forget();
    document.body.innerHTML = '<div data-aparte-chat></div>';
    chat = document.body.firstElementChild as HTMLElement;
    aparteGlobalConfig.setKit(null);
    page.warned.clear();
});
afterEach(async () => {
    for (const owner of [...page.owners.keys()]) letGo(owner);
    await turn();
    expect([page.lives.size, page.leaving.size, page.opened.size, page.waiting.size], 'nothing left behind').toEqual([0, 0, 0, 0]);
    vi.restoreAllMocks();
});

describe('which kit draws', () => {
    it('without a kit, the browser\'s button', () => {
        mountButton(box(), { label: 'Send', onAct() {} }, { owner: chat });
        expect(chat.querySelector('button.aparte-n-btn')?.textContent).toBe('Send');
    });
    it('a kit set later draws again what is there, and taken back, the browser\'s element returns', () => {
        mountButton(box(), { label: 'Send', onAct() {} }, { owner: chat });
        aparteGlobalConfig.setKit(kit());
        expect(chat.querySelector('.aparte-n-btn')).toBeNull();
        expect(seen['button']!.props['label']).toBe('Send');
        aparteGlobalConfig.setKit(null);
        expect(seen['button']!.gone).toBe(true);
        expect(chat.querySelectorAll('button')).toHaveLength(1);
    });
    it('two kits on a page: two configs', () => {
        const other = document.body.appendChild(document.createElement('div'));
        const own = new AparteConfig();
        own.setKit({ contract: 1, name: 'classes', roles: { button: { root: 'mine' } } });
        attachConfig(other, own);
        aparteGlobalConfig.setKit(kit());
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        mountButton(box(other), { label: 'B', onAct() {} }, { owner: other });
        expect(seen['button']!.props['label']).toBe('A');
        expect(other.querySelector('button')!.className).toBe('mine');
    });
    it('components without their engine: said once, and the browser\'s element', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { engine: _, ...bare } = kit();
        aparteGlobalConfig.setKit(bare);
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        mountButton(box(), { label: 'B', onAct() {} }, { owner: chat });
        expect(chat.querySelectorAll('button.aparte-n-btn')).toHaveLength(2);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]![0])).toContain('defineKit()');
    });
    it('a kit written for another contract is not used', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        aparteGlobalConfig.setKit(kit({ contract: 2 }));
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        expect(chat.querySelector('button.aparte-n-btn')).not.toBeNull();
        expect(String(warn.mock.calls[0]![0])).toContain('contract 2');
    });
    it('a chat\'s own config, given after the first drawing, moves that chat alone', async () => {
        const other = document.body.appendChild(document.createElement('div'));
        aparteGlobalConfig.setKit(null);
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        mountButton(box(other), { label: 'B', onAct() {} }, { owner: other });
        const own = new AparteConfig();
        own.setKit({ contract: 1, name: 'mine', roles: { button: { root: 'mine' } } });
        attachConfig(other, own); // a wrapper's `config` prop: it comes after the mount
        await turn();
        expect(other.querySelector('button')!.className).toBe('mine');
        expect(chat.querySelector('button')!.className).toContain('aparte-n-btn');
        detachConfig(other);
        await turn();
        expect(other.querySelector('button')!.className).toContain('aparte-n-btn');
    });
    it('a role in a dialog that is closed moves with its chat', async () => {
        const inner = document.createElement('div');
        mountDialog(box(), { title: 'T', closeLabel: 'x', content: inner, open: false }, { owner: chat });
        mountButton(box(inner), { label: 'A', onAct() {} }, { owner: chat });
        const own = new AparteConfig();
        own.setKit({ contract: 1, name: 'mine', roles: { button: { root: 'mine' } } });
        attachConfig(chat, own);
        await turn();
        expect(inner.isConnected).toBe(false);
        expect(inner.querySelector('button')!.className).toBe('mine');
        detachConfig(chat);
    });
    it('a config left by a 1.x widget, which knows no kit, takes the page\'s', () => {
        attachConfig(chat, Object.assign(Object.create(null), { getIcon: () => '', getIconProvider: () => ({}), getActions: () => [] }) as AparteConfig);
        aparteGlobalConfig.setKit({ contract: 1, name: 'classes', roles: { button: { root: 'mine' } } });
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        expect(chat.querySelector('button')!.className).toBe('mine');
        detachConfig(chat);
    });
    it('a component that throws, mounted or updated, leaves its place, and the last ask is drawn', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const bad = component('button') as unknown as (b: HTMLElement, p: unknown, s: RoleSlot) => { update(p: unknown): void; destroy(): void };
        aparteGlobalConfig.setKit(kit({ roles: { button: ((b: HTMLElement, p: unknown, s: RoleSlot) => ({ ...bad(b, p, s), update() { throw new Error('no'); }, destroy() { /* leaves what it drew */ } })) as never } }));
        const h = mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        h.update({ label: 'B', onAct() {} });
        expect(chat.querySelectorAll('button')).toHaveLength(1);
        expect(chat.querySelector('button.aparte-n-btn')!.textContent).toBe('B');
    });
    it('a function of classes that throws, or answers nothing, loses its class and nothing else', () => {
        const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const row = { label: 'R', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], onAct() {} };
        const before = mountActions(box(), row, { owner: chat });
        const typo = { actions: { root: () => undefined, item: (i: Any) => (i['menu'].open ? 'on' : 'off') }, button: { root: () => { throw new Error('no'); } } };
        aparteGlobalConfig.setKit({ contract: 1, name: 'typo', roles: typo as never });
        const on = (from: ParentNode): string[] => [...from.querySelectorAll('button')].map((b) => `${b.textContent} ${b.className}`);
        expect(on(chat), 'set on a page that was drawn').toEqual(['A aparte-n-btn aparte-n-btn--quiet aparte-n-btn--sm', 'B aparte-n-btn aparte-n-btn--quiet aparte-n-btn--sm']);
        const late = box();
        const button = mountButton(late, { label: 'Send', onAct() {} }, { owner: chat });
        button.update({ label: 'Stop', onAct() {} });
        expect(on(late)).toEqual(['Stop aparte-n-btn aparte-n-btn--soft aparte-n-btn--md']);
        before.update({ ...row, items: [{ id: 'c', label: 'C' }] });
        expect(on(chat)[0]).toMatch(/^C /);
        expect(said).toHaveBeenCalledTimes(2);
    });
});

describe('a role asked for before its element is in the page', () => {
    const list = (): { el: HTMLElement; again(): void } => {
        const el = document.createElement('div');
        const ask = { label: 'M', entries: [], onAct() {} };
        const menu = mountMenu(box(el), ask, { owner: el });
        return { el, again: () => menu.update(ask) };
    };
    it('is drawn once it is in a shadow root, and its owner says so', () => {
        aparteGlobalConfig.setKit(kit());
        const { el, again } = list();
        expect(seen['menu']).toBeUndefined();
        chat.appendChild(document.createElement('div')).attachShadow({ mode: 'open' }).append(el);
        again();
        expect(seen['menu']).toBeDefined();
    });
    it('is drawn by the kit of the place it comes to', () => {
        const mine = new AparteConfig();
        mine.setKit({ contract: 1, name: 'mine', roles: { menu: { trigger: 'mine' } } });
        attachConfig(chat, mine);
        const el = document.createElement('div');
        const ask = { label: 'M', trigger: { label: 'More' }, entries: [], onAct() {} };
        const menu = mountMenu(box(el), ask, { owner: el });
        chat.append(el);
        menu.update(ask);
        expect(el.querySelector('button')!.className).toBe('mine');
        detachConfig(chat);
    });
});

describe('an owner that leaves the page', () => {
    /** An element that owns a role, as core's do: it releases them as it leaves. */
    class Owner extends HTMLElement {
        button = document.createElement('div');
        connectedCallback(): void { if (!this.button.isConnected) this.append(this.button); }
        disconnectedCallback(): void { releaseRoles(this); }
    }
    customElements.define('test-role-owner', Owner);
    beforeEach(() => aparteGlobalConfig.setKit(kit()));
    const owned = (into: Node): Owner => {
        const el = into.appendChild(document.createElement('test-role-owner')) as Owner;
        mountButton(el.button, { label: 'A', onAct() {} }, { owner: el });
        return el;
    };
    it('moved, it keeps its roles as they are mounted', async () => {
        const el = owned(chat);
        const mounted = seen['button']!;
        document.body.append(el);
        await turn();
        expect(mounted.gone).toBe(false);
        expect(seen['button']).toBe(mounted);
        expect(el.querySelector('button')).not.toBeNull();
    });
    it('gone, it leaves nothing; back later, its next ask draws again', async () => {
        const el = chat.appendChild(document.createElement('test-role-owner')) as Owner;
        const handle = mountButton(el.button, { label: 'A', onAct() {} }, { owner: el });
        el.remove();
        expect(seen['button']!.gone, 'not before the turn is over').toBe(false);
        await turn();
        expect(seen['button']!.gone).toBe(true);
        expect(page.lives.size).toBe(0);
        chat.append(el);
        handle.update({ label: 'B', onAct() {} });
        expect(seen['button']!.props['label']).toBe('B');
        expect(el.querySelector('button')).not.toBeNull();
    });
    it('gone with the page itself, asks nothing of it', async () => {
        const owner = document.body.appendChild(document.createElement('div'));
        mountButton(owner, { label: 'A', onAct() {} }, { owner });
        owner.remove();
        releaseRoles(owner);
        // A test runner's page, taken down before the turn is over.
        const thrown: unknown[] = [];
        const heard = (error: unknown): void => { thrown.push(error); };
        process.on('uncaughtException', heard);
        vi.stubGlobal('document', undefined);
        vi.stubGlobal('Node', undefined);
        await Promise.resolve();
        vi.unstubAllGlobals();
        await new Promise((r) => { setTimeout(r, 0); });
        process.off('uncaughtException', heard);
        expect(thrown).toEqual([]);
        letGo(owner);
    });
    it('gone with the page itself, a timer that asks again draws nothing: what "Copied" goes back to', () => {
        aparteGlobalConfig.setKit(null);
        const owners = [0, 1].map(() => document.body.appendChild(document.createElement('div')));
        const [there, left] = owners.map((owner) => mountButton(box(owner), { label: 'Copied', onAct() {} }, { owner }));
        owners[1]!.remove();
        letGo(owners[1]!);
        // A test runner's page, taken down while the timer still runs.
        vi.stubGlobal('document', undefined);
        vi.stubGlobal('Element', undefined);
        try {
            there!.update({ label: 'Copy', onAct() {} });
            left!.update({ label: 'Copy', onAct() {} });
        } finally { vi.unstubAllGlobals(); }
        expect(owners.map((owner) => owner.textContent)).toEqual(['Copied', '']);
    });
    it('taken away with the host of a shadow root, a plain element leaves nothing either', async () => {
        const host = document.body.appendChild(document.createElement('div'));
        const inside = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
        mountButton(box(inside), { label: 'A', onAct() {} }, { owner: inside });
        expect(page.lives.size).toBe(1);
        host.remove();
        await turn(150);
        expect(page.lives.size).toBe(0);
        expect(mountedRoles()).toMatchObject({ live: 0, mounted: 0 });
    });
});

describe('a handle', () => {
    it('whose box was given to another role does not take it back', () => {
        const b = box();
        const first = mountButton(b, { label: 'A', onAct() {} }, { owner: chat });
        mountButton(b, { label: 'B', onAct() {} }, { owner: chat });
        first.update({ label: 'A2', onAct() {} });
        expect(b.textContent).toBe('B');
        first.destroy();
        expect(b.hasAttribute('data-aparte-role')).toBe(true);
    });
    it('of a question the person closed does not ask it again when its owner comes back', async () => {
        HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
        HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
        const owner = chat.appendChild(document.createElement('div'));
        const ask = { title: 'Q', closeLabel: 'Close', actions: [{ id: 'ok', label: 'OK' }] };
        const h = mountDialog(box(owner), ask, { owner });
        owner.querySelector<HTMLElement>('[data-aparte-part="close"]')!.click();
        expect(document.querySelector('dialog')).toBeNull();
        owner.remove();
        releaseRoles(owner);
        await turn();
        chat.append(owner);
        h.update({ ...ask });
        expect(document.querySelector('dialog')).toBeNull();
    });
    it('ended by what another role said as the kit changed is not drawn again', () => {
        const drawn = component('field') as unknown as (b: HTMLElement, p: unknown, s: RoleSlot) => { update(p: unknown): void; destroy(): void };
        // Its library says the field was left as it takes it away, and the app ends the button on that.
        aparteGlobalConfig.setKit(kit({ roles: { field: ((b: HTMLElement, p: unknown, s: RoleSlot) => { const view = drawn(b, p, s); return { ...view, destroy() { view.destroy(); last.destroy(); } }; }) as never } }));
        const last = mountButton(box(), { label: 'Last', onAct() {} }, { owner: chat });
        mountField(box(), { label: 'F', onValue() {} }, { owner: chat });
        aparteGlobalConfig.setKit({ contract: 1, name: 'classes', roles: { button: { root: 'mine' } } });
        expect(chat.querySelector('button')).toBeNull();
    });
});

describe('what a component is told', () => {
    beforeEach(() => aparteGlobalConfig.setKit(kit()));
    it('the same ask says nothing; a change keeps the untouched parts, and the callbacks', () => {
        const act = vi.fn();
        const ask = (label: string) => ({ label: 'R', items: [{ id: 'a', label }, { id: 'b', label: 'B' }], onAct: (id: string) => act(label, id) });
        const h = mountActions(box(), ask('A'), { owner: chat });
        const first = seen['actions']!.props;
        h.update(ask('A'));
        expect(seen['actions']!.updates).toBe(0);
        h.update(ask('A2'));
        const next = seen['actions']!.props;
        expect(next['items'][1]).toBe(first['items'][1]);
        expect(next['onAct']).toBe(first['onAct']);
        (first['onAct'] as (id: string) => void)('b');
        expect(act).toHaveBeenLastCalledWith('A2', 'b');
    });
    it('a field emptied by the app is told so, and a typed text nobody repeats stays', () => {
        let value = '';
        const ask = () => ({ label: 'T', value, onValue: (v: string) => { value = v; h.update(ask()); } });
        const h = mountField(box(), ask(), { owner: chat });
        (seen['field']!.props['onValue'] as (v: string) => void)('abc');
        expect(seen['field']!.props['value']).toBe('abc');
        value = '';
        h.update(ask());
        expect(seen['field']!.props['value']).toBe('');
        const quiet = mountField(box(), { label: 'Q', onValue() {} }, { owner: chat });
        (seen['field']!.props['onValue'] as (v: string) => void)('kept');
        expect(seen['field']!.props['value'], 'told what it shows, though nobody took it').toBe('kept');
        quiet.update({ label: 'Q2', onValue() {} });
        expect(seen['field']!.props['value']).toBe('kept');
    });
    it('nothing touches a word being composed: what was asked meanwhile is told after it', async () => {
        const enter = vi.fn();
        const b = box();
        const h = mountField(b, { label: 'T', onValue() {}, onEnter: enter }, { owner: chat });
        b.dispatchEvent(new Event('compositionstart'));
        h.update({ label: 'T2', onValue() {}, onEnter: enter });
        (seen['field']!.props['onEnter'] as () => void)();
        expect(seen['field']!.updates).toBe(0);
        expect(enter).not.toHaveBeenCalled();
        b.dispatchEvent(new Event('compositionend'));
        await turn(5);
        expect(seen['field']!.props['label']).toBe('T2');
    });
    it('a kit set in the middle of a word leaves a field that answers', async () => {
        const [enter, leave] = [vi.fn(), vi.fn()];
        const b = box();
        mountField(b, { label: 'T', onValue() {}, onEnter: enter, onLeave: leave }, { owner: chat });
        b.dispatchEvent(new Event('compositionstart'));
        aparteGlobalConfig.setKit(kit());
        (seen['field']!.props['onEnter'] as () => void)();
        (seen['field']!.props['onLeave'] as () => void)();
        expect([enter.mock.calls.length, leave.mock.calls.length]).toEqual([1, 1]);
    });
    it('Escape in a field nobody listens to is `null`', () => {
        mountField(box(), { label: 'T', onValue() {} }, { owner: chat });
        expect(seen['field']!.props['onEscape']).toBeNull();
    });
    it('after it was taken down, nothing it says is heard', () => {
        const act = vi.fn();
        const h = mountButton(box(), { label: 'A', onAct: act }, { owner: chat });
        const { onAct } = seen['button']!.props as never as { onAct(): void };
        h.destroy();
        onAct();
        expect(act).not.toHaveBeenCalled();
    });
});

describe('a choice acts at once, and what core opens or focuses next waits', () => {
    beforeEach(() => aparteGlobalConfig.setKit(kit()));
    const say = (role: string) => seen[role]!.props as never as { onOpenChange(o: boolean, c?: string): void; onAct(id: string): void; onClosed(): void; open: boolean };
    it('acts in the same call, told to close first; `onClosed` comes when it has left', async () => {
        const log: string[] = [];
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onOpenChange: (o) => log.push(`open ${o}`), onAct: (id) => log.push(id), onClosed: () => log.push('closed') }, { owner: chat });
        say('menu').onOpenChange(true, 'trigger');
        expect(seen['menu']!.slot.picked).toBe(false);
        say('menu').onAct('a');
        say('menu').onAct('a'); // a second click on what is leaving
        expect(log).toEqual(['open true', 'open false', 'a']);
        expect(seen['menu']!.slot.picked).toBe(false);
        expect(seen['menu']!.props['open']).toBe(false);
        say('menu').onClosed();
        await turn();
        expect(log).toEqual(['open true', 'open false', 'a', 'closed']);
    });
    it('a question it asks opens once the menu has left, a field it asks takes the focus then', async () => {
        const list = document.body.appendChild(document.createElement('div'));
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct: () => {
            mountDialog(box(list), { kind: 'alert', title: 'Q', closeLabel: 'x' }, { owner: list });
            mountField(box(list), { label: 'F', onValue() {} }, { owner: list }).focus('input');
        } }, { owner: chat });
        say('menu').onOpenChange(true, 'trigger');
        say('menu').onAct('a');
        await turn(5);
        expect(seen['dialog']!.props['open']).toBe(false);
        seen['field']!.slot.ready(); // drawn, and drawn again, while the menu leaves
        expect(part()).not.toBe('input');
        say('menu').onClosed();
        await turn(5);
        expect(seen['dialog']!.props['open']).toBe(true);
        expect(part()).toBe('input');
    });
    it('a kit that never says it closed holds them one second, not more', async () => {
        vi.useFakeTimers();
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct: () => { mountDialog(box(), { title: 'Q', closeLabel: 'x' }, { owner: chat }); } }, { owner: chat });
        say('menu').onOpenChange(true, 'trigger');
        say('menu').onAct('a');
        vi.advanceTimersByTime(900);
        expect(seen['dialog']!.props['open']).toBe(false);
        vi.advanceTimersByTime(200);
        expect(seen['dialog']!.props['open']).toBe(true);
        vi.useRealTimers();
    });
    it('one still on the screen after that second is waited for: a page that draws slowly', () => {
        vi.useFakeTimers();
        const opener = mountButton(box(), { label: 'Open', onAct() {} }, { owner: chat });
        opener.focus();
        mountDialog(box(), { title: 'D', closeLabel: 'x' }, { owner: chat });
        const drawn = seen['dialog']!.slot.layer.appendChild(document.createElement('div'));
        drawn.setAttribute('role', 'dialog');
        drawn.appendChild(document.createElement('button')).focus();
        say('dialog').onOpenChange(false, 'close');
        vi.advanceTimersByTime(1400);
        drawn.remove(); // and the focus with it
        say('dialog').onClosed();
        vi.advanceTimersByTime(10);
        expect(part()).toBe('root');
        vi.useRealTimers();
    });
    it('and not for ever, when the kit leaves it there without a word', () => {
        vi.useFakeTimers();
        const closed = vi.fn();
        mountDialog(box(), { title: 'D', closeLabel: 'x', onClosed: closed }, { owner: chat });
        seen['dialog']!.slot.layer.appendChild(document.createElement('div')).setAttribute('role', 'dialog');
        say('dialog').onOpenChange(false, 'close');
        vi.advanceTimersByTime(4000);
        expect(closed).not.toHaveBeenCalled();
        vi.advanceTimersByTime(3000);
        expect(closed).toHaveBeenCalledTimes(1);
        vi.useRealTimers();
    });
    it('a click on what is leaving after Escape is no answer', async () => {
        const act = vi.fn();
        const ask = { kind: 'alert' as const, title: 'Delete?', closeLabel: 'No', actions: [{ id: 'yes', label: 'Yes' }], onAct: act };
        aparteGlobalConfig.setKit(kit());
        const say = () => seen['dialog']!.props as { onOpenChange(o: boolean, c: string): void; onAct(id: string): void; onClosed(): void };
        mountDialog(box(), ask, { owner: chat });
        say().onOpenChange(false, 'escape');
        await turn();
        say().onAct('yes');
        expect(act).not.toHaveBeenCalled();
        say().onClosed();
        await turn();
        // A library may say it closes just before it says what was chosen.
        mountDialog(box(), ask, { owner: chat });
        say().onOpenChange(false, 'close');
        say().onAct('yes');
        expect(act).toHaveBeenCalledOnce();
        say().onClosed();
    });
    it('nor when the app closes it by itself, a turn after it was asked', async () => {
        const act = vi.fn();
        const ask = (open: boolean) => ({ kind: 'alert' as const, title: 'Delete?', closeLabel: 'No', actions: [{ id: 'yes', label: 'Yes' }], onAct: act, open, onOpenChange() {} });
        aparteGlobalConfig.setKit(kit());
        const h = mountDialog(box(), ask(true), { owner: chat });
        const say = () => seen['dialog']!.props as { onOpenChange(o: boolean, c: string): void; onAct(id: string): void; onClosed(): void };
        say().onOpenChange(false, 'escape');
        await turn();
        h.update(ask(false));
        await turn();
        say().onAct('yes');
        expect(act).not.toHaveBeenCalled();
        say().onClosed();
    });
    it('what waits for a menu opens when the action of that menu goes', async () => {
        aparteGlobalConfig.setKit(kit());
        const row = (items: Any[]) => ({ label: 'R', items: items as never, onAct() {} });
        const question = box();
        const more = { id: 'm', label: 'M', menu: actionMenu({ entries: [{ id: 'x', label: 'X' }], onAct: () => { mountDialog(question, { title: 'D', closeLabel: 'x' }, { owner: chat }); } }) };
        const h = mountActions(box(), row([more]), { owner: chat });
        const menu = () => seen['actions']!.props['items'][0].menu as { onOpenChange(o: boolean): void; onAct(id: string): void };
        menu().onOpenChange(true);
        menu().onAct('x');
        expect(seen['dialog']!.props['open']).toBe(false);
        h.update(row([]));
        await turn();
        expect(seen['dialog']!.props['open']).toBe(true);
    });
    it('what the act focused keeps it when the library gives the focus back to the button', async () => {
        const app = document.body.appendChild(document.createElement('input'));
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct: () => app.focus() }, { owner: chat });
        say('menu').onOpenChange(true, 'trigger');
        say('menu').onAct('a');
        seen['menu']!.box.querySelector('button')!.focus(); // the library, as it closes
        say('menu').onClosed();
        await turn();
        expect(document.activeElement).toBe(app);
    });
    it('an action that leaves the row with its menu open leaves nothing waiting', () => {
        const h = mountActions(box(), { label: 'R', items: [{ id: 'm', label: 'M', menu: actionMenu({ entries: [], onAct() {} }) }], onAct() {} }, { owner: chat });
        (seen['actions']!.props['items'][0].menu as { onOpenChange(o: boolean): void }).onOpenChange(true);
        expect(chat.querySelector('[data-aparte-shown]')).not.toBeNull();
        h.update({ label: 'R', items: [], onAct() {} });
        expect(chat.querySelector('[data-aparte-shown]')).toBeNull();
        expect(page.opened.size).toBe(0);
    });
    it('a refused opening is told again, and a commanded one opens', () => {
        const h = mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [], open: false, onAct() {} }, { owner: chat });
        const before = seen['menu']!.updates;
        say('menu').onOpenChange(true, 'trigger');
        expect(seen['menu']!.updates).toBe(before + 1);
        expect(seen['menu']!.props['open']).toBe(false);
        h.update({ label: 'M', trigger: { label: 'T' }, entries: [], open: true, onAct() {} });
        expect(seen['menu']!.props['open']).toBe(true);
    });
});

describe('the focus', () => {
    it('asked for in a part of the page put to sleep, it goes to nobody: not to the first button beside', () => {
        vi.useFakeTimers();
        const other = document.body.insertBefore(document.createElement('main'), chat);
        const outside = other.appendChild(document.createElement('button'));
        const asleep = other.appendChild(document.createElement('div'));
        asleep.setAttribute('inert', '');
        asleep.append(chat);
        mountButton(box(), { label: 'Allow', onAct() {} }, { owner: chat }).focus();
        vi.advanceTimersByTime(2000);
        expect(document.activeElement).not.toBe(outside);
        expect(document.activeElement).toBe(document.body);
        vi.useRealTimers();
    });
    it('goes to the part asked for once the component says it is ready', () => {
        aparteGlobalConfig.setKit(kit({ roles: { button: component('button', false) as never } }));
        const h = mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        h.focus('root');
        expect(part()).toBeNull();
        seen['button']!.slot.ready();
        expect(part()).toBe('root');
    });
    it('of two asked for, the last wins', () => {
        aparteGlobalConfig.setKit(kit({ roles: { button: component('button', false) as never, field: component('field', false) as never } }));
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat }).focus('root');
        mountField(box(), { label: 'F', onValue() {} }, { owner: chat }).focus('input');
        seen['button']!.slot.ready();
        expect(part()).toBeNull();
        seen['field']!.slot.ready();
        expect(part()).toBe('input');
    });
    it('comes back to the same part when the component draws another element for it', () => {
        aparteGlobalConfig.setKit(kit());
        const ask = (label: string) => ({ label: 'R', items: [{ id: 'a', label }, { id: 'b', label: 'B' }], onAct() {} });
        const h = mountActions(box(), ask('A'), { owner: chat });
        h.focus('b');
        h.update(ask('A2'));
        expect(part()).toBe('b');
        h.update({ ...ask('A2'), items: [{ id: 'a', label: 'A' }] });
        expect(part(), 'gone, the first of the row').toBe('a');
    });
    it.each(['the browser\'s menu', 'a kit\'s'])('comes back to the row when the action whose menu is open is taken off it: %s', async (whose) => {
        const drawn = component('actions') as unknown as (b: HTMLElement, p: Any, s: RoleSlot) => { update(p: Any): void; destroy(): void };
        const floats = (b: HTMLElement, p: Any, s: RoleSlot) => {
            const view = drawn(b, p, s);
            return { ...view, update(next: Any) { if (next['items'].length === 1) s.layer.replaceChildren(); else s.layer.appendChild(document.createElement('button')).focus(); view.update(next); } };
        };
        if (whose !== 'the browser\'s menu') aparteGlobalConfig.setKit(kit({ roles: { actions: floats as never } }));
        chat.innerHTML = '<aparte-chat-viewport><div class="row"></div></aparte-chat-viewport>';
        const more = { id: 'm', label: 'M', menu: actionMenu({ entries: [{ id: 'x', label: 'X' }], onAct() {} }) };
        const h = mountActions(chat.querySelector<HTMLElement>('.row')!, { label: 'R', items: [{ id: 'a', label: 'A' }, more], onAct() {} }, { owner: chat });
        if (seen['actions']) (seen['actions'].props['items'][1].menu as { onOpenChange(o: boolean): void }).onOpenChange(true);
        else chat.querySelector<HTMLElement>('[data-aparte-part="m"]')!.click();
        await turn();
        expect(chat.querySelector('.row')!.contains(document.activeElement)).toBe(false);
        expect(document.activeElement).not.toBe(document.body);
        h.update({ label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} });
        await turn();
        expect(part()).toBe('a');
    });
    it('goes to what one writes in when a button of the composer goes out, not to its neighbour', () => {
        chat.innerHTML = '<aparte-composer><div><select><option>Alpha</option></select><div class="send"></div></div><aparte-composer-input></aparte-composer-input></aparte-composer>';
        const send = mountButton(chat.querySelector<HTMLElement>('.send')!, { label: 'Send', onAct() {} }, { owner: chat.querySelector('.send')! });
        send.focus();
        expect(part()).toBe('root');
        send.update({ label: 'Send', disabled: true, onAct() {} });
        // jsdom leaves the focus on a button that goes out; a browser takes it away.
        send.destroy();
        expect(document.activeElement!.closest('aparte-composer-input')).not.toBeNull();
    });
    it('stays on the same part when a kit replaces another', () => {
        const h = mountActions(box(), { label: 'R', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], onAct() {} }, { owner: chat });
        h.focus('b');
        aparteGlobalConfig.setKit(kit());
        expect(part()).toBe('b');
        aparteGlobalConfig.setKit(null);
        expect(part()).toBe('b');
    });
    it('is in a menu drawn beside the thread, not in it, and comes back to the thread as its row goes', async () => {
        // The thread takes a node that comes in it for a new message, and scrolls to its end.
        chat.innerHTML = '<aparte-chat-viewport><div class="kept"></div><div class="row"></div></aparte-chat-viewport>';
        const thread = chat.querySelector('aparte-chat-viewport')!;
        mountButton(chat.querySelector<HTMLElement>('.kept')!, { label: 'Before', onAct() {} }, { owner: chat });
        const came: Node[] = [];
        const watch = new MutationObserver((list) => came.push(...list.flatMap((m) => [...m.addedNodes])));
        const row = mountActions(chat.querySelector<HTMLElement>('.row')!, { label: 'Row', items: [
            { id: 'again', label: 'Again', menu: actionMenu({ entries: [{ id: 'a', label: 'A' }], onAct() {} }) },
        ], onAct() {} }, { owner: chat });
        watch.observe(thread, { childList: true, subtree: true });
        chat.querySelector<HTMLElement>('[data-aparte-part="again"]')!.click();
        await turn();
        const menu = document.querySelector('[role="menu"]')!;
        expect(menu.contains(document.activeElement)).toBe(true);
        expect(thread.contains(menu)).toBe(false);
        expect(chat.contains(menu), 'still in the chat, for its colours').toBe(true);
        expect(came).toEqual([]);
        watch.disconnect();
        row.destroy();
        await turn(30);
        expect(document.querySelector('[role="menu"]')).toBeNull();
        expect((document.activeElement as HTMLElement).textContent).toBe('Before');
    });
    it.each([['the moment it has closed', true], ['off the screen, before it says that it has closed', false]])('comes back to the opener of a question whose role leaves %s', async (_when, said) => {
        aparteGlobalConfig.setKit(kit());
        mountButton(box(), { label: 'The row', onAct() {} }, { owner: chat }).focus('root');
        const handle = mountDialog(box(), { kind: 'alert', title: 'Sure?', closeLabel: 'No', actions: [{ id: 'yes', label: 'Yes' }], onAct() {} }, { owner: chat });
        await turn(); // the question has the focus
        const { props } = seen['dialog']!;
        (props['onAct'] as (id: string) => void)('yes');
        (document.activeElement as HTMLElement).blur(); // its button has left the page
        if (said) (seen['dialog']!.props['onClosed'] as () => void)();
        handle.destroy(); // whoever asked saw it go, as a list does after "Delete"
        await turn(30);
        expect(part()).toBe('root');
    });
    it('given elsewhere as an open menu ends, pulled back by the library, is there again once it is gone', async () => {
        const next = box().appendChild(document.createElement('button'));
        // A focus trap that lives until its component leaves, a turn after it was told to.
        const menu = ((_box: HTMLElement, props: Any, slot: RoleSlot) => {
            if (!props['open']) return { update() {}, destroy() {} };
            const entry = slot.layer.appendChild(document.createElement('button'));
            const trap = (e: Event): void => { if (e.target !== entry) entry.focus(); };
            document.addEventListener('focusin', trap);
            entry.focus();
            slot.ready();
            return { update() {}, destroy: () => { setTimeout(() => { document.removeEventListener('focusin', trap); entry.remove(); slot.gone(); }, 5); } };
        }) as never;
        aparteGlobalConfig.setKit(kit({ roles: { menu } }));
        // Another row's menu: the layer they share stays.
        mountMenu(box(), { label: 'N', entries: [], onAct() {} }, { owner: chat });
        const handle = mountMenu(box(), { label: 'M', open: true, entries: [], onAct() {} }, { owner: chat });
        (document.activeElement as HTMLElement).blur();
        handle.destroy();
        next.focus();
        expect(document.activeElement, 'the trap has it back').not.toBe(next);
        await turn(30);
        expect(document.activeElement).toBe(next);
    });
    it('taken by a library that removes its component a turn late, comes back at `gone()`', async () => {
        const next = box().appendChild(document.createElement('button'));
        aparteGlobalConfig.setKit(kit());
        const h = mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        h.focus('root');
        const { slot } = seen['button']!;
        h.destroy();
        (document.activeElement as HTMLElement | null)?.blur();
        slot.gone();
        await turn();
        expect(document.activeElement).toBe(next);
    });
});

