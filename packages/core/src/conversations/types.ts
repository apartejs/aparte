import type { AparteMessage } from '../types/models.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';

/**
 * Current schema version for `AparteConversation`. Bump when the persisted
 * shape evolves so adapters / migrations can branch on it.
 *
 * v1: monolithic — `messages[]` inline on the conversation row, attachment
 *     `url` was a session-scoped blob URL (lost on reload), artifacts inline
 *     in segments only.
 * v2: split — meta-only conversation row; messages and attachments (with real
 *     `Blob`s) get their own table. Sidebar can list without loading full payloads.
 */
export const APARTE_CONVERSATION_SCHEMA_VERSION = 2 as const;

/**
 * A single conversation (thread) — framework-agnostic.
 */
export interface AparteConversation {
    id: string;
    /**
     * The title. Decided by the manager from the first user message (the text as
     * typed, or what the title provider returns), or typed by the user. Empty when
     * the conversation has no text yet: the list shows its locale's `newChat` word,
     * and the store never carries a UI string.
     */
    title: string;
    /**
     * `true` while the title is the manager's decision. Editing the first user
     * message then re-titles; a title typed by the user (`updateTitle`) clears it
     * and is kept whatever happens to the messages. Absent on records written
     * before this field existed, which reads as "typed": an old title is never
     * overwritten.
     */
    autoTitle?: boolean;
    createdAt: number;
    updatedAt: number;
    messages: AparteMessage[];
    /**
     * Full branching tree snapshot. When present, the conversation has branch
     * history (edits, retries, sibling responses) and is loaded via `importTree`
     * rather than the flat `messages` array.
     *
     * `messages` always mirrors the active path for backward-compatibility
     * (sidebar previews, title generation, adapters that only read flat arrays).
     */
    tree?: ExportedMessageRepository;
    /** When truthy the conversation is archived (hidden from the main list). */
    archivedAt?: number;
    /** When truthy the conversation is pinned at the top of the list. */
    pinnedAt?: number;
    /**
     * Schema version of this record. Absent on legacy data (pre-versioning):
     * adapters should treat `undefined` as version 0 and migrate on read.
     */
    schemaVersion?: number;
}

/**
 * Lightweight conversation meta — what's needed to render the sidebar without
 * loading the full message history. Returned by `loadMeta()` and stored as a
 * dedicated row by split-storage adapters.
 */
export interface AparteConversationMeta {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    archivedAt?: number;
    pinnedAt?: number;
    /** Persisted schema version of the row. */
    schemaVersion?: number;
}

/**
 * Persisted attachment with the actual Blob — survives page reloads, unlike
 * the session-scoped `URL.createObjectURL()` stored on `AparteMessage`.
 * Adapters that split storage MUST keep the blob here and reconstruct the
 * `url` on demand.
 */
export interface AparteAttachmentRow {
    id: string;
    convId: string;
    msgId: string;
    name: string;
    mimeType: string;
    size: number;
    blob: Blob;
}

/**
 * Implement this interface to provide persistence for conversations.
 * All methods are async so any backend (IndexedDB, SQLite WASM, REST API…)
 * can be used. The AparteConversationManager never touches storage directly.
 *
 * The first three methods (`loadAll`, `save`, `delete`) form the minimum
 * viable adapter — everything else is optional and lets richer backends
 * expose split-storage features (fast meta listing, attachment blobs).
 *
 * What is NOT here, on purpose: memory facts, a settings key/value store, an
 * artifact gallery index. Each is a product's own table — the shape of a "memory
 * fact" or of a settings entry is the app's decision — and a public contract
 * carrying one app's schema binds every other adapter to it. An app that needs
 * them extends this interface in its own code. Nor is a row's own bookkeeping: a
 * folder id, a cached last-message preview, a message count and a token total are
 * things a store computes for itself, so they live on the adapter's own row shape
 * rather than on `AparteConversation` / `AparteConversationMeta`.
 */
export interface AparteStorageAdapter {
    /** Return all stored conversations (full payload), ordered by updatedAt desc. */
    loadAll(): Promise<AparteConversation[]>;
    /**
     * Upsert a conversation (create or update).
     *
     * An attachment arrives with its file on `attachment.blob` and a `blob:` `url` that dies
     * with the page. Keep the file: read `blob` here, before anything turns the conversation
     * into JSON, which drops it. Store no `blob:` URL; {@link loadFull} gives the attachment a
     * new one.
     */
    save(conv: AparteConversation): Promise<void>;
    /**
     * Read a conversation, let `change` say what it becomes and write that, as ONE step nothing else
     * gets between: an IndexedDB transaction, a row lock, an `If-Match`. With it core writes through
     * it, and two tabs on one conversation keep each other's words; without it {@link save} replaces
     * the record, and the last tab to save wins. Core never reads before a {@link save}, but to try again,
     * once its conversation was left, one that this store refused: it writes then only if the store gives
     * the messages back as it was given them.
     *
     * `change` gets the conversation as stored (its attachments may come without their files), or
     * `null` when the store has it no more: it was deleted elsewhere. Its own `null` means: write
     * nothing. It answers at once, and may be called again, for a store that has to start over.
     */
    update?(id: string, change: (stored: AparteConversation | null) => AparteConversation | null): Promise<void>;
    /** Permanently delete a conversation by id (cascades related rows). */
    delete(id: string): Promise<void>;
    /** What was typed and not sent, with `keepDrafts` on. Optional, with {@link saveDraft}. */
    loadDraft?(id: string): Promise<string | null | undefined>;
    /** Keep a draft. Must not touch the conversation's `updatedAt`. An empty text means none. */
    saveDraft?(id: string, text: string): Promise<void>;
    /** Archive a conversation (soft-delete). Optional. */
    archive?(id: string): Promise<void>;
    /** Restore an archived conversation. Optional. */
    unarchive?(id: string): Promise<void>;

    // ── Split-storage extensions ────────────────────────────────────────────

    /**
     * Fast sidebar listing. Returns lightweight meta only (no messages).
     * Order is `updatedAt` desc. Adapters without split storage can omit
     * this — callers should fall back to `loadAll()` mapping to meta.
     */
    loadMeta?(): Promise<AparteConversationMeta[]>;
    /**
     * Lazy-load a single conversation's full payload by id. Give each attachment its file back
     * on `blob` and a URL this page can show (`URL.createObjectURL(blob)`, a `data:` or an
     * `https:` URL): the bubble draws it from `url`, and a retry sends the file from `blob`.
     * An adapter without `loadFull` does the same in {@link loadAll}.
     */
    loadFull?(id: string): Promise<AparteConversation | null>;
    /** Pin/unpin (`pinnedAt`-aware sidebar sort). */
    pin?(id: string): Promise<void>;
    unpin?(id: string): Promise<void>;
    /** Update only the conversation title (avoids rewriting messages). */
    rename?(id: string, title: string): Promise<void>;

    // ── Lazy-loaded blobs ──────────────────────────────────────────────────

    /**
     * The stored files of one message. Core never calls it: an attachment comes back through
     * {@link loadFull} (or {@link loadAll}), with its file and a new URL. It is here for an
     * adapter that keeps files apart and wants to read them on its own (`@aparte/plugin-storage-idb`
     * does).
     */
    loadAttachments?(msgId: string): Promise<AparteAttachmentRow[]>;
}

/**
 * Detail payload for `aparte-conversation-loaded`.
 * Dispatched by the conversation controller on the chat's host, bubbling, once a
 * conversation's messages are on screen — after a load that succeeded and that the user
 * did not leave meanwhile. The moment to resume a turn a server loop paused (`AparteClient`
 * does it on its own), to scroll or to measure.
 *
 * @event aparte-conversation-loaded
 */
export interface AparteConversationLoadedDetail {
    /** The chat's host id — the `targetId` every scoped event carries. */
    targetId: string;
    conversationId: string;
}
