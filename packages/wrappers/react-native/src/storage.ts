import type { AparteConversation, AparteStorageAdapter } from '@aparte/core/logic';

/** What AsyncStorage gives, and what MMKV or SQLite give behind three functions. The app brings it. */
export interface AparteKeyValue {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<unknown>;
    removeItem(key: string): Promise<unknown>;
}

/** One line for every adapter over the same store, so an app may call `keyValueStorage` twice. */
const lines = new WeakMap<AparteKeyValue, Promise<unknown>>();

/**
 * Keep conversations on the phone: one key per conversation, and one that lists them.
 *
 * Every read and write goes one after the other, so two never cross. A conversation that cannot be
 * read is said once in the console and left where it is: nothing is ever written over it.
 *
 * @param prefix The keys start with it: `aparte:index`, `aparte:<id>`.
 */
export function keyValueStorage(store: AparteKeyValue, prefix = 'aparte'): AparteStorageAdapter {
    const index = `${prefix}:index`;
    const key = (id: string): string => `${prefix}:${id}`;

    const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
        const mine = (lines.get(store) ?? Promise.resolve()).then(run, run);
        lines.set(store, mine.catch(() => undefined));
        return mine;
    };
    const ids = async (): Promise<string[]> => JSON.parse((await store.getItem(index)) ?? '[]') as string[];
    /** `null`: the store has it no more. A row that is there and cannot be read rejects: the two are never taken for each other. */
    const read = async (id: string): Promise<AparteConversation | null> => {
        // Some stores say `undefined`.
        const row = await store.getItem(key(id)) as string | null | undefined;
        return row == null ? null : JSON.parse(row) as AparteConversation;
    };
    const write = async (conversation: AparteConversation): Promise<void> => {
        await store.setItem(key(conversation.id), JSON.stringify(conversation));
        const known = await ids();
        if (!known.includes(conversation.id)) await store.setItem(index, JSON.stringify([...known, conversation.id]));
    };

    return {
        loadAll: () => inTurn(async () => {
            const rows = await Promise.all((await ids()).map(async (id) => {
                try {
                    return await read(id);
                } catch (error) {
                    console.warn(`[aparte] The conversation ${id} could not be read; it is left where it is.`, error);
                    return null;
                }
            }));
            return rows.filter((row) => row !== null).sort((a, b) => b.updatedAt - a.updatedAt);
        }),
        save: (conversation) => inTurn(() => write(conversation)),
        update: (id, change) => inTurn(async () => {
            const next = change(await read(id));
            if (next) await write(next);
        }),
        // The list first: an app killed between the two shows no empty line.
        delete: (id) => inTurn(async () => {
            await store.setItem(index, JSON.stringify((await ids()).filter((one) => one !== id)));
            await store.removeItem(key(id));
        }),
    };
}
