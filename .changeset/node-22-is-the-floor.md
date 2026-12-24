---
"@aparte/angular": major
"@aparte/core": major
"@aparte/docs-mcp": major
"@aparte/engine": major
"@aparte/locales": major
"@aparte/plugin-a2ui": major
"@aparte/plugin-approval": major
"@aparte/plugin-artifacts": major
"@aparte/plugin-ask-user": major
"@aparte/plugin-cards": major
"@aparte/plugin-chartjs": major
"@aparte/plugin-compaction": major
"@aparte/plugin-diff": major
"@aparte/plugin-echarts": major
"@aparte/plugin-katex": major
"@aparte/plugin-marked": major
"@aparte/plugin-mermaid": major
"@aparte/plugin-model-selector": major
"@aparte/plugin-shiki": major
"@aparte/plugin-storage-idb": major
"@aparte/plugin-streaming-markdown": major
"@aparte/plugin-subagents": major
"@aparte/plugin-titler": major
"@aparte/plugin-triggers": major
"@aparte/provider-ai-sdk": major
"@aparte/provider-openai-compat": major
"@aparte/provider-scenario": major
"@aparte/provider-transformers": major
"@aparte/react": major
"@aparte/runner-ag-ui": major
"@aparte/runner-n8n": major
"@aparte/svelte": major
"@aparte/vue": major
---

Node 22 is the lowest version now, on a server and in your tests. It was Node 18.

Nothing to change on Node 22 or later. A server loop on Node 18 had to hand `createAparteAgentHandler` its Web Crypto: Node has one of its own now, and the `crypto` option can go.
