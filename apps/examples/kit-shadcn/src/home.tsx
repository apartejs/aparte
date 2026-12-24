/**
 * The conversation the site's home page plays, drawn with this app's own shadcn/ui components: the script is the site's
 * (`apps/docs/src/home/scene.ts`), the kit is the one of this app. Built by `apps/docs/scripts/build-home-kits.mjs`.
 */
// The chat's own sheet: an app with a kit of its own does not load aparté's look.
import '@aparte/core/styles.css'
import { aparteKit } from '@/components/aparte-kit'
import { begin } from '../../../docs/src/home/scene'
import './index.css'
import '../../../docs/src/home/scene.css'

void begin(aparteKit)
