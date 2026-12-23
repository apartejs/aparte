/**
 * The rejection of a request nobody answered, by the name every caller already checks. It was a
 * `DOMException`, a class React Native does not have: extending it threw while core was loading.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteElicitationAbortError } from '../types.js';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('AparteElicitationAbortError', () => {
    it("is an Error named AbortError, and says which way it ended", () => {
        const stopped = new AparteElicitationAbortError();
        expect(stopped).toBeInstanceOf(Error);
        expect(stopped).toBeInstanceOf(AparteElicitationAbortError);
        expect(stopped.name).toBe('AbortError');
        expect(stopped.reason).toBe('aborted');
        expect(stopped.message).toBe('The request ended without an answer.');
        const nobody = new AparteElicitationAbortError('no-presenter');
        expect(nobody.reason).toBe('no-presenter');
        expect(nobody.message).toMatch(/No elicitation presenter is mounted/);
    });

    it('loads where there is no DOMException', async () => {
        vi.resetModules();
        vi.stubGlobal('DOMException', undefined);
        await expect(import('../types.js')).resolves.toHaveProperty('AparteElicitationAbortError');
    });
});
