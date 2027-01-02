---
'@aparte/provider-openai-compat': patch
---

A longest reply (`maxTokens`), which compaction sets, now works with OpenAI's reasoning models.

OpenAI has deprecated `max_tokens`, and those models refuse it: the `OPENAI` preset sends `max_completion_tokens`. Any other server is sent `max_tokens`, as before; `maxTokensField` chooses for a server of yours.
