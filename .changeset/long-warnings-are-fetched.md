---
'@aparte/core': minor
---

A chat downloads about 2 KB less; a test that reads one of core's warnings now waits for it.

The words of core's long warnings moved to a file of their own, `dist/later/words.js`, which the browser fetches when there is a warning to show. A chat that is set up right never asks for it. The words are the same, in development and in production, and a warning whose file cannot be loaded shows its number and what it named. Errors are still written at once.
