/**
 * The route the page talks to: the loop, next to the tools. `vite.config.ts` mounts it at `/agent`.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAparteAgentHandler } from '@aparte/core';
import { modelFromEnv } from './model.js';
import { agentTools } from './tools.js';

/** Where the agent works: `AGENT_FOLDER`, else a folder of the example's own. */
const folder = resolve(process.env.AGENT_FOLDER ?? 'playground');
mkdirSync(folder, { recursive: true });
const { provider, model, key } = modelFromEnv(process.env);

/** The page's own addresses (vite.config.ts). */
const PAGES = ['http://127.0.0.1:5190', 'http://localhost:5190'];

const INSTRUCTIONS = `You are a coding agent working in the folder ${folder}, on ${process.platform}.
Read before you write. Run the project's own checks after a change, and read what they say.
A person is asked before each write and each command: one command at a time, and say in a sentence what it is for.
When you are done, say what changed and what you did not check.`;

export const handle = createAparteAgentHandler({
    providers: { [provider.id]: provider },
    defaultModel: model,
    resolveKey: () => key,
    // Only this machine reaches the server (vite.config.ts), and a browser says which page asks: another
    // site open beside this one is refused. On a real server, check who is calling.
    authorize: (request) => PAGES.includes(request.headers.get('origin') ?? ''),
    allowedOrigins: PAGES,
    // Signs what waits for a yes. A new one at each start: a question asked before it is asked again.
    secret: process.env.AGENT_SECRET ?? randomBytes(32).toString('hex'),
    tools: agentTools(folder),
    // Written here and not in the page: what the page sends is what anyone could send.
    prepareRequest: (request) => ({ ...request, messages: [{ role: 'system', content: INSTRUCTIONS }, ...request.messages.filter((message) => message.role !== 'system')] }),
    // A coding agent takes many steps.
    maxTurns: 100,
    // And some of them are long: a build, a whole test suite.
    toolTimeoutMs: 30 * 60_000,
});
