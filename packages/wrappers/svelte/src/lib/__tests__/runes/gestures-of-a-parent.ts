/**
 * The same gestures in each wrapper, on a page whose parent holds the list. `late`: a copy is written back after so many ms.
 * `rows`: the list is built at each render, `rows.map(…)`. `lists`: one per conversation, `lists[id] ?? []`. `turn`: it renders again.
 */
import { expect, vi } from 'vitest';
import type { AparteConfig, AparteMessage } from '@aparte/core';
import { said, slowBench } from './a-slow-store';

export interface Given { config: AparteConfig; id: string | null; at: number; late: number; rows?: boolean; lists?: boolean; turn?: number }
export interface Page {
    root: HTMLElement;
    give(next: Partial<Given>): Promise<unknown>;
    held(): AparteMessage[];
    /** The app writes in the list it holds. */
    write(change: (list: AparteMessage[]) => AparteMessage[]): Promise<unknown>;
    close(): void;
}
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

/** What the chat adds is not told before its reply begins: a list the app builds meanwhile has not taken it out. */
export async function aListBuiltAtEachRender(open: Open): Promise<void> {
    const w = slowBench();
    await w.open();
    w.config.setKeyProvider(async () => { await wait(40); return 'k'; });
    const page = await open({ config: w.config, id: null, at: 0, late: 0, rows: true });
    await wait();
    for (const n of [1, 2]) {
        composerOf(page.root).setValue(`q${n}`);
        composerOf(page.root).submit();
        await wait(10);
        await page.give({ turn: n });
        await vi.waitFor(() => expect(w.replies).toHaveLength(n));
        w.replies[n - 1]!.say(`r${n}`);
        w.replies[n - 1]!.end();
        await wait(60);
    }
    const shown = read(page.root);
    page.close();
    w.client.stop();
    await wait();
    const all = ['q1', 'r1', 'q2', 'r2'];
    expect({ shown, kept: [...w.disk.keys()].map(w.kept) }).toEqual({ shown: all, kept: [all] });
}

/** New chat is pressed while another conversation is read: the app hears that the chat is empty, and brings nothing back in it. */
export async function aNewChatWhileOneIsRead(open: Open): Promise<void> {
    const w = slowBench({ split: true });
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 0, rows: true });
    await vi.waitFor(() => expect(page.held().map(said)).toEqual(['one', 'ONE']));
    const go = w.hold('full');
    await pick('c2');
    await pick(null);
    go();
    await wait(60);
    await page.give({ turn: 1 });
    const held = page.held().map(said), shown = read(page.root);
    (await ask(w, page.root, 'a new subject')).end();
    page.close();
    w.client.stop();
    expect({ held, shown, asked: w.requests.at(-1)!.messages.map((m) => m.content) }).toEqual({ held: [], shown: [], asked: ['a new subject'] });
}

/** `lists[id] ?? []`: the empty list of a conversation whose messages the app was not given is no order to empty it. */
export async function oneListEach(open: Open): Promise<void> {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 0, lists: true });
    const click = async (id: string): Promise<void> => {
        window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } }));
        await page.give({ id });
        await wait(60);
    };
    await wait();
    await click('c2');
    const opened = read(page.root);
    await page.give({ turn: 1 });
    await wait();
    const again = read(page.root);
    await click('c1');
    page.close();
    w.client.stop();
    expect({ opened, again, c2: w.kept('c2') }).toEqual({ opened: ['two', 'TWO'], again: ['two', 'TWO'], c2: ['two', 'TWO'] });
}

/** A copy of c1 came once c2 was open. The app then adds a notice to the list it holds: nothing of c1 comes with it. */
export async function aNoticeAfterALateCopy(open: Open): Promise<void> {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 120 });
    await wait(160);
    const reply = await ask(w, page.root, 'q1');
    reply.say('r1');
    reply.end();
    await wait(20);
    await page.give({ late: 0 });
    await pick('c2');
    await wait(160);
    await page.write((list) => [...list, { id: 'n', role: 'assistant', content: 'a notice', timestamp: 9 }]);
    await wait(100);
    const shown = read(page.root);
    page.close();
    w.client.stop();
    expect(shown).toEqual(['two', 'TWO', 'a notice']);
}

/** An app with no manager, a list per conversation: another one is opened before the reply begins. The question is not in it. */
export async function anotherListBeforeTheReply(open: Open): Promise<void> {
    const w = slowBench();
    w.client.start();
    w.config.setKeyProvider(async () => { await wait(80); return 'k'; });
    const page = await open({ config: w.config, id: 'A', at: 0, late: 0, lists: true });
    const talk = (id: string): AparteMessage[] => [{ id: `${id}-q`, role: 'user', content: id, timestamp: 1 }, { id: `${id}-a`, role: 'assistant', content: `about ${id}`, status: 'completed', timestamp: 2 }];
    await page.write(() => talk('A'));
    await wait();
    composerOf(page.root).setValue('q');
    composerOf(page.root).submit();
    await wait(10);
    const asked = read(page.root).filter(Boolean);
    await page.give({ id: 'B' });
    await page.write(() => talk('B'));
    await wait(20);
    const shown = read(page.root).filter(Boolean);
    page.close();
    w.client.stop();
    expect({ asked, shown }).toEqual({ asked: ['A', 'about A', 'q'], shown: ['B', 'about B'] });
}

/** The app shows what its server answers of each list it saved, a little late: during the next reply, that is a list without it. */
export async function aCopyDuringTheNextReply(open: Open): Promise<void> {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    await w.open();
    const page = await open({ config: w.config, id: 'c1', at: 0, late: 120 });
    await wait(180);
    const first = await ask(w, page.root, 'q1');
    first.say('r1');
    first.end();
    await wait(20);
    const second = await ask(w, page.root, 'q2');
    for (const word of ['a ', 'b ', 'c ', 'd ', 'e ', 'f ', 'g ', 'h ']) { second.say(word); await wait(25); }
    second.end();
    await wait(260);
    const shown = read(page.root);
    await pick(null);
    await wait(160);
    page.close();
    w.client.stop();
    expect({ shown, kept: w.kept('c1').map((t) => t.trim()) }).toEqual({ shown: ['one', 'ONE', 'q1', 'r1', 'q2', 'a b c d e f g h'], kept: ['one', 'ONE', 'q1', 'r1', 'q2', 'a b c d e f g h'] });
}
