/**
 * A conversation has no length at which it stops being saved.
 *
 * The tree of a straight conversation is as deep as it is long, and what reads it called itself at every
 * level: past some 4,800 messages the engine refused, and no reply was saved any more, without a word.
 */
import { describe, expect, it } from 'vitest';
import { AparteMessageRepository } from '../message-repository.js';
import type { AparteMessage } from '../../types/index.js';

const LONG = 20_000;
const message = (i: number): AparteMessage => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: String(i), timestamp: i });
const whole = (): AparteMessageRepository => {
    const repo = new AparteMessageRepository();
    for (let i = 0; i < LONG; i++) repo.addOrUpdateMessage(i ? `m${i - 1}` : null, message(i));
    return repo;
};

describe('a very long conversation', () => {
    it('is written, and read again as it was', () => {
        const written = whole().export();
        expect(written.messages).toHaveLength(LONG);
        const read = new AparteMessageRepository();
        read.import(written);
        expect(read.headId).toBe(`m${LONG - 1}`);
        expect(read.export()).toEqual(written);
    });

    it('goes back to an older version, is moved, and is cut', () => {
        const repo = whole();
        repo.addOrUpdateMessage(null, { ...message(0), id: 'other' });
        repo.switchToBranch('other');
        expect(repo.headId).toBe('other');
        repo.switchToBranch('m0');
        expect(repo.headId).toBe(`m${LONG - 1}`);
        repo.addOrUpdateMessage('other', message(0));
        expect(repo.getMessage(`m${LONG - 1}`)!.index).toBe(LONG);
        repo.clearChildren('other');
        expect(repo.getAllMessages().map((m) => m.id)).toEqual(['other']);
    });

    it('a message given again under its own answer keeps its place, instead of a tree with no end', () => {
        const repo = new AparteMessageRepository();
        for (const [id, parent] of [['q', null], ['r', 'q'], ['q2', 'r']] as const) repo.addOrUpdateMessage(parent, { ...message(0), id });
        repo.addOrUpdateMessage('q2', { ...message(0), id: 'r', content: 'again' });
        repo.addOrUpdateMessage('r', { ...message(0), id: 'r', content: 'and again' });
        expect(repo.export().messages.map((m) => [m.message.id, m.parentId])).toEqual([['q', null], ['r', 'q'], ['q2', 'r']]);
        expect(repo.getMessageById('r')!.content).toBe('and again');
    });

    it('is written in the order the versions were made, a parent before its children', () => {
        const repo = new AparteMessageRepository();
        repo.addOrUpdateMessage(null, { ...message(0), id: 'q' });
        repo.addOrUpdateMessage('q', { ...message(1), id: 'r1' });
        repo.addOrUpdateMessage('r1', { ...message(2), id: 'q2' });
        repo.addOrUpdateMessage('q', { ...message(1), id: 'r2' });
        expect(repo.export().messages.map((m) => m.message.id)).toEqual(['q', 'r1', 'q2', 'r2']);
    });
});
