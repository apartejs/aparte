---
'@aparte/plugin-terminal': patch
---

The line of a command shows its arguments: `{ command: 'git', args: ['push', '--force'] }` reads `git push --force`. Nothing to change in your code.

It showed `git` alone. `cmd` with `args` reads the same way, and `argv` or `command_line` alone is a whole command. A word that holds a space, a quote or a sign of the shell is in quotes. When the call leaves a doubt, each field is shown by its name: an `args` that is no list, or an `arguments`, a `script`, a `commands` or a `stdin` beside the command. With a `map` of your own, nothing changes.
