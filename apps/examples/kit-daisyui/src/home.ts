/**
 * The chat of the site's `/compose/` page, drawn with daisyUI: the page and its script are the site's
 * (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 * The site's switch writes `data-theme` too, which is daisyUI's own.
 */
import '@aparte/core/styles.css';
import { begin } from '../../../docs/src/home/scene';
import '../../../docs/src/home/scene.css';
import './app.css';
import { daisyKit } from './kit/aparte-kit';

void begin(daisyKit);
