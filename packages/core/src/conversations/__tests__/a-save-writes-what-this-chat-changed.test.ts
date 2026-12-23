// @vitest-environment node
/** The merge itself: what one chat changed since it last read, put on a conversation others wrote in. */
import { describe, expect, it } from 'vitest';
import { mergeRecords, mergeTranscripts, type Transcript } from '../merge.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';
import type { AparteConversation } from '../types.js';

const asked = (id: string): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1 });
const answered = (id: string): AparteMessage => ({ id, role: 'assistant', content: id, timestamp: 1, status: 'completed' });
const conversation = (id: string, ...messages: AparteMessage[]): AparteConversation => ({ id, title: id, createdAt: 1, updatedAt: 1, messages });

type Node = NonNullable<Transcript['tree']>['messages'][number];
/** `'q0 < r0'`: r0 follows q0. The last one named is the one on screen, unless `head` says. */
const tree = (links: [AparteMessage, string | null][], head = links.at(-1)![0].id): Transcript => {
    const messages: Node[] = links.map(([message, parentId]) => ({ message, parentId }));
    const nodes = new Map(messages.map((n) => [n.message.id, n]));
    const path: AparteMessage[] = [];
    for (let n = nodes.get(head); n; n = nodes.get(n.parentId ?? '')) path.unshift(n.message);
    return { messages: path, tree: { headId: head, messages } };
};
const shown = (t: Transcript) => t.messages.map((m) => m.id);
const parents = (t: Transcript) => Object.fromEntries(t.tree!.messages.map((n) => [n.message.id, n.parentId]));
const q0 = asked('q0'), r0 = answered('r0');
const base = tree([[q0, null], [r0, 'q0']]);
const call = (status: string, more = {}): AparteMessage => ({ ...answered('r0'), segments: [{ id: 's', type: 'tool_call', status, toolCall: { id: 'c1', name: 'pay', input: {} }, ...more } as AparteSegment] });

describe('what one chat changed, on what the others wrote', () => {
    it('is the very transcript this chat holds when nobody else wrote', () => {
        const mine = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0']]);
        expect(mergeTranscripts(base, mine, structuredClone(base))).toBe(mine);
        // Its own question, already put on the record as it was sent, is not somebody else's.
        expect(mergeTranscripts(base, mine, structuredClone(mine))).toBe(mine);
    });

    it('two questions go one after the other, never side by side', () => {
        const mine = tree([[q0, null], [r0, 'q0'], [asked('qA'), 'r0'], [answered('rA'), 'qA']]);
        const theirs = tree([[q0, null], [r0, 'q0'], [asked('qB'), 'r0'], [answered('rB'), 'qB']]);
        expect(shown(mergeTranscripts(base, mine, theirs))).toEqual(['q0', 'r0', 'qB', 'rB', 'qA', 'rA']);
    });

    it('a reply goes right under its question, whatever was asked since', () => {
        // A asked, B asked before A's reply came: the store has the two questions, then the replies land.
        const asA = tree([[q0, null], [r0, 'q0'], [asked('qA'), 'r0']]);
        const both = tree([[q0, null], [r0, 'q0'], [asked('qA'), 'r0'], [asked('qB'), 'qA']]);
        const replyA = tree([[q0, null], [r0, 'q0'], [asked('qA'), 'r0'], [answered('rA'), 'qA']]);
        const one = mergeTranscripts(asA, replyA, both);
        expect(shown(one)).toEqual(['q0', 'r0', 'qA', 'rA', 'qB']);
        const asB = tree([[q0, null], [r0, 'q0'], [asked('qB'), 'r0']]);
        const replyB = tree([[q0, null], [r0, 'q0'], [asked('qB'), 'r0'], [answered('rB'), 'qB']]);
        expect(shown(mergeTranscripts(asB, replyB, one))).toEqual(['q0', 'r0', 'qA', 'rA', 'qB', 'rB']);
        // The other way round: B's reply first.
        const other = mergeTranscripts(asB, replyB, both);
        expect(shown(other)).toEqual(['q0', 'r0', 'qA', 'qB', 'rB']);
        expect(shown(mergeTranscripts(asA, replyA, other))).toEqual(['q0', 'r0', 'qA', 'rA', 'qB', 'rB']);
    });

    it('two first messages of an empty conversation too', () => {
        const none: Transcript = { messages: [] };
        const merged = mergeTranscripts(none, { messages: [asked('qA'), answered('rA')] }, { messages: [asked('qB')] });
        expect(shown(merged)).toEqual(['qB', 'qA', 'rA']);
        expect(merged.tree).toBeUndefined();
    });

    it('two replies to the same question are two versions of it', () => {
        const mine = tree([[q0, null], [r0, 'q0'], [answered('r0A'), 'q0']]);
        const theirs = tree([[q0, null], [r0, 'q0'], [answered('r0B'), 'q0']]);
        const merged = mergeTranscripts(base, mine, theirs);
        expect(parents(merged)).toEqual({ q0: null, r0: 'q0', r0A: 'q0', r0B: 'q0' });
        expect(shown(merged)).toEqual(['q0', 'r0A']);
    });

    it('a question this chat put beside another of its own is a version of it, and stays beside it', () => {
        const was = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [answered('r1'), 'q1']]);
        const edited = (by: string): Transcript => tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [answered('r1'), 'q1'], [asked('q1-' + by), 'r0'], [answered('r1-' + by), 'q1-' + by]]);
        const three = mergeTranscripts(was, edited('A'), edited('B'));
        expect(parents(three)).toEqual({ q0: null, r0: 'q0', q1: 'r0', r1: 'q1', 'q1-B': 'r0', 'r1-B': 'q1-B', 'q1-A': 'r0', 'r1-A': 'q1-A' });
        expect(shown(three)).toEqual(['q0', 'r0', 'q1-A', 'r1-A']);
        // Its first version not saved yet: the two stay side by side, after what the others asked.
        const both = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [asked('q1-A'), 'r0']]);
        const after = tree([[q0, null], [r0, 'q0'], [asked('qB'), 'r0'], [answered('rB'), 'qB']]);
        expect(parents(mergeTranscripts(base, both, after))).toEqual({ q0: null, r0: 'q0', qB: 'r0', rB: 'qB', q1: 'rB', 'q1-A': 'rB' });
    });

    it('a note here and the end of the reply there are both kept; on the same field, this chat has the last word', () => {
        const noted = tree([[q0, null], [{ ...r0, note: 'Read' }, 'q0']]);
        const ended = tree([[q0, null], [{ ...r0, content: 'r0, whole' }, 'q0']]);
        for (const [mine, theirs] of [[noted, ended], [ended, noted]]) {
            expect(mergeTranscripts(base, mine!, theirs!).messages[1]).toMatchObject({ content: 'r0, whole', note: 'Read' });
        }
        const other = tree([[q0, null], [{ ...r0, content: 'something else' }, 'q0']]);
        expect(mergeTranscripts(base, ended, other).messages[1]!.content).toBe('r0, whole');
    });

    it('a message removed stays removed, on either side', () => {
        const without = tree([[q0, null]]), noted = tree([[{ ...q0, note: 'Read' }, null], [r0, 'q0']]);
        expect(shown(mergeTranscripts(base, without, noted))).toEqual(['q0']);
        expect(shown(mergeTranscripts(base, noted, without))).toEqual(['q0']);
    });

    it('unless the other went on from it: it stays, with everything before it', () => {
        const long = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [answered('r1'), 'q1']]);
        // Here: the first question edited, which drops what followed, and answered again.
        const edited = tree([[{ ...q0, content: 'edited' }, null], [answered('r0b'), 'q0']]);
        const wentOn = tree([...long.tree!.messages.map((n) => [n.message, n.parentId] as [AparteMessage, string | null]), [asked('q2'), 'r1'], [answered('r2'), 'q2']]);
        for (const [mine, theirs] of [[edited, wentOn], [wentOn, edited]]) {
            const merged = mergeTranscripts(long, mine!, theirs!);
            expect(parents(merged)).toEqual({ q0: null, r0: 'q0', r0b: 'q0', q1: 'r0', r1: 'q1', q2: 'r1', r2: 'q2' });
            expect(merged.tree!.messages.find((n) => n.message.id === 'q0')!.message.content).toBe('edited');
        }
    });

    it('a tab still on an older version, which saves its whole record, hides nothing for long: the next save here puts both back', () => {
        const here = [[q0, null], [r0, 'q0'], [asked('qA'), 'r0'], [answered('rA'), 'qA']] as [AparteMessage, string | null][];
        const overwritten = tree([[q0, null], [r0, 'q0'], [asked('qB'), 'r0'], [answered('rB'), 'qB']]);
        const merged = mergeTranscripts(tree(here), tree([...here, [asked('qA2'), 'rA'], [answered('rA2'), 'qA2']]), overwritten);
        expect(shown(merged)).toEqual(['q0', 'r0', 'qB', 'rB', 'qA', 'rA', 'qA2', 'rA2']);
    });

    it('a question asked in place of the ones removed here goes after them when the other went on from them', () => {
        const long = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [answered('r1'), 'q1']]);
        const instead = tree([[q0, null], [r0, 'q0'], [asked('q1b'), 'r0'], [answered('r1b'), 'q1b']]);
        const wentOn = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0'], [answered('r1'), 'q1'], [asked('q2'), 'r1'], [answered('r2'), 'q2']]);
        expect(shown(mergeTranscripts(long, instead, wentOn))).toEqual(['q0', 'r0', 'q1', 'r1', 'q2', 'r2', 'q1b', 'r1b']);
    });

    it('a call this page only closed on load does not take the question away from the page that waits', () => {
        const waiting = tree([[q0, null], [call('awaiting-approval'), 'q0']]);
        const closed = tree([[q0, null], [call('aborted'), 'q0'], [asked('q1'), 'r0']]);
        const answeredThere = tree([[q0, null], [call('resolved', { result: 'paid' }), 'q0']]);
        const status = (t: Transcript) => (t.tree!.messages[1]!.message.segments![0] as { status: string }).status;
        expect(status(mergeTranscripts(waiting, closed, answeredThere))).toBe('resolved');
        // The page that answered: its answer is a change, whatever the other closed.
        expect(status(mergeTranscripts(waiting, answeredThere, closed))).toBe('resolved');
    });

    it('a file is not a change: a store gives an attachment back without it', () => {
        const file = { id: 'f', name: 'a.png', type: 'image/png', size: 3 };
        const here = { ...q0, attachments: [{ ...file, url: 'blob:x', blob: new Blob(['x']) }] } as AparteMessage;
        const stored = { ...q0, attachments: [{ ...file, url: '' }] } as AparteMessage;
        const mine = tree([[here, null], [r0, 'q0']]);
        expect(mergeTranscripts(tree([[here, null]]), mine, tree([[stored, null]]))).toBe(mine);
        // An upload that ended is: its address lasts.
        const uploaded = tree([[{ ...q0, attachments: [{ ...file, url: 'https://x/a.png' }] } as AparteMessage, null]]);
        expect(mergeTranscripts(tree([[here, null]]), mine, uploaded).messages[0]!.attachments![0]!.url).toBe('https://x/a.png');
    });

    it('a title or a pin set elsewhere stays, and the later date', () => {
        const was = { ...conversation('X', q0), updatedAt: 5 };
        const mine = { ...was, messages: [q0, r0], updatedAt: 9 };
        expect(mergeRecords(was, mine, { ...was, title: 'Theirs', autoTitle: false, pinnedAt: 7, updatedAt: 12 }))
            .toMatchObject({ title: 'Theirs', autoTitle: false, pinnedAt: 7, updatedAt: 12, messages: [q0, r0] });
        expect(mergeRecords({ ...was, pinnedAt: 7 }, { ...mine, pinnedAt: 7 }, was)).not.toHaveProperty('pinnedAt');
        // Words written here since bring an archived conversation back; a rename does not.
        expect(mergeRecords(was, mine, { ...was, archivedAt: 8 })).not.toHaveProperty('archivedAt');
        expect(mergeRecords(was, { ...was, title: 'Mine' }, { ...was, archivedAt: 8 })).toMatchObject({ title: 'Mine', archivedAt: 8 });
        expect(mergeRecords(was, { ...mine, title: 'Mine' }, { ...was, title: 'Theirs' }).title).toBe('Mine');
    });

    it('a damaged record is read as an import reads it, and never walked in circles', () => {
        const mine = tree([[q0, null], [r0, 'q0'], [asked('q1'), 'r0']]);
        const own = asked('own'), lost = asked('lost');
        const damaged: Transcript = { messages: [q0, r0], tree: { headId: 'own', messages: [
            { message: q0, parentId: null }, { message: r0, parentId: 'q0' }, { message: own, parentId: 'own' }, { message: lost, parentId: 'nowhere' }, { message: r0, parentId: 'lost' },
        ] } };
        expect(shown(mergeTranscripts(base, mine, damaged))).toEqual(['q0', 'r0', 'q1']);
        // The same id twice in a flat list.
        expect(shown(mergeTranscripts(base, mine, { messages: [q0, r0, asked('qB'), r0] }))).toEqual(['q0', 'r0', 'qB', 'q1']);
    });

    it('2,000 draws: nothing added or changed on one side is missing, every message comes after its parent, and no question is out of sight', () => {
        let seed = 7;
        const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
        for (let round = 0; round < 2000; round++) {
            const links: [AparteMessage, string | null][] = [];
            for (let i = 0; i < 1 + rnd(6); i++) links.push([i % 2 ? answered('m' + i) : asked('m' + i), i === 0 ? null : 'm' + (i % 2 ? i - 1 : rnd(3) ? i - 1 : Math.max(0, i - 3))]);
            const from = tree(links);
            const edit = (who: string) => {
                const list = links.map((n) => [...n] as [AparteMessage, string | null]);
                const wrote = new Set<string>(), added: string[] = [];
                for (let k = 0; k < rnd(4); k++) {
                    const at = rnd(list.length);
                    if (rnd(2)) {
                        list[at] = [{ ...list[at]![0], metadata: { ...list[at]![0].metadata, [who]: k } }, list[at]![1]];
                        if (!added.includes(list[at]![0].id)) wrote.add(list[at]![0].id);
                    } else {
                        const id = `${who}${round}_${k}`;
                        // A reply under a question, mostly; a question after anything (two in a row, a reply not come yet).
                        list.push([list[at]![0].role === 'user' && rnd(4) ? answered(id) : asked(id), list[at]![0].id]);
                        added.push(id);
                    }
                }
                return { t: tree(list), wrote, added };
            };
            const mine = edit('a'), theirs = edit('b');
            const merged = mergeTranscripts(from, mine.t, theirs.t);
            const nodes = merged.tree!.messages, ids = nodes.map((n) => n.message.id);
            for (const id of [...mine.added, ...theirs.added, ...links.map(([m]) => m.id)]) expect(ids).toContain(id);
            expect(new Set(ids).size).toBe(ids.length);
            nodes.forEach((n, i) => { if (n.parentId !== null) expect(ids.indexOf(n.parentId)).toBeLessThan(i); });
            const kept = (id: string) => nodes.find((n) => n.message.id === id)!.message.metadata;
            for (const id of mine.wrote) expect(kept(id)).toHaveProperty('a');
            for (const id of theirs.wrote) if (!mine.wrote.has(id)) expect(kept(id)).toHaveProperty('b');
            // A question of one tab is never a sibling of a question of the other: ‹1/2› is drawn on replies alone.
            const questions = nodes.filter((n) => n.message.role === 'user' && /^[ab]/.test(n.message.id));
            for (const n of questions) {
                expect(questions.filter((o) => o.parentId === n.parentId && o.message.id[0] !== n.message.id[0])).toEqual([]);
            }
            // A reply never leaves its question.
            const parentOf = (t: Transcript, id: string) => t.tree!.messages.find((n) => n.message.id === id)?.parentId;
            for (const [side, t] of [[mine, mine.t], [theirs, theirs.t]] as const) {
                for (const id of side.added) if (nodes.find((n) => n.message.id === id)!.message.role === 'assistant') expect(parentOf(merged, id)).toBe(parentOf(t, id));
            }
            // What is on screen ends on a last word.
            expect(ids).toContain(merged.tree!.headId);
            expect(nodes.some((n) => n.parentId === merged.tree!.headId)).toBe(false);
            expect(merged.messages.at(-1)!.id).toBe(merged.tree!.headId);
        }
    });
});
