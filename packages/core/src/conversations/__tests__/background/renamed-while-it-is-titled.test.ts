// @vitest-environment jsdom
/** The person names a conversation while a model still makes its title. */
import { afterEach, expect, it, vi } from 'vitest';
import { closePages, nth, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('the name is theirs', async () => {
    let titled!: (title: string) => void;
    const p = await page({ manager: { titleProvider: () => new Promise<string>((resolve) => { titled = resolve; }) } });
    p.send('one');
    await (await nth(p, 1)).end();
    await until(() => expect(titled).toBeTypeOf('function'));
    const id = p.controller.activeId!;
    await p.manager.updateTitle(id, 'My own title');
    titled('What the model says');
    await tick(20);
    expect(p.disk.get(id).title).toBe('My own title');
});
