// @vitest-environment jsdom
/** A message that waited, its reply failed out of sight, and the person back before the store has created the conversation. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePages, holdWrites, nth, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('it is back in the field', async () => {
    const p = await page();
    const landed = holdWrites(p);
    p.send('one');
    const reply = await nth(p, 1);
    await reply.text('begun');
    p.type('and this, after');
    const id = p.controller.pendingId!;
    await p.open(null);
    await reply.fail();
    await p.open(id);
    landed();
    await tick(30);
    expect(p.composer().value).toBe('and this, after');
});
