// @vitest-environment jsdom
/** A 1.x widget came to the page first: its config has none of 2.0's methods, so it is left to it. */
import { expect, it, vi } from 'vitest';

it('a config a 1.x copy left on the window is not taken for this one', async () => {
    const theirs = { setLocale() {} };
    (window as unknown as Record<symbol, unknown>)[Symbol.for('aparte.globalConfig.1')] = theirs;
    delete (window as unknown as Record<symbol, unknown>)[Symbol.for('aparte.globalConfig.2')]; // the test setup's
    vi.resetModules();
    const { aparteGlobalConfig, AparteConfig } = await import('../aparte-config.js');
    expect(aparteGlobalConfig).toBeInstanceOf(AparteConfig);
    expect((window as unknown as Record<symbol, unknown>)[Symbol.for('aparte.globalConfig.2')]).toBe(aparteGlobalConfig);
    expect((window as unknown as Record<symbol, unknown>)[Symbol.for('aparte.globalConfig.1')]).toBe(theirs);
});
