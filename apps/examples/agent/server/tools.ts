/**
 * What the agent can do on this machine: read a file, write one, run a command, in one folder. The
 * last two ask a person first (`needsApproval`), every time.
 *
 * The folder holds the files alone. A command can reach everything its user can: the person who says
 * yes is the only fence around it. To let an agent run without asking, put it in a container.
 */
import { spawn } from 'node:child_process';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { plainOutput } from '@aparte/plugin-terminal';
import type { AparteAgentTool, AparteToolResult } from '@aparte/core';

/** What the model reads of a command, at most: its end, where a failure is said. */
const READ_BY_THE_MODEL = 8_000;
/** What is kept of it, for the person. */
const KEPT = 100_000;
/** Never handed to a command: it has no use for them, and could print them. */
const OURS = ['MODEL_API_KEY', 'OPENAI_API_KEY', 'AGENT_SECRET'];

const windows = process.platform === 'win32';

/** Where `path` leads in `folder`, or an error when that is outside of it, by its name or by a link on the way. */
async function inside(folder: string, path: string): Promise<string> {
    const root = await realpath(folder);
    const holds = (at: string): boolean => {
        const from = relative(root, at);
        return !isAbsolute(from) && from !== '..' && !from.startsWith(`..${sep}`);
    };
    const asked = resolve(root, path);
    const outside = new Error(`${path} is outside of the folder this agent works in.`);
    // By its name first: a path that names another disk, or another machine, is never looked at.
    if (!holds(asked)) throw outside;
    let at = root;
    for (const step of relative(root, asked).split(sep).filter(Boolean)) {
        at = join(at, step);
        const link = await lstat(at).catch(() => undefined);
        if (!link) break; // nothing there yet, so no link further on
        // A link that leads to nothing is refused too: a file written through it would be made there.
        at = await realpath(at).catch(() => { throw outside; });
        if (!holds(at)) throw outside;
    }
    return asked;
}

/** Run `command` in a shell, and hand over what it writes as it comes. */
function run(command: string, { cwd, signal, onText }: { cwd: string; signal?: AbortSignal; onText(text: string): void }): Promise<{ output: string; exitCode: number }> {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !OURS.includes(name.toUpperCase())));
    return new Promise((done, fail) => {
        // `detached`: a group of its own, so that stopping it stops what it started.
        const child = spawn(command, { cwd, env: { ...env, FORCE_COLOR: '1' }, shell: true, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] });
        const stop = (): void => {
            if (child.pid === undefined) return;
            if (windows) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
            else try { process.kill(-child.pid, 'SIGTERM'); } catch { /* it has just ended */ }
        };
        let output = '';
        const say = (text: string): void => { output = (output + text).slice(-KEPT); onText(text); };
        child.stdout.setEncoding('utf8').on('data', say);
        child.stderr.setEncoding('utf8').on('data', say);
        const end = (code: number | null): void => {
            signal?.removeEventListener('abort', stop);
            // What it left running behind it may hold these: nothing more of it is read.
            child.stdout.destroy();
            child.stderr.destroy();
            done({ output, exitCode: code ?? 1 });
        };
        child.on('error', fail);
        child.on('close', end);
        // It has ended, and its last words come at once: past that, somebody else holds its output.
        child.on('exit', (code) => setTimeout(() => end(code), 1000));
        if (signal?.aborted) stop();
        else signal?.addEventListener('abort', stop, { once: true });
    });
}

const text = (description: string) => ({ type: 'string', description });

/** The agent's tools, on `folder`. */
export function agentTools(folder: string): AparteAgentTool[] {
    /** A tool that could not do it says why: the model reads it, and goes on. */
    const answer = (work: (input: Record<string, unknown>, signal: AbortSignal | undefined, write: (text: string) => void) => Promise<Omit<AparteToolResult, 'toolCallId'>>): AparteAgentTool['handler'] =>
        async (call, signal, context) => {
            try {
                return { toolCallId: call.id, ...await work(call.input, signal, (said) => context?.run?.output(said)) };
            } catch (error) {
                return { toolCallId: call.id, content: (error as Error).message, isError: true };
            }
        };
    return [
        {
            tool: {
                name: 'read_file', description: 'Read a file of the folder.', parallel: true,
                inputSchema: { type: 'object', properties: { path: text('Path from the folder.') }, required: ['path'] },
            },
            handler: answer(async ({ path }) => ({ content: await readFile(await inside(folder, String(path)), 'utf8') })),
        },
        {
            tool: {
                name: 'write_file', description: 'Write a file of the folder, whole: the new content takes the place of the old one.', needsApproval: true,
                inputSchema: { type: 'object', properties: { path: text('Path from the folder.'), content: text('The whole new content.') }, required: ['path', 'content'] },
            },
            handler: answer(async ({ path, content }) => {
                const file = await inside(folder, String(path));
                const before = await readFile(file, 'utf8').catch(() => null);
                await mkdir(dirname(file), { recursive: true });
                await writeFile(file, String(content));
                // The model needs to know it is done; the person sees the change (`setupDiff`).
                return { content: `Wrote ${String(path)}.`, structuredContent: { path: String(path), before, after: String(content) } };
            }),
        },
        {
            tool: {
                name: 'run_command', description: `Run a command in the folder, in a ${windows ? 'cmd.exe' : 'sh'} shell. Nobody can type in it: use the options that ask nothing.`, needsApproval: true,
                inputSchema: { type: 'object', properties: { command: text('The command line.') }, required: ['command'] },
            },
            handler: answer(async ({ command }, signal, write) => {
                const { output, exitCode } = await run(String(command), { cwd: folder, signal, onText: write });
                // The model reads what the person sees: no colour, and nothing a command would hide from them.
                return { content: `exit ${exitCode}\n${plainOutput(output).slice(-READ_BY_THE_MODEL)}`, structuredContent: { output, exitCode }, isError: exitCode !== 0 };
            }),
        },
    ];
}
