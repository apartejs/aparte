---
'@aparte/kit': minor
'@aparte/core': minor
---

The lines aparté 2.0 needs can be written today, and change nothing on your page: `@aparte/kit`, `@aparte/core/all` and `@aparte/core/elements`.

```ts
import '@aparte/kit/styles.css'; // in place of '@aparte/core/styles.css'
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
```

- `@aparte/kit` is new. Its stylesheet is core's, whole, and `setupAparteKit()` does nothing in 1.x: in 2.0 they give the chat aparté's look. `@aparte/kit/skins/classic.css` is empty here, and keeps the look of 1.x there, on a page with `data-aparte-skin="classic"`. `@aparte/kit/browser` is for the tests of an app, as `@aparte/core/browser` is.
- `@aparte/core/all` is `@aparte/core`. In 2.0 the root defines the chat alone, and this address what goes around it: the launcher, the sidebar, the split, the list of conversations, the suggestions, the context gauge and the scroll rail.
- `@aparte/core/elements` has each element's class and a function that defines it (`defineLauncher()`), which has nothing to do in 1.x.

The whole list: https://apartejs.dev/guides/upgrading/#get-ready-for-20
