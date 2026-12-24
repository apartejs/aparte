/**
 * Where a build of the site is served, from the environment. Nothing set: the site at the root
 * of its domain, as it has always been.
 *
 *   DOCS_BASE      the folder it is served from, with both its slashes: `/next/`, `/v1/`
 *   DOCS_SITE      the domain, when it is not apartejs.dev: a preview served elsewhere
 *
 * From Git Bash on Windows, `DOCS_BASE=/next/` reaches Node as a Windows path; there, write
 * `MSYS2_ENV_CONV_EXCL=DOCS_BASE DOCS_BASE=/next/ …`.
 *
 * Node only (the config, a page's frontmatter). Code that runs in the browser reads the folder
 * from `import.meta.env.BASE_URL`, through `base.ts`.
 */
import { HOME } from './addresses.mjs';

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
    return { site, base };
}
