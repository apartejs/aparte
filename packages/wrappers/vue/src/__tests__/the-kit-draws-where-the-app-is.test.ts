/**
 * A kit of Vue components is drawn where the wrapper is: what the chat shows reads what the app
 * provides above it, in the chat, in the list of conversations and in a dialog. React's suite of
 * the same name says the same of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, createSSRApp, defineComponent, h, inject, nextTick, provide, ref, type App, type Component, type Ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { AparteConfig, aparteGlobalConfig, mountButton, mountDialog, mountMenu, registerAllComponents, type AparteKit } from '@aparte/core/all';
import { mountedRoles } from '@aparte/core/kit';
import AparteChat from '../components/AparteChat.vue';
import AparteUi from '../components/AparteUi.vue';
import { defineKit, useRoleSlot } from '../kit';
import KitButton from './KitButton.vue';
import KitDialog from './KitDialog.vue';

registerAllComponents();

const THEME = 'theme';
const kit = (name = 'vue', button: Component = KitButton): AparteKit => defineKit({ contract: 1, name, roles: { button, dialog: KitDialog } });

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
            const Named = defineComponent({ props: { label: String }, inheritAttrs: false, setup(props) { const theme = inject(THEME, ref('')); return () => h('button', { 'data-aparte-part': 'root', 'data-kit': name }, `${name} ${props.label}, ${theme.value}`); } });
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

    it('draws again with the icons and the reading direction of the moment, also deep in the kit', async () => {
        // It takes no prop, as a provider of a library around the button: Vue has no other reason to draw it again.
        const Deep = defineComponent({ setup() { const slot = useRoleSlot(); return () => h('i', { 'data-dir': slot.dir, innerHTML: slot.icon('copy') }); } });
        const Around = defineComponent({ props: { label: String }, inheritAttrs: false, setup: (props) => () => h('button', { 'data-aparte-part': 'root', 'data-kit': 'deep' }, [props.label, h(Deep)]) });
        aparteGlobalConfig.setKit(kit('deep', Around));
        show(() => h(AparteChat));
        const { box, handle } = ask(chatOf());
        await settle();
        const deep = (): HTMLElement => box.querySelector('i')!;
        expect(deep().dataset['dir']).toBe('ltr');
        chatOf().style.direction = 'rtl';
        const before = aparteGlobalConfig.getIconProvider();
        aparteGlobalConfig.setIconProvider({ copy: () => '<b>mine</b>' });
        handle.update({ label: 'Copied', onAct() {} });
        await settle();
        expect(deep().dataset['dir']).toBe('rtl');
        expect(deep().innerHTML).toBe('<b>mine</b>');
        aparteGlobalConfig.setIconProvider(before);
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

describe('the classes of a kit', () => {
    it('go with it, for the few elements core draws itself', () => {
        const classes = { button: { root: 'mine' } };
        expect(defineKit({ contract: 1, name: 'vue', roles: {}, classes }).classes).toEqual(classes);
        expect(kit().classes).toBeUndefined();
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

    it('whose click throws keeps its place, and the error is the app\'s', async () => {
        const heard = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}));
        const reported = vi.fn();
        vi.stubGlobal('reportError', reported);
        const Clumsy = defineComponent({ setup: () => () => h('button', { 'data-kit': 'button', onClick() { throw new Error('mine'); } }, 'Press') });
        aparteGlobalConfig.setKit(kit('vue', Clumsy));
        show(() => h(AparteChat));
        const { box } = ask(chatOf());
        await settle();
        box.querySelector('button')!.click();
        await settle();
        expect(reported).toHaveBeenCalledWith(expect.objectContaining({ message: 'mine' }));
        expect(drawn(box)).toEqual(['Press']);
        vi.unstubAllGlobals();
        for (const spy of heard) spy.mockRestore();
    });

    it('outside a chat, `useRoleSlot()` says where it belongs', () => {
        const Lost = defineComponent({ setup() { useRoleSlot(); return () => null; } });
        const app = createApp(Lost);
        app.config.warnHandler = () => {};
        expect(() => app.mount(document.createElement('div'))).toThrow(/for a component of a kit/);
    });

    it('that keeps the body of a closed dialog has it back when it opens again', async () => {
        show(() => h(AparteChat));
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
        expect(box.querySelector('[role=dialog]')!.textContent).toContain('The body');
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
