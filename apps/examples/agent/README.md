# An agent on your machine

A coding agent in about 250 lines: it reads a folder, writes its files and runs its commands, and
asks you before the last two. The loop runs in a small Node server next to its tools, and
[aparté](https://apartejs.dev) draws it: each command as it writes, each change as a diff, and the
question before them.

```bash
pnpm install
pnpm --filter @aparte-workspace/example-agent dev   # http://127.0.0.1:5190
```

It runs with **no key**: a script plays the model, and the command it asks for is a real one. To put
a real model in its place, name any server that speaks Chat Completions:

```bash
MODEL_BASE_URL=http://localhost:11434/v1 MODEL=gpt-oss:20b AGENT_FOLDER=~/code/my-project pnpm dev
```

| Variable | What it is |
| --- | --- |
| `MODEL_BASE_URL`, `MODEL`, `MODEL_API_KEY` | the model: Ollama, OpenAI, Mistral, Groq, OpenRouter… |
| `AGENT_FOLDER` | the folder it works in; `playground/` by default |
| `AGENT_SECRET` | signs what waits for your yes, 32 characters or more; a new one at each start by default |

## What keeps it safe, and what does not

- **It listens on this machine alone** (`127.0.0.1`), and refuses the pages of other sites open in your
  browser. Do not open it to a network: whoever reaches it can ask for a command.
- **You say yes to each write and to each command**, and read it first. Nothing runs before.
- **Files stay in the folder**, links followed. **Commands do not**: one that you allow can reach
  everything you can. To let an agent run without asking, put it in a container.
- **Stop kills a command and what it started.** What it left on its own in the background (`start /b`,
  `setsid`) goes on: close it yourself.
- The model's key is never given to a command.

## What is where

| File | What it is |
| --- | --- |
| `server/tools.ts` | the three tools, the part to make yours |
| `server/endpoint.ts` | the loop and its instructions: `createAparteAgentHandler` |
| `server/model.ts` | which model, from the environment, or the script |
| `src/main.ts` | the page: how each tool shows, and the client |
| `vite.config.ts` | mounts the endpoint at `/agent` |

`server/__tests__/tools.test.ts` runs the tools on a real folder. The guide that explains each piece:
[Build an agent](https://apartejs.dev/guides/build-an-agent/).
