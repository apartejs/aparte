/** A conversation on the phone: what is written, what an app that dies leaves, what comes back. */
import { Activity, StrictMode, useState, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createChatSession, linkConversation, type AparteChatSession, type AparteConversation } from '@aparte/core/logic';
import { keyValueStorage } from '../index.js';
import { W, App, appState, config, killed, managerOn, memory, onDisk, only, say, settle, wait } from './harness.js';

const talk = (id: string, updatedAt = 1): AparteConversation => ({ id, title: id, createdAt: 1, updatedAt, messages: [] });

describe('the store', () => {
    test('writes go one after the other', async () => {
        const store = memory(1);
        const adapter = keyValueStorage(store);
        await adapter.save(talk('a'));
        await Promise.all(Array.from({ length: 20 }, () => adapter.update!('a', (kept) => ({ ...kept!, updatedAt: kept!.updatedAt + 1 }))));
        expect((await adapter.loadAll())[0]!.updatedAt).toBe(21);
        expect(JSON.parse(store.rows.get('aparte:index')!)).toEqual(['a']);
    });

    test('two adapters over one store take their turn too', async () => {
        const store = memory(1);
        await Promise.all([keyValueStorage(store).save(talk('a')), keyValueStorage(store).save(talk('b'))]);
        expect(JSON.parse(store.rows.get('aparte:index')!)).toEqual(['a', 'b']);
    });

    test('a row that cannot be read is left where it is', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const store = memory();
        const adapter = keyValueStorage(store);
        for (const id of ['cut', 'refused', 'whole']) await adapter.save(talk(id));
        const half = store.rows.get('aparte:cut')!.slice(0, 12);
        store.rows.set('aparte:cut', half);
        // What AsyncStorage does on Android with a row over 2 MB.
        const { getItem } = store;
        store.getItem = async (key) => { if (key === 'aparte:refused') throw new Error('Row too big to fit into CursorWindow'); return getItem(key); };
        expect((await adapter.loadAll()).map(({ id }) => id)).toEqual(['whole']);
        expect(warn).toHaveBeenCalledTimes(2);
        const change = jest.fn(() => null);
        await expect(adapter.update!('cut', change)).rejects.toThrow();
        await expect(adapter.update!('refused', change)).rejects.toThrow(/Row too big/);
        expect(change).not.toHaveBeenCalled();
        expect(store.rows.get('aparte:cut')).toBe(half);
        expect(store.rows.has('aparte:refused')).toBe(true);
        // The others are written as before.
        await adapter.update!('whole', (kept) => ({ ...kept!, title: 'new' }));
        expect((await adapter.loadAll())[0]!.title).toBe('new');
        warn.mockRestore();
    });

    test('a conversation the store has no more: `change` is told so, and what it answers is written', async () => {
        // MMKV, behind the three functions, says `undefined`.
        for (const nothing of [null, undefined]) {
            const adapter = keyValueStorage({ ...memory(), getItem: async () => nothing as null });
            const change = jest.fn(() => null);
            await adapter.update!('gone', change);
            expect(change).toHaveBeenCalledWith(null);
            expect(await adapter.loadAll()).toEqual([]);
        }
    });

    test('deleting removes the index first', async () => {
        const store = memory();
        const adapter = keyValueStorage(store);
        await adapter.save(talk('a'));
        // Killed between the two.
        store.removeItem = () => Promise.reject(new Error('killed'));
        await expect(adapter.delete('a')).rejects.toThrow('killed');
        expect(await keyValueStorage(store).loadAll()).toEqual([]);
    });
});

describe('a session kept on the phone', () => {
    test('clearing the thread, then starting again: it does not come back', async () => {
        const store = memory();
        const session = createChatSession({ config: config() });
        const link = linkConversation(session, managerOn(store));
        await link.ready;
        await session.send('hi');
        await link.save();
        expect(onDisk(store)).toContain('End.');
        session.setMessages([]);
        await link.save();
        session.dispose();
        await wait(20);
        const again = managerOn(killed(store));
        await again.init();
        expect(again.conversations.flatMap(({ messages }) => messages)).toEqual([]);
    });

    test('the app is killed while a reply is written', async () => {
        const store = memory();
        await render(<App store={store} />);
        await settle();
        await say('slow');
        await screen.findByText(/Start/);
        expect(onDisk(store)).not.toContain('Start');
        await appState('background');
        await waitFor(() => expect(onDisk(store)).toContain('Start'));
        expect(onDisk(store)).toContain('"interrupted":"page"');
        const disk = killed(store);
        await screen.unmount();
        await render(<App store={disk} id={only(disk)} />);
        await screen.findByText('slow');
        await screen.findByText(/Start/);
        expect(screen.getByText(W.responseInterrupted)).toBeOnTheScreen();
        expect(await screen.findByLabelText(W.retry)).toBeOnTheScreen();
    });

    test('an app that leaves the screen does not stop the reply', async () => {
        const store = memory();
        const signals: AbortSignal[] = [];
        let session!: AparteChatSession;
        await render(<App store={store} bench={{ signals }} hold={(one) => { session = one; }} />);
        await settle();
        await say('soon');
        await screen.findByText(/Start/);
        await appState('background');
        await appState('active');
        await screen.findByText(/End\./);
        await screen.findByLabelText(W.sendButton);
        expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
        expect(session.getMessages().at(-1)).toMatchObject({ status: 'completed' });
        expect(session.getMessages().at(-1)!.interrupted).toBeUndefined();
        await waitFor(() => expect(onDisk(store)).toContain('End.'));
        expect(onDisk(store)).not.toContain('"interrupted":"page"');
    });

    test('a session with no ReadableStream says what it needs', async () => {
        const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const kept = Object.getOwnPropertyDescriptor(globalThis, 'ReadableStream')!;
        delete (globalThis as { ReadableStream?: unknown }).ReadableStream;
        try {
            await expect(render(<App store={memory()} />)).rejects.toThrow(/Expo 58\.1/);
        } finally {
            Object.defineProperty(globalThis, 'ReadableStream', kept);
            quiet.mockRestore();
        }
    });

    test('an unmounted chat cuts its request', async () => {
        const store = memory();
        const signals: AbortSignal[] = [];
        const listened = jest.spyOn(Object.getPrototypeOf(managerOn(store)) as { subscribe(): unknown }, 'subscribe');
        let session!: AparteChatSession;
        await render(<StrictMode><App store={store} bench={{ signals }} hold={(one) => { session = one; }} /></StrictMode>);
        await settle();
        // Drawn twice, mounted twice: one session is kept, and it lives.
        expect(listened).toHaveBeenCalledTimes(1);
        expect(session.disposed).toBe(false);
        await say('slow');
        await screen.findByText(/Start/);
        expect(signals).toHaveLength(1);
        await screen.unmount();
        await waitFor(() => expect(session.disposed).toBe(true));
        expect(signals[0]!.aborted).toBe(true);
        await waitFor(() => expect(onDisk(store)).toContain('Start'));
        expect(onDisk(store)).toContain('"interrupted":"page"');
        listened.mockRestore();
    });

    test('hidden, then shown again: the same conversation, and what was being typed', async () => {
        const store = memory();
        let flip!: (mode: 'visible' | 'hidden') => void;
        const Tabs = (): ReactNode => {
            const [mode, set] = useState<'visible' | 'hidden'>('visible');
            flip = set;
            return <Activity mode={mode}><App store={store} /></Activity>;
        };
        await render(<Tabs />);
        await settle();
        await say('hi');
        await screen.findByText('End.');
        await settle();
        await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), 'half typed');
        await act(async () => { flip('hidden'); await wait(20); });
        await act(async () => { flip('visible'); await wait(40); });
        await screen.findByText('End.');
        expect(screen.getByLabelText(W.inputPlaceholder)).toHaveDisplayValue('half typed');
        expect(JSON.parse(store.rows.get('aparte:index')!)).toHaveLength(1);
    });

    test('a message sent before the conversation is read comes after it, and stays in the box until then', async () => {
        const store = memory();
        await render(<App store={store} />);
        await settle();
        await say('hi');
        await screen.findByText('End.');
        await settle();
        await screen.unmount();
        await settle();
        const slow = memory(60, new Map(store.rows));
        let session!: AparteChatSession;
        await render(<App store={slow} id={only(store)} hold={(one) => { session = one; }} />);
        await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), 'before');
        const send = screen.getByLabelText(W.sendButton);
        await act(async () => { send.props.onClick(); send.props.onClick(); await Promise.resolve(); });
        expect(session.getMessages()).toHaveLength(0);
        expect(screen.getByLabelText(W.inputPlaceholder)).toHaveDisplayValue('before');
        expect(screen.getByLabelText(W.sendButton)).toBeDisabled();
        await waitFor(() => expect(session.getMessages().filter(({ role }) => role === 'user').map(({ content }) => content)).toEqual(['hi', 'before']), { timeout: 3000 });
        // The session has it before the screen is drawn again.
        expect(await screen.findByText('before')).toBeOnTheScreen();
        expect(screen.getByLabelText(W.inputPlaceholder)).toHaveDisplayValue('');
        await screen.findByLabelText(W.sendButton);
        await settle(150);
        expect(session.getMessages().filter(({ content }) => content === 'before')).toHaveLength(1);
    });
});
