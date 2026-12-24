/**
 * What serves the site from a folder of its domain, or from another domain.
 *
 * Every page is written for the root (`href="/guides/tools/"`), in the guides, the components and
 * the generated references alike, and so will the next one be. Rather than ask each of them to
 * remember a helper, the addresses are moved here, once, on the page as rendered: in `astro dev`
 * as in a build. The config installs this only for a build that is not at the root, so the
 * site's own pages never pass through it.
 */
import { moveAddresses, moveLinks } from './addresses.mjs';

export const onRequest = async (context, next) => {
    const response = await next();
    const type = response.headers.get('content-type') ?? '';
    const move = type.startsWith('text/html') ? moveAddresses : /^text\/(?:plain|markdown)/.test(type) ? moveLinks : undefined;
    if (!move) return response;
    const where = { site: context.site.origin, base: import.meta.env.BASE_URL };
    return new Response(move(await response.text(), where), response);
};
