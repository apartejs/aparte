/**
 * The action bar's ink starts where the text starts (UI audit — LOT 22).
 *
 * The most reproducible defect of the whole audit: in 14 previews the first action
 * button's GLYPH began 5 to 8px right of the paragraph above it. The bar's box was
 * aligned to the column; the glyph inside its button is centred, so its ink sits half
 * the slack to the right. The bar takes that slack back as a negative margin at both ends
 * (a person's message ends the column), computed from the size of its buttons, so the ink
 * meets the column and the box overhangs into the message padding, where nothing else lives.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { coreRoot } from './read-stylesheet.js';

const bubble = readFileSync(resolve(coreRoot(), 'src/styles/components/bubble.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
const bar = bubble.match(/(?:^|\n)\.aparte-action-bar\s*\{([^}]*)\}/)?.[1] ?? '';

describe('the action bar', () => {
    it('pulls its first glyph back onto the text column', () => {
        expect(bar).toMatch(/margin-inline:\s*calc\(\(var\(--aparte-space-unit\) \* 7\.5 - var\(--aparte-action-bar-btn-size\)\) \/ 2\)/);
    });
});
