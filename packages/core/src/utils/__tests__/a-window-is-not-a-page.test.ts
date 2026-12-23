/**
 * React Native names its global object `window`, without `addEventListener` or `dispatchEvent`:
 * a `typeof window` guard passed there, and the first line behind it threw. What core tests is
 * what it is about to call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig } from '../../config/aparte-config.js';
import { AparteClient } from '../../client/aparte-client.js';
import { AparteConversationController, type AparteChatBinding } from '../../conversations/conversation-controller.js';
import { hasPageEvents } from '../page-events.js';

beforeEach(() => { vi.stubGlobal('window', { navigator: {} }); });
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('a window without events', () => {
    it('is not a page', () => {
        expect(hasPageEvents()).toBe(false);
        vi.unstubAllGlobals();
        expect(hasPageEvents()).toBe(true);
    });

    it("the config tells its own listeners, and nobody else", () => {
        const config = new AparteConfig();
        const heard = vi.fn();
        config.subscribe(heard);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it('the conversation controller binds and lets go', () => {
        const heard: string[] = [];
        const host = {
            addEventListener: (type: string) => { heard.push(`+${type}`); },
            removeEventListener: (type: string) => { heard.push(`-${type}`); },
            dispatchEvent: () => true,
            querySelector: () => null,
            closest: () => null,
        } as unknown as HTMLElement;
        const binding: AparteChatBinding = {
            hostId: 'chat', host, setMessages() {}, appendMessage() {}, getMessages: () => [], clearMessages() {},
        };
        const off = new AparteConversationController(binding, { config: new AparteConfig() }).bind();
        off();
        const added = heard.filter((type) => type.startsWith('+')).map((type) => type.slice(1)).sort();
        expect(added.length).toBeGreaterThan(3);
        expect(heard.filter((type) => type.startsWith('-')).map((type) => type.slice(1)).sort()).toEqual(added);
    });

    it('the client says there is no page to listen to, and listens to nothing', () => {
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const client = new AparteClient({ config: new AparteConfig() });
        client.start();
        client.stop();
        expect(warned).toHaveBeenCalledTimes(1);
        expect(String(warned.mock.calls[0]![0])).toMatch(/no page/);
    });
});
