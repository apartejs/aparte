/** The copy a conversation manager keeps: nothing shared with the original, and nothing lost. */
import { describe, it, expect } from 'vitest';
import { ownCopy } from '../own-copy.js';

describe('ownCopy', () => {
    it('shares no object and no array with the original', () => {
        const original = { a: [{ b: 1 }, null, 'x'], c: { d: undefined } };
        const copy = ownCopy(original);
        expect(copy).toEqual(original);
        expect('d' in copy.c).toBe(true);
        original.a.push('y');
        (original.a[0] as { b: number }).b = 2;
        expect(copy.a).toEqual([{ b: 1 }, null, 'x']);
    });

    it('hands on what is not plain data: a date, a function, an instance of a class', () => {
        class Ticket { constructor(readonly id: string) {} }
        const original = { at: new Date(0), run: () => 1, ticket: new Ticket('t') };
        const copy = ownCopy(original);
        expect(copy.at).toBe(original.at);
        expect(copy.run).toBe(original.run);
        expect(copy.ticket).toBe(original.ticket);
    });

    it('keeps one object one object, in a value and across the calls that share what was seen', () => {
        const shared = { id: 'm' };
        const seen = new Map<unknown, unknown>();
        const list = ownCopy([shared, shared], seen);
        const tree = ownCopy({ message: shared }, seen);
        expect(list[0]).toBe(list[1]);
        expect(tree.message).toBe(list[0]);
        expect(list[0]).not.toBe(shared);
    });

    it('keeps a key named __proto__ as a key', () => {
        const original = JSON.parse('{"__proto__": {"admin": true}}') as object;
        const copy = ownCopy(original);
        expect(Object.keys(copy)).toEqual(['__proto__']);
        expect((copy as { admin?: boolean }).admin).toBeUndefined();
        expect(JSON.stringify(copy)).toBe('{"__proto__":{"admin":true}}');
    });
});
