/**
 * The events of a chat are said in one place, once: by its transcript, or by the wrapper's host
 * while one is bound. An app that listens on the page hears each exactly once.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../../index.js';
import { turnHarness } from '../../__tests__/turn-harness.js';
import { AparteChatHost } from '../../host/aparte-chat-host.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/index.js';
import { ChatStore } from '../chat-store.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0)) u(); document.body.innerHTML = ''; });

/** Every `aparte-message-*` heard on the page: its name, where it came from, the chat it names. */
function heard() {
    const events: [string, EventTarget | null, string | undefined][] = [];
    for (const name of ['start', 'done']) {
        const on = (e: Event): void => { events.push([name, e.target, (e as CustomEvent<{ targetId?: string }>).detail.targetId]); };
        window.addEventListener(`aparte-message-${name}`, on);
        undo.push(() => window.removeEventListener(`aparte-message-${name}`, on));
    }
    return events;
}

describe('the events of a turn', () => {
    it('in vanilla, leave from the transcript', async () => {
        const events = heard();
        const h = turnHarness();
        undo.push(() => h.dispose());
        await h.send('hello');
        expect(events).toEqual([['start', h.chat, h.chat.id], ['done', h.chat, h.chat.id]]);
    });

    it('under a wrapper, leave once, from its host, with its id', async () => {
        const events = heard();
        const el = document.createElement('div');
        el.id = 'wrapped';
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        el.append(viewport);
        document.body.append(el);
        let list: AparteMessage[] = [];
        const host = new AparteChatHost({
            hostId: 'wrapped', host: el, viewport, getMessages: () => list,
            setMessages: (next: AparteMessage[]) => { list = next; }, afterRender: (cb: () => void) => { queueMicrotask(cb); },
        } as never);
        undo.push(host.bind());
        const h = turnHarness({ target: el });
        undo.push(() => h.dispose());
        await h.send('hello');
        expect(events).toEqual([['start', el, 'wrapped'], ['done', el, 'wrapped']]);
    });
});

it('a voice taken is given back', () => {
    const store = new ChatStore(() => ({ getStreamBlocks: () => [], getSegmentDefaults: () => undefined }));
    const said: string[] = [];
    store.say('nobody', {});
    store.speakThrough((type) => said.push(`transcript ${type}`));
    const giveBack = store.speakThrough((type) => said.push(`host ${type}`));
    store.say('one', {});
    giveBack();
    store.say('two', {});
    expect(said).toEqual(['host one', 'transcript two']);
});
