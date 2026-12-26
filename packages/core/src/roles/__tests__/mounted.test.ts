// @vitest-environment jsdom
/**
 * What a kit of components carries: the layer its surfaces float in, the way back to the wrapper
 * around it, and what happens when a component throws. Where a component goes and when, near the
 * screen, is here too; how many a frame takes is in `mount-pace.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { mountedRoles } from '../../kit.js';
import { letGo } from '../engine.js';
import { actionMenu, mountActions, mountButton, mountDialog, mountField, mountMenu, mountSelect, type AparteKit, type RoleSlot } from '../index.js';
import { page } from '../page.js';
import { component, forget, kit, part, seen, turn, type Any } from './fake-kit.js';

let chat: HTMLElement;
const box = (into: Node = chat): HTMLElement => into.appendChild(document.createElement('div'));
const say = (role: string) => seen[role]!.props as never as { onOpenChange(o: boolean, c?: string): void; onAct(id: string): void };

beforeEach(() => {
    forget();
    document.body.innerHTML = '<div data-aparte-chat></div>';
    chat = document.body.firstElementChild as HTMLElement;
    page.warned.clear();
    aparteGlobalConfig.setKit(null);
});
afterEach(async () => {
    for (const owner of [...page.owners.keys()]) letGo(owner);
    await turn();
    expect(mountedRoles(), 'nothing left behind').toEqual({ live: 0, mounted: 0, stray: [] });
    expect(document.querySelector('[data-aparte-layer]'), 'nor a layer').toBeNull();
    vi.restoreAllMocks();
});

describe('the layer', () => {
    beforeEach(() => aparteGlobalConfig.setKit(kit()));
    it('is in the chat, one for all its roles, and goes with the last of them', () => {
        const a = mountMenu(box(), { label: 'A', entries: [], onAct() {} }, { owner: chat });
        const layer = seen['menu']!.slot.layer;
        const b = mountSelect(box(), { label: 'S', value: null, groups: [], onValue() {} }, { owner: chat });
        expect(layer.parentElement).toBe(chat);
        expect(seen['select']!.slot.layer).toBe(layer);
        a.destroy();
        expect(layer.isConnected).toBe(true);
        b.destroy();
        expect(layer.isConnected).toBe(false);
    });
    it('for a role in a dialog, is in the dialog\'s content, and its parent is the dialog', async () => {
        const inner = document.createElement('div');
        mountDialog(box(), { title: 'D', closeLabel: 'x', content: inner }, { owner: chat });
        mountMenu(box(inner), { label: 'M', entries: [], onAct() {} }, { owner: chat });
        await turn();
        expect(seen['menu']!.slot.layer.parentElement).toBe(inner);
        expect(seen['menu']!.slot.parent).toBe(seen['dialog']!.slot);
    });
    it('stays in the shadow root the chat is in', () => {
        const root = document.body.appendChild(document.createElement('aparte-outer')).attachShadow({ mode: 'open' });
        const list = root.appendChild(document.createElement('div'));
        const inside = list.appendChild(document.createElement('div'));
        mountMenu(inside, { label: 'M', entries: [], onAct() {} }, { owner: list });
        expect(seen['menu']!.slot.layer.getRootNode()).toBe(root);
    });
    it('one that was taken down and draws once more floats nowhere', () => {
        const h = mountMenu(box(), { label: 'M', entries: [], onAct() {} }, { owner: chat });
        const { slot } = seen['menu']!;
        h.destroy();
        expect(slot.layer.isConnected).toBe(false);
        expect(chat.querySelector('[data-aparte-layer]')).toBeNull();
    });
    it.each([['still there', false], ['taken away', true]])('follows a list that is moved out of what it was in, which is %s', (_what, gone) => {
        const bar = document.body.appendChild(document.createElement('aparte-outer'));
        const list = bar.appendChild(document.createElement('div'));
        mountMenu(box(list), { label: 'M', entries: [], onAct() {} }, { owner: list });
        const { layer } = seen['menu']!.slot; // read once, as a portal does
        expect(layer.parentElement).toBe(bar);
        document.body.append(list);
        if (gone) bar.remove();
        say('menu').onOpenChange(true);
        expect(list.contains(layer), 'the same layer, with the list').toBe(true);
        expect(document.querySelectorAll('[data-aparte-layer]')).toHaveLength(1);
        // Another role that comes there finds it.
        mountSelect(box(list), { label: 'S', value: null, groups: [], onValue() {} }, { owner: list });
        expect(seen['select']!.slot.layer).toBe(layer);
        letGo(list);
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
        list.remove();
        bar.remove();
    });
    it('stays where another role still needs it', () => {
        const bar = document.body.appendChild(document.createElement('aparte-outer'));
        const list = bar.appendChild(document.createElement('div'));
        mountMenu(box(list), { label: 'M', entries: [], onAct() {} }, { owner: list });
        const rest = mountSelect(box(bar), { label: 'S', value: null, groups: [], onValue() {} }, { owner: bar });
        const { layer } = seen['menu']!.slot;
        document.body.append(list);
        say('menu').onOpenChange(true);
        expect([bar.contains(layer), layer.isConnected]).toEqual([true, true]);
        letGo(list);
        rest.destroy();
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
        list.remove();
        bar.remove();
    });
    it('two chats have one each', () => {
        const other = document.body.appendChild(document.createElement('div'));
        other.setAttribute('data-aparte-chat', '');
        mountMenu(box(), { label: 'A', entries: [], onAct() {} }, { owner: chat });
        const first = seen['menu']!.slot.layer;
        mountMenu(box(other), { label: 'B', entries: [], onAct() {} }, { owner: other });
        expect(seen['menu']!.slot.layer).not.toBe(first);
        expect(seen['menu']!.slot.layer.parentElement).toBe(other);
    });
    it('is out of the way: what it holds is not the chat\'s to redraw, and it sits in the browser\'s top layer', () => {
        mountMenu(box(), { label: 'A', entries: [], onAct() {} }, { owner: chat });
        expect(seen['menu']!.slot.layer.getAttribute('popover')).toBe('manual');
    });
});

describe('`slot.outlet`: the way back to the wrapper', () => {
    it('a wrapper leaves its way in under the kit\'s key, and the nearest is found, from a dialog too', () => {
        const outlet = Symbol('framework');
        aparteGlobalConfig.setKit(kit({ outlet }));
        (document.body as never as Record<symbol, unknown>)[outlet] = 'far';
        const inner = document.createElement('div');
        const b = box();
        mountDialog(b, { title: 'T', closeLabel: 'x', content: inner }, { owner: chat });
        mountButton(box(inner), { label: 'A', onAct() {} }, { owner: chat });
        // Left after the role was drawn: read as it draws, not as it is mounted.
        (chat as never as Record<symbol, unknown>)[outlet] = 'near';
        expect(seen['button']!.slot.outlet).toBe('near');
        delete (document.body as never as Record<symbol, unknown>)[outlet];
        aparteGlobalConfig.setKit(kit());
        expect(seen['button']!.slot.outlet).toBeNull();
    });
    it('is the one it was mounted at, for a box that leaves before the kit draws: it asks a turn later', () => {
        const outlet = Symbol('framework');
        (chat as never as Record<symbol, unknown>)[outlet] = 'the app';
        aparteGlobalConfig.setKit(kit({ outlet }));
        const b = box();
        mountButton(b, { label: 'A', onAct() {} }, { owner: b });
        b.remove();
        expect(seen['button']!.slot.outlet, 'a component would throw without the contexts of the app').toBe('the app');
    });
    it('and through a shadow root, from the list or the chat it hosts', () => {
        const outlet = Symbol('framework');
        const host = document.body.appendChild(document.createElement('div'));
        (host as never as Record<symbol, unknown>)[outlet] = 'around';
        const inside = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
        aparteGlobalConfig.setKit(kit({ outlet }));
        mountButton(box(inside), { label: 'A', onAct() {} }, { owner: inside });
        expect(seen['button']!.slot.outlet).toBe('around');
    });
    it('nobody left one: `null`, and the kit draws all the same', () => {
        aparteGlobalConfig.setKit(kit({ outlet: Symbol('framework') }));
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        expect(seen['button']!.slot.outlet).toBeNull();
        expect(chat.querySelector('button')).not.toBeNull();
    });
});

describe('`slot.picked`', () => {
    it('`slot.picked` says so while it closes and acts, and no longer', () => {
        const during: [string, boolean][] = [];
        const inner = component('menu') as unknown as (b: HTMLElement, p: Any, s: RoleSlot) => { update(p: Any): void; destroy(): void };
        aparteGlobalConfig.setKit(kit({ roles: { menu: ((b: HTMLElement, p: Any, s: RoleSlot) => { const v = inner(b, p, s); return { ...v, update(n: Any) { during.push([`update ${String(n['open'])}`, s.picked]); v.update(n); } }; }) as never } }));
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct: () => during.push(['act', seen['menu']!.slot.picked]) }, { owner: chat });
        say('menu').onOpenChange(true, 'trigger');
        say('menu').onAct('a');
        expect(during).toEqual([['update true', false], ['update false', true], ['act', true]]);
        expect(seen['menu']!.slot.picked).toBe(false);
    });
    it('ends the exit at each frame until it has closed, in the shadow root of a component too', () => {
        const frames: FrameRequestCallback[] = [];
        const ask = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => frames.push(f));
        const exit = () => ({ finish: vi.fn(), effect: { getComputedTiming: () => ({ endTime: 200 }) } });
        const [late, inside] = [exit(), exit()];
        aparteGlobalConfig.setKit(kit());
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: chat });
        seen['menu']!.props['onOpenChange'](true, 'trigger');
        const { layer } = seen['menu']!.slot;
        const host = layer.appendChild(document.createElement('div'));
        Object.assign(host.attachShadow({ mode: 'open' }), { getAnimations: () => [inside] });
        let running: unknown[] = [];
        layer.getAnimations = () => running as Animation[];
        frames.length = 0;
        seen['menu']!.props['onAct']('a');
        running = [late];
        expect(late.finish).not.toHaveBeenCalled();
        for (const frame of frames.splice(0)) frame(0);
        expect(late.finish).toHaveBeenCalled();
        expect(inside.finish).toHaveBeenCalled();
        (seen['menu']!.props['onClosed'] as () => void)();
        for (const frame of frames.splice(0)) frame(0);
        expect(frames, 'and no longer').toHaveLength(0);
        ask.mockRestore();
    });
    it.each(['is taken off its row by its own choice', 'has its role taken away'])('nothing of an exit is left on the chat when the menu %s', (how) => {
        const frames: FrameRequestCallback[] = [];
        const ask = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => frames.push(f));
        aparteGlobalConfig.setKit(kit());
        const at = box();
        const row = (menu: boolean) => ({
            label: 'Row', onAct() {},
            items: [{ id: 'more', label: 'More', ...(menu ? { menu: actionMenu({ entries: [{ id: 'a', label: 'A' }], onAct: leave }) } : {}) }],
        });
        const handle = mountActions(at, row(true), { owner: chat });
        function leave(): void { if (how.startsWith('is')) handle.update(row(false)); else handle.destroy(); }
        const menu = (seen['actions']!.props['items'] as Any[])[0]!['menu'] as Any;
        const layer = seen['actions']!.slot.layer;
        layer.getAnimations = () => [];
        (menu['onOpenChange'] as (open: boolean, cause: string) => void)(true, 'trigger');
        (menu['onAct'] as (id: string) => void)('a');
        expect(layer.hasAttribute('data-aparte-picked')).toBe(false);
        for (const frame of frames.splice(0)) frame(0);
        for (const frame of frames.splice(0)) frame(0);
        expect(frames, 'nor on the clock').toHaveLength(0);
        ask.mockRestore();
    });
    it('what opens asks for two frames once drawn: WebKit may keep its entrance waiting for one', () => {
        const frames: FrameRequestCallback[] = [];
        const ask = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => frames.push(f));
        aparteGlobalConfig.setKit(kit());
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: chat });
        expect(frames).toHaveLength(0);
        seen['menu']!.props['onOpenChange'](true, 'trigger');
        expect(frames).toHaveLength(1);
        frames[0]!(0);
        expect(frames).toHaveLength(2);
        ask.mockRestore();
    });
});

describe('what every kit is told', () => {
    it('an icon nobody has drawn does not come: the button writes its words, in a row and in a menu too', () => {
        aparteGlobalConfig.setKit(kit());
        mountButton(box(), { label: 'Copy', icon: 'nobody-drew-it', iconOnly: true, onAct() {} }, { owner: chat });
        expect(seen['button']!.props).toMatchObject({ icon: null, iconOnly: false });
        mountButton(box(), { label: 'Copy', icon: 'nobody-drew-it', iconOnly: false, onAct() {} }, { owner: chat });
        expect(seen['button']!.props, 'nor beside its words').toMatchObject({ icon: null });
        mountActions(box(), { label: 'Row', items: [{ id: 'a', label: 'A', icon: 'nobody-drew-it', iconOnly: true }, { id: 'b', label: 'B', icon: 'copy', iconOnly: true }], onAct() {} }, { owner: chat });
        expect((seen['actions']!.props['items'] as Any[]).map((i) => [i['icon'], i['iconOnly']])).toEqual([[null, false], ['copy', true]]);
    });
    it('a value no option has is nothing chosen, until an option has it', () => {
        aparteGlobalConfig.setKit(kit());
        const ask = (options: { value: string; label: string }[]) => ({ label: 'Model', value: 'retired', groups: [{ id: 'g', options }], onValue() {} });
        const handle = mountSelect(box(), ask([{ value: 'a', label: 'A' }]), { owner: chat });
        expect(seen['select']!.props['value']).toBeNull();
        handle.update(ask([{ value: 'retired', label: 'Back' }]));
        expect(seen['select']!.props['value']).toBe('retired');
    });
    it('a field of several lines has no `onEnter`: Ctrl or ⌘ with Enter is heard by core, Enter alone by nobody', () => {
        aparteGlobalConfig.setKit(kit());
        const onEnter = vi.fn();
        mountField(box(), { label: 'Notes', value: '', multiline: true, onValue() {}, onEnter }, { owner: chat });
        expect(seen['field']!.props['onEnter']).toBeNull();
        const press = (more: KeyboardEventInit): boolean => chat.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...more }));
        expect(press({})).toBe(true);
        expect(press({ ctrlKey: true, isComposing: true })).toBe(true);
        expect(onEnter).not.toHaveBeenCalled();
        expect(press({ ctrlKey: true })).toBe(false);
        expect(press({ metaKey: true })).toBe(false);
        expect(onEnter).toHaveBeenCalledTimes(2);
    });
    it('the reading direction of the moment, at each drawing', () => {
        aparteGlobalConfig.setKit(kit());
        const handle = mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        expect(seen['button']!.slot.dir).toBe('ltr');
        chat.dir = 'rtl';
        chat.style.direction = 'rtl';
        handle.update({ label: 'B', onAct() {} });
        expect(seen['button']!.slot.dir).toBe('rtl');
    });
    it('and what a drawing taken down still says is not heard by the one that replaced it', () => {
        const onOpenChange = vi.fn();
        aparteGlobalConfig.setKit(kit());
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct() {}, onOpenChange }, { owner: chat });
        const old = seen['menu']!.props['onOpenChange'] as (open: boolean, cause: string) => void;
        old(true, 'trigger');
        aparteGlobalConfig.setKit(kit({ name: 'another' }));
        onOpenChange.mockClear();
        old(false, 'outside');
        expect(onOpenChange).not.toHaveBeenCalled();
        (seen['menu']!.props['onOpenChange'] as typeof old)(false, 'outside');
        expect(onOpenChange).toHaveBeenCalledWith(false, 'outside');
    });
});

describe('a component that throws', () => {
    const throwing = (when: 'mount' | 'update' | 'failed'): AparteKit['roles'] => ({
        ...kit().roles,
        button: ((b: HTMLElement, p: Any, s: RoleSlot) => {
            if (when === 'mount') throw new Error('no');
            if (when === 'failed') queueMicrotask(() => s.failed(new Error('no'))); // a framework says it after its render
            const view = (component('button') as unknown as (b: HTMLElement, p: Any, s: RoleSlot) => { update(p: Any): void; destroy(): void })(b, p, s);
            return { ...view, update(n: Any) { if (when === 'update') throw new Error('no'); view.update(n); } };
        }) as never,
    });
    it.each(['mount', 'update', 'failed'] as const)('at its %s, leaves the browser\'s element, says so once, and its neighbours live', async (when) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        aparteGlobalConfig.setKit(kit({ roles: throwing(when) }));
        const act = vi.fn();
        const ask = (label: string) => ({ label, onAct: act });
        const bad = mountButton(box(), ask('A'), { owner: chat });
        mountButton(box(), ask('C'), { owner: chat }).update(ask('D'));
        mountActions(box(), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct: act }, { owner: chat });
        await turn();
        bad.update(ask('B'));
        const native = [...chat.querySelectorAll<HTMLElement>('button.aparte-n-btn')];
        expect(native.map((b) => b.textContent)).toEqual(['B', 'D']);
        native[0]!.click();
        expect(act).toHaveBeenCalledTimes(1);
        expect(seen['actions']!.gone).toBe(false);
        expect(chat.querySelector('[data-aparte-part="a"]')).not.toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
    });
});

describe('a component', () => {
    it('that is a custom element with a shadow root takes the focus, and holds it', () => {
        customElements.define('test-shadow-button', class extends HTMLElement {
            constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<button>Go</button>'; }
        });
        const button = ((into: HTMLElement, _props: Any, slot: RoleSlot) => {
            const el = document.createElement('test-shadow-button');
            el.setAttribute('data-aparte-part', 'root');
            into.append(el);
            slot.ready();
            return { update() { slot.ready(); }, destroy: () => el.remove() };
        }) as never;
        aparteGlobalConfig.setKit(kit({ roles: { button } }));
        const opener = mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        opener.focus();
        expect(part()).toBe('root');
        // A question asked from it, then answered: the focus comes back to it.
        const question = mountDialog(box(), { title: 'D', closeLabel: 'x', open: true }, { owner: chat });
        expect(part()).not.toBe('root');
        question.destroy();
        expect(part()).toBe('root');
        aparteGlobalConfig.setKit(kit());
        expect(part(), 'and stays on the part when another kit draws it').toBe('root');
    });
    it('that ends its own role as it is mounted is taken away', () => {
        const gone = vi.fn();
        const button = ((_box: HTMLElement, props: Any, slot: RoleSlot) => {
            slot.ready();
            props['onAct']();
            return { update() {}, destroy: gone };
        }) as never;
        const into = box();
        const owner = into.appendChild(document.createElement('i'));
        aparteGlobalConfig.setKit(kit({ roles: { button } }));
        mountButton(into, { label: 'A', onAct() { letGo(owner); } }, { owner });
        expect(gone).toHaveBeenCalledTimes(1);
    });
    it('core takes away while the person types in it was not left', () => {
        const left = vi.fn();
        const field = ((into: HTMLElement, props: Any, slot: RoleSlot) => {
            const el = into.appendChild(document.createElement('input'));
            slot.ready();
            return { update() {}, destroy() { props['onLeave'](); el.remove(); } }; // Chromium blurs what is removed
        }) as never;
        aparteGlobalConfig.setKit(kit({ roles: { field } }));
        mountField(box(), { label: 'N', onValue() {}, onLeave: left }, { owner: chat });
        aparteGlobalConfig.setKit(kit());
        expect(left).not.toHaveBeenCalled();
    });
});

describe('near the screen', () => {
    let watch: { el: Element; tell(near: boolean): void }[];
    beforeEach(() => {
        watch = [];
        vi.stubGlobal('IntersectionObserver', class {
            constructor(private readonly said: (e: unknown[]) => void) {}
            observe(el: Element): void { watch.push({ el, tell: (near) => this.said([{ target: el, isIntersecting: near }]) }); }
            unobserve(): void {}
        });
        aparteGlobalConfig.setKit(kit());
    });
    afterEach(() => { vi.unstubAllGlobals(); });
    it('a box in a thread waits, a box elsewhere is drawn at once', () => {
        const thread = chat.appendChild(document.createElement('div'));
        thread.className = 'aparte-viewport-container';
        mountActions(box(thread), { label: 'R', items: [], onAct() {} }, { owner: chat });
        expect(seen['actions']).toBeUndefined();
        expect(thread.querySelector('.aparte-role-waits')).not.toBeNull();
        mountButton(box(), { label: 'A', onAct() {} }, { owner: chat });
        expect(seen['button']).toBeDefined();
        expect(mountedRoles()).toMatchObject({ live: 2, mounted: 1, stray: [] });
    });
    it('the focus asked for on one far away mounts it', () => {
        const thread = chat.appendChild(document.createElement('div'));
        thread.className = 'aparte-viewport-container';
        mountActions(box(thread), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: chat }).focus('a');
        expect(part()).toBe('a');
        expect(watch).toHaveLength(1);
    });
    it('one that fails as it is mounted under the focus is not mounted again when the screen comes', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const thread = chat.appendChild(document.createElement('div'));
        thread.className = 'aparte-viewport-container';
        aparteGlobalConfig.setKit(null);
        mountActions(box(thread), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: chat }).focus('a');
        let first = true;
        const good = component('actions') as unknown as (b: HTMLElement, p: Any, s: RoleSlot) => unknown;
        aparteGlobalConfig.setKit(kit({ roles: { actions: ((b: HTMLElement, p: Any, s: RoleSlot) => { if (first) { first = false; throw new Error('once'); } return good(b, p, s); }) as never } }));
        expect(thread.querySelectorAll('[data-aparte-part="a"]')).toHaveLength(1);
        expect(watch).toHaveLength(0);
        expect(mountedRoles().mounted).toBe(0);
    });
    it('so does what the app opens on one far away', () => {
        const thread = chat.appendChild(document.createElement('div'));
        thread.className = 'aparte-viewport-container';
        const ask = { label: 'M', entries: [], onAct() {} };
        const menu = mountMenu(box(thread), ask, { owner: chat });
        expect(seen['menu']).toBeUndefined();
        menu.update({ ...ask, open: true });
        expect(seen['menu']!.props).toMatchObject({ open: true });
    });
});
