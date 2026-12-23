/**
 * A copy of plain data that shares nothing with it: every object and array, all the way down.
 *
 * What is not plain data — a `File`, a `Date`, an instance of a class — stays the same object:
 * it cannot be rebuilt from its fields, and an attachment's file is handed on as it is. What was
 * one object stays one object in the copy, a cycle included, and across calls that share `seen`:
 * a message is both in a conversation's list and in its tree, and a store that clones its
 * records writes it once.
 *
 * Not `structuredClone`: it throws on a function, and makes a new `File` of each file.
 */
export function ownCopy<T>(value: T, seen: Map<unknown, unknown> = new Map()): T {
    if (typeof value !== 'object' || value === null) return value;
    if (seen.has(value)) return seen.get(value) as T;
    if (!Array.isArray(value)) {
        // A plain object of any realm: its prototype, if it has one, has none.
        const proto: unknown = Object.getPrototypeOf(value);
        if (proto !== null && Object.getPrototypeOf(proto) !== null) return value;
    }
    // Spread first, then each value: a key named `__proto__`, which a model can write in a
    // tool's input, stays a field of its own.
    const copy = (Array.isArray(value) ? [...value as unknown[]] : { ...value }) as Record<string, unknown>;
    seen.set(value, copy);
    for (const key of Object.keys(copy)) copy[key] = ownCopy(copy[key], seen);
    return copy as T;
}
