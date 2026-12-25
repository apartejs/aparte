// @vitest-environment node
/** The file a server takes: a setup that does nothing, and a word for a test runner that took it by mistake. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core/headless';

const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
beforeEach(() => { vi.resetModules(); warn.mockClear(); });
afterEach(() => vi.unstubAllGlobals());

it('sets no kit and says nothing: the page calls it again', async () => {
    const { setupAparteKit, aparteKit, selectElement } = await import('../index.node.js');
    setupAparteKit()();
    expect(aparteGlobalConfig.getKit()).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    // What a page rendered there may name.
    expect([aparteKit.name, selectElement.tag]).toEqual(['aparte', 'aparte-select']);
});

it('tells a test runner the alias to write, once', async () => {
    vi.stubGlobal('customElements', {});
    const { setupAparteKit } = await import('../index.node.js');
    setupAparteKit();
    setupAparteKit();
    expect(warn.mock.calls).toEqual([[expect.stringContaining("Alias '@aparte/kit' to '@aparte/kit/browser'")]]);
});
