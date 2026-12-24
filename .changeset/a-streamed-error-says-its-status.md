---
'@aparte/provider-openai-compat': patch
'@aparte/core': patch
---

**An error a gateway writes inside a 200 is read by its status: `{ "error": { "code": 429 } }` is a rate limit.**

`@aparte/provider-openai-compat` gave such an error no code, so the chat neither asked again after a 429 or a 502 nor took out of the history what a 400 refused. OpenRouter answers that way once a reply has begun.

A 422 is now `USAGE_BAD_REQUEST`, as a 400 is: in `AparteError.codeForStatus`, and so on every transport.
