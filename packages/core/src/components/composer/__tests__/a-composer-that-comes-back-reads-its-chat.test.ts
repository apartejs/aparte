// @vitest-environment jsdom
/**
 * A chat kept out of the page (a tab behind Vue's `<KeepAlive>`, a view put aside) hears nothing of its reply:
 * the composer listens to the page, and it has left it. Back in it, it reads what its chat is doing.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { Disk, conversation, openPage, settle } from '../../../conversations/__tests__/pages-on-one-disk.js';

type Page = Awaited<ReturnType<typeof openPage>>;
const pages: Page[] = [];
afterEach(() => { for (const p of pages.splice(0)) p.close(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
async function writing(queue = false): Promise<Page> {
    const p = await openPage(new Disk(conversation('X')), { configure: (config) => { config.setQueueWhileStreaming(queue); } });
    pages.push(p);
    await p.chat.open('X');
    p.chat.type('one');
    await vi.waitFor(() => expect(p.chat.replies).toHaveLength(1));
    p.chat.replies[0]!.say('half');
    await vi.waitFor(() => expect(act(p)).toBe('stop'));
    await settle(5);
    return p;
}
const act = (p: Page): string | null => p.chat.el.querySelector('aparte-composer-send')!.getAttribute('data-act');
const back = async (p: Page): Promise<void> => { document.body.append(p.chat.el); await settle(5); };

it('the reply ended while it was away: the button sends, and Enter does', async () => {
    const p = await writing();
    p.chat.el.remove();
    p.chat.replies[0]!.say(' whole');
    p.chat.replies[0]!.end();
    await settle(20);
    await back(p);
    expect(act(p)).toBe('send');
    p.chat.type('two');
    await vi.waitFor(() => expect(p.chat.replies).toHaveLength(2));
});

it('what waited for that end goes', async () => {
    const p = await writing(true);
    p.chat.composer.setValue('two');
    p.chat.composer.queue();
    p.chat.el.remove();
    p.chat.replies[0]!.end();
    await settle(20);
    expect(p.chat.replies).toHaveLength(1);
    await back(p);
    await vi.waitFor(() => expect(p.chat.replies).toHaveLength(2));
    expect(p.chat.composer.queued).toEqual([]);
});

it('still being written: it goes on saying so, until its end', async () => {
    const p = await writing();
    p.chat.el.remove();
    await back(p);
    expect(act(p)).toBe('stop');
    p.chat.replies[0]!.end();
    await vi.waitFor(() => expect(act(p)).toBe('send'));
});

it("a loop of the app's own, which writes in no transcript of ours, is left alone", async () => {
    const p = await openPage(new Disk(conversation('X')));
    pages.push(p);
    window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { targetId: p.chat.el.id, messageId: 'mine' } }));
    p.chat.el.remove();
    await back(p);
    expect(p.chat.composer.streaming).toBe(true);
});
