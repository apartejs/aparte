/**
 * The line above the header of a site that is not the stable one: which version this is, and the
 * way to the same page of the stable site.
 *
 * Text put on the page as it is rendered (folder-middleware.mjs), not a component of the layouts:
 * a component the stable site never shows would still be bundled with it, and importing one from the
 * templates' layout was enough to swap two of its stylesheets.
 */
import { HOME } from './addresses.mjs';
import { stableLink } from './version-menu';

interface Build {
    /** The page's path, without the folder it is served from. */
    path: string;
    channel: string;
    /** The version of the library this site is about. */
    version: string;
    site: string;
}

const STYLE = `
    .site-channel {
        margin: 0;
        padding: var(--aparte-space-2) var(--aparte-space-4);
        border-block-end: var(--aparte-border-width) solid var(--aparte-border);
        background: var(--aparte-surface-2);
        color: var(--aparte-text);
        font-family: var(--brand-font-sans);
        font-size: var(--aparte-font-size-sm);
        line-height: 1.5;
        text-align: center;
        text-wrap: balance;
    }
    .site-channel a {
        color: inherit;
        font-weight: var(--aparte-font-weight-semibold);
    }
    /* A template's page is two rows, its bar and the template; framed, it is the template alone. */
    html:not(.template-framed) body:has(> .site-channel ~ .template-bar) {
        grid-template-rows: auto auto minmax(0, 1fr);
    }
    html.template-framed .site-channel {
        display: none;
    }
`;

export function channelBanner({ path, channel, version, site }: Build): string {
    // The stable site is at the root of this domain, unless this build is for another one. And the 404
    // page answers for every address that does not exist: there is no page to go back to.
    const stable = (site === HOME ? '' : HOME) + (path.startsWith('/404') ? '/' : path);
    const [says, leads, home] = channel === 'archive'
        ? [`These are the docs of aparté ${version}, an earlier version.`, 'Read this page for the current version', 'Open the current docs']
        : ['These are the docs of the next version of aparté, which is not released yet.', 'Read this page for the released version', 'Open the docs of the released version'];
    return `<p class="site-channel" data-pagefind-ignore>${says} <a href="${stable}" data-stable data-home="${home}">${leads}</a></p>`
        + `<style>${STYLE}</style><script>(${stableLink.toString()})(document.querySelector('.site-channel a'));</script>`;
}

/** The page with `banner` above its header: the first one after `<body>`. A page without a header is not one to read. */
export function withBanner(html: string, banner: string): string {
    const body = html.search(/<body[\s>]/i);
    const header = body === -1 ? -1 : html.slice(body).search(/<header[\s>]/i);
    return header === -1 ? html : html.slice(0, body + header) + banner + html.slice(body + header);
}
