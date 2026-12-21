/** What `since.mjs` computes with: names to keys, versions to groups. No side effects. */

/** The group of the names the history cannot date. They wear no badge. */
export const UNDATED = 'undated';

/**
 * One key per name of a frozen surface: `/tokens/--aparte-bg`,
 * `/elements/aparte-chat/attributes/placeholder`.
 * @param {Record<string, unknown>} surface
 * @returns {string[]}
 */
export function flattenSurface(surface) {
    const walk = (value, path) => {
        if (Array.isArray(value)) return value.map((item) => `${path}/${item}`);
        if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, v]) => walk(v, `${path}/${key}`));
        return [path];
    };
    return Object.entries(surface).filter(([key]) => key !== 'frozenSince').flatMap(([key, value]) =>
        // An event that gains a detail moves from one list to the other: it is the same event.
        key === 'events' ? Object.values(value).flat().map((name) => `/events/${name}`) : walk(value, `/${key}`));
}

/** `1.21.0` is the minor `1.21`; a patch and a prerelease keep their whole number. */
export const versionKey = (version) => version.replace(/^(\d+\.\d+)\.0$/, '$1');

/** Oldest first; a prerelease before its release, `undated` after everything. */
export function compareVersions(a, b) {
    if (a === b) return 0;
    if (a === UNDATED) return 1;
    if (b === UNDATED) return -1;
    const parts = (v) => {
        const [release, pre] = v.split(/-(.*)/);
        const [major, minor, patch = 0] = release.split('.').map(Number);
        return { numbers: [major, minor, patch], pre };
    };
    const x = parts(a);
    const y = parts(b);
    for (let i = 0; i < 3; i++) if (x.numbers[i] !== y.numbers[i]) return x.numbers[i] - y.numbers[i];
    if (!x.pre) return y.pre ? 1 : 0;
    if (!y.pre) return -1;
    return x.pre.localeCompare(y.pre, 'en', { numeric: true });
}

/** Groups oldest first, keys sorted, empty groups left out: one release is one block of the diff. */
export const sortGroups = (groups) => Object.fromEntries(
    Object.keys(groups)
        .filter((version) => groups[version].length)
        .sort(compareVersions)
        .map((version) => [version, [...groups[version]].sort()]),
);
