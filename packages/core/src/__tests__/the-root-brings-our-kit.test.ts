// @vitest-environment jsdom
/** aparté's look is a kit like another: the root gives it to a page that has chosen none, and to that page only. */
import { beforeEach, expect, it, vi } from 'vitest';

const GLOBAL = Symbol.for('aparte.globalConfig.2');
beforeEach(() => {
    delete (window as unknown as Record<symbol, unknown>)[GLOBAL]; // the test setup's, which has our kit already
    vi.resetModules();
});

it('importing the root draws with ours', async () => {
    const { aparteGlobalConfig } = await import('../index.js');
    expect(aparteGlobalConfig.getKit()?.name).toBe('aparte');
}, 20_000);

it('a kit set before, or a refusal of any, is left alone', async () => {
    const { aparteGlobalConfig } = await import('../config/aparte-config.js');
    aparteGlobalConfig.setKit(null);
    await import('../index.js');
    expect(aparteGlobalConfig.getKit()).toBeNull();
    const mine = { contract: 1, name: 'mine', roles: {} };
    aparteGlobalConfig.setKit(mine);
    vi.resetModules();
    await import('../index.js');
    expect(aparteGlobalConfig.getKit()).toBe(mine);
}, 20_000);

it('a reset of the config keeps the kit, ours or theirs', async () => {
    const { aparteGlobalConfig } = await import('../index.js');
    aparteGlobalConfig.reset();
    expect(aparteGlobalConfig.getKit()?.name).toBe('aparte');
}, 20_000);

it('the entry without elements gives none', async () => {
    const { aparteGlobalConfig } = await import('../index.node.js');
    expect(aparteGlobalConfig.getKit()).toBeUndefined();
}, 20_000);
