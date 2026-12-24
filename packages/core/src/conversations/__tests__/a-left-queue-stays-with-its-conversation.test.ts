// @vitest-environment jsdom
/**
 * A message written during a reply waits for it, and belongs to the conversation it was written in.
 *
 * Where opening another conversation cuts the reply (`backgroundReplies: false`; `background/` has the
 * rest), what waited behind it fell into the field in front
 * of the OTHER conversation, one Enter away from being sent there; with drafts kept, it was dropped.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, openPage, settle } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const disk = () => new Disk(conversation('X', asked('q0')), conversation('Y', asked('y0')));

async function waiting(options: Parameters<typeof openPage>[1], slow = 0) {
    const kept = disk();
    kept.slow = slow;
    const page = await openPage(kept, { ...options, manager: { backgroundReplies: false }, configure: (c) => c.setQueueWhileStreaming(true) });
    const { chat } = page;
    await chat.open('X');
    chat.type('q1');
    await vi.waitFor(() => expect(chat.replies).toHaveLength(1));
    chat.replies[0]!.say('half');
    await vi.waitFor(() => expect(chat.shown().at(-1)).toBe('half'));
    for (const text of ['wait one', 'wait two']) { chat.composer.setValue(text); chat.composer.queue(); }
    chat.composer.setValue('typing');
    return { page, chat };
}

describe.each([['drafts kept', true], ['drafts not kept', false]])('%s', (_label, keepDrafts) => {
    it.each([['at once', 0], ['from a slow store', 5]])('opened %s, the other conversation gets none of it, and coming back gives it all back', async (_how, slow) => {
        const { page, chat } = await waiting({ keepDrafts }, slow);
        await chat.open('Y');
        await settle(30);
        // What is being typed stays in the field unless drafts are kept, as ever.
        expect(chat.composer.value).toBe(keepDrafts ? '' : 'typing');
        expect(chat.composer.queued).toEqual([]);
        await chat.open('X');
        await settle(30);
        expect(chat.composer.value).toBe('wait one\n\nwait two\n\ntyping');
        page.close();
    });

    it('a new chat gets none of it either', async () => {
        const { page, chat } = await waiting({ keepDrafts });
        await chat.open(null);
        await settle(20);
        expect(chat.composer.value).toBe(keepDrafts ? '' : 'typing');
        page.close();
    });

    it('a file that waited comes back with it', async () => {
        Object.assign(URL, { createObjectURL: () => 'blob:here', revokeObjectURL: () => undefined });
        const { page, chat } = await waiting({ keepDrafts });
        const file = new File(['x'], 'a.txt', { type: 'text/plain' });
        chat.composer.setValue('with a file');
        chat.composer.addAttachments([file]);
        chat.composer.queue();
        await chat.open('Y');
        await settle(20);
        expect(chat.composer.attachments).toEqual([]);
        await chat.open('X');
        await settle(20);
        expect(chat.composer.attachments).toEqual([file]);
        page.close();
    });
});
