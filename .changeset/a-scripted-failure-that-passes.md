---
'@aparte/provider-scenario': minor
---

A scripted turn can fail with a `code`: `{ error: 'overloaded', code: 'PROVIDER_UNAVAILABLE' }`. The client asks a failure that passes again, as it does a real one, so a test can see a reply survive it.
