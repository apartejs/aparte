// @vitest-environment jsdom
/**
 * A 1.x and a 2.0 on one page: a widget brings its own aparté, or an app upgrades one page at a time.
 * The first to come defines the tags for both, and each keeps a page config of its own. Found with the
 * real packages: when one drew the chat and the other answered it, the reply came without its Markdown,
 * and an approval was asked of nobody. A chat reads the settings of whoever drives it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteClient } from '../../client/aparte-client.js';
import { startedClients } from '../../client/chat-parts.js';
import { AparteChat } from '../../components/chat/aparte-chat.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import { defineChatElements } from '../../elements.js';
import { page } from '../../roles/page.js';
import { MAJOR } from '../../utils/other-version.js';
import { AparteConfig, aparteGlobalConfig } from '../aparte-config.js';
import { attachConfig, configOn, resolveConfig } from '../config-context.js';

/** The page config of a 1.x: without what 2.0 added to it that an element or a client may call. */
function theirs(): AparteConfig {
    const config = new AparteConfig();
    for (const name of ['getKit', 'setKit', 'canAskNear']) Object.defineProperty(config, name, { value: undefined });
    config.setMarkdownProvider((text: string) => `<p>${text.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`);
    return config;
}
const slot = window as unknown as Record<symbol, unknown>;
const THEIR_PAGE = Symbol.for('aparte.globalConfig.1');
/** What a client of a 1.21 leaves: itself in the list the two versions share, and its page config on the window. */
function theirClient(config: AparteConfig, scope?: string): () => void {
    const client = { config, page: true, ...(scope ? { scope } : {}) };
    startedClients().add(client);
    slot[THEIR_PAGE] = config;
    return () => { startedClients().delete(client); delete slot[THEIR_PAGE]; };
}
const mount = (id = 'c'): HTMLElement & { viewport: AparteChatViewport } => {
    const chat = document.createElement('aparte-chat') as HTMLElement & { viewport: AparteChatViewport };
    chat.id = id;
    document.body.append(chat);
    return chat;
};
const undo: (() => void)[] = [];
beforeEach(() => { page.warned.clear(); });
afterEach(() => { for (const end of undo.splice(0)) end(); document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('a chat of ours, driven by the other version', () => {
    it('keeps its Markdown, whether its client was there before the chat or came after', () => {
        const config = theirs();
        const before = mount('before');
        undo.push(theirClient(config));
        const after = mount('after');
        for (const chat of [before, after]) {
            chat.viewport.appendMessage({ id: `${chat.id}-1`, role: 'assistant', content: 'It is **bold**', timestamp: 1 });
            expect(chat.querySelector('b')?.textContent, chat.id).toBe('bold');
        }
    });

    it('asks its question', async () => {
        const config = theirs();
        const chat = mount();
        undo.push(theirClient(config));
        chat.viewport.appendMessage({ id: '1', role: 'assistant', content: 'One moment', timestamp: 1 });
        // A 1.x asks the presenter it finds on its config: the panel of the chat, or nobody.
        const present = config.getElicitationPresenter();
        expect(present, 'the chat answers for its panel on their config').toBeDefined();
        expect(aparteGlobalConfig.getElicitationPresenter()).toBeUndefined();
        const answer = Promise.resolve(present!({ kind: 'approval', message: 'Send it?', target: chat, options: [{ value: 'yes', label: 'Yes' }] }));
        const yes = (): HTMLElement | undefined => [...chat.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent!.includes('Yes'));
        await vi.waitFor(() => expect(yes()).toBeDefined());
        yes()!.click();
        await expect(answer).resolves.toMatchObject({ action: 'accept' });
    });

    it('reads ours again once a client of ours answers the page', () => {
        const chat = mount();
        undo.push(theirClient(theirs()));
        expect(resolveConfig(chat)).not.toBe(aparteGlobalConfig);
        const client = new AparteClient();
        client.start();
        undo.push(() => client.stop());
        expect(resolveConfig(chat)).toBe(aparteGlobalConfig);
    });

    it('reads theirs in the chat their client was given, and ours in the others', () => {
        const [one, two] = [mount('one'), mount('two')];
        const config = theirs();
        undo.push(theirClient(config, 'one'));
        expect(resolveConfig(one.viewport)).toBe(config);
        expect(resolveConfig(two.viewport)).toBe(aparteGlobalConfig);
    });

    it('is still ours while their widget is there with settings of its own, or a session was given to a chat', () => {
        slot[THEIR_PAGE] = theirs();
        const [widget, given] = [{ config: theirs(), page: false }, { given: true as const, page: true, get config(): AparteConfig { return resolveConfig(document.body); } }];
        startedClients().add(widget).add(given);
        undo.push(() => { startedClients().delete(widget); startedClients().delete(given); delete slot[THEIR_PAGE]; });
        expect(resolveConfig(mount())).toBe(aparteGlobalConfig);
    });

    it('leaves a chat with settings of its own to them', () => {
        const chat = mount();
        const own = new AparteConfig();
        attachConfig(chat, own);
        undo.push(theirClient(theirs()));
        chat.viewport.appendMessage({ id: '1', role: 'assistant', content: 'Hi', timestamp: 1 });
        expect(resolveConfig(chat.viewport)).toBe(own);
    });
});

describe('a chat of the other version, driven by ours', () => {
    /** The tag is held by a class with no mark, as a 1.x leaves it. */
    const heldByThem = (): void => {
        const get = customElements.get.bind(customElements);
        vi.spyOn(customElements, 'get').mockImplementation((tag) => (tag === 'aparte-chat' ? class extends HTMLElement {} : get(tag)));
    };

    it('is given our settings, which is where its elements look first, and each is told where it read before', () => {
        heldByThem();
        const before = theirs();
        slot[THEIR_PAGE] = before;
        undo.push(() => { delete slot[THEIR_PAGE]; });
        const chat = mount();
        // What their question panel does on this call: it moves the presenter it had left on their config.
        const panel = Object.assign(document.createElement('div'), { aparteConfigChanged: vi.fn() });
        chat.append(panel);
        const client = new AparteClient();
        client.start();
        undo.push(() => client.stop());
        expect(configOn(chat)).toBe(aparteGlobalConfig);
        expect(panel.aparteConfigChanged.mock.calls).toEqual([[aparteGlobalConfig, before]]);
    });

    it('is left alone while a client of theirs answers the page, and when it has settings already', () => {
        heldByThem();
        const chat = mount('one');
        const own = new AparteConfig();
        const other = mount('two');
        attachConfig(other, own);
        undo.push(theirClient(theirs()));
        const client = new AparteClient();
        client.start();
        undo.push(() => client.stop());
        expect(configOn(chat)).toBeUndefined();
        expect(configOn(other)).toBe(own);
    });

    it('is said once, since your kit does not reach it', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        defineChatElements();
        expect(warn, 'one version alone').not.toHaveBeenCalled();
        heldByThem();
        defineChatElements();
        defineChatElements();
        expect(warn.mock.calls.filter(([text]) => String(text).includes('Two versions of aparté'))).toHaveLength(1);
    });
});

it('two copies of the same version are one: the mark is on the class, for any copy to read', () => {
    expect((AparteChat as unknown as Record<symbol, unknown>)[MAJOR]).toBe(2);
    expect(MAJOR).toBe(Symbol.for('aparte.major'));
});
