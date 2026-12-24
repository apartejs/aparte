import { describe, it, expect, vi } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';

// Mock scoped to THIS file only: make the FIRST highlighter creation reject (a transient
// failure — its engine, here), then delegate to the real engine for every later call.
const state = vi.hoisted(() => ({ calls: 0 }));
vi.mock('shiki/engine/javascript', async (importOriginal) => {
    const actual = await importOriginal<typeof import('shiki/engine/javascript')>();
    return {
        ...actual,
        createJavaScriptRegexEngine: (...args: Parameters<typeof actual.createJavaScriptRegexEngine>) => {
            state.calls += 1;
            if (state.calls === 1) throw new Error('transient highlighter failure');
            return actual.createJavaScriptRegexEngine(...args);
        },
    };
});

describe('@aparte/plugin-shiki — resilience', () => {
    it('recovers on a later call after a transient creation failure', async () => {
        const { setupShikiProvider } = await import('./index.js');

        let captured: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => {
            captured = p;
        });

        await setupShikiProvider();
        expect(captured).toBeDefined();

        // First code block: creation rejects → the provider rejects for THIS block
        // (core degrades it to plaintext).
        await expect(captured!('const x = 1;', 'javascript')).rejects.toThrow();

        // Second code block: the singleton must NOT be poisoned — it retries
        // creation and highlights successfully.
        const html = await captured!('const x = 1;', 'javascript');
        expect(html).toContain('<span');
        expect(html).toContain('--aparte-code-token-');
    });
});
