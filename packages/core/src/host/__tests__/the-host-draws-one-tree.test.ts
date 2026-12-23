/**
 * The host of a wrapper keeps no transcript of its own: it draws the chat's one tree, and hands the
 * framework its path. A binding with no framework here: a variable.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/index.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0)) u(); document.body.innerHTML = ''; });

const user = (id: string): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1 });
const reply = (id: string): AparteMessage => ({ id, role: 'assistant', timestamp: 2, status: 'streaming', segments: [{ id: `${id}-s`, type: 'text', content: '' }] });
const said = (m: AparteMessage): string => (m.segments ?? []).map((s) => (s as { content: string }).content).join('') || (m.content ?? '');

function chat() {
    const el = document.createElement('div');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    el.append(viewport);
    document.body.append(el);
    const state = { list: [] as AparteMessage[] };
    const setMessages = vi.fn((list: AparteMessage[]) => { state.list = list; });
    const host = new AparteChatHost({
        hostId: 'chat', host: el, viewport, setMessages,
        getMessages: () => state.list, afterRender: (cb: () => void) => { queueMicrotask(cb); },
    } as never);
    return { host, viewport, state, setMessages, bind: () => { undo.push(host.bind()); } };
}

describe('a wrapper’s host', () => {
    it('carries into the chat what was written before it was bound', () => {
        const { host, viewport, bind } = chat();
        host.appendMessage(user('early'));
        host.updateMessage('early', { note: 'kept' });
        bind();
        expect(viewport.getMessages()).toMatchObject([{ id: 'early', note: 'kept' }]);
        expect(host.getMessages()).toMatchObject([{ id: 'early', note: 'kept' }]);
    });

    it('says its turns before it is bound', async () => {
        const { host, viewport } = chat();
        const heard: string[] = [];
        for (const type of ['start', 'done']) viewport.parentElement!.addEventListener(`aparte-message-${type}`, () => heard.push(type));
        await host.streamTokens('m', (async function* () { yield 'hi'; })());
        expect(heard).toEqual(['start', 'done']);
    });

    it('hands back the very message it was given', () => {
        const { host, viewport, bind } = chat();
        bind();
        const given = user('mine');
        host.appendMessage(given);
        expect(host.getMessages()[0]).toBe(given);
        expect(viewport.getMessages()[0]).toBe(given);
    });

    it('renders the framework once for a hundred chunks in a frame', async () => {
        const { host, state, setMessages, bind } = chat();
        bind();
        host.appendMessage(user('q'));
        host.appendMessage(reply('r'));
        setMessages.mockClear();
        for (let i = 0; i < 100; i++) host.appendToSegment('r-s', 'x');
        expect(setMessages).not.toHaveBeenCalled();
        expect(said(host.getMessages()[1]!)).toHaveLength(100);
        await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
        expect(setMessages).toHaveBeenCalledTimes(1);
        expect(said(state.list[1]!)).toHaveLength(100);
    });

    it('takes the parent’s list as it is: what it no longer holds is out of the chat', () => {
        const { host, viewport, state, bind } = chat();
        bind();
        for (const id of ['a', 'b', 'c']) host.appendMessage(user(id));
        state.list = [state.list[2]!, state.list[0]!];
        host.appendMessage(user('d'));
        expect(viewport.getMessages().map((m) => m.id)).toEqual(['c', 'a', 'd']);
        expect(state.list.map((m) => m.id)).toEqual(['c', 'a', 'd']);
        expect(viewport.exportTree().messages.map((n) => n.message.id)).not.toContain('b');
    });
});

describe('what was read', () => {
    it('stays as it was, for a message the framework was handed by a retry or a branch', () => {
        const { host, state, bind } = chat();
        bind();
        host.appendMessage(user('q'));
        host.appendMessage({ ...reply('r'), status: 'completed' });
        host.addSiblingOf('r', { id: 'r2', role: 'assistant', timestamp: 3, status: 'pending' });
        const handed = state.list;
        const kept = structuredClone(handed);
        host.updateMessage('r2', { status: 'completed', note: 'later' });
        host.updateMessage('q', { metadata: { pin: 1 } });
        host.syncRepoFromMessages();
        expect(handed).toEqual(kept);
        expect(state.list).not.toBe(handed);
    });

    it('text written by hand is whole on screen, whatever the framework renders within the frame', () => {
        const { host, viewport, state, bind } = chat();
        bind();
        host.appendMessage(user('q'));
        host.appendMessage({ id: 'r', role: 'assistant', timestamp: 2 });
        // What a framework does after each render: its bubble, then the host's sync.
        const render = (): void => {
            for (const m of state.list) {
                if (viewport.querySelector(`[message-id="${m.id}"]`)) continue;
                const bubble = document.createElement('aparte-chat-bubble');
                bubble.setAttribute('message-id', m.id);
                bubble.setAttribute('data-role', m.role);
                viewport.querySelector('.aparte-messages-wrapper')!.append(bubble);
            }
            host.syncBubbles();
        };
        render();
        host.addSegment({ id: 's', type: 'text', content: '' });
        host.appendToSegment('s', 'Hello');
        render();
        host.appendToSegment('s', ' world');
        render();
        host.appendToSegment('s', ' and all');
        expect(viewport.querySelector('[data-segment-id="s"]')!.textContent!.trim()).toBe('Hello world and all');
    });
});
