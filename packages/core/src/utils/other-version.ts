/**
 * Two versions of aparté on one page: a widget that brings its own, an app that upgrades one page at a
 * time. A tag is defined once, so the first to come draws the chats of both.
 */

/** On the class of `<aparte-chat>`, for any copy of core to read. A 1.x has none. */
export const MAJOR: unique symbol = Symbol.for('aparte.major') as never;

/** The chat's elements are another version's: they were here first. */
export function drawnByAnother(): boolean {
    const held = typeof customElements === 'undefined' ? undefined : customElements.get('aparte-chat') as { [MAJOR]?: number } | undefined;
    return held !== undefined && held[MAJOR] !== 2;
}
