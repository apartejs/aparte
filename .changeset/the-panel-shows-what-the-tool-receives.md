---
"@aparte/core": patch
---

The approval question shows a call's arguments whatever their shape; they could be left out, and you were asked "Allow run_command?" with nothing under it.

Arguments nested a few thousand levels deep, or that are a bare string, a number or `false`, were shown as no arguments at all, in the question and in the tool's row, and the tool received them once you approved. They are now written out: on one line when they are nested too deep for the usual layout. A question with nothing under it means the call has no arguments, or that your own `formatInput` returned `''`.

Nothing to change in your code. A `formatInput` that returns only spaces now shows the JSON, and it is no longer called for arguments that are a list.
