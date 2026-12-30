---
'@aparte/core': minor
'@aparte/plugin-diff': patch
---

A diff writes out the characters that turn a line around or draw nothing (`\u202E`), and `showHidden` from `@aparte/core` does it for a text you draw yourself. If your tool's input holds both `before` and `old_string` (or `after` and `new_string`, `path` and `file_path`), give `setupDiff` a `preview`: it draws none by itself any more.

An edit waiting for a yes could show another line than the one it was about to write: a comment that was in truth part of a condition. The arguments of the call already said so. And a model that sent both names could have a harmless edit drawn beside the real one. If you draw an `approvalPreview`, pass what the model sent through `showHidden`.

In a text of the app's around what the model sent, an isolate that a hidden mark turns around is written out too, wherever the mark is in it.
