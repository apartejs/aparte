/** The messages written during a reply, waiting for it to end. They belong to the chat, not to its field. */
import type { AparteMessageToken } from '../types/models.js';
import { uuid } from '../utils/uuid.js';

export interface QueuedMessage {
    readonly id: string;
    content: string;
    files?: File[];
    tokens?: AparteMessageToken[];
}

export class ChatQueue {
    private _items: readonly QueuedMessage[] = [];
    private readonly _listeners = new Set<() => void>();

    /** First to go first. The same array until it changes. */
    get items(): readonly QueuedMessage[] { return this._items; }

    subscribe(listener: () => void): () => void {
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }

    private _set(items: readonly QueuedMessage[]): void {
        this._items = items;
        for (const listener of [...this._listeners]) listener();
    }

    push(message: Omit<QueuedMessage, 'id'>): void {
        this._set([...this._items, { ...message, id: uuid() }]);
    }

    /** Take one back, or all of them. */
    take(id?: string): QueuedMessage[] {
        const taken = this._items.filter((m) => id === undefined || m.id === id);
        if (taken.length > 0) this._set(this._items.filter((m) => !taken.includes(m)));
        return taken;
    }

    /** The first one, to send it. */
    next(): QueuedMessage | undefined {
        const first = this._items[0];
        if (first) this._set(this._items.slice(1));
        return first;
    }
}
