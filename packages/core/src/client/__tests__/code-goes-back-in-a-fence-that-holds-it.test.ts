/**
 * A code block goes back to the model — in the history, in what Continue carries on, in the
 * reply someone copies — inside a fence longer than any the code holds.
 *
 * A block opened by four backticks shows three of them. Written back between three, it ended at
 * the first fence it shows, and the model read the rest of its own block as prose.
 */
import { describe, it, expect } from 'vitest';
import { continuationOf, segmentsToWireText } from '../wire-history.js';
import { AparteStreamParser, parseMarkdownToSegments } from '../../parsers/index.js';
import type { AparteSegment } from '../../types/index.js';

const code = (content: string, language = 'markdown'): AparteSegment => ({ id: 'c', type: 'code', language, content } as AparteSegment);

describe('a code block written back as text', () => {
    it('takes a fence longer than the ones it holds, and reads back as the same block', () => {
        const block = code('Write:\n\n```js\na()\n```\n\n   ````\n   b\n   ````');
        const wire = segmentsToWireText([block]);
        expect(wire).toBe(`\`\`\`\`\`markdown\n${(block as { content: string }).content}\n\`\`\`\`\``);
        expect(parseMarkdownToSegments(wire)).toEqual([expect.objectContaining({ type: 'code', language: 'markdown', content: (block as { content: string }).content })]);
    });

    it('keeps three backticks when none of its own could end it', () => {
        const python = 'def f():\n    """\n    ```\n    """\n    return "```"';
        expect(segmentsToWireText([code(python, 'py')])).toBe(`\`\`\`py\n${python}\n\`\`\``);
    });

    it('is handed to Continue still open, and ends at the fence it was opened with', () => {
        const cut = [{ id: 't', type: 'text', content: 'So:' } as AparteSegment, code('```js\na()')];
        expect(continuationOf(cut)).toBe('So:\n````markdown\n```js\na()');

        const parser = new AparteStreamParser();
        parser.resume(cut[1]!);
        const segments = [...parser.parse('\n```\n````\n\nThat is all.').segments, ...parser.finalize()];
        expect(segments).toEqual([
            expect.objectContaining({ id: 'c', type: 'code', content: '```js\na()\n```' }),
            expect.objectContaining({ type: 'text', content: '\nThat is all.' }),
        ]);
    });
});
