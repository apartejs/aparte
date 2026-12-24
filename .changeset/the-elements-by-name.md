---
'@aparte/core': minor
---

Define one element without the others: `import { defineLauncher } from '@aparte/core/elements'`. Nothing to change in an app that imports `@aparte/core`.

`@aparte/core/elements` exports the class of an element with the function that defines its tag, and defines nothing when it loads, so a bundler keeps the ones an app names. `defineChatElements()` defines the fourteen a chat is made of, `defineAllElements()` those and the seven around it; the select, its options and the progress spinner stay with `@aparte/core`. On a server the functions exist and do nothing. Without `@aparte/core` on the page, take the settings from `@aparte/core/headless`, and expect the browser's own controls where the chat asks its kit for one (Send, a message's actions, a question, the conversation list's menu).

`@aparte/core/all` is `@aparte/core` with every element defined, under a name that says so. `@aparte/core/browser`, the address to give a test runner, now points to it.
