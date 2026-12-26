---
'@aparte/plugin-terminal': patch
---

The line of a command shows both `command` and `cmd` when a call has the two and they differ. Nothing to change in your code.

It showed `command` alone, even for a tool that reads `cmd`: the person read one command while another ran. An empty `command` no longer hides `cmd` either. With a `map` of your own, nothing changes: you say what runs.
