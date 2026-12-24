import { describe, it, expect, vi } from 'vitest';
import { setupShikiProvider } from './index.js';
import { aparteGlobalConfig } from '@aparte/core';

describe('@aparte/plugin-shiki', () => {
    it('registers shiki as the highlight provider', async () => {
        const spy = vi.spyOn(aparteGlobalConfig, 'setHighlightProvider');
        await setupShikiProvider();
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });

    it('highlights code (loads the grammar on demand)', async () => {
        let captured: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => {
            captured = p;
        });

        await setupShikiProvider({ theme: 'github-dark' });

        expect(captured).toBeDefined();
        const result = await captured!('const x = 1;', 'javascript');
        expect(result).toContain('<span');
        expect(result).toContain('color:');
    });

    it('renders a light/dark pair as both colours per token, with no colour of its own', async () => {
        let captured: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => {
            captured = p;
        });

        await setupShikiProvider({ theme: { light: 'github-light', dark: 'github-dark' } });

        const result = await captured!('const x = 1;', 'javascript');
        expect(result).toContain('--shiki-light:');
        expect(result).toContain('--shiki-dark:');
        // No `color:` outside the variables: the stylesheet decides, per theme.
        expect(result.replace(/--shiki-(light|dark)(-bg)?:/g, '')).not.toContain('color:');
    });

    it('follows the chat with no option at all: light code in a light chat, dark in a dark one', async () => {
        // One dark theme by default put a dark slab in a light chat, and its comments under
        // 4.5:1 in both. The pair is the one the documentation site colours its own code with.
        let captured: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => {
            captured = p;
        });

        await setupShikiProvider();

        const result = await captured!('// a comment', 'javascript');
        expect(result).toContain('github-light-high-contrast github-dark-default');
        expect(result).toContain('--shiki-dark:');
    });

    it('falls back to plain text for an unknown grammar', async () => {
        let captured: ((code: string, lang: string) => string | Promise<string>) | undefined;
        vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((p) => {
            captured = p;
        });

        await setupShikiProvider();

        // A bogus language must not throw — it degrades to plaintext rendering.
        const result = await captured!('plain body', 'not-a-real-language');
        expect(result).toContain('<pre');
        expect(result).toContain('plain body');
    });
});
