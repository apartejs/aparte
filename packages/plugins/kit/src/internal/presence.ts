/**
 * What a presence property makes of what it is handed: an empty string is ON, exactly as an empty
 * attribute is, since Svelte 5 assigns the property and hands it the `''` the types promise.
 * Everything else keeps JavaScript's own truthiness. Core has the same rule, private to it.
 */
export function presenceOn(value: unknown): boolean {
    return value === '' ? true : Boolean(value);
}
