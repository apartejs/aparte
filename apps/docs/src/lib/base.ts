/**
 * The folder this build is served from (`/`, or `/next/`), for code that writes or compares a path.
 *
 * A page rarely needs it: an address in an `href` or a `src` is written from the root, and moved
 * as the page is rendered (folder-middleware.mjs). What the middleware cannot see is a path that is
 * compared with the page's own (`Astro.url.pathname` carries the folder), or one a script writes.
 */
import * as addresses from './addresses.mjs';

const BASE = import.meta.env.BASE_URL;

/** `/guides/tools/` → `/next/guides/tools/`. */
export const withBase = (path: string): string => addresses.withBase(path, BASE);

/** `/next/guides/tools/` → `/guides/tools/`. */
export const withoutBase = (path: string): string => addresses.withoutBase(path, BASE);
