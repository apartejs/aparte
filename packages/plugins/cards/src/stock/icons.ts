/**
 * The stock card's glyphs: the arrows beside a change, and the card's own glyph for its
 * one-line states.
 *
 * Constants of this package — the only markup the card parses. The arrows are filled in
 * `currentColor`, so the change's colour reaches them through `color`; the sign written
 * beside them says the same thing in text, so neither the colour nor the arrow is alone.
 */
import { svg, solid } from '../kit/glyphs.js';

/** A small filled triangle, pointing up. */
export const UP = solid('<path d="M12 4.4l8.6 13.2H3.4z"/>');

/** The same, pointing down. */
export const DOWN = solid('<path d="M12 19.6L3.4 6.4h17.2z"/>');

/** A rising line over an axis: the card's glyph when it has nothing to draw. */
export const CHART = svg('<path d="M3.5 4v15.5h17"/><path d="M6.5 15l4-4.5 3 2.5 5.5-6.5"/><path d="M15.8 6.5h3.2v3.2"/>');
