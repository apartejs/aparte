// @vitest-environment jsdom
/**
 * Plain HTML: a panel is closed (its chat let go of, and taken out of the page) and opened again with a new controller on the same
 * element, on the same conversation. What waited for the reply is in the field again, and so is what was being typed.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationController } from '../../../index.js';
import { asked, closePages, nth, page, tick, type Page } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
async function closedThenOpened(p: Page, options: object = {}): Promise<() => void> {
    const id = p.controller.activeId!, v = p.viewport;
    p.unbind();
    p.el.remove();
    await tick(30);
    document.body.append(p.el);
    const again = new AparteConversationController({
        hostId: p.el.id, host: p.el, getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
        clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t),
    }, { manager: p.manager, ...options });
    const off = again.bind();
    await again.setConversationId(id);
    await tick(30);
    return off;
}

it('a message that waited for the reply', async () => {
    const p = await page();
    await asked(p, 'one');
    p.send('two');
    await (await nth(p, 2)).text('half');
    p.type('and this, after');
    const off = await closedThenOpened(p);
    const { value } = p.composer();
    off();
    expect(value).toBe('and this, after');
});

it('what was being typed, with `keepDrafts` and a store that keeps none', async () => {
    const p = await page({ drafts: true });
    await asked(p, 'one');
    p.composer().setValue('three paragraphs');
    const off = await closedThenOpened(p, { keepDrafts: true });
    const { value } = p.composer();
    off();
    expect(value).toBe('three paragraphs');
});
