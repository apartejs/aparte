---
'@aparte/provider-ai-sdk': patch
'@aparte/provider-openai-compat': patch
'@aparte/provider-scenario': patch
'@aparte/provider-transformers': patch
'@aparte/runner-ag-ui': patch
'@aparte/runner-n8n': patch
---

If your page resolves `@aparte/core` with an import map, copy the lines of [the guide](https://apartejs.dev/guides/upgrading/#an-import-map-gains-a-few-lines) beside it; otherwise there is nothing to change.

These packages take what they need from core's logic, `@aparte/core/logic`, instead of its root, so they load in a worker without the Vite plugin the docs described. The cards take `@aparte/core/icons`, the charts `@aparte/core/drawing` and the React wrapper `@aparte/core/elements`: a line that is missing from the map stops the page. A test configuration that aliases `@aparte/core` with a string should use the regular expression `/^@aparte\/core$/`: a string also matches `@aparte/core/logic`. `@aparte/runner-n8n` still needs a page for its buttons.
