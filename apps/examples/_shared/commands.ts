/**
 * Commands an agent runs, on screen: `@aparte/plugin-terminal` on the scripted model.
 *
 * The scripted model checks the project with three commands, through `bash`, a tool of the site's.
 * Nothing runs for real: the tool writes canned lines as a command would, one after the other, with
 * `context.run.output`, and the last command fails, which the model reads and answers. The plugin
 * draws each under its line; `?terminal` adds a pane with every command of the conversation.
 *
 * `?terminal=hold`: the build stops half way until the page hears `example-command-go`, for the
 * browser suite, which looks at a command while it runs.
 */
import { aparteGlobalConfig } from '@aparte/core';
import { setupTerminal, type AparteTerminal } from '@aparte/plugin-terminal';
import type { Scenario } from '@aparte/provider-scenario';

/** What the path is asked with: the browser suite's prompt. */
export const COMMANDS_PROMPT = 'Check the project from the terminal.';

export const COMMAND_SCENARIOS: Record<string, Scenario> = {
    checkProject: {
        when: /\bfrom the terminal\b/i,
        turn: [
            { text: 'Three commands will tell: the linter, the build, then the tests.' },
            { tool: 'bash', input: { command: 'pnpm lint' } },
            { tool: 'bash', input: { command: 'pnpm build', cwd: '~/spanwise' } },
            { tool: 'bash', input: { command: 'pnpm test' } },
        ],
    },
    checkedProject: { after: 'bash', turn: 'The linter and the build are clean. One test fails: `1.5h` is read as an hour.' },
};

const ESC = '\u001b[';
/** The canned output of each command, and how it ends. */
const RUNS: Record<string, { lines: string[]; exitCode: number }> = {
    'pnpm lint': { lines: ['$ eslint .', `${ESC}32m✓${ESC}39m 24 files, no problem`], exitCode: 0 },
    'pnpm build': {
        lines: [
            `${ESC}36mvite v6.4.3 ${ESC}32mbuilding for production...${ESC}39m`,
            ...Array.from({ length: 60 }, (_, i) => `transforming ${ESC}2msrc/unit-${i + 1}.ts${ESC}22m`),
            `${ESC}32m✓${ESC}39m built in 1.24s`,
        ],
        exitCode: 0,
    },
    'pnpm test': {
        lines: [
            ` ${ESC}32m✓${ESC}39m src/format.test.ts ${ESC}2m(6 tests)${ESC}22m`,
            ` ${ESC}31m❯${ESC}39m src/parse.test.ts ${ESC}2m(5 tests |${ESC}22m ${ESC}31m1 failed${ESC}39m${ESC}2m)${ESC}22m`,
            `${ESC}30;41m FAIL ${ESC}0m parse > reads decimal hours`,
            `${ESC}31mAssertionError: expected 60 to be 90${ESC}39m`,
        ],
        exitCode: 1,
    },
};

/** Resolves when the page says so (the browser suite), or when the call is stopped. */
const go = (signal: AbortSignal | undefined): Promise<void> => new Promise((resolve) => {
    document.addEventListener('example-command-go', () => resolve(), { once: true });
    signal?.addEventListener('abort', () => resolve(), { once: true });
});

/** The command tool, its output under its line, and with `?terminal` every command in a pane beside the chat. */
export function setupCommands(): void {
    const asked = new URLSearchParams(location.search).get('terminal');
    aparteGlobalConfig.registerTool(
        {
            name: 'bash',
            description: 'Run a command in the project.',
            inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'] },
        },
        async (call, signal, context) => {
            const { lines, exitCode } = RUNS[String(call.input['command'])] ?? { lines: ['bash: not a command of this example'], exitCode: 127 };
            for (const [i, line] of lines.entries()) {
                if (asked === 'hold' && lines.length > 40 && i === 40) await go(signal);
                if (signal?.aborted) break;
                context?.run?.output(`${line}\n`);
                await new Promise((resolve) => { setTimeout(resolve, 8); });
            }
            const output = lines.join('\n');
            // A command that failed is an answer the model reads, and the row says it failed.
            return { toolCallId: call.id, content: output, structuredContent: { output, exitCode }, ...(exitCode ? { isError: true } : {}) };
        },
    );
    setupTerminal({ tool: 'bash' });
    if (asked === null) return;
    const pane = document.createElement('aside');
    pane.className = 'site-terminal-pane';
    const terminal = document.createElement('aparte-terminal') as AparteTerminal;
    // The page's body as the chat: the one element every framework leaves in place.
    terminal.chat = document.body;
    pane.append(terminal);
    document.body.append(pane);
}
