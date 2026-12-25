/**
 * The chat of the site's `/compose/` page, drawn with Bootstrap: the page and its script are the site's
 * (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 */
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import 'bootstrap/dist/css/bootstrap.css';
import { begin } from '../../../docs/src/home/scene';
import '../../../docs/src/home/scene.css';
import { bootstrapKit } from './kit/aparte-kit';
import { bootstrapIcons } from './kit/bootstrap-icons';

// The site's switch is `data-aparte-theme`; Bootstrap's own is this one.
const page = document.documentElement;
const follow = (): void => { page.dataset['bsTheme'] = page.dataset['aparteTheme'] ?? 'light'; };
new MutationObserver(follow).observe(page, { attributeFilter: ['data-aparte-theme'] });
follow();

aparteGlobalConfig.setIconProvider(bootstrapIcons);
void begin(bootstrapKit);
