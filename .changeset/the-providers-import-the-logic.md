---
'@aparte/provider-ai-sdk': patch
'@aparte/provider-openai-compat': patch
'@aparte/provider-scenario': patch
'@aparte/provider-transformers': patch
'@aparte/runner-ag-ui': patch
'@aparte/runner-n8n': patch
---

If your page resolves `@aparte/core` with an import map, add `@aparte/core/logic` beside it; otherwise there is nothing to change.

These packages take what they need from core's logic instead of its root, so they load in a worker without the Vite plugin the docs described. A test configuration that aliases `@aparte/core` with a string should use the regular expression `/^@aparte\/core$/`: a string also matches `@aparte/core/logic`. `@aparte/runner-n8n` still needs a page for its buttons.
