---
'@aparte/core': minor
---

Define one element without the others: `import { defineLauncher } from '@aparte/core/elements'`.

`@aparte/core/elements` exports the class of an element with the function that defines its tag, and defines nothing when it loads, so a bundler keeps the ones an app names. `defineChatElements()` defines the fourteen a chat is made of, `defineAllElements()` those and the seven around it. On a server the functions exist and do nothing. Without `@aparte/core` on the page, take the settings from `@aparte/core/headless`.

`@aparte/core/all` is `@aparte/core` with all twenty-one defined. `@aparte/core/browser`, the address to give a test runner, now points to it.
