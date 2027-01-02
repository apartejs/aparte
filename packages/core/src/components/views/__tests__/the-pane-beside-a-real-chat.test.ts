// @vitest-environment jsdom
/** The pane beside a chat with its client, its manager and its store: what a test that plays the chat cannot see. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, openPage, settle } from '../../../conversations/__tests__/pages-on-one-disk.js';
import { defineViews, type AparteViews } from '../aparte-views.js';
import type { AparteViewsState } from '../open-views.js';

defineViews();
let page: Awaited<ReturnType<typeof openPage>>;
afterEach(() => { page.close(); document.body.replaceChildren(); vi.restoreAllMocks(); });

async function beside(options: Parameters<typeof openPage>[1] = {}) {
    page = await openPage(new Disk(conversation('a', asked('a0')), conversation('b', asked('b0'))), options);
    const pane = document.createElement('aparte-views') as AparteViews;
    pane.setAttribute('for', page.chat.el.id);
    const kept = new Map<string | null, AparteViewsState>();
    pane.addEventListener('aparte-views-change', (event) => {
        const { conversation: id, by: _by, ...state } = (event as CustomEvent).detail;
        kept.set(id, state);
    });
    pane.restore = (id) => kept.get(id);
    pane.registerView({ id: 'terminal', label: 'Terminal', follows: ['run_command'], mount: () => ({ update() {}, destroy() {} }) });
    const button = document.createElement('button');
    button.setAttribute('data-aparte-views-toggle', '');
    document.body.append(button, pane);
    await settle(5);
    return { pane, button, open: () => pane.state.open.map((view) => view.type) };
}

it.each([['on screen', true], ['while another is', false]])('a conversation archived %s comes back with its tabs', async (_when, shown) => {
    const { pane, open } = await beside();
    await page.chat.open('a');
    await settle(10);
    pane.open('terminal');
    await settle(5);
    if (!shown) { await page.chat.open('b'); await settle(10); }
    await page.manager.archive('a');
    await settle(20);
    await page.chat.open('b');
    await settle(10);
    await page.manager.unarchive('a');
    await page.chat.open('a');
    await settle(20);
    expect(open()).toEqual(['terminal']);
});

describe('a server that breaks off in the middle of a tool', () => {
    it.each([['on screen', false], ['in a conversation that was left', true]])('%s: the mark goes with the reply', async (_where, left) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        let breaks!: () => void;
        const { button } = await beside({ client: { streamRunner: async ({ emitter }: { emitter(event: unknown): void }) => {
            emitter({ type: 'run-start' });
            emitter({ type: 'tool-start', toolCallId: 'c1', name: 'run_command', input: {} });
            emitter({ type: 'tool-running', toolCallId: 'c1' });
            await new Promise<void>((done) => { breaks = done; });
            throw new Error('network');
        } } as never });
        await page.chat.open('a');
        await settle(10);
        page.chat.type('go');
        await settle(150);
        expect(button.dataset['mark']).toBe('working');
        if (left) { await page.chat.open('b'); await settle(20); }
        breaks();
        await settle(60);
        if (left) { await page.chat.open('a'); await settle(40); }
        expect(button.dataset['mark']).not.toBe('working');
    });
});
