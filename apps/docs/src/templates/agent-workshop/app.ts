/**
 * The Agent's behaviour, in the order an app writes it: Markdown and highlighting, the five tools
 * and how each shows (a command's output, an edit's diff), the plan and the artifact tool, the
 * approval modes, a scripted model behind the real client, its sub-agents, the conversation, the
 * views beside the chat, and the three modes (src/templates/runtime.ts).
 */
import {
    aparteGlobalConfig,
    AparteClient,
    AparteConversationController,
    AparteConversationManager,
    AparteDirectTransport,
    sessionOf,
    type AparteChatViewport,
    type AparteMessage,
    type AparteSegment,
    type AparteViews,
} from '@aparte/core/all';
import { setupAparteKit } from '@aparte/kit';
import { setupApproval } from '@aparte/plugin-approval';
import { setupArtifacts } from '@aparte/plugin-artifacts';
import { setupPlanCard } from '@aparte/plugin-cards/plan';
import { setupDiff } from '@aparte/plugin-diff';
import { aparteCodeTheme, setupShikiProviderFromHighlighter } from '@aparte/plugin-shiki/core';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
import { setupSubagents } from '@aparte/plugin-subagents';
import { setupTerminal } from '@aparte/plugin-terminal';
import { createScenarioProvider, scenarioSubagentTool } from '@aparte/provider-scenario';
import css from '@shikijs/langs/css';
import diff from '@shikijs/langs/diff';
import html from '@shikijs/langs/html';
import javascript from '@shikijs/langs/javascript';
import json from '@shikijs/langs/json';
import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { followTheme, reducedMotion, replyPacing, templateMode, typeAndSend, whenShown } from '../runtime';
import { createMemoryStore } from '../store';
import { createHand } from './hand';
import { createProject } from './project';
import { INVESTIGATORS, PLAY_QUESTION, route, SCENARIOS, SEED_STEPS, SUGGESTIONS } from './scenario';
import { createToolbox, editOf, PLAN_TOOL, planReceipt, statusOf, summaryOf, TOOLS, type Outcome, type ToolName } from './tools';
import { registerViews } from './views';

type Composer = HTMLElement & { setValue(value: string): void; submit(): void };

/** How long each tool takes, so the row and the status line are seen running. */
const LATENCY: Record<ToolName, number> = { read_file: 350, search: 450, write_file: 400, run_command: 250, try_page: 300 };

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, reducedMotion() ? 0 : ms));

async function main(): Promise<void> {
    followTheme();

    // Markdown and highlighting before anything renders: a bubble drawn first would show its raw
    // text, then be drawn again. Shiki's /core entry with the grammars this app shows, in
    // the colours of the chat.
    setupAparteKit();
    setupStreamingMarkdownProvider();
    setupShikiProviderFromHighlighter(
        await createHighlighterCore({ themes: [aparteCodeTheme], langs: [javascript, html, css, json, diff], engine: createJavaScriptRegexEngine() }),
        { theme: 'aparte' },
    );
    // The `create_artifact` tool: the agent writes its pull request with it. In the chat a document is
    // one line with an Open button; it is read beside the chat (conversation.ts).
    setupArtifacts({ open: 'line' });

    const root = document.querySelector<HTMLElement>('.agent-workshop')!;
    const chat = root.querySelector<HTMLElement>('aparte-chat')!;
    const views = root.querySelector<AparteViews>('aparte-views')!;
    const project = createProject();
    const hand = createHand(project);
    const toolbox = createToolbox(project, hand);
    registerViews(views, {
        project,
        hand,
        chat,
        // A review goes to the agent as the person's next message, through the chat's session: what
        // the person was writing stays where it is, and during a reply it waits its turn.
        sendReview(text) {
            const session = sessionOf(chat);
            if (!session) return false;
            void session.send(text);
            return true;
        },
    });
    const status = root.querySelector('aparte-chat-status')!;
    // The status line under the reply speaks for the agent's own calls: a sub-agent's say what they
    // do on its line, and a second voice under the reply, coming and going, moved the reply.
    const subagentCalls = new Set<string>();
    aparteGlobalConfig.observeRunEvents((event) => {
        if (event.type === 'tool-start' && event.agentId) subagentCalls.add(event.toolCallId);
    });

    for (const tool of TOOLS) {
        aparteGlobalConfig.registerTool(tool, async (call, signal, context) => {
            const own = !subagentCalls.has(call.id);
            if (own) {
                status.setAttribute('text', statusOf(tool.name, call.input));
                status.setAttribute('visible', '');
            }
            try {
                await pause(LATENCY[tool.name]);
                // A command is watched as it writes, under its line.
                const outcome = await toolbox[tool.name](call.input, {
                    write: (text) => { context?.run?.output(text); },
                    signal: signal ?? new AbortController().signal,
                });
                return { toolCallId: call.id, ...outcome };
            } finally {
                if (own) status.removeAttribute('visible');
            }
        });
        // An agent's chat: the reader follows the work, so each row says Running and Done.
        aparteGlobalConfig.registerToolDisplay(tool.name, {
            summary: (segment) => summaryOf(tool.name, segment.toolCall.input),
            quiet: false,
            // A developer reads what the agent did: the raw input and output, one click away.
            details: true,
        });
    }
    // Two of them show better than raw: a command and what it writes, under its line and in the
    // agent's own terminal, and an edit as a diff, in the question that comes before it too.
    setupTerminal({ tool: 'run_command' });
    setupDiff({
        tool: 'write_file',
        preview: (input) => {
            const change = editOf(input, project.files);
            return typeof change === 'string' ? null : change;
        },
    });
    // What it did to answer folds behind one line once it has; while it works, it is all there.
    aparteGlobalConfig.setTurnSummary({ openWhileRunning: true });

    // The agent's task list: update_plan returns where the plan stands, and the plan card draws
    // the list from the call's input, a new card at each update. A sub-agent reports its plan as
    // an activity instead (scenario.ts, the Parser reader): the same card, ticked in place.
    aparteGlobalConfig.registerTool(PLAN_TOOL, async (call) => ({ toolCallId: call.id, content: planReceipt(call.input) }));
    setupPlanCard({ tool: PLAN_TOOL.name, map: (_result, input) => input, activity: 'plan' });

    // Which of these tools read, write or execute: the mode decides which of them ask first,
    // and Plan refuses the last two with a reason the model reads. The plan changes no file, and the
    // page is the project's own, in a browser of the agent's: both are read with the reads, and run
    // in every mode without asking.
    const approval = setupApproval({
        classify: { read: ['read_file', 'search', 'try_page', PLAN_TOOL.name], write: ['write_file'], exec: ['run_command'] },
        mode: 'ask',
        // A third answer: the same command, asked again in this conversation, runs without a question.
        remember: true,
    });

    // A change that waits for a yes shows in Changes too, and is answered there or above the message
    // box, whichever comes first.
    aparteGlobalConfig.observeElicitations(({ request, respond, settled }) => {
        if (request.kind !== 'approval') return;
        const call = sessionOf(chat)?.getSnapshot().waiting.find((item) => item.kind === 'approval' && item.name === 'write_file');
        const change = call?.kind === 'approval' ? editOf(call.input as Record<string, unknown>, project.files) : '';
        if (typeof change === 'string') return;
        project.propose({ ...change, answer: (yes) => { respond(yes ? { action: 'accept', content: { option: 'allow' } } : { action: 'decline' }); } });
        void settled.then(() => { project.propose(null); });
    });

    const model = createScenarioProvider({
        id: 'workshop',
        name: 'Workshop agent',
        scenarios: SCENARIOS,
        match: route,
        pacing: replyPacing(),
        models: [{ id: 'workshop-coder', name: 'Coder', contextWindow: 32000, capabilities: ['streaming', 'function_calling'] }],
    });
    aparteGlobalConfig.registerAIProvider(model);

    // Sub-agents: the model hands parts of a job to `delegate`, which runs each one as a loop of
    // its own on this page's tools. Each gets one line under the call (its name, its task, what it
    // is running, "1 tool · 2 s"), and the line opens on its own rows and terminal output. Its
    // Open button shows the same conversation beside the chat, in a tab of its own, live.
    const delegate = scenarioSubagentTool(model);
    aparteGlobalConfig.registerTool(delegate.tool, delegate.handler);
    setupSubagents({ details: 'transcript', open: 'event' });
    // Read like the other rows: `delegate to 3 sub-agents`, saying Running and Done, and each
    // sub-agent's line (named by the agent) too.
    aparteGlobalConfig.registerToolDisplay(delegate.tool.name, {
        summary: (segment) => {
            const agents = segment.toolCall.input['agents'];
            return Array.isArray(agents) && agents.length > 1 ? `to ${agents.length} sub-agents` : '';
        },
        quiet: false,
    });
    for (const agent of INVESTIGATORS) aparteGlobalConfig.registerToolDisplay(agent.name, { quiet: false });
    aparteGlobalConfig.setModelConfig({ defaultProvider: model.id, defaultModel: 'workshop-coder' });
    aparteGlobalConfig.setTransport(new AparteDirectTransport({ byok: true }));
    // A coding agent takes many steps: the limit is there for the one that goes round in circles.
    new AparteClient({ maxTurns: 100 }).start();

    // The switch is created only now: it binds to the approval setup when it connects, and a tag
    // in the markup would connect first and find none.
    root.querySelector('aparte-composer-toolbar')!.prepend(document.createElement('aparte-approval-mode'));

    const suggestions = root.querySelector<HTMLElement & { suggestions: typeof SUGGESTIONS }>('aparte-suggestions')!;
    suggestions.suggestions = SUGGESTIONS;

    const viewport = root.querySelector<AparteChatViewport>('aparte-chat-viewport')!;
    const composer = root.querySelector<Composer>('aparte-composer')!;
    const mode = templateMode();

    // The conversation is kept, in memory here: a task has one of its own, and what was allowed in
    // it stays allowed there. A real app hands the manager a store of its own, and a list.
    const manager = new AparteConversationManager(createMemoryStore([]));
    aparteGlobalConfig.setConversationManager(manager);
    const conversations = new AparteConversationController({
        hostId: chat.id,
        host: chat,
        getMessages: () => viewport.getMessages(),
        setMessages: (messages) => viewport.setMessages(messages),
        appendMessage: (message) => viewport.appendMessage(message),
        clearMessages: (options) => viewport.clearAll(options),
        setLoading: (on) => viewport.setLoading(on),
        exportTree: () => viewport.exportTree(),
        importTree: (tree) => viewport.importTree(tree),
    });
    conversations.bind();
    await manager.init();
    root.querySelector('[data-agent-new]')!.addEventListener('click', () => {
        const done = views.conversation;
        void conversations.setConversationId(null);
        // Nothing leads back to the task that ends here: its views go, and what runs in them stops.
        if (done !== null) views.forget(done);
        hand.reset();
        project.reset();
        chat.querySelector<HTMLElement>('aparte-composer-input')?.focus();
    });

    /** The page beside the chat, as if somebody had opened it: 60 minutes, then 90 once the agent has fixed it. */
    const openPage = (): void => {
        const { port } = project.serve();
        views.open('browser', { data: { url: `http://localhost:${port}/` } });
    };

    if (mode === 'thumb') {
        // The tile shows the task half done, at once: the same tools, run without the model.
        viewport.setMessages(await seedConversation(toolbox));
        openPage();
        // The gauge reads the usage a turn reports; the tile has had no turn, so it is given one.
        root.querySelector<HTMLElement & { used: number | null }>('aparte-context')!.used = 7920;
    } else if (mode === 'play') {
        // Auto, so the showcase runs to the end without waiting on a click; the switch shows it.
        approval.setMode('auto');
        openPage();
        whenShown(() => void typeAndSend(composer, PLAY_QUESTION));
    }
}

/** The tile's conversation: the question, and the agent's reply up to the fix (scenario.ts). */
async function seedConversation(toolbox: ReturnType<typeof createToolbox>): Promise<AparteMessage[]> {
    const going = { write: () => {}, signal: new AbortController().signal };
    const segments: AparteSegment[] = [];
    // In turn: each step runs on what the one before left.
    for (const [i, step] of SEED_STEPS.entries()) segments.push(await seed(step, i));
    async function seed(step: (typeof SEED_STEPS)[number], i: number): Promise<AparteSegment> {
        const id = `s${i}`;
        if ('thinking' in step) return { id, type: 'thinking', isStreaming: false, label: 'Thinking', content: step.thinking };
        if ('text' in step) return { id, type: 'text', content: step.text };
        const toolCall = { id: `t${i}`, name: step.tool, input: step.input };
        if (step.rejected) return { id, type: 'tool_call', status: 'rejected', toolCall, result: `The user rejected this tool call and said: ${step.rejected}` };
        const { content: result, structuredContent, isError } = step.tool === PLAN_TOOL.name ? { content: planReceipt(step.input) } as Outcome : await toolbox[step.tool](step.input, going);
        return { id, type: 'tool_call', status: isError ? 'failed' : 'resolved', toolCall, result, ...(structuredContent ? { structuredResult: structuredContent } : {}) };
    }
    const at = Date.parse('2026-10-16T10:12:00');
    return [
        { id: 'u1', role: 'user', content: PLAY_QUESTION, timestamp: at },
        { id: 'a1', role: 'assistant', segments, timestamp: at + 41000 },
    ];
}

void main();
