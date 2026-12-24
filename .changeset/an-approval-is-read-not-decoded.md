---
'@aparte/core': minor
'@aparte/plugin-ask-user': minor
---

An approval now writes a tool's arguments one to a line, a command as code and the rest as text. To give them your own words, return an object from `registerToolInputFormatter` (or `formatInput`): `({ from, to }) => ({ From: from, To: to })`.

A formatter that returns a string is shown as before. The request also carries these lines in `detailLines`, beside `details`, which stays the text it was: a presenter of your own has nothing to change.

The question, what it is about and the answers start on one edge. Two answers are drawn like three, side by side when they are short, and 44px high under a finger. An answer already given is a quiet line of the reply, with no tint and no bar, and does not play its entrance again when an old conversation is opened.
