// @vitest-environment jsdom
/**
 * With a long conversation on screen, what a change costs goes with what it changes, and not with how many messages
 * there are. Counted, not timed: the searches in the page each message makes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig } from '../../../config/aparte-config.js';
import { attachConfig } from '../../../config/config-context.js';
import type { AparteChat } from '../../chat/aparte-chat.js';
import type { AparteMessage } from '../../../types/index.js';

let searches = 0;
beforeEach(() => {
    searches = 0;
    for (const name of ['querySelector', 'querySelectorAll', 'closest'] as const) {
        const real = Element.prototype[name] as (this: Element, selector: string) => unknown;
        vi.spyOn(Element.prototype, name).mockImplementation(function (this: Element, selector: string) { searches++; return real.call(this, selector); } as never);
    }
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

const thread = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `line ${i}`, timestamp: 1, status: 'completed' }) as AparteMessage);
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 20));

/** How many searches `act` makes, with `n` messages on screen. */
async function costOf(n: number, act: (config: AparteConfig, chat: AparteChat) => void): Promise<number> {
    const config = new AparteConfig();
    config.setKit(null);
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }, { id: 'm2', name: 'M2' }], chat: async () => '', continueRequest: (r: unknown) => r } as never);
    const chat = document.createElement('aparte-chat') as AparteChat;
    attachConfig(chat, config);
    document.body.append(chat);
    chat.viewport!.setMessages(thread(n));
    await settle();
    searches = 0;
    act(config, chat);
    await settle();
    const made = searches;
    chat.remove();
    return made;
}

describe('a long conversation on screen', () => {
    it('choosing a model asks nothing of the messages it does not change', async () => {
        const choose = (config: AparteConfig): void => config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm2' });
        await costOf(1, choose); // the icons are read once
        expect(await costOf(60, choose)).toBe(await costOf(10, choose));
    });

    it('a message the app adds is told to the chat, and not to every message', async () => {
        const walks = async (n: number): Promise<number> => {
            let told = 0;
            await costOf(n, (_config, chat) => {
                for (const bubble of chat.querySelectorAll('aparte-chat-bubble')) {
                    const mine = bubble as unknown as { setTranscriptBusy(busy: boolean): void };
                    const real = mine.setTranscriptBusy.bind(bubble);
                    mine.setTranscriptBusy = (busy) => { told++; real(busy); };
                }
                for (let i = 0; i < 5; i++) chat.viewport!.appendMessage({ id: `z${i}`, role: 'user', content: 'q', timestamp: 1 });
            });
            return told;
        };
        expect(await walks(30)).toBe(0);
    });

    it('a reply that begins is still told to each, and its end too', async () => {
        const chat = document.createElement('aparte-chat') as AparteChat;
        const config = new AparteConfig();
        config.setKit(null);
        config.setBubbleActions({ retry: true });
        attachConfig(chat, config);
        document.body.append(chat);
        chat.viewport!.setMessages(thread(4));
        const retries = (): boolean[] => [...chat.querySelectorAll<HTMLButtonElement>('aparte-chat-bubble[data-role="assistant"] .aparte-message-actions button, aparte-chat-bubble[data-role="assistant"] [role="toolbar"] button')].map((b) => b.disabled || b.getAttribute('aria-disabled') === 'true');
        expect(retries().slice(0, 2)).toEqual([false, false]);
        chat.viewport!.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 1, status: 'streaming' });
        expect(retries().slice(0, 2)).toEqual([true, true]);
        chat.viewport!.updateMessage('r', { status: 'completed' });
        expect(retries().slice(0, 2)).toEqual([false, false]);
    });

    it('a reply cut off takes its Continue from the model chosen', async () => {
        const chat = document.createElement('aparte-chat') as AparteChat;
        const config = new AparteConfig();
        config.setKit(null);
        for (const [id, more] of [['no', {}], ['yes', { continueRequest: (r: unknown) => r }]] as const) {
            config.registerAIProvider({ id, getMetadata: () => ({ id, name: id }), getModels: () => [], chat: async () => '', ...more } as never);
        }
        config.setModelConfig({ defaultProvider: 'no', defaultModel: 'm' });
        attachConfig(chat, config);
        document.body.append(chat);
        chat.viewport!.setMessages([...thread(1), { id: 'r', role: 'assistant', content: '', segments: [{ id: 's', type: 'text', content: 'half a' }], timestamp: 1, status: 'completed', finishReason: 'length' } as AparteMessage]);
        expect(chat.querySelector('.aparte-continue')).toBeNull();
        config.setModelConfig({ defaultProvider: 'yes', defaultModel: 'm' });
        expect(chat.querySelector('.aparte-continue')).not.toBeNull();
    });
});
