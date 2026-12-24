/**
 * The convenience entry colours code without WebAssembly, and says when a grammar it knows
 * would not load.
 *
 * It was built on `shiki`'s own bundle, whose engine is Oniguruma compiled to WebAssembly: a
 * bundler emits that module as a chunk of base64 code whatever engine is chosen at run time,
 * a CSP without `'wasm-unsafe-eval'` refuses it, and security software can remove it. Then no
 * block was coloured anywhere, with a fallback warning per block. And a grammar whose chunk
 * would not load rendered as plain text without a word, like a language shiki does not know.
 *
 * Every module that holds or loads the WebAssembly engine throws here if anything imports it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';

const wasm = vi.hoisted(() => (id: string) => () => { throw new Error(`${id} was imported: the entry pulled in the WebAssembly engine`); });
vi.mock('shiki', wasm('shiki'));
vi.mock('shiki/wasm', wasm('shiki/wasm'));
vi.mock('shiki/engine/oniguruma', wasm('shiki/engine/oniguruma'));
vi.mock('shiki/bundle/full', wasm('shiki/bundle/full'));
vi.mock('shiki/bundle/web', wasm('shiki/bundle/web'));

// One grammar shiki knows, whose chunk is blocked.
vi.mock('shiki/langs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('shiki/langs')>();
    return { ...actual, bundledLanguages: { ...actual.bundledLanguages, python: () => Promise.reject(new Error('chunk blocked')) } };
});

type Provider = (code: string, lang: string) => string | Promise<string>;

async function provider(): Promise<Provider> {
    const { setupShikiProvider } = await import('./index.js');
    let captured: Provider | undefined;
    vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => { captured = p; });
    await setupShikiProvider();
    return captured!;
}

afterEach(() => vi.restoreAllMocks());

describe('the convenience entry', () => {
    it('colours code with no WebAssembly engine anywhere in its imports', async () => {
        const highlight = await provider();
        const html = await highlight('const x = 1;', 'typescript');
        expect(html).toContain('<span');
        expect(html).toContain('--aparte-code-token-');
    });

    it('says once that a grammar it knows would not load, and renders it as plain text', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const highlight = await provider();
        const first = await highlight('print(1)', 'python');
        await highlight('print(2)', 'python');
        expect(first).toContain('print(1)');
        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]![0])).toContain('"python"');
    });

    it('stays quiet about a language shiki does not know, as before', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const highlight = await provider();
        expect(await highlight('x', 'no-such-language')).toContain('x');
        expect(error).not.toHaveBeenCalled();
    });
});
