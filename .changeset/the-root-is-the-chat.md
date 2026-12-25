---
'@aparte/core': major
---

`import '@aparte/core'` defines the chat. For a tag that goes around it, import `@aparte/core/all` instead, or define that one: `import { defineLauncher } from '@aparte/core/elements'; defineLauncher();`

The seven tags are `<aparte-launcher>`, `<aparte-sidebar>`, `<aparte-split>`, `<aparte-conversation-list>`, `<aparte-suggestions>`, `<aparte-context>` and `<aparte-scroll-rail>`. `@aparte/core/all` is `@aparte/core`, name for name, with these defined. A component of React and a directive of Angular bring their own: nothing changes there. The chat's fourteen elements are defined as before.

One of these tags that is on the page and that nothing defines is named on the console two seconds after a chat has arrived, with the line to write. `registerAllComponents()` now checks the chat's elements.

An app that shows a chat downloads 27 KB less.
