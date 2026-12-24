/**
 * Two chats, two tabs, one conversation: a save writes what ITS chat changed, on the conversation as
 * it stands, and never a whole transcript over another's.
 *
 * Three versions: `base`, the conversation as this chat last read or saved it; `mine`, as it holds
 * it now; `theirs`, as it stands. By message, then by field, so a note put on a reply here and the end
 * of that reply written there are both kept. When both changed the same field, `mine` is the last word.
 */
import type { AparteMessage } from '../types/models.js';
import type { AparteSegment, AparteToolCallSegment } from '../types/segments.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import type { AparteConversation } from './types.js';
import { isModelReply } from '../utils/is-model-reply.js';
import { changedFields, changedInMessage, withoutDerived } from './content.js';

type Tree = ExportedMessageRepository;
type Node = Tree['messages'][number];
/** What was said in a conversation: the path on screen, and every version when it has some. */
export type Transcript = Pick<AparteConversation, 'messages' | 'tree'>;

/**
 * A tree's messages by id, as an import takes them: a parent first, an id once. A damaged record (a
 * message that names itself, or a parent nobody has) is not walked in circles.
 */
function byId(tree: Tree): Map<string, Node> {
    const nodes = new Map<string, Node>();
    for (const node of tree.messages) {
        if (!nodes.has(node.message.id) && (node.parentId === null || nodes.has(node.parentId))) nodes.set(node.message.id, node);
    }
    return nodes;
}

/** A transcript as a tree: a flat list is one path. */
export function treeOf({ messages, tree }: Transcript): Tree {
    return tree ?? {
        headId: messages.at(-1)?.id ?? null,
        messages: messages.map((message, i) => ({ message, parentId: messages[i - 1]?.id ?? null })),
    };
}

/** The path a tree shows, first message to last. */
function pathOf(tree: Tree): AparteMessage[] {
    const nodes = byId(tree);
    const path: AparteMessage[] = [];
    for (let node = nodes.get(tree.headId ?? ''); node; node = nodes.get(node.parentId ?? '')) path.push(node.message);
    return path.reverse();
}

/** `into`, with the fields `from` has at these keys; one it does not have is taken off. */
function take<T extends object>(into: T, from: T, keys: (keyof T)[]): T {
    const out = { ...into };
    for (const key of keys) {
        if (from[key] === undefined) delete out[key];
        else out[key] = from[key];
    }
    return out;
}

type Call = AparteToolCallSegment;
const callsOf = (message: AparteMessage): Map<string, Call> =>
    new Map((message.segments ?? []).flatMap((s) => (s.type === 'tool_call' && (s as Call).toolCall ? [[(s as Call).toolCall.id, s as Call] as const] : [])));
/** A yes, a refusal or an end came to a call that was open. */
const answered = (was: Call, is: Call | undefined): boolean =>
    is !== undefined && (is.status === 'resolved' || is.status === 'failed' || is.status === 'rejected' || (is.approved === true && !was.approved));
/**
 * Whether `theirs` answered a call that `mine` only left unanswered: stopped, or a message was sent past
 * it. The tool ran there, or was refused there, and the reply went on: what this chat drew over its own
 * copy says nothing of that.
 */
export function answeredElsewhere(base: AparteMessage, mine: AparteMessage, theirs: AparteMessage): boolean {
    const [here, there] = [callsOf(mine), callsOf(theirs)];
    return [...callsOf(base)].some(([id, was]) =>
        (was.status === 'awaiting-approval' || was.approved === true || Boolean(was.queued)) && !answered(was, was) && !answered(was, here.get(id)) && answered(was, there.get(id)));
}

/**
 * `theirs`, which answered a call, with the words this chat wrote since: after what they follow here. Not
 * the calls, which ran there or not at all, nor the error or the end this chat drew over its own copy.
 */
function withWordsOf(base: AparteMessage, mine: AparteMessage, theirs: AparteMessage): AparteMessage {
    const was = new Map((base.segments ?? []).map((s) => [s.id, s])), there = new Map((theirs.segments ?? []).map((s) => [s.id, s]));
    // What it says, not what a load stamps on it.
    const said = (s: AparteSegment | undefined): unknown => (s as { content?: unknown } | undefined)?.content;
    let segments = theirs.segments ?? [], after: string | null = null, wrote = false;
    for (const s of mine.segments ?? []) {
        const old = was.get(s.id), now = there.get(s.id);
        const words = s.type !== 'tool_call' && s.type !== 'error';
        if (words && (now ? said(s) !== said(old) && said(now) === said(old) : !old)) {
            const at = segments.findIndex((x) => x.id === after) + 1;
            segments = now ? segments.map((x) => (x.id === s.id ? { ...x, content: said(s) } as AparteSegment : x)) : [...segments.slice(0, at), s, ...segments.slice(at)];
            wrote = true;
        } else if (!now) continue;
        after = s.id;
    }
    return wrote ? { ...theirs, segments } : theirs;
}

/** `mine`, with the fields only `theirs` changed; `mine` itself when there is none. */
function mergeMessage(base: AparteMessage | undefined, mine: AparteMessage, theirs: AparteMessage): AparteMessage {
    if (base !== undefined && answeredElsewhere(base, mine, theirs)) return withWordsOf(base, mine, theirs);
    const written = changedInMessage(base, theirs);
    if (written.length === 0) return mine;
    const kept = new Set(changedInMessage(base, mine));
    const taken = written.filter((key) => !kept.has(key));
    return taken.length === 0 ? mine : take(withoutDerived(mine), theirs, taken);
}

/** `mine` on `theirs`; `mine` itself when `theirs` holds nothing this chat has not seen. */
function mergeTrees(base: Tree, mine: Tree, theirs: Tree): Tree {
    if (base === theirs) return mine;
    const was = byId(base), here = byId(mine), there = byId(theirs);
    // A message removed on one side while the other went on from it stays: the removal never saw those words.
    const goneOnFrom = new Set<string>();
    for (const nodes of [here, there]) {
        for (const { message, parentId } of nodes.values()) {
            if (was.has(message.id)) continue;
            for (let at = parentId; at !== null && !goneOnFrom.has(at); at = nodes.get(at)?.parentId ?? null) goneOnFrom.add(at);
        }
    }
    let foreign = false;
    const out = new Map<string, Node>();
    for (const node of there.values()) {
        const { id } = node.message;
        const before = was.get(id), now = here.get(id);
        if (!now) {
            if (before && !goneOnFrom.has(id)) continue; // removed here
            foreign = true;
            out.set(id, node);
            continue;
        }
        const message = mergeMessage(before?.message, now.message, node.message);
        // Where it was put: here when this chat moved it, or when the two agree on what it follows.
        const putHere = before ? now.parentId !== before.parentId && now.parentId !== null : node.parentId === null || here.has(node.parentId);
        const parentId = putHere ? now.parentId : node.parentId;
        if (message !== now.message || parentId !== now.parentId) foreign = true;
        out.set(id, { message, parentId });
    }
    /** What follows `id` and this chat does not show. */
    const after = (id: string | null): Node[] => [...out.values()].filter((n) => n.parentId === id && !here.has(n.message.id));
    for (const node of here.values()) {
        const { id } = node.message;
        if (there.has(id)) continue;
        if (was.has(id)) { // removed there
            foreign = true;
            if (!goneOnFrom.has(id)) continue;
        }
        // One after the other, as in one chat: two questions side by side would leave one out of sight
        // (‹1/2› is drawn on replies). A reply goes right under its question, before what somebody
        // else asked since; beside another reply to it, it is another version. So is a question this
        // chat itself put beside another.
        let { parentId } = node;
        const beside = [...here.values()].find((n) => n.parentId === parentId && !isModelReply(n.message) && out.has(n.message.id));
        if (isModelReply(node.message)) {
            for (const n of after(parentId)) if (!isModelReply(n.message)) out.set(n.message.id, { ...n, parentId: id });
        } else if (beside) {
            parentId = out.get(beside.message.id)!.parentId;
        } else {
            for (let at = after(parentId).at(-1); at; at = after(parentId).at(-1)) parentId = at.message.id;
        }
        out.set(id, { message: node.message, parentId });
    }
    if (!foreign) return mine;
    // A message comes after its parent: an import reads the list in order.
    const messages: Node[] = [];
    const placed = new Set<string>();
    const place = (node: Node): void => {
        if (placed.has(node.message.id)) return;
        placed.add(node.message.id);
        let { parentId } = node;
        while (parentId !== null && !out.has(parentId)) parentId = (here.get(parentId) ?? there.get(parentId))?.parentId ?? null;
        if (parentId !== null) place(out.get(parentId)!);
        messages.push(parentId === node.parentId ? node : { ...node, parentId });
    };
    for (const node of out.values()) place(node);
    let headId = [mine.headId !== base.headId ? mine.headId : null, theirs.headId, mine.headId].find((id) => id !== null && out.has(id))
        ?? messages.at(-1)?.message.id ?? null;
    // Down to the last word: what somebody else wrote may follow the message this chat ends on.
    const next = new Map(messages.map((n) => [n.parentId, n.message.id]));
    while (headId !== null && next.has(headId)) headId = next.get(headId)!;
    return { headId, messages };
}

/** What `mine` changed since `base`, on `theirs`; `mine` itself when nobody else wrote. */
export function mergeTranscripts(base: Transcript, mine: Transcript, theirs: Transcript): Transcript {
    const held = treeOf(mine);
    const tree = mergeTrees(treeOf(base), held, treeOf(theirs));
    if (tree === held) return mine;
    const messages = pathOf(tree);
    return { messages, ...(mine.tree || theirs.tree || messages.length !== tree.messages.length ? { tree } : {}) };
}

/**
 * The same for a whole record: a rename or a pin made elsewhere stays too. So does an archive, unless
 * this chat wrote in the conversation since: words bring it back, or it would close on its own reply.
 */
export function mergeRecords(base: AparteConversation, mine: AparteConversation, theirs: AparteConversation): AparteConversation {
    const rest = ({ messages: _messages, tree: _tree, ...meta }: AparteConversation): Partial<AparteConversation> => meta;
    const kept = new Set(changedFields(rest(base), rest(mine)));
    const wrote = mine.messages !== base.messages || mine.tree !== base.tree;
    const taken = changedFields(rest(base), rest(theirs))
        .filter((key) => (kept.has(key) ? key === 'updatedAt' && theirs.updatedAt > mine.updatedAt : key !== 'archivedAt' || !wrote));
    const transcript = mergeTranscripts(base, mine, theirs);
    return transcript === mine && taken.length === 0 ? mine : take({ ...mine, ...transcript }, theirs, taken);
}
