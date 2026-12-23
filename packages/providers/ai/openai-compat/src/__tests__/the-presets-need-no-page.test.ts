/**
 * The presets are plain data, read when the package loads: a `window` without a `location` —
 * React Native's — must not stop the import.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe("OpenRouter's attribution header", () => {
    it('is empty where there is no page address', async () => {
        vi.resetModules();
        vi.stubGlobal('window', {});
        vi.stubGlobal('location', undefined);
        const { presets } = await import('../presets.js');
        expect(presets.OPENROUTER.extraHeaders?.['HTTP-Referer']).toBe('');
    });

    it("is the page's origin on a page", async () => {
        vi.resetModules();
        vi.stubGlobal('location', { origin: 'https://app.test' });
        vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
        const { presets } = await import('../presets.js');
        expect(presets.OPENROUTER.extraHeaders?.['HTTP-Referer']).toBe('https://app.test');
    });
});
