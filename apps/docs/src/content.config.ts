import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { changelogsLoader } from 'starlight-changelogs/loader';

/**
 * A catalogue page says what it is in its own frontmatter: its group, its place in it, what it
 * documents (so nothing is documented twice or never — scripts/check-catalogue.mjs) and the live
 * demos it shows. scripts/lib/catalogue.mjs reads the same block outside Astro.
 */
const catalog = z
  .object({
    group: z.enum(['chat', 'cards', 'layout', 'kit']),
    order: z.number().int().nonnegative(),
    claims: z
      .object({
        elements: z.array(z.string()).default([]),
        segments: z.array(z.string()).default([]),
        classes: z.array(z.string()).default([]),
        plugin: z.string().optional(),
      })
      .default({ elements: [], segments: [], classes: [] }),
    demos: z.array(z.string()).default([]),
    // Its picture on the overview, when the first demo as it stands does not make a good one.
    tile: z.object({
      /** Another demo. */
      demo: z.string().optional(),
      /** The part of it to frame, a selector. */
      focus: z.string().optional(),
      /** The width it is laid out at. */
      width: z.number().int().optional(),
      /** A message it sends itself, and a control it presses, for what opens on one. */
      play: z.string().optional(),
      press: z.string().optional(),
      /** Too large for the tile: `end` keeps its end in view rather than its start, `whole` shrinks it until it is all there. */
      show: z.enum(['start', 'end', 'whole']).optional(),
    }).optional(),
  })
  .optional();

/**
 * The release a page's SUBJECT arrived in, not the page: a guide written later about something
 * that was always there has none. A component page needs none either, its element is dated.
 */
const since = z.string().regex(/^\d+\.\d+(\.\d+)?$/, 'since is a release in quotes: "1.10"').optional();

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema({ extend: z.object({ catalog, since }) }) }),
  // The path is relative to THIS Starlight project, so two levels up is the repo root.
  changelogs: defineCollection({
    loader: changelogsLoader([
      // pageSize covers every version, so the list has ONE page. With the default 10 the
      // list paginated to /changelog/2/, a route the sidebar never linked to (found when
      // the sidebar was split by a topics plugin, since removed; kept because a second
      // list page still helps nobody). check-doc-links caught it; neither plugin did.
      { provider: 'changeset', base: 'changelog', changelog: '../../CHANGELOG.md', pageSize: 50 },
    ]),
  }),
};
