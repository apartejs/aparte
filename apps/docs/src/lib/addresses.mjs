/**
 * The addresses a built page holds, and the folder they belong to.
 *
 * Every page, component and guide writes its addresses as if the site were at the root of its
 * domain: `/guides/tools/`, `https://apartejs.dev/og/why.png`. The site can also be built for a
 * folder of that domain (`DOCS_BASE=/next/`), and this file is what knows the difference.
 *
 * Pure functions over strings, with no import: the Astro config, a page and a check in
 * `scripts/` all read them.
 */

/** Where the pages say they are. */
export const HOME = 'https://apartejs.dev';

/** An HTML comment, a script or a style with its content, or one start tag; a `>` in a quoted value does not end it. */
const TAG = /<!--[\s\S]*?-->|<(script|style)\b(?:"[^"]*"|'[^']*'|[^"'>])*>[\s\S]*?<\/\1\s*>|<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
const START_TAG = /^<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/i;
const ATTRIBUTE = /(\s)([^\s=>"'/]+)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

/** The attributes that hold an address: `data-src` and `data-link` are read by a script of the page. */
const ADDRESS = new Set(['href', 'src', 'poster', 'action', 'data-src', 'data-link']);

/** Whether an attribute sends to this site: a path from the root, or a full address of it. */
const isOfTheSite = (name, value) => {
    const absolute = value === HOME || value.startsWith(`${HOME}/`);
    // `content` is a meta tag's: a picture's or a page's full address there, prose otherwise.
    return name === 'content' ? absolute : ADDRESS.has(name) && (absolute || /^\/(?!\/)/.test(value));
};

/** The start tags of a page, its scripts' and styles' own content left out. `data-stable` says a link means the root. */
function tagsOf(html) {
    return [...html.matchAll(TAG)]
        .map((m) => START_TAG.exec(m[0])?.[0])
        .filter((tag) => tag && !/\sdata-stable[\s=>]/.test(tag));
}

/** The site's own addresses on a page that are not under `base`, as written. */
export function outsideBase(html, base) {
    const out = [];
    for (const tag of tagsOf(html)) {
        for (const [, , name, , double, single, bare] of tag.matchAll(ATTRIBUTE)) {
            const value = double ?? single ?? bare ?? '';
            if (isOfTheSite(name.toLowerCase(), value) && !value.replace(HOME, '').startsWith(base)) out.push(value);
        }
    }
    return out;
}
