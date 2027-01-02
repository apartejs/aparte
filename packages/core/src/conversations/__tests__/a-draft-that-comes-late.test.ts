// @vitest-environment jsdom
/**
 * `keepDrafts` with drafts on a server: a conversation opens before its draft has come. The field showed the
 * draft of the one that was left until then, one Enter away from being sent there, and what was typed meanwhile
 * was written over. So for a conversation asked for before the list was read (a deep link).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, asked, conversation, openPage, settle } from './pages-on-one-disk.js';

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: () => 'blob:here', revokeObjectURL: () => undefined });
});
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

const file = (name: string): File => new File([name], name, { type: 'text/plain' });
/** Two conversations, whose drafts take `slow` ms to come from the server. */
async function slowDrafts(drafts: Record<string, string>, slow = 20) {
    const disk = new Disk(conversation('a', asked('a0')), conversation('b', asked('b0')));
    const adapter = disk.adapter(), kept = new Map(Object.entries(drafts));
    adapter.loadDraft = async (id) => { await settle(slow); return kept.get(id) ?? null; };
    adapter.saveDraft = async (id, text) => { kept.set(id, text); };
    const page = await openPage(disk, { adapter, keepDrafts: true });
    return { disk, adapter, page, kept, chat: page.chat, field: () => [page.chat.composer.value, page.chat.composer.attachments.map((f) => f.name)] };
}

it('what was drafted in one is not sent in the other by an Enter pressed before the draft comes', async () => {
    const { chat, kept, field } = await slowDrafts({});
    await chat.open('a');
    chat.composer.setValue('secret for a');
    void chat.open('b');
    await settle(5);
    expect(field()).toEqual(['', []]);
    chat.composer.submit();
    await settle(30);
    expect(chat.requests).toHaveLength(0);
    expect(kept.get('a')).toBe('secret for a');
    await chat.open('a');
    expect(field()).toEqual(['secret for a', []]);
});

it('what is typed before the draft comes stays, after it', async () => {
    const { chat, field } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    const opening = chat.open('b');
    await settle(5);
    chat.composer.setValue('typed since');
    await opening;
    expect(field()).toEqual(['draft of b\n\ntyped since', []]);
});

it('left before its draft came, a conversation keeps both, and the files attached meanwhile', async () => {
    const { chat, kept, field } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    void chat.open('b');
    await settle(5);
    chat.composer.setValue('typed since');
    chat.composer.addAttachments([file('one.txt')]);
    await chat.open('a');
    expect(field()).toEqual(['', []]);
    // In the store already: the page may close before the person comes back.
    expect(kept.get('b')).toBe('draft of b\n\ntyped since');
    await chat.open('b');
    expect(field()).toEqual(['draft of b\n\ntyped since', ['one.txt']]);
});

/** The page goes at once after: what was typed is nowhere else. */
const closes = async (page: { close(): void }): Promise<void> => {
    window.dispatchEvent(new Event('pagehide'));
    page.close();
    await settle(50);
};

it.each([['none was kept', {}, 'typed since'], ['one was kept', { b: 'draft of b' }, 'draft of b\n\ntyped since']])('what is typed before the draft comes is kept when the page closes: %s', async (_what, kept, whole) => {
    const at = await slowDrafts(kept as Record<string, string>);
    await at.chat.open('a');
    void at.chat.open('b');
    await settle(5);
    at.chat.composer.setValue('typed since');
    await closes(at.page);
    expect(at.kept.get('b')).toBe(whole);
});

it('and when its conversation was left before, then the page closes', async () => {
    const { chat, kept, page } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    void chat.open('b');
    await settle(5);
    chat.composer.setValue('typed since');
    await chat.open('a');
    await closes(page);
    expect(kept.get('b')).toBe('draft of b\n\ntyped since');
});

it('a page only hidden while the draft is on its way goes on with it once, and what is taken away since is gone', async () => {
    const { chat, kept, field } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    const opening = chat.open('b');
    await settle(5);
    chat.composer.setValue('typed since');
    window.dispatchEvent(new Event('pagehide'));
    await opening;
    await settle(50);
    expect(field()).toEqual(['draft of b\n\ntyped since', []]);
    expect(kept.get('b')).toBe('draft of b\n\ntyped since');
    // Left as it is, then opened again: whole.
    await chat.open('a');
    await chat.open('b');
    expect(field()).toEqual(['draft of b\n\ntyped since', []]);
    chat.composer.setValue('draft of b');
    await chat.open('a');
    await settle(5);
    expect(kept.get('b')).toBe('draft of b');
});

it('a page hidden while a draft of this visit is put back loses none of it', async () => {
    const { disk, page, chat, field } = await slowDrafts({});
    await chat.open('b');
    chat.composer.setValue('draft of b');
    await chat.open('a');
    // Its messages are read again, and still on their way when the page is hidden.
    (page.manager as unknown as { _loaded: Set<string> })._loaded.delete('b');
    disk.slow = 20;
    const opening = chat.open('b');
    await settle(2);
    chat.composer.setValue('typed since');
    window.dispatchEvent(new Event('pagehide'));
    await opening;
    await settle(50);
    expect(field()).toEqual(['draft of b\n\ntyped since', []]);
    await chat.open('a');
    await chat.open('b');
    expect(field()).toEqual(['draft of b\n\ntyped since', []]);
});

it('a store that cannot be read is not written over', async () => {
    const { chat, kept, page } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    page.manager.adapter.loadDraft = async () => { await settle(20); throw new Error('down'); };
    void chat.open('b');
    await settle(5);
    chat.composer.setValue('typed since');
    await closes(page);
    expect(kept.get('b')).toBe('draft of b');
});

it('left the moment its draft is back, a conversation keeps it once', async () => {
    const { chat, field } = await slowDrafts({});
    await chat.open('a');
    chat.composer.setValue('for a');
    await chat.open('b');
    // Each in its turn, a microtask apart: one of them falls just after the draft is put back.
    for (let turns = 0; turns < 12; turns++) {
        void chat.open('a');
        for (let i = 0; i < turns; i++) await Promise.resolve();
        void chat.open('b');
        await settle(25);
    }
    await chat.open('a');
    expect(field()).toEqual(['for a', []]);
});

it('a message sent before the draft came leaves the draft', async () => {
    const { chat, kept, field } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    const opening = chat.open('b');
    await settle(5);
    chat.type('a question');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.replies[0]!.end();
    await opening;
    expect(field()).toEqual(['draft of b', []]);
    expect(kept.get('b')).toBe('draft of b');
});

it('typed for a conversation asked for before the list was read: it is there once that one opens', async () => {
    const disk = new Disk(conversation('a', asked('a0')), conversation('b', asked('b0')));
    const manager = new AparteConversationManager(disk.adapter(), { saveWhileStreaming: false });
    const { chat } = await openPage(disk, { using: manager, keepDrafts: true });
    await chat.open('a');
    chat.composer.setValue('for a');
    chat.composer.addAttachments([file('a.txt')]);
    await manager.init();
    await settle(10);
    expect(chat.shown()).toEqual(['a0']);
    expect([chat.composer.value, chat.composer.attachments.map((f) => f.name)]).toEqual(['for a', ['a.txt']]);
    await chat.open(null);
    expect([chat.composer.value, chat.composer.attachments]).toEqual(['', []]);
    await chat.open('a');
    expect([chat.composer.value, chat.composer.attachments.map((f) => f.name)]).toEqual(['for a', ['a.txt']]);
});

/** A list that takes its time, and a chat with something in its field when a conversation is opened by its address. */
async function beforeTheList(...seed: Parameters<typeof conversation>[0][]) {
    const disk = new Disk(...seed.map((id) => conversation(id, asked(`${id}0`))));
    const manager = new AparteConversationManager(disk.adapter(), { saveWhileStreaming: false });
    const { chat } = await openPage(disk, { using: manager, keepDrafts: true });
    chat.composer.setValue('in the field');
    chat.composer.addAttachments([file('home.txt')]);
    return { disk, manager, chat, field: () => [chat.composer.value, chat.composer.attachments.map((f) => f.name)] };
}

it('an address nobody knows gives the field back once the list says so', async () => {
    const { manager, chat, field } = await beforeTheList('b');
    await chat.open('gone');
    chat.composer.setValue('typed since');
    await manager.init();
    await settle(5);
    expect(field()).toEqual(['in the field\n\ntyped since', ['home.txt']]);
    await chat.open('b');
    expect(field()).toEqual(['', []]);
    await chat.open(null);
    expect(field()).toEqual(['in the field\n\ntyped since', ['home.txt']]);
});

it('a message sent before the list came opens a conversation of its own: what is typed next is its draft', async () => {
    const { manager, chat, field } = await beforeTheList('b');
    await chat.open('b');
    chat.type('hello');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.composer.setValue('more for the first');
    chat.composer.addAttachments([file('more.txt')]);
    const listed = manager.init();
    await chat.open(null);
    chat.replies[0]!.end();
    await listed;
    await settle(10);
    await chat.open('b');
    expect(field(), 'not the draft of the address').toEqual(['', []]);
    const first = manager.conversations.find((c) => c.id !== 'b')!;
    await chat.open(first.id);
    expect(field()).toEqual(['more for the first', ['more.txt']]);
});

it('a message sent before the list came does not take along what was in the field before the address', async () => {
    const { manager, chat, field } = await beforeTheList('b');
    await chat.open('b');
    chat.type('something else');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.replies[0]!.end();
    await manager.init();
    await settle(5);
    await chat.open(null);
    expect(field()).toEqual(['in the field', ['home.txt']]);
});

it('an address opened again over a conversation made since, the list never there, leaves its field alone', async () => {
    const { manager, chat, field } = await beforeTheList();
    manager.adapter.loadMeta = async () => { throw new Error('down'); };
    await chat.open('b');
    await manager.init().catch(() => {});
    chat.type('hello');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.replies[0]!.end();
    await settle(5);
    const made = manager.activeId!;
    chat.composer.setValue('draft of it');
    await chat.open('b'); // Back
    expect(chat.shown()[0]).toBe('hello');
    expect(field()).toEqual(['draft of it', []]);
    chat.composer.setValue('draft of it, and more');
    await chat.open(null);
    await chat.open(made);
    expect(field()).toEqual(['draft of it, and more', []]);
});

it('a list that never comes does not keep the drafts of the conversations made since', async () => {
    const { manager, chat, field } = await beforeTheList();
    manager.adapter.loadMeta = async () => { throw new Error('down'); };
    await chat.open('b');
    await manager.init().catch(() => {});
    chat.type('hello');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.replies[0]!.end();
    await settle(5);
    const made = manager.activeId!;
    chat.composer.setValue('draft of it');
    chat.composer.addAttachments([file('it.txt')]);
    await chat.open(null);
    await chat.open(made);
    expect(field()).toEqual(['draft of it', ['it.txt']]);
});

it('written while the first message is still creating its conversation, it is a draft of that one', async () => {
    const disk = new Disk(conversation('b', asked('b0')));
    disk.slow = 15;
    const { chat, manager } = await openPage(disk, { keepDrafts: true });
    await chat.open(null);
    chat.type('first question');
    await settle(2);
    chat.composer.setValue('and then');
    await chat.open('b');
    await settle(40);
    await chat.open(null);
    expect(chat.composer.value).toBe('');
    const born = manager.conversations.find((c) => c.id !== 'b')!;
    await chat.open(born.id);
    expect(chat.composer.value).toBe('and then');
});

const hide = (): void => { window.dispatchEvent(new Event('pagehide')); };
/** Conversation b is open and its draft on its way: each read of the store is answered by hand, in any order. */
async function readByHand(drafts: Record<string, string>) {
    const all = await slowDrafts(drafts);
    await all.chat.open('a');
    const reads: (() => void)[] = [];
    all.adapter.loadDraft = (id) => new Promise((done) => { reads.push(() => done(all.kept.get(id) ?? null)); });
    const opening = all.chat.open('b');
    await settle(5);
    const answer = async (...order: number[]): Promise<void> => { for (const at of order) { reads[at]?.(); await settle(5); } };
    return { ...all, opening, answer };
}

it.each(['sent', 'erased'])('what was kept of a hidden page does not come back once it was %s', async (how) => {
    const { chat, kept, disk, page } = await slowDrafts({ b: 'draft of b' });
    await chat.open('a');
    (page.manager as unknown as { _loaded: Set<string> })._loaded.clear();
    disk.slow = 120;
    void chat.open('b');
    await settle(5);
    chat.composer.setValue('a question');
    hide();
    await settle(50);
    expect(kept.get('b')).toBe('draft of b\n\na question');
    if (how === 'erased') chat.composer.setValue(''); else chat.composer.submit();
    void chat.open('a');
    await settle(200);
    hide();
    page.close();
    await settle(50);
    expect(kept.get('b')).toBe('draft of b');
});

it('a page hidden, then closed, while the draft is read keeps the words once', async () => {
    const { chat, kept, page, answer } = await readByHand({});
    chat.composer.setValue('typed since');
    hide();
    page.close();
    await answer(1, 0, 2);
    expect(kept.get('b')).toBe('typed since');
});

it('a message that went does not come back as a draft when an older read ends last', async () => {
    const { chat, kept, page, opening, answer } = await readByHand({});
    chat.composer.setValue('a question');
    hide();
    await answer(0);
    await opening;
    chat.composer.submit();
    await vi.waitFor(() => expect(chat.requests).toHaveLength(1));
    page.close();
    await settle(5);
    await answer(1, 2);
    expect(kept.get('b') ?? '').toBe('');
});

it('an older read that ends last does not write over the words that came after it', async () => {
    const { chat, kept, page, answer } = await readByHand({ b: 'B' });
    chat.composer.setValue('one');
    hide();
    chat.composer.setValue('one two');
    page.close();
    await answer(2, 1, 0);
    await settle(20);
    expect(kept.get('b')).toBe('B\n\none two');
});
