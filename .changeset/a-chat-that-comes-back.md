---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

A chat taken out of the page and put back works again. In plain HTML, `unbind()` on a conversation controller now cuts the reply being written.

- **Behind `<KeepAlive>`, or in a view that is detached and put back**: when the reply had ended meanwhile, the composer stayed on Stop and sent nothing. It reads its chat's state as it comes back, and what waited for the reply goes. An approval that waits is asked again on return, one that comes up meanwhile too, and a message sent in another chat no longer cuts the reply.
- **React's `<Activity>`**: the chat shown again has its conversation, instead of starting a second one, and the text being typed. In StrictMode, a chat that changes place no longer cuts its reply.
- **In plain HTML**, a chat whose controller is unbound has left: its reply is cut at once and saved as interrupted, as an unmounted chat's is. It went on, its end was saved nowhere, and a tool it called could ask its question in another chat of the page. With a wrapper there is nothing to change.
