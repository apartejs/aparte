/**
 * Where a build of the site is served, from the environment. Nothing set: the site at the root
 * of its domain, as it has always been.
 *
 *   DOCS_BASE      the folder it is served from, with both its slashes: `/next/`, `/v1/`
 *   DOCS_SITE      the domain, when it is not apartejs.dev: a preview served elsewhere
 *   DOCS_CHANNEL   `stable`, `next` (the version being prepared) or `archive` (a past major).
 *                  Out of `stable`, no search engine lists the site, no visit is counted, and a
 *                  banner leads back to the stable page
 *
 * From Git Bash on Windows, `DOCS_BASE=/next/` reaches Node as a Windows path; there, write
 * `MSYS2_ENV_CONV_EXCL=DOCS_BASE DOCS_BASE=/next/ …`.
 *
 * Node only (the config, a page's frontmatter). Code that runs in the browser reads the folder
 * from `import.meta.env.BASE_URL`, through `base.ts`.
 */
import { HOME } from './addresses.mjs';

const CHANNELS = ['stable', 'next', 'archive'];

/** @param {Record<string, string | undefined>} env */
export function readSite(env) {
    const base = env.DOCS_BASE || '/';
    if (!/^\/(?:[\w.-]+\/)*$/.test(base)) {
        throw new Error(`DOCS_BASE is a folder with both its slashes, like /next/ (got ${base})`);
    }
    const site = (env.DOCS_SITE || HOME).replace(/\/$/, '');
    if (!/^https?:\/\/[^/]+$/.test(site)) {
        throw new Error(`DOCS_SITE is a domain alone, like ${HOME} (got ${site})`);
    }
    const channel = env.DOCS_CHANNEL || 'stable';
    if (!CHANNELS.includes(channel)) {
        throw new Error(`DOCS_CHANNEL is one of ${CHANNELS.join(', ')} (got ${channel})`);
    }
    return { site, base, channel };
}

/** What the running build is. */
export const THIS_BUILD = readSite(process.env);
