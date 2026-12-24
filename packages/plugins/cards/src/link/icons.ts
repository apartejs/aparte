/**
 * The link card's glyphs: the chain that names the card, one small badge per kind of page
 * (an article, a video, a code repository, a product), and the play disc a video's preview
 * wears.
 *
 * Drawn on a 24 × 24 grid in `currentColor`, so the sheet colours them through `color` and
 * a theme follows. Constants of this package — the only markup the card parses.
 */
import { TAG, svg } from '../kit/glyphs.js';
export { CHAIN, PLAY } from '../kit/glyphs.js';
import type { LinkType } from './index.js';

const TYPE_GLYPHS: Record<Exclude<LinkType, 'website'>, string> = {
    // A page of lines.
    article: svg('<path d="M6.5 3.5h8l3.5 3.5v12.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14 3.5V7h4M8.5 11.5h7M8.5 14.5h7M8.5 17.5h4.5"/>'),
    // A screen with the triangle.
    video: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10.2 9.4 4.4 2.6-4.4 2.6z"/>'),
    // A branch: two commits and the line between them.
    repo: svg('<circle cx="7" cy="6" r="2"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 8v8M17 10c0 3.5-4 3.5-8.5 6.5"/>'),
    // A price tag.
    product: TAG,
};

/** The badge glyph for a kind of page; a plain website has none. */
export function typeGlyph(type: Exclude<LinkType, 'website'>): string {
    return TYPE_GLYPHS[type];
}
