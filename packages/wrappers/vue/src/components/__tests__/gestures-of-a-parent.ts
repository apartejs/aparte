/** The same gestures in each wrapper, on a page whose parent holds the list. `late`: a copy is written back after so many ms. */
import { expect } from 'vitest';
import type { AparteConfig, AparteMessage } from '@aparte/core';
import { said, slowBench } from './a-slow-store';

export interface Given { config: AparteConfig; id: string | null; at: number; late: number }
export interface Page { root: HTMLElement; give(next: Partial<Given>): Promise<unknown>; held(): AparteMessage[]; close(): void }
export type Open = (first: Given) => Promise<Page>;
type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void };
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const composerOf = (root: ParentNode): Composer => root.querySelector<Composer>('aparte-composer')!;
const read = (root: ParentNode): string[] => [...root.querySelectorAll('aparte-chat-bubble')].map((b) => [...b.querySelectorAll('.aparte-segments, .aparte-content')].map((e) => e.textContent?.trim()).join(''));
const pick = async (id: string | null): Promise<void> => { window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } })); await wait(); };
async function ask(w: ReturnType<typeof slowBench>, root: ParentNode, text: string) {
    const n = w.replies.length;
    composerOf(root).setValue(text);
    composerOf(root).submit();
    await wait();
    expect(w.replies).toHaveLength(n + 1);
    return w.replies.at(-1)!;
}

export async function aLateCopyOfTheOneLeft(open: Open, split: boolean): Promise<void> {
    const w = slowBench({ split });
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 60 });
    await wait();
    const reply = await ask(w, page.root, 'q1');
    reply.say('r1');
    reply.end();
    await wait(20);
    await pick('c2');
    await wait(100);
    const shown = read(page.root);
    page.close();
    w.client.stop();
    await wait();
    expect({ shown, c2: w.kept('c2') }).toEqual({ shown: ['two', 'TWO'], c2: ['two', 'TWO'] });
}

export async function theOpenOneClickedAgain(open: Open): Promise<void> {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 0 });
    await wait();
    composerOf(page.root).setValue('three paragraphs');
    await pick('c1');
    const { value } = composerOf(page.root);
    page.close();
    w.client.stop();
    expect(value).toBe('three paragraphs');
}

export async function twoCuts(open: Open): Promise<void> {
    const w = slowBench();
    w.client.start();
    const page = await open({ config: w.config, id: null, at: 0, late: 0 });
    await wait();
    (await ask(w, page.root, 'q1')).say('half of one');
    await wait();
    await page.give({ at: 1 });
    await wait();
    (await ask(w, page.root, 'q2')).say('half of two');
    await wait();
    await page.give({ at: 2 });
    await wait();
    const held = page.held().filter((m) => m.role === 'assistant').map((m) => [said(m), m.interrupted]);
    page.close();
    w.client.stop();
    expect(held).toEqual([['half of one', 'page'], ['half of two', 'page']]);
}
