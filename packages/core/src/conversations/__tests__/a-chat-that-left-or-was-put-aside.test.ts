// @vitest-environment jsdom
/**
 * The rule of `utils/held-chats.ts` in plain HTML, where nobody holds a chat: its reply, its question, what
 * waits its turn and what is typed, once it was let go of, taken out, or moved.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatPage, closePages, configFor, type Reply } from '../../client/__tests__/chat-page.js';
import type { AparteComposer } from '../../components/composer/aparte-composer.js';
import type { AparteConfig } from '../../config/aparte-config.js';
import { attachConfig } from '../../config/config-context.js';
import type { AparteChatRequest } from '../../types/chat.js';
import { Disk, settle } from './saved-pages.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const composerOf = (chat: Element): AparteComposer => chat.querySelector('aparte-composer') as AparteComposer;
const asks = (at: ParentNode = document): boolean => (at.textContent ?? '').includes('Allow');

/** Two chats on one config: the one that leaves, answering, and another that stays. */
async function twoChats() {
    const requests: AparteChatRequest[] = [], replies: Reply[] = [], ran: string[] = [], disk = new Disk();
    const config: AparteConfig = configFor(requests, replies, ran);
    const page = await chatPage({ config, disk });
    const other = document.createElement('aparte-chat');
    other.id = 'other';
    document.body.append(other);
    attachConfig(other, config);
    await settle();
    page.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'buy', targetId: 'a' } }));
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    replies[0]!.say('I look');
    await settle(20);
    return { ...page, disk, replies, ran, other };
}

describe('let go of (`unbind()`), then taken out', () => {
    it('its reply is cut at once and kept; no question of its tools is asked elsewhere, and none runs', async () => {
        const t = await twoChats();
        t.controller.unbind();
        expect(t.replies[0]!.cut || t.viewport.getMessages().at(-1)!.isStreaming === false).toBe(true);
        t.chat.remove();
        await settle(20);
        expect(t.replies[0]!.cut).toBe(true);
        expect(asks()).toBe(false);
        expect(t.ran).toEqual([]);
        const kept = t.manager.conversations[0]!.messages.at(-1)!;
        expect([kept.status, kept.interrupted]).toEqual(['completed', 'page']);
    });

    it('a question already open ends with no answer', async () => {
        const t = await twoChats();
        t.replies[0]!.tool('c1');
        t.replies[0]!.end();
        await vi.waitFor(() => expect(asks(t.chat)).toBe(true));
        t.controller.unbind();
        await settle(20);
        expect(asks()).toBe(false);
        expect(t.ran).toEqual([]);
    });
});

it('taken out with nobody told: a question its tools ask then is not another chat’s, and none runs', async () => {
    const t = await twoChats();
    t.chat.remove();
    await settle();
    t.replies[0]!.tool('c1');
    t.replies[0]!.end();
    await settle(30);
    expect(asks()).toBe(false);
    expect(t.ran).toEqual([]);
});

it('moved in one gesture: its reply goes on, its question stays, and so does what is typed', async () => {
    const t = await twoChats();
    composerOf(t.chat).setValue('not sent yet');
    const place = document.body.appendChild(document.createElement('section'));
    place.append(t.chat);
    await settle();
    expect(t.replies[0]!.cut).toBe(false);
    t.replies[0]!.tool('c1');
    t.replies[0]!.end();
    await vi.waitFor(() => expect(asks(place)).toBe(true));
    expect(composerOf(t.chat).value).toBe('not sent yet');
});
