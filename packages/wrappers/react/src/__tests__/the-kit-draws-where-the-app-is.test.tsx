/**
 * A kit of React components is drawn in the app's own tree: what the chat shows reads the
 * contexts the app provides above it, in the chat, in the list of conversations and in a dialog.
 */
import React, { StrictMode, Suspense, createContext, useContext, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { AparteConfig, aparteGlobalConfig, mountButton, mountDialog, mountField, releaseRoles, type AparteKit } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import { AparteChat, AparteConversationList, AparteUi } from '../index';
import { defineKit, useRoleSlot, useText, type KitProps } from '../kit';

/** The same array at every render: a new one draws the rows again, and what a test put beside them goes. */
const ROWS = [{ id: 'a', title: 'One' }];
const Theme = createContext('no app around');
const say = (label: string): ReactNode => <>{label}, {useTheme()}</>;
function useTheme(): string { return useContext(Theme); }

function Button(props: KitProps<'button'>) {
    const slot = useRoleSlot();
    return <button data-aparte-part="root" data-kit="button" data-dir={slot.dir} disabled={props.disabled} onClick={() => props.onAct()}>{say(props.label)}</button>;
}
function Menu(props: KitProps<'menu'>) {
    return <button data-aparte-part="trigger" data-kit="menu" onClick={() => props.onOpenChange(!props.open, 'trigger')}>{say('more')}</button>;
}
function Dialog(props: KitProps<'dialog'>) {
    return props.open ? <div role="dialog" data-kit="dialog" aria-label={props.title}>{say(props.title)}{props.content}</div> : null;
}
function Field(props: KitProps<'field'>) {
    const [text, type] = useText(props);
    return <input data-aparte-part="input" data-kit="field" aria-label={props.label} value={text} onChange={(e) => type(e.target.value)} />;
}
const kit = (name = 'react', button = Button): AparteKit => defineKit({ contract: 1, name, roles: { button, menu: Menu, dialog: Dialog, field: Field } });

/** The kit draws a microtask after core asked, and says it is ready one more later. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const drawn = (root: ParentNode = document) => [...root.querySelectorAll('[data-kit]')].map((el) => el.textContent);
/** A button asked for by something of core inside `host`, as a plugin does. */
function ask(host: Element, label = 'Copy') {
    const box = host.appendChild(document.createElement('div'));
    box.dataset['asked'] = '';
    return { box, handle: mountButton(box, { label, onAct() {} }, { owner: box }) };
}
const chatOf = (root: ParentNode = document) => root.querySelector<HTMLElement>('[data-aparte-chat]')!;

beforeEach(() => { aparteGlobalConfig.setKit(kit()); });
afterEach(async () => {
    cleanup();
    await settle();
    expect(mountedRoles().stray, 'nothing left behind').toEqual([]);
    aparteGlobalConfig.setKit(null);
    document.body.replaceChildren();
});

describe('a context of the app', () => {
    it('is read in the chat, in the list, in an element of <AparteUi> and in a dialog, and followed when it changes', async () => {
        let setTheme: (theme: string) => void = () => {};
        function App() {
            const [theme, set] = useState('day');
            setTheme = set;
            return (
                <Theme.Provider value={theme}>
                    <AparteConversationList conversations={ROWS} />
                    <AparteUi name="aparte-composer-toolbar" />
                    <AparteChat />
                </Theme.Provider>
            );
        }
        render(<StrictMode><App /></StrictMode>);
        await settle();
        const places = [chatOf(), document.querySelector('aparte-conversation-list')!, document.querySelector('aparte-composer-toolbar')!];
        const asked = places.map((place) => ask(place));
        const content = document.createElement('div');
        const dialogBox = chatOf().appendChild(document.createElement('div'));
        mountDialog(dialogBox, { title: 'Sure?', closeLabel: 'Close', content }, { owner: dialogBox });
        const inside = ask(content, 'Inside');
        await settle();
        expect(asked.map(({ box }) => box.textContent)).toEqual(['Copy, day', 'Copy, day', 'Copy, day']);
        expect(dialogBox.textContent).toBe('Sure?, dayInside, day');
        await act(async () => setTheme('night'));
        expect(asked.map(({ box }) => box.textContent)).toEqual(['Copy, night', 'Copy, night', 'Copy, night']);
        expect(inside.box.textContent).toBe('Inside, night');
        act(() => { for (const { handle } of [...asked, inside]) handle.destroy(); releaseRoles(dialogBox); dialogBox.remove(); });
    });

    const Activity = (React as unknown as { Activity?: React.ComponentType<{ mode: 'hidden' | 'visible'; children: ReactNode }> }).Activity;
    it.skipIf(!Activity)('is read by a chat first drawn out of sight, once it shows', async () => {
        const Shown = Activity!;
        const page = (mode: 'hidden' | 'visible') => <Theme.Provider value="day"><Shown mode={mode}><AparteChat /></Shown></Theme.Provider>;
        const { rerender } = render(page('hidden'));
        const { box, handle } = ask(chatOf());
        await settle();
        rerender(page('visible'));
        await settle();
        expect(box.textContent).toBe('Copy, day');
        act(() => handle.destroy());
    });

    it('is read by what core asks for while a Suspense above shows its fallback', async () => {
        let arrive = (): void => {};
        let wait: Promise<void> | null = null;
        function Late({ late }: { late: boolean }) {
            if (late && !wait) wait = new Promise((r) => { arrive = () => { wait = Promise.resolve(); r(); }; });
            if (late && wait && !arrived) throw wait;
            return null;
        }
        let arrived = false;
        const page = (late: boolean) => <Theme.Provider value="day"><Suspense fallback="…"><AparteChat /><Late late={late} /></Suspense></Theme.Provider>;
        const { rerender } = render(page(false));
        await settle();
        rerender(page(true));
        const { box, handle } = ask(chatOf());
        await settle();
        await act(async () => { arrived = true; arrive(); });
        await settle();
        expect(box.textContent).toBe('Copy, day');
        act(() => handle.destroy());
    });

    it('is not there for a tag written by hand: the kit draws all the same', async () => {
        const chat = document.body.appendChild(document.createElement('div'));
        chat.setAttribute('data-aparte-chat', '');
        const { box, handle } = ask(chat);
        await settle();
        expect(box.textContent).toBe('Copy, no app around');
        act(() => handle.destroy());
    });
});

describe('the kit', () => {
    it('given after the chat, taken away and given back, draws what is on the screen each time', async () => {
        aparteGlobalConfig.setKit(null);
        render(<Theme.Provider value="day"><AparteChat /></Theme.Provider>);
        const { box, handle } = ask(chatOf());
        expect(box.querySelector('.aparte-n-btn')).not.toBeNull();
        act(() => aparteGlobalConfig.setKit(kit()));
        await settle();
        expect(drawn(box)).toEqual(['Copy, day']);
        expect(box.querySelectorAll('button')).toHaveLength(1);
        act(() => aparteGlobalConfig.setKit(null));
        await settle();
        expect(box.querySelector('.aparte-n-btn')).not.toBeNull();
        expect(drawn(box)).toEqual([]);
        act(() => aparteGlobalConfig.setKit(kit()));
        await settle();
        expect(drawn(box)).toEqual(['Copy, day']);
        act(() => handle.destroy());
    });

    it('two chats, two configs: each its own kit, in its own place', async () => {
        const configOf = (name: string) => {
            const config = new AparteConfig();
            config.setKit(kit(name, (props: KitProps<'button'>) => <button data-aparte-part="root" data-kit={name}>{say(`${name} ${props.label}`)}</button>));
            return config;
        };
        const [left, right] = [configOf('left'), configOf('right')];
        render(<>
            <Theme.Provider value="day"><div id="l"><AparteChat config={left} /></div></Theme.Provider>
            <Theme.Provider value="night"><div id="r"><AparteChat config={right} /></div></Theme.Provider>
        </>);
        await settle();
        const asked = ['#l', '#r'].map((id) => ask(chatOf(document.querySelector(id)!)));
        await settle();
        expect(asked.map(({ box }) => box.textContent)).toEqual(['left Copy, day', 'right Copy, night']);
        act(() => { for (const { handle } of asked) handle.destroy(); });
    });

    it('unmounted and mounted again five times, the chat leaves nothing behind', async () => {
        const page = <StrictMode><Theme.Provider value="day"><AparteChat /><AparteConversationList conversations={ROWS} /></Theme.Provider></StrictMode>;
        const before = mountedRoles().live;
        for (let i = 0; i < 5; i++) {
            const { unmount } = render(page);
            ask(chatOf());
            await settle();
            unmount();
            await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
            expect(mountedRoles()).toMatchObject({ live: before, stray: [] });
        }
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
    });
});

describe('the classes of a kit', () => {
    it('go with it, for the few elements core draws itself', () => {
        const classes = { button: { root: 'mine' } };
        expect(defineKit({ contract: 1, name: 'react', roles: {}, classes }).classes).toEqual(classes);
        expect(kit().classes).toBeUndefined();
    });
});

describe('a server', () => {
    it('draws no role in what it sends, and the page hydrates without a word', async () => {
        const page = <StrictMode><Theme.Provider value="day"><AparteChat messages={[{ id: 'm', role: 'assistant', content: 'Hello', timestamp: 0 }]} /></Theme.Provider></StrictMode>;
        const html = renderToString(page);
        expect(html).not.toContain('data-aparte-role');
        const container = document.body.appendChild(document.createElement('div'));
        container.innerHTML = html;
        const errors: unknown[] = [];
        let root: Root;
        await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: (e) => { errors.push(e); } }); });
        await settle();
        expect(errors).toEqual([]);
        expect(container.querySelector('aparte-composer-send [data-kit]')!.textContent).toBe('Send, day');
        act(() => root.unmount());
    });
});

describe('a component', () => {
    it('that throws as it draws leaves the browser\'s element, and its neighbour lives', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        aparteGlobalConfig.setKit(kit('react', (props: KitProps<'button'>) => {
            if (props.label === 'Bad') throw new Error('no');
            return <Button {...props} />;
        }));
        render(<AparteChat />);
        const [bad, good] = [ask(chatOf(), 'Bad'), ask(chatOf(), 'Good')];
        await settle();
        expect(bad.box.querySelector('.aparte-n-btn')!.textContent).toBe('Bad');
        expect(good.box.textContent).toBe('Good, no app around');
        act(() => { bad.handle.destroy(); good.handle.destroy(); });
        warn.mockRestore();
        error.mockRestore();
    });

    it('that keeps the body of a closed dialog has it back when it opens again', async () => {
        function Kept({ open, title, content }: KitProps<'dialog'>) {
            return <div role="dialog" aria-label={title} hidden={!open}>{content}</div>;
        }
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'react', roles: { dialog: Kept } }));
        render(<AparteChat />);
        const box = chatOf().appendChild(document.createElement('div'));
        const content = document.createElement('p');
        content.textContent = 'The body';
        const ask = (open: boolean) => ({ title: 'D', closeLabel: 'x', content, open, onOpenChange() {} });
        const handle = mountDialog(box, ask(true), { owner: box });
        for (const open of [false, true]) {
            await settle();
            act(() => handle.update(ask(open)));
            await act(async () => { await new Promise((r) => setTimeout(r, 1100)); }); // core waits a second for the end of an exit
        }
        expect(box.querySelector('[role=dialog]')!.textContent).toBe('The body');
        act(() => handle.destroy());
    });

    it('types without waiting for core, and shows what core pushes after that', async () => {
        render(<AparteChat />);
        const box = chatOf().appendChild(document.createElement('div'));
        const told: string[] = [];
        const field = (value: string) => ({ label: 'Name', value, onValue: (text: string) => { told.push(text); } });
        const handle = mountField(box, field('One'), { owner: box });
        await settle();
        const input = box.querySelector('input')!;
        expect(input.value).toBe('One');
        fireEvent.change(input, { target: { value: 'One two' } });
        expect(input.value).toBe('One two');
        expect(told).toEqual(['One two']);
        act(() => handle.update(field('Three')));
        await settle();
        expect(input.value).toBe('Three');
        act(() => handle.destroy());
    });

    it('asked for and taken back in the same turn was never there', async () => {
        render(<AparteChat />);
        const { box, handle } = ask(chatOf());
        handle.destroy();
        await settle();
        expect(drawn(box)).toEqual([]);
    });

    it('outside a chat, a hook of the kit says where it belongs', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => render(<Button {...({ label: 'Copy' } as KitProps<'button'>)} />)).toThrow(/for a component of a kit/);
        error.mockRestore();
    });

    it('has let go of what is open when a choice acts, inside the same call', async () => {
        const seen: boolean[] = [];
        function Open(props: KitProps<'menu'>) {
            return <div data-kit="menu">{props.open && <button id="entry" onClick={() => props.onAct('a')}>A</button>}</div>;
        }
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'react', roles: { menu: Open } }));
        render(<AparteChat />);
        const { mountMenu } = await import('@aparte/core');
        const box = chatOf().appendChild(document.createElement('div'));
        const handle = mountMenu(box, { label: 'M', open: true, entries: [{ id: 'a', label: 'A' }], onOpenChange: (open) => handle.update({ label: 'M', open, entries: [], onAct() {} }), onAct: () => seen.push(document.getElementById('entry') !== null) }, { owner: box });
        await settle();
        document.getElementById('entry')!.click();
        expect(seen, 'the entry was gone when the choice acted').toEqual([false]);
        act(() => handle.destroy());
    });
});
