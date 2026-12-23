---
"@aparte/angular": minor
"@aparte/plugin-model-selector": patch
---

`@aparte/angular` installs on Angular 22. Nothing to change in your code; drop the `--legacy-peer-deps` or the override if you had one.

- The peer range is `^19.2.0 || ^20.0.0 || ^21.0.0 || ^22.0.0`. The build is the same one for every major, compiled on 19.2 in Angular's partial mode; no source changed for 22.
- What CI runs on 22: the Angular example, zoneless, with every browser spec it has on 21, and an SSR app rendered on the server and hydrated. 19 keeps the unit suite, with zone.js and without. 20 is in the range and is not run: it sits between majors that are.
- **On Angular 22, hold in a signal a list you bind with `[(messages)]`.** A component is `OnPush` there unless it says otherwise, so a plain field you assign outside a template handler, once a request answers for example, is not drawn. That is Angular's rule rather than the chat's, and the guide's example now shows the signal.
- `@aparte/plugin-model-selector`'s optional `@angular/core` peer takes the same range, since a narrower one fails `npm install` even for an app that never imports its `./angular` entry.
