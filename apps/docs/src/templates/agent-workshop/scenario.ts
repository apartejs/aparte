/**
 * What the Agent workshop's scripted model does. Everything else on the page is the real library
 * and the real loop: the client offers the tools, asks for approval, runs the handlers and hands
 * the results back. Only the model is a script, so the agent works without a key and the same way
 * every time.
 *
 * A turn after a tool result follows that tool (`after`). `route` handles the turns that depend on
 * what the result SAID, which `after` cannot see: a refusal, a failing test run, a read made to
 * explain rather than to fix.
 */
import { contentToText, type AparteChatRequest } from '@aparte/core';
import type { PlanStatus } from '@aparte/plugin-cards/plan';
import type { Scenario, ScenarioStep, ScenarioSubagent, ScenarioTurn } from '@aparte/provider-scenario';
import { PLAN_TOOL, type PlanStep, type ToolName } from './tools';
import { REVIEW_HEADING } from './changes';

/** What the landing's showcase types, and the first suggestion. */
export const PLAY_QUESTION = 'Issue #42: the timesheet reads 1.5h as 60 minutes instead of 90. Find the cause and fix it.';

/** The starters under the empty chat: each one is a scripted path below. */
export const SUGGESTIONS = [
    { label: 'Fix issue #42', prompt: PLAY_QUESTION },
    { label: 'Explain the parser', prompt: "How does parse() read '1h 30m'? Walk me through it." },
    { label: 'Run the tests', prompt: 'Run the whole test suite.' },
    { label: 'Investigate with sub-agents', prompt: 'Split issue #42 between sub-agents: one reads the parser, one finds its callers, one runs the tests. Then fix it.' },
];

const FIX = /#42|1\.5h|decimal|\bfix\b/i;
const EXPLAIN = /how does|explain|walk me/i;
const APPLY = /apply it|go ahead/i;
const DELEGATE = /sub-?agents?\b/i;

const FIX_EDIT = { path: 'src/parse.js', find: 'parseInt(amount, 10)', replace: 'Number(amount)' };
const PARSER_TESTS = 'pnpm test tests/parse.test.js';

/** The pull request the agent writes once the page reads right: a document, opened beside the chat. */
const PULL_REQUEST = `# Keep the fraction of a decimal amount

Closes #42.

\`parse('1.5h')\` returned one hour: the amount went through \`parseInt\`, which stops at the decimal point. It goes through \`Number\` now, and the pattern already let decimals in.

## What changed

- \`src/parse.js\`: one line.

## How it was checked

- \`${PARSER_TESTS}\`: 6 passed, *reads decimal amounts* among them.
- On the page: \`1.5h\` typed in the timesheet reads 90 min.
`;

/**
 * The answer to a review sent from Changes (views.ts writes it, one line per comment): a
 * word on each comment, in the order they came. Written when the review arrives (`route`), since
 * what it says depends on what the reader wrote.
 */
const REVIEW: Scenario = { turn: '' };

function answerOne(comment: string): string {
    if (/parseFloat/i.test(comment)) return '`parseFloat` would read `1.5h` too, stopping at the `h`. `Number` takes the amount the pattern captured, which is only digits and one dot, so the two read the same here and `Number` says what is meant.';
    if (/\btests?\b/i.test(comment)) return "Agreed: I will add *reads a decimal minute* to `tests/parse.test.js`, with `parse('0.5m')` as 30 000 ms, before the pull request.";
    if (/\?\s*$/.test(comment)) return 'It is the one place the fraction was lost: no other code in `src/` reads the amount, so the change stays on this line.';
    return 'Noted. I will take it into account before I open the pull request.';
}

function answerReview(text: string): ScenarioTurn {
    const answers = text.split('\n').filter((line) => line.startsWith('- ')).map((line) => {
        const at = line.lastIndexOf(' — ');
        const where = (at > 0 ? line.slice(2, at) : line.slice(2)).replace(/, `.*$/, '');
        const said = at > 0 ? line.slice(at + 3) : '';
        return `- **${where}**: ${answerOne(said)}`;
    });
    const intro = answers.length === 1 ? 'Thanks for the review. On your comment:' : `Thanks for the review. On your ${answers.length} comments:`;
    return reply(`${intro}\n\n${answers.join('\n')}`, 13400);
}

/** The fix's task list: each step as an instruction, and as the work while it runs. */
const FIX_STEPS = [
    ['Find where parse() reads the amount', 'Finding where parse() reads the amount'],
    ['Reproduce the bug with the parser’s tests', 'Reproducing the bug with the parser’s tests'],
    ['Keep the fraction of a decimal amount', 'Keeping the fraction of a decimal amount'],
    ['Run the parser’s tests again', 'Running the parser’s tests again'],
    ['Try it on the page', 'Trying it on the page'],
] as const;

/** An update_plan call: the fix's steps, each where it stands now (pending when not given). */
function plan(...statuses: PlanStatus[]): { tool: typeof PLAN_TOOL.name; input: Record<string, unknown> } {
    const steps: PlanStep[] = FIX_STEPS.map(([title, activeForm], i) => ({ title, activeForm, status: statuses[i] ?? 'pending' }));
    return { tool: PLAN_TOOL.name, input: { title: 'Fix #42', steps } };
}

/** The fix itself, once the cause is known: the plan moves to its third step, and the edit. */
const WRITE_FIX: ScenarioStep[] = [plan('done', 'done', 'in-progress'), { tool: 'write_file', input: FIX_EDIT }];

/**
 * The sub-agents the investigation is split between, each with its task and its own model's
 * turns. They call the page's real tools, so their test run lands in the agent's
 * own terminal, and their rows are drawn like the agent's own under each line (app.ts).
 */
/** What the Test runner says when its `pnpm test` did not run; `route` reads it in its report. */
const TESTS_NOT_RUN = 'I could not run the tests: `pnpm test` was refused';

/** The file the agent reads itself while its sub-agents investigate. */
const FAILING_TEST = 'tests/parse.test.js';

/** How the loop says that the sub-agents started in the background are back. */
const BACK = /sub-agents? you started (is|are) back/i;

/**
 * Whether a tool result is a refusal, and whose: the approval plugin's in Plan mode, or the
 * loop's when the person rejects a call.
 */
function refusalOf(result: string): 'plan' | 'person' | undefined {
    if (result.includes('Plan mode:')) return 'plan';
    if (/rejected (by the user|this tool call)/.test(result)) return 'person';
    return undefined;
}

/**
 * The Parser reader's own plan, reported as an activity rather than a tool call: it lands in its
 * conversation (under its line), drawn by the plan card (`setupPlanCard({ activity: 'plan' })`)
 * and ticked in place as it reads. The first `done` steps are done, the next one runs.
 */
const READER_STEPS = ['Read src/parse.js', 'Follow the amount to where it becomes a number', 'Report the line'];
function readerPlan(done: number): ScenarioStep {
    return {
        activity: {
            type: 'plan',
            id: 'parser-reader-plan',
            content: { steps: READER_STEPS.map((title, i) => ({ title, status: i < done ? 'done' : i === done ? 'in-progress' : 'pending' })) },
        },
    };
}

export const INVESTIGATORS: ScenarioSubagent[] = [
    {
        name: 'Parser reader',
        task: 'Read src/parse.js and find where the amount becomes a number',
        turns: [
            // A step its line says while no call of it runs: before the read, and after it.
            [readerPlan(0), { step: 'Reading the parser' }, { thinking: 'The amount is captured by the pattern, then turned into a number in the replace callback.' }, { tool: 'read_file', input: { path: 'src/parse.js' } }],
            [
                readerPlan(1),
                { wait: 500 },
                { endStep: 'Reading the parser' },
                readerPlan(2),
                { text: 'Line 15 reads the amount with `parseInt(amount, 10)`, which stops at the decimal point: `1.5` becomes `1`. The pattern on line 7 already accepts decimals, so that call is the only place the fraction is lost.' },
                readerPlan(3),
            ],
        ],
    },
    {
        name: 'Caller search',
        task: 'Find every caller of parse() in the repository',
        turns: [
            [{ step: 'Searching the repository' }, { wait: 400 }, { tool: 'search', input: { query: 'parse(' } }],
            [
                { endStep: 'Searching the repository' },
                { text: "In `src/`, one caller: `src/page.js` reads every duration of the timesheet with `parse()`, so the page is where the bug shows. The others are the tests, six in `tests/parse.test.js` and the round-trip in `tests/format.test.js`, and the README, which already promises decimal amounts: `parse('1.5h')`." },
            ],
        ],
    },
    {
        name: 'Test runner',
        task: 'Run the test suite and report what fails',
        turns: [
            [{ wait: 900 }, { tool: 'run_command', input: { command: 'pnpm test' } }],
            // It reports what its run said: a refused `pnpm test` ran nothing, so nothing failed.
            (request) => {
                const last = request.messages[request.messages.length - 1];
                const why = last?.role === 'tool' ? refusalOf(contentToText(last.content)) : undefined;
                if (why === 'plan') return `${TESTS_NOT_RUN} in Plan mode.`;
                if (why === 'person') return `${TESTS_NOT_RUN}.`;
                return '1 of 11 tests fails: *reads decimal amounts* in `tests/parse.test.js`, `expected 3600000 to be 5400000`. The other 10 pass.';
            },
        ],
    },
];

/** What the agent does on the page, as the person of the issue did. */
const TRIED = { task: 'Reply to #42', spent: '1.5h' };

/**
 * The tests pass after the fix: the page is tried next. Reached from the fix run, or from "apply it"
 * after a Plan-mode answer, which never reproduced the bug.
 */
function verified(reproduced: boolean): ScenarioTurn {
    return [
        { text: 'All 6 tests pass. Now the page, the way the issue describes it.' },
        plan('done', reproduced ? 'done' : 'skipped', 'done', 'done', 'in-progress'),
        { tool: 'try_page', input: { steps: [{ fill: 'Task', with: TRIED.task }, { fill: 'Time spent', with: TRIED.spent }, { click: 'Add' }] } },
    ];
}

/** The page reads it right: the plan's last update, then the pull request. */
function tried(reproduced: boolean): ScenarioTurn {
    return [
        { text: `On the page, \`${TRIED.spent}\` now reads **90 min**.` },
        plan('done', reproduced ? 'done' : 'skipped', 'done', 'done', 'done'),
        { tool: 'create_artifact', input: { mimeType: 'text/markdown', title: 'Pull request', content: PULL_REQUEST } },
    ];
}

/**
 * A reply that also reports how big its request was. A coding agent sends its tool definitions
 * and the files it read with every call; the scripted provider estimates the messages alone, so
 * the end of each path says what a real request weighs, and the context gauge reads that.
 */
const reply = (text: string, inputTokens: number): ScenarioTurn => [{ text }, usage(inputTokens, Math.ceil(text.length / 4))];

function usage(inputTokens: number, outputTokens: number): ScenarioStep {
    return { usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens } };
}

export const SCENARIOS: Record<string, Scenario | ScenarioTurn> = {
    default:
        'That is outside what this demo agent is scripted for. I work in **spanwise**, the timesheet beside this chat: I can search and read it, edit its files and run its tests, and I ask before I write or run anything. Try one of the suggestions.',

    // ── Investigate #42 with sub-agents, then fix it ─────────────────────────
    // Before `fix`, whose pattern the prompt also matches. The three run side by side, in the
    // background: the agent reads the failing test itself while they work, and once they are back
    // it writes the fix, and the fix path below takes over from its edit (`rerun`, `verified`,
    // `wrapped`).
    investigate: {
        when: DELEGATE,
        turn: [
            { thinking: 'Three independent questions: how the amount is read, who calls parse(), and what the tests say. They can run at once, and I can read the failing test while they do.' },
            { text: 'Three questions, three sub-agents: what `parse` does with the amount, who calls it, and what the tests say.' },
            { subagents: INVESTIGATORS, background: true },
        ],
    },
    investigating: {
        turn: [
            { text: 'While they look, I read the test that fails.' },
            { tool: 'read_file', input: { path: FAILING_TEST } },
        ],
    },
    waiting: {
        turn: '*reads decimal amounts* expects `parse("1.5h")` to be ninety minutes. Waiting for the three of them before I touch anything.',
    },
    investigated: {
        after: 'delegate',
        turn: [
            { text: 'All three point at one line: `parseInt` on line 15 drops the fraction, and *reads decimal amounts* is the one failing test. `src/page.js` is the only caller, and reading the amount with `Number` is what it needs.' },
            ...WRITE_FIX,
        ],
    },

    // ── Fix issue #42 ────────────────────────────────────────────────────────
    // The plan first, the way a coding agent writes its task list before it starts; it updates
    // the list as the steps finish (`diagnosed`, `verified`).
    fix: {
        when: FIX,
        turn: [
            { thinking: 'A decimal amount loses its fraction, so the amount is probably read with an integer parse. Find where parse() turns it into a number, reproduce, fix, test again.' },
            plan('in-progress'),
        ],
    },
    locate: {
        after: PLAN_TOOL.name,
        turn: [
            { text: 'Let me find where `parse` turns the amount into a number.' },
            { tool: 'search', input: { query: 'parseInt', path: 'src' } },
        ],
    },
    found: { after: 'search', turn: [{ tool: 'read_file', input: { path: 'src/parse.js' } }] },
    reproduce: {
        after: 'read_file',
        turn: [
            { text: 'Line 15 reads the amount with `parseInt`, which stops at the decimal point: `1.5` becomes `1`. The pattern on line 7 already accepts decimals. Let me reproduce it first.' },
            { tool: 'run_command', input: { command: PARSER_TESTS } },
        ],
    },
    diagnosed: {
        after: 'run_command',
        turn: [
            { text: 'Reproduced: *reads decimal amounts* fails with `expected 3600000 to be 5400000`, one hour instead of ninety minutes. `Number` keeps the fraction.' },
            ...WRITE_FIX,
        ],
    },
    rerun: { after: 'write_file', turn: [{ tool: 'run_command', input: { command: PARSER_TESTS } }] },
    // `?outage`: the model's server lets go once, in the middle of the work. The client asks again
    // by itself, and nothing the agent did is lost.
    outage: { turn: [{ error: 'The model is overloaded.', code: 'PROVIDER_UNAVAILABLE' }] },
    verified: { turn: verified(true) },
    verifiedApplied: { turn: verified(false) },
    tried: { after: 'try_page', turn: tried(true) },
    triedApplied: { turn: tried(false) },
    stillWrong: {
        turn: reply(`The page still reads \`${TRIED.spent}\` wrong: the fix is not in \`src/parse.js\` any more. Tell me to *apply it* and I will put it back.`, 12100),
    },
    notTried: { turn: reply('The tests pass, but I could not try the page. The fix is in `src/parse.js`, for you to look at.', 12100) },
    wrapped: {
        after: 'create_artifact',
        turn: reply(
            'Done: one line changed in `src/parse.js`, the parser’s tests are green, and the page reads 90 minutes. The pull request is written, for you to read before it goes. It closes #42.',
            12600,
        ),
    },

    // ── After a plan, or a refusal ───────────────────────────────────────────
    apply: { when: APPLY, turn: [{ text: 'Applying it.' }, { tool: 'write_file', input: FIX_EDIT }] },
    planned: {
        turn: reply('In **Plan** mode I can read but not run or change anything, so nothing has moved. The plan:\n\n1. In `src/parse.js`, line 15, read the amount with `Number(amount)` instead of `parseInt(amount, 10)`, which drops the fraction.\n2. Run `pnpm test tests/parse.test.js`: *reads decimal amounts* should pass with the other five.\n\nSwitch the mode to **Ask** and tell me to *apply it*.', 9400),
    },
    refused: {
        turn: reply('In **Plan** mode I can read but not run or change anything, so I stopped there. Switch the mode to **Ask** and ask me again.', 7600),
    },
    declined: {
        turn: reply('Understood, I have left it there. Tell me what you would rather I do, or ask me to try again.', 8200),
    },

    // ── Explain the parser ───────────────────────────────────────────────────
    explain: { when: EXPLAIN, turn: [{ tool: 'read_file', input: { path: 'src/parse.js' } }] },
    explained: {
        turn: [
            { thinking: 'Walk through the one pattern and the replace callback, with 1h 30m as the example.' },
            {
                text: '`parse` trims and lowercases the input, then walks it with one pattern, `TOKEN`: an amount, optional space, a unit.\n\n```js\nconst TOKEN = /(\\d+(?:\\.\\d+)?)\\s*(ms|s|m|h|d)/g;\n```\n\nFor `1h 30m` it finds `1h` and `30m`. Each match adds its amount times `UNITS[unit]` to the total (an hour is 3\u00a0600\u00a0000\u00a0ms, a minute 60\u00a0000) and is replaced by nothing, so the total is **5\u00a0400\u00a0000\u00a0ms**. Whatever is left over means the input had something the pattern could not read, and `parse` throws a `RangeError`: `1h banana` fails loudly instead of returning an hour.',
            },
            usage(7800, 160),
        ],
    },

    // ── Run the suite ────────────────────────────────────────────────────────
    tests: { when: /test suite|run (the )?tests/i, turn: [{ text: 'Running the whole suite.' }, { tool: 'run_command', input: { command: 'pnpm test' } }] },
    failingSuite: {
        turn: reply('One test of 11 fails: *reads decimal amounts* in `tests/parse.test.js`, because `parse(\'1.5h\')` returns one hour. That is issue #42; ask me to fix it.', 8900),
    },
    greenParser: reply('The parser’s 6 tests pass.', 8700),
    green: reply('All 11 tests pass, in `tests/format.test.js` and `tests/parse.test.js`.', 8700),

    // ── A review sent from Changes ───────────────────────────────────────────
    review: REVIEW,
};

/**
 * The turns that depend on what a tool result said. Anything else returns `undefined`, and the
 * provider's default rule answers: the `after` of the tool, or the first `when` that matches.
 */
/** The call a `tool` message answers. */
function callOf(messages: AparteChatRequest['messages'], id: string | undefined) {
    for (let i = messages.length - 1; i >= 0; i--) {
        const call = messages[i]!.toolCalls?.find((c) => c.id === id);
        if (call) return call;
    }
    return undefined;
}

/** How many times the model's server still lets go: once under `?outage`, never otherwise. */
let outages = typeof location !== 'undefined' && new URLSearchParams(location.search).has('outage') ? 1 : 0;

export function route(request: AparteChatRequest): string | undefined {
    const { messages } = request;
    const last = messages[messages.length - 1];
    // The message the loop writes once the sub-agents started in the background are back: the
    // investigation's end, unless the Test runner reports that its run was refused.
    if (last?.role === 'user') {
        const report = contentToText(last.content);
        // A review from Changes: answered comment by comment.
        if (report.startsWith(REVIEW_HEADING)) {
            REVIEW.turn = answerReview(report);
            return 'review';
        }
        if (!BACK.test(report)) return undefined;
        let asked = '';
        for (let i = messages.length - 2; i >= 0; i--) {
            if (messages[i]!.role === 'user' && !BACK.test(contentToText(messages[i]!.content))) { asked = contentToText(messages[i]!.content); break; }
        }
        if (report.includes(`${TESTS_NOT_RUN} in Plan mode`)) return FIX.test(asked) ? 'planned' : 'refused';
        if (report.includes(TESTS_NOT_RUN)) return 'declined';
        return 'investigated';
    }
    if (last?.role !== 'tool') return undefined;
    const result = contentToText(last.content);

    // The current request: everything since the person's last message (the loop's report on
    // the sub-agents is a user message too, and not the person's).
    let start = messages.length - 1;
    while (start > 0 && (messages[start]!.role !== 'user' || BACK.test(contentToText(messages[start]!.content)))) start--;
    const asked = contentToText(messages[start]!.content);
    const turn = messages.slice(start);

    // The approval plugin's refusal in Plan mode, and the loop's when the person rejects a call.
    const why = refusalOf(result);
    if (why === 'plan') return FIX.test(asked) ? 'planned' : 'refused';
    if (why === 'person') return 'declined';

    const name = last.toolName as ToolName | undefined;
    if (name === 'write_file' && outages > 0) {
        outages -= 1;
        return 'outage';
    }
    // The investigation is started, not over: the agent goes on while the three work.
    if ((name as string | undefined) === 'delegate' && result.startsWith('Started ')) return 'investigating';
    if (name === 'read_file' && callOf(messages, last.toolCallId)?.input['path'] === FAILING_TEST) return 'waiting';
    // The Test runner's refusal, as it reported it: the same answer as a refused run of the agent's own.
    if ((name as string | undefined) === 'delegate' && result.includes(TESTS_NOT_RUN)) {
        if (!result.includes(`${TESTS_NOT_RUN} in Plan mode`)) return 'declined';
        return FIX.test(asked) ? 'planned' : 'refused';
    }
    if (name === 'read_file' && EXPLAIN.test(asked)) return 'explained';
    if (name === 'try_page') {
        // What the page said, and not what the script hoped for.
        const row = result.split('\n').find((line) => line.includes(TRIED.task));
        if (!row) return 'notTried';
        if (!row.includes('90 min')) return 'stillWrong';
        return APPLY.test(asked) ? 'triedApplied' : 'tried';
    }
    if (name === 'run_command') {
        const failing = /\d+ failed/.test(result);
        if (turn.some((m) => m.toolCalls?.some((call) => call.name === 'write_file'))) return APPLY.test(asked) ? 'verifiedApplied' : 'verified';
        if (!failing) return /Tests\s+6 passed/.test(result) ? 'greenParser' : 'green';
        if (!FIX.test(asked)) return 'failingSuite';
    }
    return undefined;
}

/** One step of the conversation the tile shows: what the agent said, or a tool it called. */
export type SeedStep =
    | { text: string }
    | { thinking: string }
    | { tool: ToolName | typeof PLAN_TOOL.name; input: Record<string, unknown>; rejected?: string };

/**
 * The tile's frozen moment, mid-task: the agent wrote its plan, found the bug, was told to run
 * only the parser's tests, reproduced the failure, moved its plan on and wrote the fix (approved).
 * The tools run for real against the workspace (app.ts), so the panel shows what they did.
 */
export const SEED_STEPS: SeedStep[] = [
    plan('in-progress'),
    { tool: 'search', input: { query: 'parseInt', path: 'src' } },
    { tool: 'read_file', input: { path: 'src/parse.js' } },
    { text: '`parseInt` stops at the decimal point: `1.5` becomes `1`.' },
    { tool: 'run_command', input: { command: 'pnpm test' }, rejected: 'Just the parser’s tests for now.' },
    { tool: 'run_command', input: { command: PARSER_TESTS } },
    { text: 'Reproduced. `Number` keeps the fraction.' },
    plan('done', 'done', 'in-progress'),
    { tool: 'write_file', input: FIX_EDIT },
];
