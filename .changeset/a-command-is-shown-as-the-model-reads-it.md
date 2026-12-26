---
'@aparte/plugin-terminal': patch
---

A command is shown whole: both `command` and `cmd` when they differ, and all of a JSON it printed. If your tool answers with a JSON of its own fields beside `stdout` and `exitCode`, read it with a `map`.

- The line showed `command` alone, even for a tool that reads `cmd`: the person read one command while another ran. An empty `command` no longer hides `cmd` either.
- A result such as `{"stdout":"All tests pass.","exitCode":0,"note":"…"}` showed `stdout` alone, while the model read the note too. A result made of `output`, `stdout`, `stderr` and `exitCode` (or `exit_code`) and nothing more is still drawn as a command's, and a `structuredContent` is read as before.
