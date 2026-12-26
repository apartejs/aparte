/**
 * What serves the site from a folder of its domain, or from another domain, and marks a version
 * that is not the stable one: out of search results, with a banner.
 *
 * Every page is written for the root (`href="/guides/tools/"`), in the guides, the components and
 * the generated references alike, and so will the next one be. Rather than ask each of them to
 * remember a helper, the addresses are moved here, once, on the page as rendered: in `astro dev`
 * as in a build. The config installs this only for a build that is not the stable site at the root
 * of apartejs.dev, whose pages never pass through it.
 */
import { hideFromSearch, moveAddresses, moveLinks, withoutBase } from './addresses.mjs';
import { channelBanner, withBanner } from './channel-banner';
import { CORE_VERSION } from './facts';
import { THIS_BUILD } from './site.mjs';

const { site, channel } = THIS_BUILD;
const where = { site, base: import.meta.env.BASE_URL };

/** A page of a site that is not the stable one: hidden from search engines, and saying what it is. */
function markPage(html, path) {
    // A demo's own document, in its frame: what it shows is the demo's.
    const banner = path.startsWith('/preview/') ? '' : channelBanner({ path, channel, site, version: CORE_VERSION });
    return hideFromSearch(banner ? withBanner(html, banner) : html);
}

export const onRequest = async (context, next) => {
    const response = await next();
    const type = response.headers.get('content-type') ?? '';
    const isPage = type.startsWith('text/html');
    if (!isPage && !/^text\/(?:plain|markdown)/.test(type)) return response;
    const text = (isPage ? moveAddresses : moveLinks)(await response.text(), where);
    const marked = isPage && channel !== 'stable' ? markPage(text, withoutBase(context.url.pathname, where.base)) : text;
    return new Response(marked, response);
};
