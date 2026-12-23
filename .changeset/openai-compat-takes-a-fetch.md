---
'@aparte/provider-openai-compat': minor
---

`createOpenAICompatProvider` takes a `fetch`, for the model list and a local server's window.

The chat requests are the transport's, which takes the same option. The global `fetch` stays the default. The OpenRouter preset also loads where there is a `window` and no `location`.
