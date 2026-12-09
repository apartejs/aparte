/**
 * A provider that keeps failing the same way is said once, as an error.
 *
 * A highlighter that cannot start (its engine blocked) fails on every code block. Each block
 * logged "Highlight provider failed, using fallback" as a warning: the cause scrolled away
 * under its own copies, and a developer read a page of warnings as noise while no code was
 * coloured anywhere. The fallback is still drawn every time; only the saying changes.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AparteConfig } from '../aparte-config.js';

afterEach(() => vi.restoreAllMocks());

describe('a failing provider is said once', () => {
    it('says a highlighter that fails on every block once, and draws the plain block each time', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        config.setHighlightProvider(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
        const blocks = await Promise.all(['a', 'b', 'c'].map((code) => config.highlightCode(code, 'ts')));
        expect(blocks.every((html) => html.includes('<pre'))).toBe(true);
        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]![0])).toContain('Highlight provider failed');
    });

    it('still says a different failure', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        let n = 0;
        config.setHighlightProvider(() => { throw new Error(++n === 1 ? 'first' : 'second'); });
        await config.highlightCode('a', 'ts');
        await config.highlightCode('b', 'ts');
        await config.highlightCode('c', 'ts');
        expect(error).toHaveBeenCalledTimes(2);
    });

    it('says a markdown provider that keeps failing once too', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        config.setMarkdownProvider(() => { throw new Error('broken parser'); });
        expect(config.renderMarkdown('one')).toContain('one');
        expect(config.renderMarkdown('two')).toContain('two');
        expect(error).toHaveBeenCalledTimes(1);
    });

    it('says it again after a reset', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        const broken = () => { throw new Error('broken'); };
        config.setHighlightProvider(broken);
        await config.highlightCode('a', 'ts');
        config.reset();
        config.setHighlightProvider(broken);
        await config.highlightCode('a', 'ts');
        expect(error).toHaveBeenCalledTimes(2);
    });

    it('says the failure of a provider set in place of one that failed the same way', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        config.setHighlightProvider(() => { throw new Error('engine missing'); });
        await config.highlightCode('a', 'ts');
        config.setHighlightProvider(() => { throw new Error('engine missing'); });
        await config.highlightCode('a', 'ts');
        expect(error).toHaveBeenCalledTimes(2);
    });

    it('still says a new failure after many distinct ones', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const config = new AparteConfig();
        config.setHighlightProvider((_code, lang) => { throw new Error(lang === 'real' ? 'engine gone' : `Unknown language: ${lang}`); });
        for (let i = 0; i < 40; i++) await config.highlightCode('x', `lang${i}`);
        error.mockClear();
        await config.highlightCode('x', 'real');
        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]![1])).toContain('engine gone');
    });
});
