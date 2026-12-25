// @vitest-environment jsdom
/**
 * `aparteCodeTheme`: code in the colours of the chat around it, by variables an app or a skin can set.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHighlighter } from 'shiki';
import { aparteGlobalConfig } from '@aparte/core';
import { aparteCodeTheme, setupShikiProvider } from './index.js';
import { setupShikiProviderFromHighlighter, aparteCodeTheme as fromCore } from './core.js';

type Provider = (code: string, lang: string) => string | Promise<string>;
const CODE = "import { a } from 'b';\n// a comment\nexport const f = (x: number) => x + 1;";
/** What the plugin registers, without a page's config being written. */
const registered = (): { provider?: Provider } => {
    const box: { provider?: Provider } = {};
    vi.spyOn(aparteGlobalConfig, 'setHighlightProvider').mockImplementation((given) => { box.provider = given as Provider; });
    return box;
};
const inks = (html: string) => [...html.matchAll(/color:([^;"]+)/g)].map((m) => m[1]!.trim());

afterEach(() => { vi.restoreAllMocks(); document.head.innerHTML = ''; });

describe('the code reads variables', () => {
    it('no token carries a colour of its own, and the block sits on the chat\'s ground for code', async () => {
        const box = registered();
        await setupShikiProvider();
        const html = await box.provider!(CODE, 'typescript');
        expect(inks(html).length).toBeGreaterThan(8);
        for (const ink of inks(html)) expect(ink).toMatch(/^var\(--aparte-/);
        expect(new Set(inks(html)).size, 'more than one ink').toBeGreaterThan(3);
        expect(html).toContain('background-color:var(--aparte-code-bg)');
    });

    it('gives each colour a value in light and in dark, once, that anything an app writes on its root replaces', async () => {
        registered();
        await setupShikiProvider();
        await setupShikiProvider();
        const sheets = document.querySelectorAll('style#aparte-shiki-code-theme');
        expect(sheets).toHaveLength(1);
        const css = sheets[0]!.textContent!;
        expect(css).toContain(':where(:root)');
        expect(css).toContain(':where([data-aparte-theme="light"])');
        expect(css).toContain(':where([data-aparte-theme="dark"])');
        expect(css).toContain('@media (prefers-color-scheme: dark)');
        expect(css.match(/--aparte-code-token-keyword:/g)).toHaveLength(4);
    });

    it('reads at 4.5 to 1 on the ground of the code, light and dark', async () => {
        registered();
        await setupShikiProvider();
        const css = document.querySelector('style#aparte-shiki-code-theme')!.textContent!;
        const theme = readFileSync(resolve(__dirname, '../../../core/src/styles/theme.css'), 'utf8');
        const luminance = (hex: string) => {
            const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        for (const scheme of ['light', 'dark']) {
            const ground = theme.split(`:where([data-aparte-theme="${scheme}"])`)[1]!.match(/--aparte-surface-1:\s*(#[0-9a-f]{6})/i)![1]!;
            const inks = css.split(`:where([data-aparte-theme="${scheme}"]){`)[1]!.split('}')[0]!.match(/#[0-9a-f]{6}/g)!;
            for (const ink of new Set(inks)) {
                const [low, high] = [luminance(ink), luminance(ground)].sort((a, b) => a - b);
                expect((high! + 0.05) / (low! + 0.05), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
            }
        }
    });

    it('is there for a highlighter an app builds', async () => {
        expect(fromCore).toBe(aparteCodeTheme);
        const box = registered();
        const highlighter = await createHighlighter({ themes: [aparteCodeTheme], langs: ['typescript'] });
        setupShikiProviderFromHighlighter(highlighter, { theme: 'aparte' });
        for (const ink of inks(await box.provider!(CODE, 'typescript'))) expect(ink).toMatch(/^var\(--aparte-/);
        expect(document.querySelector('style#aparte-shiki-code-theme')).not.toBeNull();
    });

    it('a highlighter built with github-dark alone still draws', async () => {
        const box = registered();
        const highlighter = await createHighlighter({ themes: ['github-dark'], langs: ['typescript'] });
        setupShikiProviderFromHighlighter(highlighter);
        const html = await box.provider!(CODE, 'typescript');
        expect(html).toContain('background-color:#24292e');
        expect(document.querySelector('style#aparte-shiki-code-theme')).toBeNull();
    });

    it('a theme the app names still wins', async () => {
        const box = registered();
        await setupShikiProvider({ theme: 'github-dark' });
        expect(await box.provider!(CODE, 'typescript')).toContain('background-color:#24292e');
        expect(document.querySelector('style#aparte-shiki-code-theme')).toBeNull();
    });
});
