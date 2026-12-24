---
"@aparte/core": patch
---

An approval question spells out the characters you cannot see: a file named `invoice_\u202Efdp.exe` no longer reads as "invoice_exe.pdf".

A model could put a character that turns the text around, or one that draws nothing, in a call's arguments, its name or its target. The question, its options and the tool's row now show it as `\u202E`, in the arguments as JSON writes it. What a reader sees the work of stays as it is: emoji, accents, the joiners that Persian or Hindi are written with, a direction mark beside an Arabic or Hebrew letter, and the marks a date or an amount formatted by your app holds. The tool still receives what the model sent.

Nothing to change in your code.
