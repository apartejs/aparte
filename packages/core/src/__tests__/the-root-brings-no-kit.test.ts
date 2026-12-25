// @vitest-environment jsdom
/** Core draws the chat with the browser's own controls until a kit is given: aparté's look is one, in a package of its own. */
import { beforeEach, expect, it, vi } from 'vitest';

const GLOBAL = Symbol.for('aparte.globalConfig.2');
beforeEach(() => {
    delete (window as unknown as Record<symbol, unknown>)[GLOBAL]; // the test setup's, which has our kit already
    vi.resetModules();
});

it('importing the root sets none, and so does the entry without elements', async () => {
    expect((await import('../index.js')).aparteGlobalConfig.getKit()).toBeUndefined();
    expect((await import('../index.node.js')).aparteGlobalConfig.getKit()).toBeUndefined();
}, 20_000);

it('a kit set before, or a refusal of any, is left alone', async () => {
    const { aparteGlobalConfig } = await import('../config/aparte-config.js');
    aparteGlobalConfig.setKit(null);
    await import('../index.js');
    expect(aparteGlobalConfig.getKit()).toBeNull();
}, 20_000);

it('a reset of the config keeps the kit', async () => {
    const { aparteGlobalConfig } = await import('../index.js');
    const mine = { contract: 1, name: 'mine', roles: {} };
    aparteGlobalConfig.setKit(mine);
    aparteGlobalConfig.reset();
    expect(aparteGlobalConfig.getKit()).toBe(mine);
}, 20_000);
