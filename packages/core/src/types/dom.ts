/**
 * The page's own types, for the type files the logic reads too: the DOM's where its library is
 * loaded, a plain `object` where it is not (React Native, a server, a worker).
 *
 * Import one under the global's own name and a signature does not move: for an app with a page it
 * is the same type, and for one without it still compiles, naming something that never exists.
 */
type Instance<Name extends string> = typeof globalThis extends Record<Name, { prototype: infer T }> ? T : object;

export type Element = Instance<'Element'>;
export type HTMLElement = Instance<'HTMLElement'>;
export type Event = Instance<'Event'>;
