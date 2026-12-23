/**
 * The config is read by everything, so what it loads, everything loads.
 *
 * It took one transport class from the transport barrel. The barrel reaches the server handler,
 * the handler took one helper from the stream adapter, and the adapter loads the renderers, which
 * read the config: a cycle that put the transcript's drawing behind every import of the config.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import { reachedFrom } from './imports-reached.js';

describe('what the config loads', () => {
    it('no renderer, no client, no server handler', () => {
        const files = reachedFrom('config/aparte-config.ts');
        expect(files.length, 'the reader of imports went blind').toBeGreaterThan(8);
        expect(files.filter((file) => /^(renderers|client)\/|^transport\/agent-handler\.ts$/.test(file))).toEqual([]);
    });
});
