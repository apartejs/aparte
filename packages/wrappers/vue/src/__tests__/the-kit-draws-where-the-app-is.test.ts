/**
 * A kit of Vue components is drawn where the wrapper is: what the chat shows reads what the app
 * provides above it, in the chat, in the list of conversations and in a dialog. React's suite of
 * the same name says the same of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, createSSRApp, defineComponent, h, inject, nextTick, provide, ref, type App, type Component, type Ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { AparteConfig, aparteGlobalConfig, mountButton, mountDialog, mountMenu, registerAllComponents, type AparteKit } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import AparteChat from '../components/AparteChat.vue';
import AparteUi from '../components/AparteUi.vue';
import { defineKit, useRoleSlot } from '../kit';

registerAllComponents();

const THEME = 'theme';
const useTheme = (): Ref<string> => inject(THEME, ref('no app around'));

const Button = defineComponent({
    props: { label: { type: String, required: true }, disabled: Boolean, onAct: { type: Function, required: true } },
    setup(props) {
        const [theme, slot] = [useTheme(), useRoleSlot()];
        return () => {
            if (props.label === 'Bad') throw new Error('no');
            return h('button', { 'data-aparte-part': 'root', 'data-kit': 'button', 'data-dir': slot.dir, disabled: props.disabled, onClick: () => props.onAct() }, `${props.label}, ${theme.value}`);
        };
    },
});
const Dialog = defineComponent({
    props: { open: Boolean, title: { type: String, required: true }, content: { type: Object, default: null } },
    setup(props) {
        const theme = useTheme();
        return () => (props.open ? h('div', { role: 'dialog', 'data-kit': 'dialog', 'aria-label': props.title }, [`${props.title}, ${theme.value}`, props.content && h(props.content as Component)]) : null);
    },
});
// The rest of what a role is told is nobody's attribute here.
for (const component of [Button, Dialog]) component.inheritAttrs = false;
const kit = (name = 'vue', button: Component = Button): AparteKit => defineKit({ contract: 1, name, roles: { button, dialog: Dialog } });

const settle = (ms = 20): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const drawn = (root: ParentNode): (string | null)[] => [...root.querySelectorAll('[data-kit]')].map((el) => el.textContent);
/** A button asked for by something of core inside `host`, as a plugin does. */
function ask(host: Element, label = 'Copy') {
    const box = host.appendChild(document.createElement('div'));
    return { box, handle: mountButton(box, { label, onAct() {} }, { owner: box }) };
}
const chatOf = (root: ParentNode = document): HTMLElement => root.querySelector<HTMLElement>('[data-aparte-chat]')!;

let apps: App[] = [];
function show(render: () => unknown, theme?: Ref<string>, into: HTMLElement = document.body.appendChild(document.createElement('div'))): HTMLElement {
    const app = createApp({ setup() { if (theme) provide(THEME, theme); return render; } });
    app.mount(into);
    apps.push(app);
    return into;
}

beforeEach(() => { aparteGlobalConfig.setKit(kit()); });
afterEach(async () => {
    for (const app of apps) app.unmount();
    apps = [];
    document.body.replaceChildren();
    await settle(150);
    expect(mountedRoles().stray, 'nothing left behind').toEqual([]);
    aparteGlobalConfig.setKit(null);
});

describe('what the app provides', () => {
    it('is read in the chat, in the list, and in a dialog, and followed when it changes', async () => {
        const theme = ref('day');
        show(() => [h(AparteUi, { name: 'aparte-conversation-list' }), h(AparteChat)], theme);
        await settle();
        const asked = [chatOf(), document.querySelector('aparte-conversation-list')!].map((place) => ask(place));
        const content = document.createElement('div');
        const box = chatOf().appendChild(document.createElement('div'));
        mountDialog(box, { title: 'Sure?', closeLabel: 'Close', open: true, content }, { owner: box });
        const inside = ask(content, 'Inside');
        await settle();
        expect(asked.map((one) => one.box.textContent)).toEqual(['Copy, day', 'Copy, day']);
        expect(box.textContent).toBe('Sure?, dayInside, day');
        theme.value = 'night';
        await nextTick();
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
        show(() => h(AparteChat), ref('day'));
        const { box } = ask(chatOf());
        expect(box.querySelector('.aparte-n-btn')).not.toBeNull();
        for (const now of [kit(), null, kit()]) {
            aparteGlobalConfig.setKit(now);
            await settle();
            expect(box.querySelectorAll('button')).toHaveLength(1);
            expect(drawn(box)).toEqual(now ? ['Copy, day'] : []);
        }
    });

    it('two chats, two configs: each its own kit, in its own place', async () => {
        const configOf = (name: string): AparteConfig => {
            const config = new AparteConfig();
            const Named = defineComponent({ props: { label: String }, inheritAttrs: false, setup(props) { const theme = useTheme(); return () => h('button', { 'data-aparte-part': 'root', 'data-kit': name }, `${name} ${props.label}, ${theme.value}`); } });
            config.setKit(kit(name, Named));
            return config;
        };
        const places = [['left', 'day'], ['right', 'night']].map(([name, theme]) => {
            const config = configOf(name!);
            return show(() => h(AparteChat, { config }), ref(theme!));
        });
        await settle();
        const asked = places.map((place) => ask(chatOf(place)));
        await settle();
        expect(asked.map((one) => one.box.textContent)).toEqual(['left Copy, day', 'right Copy, night']);
    });

    it('unmounted and mounted again five times, the chat leaves nothing behind', async () => {
        const before = mountedRoles().live;
        for (let i = 0; i < 5; i++) {
            const place = show(() => [h(AparteUi, { name: 'aparte-conversation-list', props: { conversations: [{ id: 'a', title: 'One' }] } }), h(AparteChat)], ref('day'));
            ask(chatOf(place));
            await settle();
            apps.pop()!.unmount();
            await settle(150);
            expect(mountedRoles()).toMatchObject({ live: before, stray: [] });
        }
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
    });

    it('does not show in what a server renders, and the page hydrates without a word', async () => {
        const page = (): App => createSSRApp({ render: () => h(AparteChat, { messages: [{ id: 'm', role: 'assistant', content: 'Hello', timestamp: 0 }] }) });
        const html = await renderToString(page());
        expect(html).not.toContain('data-aparte-role');
        const heard = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}));
        const container = document.body.appendChild(document.createElement('div'));
        container.innerHTML = html;
        const app = page();
        app.mount(container);
        apps.push(app);
        await settle();
        expect(heard.flatMap((spy) => spy.mock.calls)).toEqual([]);
        for (const spy of heard) spy.mockRestore();
        expect(container.querySelector('aparte-composer-send [data-kit]')!.textContent).toBe('Send, no app around');
    });
});

describe('a component', () => {
    it('that throws as it draws leaves the browser\'s element, and its neighbour lives', async () => {
        const heard = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}));
        show(() => h(AparteChat));
        const [bad, good] = [ask(chatOf(), 'Bad'), ask(chatOf(), 'Good')];
        await settle();
        expect(bad.box.querySelector('.aparte-n-btn')!.textContent).toBe('Bad');
        expect(good.box.textContent).toBe('Good, no app around');
        for (const spy of heard) spy.mockRestore();
    });

    it('keeps what a copy selects, while the choice of an open menu acts', async () => {
        // The focus trap of a menu Vue has not drawn away yet hears of no focus until it has.
        const heard: string[] = [];
        const trap = (): void => { heard.push('focusin'); };
        const Menu = defineComponent({
            props: { open: Boolean, onAct: { type: Function, required: true } }, inheritAttrs: false,
            setup: (props) => () => (props.open ? h('button', { id: 'entry', onClick: () => props.onAct('a') }, 'A') : null),
        });
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'vue', roles: { menu: Menu } }));
        show(() => h(AparteChat));
        const field = document.body.appendChild(document.createElement('input'));
        const box = chatOf().appendChild(document.createElement('div'));
        const asked = { label: 'M', entries: [{ id: 'a', label: 'A' }], onAct: () => field.focus() };
        const handle = mountMenu(box, { ...asked, open: true, onOpenChange: (open) => handle.update({ ...asked, open }) }, { owner: box });
        await settle();
        document.addEventListener('focusin', trap);
        document.getElementById('entry')!.click();
        expect(document.activeElement).toBe(field);
        expect(heard).toEqual([]);
        await settle();
        field.blur();
        field.focus();
        expect(heard, 'and hears again after').toEqual(['focusin']);
        document.removeEventListener('focusin', trap);
    });
});
