---
'@aparte/provider-openai-compat': minor
---

Import one preset from `@aparte/provider-openai-compat/presets` to leave the eight others out of your bundle.

`import { OPENAI } from '@aparte/provider-openai-compat/presets'` is the same object as `presets.OPENAI`, which stays. With `presets`, Vite and webpack now drop the presets an app does not name; esbuild and the Angular CLI keep them all, about 1 KB compressed. `Object.entries(presets)` lists them in alphabetical order, and `presets` can no longer be written to: spread it to add an endpoint, `{ ...presets, MINE }`.
