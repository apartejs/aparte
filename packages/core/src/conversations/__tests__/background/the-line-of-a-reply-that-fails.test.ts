// @vitest-environment jsdom
/** A folded turn whose reply fails while it thinks: its line says the time and the tools, as it does once drawn again. */
import { afterEach, expect, it, vi } from 'vitest';
import { closePages, nth, page, tick } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('a tool, a thought, then a failure: the line is the one a reload shows', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = await page({ client: { maxTurns: 6 }, tools: (config) => {
        config.setTurnSummary(true);
        config.registerTool({ name: 'free', description: 'free', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: 'gave' }));
    } });
    p.send('q');
    const first = await nth(p, 1);
    await first.call('c1', 'free');
    await first.end();
    const second = await nth(p, 2);
    await second.put({ type: 'thinking', delta: 'hmm. ' });
    await second.fail();
    await tick(20);
    const line = (): (string | null)[] => [...p.el.querySelectorAll('.aparte-turn__label')].map((x) => x.textContent);
    const now = line();
    p.viewport.importTree(structuredClone(p.viewport.exportTree()));
    await tick(5);
    expect(now).toHaveLength(1);
    expect(now).toEqual(line());
});
