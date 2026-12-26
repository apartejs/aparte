/**
 * AparteMessageRepository — Conversation Tree Storage
 *
 * Manages the branching conversation tree while keeping AparteMessage pure
 * (no topology fields on the message itself). Inspired by assistant-ui's
 * AparteMessageRepository but adapted for the Aparte vanilla-TS stack.
 *
 * Internal structure: a doubly-linked tree where each node holds a pointer
 * to its parent (prev) and its active child (next). `children` stores all
 * sibling IDs. `head` is always the active leaf.
 *
 * getMessages() walks head → root via `prev` — O(depth), not O(n).
 */

import type { AparteMessage } from '../types/index.js';

// ─── Internal node (never exposed outside) ──────────────────────────────────

type RepoNode = {
    /** Parent node (null = root) */
    prev: RepoNode | null;
    /** Currently active child */
    next: RepoNode | null;
    /** IDs of all children (branches) */
    children: string[];
    /** The message data */
    current: AparteMessage;
    /** Depth in the tree = index in the flat active-path array */
    level: number;
};

type RepoRoot = {
    next: RepoNode | null;
    children: string[];
};

/** Exported format — compatible with serialisation */
export type ExportedMessageRepository = {
    headId: string | null;
    messages: Array<{ message: AparteMessage; parentId: string | null }>;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Walk `next` chain to find the deepest active node */
function findHead(node: RepoNode | RepoRoot): RepoNode | null {
    let deepest = node;
    while (deepest.next) deepest = deepest.next;
    return 'current' in deepest ? deepest : null;
}

// ─── Repository ──────────────────────────────────────────────────────────────

export class AparteMessageRepository {
    private _nodes = new Map<string, RepoNode>();
    private _head: RepoNode | null = null;
    private _root: RepoRoot = { next: null, children: [] };

    // ─── Public read API ────────────────────────────────────────────────────

    /** ID of the currently active leaf message */
    get headId(): string | null {
        return this._head?.current.id ?? null;
    }

    /**
     * Returns the messages on the currently active path, root → head.
     * O(depth).
     */
    getMessages(): AparteMessage[] {
        const depth = this._head?.level ?? -1;
        if (depth < 0) return [];
        const messages = new Array<AparteMessage>(depth + 1);
        for (let cur: RepoNode | null = this._head; cur; cur = cur.prev) {
            messages[cur.level] = cur.current;
        }
        return messages;
    }

    /**
     * Returns metadata about a specific message, or `undefined` if not found.
     *
     * Read methods (`getMessage`, `getMessageById`, `getBranches`) all return
     * `undefined` / `[]` for unknown ids — never throw — so callers can do a
     * single existence check at the top of a flow rather than wrapping every
     * call in try/catch.
     */
    getMessage(id: string): { parentId: string | null; message: AparteMessage; index: number } | undefined {
        const node = this._nodes.get(id);
        if (!node) return undefined;
        return {
            parentId: node.prev?.current.id ?? null,
            message: node.current,
            index: node.level,
        };
    }

    /**
     * Returns the mutable message reference, or `undefined` if not found.
     * Mutations to the returned object are reflected in `getMessages()`.
     */
    getMessageById(id: string): AparteMessage | undefined {
        return this._nodes.get(id)?.current;
    }

    /**
     * Every message the tree holds — every branch, not just the active path.
     *
     * Unlike `getMessages()`, which walks head → root, this also sees a turn that a
     * retry has taken off the active path, so it answers questions about the whole
     * conversation ("is anything still streaming?"). No order is promised beyond
     * insertion: a caller that needs the topology reads `export()`.
     */
    getAllMessages(): AparteMessage[] {
        const all: AparteMessage[] = [];
        for (const node of this._nodes.values()) all.push(node.current);
        return all;
    }

    /**
     * Returns the IDs of all siblings of `messageId`
     * (i.e. all children of its parent, including itself).
     * Use this to build branch-picker UI.
     */
    getBranches(messageId: string): string[] {
        const node = this._nodes.get(messageId);
        if (!node) return [];
        const parent = node.prev ?? this._root;
        return [...parent.children];
    }

    // ─── Public write API ───────────────────────────────────────────────────

    /**
     * Add a new message as a child of `parentId` (null = root).
     * If a message with the same id already exists, updates its data
     * and re-links it under the correct parent.
     */
    addOrUpdateMessage(parentId: string | null, message: AparteMessage): void {
        const existing = this._nodes.get(message.id);
        const parentNode = parentId ? this._nodes.get(parentId) : undefined;

        if (parentId !== null && parentNode === undefined) {
            throw new Error(`AparteMessageRepository: parent "${parentId}" not found.`);
        }

        // After the guard above, parentNode is either a valid RepoNode or undefined (null parentId case)
        const parent: RepoNode | null = parentNode ?? null;

        if (existing) {
            existing.current = message;
            // Under itself, or under what answers it, it would be its own ancestor, and nobody could
            // walk the tree any more: it keeps its place.
            for (let at = parent; at; at = at.prev) if (at === existing) return;
            this._relink(parent, existing);
            return;
        }

        const node: RepoNode = {
            prev: parent,
            next: null,
            children: [],
            current: message,
            level: parent ? parent.level + 1 : 0,
        };

        this._nodes.set(message.id, node);
        this._link(parent, node);

        // Auto-advance head to new node if it was the previous active leaf
        if (this._head === parent || (this._head === null && parent === null)) {
            this._head = node;
        }
    }

    /**
     * Switch the active branch to `messageId`.
     * Updates `next` on the parent chain so getMessages() reflects the change.
     * Advances `head` to the deepest active node in the new branch.
     *
     * Silent no-op for unknown ids — mutation methods (`switchToBranch`,
     * `resetHead`, `updateMessage`, `clearChildren`) never throw.
     */
    switchToBranch(messageId: string): void {
        const node = this._nodes.get(messageId);
        if (!node) return;
        const parentOrRoot = node.prev ?? this._root;
        parentOrRoot.next = node;
        this._head = findHead(node);
    }

    /**
     * Remove all descendants of `messageId` (inclusive) and, when the head was among
     * them, set `head` to the parent of `messageId`. Used by edit/truncate flows.
     *
     * A head in a branch this call did not touch stays where it is.
     *
     * @param messageId  The first message to remove
     */
    resetHead(messageId: string): void {
        const node = this._nodes.get(messageId);
        if (!node) return;

        const headBefore = this._head;
        // Delete all descendants first
        this._deleteDescendants(node);

        // Cut the node from its parent, clearing next BEFORE any findHead call.
        // Landing head on the parent with no active child is intentional for the
        // truncate/edit purpose (regenerate from the parent). Any OTHER sibling
        // branches of `messageId` are deliberately left in place — use
        // `clearChildren(parentId)` when you want to drop every branch instead.
        const parentOrRoot = node.prev ?? this._root;
        parentOrRoot.children = parentOrRoot.children.filter(id => id !== messageId);
        if (parentOrRoot.next === node) {
            parentOrRoot.next = null;
        }
        this._nodes.delete(messageId);

        // Move head to the parent (null if the root was deleted) — but ONLY when the head
        // is one of the messages just removed. It moved unconditionally, so truncating a
        // branch the reader was not on jumped the active path out of the version they
        // were reading.
        const headSurvived = headBefore !== null
            && headBefore !== node
            && this._nodes.get(headBefore.current.id) === headBefore;
        if (!headSurvived) this._head = node.prev;
    }

    /**
     * Update a message's data without changing its position in the tree.
     */
    updateMessage(messageId: string, updates: Partial<AparteMessage>): void {
        const node = this._nodes.get(messageId);
        if (!node) return;
        node.current = { ...node.current, ...updates };
    }

    /**
     * Remove ALL children of `parentId` (and their descendants) and set head
     * to `parentId`. Used by edit to discard every previous response before
     * re-generating — ensures the new response starts with sibling count = 1.
     */
    clearChildren(parentId: string): void {
        const parent = this._nodes.get(parentId);
        if (!parent) return;
        // deleteDescendants only handles children-of-node, so iterate manually
        for (const childId of [...parent.children]) {
            const child = this._nodes.get(childId);
            if (child) {
                this._deleteDescendants(child);
                this._nodes.delete(childId);
            }
        }
        parent.children = [];
        parent.next = null;
        this._head = parent;
    }

    /** Remove all messages and reset to empty state. */
    clear(): void {
        this._nodes.clear();
        this._head = null;
        this._root = { next: null, children: [] };
    }

    /**
     * Import a previously-exported snapshot, rebuilding the full tree and
     * restoring the active head. Replaces any existing content (calls `clear()`
     * first). `export()` writes messages in topological order (parent before
     * child), which is the order this expects.
     */
    import(exported: ExportedMessageRepository): void {
        this.clear();
        for (const { message, parentId } of exported.messages) {
            // TOLERANT of an orphan, where it used to throw. A snapshot written by an
            // older `export()` could list a child before its parent (see the note on
            // `export`), and one line that throws halfway through leaves the repository
            // half-built and the conversation unloadable. Skipping the orphan — and its
            // own descendants, which fail the same check in turn — keeps everything the
            // snapshot CAN express, and says what it dropped.
            if (parentId !== null && !this._nodes.has(parentId)) {
                console.warn(
                    `[AparteMessageRepository] import: message "${message.id}" names a parent `
                    + `"${parentId}" the snapshot does not hold before it — skipped.`,
                );
                continue;
            }
            // Boundary validation where foreign data enters, beside the orphan skip: an
            // id already inserted cannot be inserted again. `export()` walks the tree
            // from the root and never repeats one, so no legitimate snapshot is refused
            // — but a hand-made or corrupted one that names an entry as its own parent
            // passed the orphan check (the id IS known) and sent `addOrUpdateMessage`
            // into the `existing` branch, which walked the cycle forever.
            if (this._nodes.has(message.id)) {
                console.warn(
                    `[AparteMessageRepository] import: message "${message.id}" repeats an id `
                    + 'already in the snapshot — skipped.',
                );
                continue;
            }
            this.addOrUpdateMessage(parentId, message);
        }
        if (exported.headId) {
            this.switchToBranch(exported.headId);
        }
    }

    /**
     * Export the full tree for serialisation or debugging.
     * Compatible with the assistant-ui ExportedMessageRepository format.
     *
     * Walked from the root through each node's `children`, so a parent is always
     * written before its children, even after `addOrUpdateMessage` re-parented an
     * existing node under a newer one; `import()` relies on that order. With a list of
     * what is left to write, not by calling itself: a tree is as deep as its conversation
     * is long, and past a few thousand messages the engine refused, so nothing was saved.
     */
    export(): ExportedMessageRepository {
        const messages: Array<{ message: AparteMessage; parentId: string | null }> = [];
        const left: Array<{ id: string; parentId: string | null }> = [];
        const add = (children: string[], parentId: string | null): void => {
            for (let i = children.length - 1; i >= 0; i--) left.push({ id: children[i]!, parentId });
        };
        add(this._root.children, null);
        for (let next = left.pop(); next; next = left.pop()) {
            const node = this._nodes.get(next.id);
            if (!node) continue;
            messages.push({ message: node.current, parentId: next.parentId });
            add(node.children, next.id);
        }
        return { headId: this.headId, messages };
    }

    // ─── Private helpers ────────────────────────────────────────────────────

    private _link(parent: RepoNode | null, child: RepoNode): void {
        const parentOrRoot: RepoNode | RepoRoot = parent ?? this._root;
        parentOrRoot.children = [...parentOrRoot.children, child.current.id];
        // Auto-set active child if parent has none
        if (parentOrRoot.next === null) {
            parentOrRoot.next = child;
        }
        child.prev = parent;
    }

    private _relink(newParent: RepoNode | null, child: RepoNode): void {
        // Cut from old parent
        const oldParentOrRoot: RepoNode | RepoRoot = child.prev ?? this._root;
        if (oldParentOrRoot !== (newParent ?? this._root)) {
            oldParentOrRoot.children = oldParentOrRoot.children.filter(id => id !== child.current.id);
            if (oldParentOrRoot.next === child) {
                // The moved child was the active one — fall back to a remaining
                // sibling (or none). NOT `findHead(oldParentOrRoot)`: `next` still
                // points at `child` here, so findHead would walk into the subtree
                // being moved away and leave a dangling pointer.
                const nextId = oldParentOrRoot.children[0];
                oldParentOrRoot.next = nextId ? this._nodes.get(nextId) ?? null : null;
            }
        }
        // Attach to new parent
        child.prev = newParent;
        const newParentOrRoot: RepoNode | RepoRoot = newParent ?? this._root;
        if (!newParentOrRoot.children.includes(child.current.id)) {
            newParentOrRoot.children = [...newParentOrRoot.children, child.current.id];
        }
        if (newParentOrRoot.next === null) {
            newParentOrRoot.next = child;
        }
        this._updateLevels(child, newParent ? newParent.level + 1 : 0);
    }

    private _updateLevels(node: RepoNode, newLevel: number): void {
        const left: Array<[RepoNode, number]> = [[node, newLevel]];
        for (let next = left.pop(); next; next = left.pop()) {
            const [at, level] = next;
            at.level = level;
            for (const childId of at.children) {
                const childNode = this._nodes.get(childId);
                if (childNode) left.push([childNode, level + 1]);
            }
        }
    }

    private _deleteDescendants(node: RepoNode): void {
        const left = [node];
        for (let at = left.pop(); at; at = left.pop()) {
            for (const childId of at.children) {
                const child = this._nodes.get(childId);
                if (!child) continue;
                left.push(child);
                this._nodes.delete(childId);
            }
            at.children = [];
            at.next = null;
        }
    }
}
