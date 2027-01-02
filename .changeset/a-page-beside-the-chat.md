---
'@aparte/core': minor
'@aparte/locales': minor
---

**New element `<aparte-browser>`: a page beside the chat, with its address, back, forward and reload.**

Set `resolve(url)` to say what an address shows: `{ srcdoc }`, `{ src }`, or `{ refused: 'why' }`. `point({ x, y, label })` shows the agent's mouse on the page, and `contentWindow` lets you send the page a message. The page is kept apart from yours: its scripts run and cannot read your page. Import it from `@aparte/core/all`, or call `defineBrowser()` from `@aparte/core/elements`.
