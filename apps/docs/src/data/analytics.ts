/**
 * Self-hosted Umami — the two values every page needs, in one place.
 *
 * The site has TWO heads: `/` is a standalone Astro page carrying its own
 * (src/pages/index.astro), and every other page takes Starlight's, overridden in
 * src/components/Head.astro. A tag written into one of them measures half the site,
 * so both import from here.
 *
 * No env var. Both values ship in the HTML of every page and are read by anyone who
 * views source, so hiding them behind the build buys nothing and adds one more way
 * for a deploy to go quiet.
 *
 * The host below is named a SECOND time, in `nginx.docs.conf`: the CSP there allows
 * no external origin, so the browser refuses this script unless the host appears in
 * both `script-src` and `connect-src` (the beacon POSTs to /api/send). Moving the
 * instance means editing both files, and the symptom of editing only this one is
 * silent — it shows in the visitor's console and nowhere else.
 */
import { THIS_BUILD } from '../lib/site.mjs';

/**
 * Whether this build counts its visits: the stable site, built. `astro dev` never files a visit
 * from localhost, and the next version's docs or an archive's would mix with the site's own numbers.
 */
export const COUNTED = import.meta.env.PROD && THIS_BUILD.channel === 'stable';

export const UMAMI_SRC = 'https://analytics.paulrichez.fr/script.js';

/** The `apartejs.dev` website in Umami. Public: it ships in the page. */
export const UMAMI_WEBSITE_ID = 'd95776e4-9093-4a26-9a27-4dbc4ecf0bc1';

/**
 * The hostnames a visit is counted on (Umami's `data-domains`). Without it a built site served
 * anywhere else — `astro preview`, a local check of the production build — counts as a visit.
 * www.apartejs.dev answers with a redirect to this one, so it needs no entry.
 */
export const UMAMI_DOMAINS = 'apartejs.dev';
