/**
 * The JavaScript engine is asked for ES2024 (ES2018 without the `v` flag), never the ES2025 its own
 * `auto` picks on a current V8: there, eight grammars tokenize differently once a few dozen other
 * languages have been coloured, and on ES2024 none does.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { regexTarget } from './regex-target.js';

const asked = vi.hoisted(() => [] as unknown[]);
vi.mock('shiki/engine/javascript', async (importOriginal) => {
    const actual = await importOriginal<typeof import('shiki/engine/javascript')>();
    return {
        ...actual,
        createJavaScriptRegexEngine: (options: Parameters<typeof actual.createJavaScriptRegexEngine>[0]) => {
            asked.push(options);
            return actual.createJavaScriptRegexEngine(options);
        },
    };
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('the regex target', () => {
    it('is ES2024 where the runtime has the v flag', () => {
        vi.stubGlobal('RegExp', function RegExp() { /* accepts every flag */ });
        expect(regexTarget()).toBe('ES2024');
    });

    it('is ES2018 where it has not', () => {
        vi.stubGlobal('RegExp', function RegExp(_source: string, flags?: string) {
            if (flags?.includes('v')) throw new SyntaxError('Invalid flags supplied to RegExp constructor');
        });
        expect(regexTarget()).toBe('ES2018');
    });

    it('is what the convenience entry asks the engine for, rather than its own auto', async () => {
        const { setupShikiProvider } = await import('./index.js');
        let provider: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => { provider = p; });
        await setupShikiProvider();
        expect(await provider!('const a = 1;', 'typescript')).toContain('<span');
        expect(asked).toEqual([expect.objectContaining({ forgiving: true, target: regexTarget() })]);
    });
});
