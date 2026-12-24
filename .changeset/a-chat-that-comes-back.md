---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

A chat taken out of the page and put back works again; there is nothing to change.

- **Behind `<KeepAlive>`, or in a view that is detached and put back**: when the reply had ended meanwhile, the composer stayed on Stop and sent nothing. It reads its chat's state as it comes back, and what waited for the reply goes. An approval that waits is asked again on return, one that comes up meanwhile too, and a message sent in another chat no longer cuts the reply.
- **React's `<Activity>`**: the chat shown again has its conversation, instead of starting a second one, and the text being typed. In StrictMode, a chat that changes place no longer cuts its reply.
