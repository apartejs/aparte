---
'@aparte/vue': patch
---

A kit of Vue components follows a page that changes its reading direction or its icons, down to a component that takes no prop.

`useRoleSlot().dir` and `.icon(name)` are read again when the chat is told of the change. A provider around the button, such as a library's own, kept the first direction: its arrows went the wrong way.
