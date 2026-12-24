// @vitest-environment jsdom
/** A tool writes while the person reads another conversation, and on a row that shows none of it. */
import { afterEach, expect, it, vi } from 'vitest';
import type { AparteToolContext } from '../../../types/index.js';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

async function building(details: boolean) {
    let write!: (text: string) => void, end!: () => void;
    const p = await page({ tools: (c) => {
        c.registerToolDisplay('*', { details });
        c.registerTool({ name: 'build', description: 'x', inputSchema: { type: 'object' } } as never, (call, _signal, context?: AparteToolContext) => new Promise((resolve) => {
            write = (t) => context!.run!.output(t);
            end = () => resolve({ toolCallId: call.id, content: 'exit 0' });
        }));
    } });
    p.send('build');
    await until(() => expect(p.replies).toHaveLength(1));
    await tick();
    await p.replies[0]!.call('c1', 'build');
    void p.replies[0]!.end();
    await until(() => expect(write).toBeTypeOf('function'));
    return { p, id: p.controller.activeId!, write: (t: string) => write(t), end: () => end() };
}
const output = (el: HTMLElement): string | undefined => el.querySelector('[data-part="output"] code')?.textContent ?? undefined;

it('left while it writes: back, the row holds every line once, and goes on', async () => {
    const { p, id, write, end } = await building(true);
    write('one\n');
    await until(() => expect(output(p.el)).toBe('one\n'));
    await p.open(null);
    write('two\n');
    await tick(80);
    write('three\n');
    await tick(80);
    expect(p.screen()).toBe('');
    await p.open(id);
    await until(() => expect(output(p.el)).toBe('one\ntwo\nthree\n'));
    write('four\n');
    await until(() => expect(output(p.el)).toBe('one\ntwo\nthree\nfour\n'));
    end();
    await until(() => expect(output(p.el)).toBe('exit 0'));
});

it('a row with nothing behind its line: what is written moves nothing on screen', async () => {
    const { p, write, end } = await building(false);
    await tick(20);
    const changes: MutationRecord[] = [];
    const seen = new MutationObserver((list) => { changes.push(...list); });
    seen.observe(p.el.querySelector('.aparte-segment-tool-call')!, { subtree: true, childList: true, attributes: true, characterData: true });
    write('compiling\n');
    await tick(100);
    expect(p.viewport.getMessages().at(-1).segments[0].result).toBe('compiling\n');
    expect(changes.map((c) => `${c.type} ${c.attributeName ?? ''}`)).toEqual([]);
    expect(p.el.innerHTML).not.toContain('compiling');
    seen.disconnect();
    end();
});
