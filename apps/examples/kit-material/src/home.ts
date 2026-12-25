/**
 * The conversation the site's home page plays, drawn with this app's own Angular Material components: the script is the
 * site's (`apps/docs/src/home/scene.ts`), the kit is the one of this app. Built by `apps/docs/scripts/build-home-kits.mjs`.
 */
import { begin } from '../../../docs/src/home/scene';
import { materialKit } from '@aparte/kit-material';

void begin(materialKit);
