/**
 * A kit of Svelte components is drawn where the wrapper is: what the chat shows reads what the app
 * provides above it, in the chat, in the list of conversations and in a dialog. React's suite of
 * the same name says the same of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { AparteConfig, aparteGlobalConfig, mountButton, mountDialog, mountMenu, registerAllComponents, type AparteKit } from '@aparte/core/all';
import { mountedRoles } from '@aparte/core/kit';
import { defineKit, type KitProps } from '../../kit/index.js';
import KitButton from './KitButton.svelte';
import KitDialog from './KitDialog.svelte';
import KitHost from './KitHost.svelte';
import KitIcon from './KitIcon.svelte';
import KitKeptDialog from './KitKeptDialog.svelte';
import KitMenu from './KitMenu.svelte';

registerAllComponents();

const kit = (name = 'svelte'): AparteKit => defineKit({ contract: 1, name, roles: { button: KitButton as Component<KitProps<'button'>>, dialog: KitDialog as Component<KitProps<'dialog'>> } });
const settle = (ms = 20): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const drawn = (root: ParentNode): (string | null)[] => [...root.querySelectorAll('[data-kit]')].map((el) => el.textContent);
/** A button asked for by something of core inside `host`, as a plugin does. */
function ask(host: Element, label = 'Copy') {
    const box = host.appendChild(document.createElement('div'));
    return { box, handle: mountButton(box, { label, onAct() {} }, { owner: box }) };
}
const chatOf = (root: ParentNode = document): HTMLElement => root.querySelector<HTMLElement>('[data-aparte-chat]')!;

let apps: object[] = [];
type HostProps = { theme?: { now: string }; config?: AparteConfig; conversations?: unknown[] };
function show(props: HostProps = {}): HTMLElement {
    const target = document.body.appendChild(document.createElement('div'));
    apps.push(mount(KitHost, { target, props }));
    flushSync();
    return target;
}

beforeEach(() => { aparteGlobalConfig.setKit(kit()); });
afterEach(async () => {
    for (const app of apps) await unmount(app);
    apps = [];
    document.body.replaceChildren();
    await settle(150);
    expect(mountedRoles().stray, 'nothing left behind').toEqual([]);
    aparteGlobalConfig.setKit(null);
});

describe('what the app provides', () => {
    it('is read in the chat, in the list, and in a dialog, and followed when it changes', async () => {
        const theme = $state({ now: 'day' });
        show({ theme });
        await settle();
        const asked = [chatOf(), document.querySelector('aparte-conversation-list')!].map((place) => ask(place));
        const content = document.createElement('div');
        const box = chatOf().appendChild(document.createElement('div'));
        mountDialog(box, { title: 'Sure?', closeLabel: 'Close', open: true, content }, { owner: box });
        const inside = ask(content, 'Inside');
        await settle();
        expect(asked.map((one) => one.box.textContent)).toEqual(['Copy, day', 'Copy, day']);
        expect(box.textContent).toBe('Sure?, dayInside, day');
        theme.now = 'night';
        flushSync();
        expect(asked.map((one) => one.box.textContent)).toEqual(['Copy, night', 'Copy, night']);
        expect(inside.box.textContent).toBe('Inside, night');
    });

    it('is not there for a tag written by hand: the kit draws all the same', async () => {
        const chat = document.body.appendChild(document.createElement('div'));
        chat.setAttribute('data-aparte-chat', '');
        const { box } = ask(chat);
        await settle();
        expect(box.textContent).toBe('Copy, no app around');
    });
});

describe('the kit', () => {
    it('given after the chat, taken away and given back, draws what is on the screen each time', async () => {
        aparteGlobalConfig.setKit(null);
        show();
        const { box } = ask(chatOf());
        expect(box.querySelector('.aparte-n-btn')).not.toBeNull();
        for (const now of [kit(), null, kit()]) {
            aparteGlobalConfig.setKit(now);
            await settle();
            expect(box.querySelectorAll('button')).toHaveLength(1);
            expect(drawn(box)).toEqual(now ? ['Copy, day'] : []);
        }
    });

    it('two chats, two configs: the kit of one is not the other\'s, and each reads its own place', async () => {
        const [left, right] = [new AparteConfig(), new AparteConfig()];
        left.setKit(kit('left'));
        right.setKit(null);
        const places = [show({ config: left, theme: { now: 'day' } }), show({ config: right, theme: { now: 'night' } }), show({ theme: { now: 'noon' } })];
        await settle();
        const asked = places.map((place) => ask(chatOf(place)));
        await settle();
        expect(asked.map((one) => one.box.textContent)).toEqual(['Copy, day', 'Copy', 'Copy, noon']);
    });

    it('unmounted and mounted again five times, the chat leaves nothing behind', async () => {
        const before = mountedRoles().live;
        for (let i = 0; i < 5; i++) {
            ask(chatOf(show({ conversations: [{ id: 'a', title: 'One' }] })));
            await settle();
            await unmount(apps.pop()!);
            await settle(150);
            expect(mountedRoles()).toMatchObject({ live: before, stray: [] });
        }
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
    });
});

describe('a component', () => {
    it('that throws as it draws leaves the browser\'s element, and its neighbour lives', async () => {
        const heard = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}));
        show();
        const [bad, good] = [ask(chatOf(), 'Bad'), ask(chatOf(), 'Good')];
        await settle();
        expect(bad.box.querySelector('.aparte-n-btn')!.textContent).toBe('Bad');
        expect(good.box.textContent).toBe('Good, day');
        for (const spy of heard) spy.mockRestore();
    });

    it('draws again with the icons and the reading direction of the moment', async () => {
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'svelte', roles: { button: KitIcon as Component<KitProps<'button'>> } }));
        show();
        const box = chatOf().appendChild(document.createElement('div'));
        const asked = (label: string) => ({ label, icon: 'copy', iconOnly: true, onAct() {} });
        const handle = mountButton(box, asked('Copy'), { owner: box });
        await settle();
        expect(box.querySelector('[data-mine]')).toBeNull();
        const before = aparteGlobalConfig.getIconProvider();
        aparteGlobalConfig.setIconProvider({ copy: () => '<svg data-mine></svg>' });
        await settle();
        expect(box.querySelector('[data-mine]')).not.toBeNull();
        chatOf().style.direction = 'rtl';
        handle.update(asked('Copy this'));
        await settle();
        expect(box.querySelector('button')!.dataset['dir']).toBe('rtl');
        aparteGlobalConfig.setIconProvider(before);
    });

    it('is drawn with the rest of the page when nothing is being chosen: a library places its menu a turn later', async () => {
        show();
        const { box, handle } = ask(chatOf());
        await settle();
        handle.update({ label: 'Copied', onAct() {} });
        expect(box.textContent).toBe('Copy, day');
        await settle();
        expect(box.textContent).toBe('Copied, day');
    });

    it('that keeps the body of a closed dialog has it back when it opens again', async () => {
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'svelte', roles: { dialog: KitKeptDialog as Component<KitProps<'dialog'>> } }));
        show();
        const box = chatOf().appendChild(document.createElement('div'));
        const content = document.createElement('p');
        content.textContent = 'The body';
        const asked = (open: boolean) => ({ title: 'D', closeLabel: 'x', content, open, onOpenChange() {} });
        const handle = mountDialog(box, asked(true), { owner: box });
        for (const open of [false, true]) {
            await settle();
            handle.update(asked(open));
            await settle(1100); // core waits a second for the end of an exit
        }
        expect(box.querySelector('[role=dialog]')!.textContent).toBe('The body');
    });

    it('has let go of what is open when a choice acts, inside the same call', async () => {
        const seen: boolean[] = [];
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'svelte', roles: { menu: KitMenu as Component<KitProps<'menu'>> } }));
        show();
        const box = chatOf().appendChild(document.createElement('div'));
        const asked = { label: 'M', entries: [{ id: 'a', label: 'A' }], onAct: () => { seen.push(document.getElementById('entry') !== null); } };
        const handle = mountMenu(box, { ...asked, open: true, onOpenChange: (open) => handle.update({ ...asked, open }) }, { owner: box });
        await settle();
        document.getElementById('entry')!.click();
        expect(seen, 'the entry was gone when the choice acted').toEqual([false]);
    });
});
