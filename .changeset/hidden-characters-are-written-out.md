---
"@aparte/core": patch
---

An approval question spells out the characters you cannot see: a file named `invoice_\u202Efdp.exe` no longer reads as "invoice_exe.pdf".

A model could put a character that turns the text around, or one that draws nothing, in a call's arguments, its label or its target. The question and the tool's row now show it as `\u202E`, in the arguments as JSON writes it. Emoji, accents and the joiners that Arabic or Indic scripts are written with stay as they are. The tool still receives what the model sent.

Nothing to change in your code.
