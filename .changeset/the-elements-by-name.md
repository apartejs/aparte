---
'@aparte/core': minor
---

Define one element without the others: `import { defineLauncher } from '@aparte/core/elements'`. Nothing to change in an app that imports `@aparte/core`.

`@aparte/core/elements` exports the class of each element with the function that defines its tag, and defines nothing when it loads, so a bundler keeps the ones an app names. `defineChatElements()` defines the fourteen a chat is made of, `defineAllElements()` those and the seven around it. On a server the functions exist and do nothing. An element taken this way draws the browser's own buttons and menus: aparté's look comes with `@aparte/core`.

`@aparte/core/all` is `@aparte/core` with every element defined, under a name that says so. `@aparte/core/browser`, the address to give a test runner, now points to it.
