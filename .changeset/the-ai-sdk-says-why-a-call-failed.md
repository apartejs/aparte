---
'@aparte/provider-ai-sdk': minor
---

A call that fails under the AI SDK now says why, and `maxRetries` decides alone how many times it is made again. Nothing to change with `createAiSdkProvider`; in a server route of yours, pass `maxRetries: 0` to `streamText`.

- A refused key, a 429, a 5xx, a request too large, a timeout and a lost network carry their code, streamed or not. All of them read "The assistant couldn't answer" before.
- The SDK's own two retries are off, but for the summary of a compaction. They ran under the chat's: `maxRetries: 0` still made three calls. The waits are now 1 second, then 4, and no longer follow the vendor's `retry-after`. A loop of your own that calls the provider makes one call.
- Without streaming, the error is the vendor's, and no longer the SDK's "No output generated". A vendor that gives up in the middle is a failure, where the half reply was returned as the whole.
- `fullStreamToAparteEvents` names the reason too, after the retries of a `streamText` of your own, and passes on the code of an `AparteError` your middleware throws. An error a vendor sends in the middle of a reply is read, and no longer `[object Object]`.
