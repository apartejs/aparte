// @vitest-environment jsdom
/**
 * Finding thirty passages in a reply costs one reading of it, whatever the reply holds.
 *
 * The Markdown up to each citation was read again for each one, with expressions that ran to the
 * end of the text from every place they could start: fifteen thousand characters of `<a:` under
 * thirty citations held the page for seconds, at every drawing.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { aparteGlobalConfig } from '../../config/index.js';
import { renderCitations } from '../citations.js';
import type { AparteSource, AparteTextSegment } from '../../types/index.js';

const SKY: AparteSource = { id: 's1', url: 'https://en.wikipedia.org/wiki/Sky', title: 'Sky' };

afterEach(() => { aparteGlobalConfig.reset(); document.body.innerHTML = ''; });

/** The chips of `content` drawn as `html`, one citation ending at each of `ends`, and how long that took. */
function draw(content: string, html: string, ends: number[]): { text: string; took: number } {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.append(root);
    const segment: AparteTextSegment = { id: 't', type: 'text', content, sources: [SKY], citations: ends.map((end) => ({ end, sources: ['s1'] })) };
    const started = performance.now();
    renderCitations(root, segment);
    const took = performance.now() - started;
    for (const chip of root.querySelectorAll('.aparte-citation')) chip.replaceWith('|');
    return { text: root.textContent ?? '', took };
}

describe('a text built to be slow to read', () => {
    it.each(['<a:', '<!--', '![', '![a](', '](', '<a ', '`'])('is read once for all its citations: %s, again and again', (start) => {
        const hostile = 'x' + start.repeat(Math.ceil(300_000 / start.length));
        const content = `The sky is blue. ${hostile}`;
        const ends = [16, ...Array.from({ length: 30 }, (_, i) => content.length - i)];
        const { text, took } = draw(content, '<p>The sky is blue.</p>', ends);
        expect(text).toBe('The sky is blue.|');
        // A tenth of a second; one expression running to the end from each start is seconds by itself.
        expect(took).toBeLessThan(1500);
    });
});

describe('a citation ending in what the screen does not show', () => {
    it.each([
        ['in a link\'s address', 'See [the page](https://example.com/sky) now.', '<p>See <a href="#">the page</a> now.</p>', 30, 'See the page| now.'],
        ['in a tag', 'A <span title="one two">word</span> here.', '<p>A <span>word</span> here.</p>', 15, 'A| word here.'],
        ['in an entity', 'Caf&eacute; noir.', '<p>Café noir.</p>', 11, 'Café| noir.'],
        ['between two code spans of different ticks', 'Use ``a`b`` and `c` here.', '<p>Use <code>a`b</code> and <code>c</code> here.</p>', 15, 'Use a`b and| c here.'],
        ['after a link, between two backticks of two paragraphs', 'The ` key. [A page](https://e.org/a) so.\n\nThe ` key.', '<p>The ` key. <a href="#">A page</a> so.</p><p>The ` key.</p>', 40, 'The ` key. A page so.|The ` key.'],
        ['after a link, between two escaped backticks', 'A \\` and [a page](https://e.org/a) says \\` so.', '<p>A ` and <a href="#">a page</a> says ` so.</p>', 39, 'A ` and a page says| ` so.'],
        ['after a letter outside the basic plane', '𠮷 is a word.', '<p>𠮷 is a word.</p>', 2, '𠮷| is a word.'],
    ])('%s finds the words before it', (_, content, html, end, text) => {
        expect(draw(content, html, [end]).text).toBe(text);
    });
});
