---
'@aparte/core': minor
---

`@aparte/core/logic` is the chat's logic without a page; there is nothing to change in an app that has one.

It holds the settings (`AparteLogicConfig`), a conversation and its branches, the saved conversations, the stream parser, the transports and the runners' helpers, for a server, a worker or an Electron main process. It is compiled without the DOM library, and an app that also loads `@aparte/core` through a bundler gets the same objects. On React Native, `@aparte/core` now resolves to the entry without elements.

- The package ships one file per module. An app that takes one helper from `@aparte/core/headless` no longer takes the client with it (`escapeHtml` alone: 19.4 KB gzip, now 0.1). A page that copies files out of `dist/` copies the whole folder; one that loads `dist/index.js` without a bundler or a CDN's `/+esm` fetches about 140 files instead of 4.
- `AparteDirectTransport` and `AparteBackendTransport` take a `fetch`.
- `AparteElicitationAbortError` is an `Error` and no longer a `DOMException`: test `error.name === 'AbortError'`, as before.
- `AparteClient.start()` warns instead of throwing where there is no page to listen to.
