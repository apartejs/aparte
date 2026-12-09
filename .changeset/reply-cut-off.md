---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/provider-openai-compat': patch
'@aparte/provider-transformers': patch
---

A reply being written is now saved while it streams and reloads marked "interrupted"; a cut stream behind createAparteChatHandler or openai-compat now shows a network error instead of looking finished.

**Nothing to change in your code.** To turn the saving off: `new AparteConversationManager(adapter, { saveWhileStreaming: false })`.

- **The reply in progress is saved.** With a conversation manager, the controller saves a reply being written every 5 seconds (`saveWhileStreaming`, in ms; a write that changes nothing is skipped) and when the page is hidden or closes; a switch to another conversation mid-reply saves it the same way. A reload brings it back as it stood, under the note "This reply was interrupted." (`responseInterrupted`, in the nine locales). A tool call still running at that moment is closed in the saved copy with `abortCause: 'page'` (a new value): its row says so (`toolPageClosed`), and the model reads that it may have run. A call waiting for an approval or for its turn did not run and is saved as stopped; a reply paused on an approval by a server is saved with its pause, unmarked, and resumes as before.
- **A conversation's writes reach the adapter one at a time, in order.** A store that answers out of order (a server behind HTTP) kept whichever save landed last, so a save made mid-reply could replace the finished reply, and a deletion could be undone by a save still on its way.
- **A saved conversation no longer reloads as still streaming.** Every save of a reply mid-stream (a switch, an unmount) kept `isStreaming: true`, so the conversation came back busy, with Retry and Edit off and the next reply's segments refused.
- **A cut is not an end.** `parseAparteEventStream` reports a read that fails as `NET_ERROR` (it was an unknown error). A server can send `Aparte-Stream-End: done` (`APARTE_STREAM_END_HEADER`) to say its stream always ends with a `done` line; `AparteBackendTransport` then reads a close without one as a cut. `createAparteChatHandler` sends that header, exposes it to a cross-origin page, and ends with `done` every stream its adapter finished. A backend that sends no header is read as before.
- **openai-compat** reports a connection closed with neither `[DONE]` nor a `finish_reason` as `NET_ERROR`, directly and behind the handler; it used to end the reply there, so half an answer looked whole.
- **transformers** closes a reply its built-in runner stopped at the token ceiling (`maxTokens`, else 8192) with `finishReason: 'length'`, so the bubble shows the cut-off note; a stop at the model's window is not counted.
