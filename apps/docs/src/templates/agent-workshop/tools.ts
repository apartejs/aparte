/**
 * The agent's five tools: what the model is told about them (`TOOLS`), and what they do to the
 * project (`createToolbox`). app.ts registers them with the client; the tile (`?thumb`) runs
 * the same toolbox directly to reach its frozen state, so both show the same results. Beside
 * them, `update_plan` (`PLAN_TOOL`): the agent's task list, which touches no file.
 *
 * The names are this app's. The library cannot know that `run_command` executes and `search`
 * reads, which is why app.ts sorts them for the approval plugin.
 */
import type { AparteTool, AparteToolResult } from '@aparte/core';
import type { PlanStatus } from '@aparte/plugin-cards/plan';
import { plainOutput, type AparteShellContext } from '@aparte/plugin-terminal';
import { createRun } from './commands';
import type { Hand, Step } from './hand';
import { HOME, type Project } from './project';

export type ToolName = 'read_file' | 'search' | 'write_file' | 'run_command' | 'try_page';

const field = (description: string) => ({ type: 'string', description });

export const TOOLS: (AparteTool & { name: ToolName })[] = [
    {
        name: 'read_file',
        description: 'Read a file of the repository.',
        inputSchema: { type: 'object', properties: { path: field('Path from the repository root.') }, required: ['path'] },
    },
    {
        name: 'search',
        description: 'Search the repository for a string, like grep: every matching line, with its file and line number.',
        inputSchema: {
            type: 'object',
            properties: { query: field('The text to find.'), path: field('A folder to search in. Default: the whole repository.') },
            required: ['query'],
        },
    },
    {
        name: 'write_file',
        description: 'Change a file: replace the exact text `find` with `replace`.',
        inputSchema: {
            type: 'object',
            properties: { path: field('Path from the repository root.'), find: field('The exact text to replace.'), replace: field('What to write instead.') },
            required: ['path', 'find', 'replace'],
        },
    },
    {
        name: 'run_command',
        description: 'Run a shell command at the repository root, such as the test suite (`pnpm test`).',
        inputSchema: { type: 'object', properties: { command: field('The command line.') }, required: ['command'] },
    },
    {
        name: 'try_page',
        description: 'Open the project’s page in your browser, type and click in it as a person would, and read what it shows then. The dev server is started when none runs.',
        inputSchema: {
            type: 'object',
            properties: {
                steps: {
                    type: 'array',
                    description: 'What to do, in order: fill a field, or click a button, each by its name.',
                    items: { type: 'object', properties: { fill: field('The field’s name.'), with: field('The text to type.'), click: field('The button’s name.') } },
                },
            },
            required: ['steps'],
        },
    },
];

type Input = Record<string, unknown>;

/** One step of the agent's task list, as update_plan takes it. */
export interface PlanStep {
    title: string;
    /** The wording while the step runs ("Running the tests"). */
    activeForm: string;
    status: PlanStatus;
}

/**
 * The agent's task list, the way coding agents keep one: the whole list sent again each time a
 * step starts or finishes. @aparte/plugin-cards' plan card draws it from the call's input (app.ts).
 */
export const PLAN_TOOL: AparteTool & { name: 'update_plan' } = {
    name: 'update_plan',
    description: 'Write your task list for the work in progress, or update it: send the whole list each time a step starts or finishes.',
    inputSchema: {
        type: 'object',
        properties: {
            title: field('What the plan is for.'),
            steps: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        title: field('The step, as an instruction.'),
                        activeForm: field('The step while it runs, as an -ing phrase.'),
                        status: { type: 'string', enum: ['pending', 'in-progress', 'done', 'skipped'] },
                    },
                    required: ['title', 'status'],
                },
            },
        },
        required: ['steps'],
    },
};

/** What update_plan returns: where the plan stands, which is all the model needs back. */
export function planReceipt(input: Input): string {
    const steps = Array.isArray(input['steps']) ? (input['steps'] as Partial<PlanStep>[]) : [];
    return `Plan updated: ${steps.filter((step) => step.status === 'done').length} of ${steps.length} done.`;
}

/** What a tool answers: what the model reads, and beside it what the person is shown (the change, the command). */
export type Outcome = Pick<AparteToolResult, 'content' | 'structuredContent' | 'isError'>;

/** What a call writes as it goes, and when it is to stop. */
type Going = Pick<AparteShellContext, 'write' | 'signal'>;

/** What each tool does, given the project it works on. */
export function createToolbox(project: Project, hand: Hand): Record<ToolName, (input: Input, going: Going) => Outcome | Promise<Outcome>> {
    const { files } = project;
    // The agent's commands run in the shell the person types in: what one can do, the other can.
    const run = createRun(project);
    const said = (content: string): Outcome => ({ content });
    /** A tool that could not do it says so: the row reads "Failed", the model reads why and goes on. */
    const failed = (content: string): Outcome => ({ content, isError: true });
    return {
        read_file(input) {
            const path = String(input['path'] ?? '');
            const content = files.get(path);
            if (content === undefined) return failed(`No file at ${path}. The repository has: ${[...files.keys()].join(', ')}.`);
            return said(content);
        },
        search(input) {
            const query = String(input['query'] ?? '');
            const folder = String(input['path'] ?? '').replace(/\/$/, '');
            const hits: string[] = [];
            for (const [path, content] of files) {
                if (folder && !path.startsWith(`${folder}/`)) continue;
                content.split('\n').forEach((line, i) => {
                    if (line.includes(query)) hits.push(`${path}:${i + 1}:${line}`);
                });
            }
            return said(hits.length ? hits.join('\n') : `No matches for "${query}".`);
        },
        write_file(input) {
            const path = String(input['path'] ?? '');
            const change = editOf(input, files);
            if (typeof change === 'string') return failed(change);
            project.write(path, change.after);
            return { content: `Replaced 1 occurrence in ${path}.`, structuredContent: change };
        },
        async run_command(input, { write, signal }) {
            const command = String(input['command'] ?? '').trim();
            let output = '';
            const end = await run(command, { signal, cwd: HOME, write: (text) => { output += text; write(text); } });
            const exitCode = end?.exitCode ?? 0;
            // The model reads what the person sees, without the colours.
            return { content: plainOutput(output), structuredContent: { output, exitCode }, isError: exitCode !== 0 };
        },
        async try_page(input, { signal }) {
            try {
                return said(await hand.use(stepsOf(input), signal));
            } catch (error) {
                return failed(error instanceof Error ? error.message : String(error));
            }
        },
    };
}

/** What `write_file` would do to its file, for the approval as for the edit itself; or why it cannot. */
export function editOf(input: Input, files: Project['files']): { path: string; before: string; after: string } | string {
    const path = String(input['path'] ?? '');
    const find = String(input['find'] ?? '');
    const before = files.get(path);
    if (before === undefined) return `No file at ${path}.`;
    if (!find || !before.includes(find)) return `The text to replace is not in ${path}.`;
    return { path, before, after: before.replace(find, () => String(input['replace'] ?? '')) };
}

/** The steps of a `try_page` call, whatever the model wrote. */
function stepsOf(input: Input): Step[] {
    const all = Array.isArray(input['steps']) ? (input['steps'] as Record<string, unknown>[]) : [];
    return all.flatMap((step): Step[] => {
        if (typeof step?.['click'] === 'string') return [{ click: step['click'] }];
        return typeof step?.['fill'] === 'string' ? [{ fill: step['fill'], with: String(step['with'] ?? '') }] : [];
    });
}

/** The status line while a tool runs. */
export function statusOf(name: ToolName, input: Input): string {
    switch (name) {
        case 'read_file':
            return `Reading ${String(input['path'])}…`;
        case 'search':
            return `Searching for “${String(input['query'])}”…`;
        case 'write_file':
            return `Writing ${String(input['path'])}…`;
        case 'run_command':
            return `Running ${String(input['command'])}…`;
        case 'try_page':
            return 'Trying the page…';
    }
}

/** What the tool row says after the tool's name, so a reader sees what it ran on without opening it. */
export function summaryOf(name: ToolName, input: Input): string {
    switch (name) {
        case 'read_file':
        case 'write_file':
            return String(input['path'] ?? '');
        case 'search':
            return `“${String(input['query'] ?? '')}”${input['path'] ? ` in ${String(input['path'])}` : ''}`;
        case 'run_command':
            return String(input['command'] ?? '');
        case 'try_page':
            return stepsOf(input).flatMap((step) => ('fill' in step ? [`“${step.with}”`] : [])).join(', ');
    }
}
