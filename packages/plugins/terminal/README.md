# @aparte/plugin-terminal

The commands an agent runs, on screen, for [aparté](https://github.com/apartejs/aparte): what each one writes under
its tool's line, as it writes it, and every command of a conversation in a pane beside the chat.

It shows, and runs nothing: your app runs the command, in a tool of its own. For the person's own commands there is
`<aparte-shell>`, a terminal to type in, whose lines your app runs too.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/terminal-dark.png"><img src="https://apartejs.dev/shots/2/terminal.png" alt="Three commands an agent ran, one failed and one still running, each with its output, in an aparté chat" width="520"></picture>

```bash
npm install @aparte/plugin-terminal @aparte/core
```

## Under the tool's line

```ts
import { setupTerminal } from '@aparte/plugin-terminal';

const stop = setupTerminal({ tool: 'run_command' });
```

The row keeps everything aparté gives it: its name, its states, the words you gave the tool. Behind its line are the
command and what it wrote, closed until the reader opens it, and opened by itself when the command failed. It follows
the end as the command writes, until the reader scrolls up. Copy takes what it wrote, without its colours. A tool that
needs a yes asks "Allow this command?", with the command under the question.

What it shows is what your tool writes with `context.run.output(text)`, then its answer:

```ts
import { aparteGlobalConfig } from '@aparte/core';
import { plainOutput } from '@aparte/plugin-terminal';

/** Yours: a sandbox, a container, a call to your server. */
declare function run(command: string, options: { signal: AbortSignal; onText(text: string): void }): Promise<{ output: string; exitCode: number }>;

aparteGlobalConfig.registerTool(
  {
    name: 'run_command',
    description: 'Run a command in the project.',
    inputSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
  },
  async (call, signal, context) => {
    const { output, exitCode } = await run(String(call.input['command']), { signal, onText: (text) => context?.run?.output(text) });
    return { toolCallId: call.id, content: plainOutput(output), structuredContent: { output, exitCode }, isError: exitCode !== 0 };
  },
);
```

`plainOutput(output)` is what a command wrote as a person reads it here: no colours, its lines written over once
written over, and nothing it would hide from them. Give that to the model.

`TerminalSetupOptions`:

- `tool`: the tool that runs a command: a name, a pattern, or a list;
- `map`: reads the command from the call (`CommandMap`), and returns an `AparteCommandRun`: `{ command, output, cwd?, exitCode? }`,
  or `null` for a call that ran none. Left out: `command` or `cmd` in the input, then the words of `args`, with `cwd`; `output`, or `stdout` and
  `stderr`, and `exitCode` in the structured result, or in a result that is their JSON and nothing more; else the result as text;
- `open`: `true` opens every command, `false` none.

The config comes second, the page's by default. The call returns the function that takes it off. What you say of the
tool with `registerToolDisplay` wins, whichever comes first.

## Every command, in a pane

```html
<aparte-split>
  <aparte-chat id="chat"></aparte-chat>
  <aparte-terminal for="chat"></aparte-terminal>
</aparte-split>
```

`import '@aparte/core/all'` defines the split.

`<aparte-terminal>` (`AparteTerminal`) lists the commands of the conversation the chat shows, in order: those of the
tools `setupTerminal` names, and those of its sub-agents, under their name. It is live, it comes back with a saved
conversation, and another conversation opened in the chat fills it with its own. Name the chat with `for`, or set `chat`
(`AparteTerminalSource`): an element, or anything with `getMessages()`. `terminalElement` is its spec, for React, Vue
and Svelte.

## A terminal to type in

```html
<aparte-shell cwd="~/app"></aparte-shell>
```

```ts
import '@aparte/plugin-terminal';

/** Yours: sends the line to a real shell, and hands over what it writes. */
declare function send(line: string, options: { cwd: string; signal: AbortSignal; onText(text: string): void }): Promise<number>;

const shell = document.querySelector('aparte-shell')!;
shell.run = async (line, { write, signal, cwd }) => ({ exitCode: await send(line, { cwd, signal, onText: write }) });
```

`<aparte-shell>` (`AparteShell`) is a prompt, what each command writes, and the prompt again. `run` (`AparteShellRun`)
takes the line and what it needs (`AparteShellContext`), and says how it ended (`AparteShellEnd`): `exitCode`, and `cwd`
when the shell has moved. The arrows go through the lines typed before, Ctrl C stops the command, Ctrl L empties the
screen. An address a command writes is a link: `aparte-shell-link` (`AparteShellLinkDetail`) comes first, and
`preventDefault()` keeps it for you. `shellElement` is its spec, for React, Vue and Svelte.

Documentation: [apartejs.dev/components/shell](https://apartejs.dev/components/shell/).

## What a command writes is text

Colours (16, 256 and 24 bits), bold, dim, italic, underline and strike become classes; a carriage return writes over its
line. Everything else a terminal understands is dropped: links, titles, moves of the cursor. One longer than a line is
shown. No HTML is ever read, and a character nobody can see, or one that turns the text around, is written out
(`\u202E`).

Every colour becomes the nearest of eight, taken from your theme, so it reads on a light page and on a dark one. Ten
variables change them: `--aparte-terminal-bg`, `--aparte-terminal-ink`, and `--aparte-terminal-black`, `-red`, `-green`,
`-yellow`, `-blue`, `-magenta`, `-cyan` and `-white`. The last 5,000 lines are kept on screen, with how many came before.

Its words are in English and in the nine languages of `@aparte/locales`, and follow the chat's; change one with
`extendLocale({ terminalNoOutput: 'Nothing to show' })`.

Documentation: [apartejs.dev/components/terminal](https://apartejs.dev/components/terminal/).

## License

MIT
