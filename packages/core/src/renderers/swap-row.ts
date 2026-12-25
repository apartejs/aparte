/**
 * A row that cannot be patched, drawn again in its own place.
 *
 * It is replaced here and not by the bubble: what drew it cleans up first, and the bubble follows the new
 * element. The id is stamped as the bubble does on its own render, or the next update misses the row and
 * draws the whole message again.
 */
import type { AparteSegment } from '../types/index.js';
import type { AparteSegmentRenderer } from '../types/index.js';

/** Put `out` where `element` is, and return it; `null`, and nothing moves, when it drew no element. */
export function swapRow<T extends AparteSegment>(element: HTMLElement, out: HTMLElement | string, segment: T, by: AparteSegmentRenderer<T>): HTMLElement | null {
    let row = out as HTMLElement | null;
    if (typeof out === 'string') {
        // A `<template>`, not the bubble's own converter: a renderer does not import from the component that consumes it.
        const tpl = document.createElement('template');
        tpl.innerHTML = out.trim();
        row = tpl.content.firstElementChild as HTMLElement | null;
    }
    if (!row) return null;
    if (!row.hasAttribute('data-segment-id')) row.setAttribute('data-segment-id', segment.id);
    by.cleanup?.(element, segment);
    element.replaceWith(row);
    by.setup?.(row, segment);
    return row;
}
