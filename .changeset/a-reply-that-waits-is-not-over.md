---
'@aparte/core': patch
---

**Retry, the edit button and the version arrows stay off while a call of the last reply waits for an approval, in an app that runs its own loop too.**

They were off only while a turn of the client's was under way, so a reply your app wrote with a call `awaiting-approval` could be left for another version, and its question waited for ever. `can()` on the chat's session says the same. They are back on once the call has another status.
