---
'@aparte/runner-ag-ui': patch
'@aparte/runner-n8n': patch
'@aparte/provider-ai-sdk': patch
---

A lost network now reads as a lost connection, and no longer as "The assistant couldn't answer". No code changes.

- `@aparte/runner-ag-ui` and `@aparte/runner-n8n` under `expo/fetch`, on a phone, before the answer or in the middle of it; and a reply cut in the middle in Firefox.
- `@aparte/runner-n8n`: `loadN8nHistory` cut while it reads is the network too, where it said that n8n's answer was not JSON.
- `@aparte/provider-ai-sdk` in a browser and on a phone, for a streamed reply. The chat then makes the call again, as it does for the other providers. In Node, the AI SDK has already tried three times: that failure is left as it was.
