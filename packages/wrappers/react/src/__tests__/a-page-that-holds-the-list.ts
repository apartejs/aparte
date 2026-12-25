/**
 * What the tests on an app that holds the list share: a page with React left to itself. No `act`: it puts the renders
 * off to its own end, and the order in which the app and the chat speak would not be the one of a browser.
 */
import { expect, vi } from 'vitest';
import type { AparteConversation } from '@aparte/core';
import type { slowBench, Reply } from './a-slow-store';
import { composerOf } from './what-a-person-does';

export type Bench = ReturnType<typeof slowBench>;
/** Call it in `beforeAll`. */
export const noAct = (): void => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; };
/** On CI everything these tests time takes three times as long, the store as well as the page: a render there can take 20 ms. */
const SLOW = process.env['CI'] ? 3 : 1;
export const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms * SLOW); });
/** A click in the list of conversations; `null`: New chat. */
export const pick = async (id: string | null): Promise<void> => { window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } })); await wait(); };
/** Type, press Enter, and wait for the model to be asked. */
export async function send(w: Pick<Bench, 'replies'>, chat: ParentNode, text: string): Promise<Reply> {
    const n = w.replies.length;
    composerOf(chat).setValue(text);
    await wait(10);
    composerOf(chat).submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(n + 1));
    return w.replies.at(-1)!;
}
/** A conversation on the disk, saved with its versions as every wrapper saves it. */
export function putWhole(w: Bench, id: string, ...texts: string[]): void {
    w.put(id, ...texts);
    const c = JSON.parse(w.disk.get(id)!) as AparteConversation;
    c.tree = { headId: c.messages.at(-1)!.id, messages: c.messages.map((message, i) => ({ message, parentId: i === 0 ? null : c.messages[i - 1]!.id })) } as never;
    w.disk.set(id, JSON.stringify(c));
}
/** The store takes so many ms to write. */
export function writesIn(w: Bench, ms: number): void {
    const { adapter } = w.manager as unknown as { adapter: { save(c: unknown): Promise<void> } };
    const save = adapter.save.bind(adapter);
    adapter.save = async (c) => { await wait(ms); return save(c); };
}
