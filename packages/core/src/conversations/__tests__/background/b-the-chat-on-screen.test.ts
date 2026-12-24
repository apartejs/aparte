// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

const started = async (p: Awaited<ReturnType<typeof page>>, text = 'one') => {
    const n = p.replies.length;
    p.send(text); await until(() => expect(p.replies).toHaveLength(n + 1)); await tick();
    return { id: p.controller.activeId!, reply: p.replies[n]! };
};

describe('B. the chat on screen is not disturbed', () => {
    it('Send is Send again; Stop there stops only what it shows', async () => {
        const p = await page();
        const one = await started(p);
        await one.reply.text('x');
        await p.open(null);
        expect(p.stopShown()).toBe(false);
        const two = await started(p, 'two');
        expect(p.stopShown()).toBe(true);
        await one.reply.end(); // the other one ends: this one is still answering
        expect(p.stopShown()).toBe(true);
        const three = one; void three;
        p.composer().cancel(); await tick();
        expect(two.reply.cut).toBe(true);
        expect(one.reply.cut).toBe(false);
    });

    it('a Stop in an idle chat, by the event or by the client, leaves the hidden reply alone', async () => {
        const p = await page();
        const one = await started(p); await p.open(null);
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: p.el.id } }));
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: {} }));
        p.client.abort(); await tick();
        expect(one.reply.cut).toBe(false);
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { conversationId: one.id } })); await tick();
        expect(one.reply.cut).toBe(true);
    });

    it('the page hears one end for each start, marked when it is only a change of conversation', async () => {
        const p = await page();
        const one = await started(p); await one.reply.text('x');
        await p.open(null); expect(p.events).toEqual(['start', 'aborted*']);
        await one.reply.text('y'); expect(p.events).toHaveLength(2);
        await p.open(one.id); expect(p.events).toEqual(['start', 'aborted*', 'start*']);
        await one.reply.end(); await until(() => expect(p.events).toEqual(['start', 'aborted*', 'start*', 'done']));
        await started(p, 'two'); await p.open(null); await p.replies[1]!.end();
        expect(p.events.slice(4)).toEqual(['start', 'aborted*']);
    });

    it('what is written there reaches neither the messages nor the element on screen', async () => {
        const p = await page();
        const one = await started(p); await p.open(null);
        const said: string[] = [];
        for (const type of ['aparte-segment-update', 'aparte-transcript-change', 'aparte-path-changed', 'aparte-conversation-loaded']) p.el.addEventListener(type, () => said.push(type));
        await one.reply.text('x'); await one.reply.text('y'); await one.reply.end();
        expect(said).toEqual([]);
        expect(p.el.querySelectorAll('aparte-chat-bubble')).toHaveLength(0);
    });

    it('the queue stays with its conversation, goes on there, and a held one waits', async () => {
        const p = await page();
        const one = await started(p); await one.reply.text('x');
        p.type('and then?'); // Enter during a reply
        expect(p.composer().queued ?? []).toHaveLength(1);
        await p.open(null);
        expect(p.composer().value).toBe(''); expect(p.composer().queued).toHaveLength(0);
        await one.reply.end();
        await until(() => expect(p.replies).toHaveLength(2));
        expect(p.replies[1]!.request.messages.at(-1)).toMatchObject({ role: 'user', content: 'and then?' });
        await p.replies[1]!.text('this'); await p.replies[1]!.end();
        await until(() => expect(p.saved(one.id)).toEqual(['u:one', 'a:x', 'u:and then?', 'a:this']));
        expect(p.seen()).toEqual([]);
    });

    it('an app that holds aparte-before-send holds a hidden message too: it waits for the person', async () => {
        const p = await page();
        const one = await started(p); p.type('and then?');
        const asked: any[] = [];
        document.addEventListener('aparte-before-send', (e) => { asked.push((e as CustomEvent).detail); e.preventDefault(); }, { once: true });
        await p.open(null); await one.reply.end(); await tick(30);
        expect(asked).toMatchObject([{ content: 'and then?', conversationId: one.id }]);
        expect(p.replies).toHaveLength(1);
        await p.open(one.id);
        expect(p.composer().value).toBe('and then?');
    });

    it('a hidden queue goes with the model it was written under', async () => {
        const p = await page();
        const one = await started(p); p.type('and then?'); await p.open(null);
        p.config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm2' });
        await one.reply.end(); await until(() => expect(p.replies).toHaveLength(2));
        expect(p.replies[1]!.request.modelId).toBe('m');
    });

    it('a stopped or failed reply holds its queue, back in the field on return', async () => {
        const p = await page(); vi.spyOn(console, 'warn').mockImplementation(() => {});
        const one = await started(p); await one.reply.text('x'); p.type('and then?');
        await p.open(null); await one.reply.fail(); await tick(30);
        expect(p.replies).toHaveLength(1);
        await p.open(one.id);
        expect(p.composer().value).toBe('and then?');
    });

    it('each conversation keeps its draft', async () => {
        const p = await page({ drafts: true });
        const one = await started(p);
        p.composer().setValue('for the first');
        await p.open(null); expect(p.composer().value).toBe('');
        p.composer().setValue('for the new one');
        await p.open(one.id); expect(p.composer().value).toBe('for the first');
        await one.reply.end();
        await p.open(null); expect(p.composer().value).toBe('for the new one');
    });

    it('a turn of the app\'s own loop is cut as in 1.x: nothing here can carry it on', async () => {
        const p = await page();
        const one = await started(p); await one.reply.end(); await until(() => expect(p.saved(one.id)).toHaveLength(2));
        const heard: any[] = []; const ear = (e: Event) => heard.push((e as CustomEvent).detail);
        window.addEventListener('aparte-abort', ear);
        p.viewport.appendMessage({ id: 'mine', role: 'assistant', content: '', status: 'streaming', timestamp: 1 });
        p.el.dispatchEvent(new CustomEvent('aparte-message-start', { bubbles: true, detail: { targetId: p.el.id, messageId: 'mine' } }));
        p.viewport.addSegment({ id: 's', type: 'text', content: 'by hand' });
        await p.open(null); await tick();
        window.removeEventListener('aparte-abort', ear);
        expect(heard).toHaveLength(1);
        expect(p.saved(one.id).at(-1)).toBe('a:by hand!page');
        expect(p.status(one.id)).toBeNull();
    });
});

describe('the row of the list', () => {
    it('answering, then a new reply, then nothing once read', async () => {
        const p = await page();
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: unknown[] };
        document.body.append(list); const draw = () => { list.conversations = p.manager.conversations; };
        const one = await started(p); draw(); await tick();
        const row = () => list.querySelector<HTMLElement>(`[data-conv-id="${one.id}"]`)!;
        await p.open(null);
        expect(row().dataset['status']).toBe('running');
        await one.reply.text('x'); await one.reply.end();
        await until(() => expect(row().dataset['status']).toBe('unread'));
        expect(row().querySelector('.aparte-conv-item__state')!.textContent).toBe('New reply');
        await p.open(one.id);
        expect(row().dataset['status']).toBeUndefined();
        // Read as it was written: nothing to say of it.
        await started(p, 'two'); await p.replies[1]!.end(); await tick();
        expect(p.status(one.id)).toBeNull();
    });

    it('its menu stops the reply, wherever it is', async () => {
        const p = await page();
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: unknown[] };
        document.body.append(list);
        const one = await started(p); await one.reply.text('x'); await p.open(null); list.conversations = p.manager.conversations; await tick();
        const more = list.querySelector<HTMLElement>(`[data-more-id="${one.id}"]`)!;
        more.click();
        const stop = list.querySelector<HTMLElement>('[data-menu-action="stop"]')!;
        expect(stop.textContent).toContain('Stop');
        stop.click(); await tick(20);
        expect(one.reply.cut).toBe(true);
        expect(p.status(one.id)).toBeNull();
        await until(() => expect(p.saved(one.id)[1]).toMatch(/^a:x/));
        more.click();
        expect(list.querySelector('[data-menu-action="stop"]')).toBeNull();
    });
});
