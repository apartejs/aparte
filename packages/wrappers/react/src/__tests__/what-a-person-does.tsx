/** What a person does in a chat, and reads of it, beside the store and the model of `a-slow-store.ts`. */
import { expect, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { slowBench, Reply } from './a-slow-store';

export type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void; queue(): void };
export const wait = (ms = 40): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
export const composerOf = (chat: ParentNode): Composer => chat.querySelector<Composer>('aparte-composer')!;
/** What a person reads, a line per message. */
export const read = (chat: ParentNode): string[] => [...chat.querySelectorAll('aparte-chat-bubble')]
    .map((b) => [...b.querySelectorAll('.aparte-segments, .aparte-content')].map((e) => e.textContent?.trim()).join(''));
/** A click in the list of conversations; `null`: New chat. */
export const pick = async (id: string | null): Promise<void> => {
    // Awaited, each in turn: what `act` gives back is no promise, and its `then` gives nothing to wait for.
    await act(async () => { window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } })); });
    await wait();
};
/** Type, press Enter, and wait for the model to be asked. */
export const send = async (w: Pick<ReturnType<typeof slowBench>, 'replies'>, chat: ParentNode, text: string): Promise<Reply> => {
    const n = w.replies.length;
    composerOf(chat).setValue(text);
    composerOf(chat).submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(n + 1));
    return w.replies.at(-1)!;
};
