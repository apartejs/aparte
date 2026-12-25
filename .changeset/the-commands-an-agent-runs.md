---
'@aparte/plugin-terminal': minor
---

New package: `setupTerminal({ tool: 'run_command' })` shows what a command writes under its tool's line, and `<aparte-terminal for="chat">` lists every command of the conversation beside the chat.

Your app runs the command, in a tool of its own; the plugin shows it, live, with its colours, and there is nothing to type. A command that failed opens by itself, and one that needs a yes asks "Allow this command?". What a command writes is text: no HTML, no link, and a character nobody can see is written out. `plainOutput(output)` gives the model what the person sees.
