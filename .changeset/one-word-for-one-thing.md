---
'@aparte/core': major
'@aparte/locales': major
'@aparte/plugin-model-selector': major
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

The chat says "reply" and "Retry" everywhere, and writes "…" and "’". Change a test that looks for "Good response", "Answer again", "Regenerate with…" or "Type a message..."; an app that wrote its own words keeps them.

The reasoning picker now has the word the chat uses for the model's thinking, in the six languages that had two (Réflexion in French). No key changes its name. The [upgrade guide](https://apartejs.dev/guides/upgrading/#one-word-for-one-thing) lists the texts.
