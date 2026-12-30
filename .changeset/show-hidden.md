---
'@aparte/core': minor
'@aparte/plugin-diff': patch
---

A diff writes out the characters that turn a line around or draw nothing (`\u202E`), and `showHidden` from `@aparte/core` does it for a text you draw yourself. Nothing to change in your code.

An edit waiting for a yes could show another line than the one it was about to write: a comment that was in truth part of a condition. The arguments of the call already said so. If you draw an `approvalPreview`, pass what the model sent through `showHidden`.
