---
"@aparte/plugin-triggers": patch
---

A row of the "/" list that opens another list no longer carries `aria-expanded`, which ARIA does not allow on an option. Change nothing, unless your CSS or a test reads that attribute on a row: read `[aria-selected="true"]`, which is on the same row while its list is open.

An accessibility checker reported it as critical. The row still says that it opens a list (`aria-haspopup`), and the message box still names the list the keyboard is in.

A row tapped with a finger is now the chosen one while its list is open, and the arrow back leads to it: the first row stayed lit.
