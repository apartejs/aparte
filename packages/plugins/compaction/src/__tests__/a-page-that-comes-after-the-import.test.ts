/**
 * Whether there is a page is asked when the plugin is set up, not when its file loads: a test
 * runner or a desktop app may install its DOM after the import.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
});

describe('setupCompaction', () => {
    it('listens to a page that was not there at import, and to nothing where there is none', async () => {
        vi.resetModules();
        vi.stubGlobal('window', {});
        const { setupCompaction } = await import('../compaction.js');
        const without = setupCompaction();
        without.dispose();

        vi.unstubAllGlobals();
        const listened = vi.spyOn(window, 'addEventListener');
        const compaction = setupCompaction();
        expect(listened.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['aparte-compact', 'aparte-collect-commands']));
        compaction.dispose();
    }, 30_000);
});
