// @vitest-environment jsdom
/**
 * What a person or an app does every day around a reply — a click on the conversation that is open, another
 * one opened too soon, an archive, a chat taken off the page, a message sent before the conversation is read —
 * loses no word: neither on the screen, nor on the disk.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteConversationController, sessionOf, type AparteConfig, type AparteMessage } from '../../../index.js';
import { asked, closePages, holdWrites, nth, page, tick, until, type Page } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

/** Every conversation of the disk, as a person would read it. */
const onDisk = (p: Page): string[][] => [...p.disk.keys()].map((id) => p.saved(id));
const tool = (name: string, needsApproval: boolean, run: () => void = () => {}) => (config: AparteConfig): void =>
    config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval }, async (call) => { run(); return { toolCallId: call.id, content: 'done' }; });
/** Text typed in the field, then Enter. */
function enter(p: Page, text: string): void {
    p.composer().setValue(text);
    p.composer().querySelector('[contenteditable], textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

describe('the open conversation is chosen again, during its reply', () => {
    it('the reply goes on, on the screen and on the disk', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        p.send('one');
        const reply = await nth(p, 2);
        await reply.text('The beginning. ');
        window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } }));
        await tick(20);
        expect(p.seen().at(-1)).toBe('a:The beginning. ~');
        await reply.text('The end.');
        await reply.end();
        await until(() => expect(p.saved(id).at(-1)).toBe('a:The beginning. The end.'));
        expect(p.seen().at(-1)).toBe('a:The beginning. The end.');
    });

    it('while its first question is still creating it', async () => {
        const p = await page();
        const landed = holdWrites(p);
        p.send('one');
        const reply = await nth(p, 1);
        await reply.text('The beginning. ');
        const id = p.controller.pendingId!;
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:The beginning. ~']);
        landed();
        await reply.text('The end.');
        await reply.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:The beginning. The end.']));
        expect(p.status(id)).toBeNull();
    });

    it('and what the person types next, once another chat is open, leaves at once', async () => {
        const p = await page();
        const id = await asked(p, 'old');
        await p.open(null);
        p.manager.adapter.loadMeta = async () => [];
        p.manager.adapter.loadFull = () => new Promise(() => { /* a store that never answers */ });
        (p.manager as unknown as { _loaded: Set<string> })._loaded.delete(id);
        void p.open(id);
        await tick(5);
        await p.open(null);
        enter(p, 'my words');
        await nth(p, 2);
        expect(p.seen()[0]).toBe('u:my words');
    });

    it('while it asks for an approval: the yes is given to the reply on the screen', async () => {
        let ran = 0;
        const p = await page({ tools: tool('pay', true, () => { ran++; }) });
        const id = await asked(p, 'zero');
        p.send('buy');
        const reply = await nth(p, 2);
        await reply.text('I pay. ');
        await reply.call('c1', 'pay');
        void reply.end();
        await until(() => expect(p.panel()).toContain('pay'));
        await p.open(id);
        expect(p.seen().at(-1)).toContain('<pay:awaiting-approval>');
        p.press('Approve');
        await until(() => expect(ran).toBe(1));
        await (await nth(p, 3)).end();
        await until(() => expect(p.seen().at(-1)).toBe('a:I pay. |<pay:resolved>'));
    });
});

describe('the open conversation is chosen again, at another bad moment', () => {
    it('the app emptied the thread during the reply: it is read again, and comes back whole', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        // What the store holds is what comes back: the emptied thread is not saved over it.
        p.manager.adapter.save = async () => {};
        p.send('one');
        const reply = await nth(p, 2);
        await reply.text('begun');
        const { messages, tree } = structuredClone(p.manager.conversations.find((c) => c.id === id)!);
        p.viewport.clearAll();
        (p.manager as unknown as { _replace(c: object): void })._replace({ ...p.manager.conversations.find((c) => c.id === id)!, messages, tree });
        await p.open(id);
        expect(p.seen().slice(0, 2)).toEqual(['u:zero', 'a:re zero']);
        await reply.end();
    });

    it('its first question is not saved yet, and its reply is over', async () => {
        let titled!: (title: string) => void;
        const p = await page({ manager: { titleProvider: () => new Promise<string>((resolve) => { titled = resolve; }) } });
        const landed = holdWrites(p);
        p.send('one');
        const reply = await nth(p, 1);
        await reply.text('whole');
        await reply.end();
        landed();
        await until(() => expect(p.controller.activeId).not.toBeNull());
        const id = p.controller.activeId!;
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:whole']);
        titled('One');
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
        expect(p.seen()).toEqual(['u:one', 'a:whole']);
    });
});

describe('a thread emptied during its reply, then another conversation', () => {
    for (const how of ['aparte-reset', 'clearAll'] as const) for (const to of ['a new chat', 'another conversation'] as const) {
        it(`${how}, then ${to}: the button sends again, and the abandoned request is cut`, async () => {
            const p = await page();
            const other = await asked(p, 'other');
            await p.open(null);
            enter(p, 'hello');
            const reply = await nth(p, 2);
            await reply.text('half');
            expect(p.stopShown()).toBe(true);
            if (how === 'clearAll') p.viewport.clearAll();
            else window.dispatchEvent(new CustomEvent('aparte-reset'));
            await tick(20);
            await p.open(to === 'a new chat' ? null : other);
            await tick(20);
            expect(p.stopShown()).toBe(false);
            expect(reply.cut).toBe(true);
            enter(p, 'next');
            await nth(p, 3);
            expect(p.seen()).toContain('u:next');
        });
    }
});

describe('a new conversation left before the store has created it', () => {
    for (const to of ['another conversation', 'a new chat'] as const) {
        for (const background of [true, false]) {
            const manager = { backgroundReplies: background };
            it(`its reply is over, ${to} is opened${background ? '' : ' (nothing goes on out of sight)'}: both are kept`, async () => {
                const p = await page({ manager });
                const other = await asked(p, 'other');
                await p.open(null);
                const landed = holdWrites(p);
                p.send('one');
                const reply = await nth(p, 2);
                await reply.text('whole');
                await reply.end();
                const id = p.controller.pendingId!;
                await p.open(to === 'a new chat' ? null : other);
                expect(p.seen()).toEqual(to === 'a new chat' ? [] : ['u:other', 'a:re other']);
                landed();
                await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
                await tick(20);
                // Nothing of it comes back in the chat that left it.
                expect(p.seen()).toEqual(to === 'a new chat' ? [] : ['u:other', 'a:re other']);
                expect(p.controller.activeId).toBe(to === 'a new chat' ? null : other);
                await p.open(id);
                expect(p.seen()).toEqual(['u:one', 'a:whole']);
            });
        }

        it(`its reply is cut, ${to} is opened (nothing goes on out of sight): what had come is kept, and says it was cut`, async () => {
            const p = await page({ manager: { backgroundReplies: false } });
            const other = await asked(p, 'other');
            await p.open(null);
            const landed = holdWrites(p);
            p.send('one');
            const reply = await nth(p, 2);
            await reply.text('begun');
            const id = p.controller.pendingId!;
            await p.open(to === 'a new chat' ? null : other);
            landed();
            expect(reply.cut).toBe(true);
            await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:begun!page']));
            expect(p.manager.conversations.some((c) => c.id === id)).toBe(true);
        });
    }

    for (const background of [true, false]) {
        const manager = { backgroundReplies: background };
        it(`left, then opened again before that: it is there${background ? '' : ' (nothing goes on out of sight)'}, and what is said next is added to it`, async () => {
            const p = await page({ manager });
            const landed = holdWrites(p);
            p.send('one');
            const reply = await nth(p, 1);
            await reply.text('whole');
            await reply.end();
            const id = p.controller.pendingId!;
            await p.open(null);
            await p.open(id);
            expect(p.seen()).toEqual(['u:one', 'a:whole']);
            p.send('two');
            const second = await nth(p, 2);
            expect(second.request.messages.map((m) => m.content)).toEqual(['one', 'whole', 'two']);
            await second.text('second');
            await second.end();
            landed();
            await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole', 'u:two', 'a:second']));
            expect(p.seen()).toEqual(['u:one', 'a:whole', 'u:two', 'a:second']);
        });
    }

    it('written by a loop of the app\'s own, then opened again before that: nothing waits for its end', async () => {
        const p = await page({ client: { autoRegister: false } });
        p.client.stop();
        const landed = holdWrites(p);
        p.send('one');
        const id = p.controller.pendingId!;
        p.viewport.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'pending' });
        p.el.dispatchEvent(new CustomEvent('aparte-message-start', { bubbles: true, detail: { messageId: 'r', targetId: p.el.id } }));
        p.viewport.appendToken('r', 'half');
        await p.open(null);
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:half!page']);
        expect(p.stopShown()).toBe(false);
        landed();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:half!page']));
    });

    it('the store refuses the question, once: the reply is saved with it', async () => {
        const p = await page();
        const landed = holdWrites(p);
        p.send('one');
        const reply = await nth(p, 1);
        await reply.text('whole');
        await reply.end();
        const id = p.controller.pendingId!;
        await p.open(null);
        const { adapter } = p.manager;
        const save = adapter.save.bind(adapter);
        let refuse = 1;
        adapter.save = async (c) => { if (c.messages.length === 1 && refuse-- > 0) throw new Error('500'); return save(c); };
        landed();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
    });

    it('a chat that keeps its own list, with no thread of ours: the list is what is kept', async () => {
        const p = await page();
        const landed = holdWrites(p);
        const host = document.createElement('div');
        document.body.append(host);
        let list: AparteMessage[] = [];
        const controller = new AparteConversationController({
            hostId: 'own', host, getMessages: () => list, setMessages: (m) => { list = m; }, appendMessage: (m) => { list = [...list, m]; }, clearMessages: () => { list = []; }, setLoading: () => {},
        }, { manager: p.manager });
        const unbind = controller.bind();
        const say = (type: string, detail: object): void => { host.dispatchEvent(new CustomEvent(type, { detail: { targetId: 'own', ...detail } })); };
        say('aparte-send', { content: 'one' });
        const id = controller.pendingId!;
        say('aparte-message-start', { messageId: 'r' });
        list = [...list, { id: 'r', role: 'assistant', content: 'half', timestamp: 2, isStreaming: true }];
        await controller.setConversationId(null);
        expect(list).toEqual([]);
        landed();
        // The app's own loop was writing it: it says that it was cut.
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:half!page']));
        unbind();
    });

    it('the next question of the new chat makes a conversation of its own', async () => {
        const p = await page();
        const landed = holdWrites(p);
        p.send('one');
        await (await nth(p, 1)).text('first');
        await p.replies[0]!.end();
        const first = p.controller.pendingId!;
        await p.open(null);
        p.send('two');
        await (await nth(p, 2)).text('second');
        await p.replies[1]!.end();
        landed();
        await until(() => expect(onDisk(p)).toHaveLength(2));
        await until(() => expect(p.saved(p.controller.activeId!)).toEqual(['u:two', 'a:second']));
        await until(() => expect(p.saved(first)).toEqual(['u:one', 'a:first']));
    });
});

describe('the open conversation is archived during its reply', () => {
    it('what was read is kept, and says it was cut', async () => {
        const p = await page({ manager: { saveWhileStreaming: false } });
        const id = await asked(p, 'zero');
        p.send('one');
        const reply = await nth(p, 2);
        await reply.text('Already read.');
        await p.manager.archive(id);
        await until(() => expect(reply.cut).toBe(true));
        expect(p.seen()).toEqual([]);
        await until(() => expect(p.saved(id).at(-1)).toBe('a:Already read.!page'));
        expect(p.disk.get(id).archivedAt).toBeTruthy();
        await p.manager.unarchive(id);
        await p.open(id);
        expect(p.seen()).toEqual(['u:zero', 'a:re zero', 'u:one', 'a:Already read.!page']);
    });

    it('a tool that ran is kept with its result: the model will not run it again', async () => {
        let sent = 0;
        const p = await page({ tools: tool('send_mail', false, () => { sent++; }), manager: { saveWhileStreaming: false } });
        const id = await asked(p, 'zero');
        p.send('write to them');
        const reply = await nth(p, 2);
        await reply.call('c1', 'send_mail');
        void reply.end();
        await until(() => expect(sent).toBe(1));
        await (await nth(p, 3)).text('Sent, ');
        await p.manager.archive(id);
        await until(() => expect(p.saved(id).at(-1)).toBe('a:<send_mail:resolved>|Sent, !page'));
    });
});

describe('a chat is unbound during its reply', () => {
    it('the request is cut, and its tool asks nobody in another chat of the page', async () => {
        let ran = 0;
        const p = await page({ tools: tool('pay', true, () => { ran++; }) });
        const id = await asked(p, 'zero');
        p.send('buy');
        const reply = await nth(p, 2);
        await reply.text('I look');
        const b = await p.chat('b');
        p.unbind();
        p.el.remove();
        expect(reply.cut).toBe(true);
        await reply.call('c1', 'pay').catch(() => { /* cut */ });
        await reply.end();
        await tick(30);
        expect(b.panel()).toBe('');
        expect(ran).toBe(0);
        expect(p.replies).toHaveLength(2);
        await until(() => expect(p.saved(id).at(-1)).toBe('a:I look!page'));
        b.unbind();
    });
});

describe('a message sent by code while the conversation is still being read', () => {
    /** A page whose store answers a conversation when told to. */
    async function reading(fails = false): Promise<{ p: Page; id: string; other: string; answer: () => void; opened: Promise<void> }> {
        const before = await page();
        const id = await asked(before, 'old');
        await before.open(null);
        const other = await asked(before, 'other');
        const { disk } = before;
        closePages();
        const p = await page({ disk });
        const { adapter } = p.manager;
        let answer!: () => void;
        const wait = new Promise<void>((resolve) => { answer = resolve; });
        adapter.loadMeta = async () => [...disk.values()].map(({ messages: _m, tree: _t, ...meta }) => structuredClone(meta));
        adapter.loadFull = async (one) => { if (fails) throw new Error('500'); await wait; return structuredClone(disk.get(one) ?? null); };
        // Read again through the list alone: the first `init()` had every message.
        (p.manager as unknown as { _loaded: Set<string> })._loaded.clear();
        await p.manager.init();
        return { p, id, other, answer, opened: p.open(id) };
    }
    const ways: [string, (p: Page) => void][] = [
        ['an `aparte-send` in the chat', (p) => p.send('question')],
        ['an `aparte-send` on the window', (p) => window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'question', targetId: p.el.id } }))],
        ['`sessionOf(chat).send()`', (p) => { void sessionOf(p.el)!.send('question'); }],
    ];
    for (const [how, send] of ways) {
        it(`${how} waits for it: the question comes after what was read, and its reply is kept`, async () => {
            const { p, id, answer, opened } = await reading();
            send(p);
            await tick(20);
            expect(p.replies).toHaveLength(0);
            answer();
            await opened;
            const reply = await nth(p, 1);
            // The model reads what came before.
            expect(reply.request.messages.map((m) => m.content)).toEqual(['old', 're old', 'question']);
            await reply.text('the answer');
            await reply.end();
            await until(() => expect(p.saved(id)).toEqual(['u:old', 'a:re old', 'u:question', 'a:the answer']));
            expect(p.seen()).toEqual(['u:old', 'a:re old', 'u:question', 'a:the answer']);
        });

        it(`${how}, and it cannot be read: it is not sent to a new chat`, async () => {
            const { p, id, opened } = await reading(true);
            send(p);
            await Promise.all([opened, tick(30)]);
            expect(p.controller.activeId).toBeNull();
            expect(p.replies).toHaveLength(0);
            expect(p.saved(id)).toEqual(['u:old', 'a:re old']);
        });

        it(`${how}, and another conversation is opened before it is read: it is sent nowhere else`, async () => {
            const { p, id, other, answer, opened } = await reading();
            send(p);
            await tick(5);
            const then = p.open(other);
            answer();
            await Promise.all([opened, then]);
            await tick(30);
            expect(p.replies).toHaveLength(0);
            expect(p.seen()).toEqual(['u:other', 'a:re other']);
            expect(p.saved(other)).toEqual(['u:other', 'a:re other']);
            expect(p.saved(id)).toEqual(['u:old', 'a:re old']);
        });
    }
});
