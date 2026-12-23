/**
 * Two copies of core can meet on one page: a CDN bundles `@aparte/core` and `@aparte/core/logic`
 * into two complete files, so a provider's error is not an instance of the page's class. It is
 * still the same error: wrapped again it would lose what it carried and its status.
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteError, AparteErrorCode, isAparteError } from '../errors.js';

async function anotherCopy(): Promise<typeof import('../errors.js')> {
    vi.resetModules();
    return import('../errors.js');
}

describe('an error from another copy of core', () => {
    it('is kept as it is', async () => {
        const other = await anotherCopy();
        const error = new other.AparteError('Slow down.', other.AparteErrorCode.USAGE_RATE_LIMIT, { retryAfter: 3 }, undefined, 429);
        expect(error).not.toBeInstanceOf(AparteError);
        const kept = AparteError.from(error);
        expect(kept).toBe(error);
        expect(kept.httpStatus).toBe(429);
        expect(kept.data).toEqual({ retryAfter: 3 });
    });

    it('is recognised by its name and its code, and nothing else is', () => {
        expect(isAparteError(new AparteError('x', AparteErrorCode.UNKNOWN_ERROR))).toBe(true);
        expect(isAparteError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe(false);
        expect(isAparteError(Object.assign(new Error('x'), { name: 'AparteError' }))).toBe(false);
        expect(isAparteError({ name: 'AparteError', code: 'UNKNOWN_ERROR' })).toBe(false);
        expect(isAparteError(undefined)).toBe(false);
    });
});
