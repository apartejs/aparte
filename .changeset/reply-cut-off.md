---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/provider-openai-compat': patch
'@aparte/provider-transformers': patch
---

A reply being written is now saved while it streams and reloads marked "interrupted"; a cut stream behind createAparteChatHandler or openai-compat now shows a network error instead of looking finished.

**Nothing to change in your code.** To turn the saving off: `new AparteConversationManager(adapter, { saveWhileStreaming: false })`.

- **The reply in progress is saved.** With a conversation manager, the controller saves a reply being written every 5 seconds (`saveWhileStreaming`, in ms; a write that changes nothing is skipped) and when the page is hidden or closes. A reload brings it back as it stood, under the note "This reply was interrupted." (`responseInterrupted`, in the nine locales). A tool call still running at that moment is closed in the saved copy with words that say it may have run; a reply paused on an approval is saved with its pause, unmarked, and resumes as before.
- **A saved conversation no longer reloads as still streaming.** Every save of a reply mid-stream (a switch, an unmount) kept `isStreaming: true`, so the conversation came back busy, with Retry and Edit off and the next reply's segments refused.
- **A cut is not an end.** `parseAparteEventStream` reports a read that fails as `NET_ERROR` (it was an unknown error). A server can send `Aparte-Stream-End: done` (`APARTE_STREAM_END_HEADER`) to say its stream always ends with a `done` line; `AparteBackendTransport` then reads a close without one as a cut. `createAparteChatHandler` sends that header, exposes it to a cross-origin page, and ends with `done` every stream its adapter finished. A backend that sends no header is read as before.
- **openai-compat** reports a connection closed with neither `[DONE]` nor a `finish_reason` as `NET_ERROR`, directly and behind the handler; it used to end the reply there, so half an answer looked whole.
- **transformers** closes a reply its built-in runner stopped at the token ceiling (`maxTokens`, else 8192) with `finishReason: 'length'`, so the bubble shows the cut-off note; a stop at the model's window is not counted.
