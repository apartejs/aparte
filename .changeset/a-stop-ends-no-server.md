---
'@aparte/core': patch
---

Pressing Stop no longer ends a Node server whose route is `createAparteChatHandler`, behind Hono's Node adapter for one.

The page cuts its request, and the vendor's stream is cut with it: that failure was left to nobody, which ends a Node process. The same route now writes in the server's log what a vendor answered when it refused (401, 429). The page is told the status and the code, as before.
