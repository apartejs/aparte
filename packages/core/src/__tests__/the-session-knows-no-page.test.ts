/**
 * A turn asks a page for what only a page can do, through one door, and loads nothing that draws.
 *
 * What it needs is handed to it; a value import that reaches a component, a renderer or the
 * page's config would put the DOM back behind every import of the logic.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import { reachedFrom } from './imports-reached.js';

/** What draws, what asks a person on a page, and the ways to a chat's config or events by its element. */
const A_PAGE = /^(components|renderers|host|elicitation)\/|^config\/(aparte-config|config-context)\.ts$|^client\/lifecycle-events\.ts$/;

describe('what the session loads', () => {
    it.each([
        ['session/reply-writer.ts', 5],
        ['session/chat-store.ts', 5],
        ['session/chat-session.ts', 15],
    ])('%s reaches nothing of a page', (entry, atLeast) => {
        const files = reachedFrom(entry);
        expect(files.length, 'the reader of imports went blind').toBeGreaterThan(atLeast);
        expect(files.filter((file) => A_PAGE.test(file))).toEqual([]);
    });
});
