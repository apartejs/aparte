---
'@aparte/plugin-artifacts': patch
---

A previewed document can no longer go to another address, which could carry what the model had read. If a test of yours reaches inside the preview, the document is one frame further: `frame.frameLocator('iframe')`. If your own `preview` builder writes a document that talks with your page, have it post to `parent` with `'*'` and check `event.source === parent`; a frame of another site in it no longer loads.

No policy a document sets on itself stops it from navigating, so the card shows it in a frame inside its own, whose policy allows none. What the document says to `parent` still reaches your page, from the card's frame, and your page's answer reaches it: passed on by the frame between them, so a message addressed to your page's origin does not arrive, and the answer comes from the origin `"null"`. A document opened in the panel no longer lies over the page either, whatever the classes it wears. In the built-in document, a link to a heading (`#part`) goes to it, where it left the document before.

What browsers do not let a page close is a connection that loads nothing (WebRTC, and in Firefox a `preconnect` hint): set `preview: false` where a document may hold something that must not leave.
