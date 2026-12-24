/**
 * How a card draws a glyph, and the ones several cards draw.
 *
 * One grid of 24, one stroke, in `currentColor`: the class `aparte-icon` gives every glyph the
 * line core gives its own, the same number of pixels at every size. What core draws already is
 * core's; what is here is a thing only cards talk about. Constants of this package and of core, the
 * only markup a card parses.
 */
export {
    arrowRightIcon as ARROW,
    chevronRightIcon as CHEVRON,
    clockIcon as CLOCK,
    externalLinkIcon as EXTERNAL,
    globeIcon as GLOBE,
    linkIcon as CHAIN,
    searchIcon as SEARCH,
    starIcon as STAR,
    userIcon as PERSON,
} from '@aparte/core/icons';

/** A line drawing. */
export const svg = (body: string, className = ''): string =>
    `<svg class="aparte-icon${className && ` ${className}`}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`; // safe-attr: a class name of this package's own, a constant, never data // safe-text: this package's own SVG, built from its glyph constants

/** A filled shape: a triangle that plays, an arrow beside a change. */
export const solid = (body: string): string =>
    `<svg class="aparte-icon" viewBox="0 0 24 24" fill="currentColor">${body}</svg>`; // safe-text: this package's own SVG, built from its glyph constants

/** A shopping bag: an order, a shop, a product without its photo. */
export const BAG = svg('<path d="M5.5 8h13l-1 11.2a1.8 1.8 0 0 1-1.8 1.6H8.3a1.8 1.8 0 0 1-1.8-1.6z"/><path d="M9 10.5V6.8a3 3 0 0 1 6 0v3.7"/>');

/** A delivery van, before a shipping line. */
export const TRUCK = svg('<path d="M2.8 6.5h10.4v9.3H2.8z"/><path d="M13.2 9.5h4.1l3 3.2v3.1h-7.1"/><circle cx="7" cy="17.3" r="1.7"/><circle cx="17" cy="17.3" r="1.7"/>');

/** A pin: a place, a venue, where a booking takes place. */
export const PIN = svg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>');

/** A price tag: a product, as a kind of page or in a one-line state. */
export const TAG = svg('<path d="M3.5 12.6V4.8a1.3 1.3 0 0 1 1.3-1.3h7.8l8 8a1.3 1.3 0 0 1 0 1.8l-7 7a1.3 1.3 0 0 1-1.8 0z"/><circle cx="8.3" cy="8.3" r="1.5"/>');

/** A framed landscape: an image, or where one is missing. */
export const IMAGE = svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m4 17.5 4.6-4.6a1.4 1.4 0 0 1 2 0l3.4 3.4 1.6-1.6a1.4 1.4 0 0 1 2 0l2.9 2.9"/>');

/** The play triangle, on a disc over a picture. */
export const PLAY = solid('<path d="M8.5 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L10 4.74a1 1 0 0 0-1.5.86z"/>');
