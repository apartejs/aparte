---
'@aparte/plugin-terminal': minor
---

**New element `<aparte-shell>`: a terminal the person types in.**

Set `run(line, { write, signal, cwd })`: your app runs the command, writes as it goes, and returns `{ exitCode, cwd }`. History, Ctrl C, Ctrl L, colours, and a Run again under a command that failed. `aparte-shell-link` hands you the addresses a command prints.

- `<aparte-terminal>` has a `reveal(toolCallId)`: it scrolls to one of the agent's commands.
