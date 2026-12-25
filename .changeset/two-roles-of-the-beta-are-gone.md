---
'@aparte/provider-openai-compat': major
---

A message whose role is `tool_call` or `tool_result` is no longer skipped with a warning. Write a tool turn as `{ role: 'assistant', content, toolCalls }`, then one `{ role: 'tool', content, toolCallId, toolName }` for each call.

The two roles left the types in the beta, and the warning said it would follow. Sent now, they reach the server, which refuses the request.
