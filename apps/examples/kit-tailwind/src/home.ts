/**
 * The chat of the site's `/compose/` page, drawn with Tailwind alone: the page and its script are the
 * site's (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 * The site's switch puts `dark` on the page too, which is what this app's `dark:` reads.
 */
import '@aparte/core/styles.css';
import { begin } from '../../../docs/src/home/scene';
import '../../../docs/src/home/scene.css';
import './app.css';
import { tailwindKit } from './kit/aparte-kit';

void begin(tailwindKit);
