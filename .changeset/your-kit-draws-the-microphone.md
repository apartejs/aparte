---
'@aparte/plugin-speech': major
---

A test or a stylesheet that reaches inside the microphone button needs a change; an app does not.

Your kit draws the button, like the others of the composer. `.aparte-dictation-button` is now the box around it, and the bars are its icon: colour them with `.aparte-dictation-bars { color: … }`. While a voice is measured, `data-level` is on `<aparte-dictation>`, no longer on the bars.
