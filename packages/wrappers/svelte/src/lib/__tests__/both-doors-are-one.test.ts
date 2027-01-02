/**
 * `@aparte/svelte` and `@aparte/svelte/runes` are one set of components.
 *
 * In 1.x the package root was a component of its own, in Svelte 4's syntax, and an app on Svelte 5
 * had to know about a second door. Both are open in 2.0, and what one hands out is what the other
 * does: a chat from the root and an `<AparteToolUI>` from `/runes` share their contexts.
 */
import { describe, it, expect } from 'vitest';
import pkg from '../../../package.json';
import * as root from '../index.js';

/** Every file a condition of an entry leads to. */
const files = (entry: unknown): string[] => (typeof entry === 'string' ? [entry] : Object.values(entry as object).flatMap(files));

describe('the two doors of @aparte/svelte', () => {
    it('lead to the same files, under every condition', () => {
        const { '.': main, './runes': runes } = pkg.exports;
        expect(files(main)).not.toHaveLength(0);
        expect(runes).toEqual(main);
    });

    it('hand out what an app of 1.x imported from /runes', () => {
        expect(Object.keys(root).sort()).toEqual([
            'AparteChat', 'AparteConversations', 'AparteSegmentUI', 'AparteToolUI', 'AparteUi', 'AparteViewUI',
            'createAparteClient', 'createAparteSession', 'createConversations', 'sessionMessage', 'sessionSnapshot',
        ]);
    });
});
