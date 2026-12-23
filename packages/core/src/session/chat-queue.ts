/** The messages written during a reply, waiting for it to end. They belong to the chat, not to its field. */
import type { AparteMessageToken } from '../types/models.js';
import { uuid } from '../utils/uuid.js';

export interface QueuedMessage {
    readonly id: string;
    content: string;
    files?: File[];
    tokens?: AparteMessageToken[];
    meta?: Record<string, unknown>;
    modelId?: string;
    providerId?: string;
}

export class ChatQueue {
    private _items: readonly QueuedMessage[] = [];
    private _held = false;
    private readonly _listeners = new Set<() => void>();

    /** First to go first. The same array until it changes. */
    get items(): readonly QueuedMessage[] { return this._items; }
    /** The reply was stopped, or failed: nothing leaves on its own until the person says so. */
    get held(): boolean { return this._held; }

    subscribe(listener: () => void): () => void {
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }

    private _set(items: readonly QueuedMessage[], held: boolean): void {
        this._items = items;
        this._held = held && items.length > 0;
        for (const listener of [...this._listeners]) listener();
    }

    /** The id it waits under. A message more is the person going on: what was held goes with it. */
    push(message: Omit<QueuedMessage, 'id'>): string {
        const id = uuid();
        this._set([...this._items, { ...message, id }], false);
        return id;
    }

    /** Take one back, or all of them. */
    take(id?: string): QueuedMessage[] {
        const taken = this._items.filter((m) => id === undefined || m.id === id);
        if (taken.length > 0) this._set(this._items.filter((m) => !taken.includes(m)), this._held);
        return taken;
    }

    /** The first one, to send it. */
    next(): QueuedMessage | undefined {
        const first = this._items[0];
        if (first) this._set(this._items.slice(1), this._held);
        return first;
    }

    /** It could not go: first again, and held. */
    putBack(message: QueuedMessage): void { this._set([message, ...this._items], true); }

    hold(on: boolean): void { if (on !== this._held && this._items.length > 0) this._set(this._items, on); }
}
