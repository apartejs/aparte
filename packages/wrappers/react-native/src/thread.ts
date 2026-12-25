import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { AparteChatSession, AparteMessage, AparteSegment } from '@aparte/core/logic';
import { blocksOf } from './markdown-parse.js';

/** A piece of a reply that is drawn on its own: one block of a text, or a whole segment of another kind. */
export interface Part {
    readonly key: string;
    readonly segment: AparteSegment;
    /** The block's own text; `null` for a segment that is no text. */
    readonly text: string | null;
    /** The first of its segment: where an app's own drawing of the whole segment goes. */
    readonly first: boolean;
}

/** A message object never changes once read, so what it is cut into is found once. */
const cut = new WeakMap<AparteMessage, readonly Part[]>();

export function partsOf(message: AparteMessage): readonly Part[] {
    const known = cut.get(message);
    if (known) return known;
    const segments: readonly AparteSegment[] = message.segments?.length ? message.segments
        : message.content ? [{ id: 'content', type: 'text', content: message.content }] : [];
    const parts = segments.flatMap((segment): Part[] => (segment.type === 'text'
        ? blocksOf(segment.content).map((text, i) => ({ key: `${segment.id}.${i}`, segment, text, first: i === 0 }))
        : [{ key: segment.id, segment, text: null, first: true }]));
    cut.set(message, parts);
    return parts;
}

/** What stands under a reply: its notes, its versions, its actions. Under a last question that has none too: the app may have died before the reply. */
export const FOOT = -1;

/**
 * One row of the list. A reply is several, one per part: the system keeps what is being read in place
 * by its rows, so a long reply that is one row would slide under the reader while it is written.
 */
export interface Row { readonly key: string; readonly id: string; readonly part: number; readonly last: boolean }

function rowsOf(session: AparteChatSession): Row[] {
    return session.getMessages().flatMap((message, i, all): Row[] => {
        const { id } = message;
        const foot = { key: `${id}/foot`, id, part: FOOT, last: false };
        if (message.role !== 'assistant') return [{ key: id, id, part: 0, last: true }, ...(i === all.length - 1 ? [foot] : [])];
        const parts = partsOf(message);
        return [
            ...parts.map(({ key }, part) => ({ key: `${id}/${key}`, id, part, last: part === parts.length - 1 })),
            foot,
        ];
    });
}

/** The rows of the thread, oldest first. The same array while a text only grows: the list hears of a new paragraph, not of a new word. */
export function useRows(session: AparteChatSession): readonly Row[] {
    const held = useRef<readonly Row[]>([]);
    const read = useCallback(() => {
        const next = rowsOf(session);
        const before = held.current;
        if (next.length !== before.length || next.some((row, i) => row.key !== before[i]!.key || row.last !== before[i]!.last)) held.current = next;
        return held.current;
    }, [session]);
    return useSyncExternalStore(useCallback((run: () => void) => session.subscribeMessages(run), [session]), read, read);
}
