/**
 * What a "since" badge says, or nothing. Read by the generators (Node) and by the site's own
 * components, so a date is judged the same way in both.
 *
 * Only a date later than the current major's `.0` is news: on 1.x a name of 1.0 wears nothing,
 * and on 2.x every 1.x date falls silent by itself.
 *
 * @param {string | undefined} since `1.20`, `1.21.3`, `undated`
 * @param {string} core the version of `@aparte/core` the site documents
 * @returns {string | null}
 */
export function sinceLabel(since, core) {
    const major = core.split('.')[0];
    if (!since || since.split('.')[0] !== major) return null;
    if (since === `${major}.0` || since.startsWith(`${major}.0.0-`)) return null;
    return `${since}+`;
}

/** The badge as HTML, in the library's own recipe: the same span in a `.md` and in a `.mdx`. */
export const sinceHtml = (label) => `<span class="aparte-badge aparte-badge--soft docs-since" title="Added in ${label.slice(0, -1)}">${label}</span>`;
