---
'@aparte/core': patch
---

A request that never gets an answer is a network error (`NET_ERROR`) whatever the `fetch` you gave rejects with. No code changes.

A browser's `fetch` rejects a `TypeError`, which was already read that way. `expo/fetch`, on a phone, rejects a plain `Error`, and the person read "The assistant couldn't answer" where the connection was down. A timeout, an error that carries a status, and a `TypeError` that does not speak of the network keep the code they had.
