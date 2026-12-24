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

/** The domain a full address of the site starts with: the one the pages say, or the one this build is for. */
const domainOf = (value, site = HOME) => [HOME, site].find((domain) => value === domain || value.startsWith(`${domain}/`));

/** Whether an attribute sends to this site: a path from the root, or a full address of it. */
const isOfTheSite = (name, value, site) => {
    const absolute = domainOf(value, site) !== undefined;
    // `content` is a meta tag's: a picture's or a page's full address there, prose otherwise.
    return name === 'content' ? absolute : ADDRESS.has(name) && (absolute || /^\/(?!\/)/.test(value));
};

/** `data-stable` says a link means the site at the root, from a build that is not it. */
const isStable = (tag) => /\sdata-stable[\s=>]/.test(tag);

/** `/guides/tools/` as an address of the site served under `base`; once there, it stays as it is. */
export function withBase(path, base) {
    return path.startsWith(base) ? path : base + path.slice(1);
}

/** The path a page was written with, whatever folder it is served from. */
export function withoutBase(path, base) {
    return path.startsWith(base) ? `/${path.slice(base.length)}` : path;
}

/** A path from the root or a full address of the site, moved to where this build is served. */
const move = (value, { site, base }) => {
    const domain = domainOf(value, site);
    return domain ? site + withBase(value.slice(domain.length) || '/', base) : withBase(value, base);
};

/** The addresses of a page, as written, that belong to the site and are not under `base` of `site`. */
export function outsideBase(html, base, site = HOME) {
    const out = [];
    for (const [match] of html.matchAll(TAG)) {
        const tag = START_TAG.exec(match)?.[0];
        if (!tag || isStable(tag)) continue;
        for (const [, , name, , double, single, bare] of tag.matchAll(ATTRIBUTE)) {
            const value = double ?? single ?? bare ?? '';
            if (!isOfTheSite(name.toLowerCase(), value, site)) continue;
            const domain = domainOf(value, site);
            const stays = (domain ?? site) === site && value.slice(domain?.length ?? 0).startsWith(base);
            if (!stays) out.push(value);
        }
    }
    return out;
}

/** A page written for the root of `HOME`, with every address moved under `base` of `site`. */
export function moveAddresses(html, where) {
    return html.replace(TAG, (match) => {
        const tag = START_TAG.exec(match)?.[0];
        if (!tag || isStable(tag)) return match;
        const moved = tag.replace(ATTRIBUTE, (all, space, name, equals, double, single, bare) => {
            const value = double ?? single ?? bare ?? '';
            if (!isOfTheSite(name.toLowerCase(), value, where.site)) return all;
            const quote = double !== undefined ? '"' : single !== undefined ? "'" : '';
            return space + name + equals + quote + move(value, where) + quote;
        });
        return moved + match.slice(tag.length);
    });
}

/** A fenced block, a code span, or the start of a link up to the end of its target. */
const CODE_OR_LINK = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[^\n]*$|`[^`\n]*`|(\]\()([^)\s]+)/gm;

/** The same for a page's markdown: the target of each link, not a path the text names nor a link in a code example. */
export function moveLinks(markdown, where) {
    return markdown.replace(CODE_OR_LINK, (all, _fence, open, value) =>
        (open && isOfTheSite('href', value, where.site) ? open + move(value, where) : all));
}

/** For a text that names pages by their bare path (the introduction of `/llms.txt`). */
export function moveRoutes(prose, base) {
    return prose.replace(/(^|[\s(])(\/(?:[a-z0-9-]+\/)+)(?=[#.,;:)\s]|$)/g, (_all, before, path) => before + withBase(path, base));
}

/** A page that asks search engines not to list it. One that already does (a demo's frame, a moved page) is left alone. */
export function hideFromSearch(html) {
    const head = /<head(?:\s[^>]*)?>/i.exec(html);
    if (!head) return html;
    const start = head.index + head[0].length;
    const end = html.indexOf('</head>', start);
    const hidden = [...html.slice(start, end === -1 ? undefined : end).matchAll(/<meta\s[^>]*>/gi)]
        .some(([meta]) => /\sname="robots"/i.test(meta) && /\scontent="[^"]*noindex/i.test(meta));
    return hidden ? html : `${html.slice(0, start)}<meta name="robots" content="noindex, follow">${html.slice(start)}`;
}
