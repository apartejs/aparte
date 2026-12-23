---
'@aparte/core': minor
---

**Hold a chat with no page under it: `createChatSession({ config })`, from `@aparte/core/logic`.**

It sends, stops, regenerates, edits, continues, and answers what waits for a person, in Node, a worker or beside a page. `getSnapshot()` holds still while a text arrives, so a view redraws only what changed. An edit keeps the message it changes as another version; `{ mode: 'replace' }` drops it, as the chat's own Edit button does. The guide: *A chat as an object*.

A tool asks the person the same way as on a page, with `requestUserInput`: the question waits in `getSnapshot().waiting`. `AparteLogicConfig` has the method too.

A message may now say `interrupted: 'user'`: the person stopped it. Continue is still offered for `'page'` only.
