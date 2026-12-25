/**
 * The media card's glyphs: one line drawing per kind of medium (for the placeholder a
 * tile shows before, or instead of, its picture), the play triangle a video wears, the
 * stack of frames a gallery is named with, and the small marks of a caption line.
 *
 * Drawn on a 24 × 24 grid in `currentColor`, so the sheet colours them through `color`
 * and a theme follows. Constants of this package — the only markup the card parses.
 */
import { IMAGE, svg } from '../kit/glyphs.js';
export { EXTERNAL, IMAGE, PLAY } from '../kit/glyphs.js';
import type { MediaKind } from './index.js';

/** A strip of film: a video. */
export const FILM = svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>');

/** A note: a sound. */
export const NOTE = svg('<path d="M9.5 17.5V6l10-2v11.5"/><circle cx="7" cy="17.5" r="2.5"/><circle cx="17" cy="15.5" r="2.5"/>');

/** Two frames, one behind the other: a gallery, and the card's one-line state glyph. */
export const FRAMES = svg('<rect x="7" y="3.5" width="13.5" height="11.5" rx="2.2"/><path d="M17 18.5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><path d="m7.5 13 3-3 2.5 2.5 1.5-1.5 3.5 3.5"/>');

/** Four corners pulled out: "see it larger", in the corner of a picture you can open. */
export const EXPAND = svg('<path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5l-6 6M4.5 19.5l6-6"/>');

/** A camera body: who took or made the picture. */
export const CAMERA = svg('<path d="M4.5 8h3l1.6-2.3h5.8L16.5 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.3"/>');

/** The glyph for a kind of medium. */
export function kindGlyph(kind: MediaKind): string {
    return kind === 'video' ? FILM : kind === 'audio' ? NOTE : IMAGE;
}
