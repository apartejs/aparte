/**
 * `@aparte/plugin-storage-idb` — conversations kept in the browser, in IndexedDB.
 *
 * An `AparteStorageAdapter` for `AparteConversationManager`, with split storage: the list
 * is read from small rows (`loadMeta`), a conversation's messages only when it is opened
 * (`loadFull`), and an attachment's file is kept in its own store, so a picture a person
 * sent is still there after a reload. No server, no dependency.
 *
 * ```ts
 * import { AparteConversationManager } from '@aparte/core';
 * import { createIdbStorage } from '@aparte/plugin-storage-idb';
 *
 * const manager = new AparteConversationManager(createIdbStorage());
 * await manager.init();
 * ```
 *
 * Three object stores in one database (`aparte` by default):
 *
 * - `conversations` — the meta row (`id`, `title`, dates, `pinnedAt`, `archivedAt`): what
 *   the list needs, so listing never reads a message.
 * - `payloads` — `messages` and the branching `tree`, by conversation id, with every
 *   attachment's `blob` taken out and its session-scoped `blob:` URL dropped.
 * - `attachments` — one row per file, keyed by conversation and attachment, indexed by
 *   message; the file is kept as its bytes, and `loadFull` gives each attachment its `Blob`
 *   back with a fresh object URL, given back to the browser when the conversation is deleted.
 */
import type {
    AparteAttachmentRow,
    AparteConversation,
    AparteConversationMeta,
    AparteStorageAdapter,
} from '@aparte/core';

/** Options for {@link createIdbStorage}. */
export interface IdbStorageOptions {
    /**
     * The database name. Two chats on one origin that must not share their
     * conversations take two names.
     * @default 'aparte'
     */
    name?: string;
    /**
     * The `IDBFactory` to open the database with — the page's `indexedDB` by default. A
     * test passes `fake-indexeddb`'s.
     */
    indexedDB?: IDBFactory;
    /**
     * Turns a stored file back into a URL the chat can show, when a conversation is
     * loaded. `URL.createObjectURL` by default; where it does not exist, an attachment comes
     * back with its `blob` and an empty `url` (a `blob:` URL is not kept: it dies with its
     * page). A `blob:` `thumbnailUrl` is not kept either, nor rebuilt. The URLs made by default are
     * revoked when their conversation is deleted; those of your own function are yours to revoke.
     */
    objectUrl?: (blob: Blob) => string;
}

/** The adapter {@link createIdbStorage} returns: the storage contract, and `close()`. */
export interface IdbStorage extends Required<Pick<AparteStorageAdapter,
    'loadAll' | 'save' | 'update' | 'delete' | 'archive' | 'unarchive' | 'loadMeta' | 'loadFull' | 'pin' | 'unpin' | 'rename' | 'loadAttachments'>> {
    /** Close the database connection. The adapter opens it again on its next call. */
    close(): void;
}

const VERSION = 1;
const CONVERSATIONS = 'conversations';
const PAYLOADS = 'payloads';
const ATTACHMENTS = 'attachments';
const BY_MESSAGE = 'byMessage';
const BY_CONVERSATION = 'byConversation';
const SCHEMA_VERSION = 2;

interface PayloadRow {
    id: string;
    messages: AparteConversation['messages'];
    tree?: AparteConversation['tree'];
}

/**
 * An attachment as stored: its bytes, not its `Blob`. Safari's private browsing — and
 * Playwright's WebKit, whose contexts are private — refuses a `Blob` in IndexedDB
 * (`UnknownError`) and takes an `ArrayBuffer`; the `Blob` is built again on the way out.
 */
interface FileRow extends Omit<AparteAttachmentRow, 'blob'> {
    bytes: ArrayBuffer;
}

const rowOf = ({ bytes, ...row }: FileRow): AparteAttachmentRow => ({ ...row, blob: new Blob([bytes], { type: row.mimeType }) });

/** A request's result, as a promise. */
function done<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * A transaction's end: resolves when it commits, rejects when it aborts or fails. Taken
 * right after the transaction is opened, so the first failure is the one reported.
 */
function committed(tx: IDBTransaction): Promise<void> {
    // Listeners, not `on…` properties: a second waiter on the same transaction must not
    // replace the first.
    const end = new Promise<void>((resolve, reject) => {
        tx.addEventListener('complete', () => resolve());
        // A request's error reaches the transaction before `tx.error` is set (at the abort).
        tx.addEventListener('error', (event) => reject((event.target as IDBRequest | null)?.error ?? tx.error));
        tx.addEventListener('abort', () => reject(tx.error ?? new Error('IndexedDB transaction aborted')));
    });
    // Awaited at the end of the work; a rejection before then is not "unhandled".
    end.catch(() => {});
    return end;
}

/**
 * Run `work` inside `tx`, all or nothing: a throw (a value structured clone refuses, a
 * quota) aborts the transaction, so no store keeps half of a write, and the throw is what
 * the caller gets.
 */
async function atomically(tx: IDBTransaction, work: () => Promise<void> | void): Promise<void> {
    const end = committed(tx);
    try {
        await work();
    } catch (error) {
        try { tx.abort(); } catch { /* already finished */ }
        await end.catch(() => {});
        throw error;
    }
    await end;
}

/** The meta row of a conversation: everything but its messages and tree. */
function metaOf({ messages: _messages, tree: _tree, ...meta }: AparteConversation): AparteConversationMeta {
    return { ...meta, schemaVersion: SCHEMA_VERSION };
}

type Json = unknown;
/**
 * A plain object — what a message is made of. A `Date`, a `Map`, a typed array or a `Blob`
 * is not walked into nor rebuilt: structured clone keeps them as they are.
 */
const isRecord = (value: Json): value is Record<string, Json> => {
    if (typeof value !== 'object' || value === null) return false;
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
};

/**
 * Every attachment (an object with an `id` in an `attachments` array) found anywhere in a
 * message list or a tree, with the message id it hangs from. The tree's shape is core's,
 * and it nests messages, so the walk is generic rather than tied to it. The same attachment
 * is found twice when a conversation has a tree (its active path is in both); the message
 * list is walked first, so it names the message.
 */
function attachmentsIn(root: Json, found: Array<{ attachment: Record<string, Json>; msgId: string }> = [], msgId = ''): typeof found {
    if (Array.isArray(root)) {
        for (const item of root) attachmentsIn(item, found, msgId);
    } else if (isRecord(root)) {
        const here = typeof root.id === 'string' && Array.isArray(root.attachments) ? root.id : msgId;
        for (const [key, value] of Object.entries(root)) {
            if (key === 'attachments' && Array.isArray(value)) {
                for (const a of value) if (isRecord(a) && typeof a.id === 'string') found.push({ attachment: a, msgId: here });
            } else {
                attachmentsIn(value, found, here);
            }
        }
    }
    return found;
}

/**
 * A copy of `value` without the attachments' files: `blob` goes to its own store, and a
 * `blob:` URL dies with the page that made it, so it is not kept either.
 */
function withoutFiles<T>(value: T): T {
    if (Array.isArray(value)) return value.map(withoutFiles) as T;
    if (!isRecord(value)) return value;
    const copy: Record<string, Json> = {};
    for (const [key, item] of Object.entries(value)) {
        if (key === 'attachments' && Array.isArray(item)) {
            copy[key] = item.map((a) => {
                if (!isRecord(a) || !(a.blob instanceof Blob)) return withoutFiles(a);
                const { blob: _blob, ...rest } = a;
                if (typeof rest.url === 'string' && rest.url.startsWith('blob:')) rest.url = '';
                if (typeof rest.thumbnailUrl === 'string' && rest.thumbnailUrl.startsWith('blob:')) delete rest.thumbnailUrl;
                return rest;
            });
        } else {
            copy[key] = withoutFiles(item);
        }
    }
    return copy as T;
}

/** `value` without what IndexedDB refuses: a function, an element of the page, an object of the app's own class it cannot copy. */
function withoutRefused(value: Json): Json {
    if (Array.isArray(value)) return value.map(withoutRefused);
    if (isRecord(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, item]): [string, Json] => [key, withoutRefused(item)]).filter(([, item]) => item !== undefined));
    }
    try {
        return structuredClone(value);
    } catch {
        return undefined;
    }
}

const isNamed = (error: unknown, name: string): boolean => (error as { name?: unknown } | null)?.name === name;

/**
 * Create an IndexedDB storage adapter for `AparteConversationManager`. The database opens on
 * the first call, not here, so creating the adapter during a server render is harmless.
 */
export function createIdbStorage(options: IdbStorageOptions = {}): IdbStorage {
    const name = options.name ?? 'aparte';
    /** The URLs made here, each with the conversations whose messages carry it. An app that makes its own lets go of them itself. */
    const made = new Map<string, Set<string>>();
    const ownUrl = (blob: Blob): string => {
        const url = URL.createObjectURL(blob);
        made.set(url, new Set());
        return url;
    };
    const objectUrl = options.objectUrl ?? (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? ownUrl : undefined);
    /** A conversation is gone: a URL keeps its file in memory until the page closes, unless it is given back. */
    const letGoOfUrls = (convId: string): void => {
        for (const [url, holders] of made) {
            if (!holders.delete(convId) || holders.size > 0) continue;
            made.delete(url);
            URL.revokeObjectURL(url);
        }
    };
    let opening: Promise<IDBDatabase> | undefined;

    const db = (): Promise<IDBDatabase> => {
        if (opening) return opening;
        const factory = options.indexedDB ?? (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
        if (!factory) return Promise.reject(new Error('[aparte] storage-idb: this environment has no IndexedDB.'));
        const request = factory.open(name, VERSION);
        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(CONVERSATIONS)) database.createObjectStore(CONVERSATIONS, { keyPath: 'id' });
            if (!database.objectStoreNames.contains(PAYLOADS)) database.createObjectStore(PAYLOADS, { keyPath: 'id' });
            if (!database.objectStoreNames.contains(ATTACHMENTS)) {
                // Keyed by conversation AND attachment: a conversation copied into another
                // with the same attachment ids keeps its own files.
                const files = database.createObjectStore(ATTACHMENTS, { keyPath: ['convId', 'id'] });
                files.createIndex(BY_MESSAGE, 'msgId');
                files.createIndex(BY_CONVERSATION, 'convId');
            }
        };
        opening = done(request).then((database) => {
            // Another tab upgrading the schema asks this one to let go, so it is not blocked.
            database.onversionchange = () => { database.close(); opening = undefined; };
            database.onclose = () => { opening = undefined; };
            return database;
        }, (error: unknown) => {
            opening = undefined;
            throw error;
        });
        return opening;
    };

    /**
     * For each file, the conversations this adapter knows hold it in the database — as it
     * came back from it or went into it — so saving a conversation again does not rewrite
     * it. By conversation: the same `Blob` in a copy of a conversation is that copy's to
     * store. A row found missing is written again whatever this says (see `save`).
     */
    const inStore = new WeakMap<Blob, Set<string>>();
    const known = (blob: Blob, convId: string) => inStore.get(blob)?.has(convId) ?? false;
    const remember = (blob: Blob, convId: string) => {
        const holders = inStore.get(blob) ?? new Set<string>();
        holders.add(convId);
        inStore.set(blob, holders);
    };

    /** Give each stored attachment of a conversation its file and a URL for this page. */
    const rehydrate = (conv: AparteConversation, rows: AparteAttachmentRow[]): AparteConversation => {
        if (rows.length === 0) return conv;
        const byId = new Map(rows.map((row) => [row.id, row]));
        const urls = new Map<string, string>();
        for (const { attachment } of attachmentsIn([conv.messages, conv.tree])) {
            const row = byId.get(attachment.id as string);
            if (!row) continue;
            remember(row.blob, conv.id);
            attachment.blob = row.blob;
            if (objectUrl) {
                if (!urls.has(row.id)) urls.set(row.id, objectUrl(row.blob));
                attachment.url = urls.get(row.id)!;
                made.get(attachment.url as string)?.add(conv.id);
            }
        }
        return conv;
    };

    const updateMeta = async (id: string, change: (meta: AparteConversationMeta) => void): Promise<void> => {
        const tx = (await db()).transaction(CONVERSATIONS, 'readwrite');
        await atomically(tx, async () => {
            const store = tx.objectStore(CONVERSATIONS);
            const meta = await done(store.get(id) as IDBRequest<AparteConversationMeta | undefined>);
            if (meta) {
                change(meta);
                store.put(meta);
            }
        });
    };

    const loadMeta = async (): Promise<AparteConversationMeta[]> => {
        const tx = (await db()).transaction(CONVERSATIONS, 'readonly');
        const rows = await done(tx.objectStore(CONVERSATIONS).getAll() as IDBRequest<AparteConversationMeta[]>);
        return rows.sort((a, b) => b.updatedAt - a.updatedAt);
    };

    const loadFull = async (id: string): Promise<AparteConversation | null> => {
        const tx = (await db()).transaction([CONVERSATIONS, PAYLOADS, ATTACHMENTS], 'readonly');
        const [meta, payload, rows] = await Promise.all([
            done(tx.objectStore(CONVERSATIONS).get(id) as IDBRequest<AparteConversationMeta | undefined>),
            done(tx.objectStore(PAYLOADS).get(id) as IDBRequest<PayloadRow | undefined>),
            done(tx.objectStore(ATTACHMENTS).index(BY_CONVERSATION).getAll(id) as IDBRequest<FileRow[]>),
        ]);
        if (!meta) return null;
        const conv: AparteConversation = { ...meta, messages: payload?.messages ?? [] };
        if (payload?.tree) conv.tree = payload.tree;
        return rehydrate(conv, rows.map(rowOf));
    };

    /** What was left out of a write is said once: every save of its conversation would say it again. */
    const said = new Set<string>();
    const leftOut = (key: string, message: string, error: unknown): void => {
        if (said.has(key)) return;
        said.add(key);
        console.warn(`[aparte] storage-idb: ${message}`, error);
    };
    /** Write a row, without the values IndexedDB refuses: one of them would refuse the words around it, and every save after. */
    const put = <Row extends { id: string }>(store: IDBObjectStore, row: Row): void => {
        try {
            store.put(row);
        } catch (error) {
            if (!isNamed(error, 'DataCloneError')) throw error;
            store.put(withoutRefused(row));
            leftOut(`value:${row.id}`, 'the conversation holds a value IndexedDB cannot keep (a function, for one). It is saved without it.', error);
        }
    };

    /**
     * Read a conversation, change it, write it: one transaction, which another tab waits for. All or
     * nothing, but for a file that cannot be read any more, or that there is no room for: the words are
     * kept without it, and the next write tries it again.
     */
    const update = async (id: string, change: (stored: AparteConversation | null) => AparteConversation | null): Promise<void> => {
        const database = await db();
        /** By attachment. `null`: it is left out of this write. */
        const bytes = new Map<string, ArrayBuffer | null>();
        const names = new Map<string, string>();
        const leave = (fileId: string, why: string, error: unknown): void => {
            bytes.set(fileId, null);
            leftOut(`file:${fileId}`, `${names.get(fileId)} is not kept: ${why}. Its message is saved without it.`, error);
        };
        for (;;) {
            const unread: [string, Blob][] = [];
            const tx = database.transaction([CONVERSATIONS, PAYLOADS, ATTACHMENTS], 'readwrite');
            const written = atomically(tx, async () => {
                const attachments = tx.objectStore(ATTACHMENTS);
                const [meta, payload, keys] = await Promise.all([
                    done(tx.objectStore(CONVERSATIONS).get(id) as IDBRequest<AparteConversationMeta | undefined>),
                    done(tx.objectStore(PAYLOADS).get(id) as IDBRequest<PayloadRow | undefined>),
                    done(attachments.index(BY_CONVERSATION).getAllKeys(id)),
                ]);
                const conv = change(meta ? { ...meta, messages: payload?.messages ?? [], ...(payload?.tree ? { tree: payload.tree } : {}) } : null);
                if (!conv) return;
                // Each attachment once (a conversation with a tree has its active path twice),
                // named by the first message it was found in.
                const found = new Map<string, { attachment: Record<string, Json>; msgId: string }>();
                for (const entry of attachmentsIn([conv.messages, conv.tree])) {
                    // A copy of a conversation shows the files of the first under the same URLs.
                    made.get(entry.attachment.url as string)?.add(id);
                    if (!found.has(entry.attachment.id as string)) found.set(entry.attachment.id as string, entry);
                }
                const stored = new Set(keys.map((key) => String((key as [string, string])[1])));
                // A file already stored is not written again; one held without its blob (saved
                // before, loaded back without it) keeps its row.
                const files = [...found].filter(([fileId, { attachment }]) => attachment.blob instanceof Blob && bytes.get(fileId) !== null && !(stored.has(fileId) && known(attachment.blob, id)));
                unread.push(...files.flatMap(([fileId, { attachment }]): [string, Blob][] => (bytes.has(fileId) ? [] : [[fileId, attachment.blob as Blob]])));
                for (const [fileId, { attachment }] of files) names.set(fileId, String(attachment.name));
                if (unread.length > 0) return;
                put(tx.objectStore(CONVERSATIONS), metaOf(conv));
                put(tx.objectStore(PAYLOADS), { id, messages: withoutFiles(conv.messages), ...(conv.tree ? { tree: withoutFiles(conv.tree) } : {}) } satisfies PayloadRow);
                for (const [fileId, { attachment, msgId }] of files) {
                    const blob = attachment.blob as Blob;
                    const row: FileRow = {
                        id: fileId,
                        convId: id,
                        msgId,
                        name: typeof attachment.name === 'string' ? attachment.name : '',
                        mimeType: typeof attachment.type === 'string' && attachment.type ? attachment.type : blob.type,
                        size: typeof attachment.size === 'number' ? attachment.size : blob.size,
                        bytes: bytes.get(fileId)!,
                    };
                    attachments.put(row);
                }
                // A file whose attachment left the conversation (a message edited or deleted)
                // goes with it.
                for (const fileId of stored) if (!found.has(fileId)) attachments.delete([id, fileId]);
                // Counted as stored once the transaction commits, not before.
                void committed(tx).then(() => { for (const [, { attachment }] of files) remember(attachment.blob as Blob, id); }, () => {});
            });
            try {
                await written;
            } catch (error) {
                const [heaviest] = [...bytes].filter(([, read]) => read).sort(([, a], [, b]) => b!.byteLength - a!.byteLength);
                if (!heaviest || !isNamed(error, 'QuotaExceededError')) throw error;
                leave(heaviest[0], 'there is no room left for it', error);
                continue;
            }
            if (unread.length === 0) return;
            // The bytes of a file cannot be read inside a transaction (awaiting anything but one of
            // its requests lets it commit): nothing was written, they are read, and it starts over.
            await Promise.all(unread.map(async ([fileId, blob]) => {
                try {
                    bytes.set(fileId, await blob.arrayBuffer());
                } catch (error) {
                    leave(fileId, 'it cannot be read any more (it was moved, deleted or changed since it was attached)', error);
                }
            }));
        }
    };

    return {
        loadMeta,
        loadFull,

        async loadAll() {
            const metas = await loadMeta();
            const all = await Promise.all(metas.map((meta) => loadFull(meta.id)));
            return all.filter((conv): conv is AparteConversation => conv !== null);
        },

        save: (conv) => update(conv.id, () => conv),
        update,

        async delete(id) {
            const tx = (await db()).transaction([CONVERSATIONS, PAYLOADS, ATTACHMENTS], 'readwrite');
            await atomically(tx, async () => {
                tx.objectStore(CONVERSATIONS).delete(id);
                tx.objectStore(PAYLOADS).delete(id);
                const attachments = tx.objectStore(ATTACHMENTS);
                for (const key of await done(attachments.index(BY_CONVERSATION).getAllKeys(id))) attachments.delete(key);
            });
            letGoOfUrls(id);
        },

        archive: (id) => updateMeta(id, (meta) => { meta.archivedAt = Date.now(); }),
        unarchive: (id) => updateMeta(id, (meta) => { delete meta.archivedAt; }),
        pin: (id) => updateMeta(id, (meta) => { meta.pinnedAt = Date.now(); }),
        unpin: (id) => updateMeta(id, (meta) => { delete meta.pinnedAt; }),
        // A title the person typed: no longer the manager's to change, after a reload too.
        rename: (id, title) => updateMeta(id, (meta) => { meta.title = title; (meta as AparteConversation).autoTitle = false; }),

        // Every file stored under that message id — in a copy of a conversation that kept its
        // message ids, the copy's too.
        async loadAttachments(msgId) {
            const tx = (await db()).transaction(ATTACHMENTS, 'readonly');
            return (await done(tx.objectStore(ATTACHMENTS).index(BY_MESSAGE).getAll(msgId) as IDBRequest<FileRow[]>)).map(rowOf);
        },

        close() {
            void opening?.then((database) => database.close(), () => {});
            opening = undefined;
        },
    };
}
