// @vitest-environment jsdom
/**
 * Ordinary gestures around a reply being written or a conversation being read or created: choosing the
 * open conversation again, archiving it, opening another one too soon. No word is lost, on the screen
 * or in the store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Disk, answered, asked, conversation, exchange, openPage, reopened, settle, type PageOptions } from './pages-on-one-disk.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { AparteConversationController, type AparteChatBinding } from '../conversation-controller.js';
import type { AparteConversation } from '../types.js';

type Page = Awaited<ReturnType<typeof openPage>>;
const pages: Page[] = [];
const open = async (disk: Disk, options: PageOptions = {}): Promise<Page> => { const p = await openPage(disk, options); pages.push(p); return p; };
const until = (test: () => void): Promise<unknown> => vi.waitFor(test);
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const p of pages.splice(0)) p.close(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A question sent, and its reply begun. */
async function replying(p: Page, question = 'and then?', words = 'half a reply') {
    const at = p.chat.replies.length;
    p.chat.type(question);
    await until(() => expect(p.chat.replies.length).toBeGreaterThan(at));
    const reply = p.chat.replies[at]!;
    reply.say(words);
    await until(() => expect(p.chat.shown().at(-1)).toBe(words));
    return reply;
}
/** The store holds every write until the function returned is called. */
function hold(disk: Disk, p: Page): () => void {
    const adapter = p.manager.adapter;
    const save = adapter.save.bind(adapter);
    let landed!: () => void;
    const held = new Promise<void>((r) => { landed = r; });
    adapter.save = async (c) => { const copy = structuredClone(c); await held; return save(copy); };
    return landed;
}

describe('the open conversation, chosen again', () => {
    it.each([['whose messages are in memory', false], ['whose store has two tabs in mind', true]])('during its reply, %s: the reply goes on', async (_what, update) => {
        const disk = new Disk(conversation('a', asked('q'), answered('r')));
        const p = await open(disk, { update });
        await p.chat.open('a');
        const reply = await replying(p);
        window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: 'a' } }));
        await settle(5);
        expect(p.chat.shown()).toEqual(['q', 'r', 'and then?', 'half a reply']);
        reply.say(' and its end');
        reply.end();
        await until(() => expect(disk.kept('a')).toEqual(['q', 'r', 'and then?', 'half a reply and its end']));
    });

    it('while the store creates it: the question and the reply stay', async () => {
        const disk = new Disk();
        const p = await open(disk);
        const landed = hold(disk, p);
        await replying(p, 'q1');
        await p.chat.open(p.manager.activeId);
        expect(p.chat.shown()).toEqual(['q1', 'half a reply']);
        landed();
        await settle(5);
        expect(p.chat.shown()).toEqual(['q1', 'half a reply']);
    });
});

describe('left at the wrong moment', () => {
    it('archived during its reply: what was written is kept', async () => {
        const disk = new Disk(conversation('a', asked('q'), answered('r')));
        const p = await open(disk);
        await p.chat.open('a');
        await replying(p);
        await p.manager.archive('a');
        await settle(5);
        expect(p.chat.shown()).toEqual([]);
        expect(disk.kept('a')).toEqual(['q', 'r', 'and then?', 'half a reply']);
        expect(disk.read('a').archivedAt).toBeTruthy();
    });

    it.each([['another conversation', 'b'], ['a new chat', null]])('for %s before the store has created it: its question and its reply are kept', async (_what, to) => {
        const disk = new Disk(conversation('b', asked('qb')));
        const p = await open(disk);
        const landed = hold(disk, p);
        await replying(p, 'q1');
        const id = p.manager.activeId!;
        await p.chat.open(to);
        const shown = to ? ['qb'] : [];
        expect(p.chat.shown()).toEqual(shown);
        landed();
        await settle(10);
        expect(p.chat.shown(), 'and the chat stays where the person went').toEqual(shown);
        expect(p.chat.controller.activeId).toBe(to);
        expect(disk.kept(id)).toEqual(['q1', 'half a reply']);
        expect(disk.read(id).title).toBe('q1');
        expect(disk.kept('b')).toEqual(['qb']);
    });

    it('a new chat asked for while one is being created, and a question sent there: two conversations', async () => {
        const disk = new Disk();
        const p = await open(disk);
        const landed = hold(disk, p);
        await replying(p, 'q1');
        const first = p.manager.activeId!;
        await p.chat.open(null);
        await settle(5); // the reply left is cut
        await replying(p, 'q2', 'the second');
        const second = p.manager.activeId!;
        landed();
        await settle(10);
        p.chat.replies.at(-1)!.end();
        await until(() => expect(disk.kept(second)).toEqual(['q2', 'the second']));
        expect(first).not.toBe(second);
        expect(disk.kept(first)).toEqual(['q1', 'half a reply']);
        expect(p.chat.shown()).toEqual(['q2', 'the second']);
    });
});

describe('a conversation on its way from the store', () => {
    /** A manager whose list, or whose messages, come when the test says. */
    async function late(p: Page, name: 'loadAll' | 'loadMeta' | 'loadFull') {
        const adapter = p.manager.adapter;
        const read = (adapter[name] as (id?: string) => Promise<unknown>).bind(adapter);
        let come!: () => void;
        const held = new Promise<void>((r) => { come = r; });
        (adapter as unknown as Record<string, unknown>)[name] = async (id?: string) => { await held; return read(id); };
        return come;
    }

    it('does not land in the one opened by the controller that took the chat over', async () => {
        const disk = new Disk(conversation('a', asked('qa')), conversation('b', asked('qb')));
        const p = await open(disk);
        await p.manager.ensureFull('b');
        const come = await late(p, 'loadFull');
        void p.chat.open('a');
        await settle(1);
        p.chat.controller.unbind();
        // What a wrapper does as its component is mounted again, on the same element.
        const { _binding: binding } = p.chat.controller as unknown as { _binding: AparteChatBinding };
        const next = new AparteConversationController(binding, { manager: p.manager });
        const off = next.bind();
        await next.setConversationId('b');
        come();
        await settle(10);
        expect(p.chat.shown()).toEqual(['qb']);
        off();
        expect(disk.kept('b')).toEqual(['qb']);
        expect(disk.kept('a')).toEqual(['qa']);
    });

    it('comes all the same when the chat is let go of and taken back while it is read', async () => {
        const disk = new Disk(conversation('a', asked('qa')));
        const p = await open(disk);
        const come = await late(p, 'loadFull');
        void p.chat.open('a');
        await settle(1);
        p.chat.controller.unbind();
        const off = p.chat.controller.bind();
        come();
        await settle(10);
        expect(p.chat.shown()).toEqual(['qa']);
        off();
        expect(disk.kept('a')).toEqual(['qa']);
    });

    it('asked for twice, a message sent in between: it is answered all the same, once', async () => {
        const disk = new Disk(conversation('a', asked('qa')));
        const p = await open(disk);
        const come = await late(p, 'loadFull');
        void p.chat.open('a');
        await settle(1);
        p.chat.fire('aparte-send', { content: 'from a button' });
        void p.chat.open('a');
        come();
        await until(() => expect(p.chat.replies).toHaveLength(1));
        await settle(10);
        expect(p.chat.replies).toHaveLength(1);
        expect(p.chat.shown().filter((w) => w === 'from a button')).toHaveLength(1);
    });

    it.each([['another conversation', 'b'], ['a new chat', null]])('asked for twice, a message sent in between, then left for %s: the message is kept there, once', async (_what, to) => {
        const disk = new Disk(conversation('a', asked('qa')), conversation('b', asked('qb')));
        const p = await open(disk);
        await p.manager.ensureFull('b');
        const come = await late(p, 'loadFull');
        void p.chat.open('a');
        await settle(1);
        p.chat.fire('aparte-send', { content: 'from a button' });
        void p.chat.open('a');
        await settle(1);
        await p.chat.open(to);
        come();
        await until(() => expect(disk.kept('a')).toContain('from a button'));
        await settle(10);
        expect(disk.kept('a')).toEqual(['qa', 'from a button']);
        expect(p.chat.shown()).toEqual(to ? ['qb'] : []);
    });

    it('a message sent by the app while it is read is answered there, after what it holds', async () => {
        const disk = new Disk(conversation('a', asked('qa'), answered('ra')));
        const p = await open(disk);
        const come = await late(p, 'loadFull');
        void p.chat.open('a');
        await settle(1);
        p.chat.fire('aparte-send', { content: 'from a button' });
        await settle(5);
        expect(p.chat.requests).toHaveLength(0);
        come();
        await until(() => expect(p.chat.replies).toHaveLength(1));
        p.chat.replies[0]!.say('answered');
        p.chat.replies[0]!.end();
        await until(() => expect(disk.kept('a')).toEqual(['qa', 'ra', 'from a button', 'answered']));
        expect(p.chat.shown()).toEqual(['qa', 'ra', 'from a button', 'answered']);
        expect(p.chat.requests[0]!.messages.map((m) => m.content)).toEqual(['qa', 'ra', 'from a button']);
    });

    describe('named by a link while the list is still loading', () => {
        /** The page as it opens: the list not there yet, and a link that names `id`. */
        async function linked(disk: Disk, id: string) {
            const manager = new AparteConversationManager(disk.adapter(), { saveWhileStreaming: false });
            let come!: () => void;
            const held = new Promise<void>((r) => { come = r; });
            const meta = manager.adapter.loadMeta!.bind(manager.adapter);
            manager.adapter.loadMeta = async () => { await held; return meta(); };
            const p = await open(disk, { using: manager });
            const ready = manager.init();
            void p.chat.open(id);
            return { p, manager, come: async () => { come(); await ready; await settle(10); } };
        }
        it.each([['is gone', 'gone'], ['is there', 'a']])('a message sent at once stays, and the conversation the link names %s', async (_what, id) => {
            const disk = new Disk(conversation('a', asked('qa')));
            const { p, manager, come } = await linked(disk, id);
            const reply = await replying(p, 'q1');
            await come();
            expect(p.chat.shown()).toEqual(['q1', 'half a reply']);
            reply.say(', whole');
            reply.end();
            await until(() => expect(disk.kept(manager.activeId!)).toEqual(['q1', 'half a reply, whole']));
        });
        it('opens once the list is there, whatever the manager says before', async () => {
            const disk = new Disk(conversation('a', asked('qa')));
            const { p, manager, come } = await linked(disk, 'a');
            manager.clearActive();
            await come();
            expect(p.chat.shown()).toEqual(['qa']);
        });
    });
});

describe('with a draft for each conversation', () => {
    it('back too soon from one whose draft is being read: each keeps its own', async () => {
        const drafts = new Map([['a', 'draft of a'], ['b', 'draft of b']]);
        const disk = new Disk(conversation('a', asked('qa')), conversation('b', asked('qb')));
        const adapter = disk.adapter();
        adapter.loadDraft = async (id: string) => { await settle(8); return drafts.get(id) ?? null; };
        adapter.saveDraft = async (id: string, text: string) => { drafts.set(id, text); };
        const p = await open(disk, { adapter, keepDrafts: true });
        await p.chat.open('a');
        expect(p.chat.composer.value).toBe('draft of a');
        void p.chat.open('b');
        await settle(3); // b is shown, its draft still on its way: the field holds a's
        await p.chat.open('a');
        await settle(12);
        expect(p.chat.composer.value).toBe('draft of a');
        expect(Object.fromEntries(drafts)).toEqual({ a: 'draft of a', b: 'draft of b' });
    });
});

describe('the store', () => {
    it('keeps the first question while its title is being made, and a name given meanwhile', async () => {
        const disk = new Disk();
        let made!: (title: string) => void;
        const p = await open(disk, { manager: { titleProvider: () => new Promise<string>((r) => { made = r; }) } });
        await replying(p, 'q1');
        await settle(5);
        const id = p.manager.activeId!;
        expect(disk.kept(id)).toEqual(['q1']);
        await p.manager.updateTitle(id, 'My name');
        made('A title');
        await settle(5);
        expect(disk.read(id).title).toBe('My name');
        expect(disk.read(id).autoTitle).toBe(false);
    });

    it('a title that comes late goes on what was written meanwhile', async () => {
        const disk = new Disk();
        let made!: (title: string) => void;
        const p = await open(disk, { manager: { titleProvider: () => new Promise<string>((r) => { made = r; }) } });
        await exchange(p.chat, 'q1', 'r1', until);
        const id = p.manager.activeId!;
        await until(() => expect(disk.kept(id)).toEqual(['q1', 'r1']));
        made('A title');
        await until(() => expect(disk.read(id).title).toBe('A title'));
        expect(disk.kept(id)).toEqual(['q1', 'r1']);
    });

    it.each([['the messages apart', true], ['all at once', false]])('read again (%s) while a reply ends: it is kept, and so is the next one', async (_how, split) => {
        const disk = new Disk(conversation('a', asked('q'), answered('r')));
        const adapter = disk.adapter();
        if (!split) { delete adapter.loadMeta; delete adapter.loadFull; }
        const p = await open(disk, { adapter });
        await p.chat.open('a');
        const reply = await replying(p);
        disk.slow = 0;
        const name = split ? 'loadMeta' : 'loadAll';
        const read = adapter[name]!.bind(adapter) as () => Promise<never>;
        let come!: () => void;
        const held = new Promise<void>((r) => { come = r; });
        adapter[name] = (async () => { const rows = await read(); await held; return rows; }) as never;
        const again = p.manager.init();
        reply.end();
        await settle(5);
        come();
        await again;
        await settle(5);
        expect(disk.kept('a')).toEqual(['q', 'r', 'and then?', 'half a reply']);
        await exchange(p.chat, 'q3', 'r3', until);
        await until(() => expect(disk.kept('a')).toEqual(['q', 'r', 'and then?', 'half a reply', 'q3', 'r3']));
    });

    it('that refuses a deletion still has the conversation, and what is written next is kept', async () => {
        const disk = new Disk(conversation('a', asked('q'), answered('r')), conversation('b'));
        const adapter = disk.adapter();
        adapter.delete = async () => { throw new Error('refused'); };
        const p = await open(disk, { adapter });
        await p.chat.open('a');
        await expect(p.manager.delete('a')).rejects.toThrow('refused');
        expect(p.manager.conversations.map((c: AparteConversation) => c.id)).toEqual(['a', 'b']);
        await p.chat.open('a');
        await exchange(p.chat, 'q2', 'r2', until);
        await until(() => expect(disk.kept('a')).toEqual(['q', 'r', 'q2', 'r2']));
        expect(await reopened(disk, 'a')).toEqual(['q', 'r', 'q2', 'r2']);
    });

    it('is handed a save before the page holds it as saved: a script stopped in between has it saved by the next event', async () => {
        const saved: string[][] = [];
        const manager = new AparteConversationManager({
            loadAll: async () => [conversation('a', asked('q'))],
            save: (c) => {
                // What a browser that stops the script of a closing page leaves: nothing after this runs.
                if (saved.length === 0) { saved.push([]); expect(manager.conversations[0]!.messages).toHaveLength(1); }
                saved.push(c.messages.map((m) => m.id));
                return Promise.resolve();
            },
            delete: async () => {},
        });
        await manager.init();
        await manager.updateMessages('a', [asked('q'), answered('r')]);
        expect(manager.conversations[0]!.messages).toHaveLength(2);
        expect(saved.at(-1)).toEqual(['q', 'r']);
    });
});
