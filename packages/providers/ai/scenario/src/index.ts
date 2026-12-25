/**
 * @aparte/provider-scenario — a scripted model.
 *
 * An `AparteAIProvider` that REPLAYS turns you wrote instead of calling a model: text at
 * a typing pace, thinking, tool calls (the real loop runs your handler and calls back
 * with the result), sources and citations, errors, pauses. No key, no network, no randomness.
 *
 * Three things in this repository had written it by hand before this package existed:
 * the e2e mock of the wire, the screenshot harness of the UI audit, and the docs frames
 * that seed content. It is also the piece nobody ships for CONSUMERS: a deterministic
 * model for their own tests, and a demo that streams without a backend.
 *
 * It owns its I/O — `chat()` — so `AparteDirectTransport` hands the request straight to
 * it; there is no wire format here to adapt. (This repository's own e2e keeps its
 * network mock on purpose: that suite tests the real wire path, which this provider
 * bypasses by construction.)
 *
 * ```ts
 * import { createScenarioProvider } from '@aparte/provider-scenario';
 * aparteGlobalConfig.registerAIProvider(createScenarioProvider({
 *   turns: ['Hello! Ask me anything.', [{ thinking: 'Let me see…' }, { text: 'Here is my answer.' }]],
 * }));
 * ```
 *
 * It scripts sub-agents too: a `subagents` step delegates through one ordinary tool call,
 * and `scenarioSubagentTool` is the tool that runs them — each a real nested loop whose
 * model is that sub-agent's script.
 */

import { readableToAsyncIterable, runSubAgent, startSubAgent } from '@aparte/core/logic';
import type {
    AparteAIModel,
    AparteAIProvider,
    AparteChatMessage,
    AparteChatRequest,
    AparteChatResponse,
    AparteStreamEvent,
    AparteTool,
    AparteToolHandler,
    AparteUsage,
    AparteFinishReason,
    AparteSource,
    AparteCitation,
    AparteErrorCode,
} from '@aparte/core';

// ─── What a turn is made of ──────────────────────────────────────────────────

/** One thing the scripted model does, in order. */
export type ScenarioStep =
    /** Stream this text, chunk by chunk at the configured pace. Rendered as markdown once a markdown plugin is installed (plain text otherwise — core ships no markdown renderer); a tagged block (`<artifact>`…) becomes its segment once a grammar for it is registered (`@aparte/plugin-artifacts` does). */
    | { text: string }
    /** Stream this as reasoning (the thinking block). */
    | { thinking: string }
    /** Call a tool. The loop runs the registered handler, then calls the provider again with the result. */
    | { tool: string; input?: Record<string, unknown>; id?: string }
    /**
     * Delegate to sub-agents: the model calls ONE tool (`toolName`, default `delegate`) with
     * `{ agents: [{ name, task }] }`, what a real model would send, and each sub-agent's
     * `turns` are kept for that call. Register {@link scenarioSubagentTool} under the same
     * name: it runs each sub-agent as a nested loop whose model plays its `turns` — several
     * side by side — and answers the call with what they wrote. In `scenarios` mode, route
     * the answer with `after: 'delegate'`, as for any tool.
     *
     * `background: true` starts them and answers the call at once, the way a model hands off
     * work and goes on: the model's next turn plays while they work, and once it has nothing
     * more to say the loop waits for them and asks it again, with a user message saying how
     * each ended ("… is back"). In `scenarios` mode that last answer is routed by that message.
     */
    | { subagents: ScenarioSubagent[]; toolName?: string; id?: string; background?: boolean }
    /**
     * Open a named step of the work ("Reading the parser"), as an agent announces one: the
     * reply's waiting indicator says it while nothing else is shown, and in a scripted
     * sub-agent its line does. Live only — nothing of it is kept in the reply or read by the
     * model. Ended by `{ endStep }` with the same name, in this turn or a later one (so a step
     * can span a tool call); one never ended goes with the reply. Steps may nest: the latest
     * open one is shown.
     */
    | { step: string }
    /** End the step of that name opened last. */
    | { endStep: string }
    /**
     * Report an activity, as an agent reports its progress: `type` is its kind, the key a
     * renderer is registered under (`config.registerActivityRenderer`), and `content` its whole
     * current value. A later step with the same `id` updates it in place, in this turn or a
     * later one; without an `id` each step is an activity of its own. Kept with the reply,
     * never read by the model; in a scripted sub-agent it is the sub-agent's.
     */
    | { activity: { type: string; content: unknown; id?: string } }
    /**
     * Fail the turn with this message — what a provider error looks like to the UI. With the `code`
     * of a failure that passes (`PROVIDER_UNAVAILABLE`, `USAGE_RATE_LIMIT`…), a turn that opens on
     * it is asked again by the client, as a real one is; without a code, the reply fails at once.
     */
    | { error: string; code?: `${AparteErrorCode}` }
    /** Pause, in milliseconds — a slow model, a long tool. */
    | { wait: number }
    /**
     * Cite sources at this point of the turn: the bubble lists them under the reply, and a citation puts a chip
     * after the passage it supports. A citation's `start` / `end` are UTF-16 offsets into the text THIS turn has streamed
     * (its `text` steps joined, `end` exclusive; thinking does not count), so the step goes after the text it cites.
     * Source ids are unique within the turn and are what a citation names.
     */
    | { sources: AparteSource[]; citations?: AparteCitation[] }
    /** Override the usage reported at the end (merged over the estimate). */
    | { usage: Partial<AparteUsage> }
    /** How the turn ends, on its `done` event — `'length'` shows the "cut off" note under the reply. A turn that says nothing reports nothing, as a provider that does not know why it stopped does. */
    | { finishReason: AparteFinishReason };

/** What the model does for ONE call. A bare string is one text step. */
export type ScenarioTurn = string | ScenarioStep[];

/** A scripted sub-agent: who it is, what it was asked, and what its model does. */
export interface ScenarioSubagent {
    /** Its name, on its line. */
    name: string;
    /** Its task: the one user message of its conversation, and the line's description. */
    task: string;
    /**
     * Its model's calls, answered in order; the last one repeats. A `{ tool }` step runs the
     * page's registered handler and the next turn follows its result; a `{ subagents }` step
     * delegates in turn.
     *
     * A turn may be a function of the request the nested loop sends, called when that turn is
     * played: it reads the conversation so far — the result of the sub-agent's last tool call
     * included — and returns the turn, so a script can answer what its tool said (a command
     * that was refused, say).
     *
     * @example
     * turns: [
     *   [{ tool: 'run_command', input: { command: 'pnpm build' } }],
     *   (request) => {
     *     const last = request.messages[request.messages.length - 1];
     *     return /rejected|refused|Plan mode:/.test(contentToText(last?.content ?? ''))
     *       ? 'I could not run the build: the command was refused.'
     *       : 'The build passed.';
     *   },
     * ]
     */
    turns: (ScenarioTurn | ((request: AparteChatRequest) => ScenarioTurn))[];
}

/** A turn with the conditions under which it answers. */
export interface Scenario {
    /**
     * Answers when the last user message matches: a string is a case-insensitive
     * substring, a RegExp is tested as is.
     */
    when?: string | RegExp;
    /** Answers the call that follows this tool's result — the second half of a tool round-trip. */
    after?: string;
    turn: ScenarioTurn;
}

/** How fast text streams. */
export interface ScenarioPacing {
    /** Characters per chunk. Default 12. */
    chunk?: number;
    /** Milliseconds between chunks. Default 24. */
    delay?: number;
}

export interface ScenarioProviderOptions {
    /** Provider id, as seen by core (key resolution, model picker, events). Default `scenario`. */
    id?: string;
    /** Display name. Default `Scripted model`. */
    name?: string;
    /**
     * Calls answered in order; the last one repeats. The simplest form — a demo that
     * always goes the same way, a test that needs three replies. Every call to the
     * model advances, a tool round-trip included.
     *
     * The cursor belongs to the PROVIDER, not to a chat: a request carries no
     * conversation identity, so two chats registered against one provider take turns
     * from the same script and interleave it (chat A gets `turns[0]`, chat B
     * `turns[1]`). On a page with more than one chat, build a provider per chat —
     * `createScenarioProvider` is cheap and takes an `id` — or use `scenarios`, which
     * answers from the request itself and has no cursor at all.
     */
    turns?: ScenarioTurn[];
    /**
     * Named scenarios, one of which answers each call — picked by `match`, or by the
     * default: the `after` of a tool result, else the first `when` that matches the
     * last user message, else `default`, else the first one. A bare turn value is
     * `{ turn }`.
     */
    scenarios?: Record<string, Scenario | ScenarioTurn>;
    /** Picks the scenario for a call, by name. Return `undefined` to fall back to the default rule. */
    match?: (request: AparteChatRequest, scenarios: Record<string, Scenario>) => string | undefined;
    /** Typing pace, or `'instant'` for a test that wants the whole reply at once. */
    pacing?: ScenarioPacing | 'instant';
    /** The models the picker offers. Default: one, `scripted`, declaring streaming and tools. */
    models?: AparteAIModel[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const textOf = (message: AparteChatMessage | undefined): string => {
    if (!message) return '';
    const { content } = message;
    if (typeof content === 'string') return content;
    return content.map((part) => (part.type === 'text' ? part.text : '')).join(' ');
};

const stepsOf = (turn: ScenarioTurn): ScenarioStep[] => (typeof turn === 'string' ? [{ text: turn }] : turn);

const isTurn = (value: Scenario | ScenarioTurn): value is ScenarioTurn => typeof value === 'string' || Array.isArray(value);

const normalize = (scenarios: Record<string, Scenario | ScenarioTurn>): Record<string, Scenario> => {
    const out: Record<string, Scenario> = {};
    for (const [key, value] of Object.entries(scenarios)) out[key] = isTurn(value) ? { turn: value } : value;
    return out;
};

/**
 * The name of the tool a `tool` message answers, when the message does not carry it:
 * the call with that id, in the assistant turn before.
 */
const toolNameOf = (messages: AparteChatMessage[], toolCallId: string | undefined): string | undefined => {
    for (let i = messages.length - 1; i >= 0; i--) {
        const call = messages[i]!.toolCalls?.find((tc) => tc.id === toolCallId);
        if (call) return call.name;
    }
    return undefined;
};

/**
 * The default rule: a tool result goes to the scenario that declared `after` for that
 * tool; otherwise the first scenario whose `when` matches the last user message;
 * otherwise `default`; otherwise the first scenario declared.
 */
export function defaultMatch(request: AparteChatRequest, scenarios: Record<string, Scenario>): string | undefined {
    const entries = Object.entries(scenarios);
    const last = request.messages[request.messages.length - 1];
    if (last?.role === 'tool') {
        const tool = last.toolName ?? toolNameOf(request.messages, last.toolCallId);
        const hit = entries.find(([, s]) => s.after !== undefined && s.after === tool);
        if (hit) return hit[0];
    }
    const text = textOf(last);
    for (const [key, s] of entries) {
        if (s.when === undefined) continue;
        if (typeof s.when === 'string' ? text.toLowerCase().includes(s.when.toLowerCase()) : s.when.test(text)) return key;
    }
    if ('default' in scenarios) return 'default';
    return entries[0]?.[0];
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done(): void {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
});

/** Four characters per token — the usual rough cut, enough for a gauge to move. */
const estimateTokens = (chars: number): number => Math.ceil(chars / 4);

let sequence = 0;

/** The tool a `subagents` step calls when it names none. */
const DELEGATE = 'delegate';

/** Where a `subagents` step leaves its scripts: under the id the LOOP will give its call. */
type KeepScripts = (callId: string, agents: ScenarioSubagent[]) => void;

/**
 * Play one turn as the event stream the loop reads.
 *
 * Exported for a test or a tool that wants the events without a provider around them. A
 * `subagents` step played here emits its call, but its scripts are kept only by a provider
 * (`createScenarioProvider`), which is what {@link scenarioSubagentTool} reads them from.
 */
export function playTurn(
    turn: ScenarioTurn,
    request: AparteChatRequest,
    pacing: ScenarioPacing | 'instant' = {},
    signal?: AbortSignal,
): ReadableStream<AparteStreamEvent> {
    return play(turn, request, pacing, signal);
}

function play(
    turn: ScenarioTurn,
    request: AparteChatRequest,
    pacing: ScenarioPacing | 'instant' = {},
    signal?: AbortSignal,
    keep?: KeepScripts,
): ReadableStream<AparteStreamEvent> {
    const chunk = pacing === 'instant' ? Number.POSITIVE_INFINITY : Math.max(1, pacing.chunk ?? 12);
    const delay = pacing === 'instant' ? 0 : Math.max(0, pacing.delay ?? 24);
    const steps = stepsOf(turn);
    const inputChars = request.messages.reduce((n, m) => n + textOf(m).length, 0);
    /*
     * The id the loop gives each call of this model call. It renames a repeat within the
     * REPLY (`id`, then `id_2`, …): an id an earlier model call of the same reply holds, or one
     * repeated in this one. Each call has its own row and history slot, and the handler is
     * handed the RENAMED id. Scripts are filed under that same name, by the same rule applied
     * to the same calls: seeded, as the loop's set is, with the calls in the history after the
     * person's last message. Seeded per model call only, a reply's second `subagents` step
     * under an id its first one used was filed under `id` and asked for under `id#2`.
     */
    const lastPerson = request.messages.map((m) => m.role).lastIndexOf('user');
    const idsThisCall = new Set<string>(
        request.messages.slice(lastPerson + 1).flatMap((m) => (m.role === 'assistant' ? (m.toolCalls ?? []).map((c) => c.id) : [])),
    );
    const loopIdOf = (raw: string): string => {
        let id = raw;
        for (let n = 2; idsThisCall.has(id); n++) id = `${raw}_${n}`;
        idsThisCall.add(id);
        return id;
    };

    return new ReadableStream<AparteStreamEvent>({
        async start(controller) {
            let outputChars = 0;
            let usage: Partial<AparteUsage> = {};
            let finishReason: AparteFinishReason | undefined;
            // Not `startedAt`: that name is a segment stamp core writes in one place, and
            // `check:segment-stamp` reads any write to it as a third stamping site.
            const turnBegan = Date.now();
            try {
                for (const step of steps) {
                    if (signal?.aborted) break;
                    if ('wait' in step) {
                        await sleep(step.wait, signal);
                    } else if ('text' in step || 'thinking' in step) {
                        const type = 'text' in step ? 'text' : 'thinking';
                        const body = 'text' in step ? step.text : step.thinking;
                        for (let i = 0; i < body.length; i += chunk) {
                            if (signal?.aborted) break;
                            const delta = body.slice(i, i + chunk);
                            controller.enqueue({ type, delta });
                            outputChars += delta.length;
                            if (delay > 0 && i + chunk < body.length) await sleep(delay, signal);
                        }
                    } else if ('subagents' in step) {
                        // Before `tool`: this step may carry a `tool` (its name) too.
                        const id = step.id ?? `scenario_${++sequence}`;
                        // Kept before the call is read: the loop runs the handler only after.
                        keep?.(loopIdOf(id), step.subagents);
                        const agents = step.subagents.map(({ name, task }) => ({ name, task }));
                        controller.enqueue({
                            type: 'tool_use', id, name: step.toolName ?? DELEGATE,
                            input: { agents, ...(step.background ? { background: true } : {}) },
                        });
                    } else if ('tool' in step) {
                        const id = step.id ?? `scenario_${++sequence}`;
                        loopIdOf(id);
                        controller.enqueue({ type: 'tool_use', id, name: step.tool, input: step.input ?? {} });
                    } else if ('step' in step) {
                        controller.enqueue({ type: 'step-start', name: step.step });
                    } else if ('endStep' in step) {
                        controller.enqueue({ type: 'step-end', name: step.endStep });
                    } else if ('activity' in step) {
                        const { type, content, id } = step.activity;
                        controller.enqueue({ type: 'activity', id: id ?? `scenario_${++sequence}`, activityType: type, content });
                    } else if ('error' in step) {
                        controller.enqueue({ type: 'error', message: step.error, ...(step.code === undefined ? {} : { code: step.code as AparteErrorCode }) });
                        controller.close();
                        return;
                    } else if ('sources' in step) {
                        controller.enqueue({ type: 'sources', sources: step.sources, ...(step.citations ? { citations: step.citations } : {}) });
                    } else if ('usage' in step) {
                        usage = { ...usage, ...step.usage };
                    } else if ('finishReason' in step) {
                        finishReason = step.finishReason;
                    }
                }
                if (!signal?.aborted) {
                    const merged = { inputTokens: estimateTokens(inputChars), outputTokens: estimateTokens(outputChars), durationMs: Date.now() - turnBegan, ...usage };
                    // The total follows the parts it is the sum of, unless the script set it
                    // too: a step overriding `inputTokens` alone left the estimate's total in
                    // place, and the context gauge reads the total first.
                    controller.enqueue({
                        type: 'done',
                        usage: { totalTokens: (merged.inputTokens ?? 0) + (merged.outputTokens ?? 0), ...merged },
                        ...(finishReason ? { finishReason } : {}),
                    });
                }
                controller.close();
            } catch (err) {
                controller.error(err);
            }
        },
    });
}

// ─── The provider ────────────────────────────────────────────────────────────

/**
 * Build the scripted provider. Register it like any other:
 *
 * ```ts
 * aparteGlobalConfig.registerAIProvider(createScenarioProvider({
 *   scenarios: {
 *     default: 'Ask me for a haiku, a table, or the weather.',
 *     haiku: { when: /haiku/i, turn: 'Web components hum —  \nno framework in the wind,  \njust the page, alive.' },
 *     weather: { when: 'weather', turn: [{ text: 'Let me check.' }, { tool: 'get_weather', input: { city: 'Lille' } }] },
 *     forecast: { after: 'get_weather', turn: 'Cloudy, 14 °C. Bring a jacket.' },
 *   },
 * }));
 * ```
 */
export function createScenarioProvider(options: ScenarioProviderOptions = {}): AparteAIProvider {
    // A `when` scenario that calls a tool needs its `after` counterpart, or the
    // default match routes the tool RESULT back through the same `when` and the
    // conversation eats its own tail — identical rounds until the client's
    // maxTurns error. Plausible to write, silent to read; the hole is visible at
    // creation, so it is said at creation. Ordered `turns` advance on their own, so
    // they are the one exemption.
    //
    // A custom `match` is NOT exempt, and used to be. It does not replace the default
    // rule, it precedes it — `pick` reads `match(...) ?? defaultMatch(...)` — so a
    // `match` that returns `undefined` for a tool result, the shape the docs and this
    // repo's own examples write, falls straight into the loop this warning describes.
    // The exemption silenced the one case most likely to need the line; a consumer who
    // really owns the routing can ignore a single console line at creation — and the
    // message tells them so, since for THEM the sentence about looping may be false.
    if (options.scenarios) {
        // A record value is a Scenario OR a bare turn (string / steps) — a tool in a
        // BARE turn loops the same way, through the default/first-entry fallback.
        const values = Object.values(options.scenarios);
        const asScenario = (v: Scenario | ScenarioTurn): Scenario | null =>
            typeof v === 'object' && !Array.isArray(v) ? v : null;
        const routed = new Set(values.map((v) => asScenario(v)?.after).filter(Boolean));
        const orphans = new Set<string>();
        for (const v of values) {
            const turn = asScenario(v)?.turn ?? (v as ScenarioTurn);
            const steps = Array.isArray(turn) ? turn : [];
            for (const step of steps) {
                if (typeof step !== 'object' || step === null) continue;
                // A delegation is a tool call like any other, `delegate` unless it names one.
                const called = 'subagents' in step ? (step.toolName ?? DELEGATE)
                    : 'tool' in step && typeof step.tool === 'string' ? step.tool
                        : undefined;
                if (called !== undefined && !routed.has(called)) orphans.add(called);
            }
        }
        if (orphans.size > 0) {
            console.warn(
                `[scenario] No \`after\` route for: ${[...orphans].map((t) => `\`${t}\``).join(', ')}. `
                + 'A scenario calls the tool, but nothing answers its result — the default match '
                + 'sends it back through the same `when`, and the conversation loops until the '
                + "client's maxTurns stops it. Declare a scenario with `after: '<tool>'` for each."
                // Only said when there IS a `match`, because only then can the sentence above be
                // false: routing the result by value is the documented "Branching on what the user
                // answered" shape, and it does not loop. Without a `match` the loop is certain, and
                // an escape hatch named there would only muddy the one instruction that helps.
                + (options.match
                    ? ' Your own `match` runs before that rule: if it already routes this result'
                    + ' — routing by the value the tool returned is a documented shape — this line'
                    + ' is the one to ignore.'
                    : ''),
            );
        }
    }
    const id = options.id ?? 'scenario';
    const name = options.name ?? 'Scripted model';
    const models: AparteAIModel[] = options.models ?? [{
        id: 'scripted',
        name,
        description: 'Replays scripted turns — no key, no network.',
        capabilities: ['streaming', 'function_calling'],
    }];
    const scenarios = normalize(options.scenarios ?? {});
    const match = options.match ?? defaultMatch;
    let calls = 0;

    const pick = (request: AparteChatRequest): ScenarioTurn => {
        if (options.turns?.length) {
            const turn = options.turns[Math.min(calls, options.turns.length - 1)]!;
            calls++;
            return turn;
        }
        const key = match(request, scenarios) ?? defaultMatch(request, scenarios);
        const scenario = key !== undefined ? scenarios[key] : undefined;
        if (!scenario) {
            // Said, because the alternative was "Typing…" forever with an empty reply
            // and nothing in the console (issue #29). The usual cause: `match()`
            // returned the scenario OBJECT — the second argument hands you the objects,
            // so it is an easy slip — where the loop needs its KEY.
            const got = key === undefined ? 'nothing' : typeof key === 'string' ? `"${key}"` : `a ${typeof key}`;
            console.warn(
                `[provider-scenario] no scenario for this call: match() returned ${got}, and the keys are `
                + `${Object.keys(scenarios).map((k) => `"${k}"`).join(', ') || '(none)'}. Return a key, or `
                + '`undefined` to fall back to the default rule. Streaming an empty turn.',
            );
        }
        return scenario?.turn ?? '';
    };

    const scripts = new Map<string, ScenarioSubagent[]>();
    const keep: KeepScripts = (callId, agents) => { scripts.set(callId, agents); };

    const provider: AparteAIProvider = {
        id,
        getMetadata: () => ({
            id,
            name,
            description: 'Replays scripted turns — no key, no network.',
            isLocal: true,
            configSchema: { fields: [] },
        }),
        getModels: () => models,
        fetchModels: async () => models,
        async chat(request: AparteChatRequest, _config?: unknown, ctx?: { providerId: string; signal?: AbortSignal }): Promise<AparteChatResponse> {
            return play(pick(request), request, options.pacing, ctx?.signal, keep);
        },
    };
    delegations.set(provider, { scripts, keep, pacing: options.pacing, modelId: models[0]?.id ?? 'scripted' });
    return provider;
}

// ─── Sub-agents ──────────────────────────────────────────────────────────────

/** What a provider keeps for its delegations: the scripts, by call id, and how to play them. */
interface Delegations {
    scripts: Map<string, ScenarioSubagent[]>;
    keep: KeepScripts;
    pacing: ScenarioPacing | 'instant' | undefined;
    modelId: string;
}

const delegations = new WeakMap<AparteAIProvider, Delegations>();

/** How one sub-agent ended, in the words the parent model reads. */
type Outcome = Awaited<ReturnType<typeof runSubAgent>>;

const reportOf = (agent: ScenarioSubagent, outcome: Outcome, alone: boolean): string => {
    if (outcome.status === 'done' && outcome.text) return alone ? outcome.text : `${agent.name}: ${outcome.text}`;
    // Its own run stopped before it answered: what it found is still what the parent reads.
    if (outcome.status === 'partial') {
        const found = outcome.text.trim() || '(it wrote nothing)';
        const what = `was cut short (${outcome.reason ?? 'its run stopped'}) before it finished. What it found: ${found}`;
        return alone ? `${agent.name} ${what}` : `${agent.name}: ${what}`;
    }
    const what = outcome.status === 'failed' ? `failed (${outcome.error ?? 'no reason given'})`
        : outcome.status === 'done' ? 'finished without an answer'
            : 'was stopped before it answered';
    return alone ? `${agent.name} ${what}.` : `${agent.name}: ${what}.`;
};

/**
 * The tool a `subagents` step calls, and its handler — register both with
 * `config.registerTool(tool, handler)`. `name` is the tool's (default `delegate`), and must
 * be the one the steps name.
 *
 * For each sub-agent of the call, the handler runs `runSubAgent` through the run it was
 * called in (`context.run`), with a model that plays that sub-agent's `turns` at the
 * provider's pace: the real nested loop, so the sub-agent's tool calls run the page's
 * registered handlers and its events reach the page as its own. One sub-agent is the call's
 * own (its line is the call's row); several run side by side, each on a line of its own.
 * With `background: true` in the call's input, it starts them with `startSubAgent` and
 * answers at once: each gets a line of its own, and their answers reach the model when it
 * has nothing more to say.
 *
 * What the parent model reads: the sub-agent's last text, or, for several, one `name: text`
 * block each. A sub-agent that fails or is stopped is said in a sentence; it does not fail
 * the call. A call the scripts never wrote (a real model calling the tool on its own, a
 * replayed call) answers that no script exists for it. Called outside the agent loop (no
 * `context.run`), the handler rejects.
 *
 * @example
 * const provider = createScenarioProvider({
 *   turns: [
 *     [{ subagents: [{ name: 'Researcher', task: 'Read the parser', turns: ['It reads tokens.'] }] }],
 *     'The parser reads tokens.',
 *   ],
 * });
 * aparteGlobalConfig.registerAIProvider(provider);
 * const { tool, handler } = scenarioSubagentTool(provider);
 * aparteGlobalConfig.registerTool(tool, handler);
 */
export function scenarioSubagentTool(
    provider: AparteAIProvider,
    options: { name?: string } = {},
): { tool: AparteTool; handler: AparteToolHandler } {
    const state = delegations.get(provider);
    if (!state) {
        throw new TypeError(
            'scenarioSubagentTool() needs a provider made by createScenarioProvider(): the sub-agents\' scripts '
            + 'are kept by that provider, under the call that delegates to them.',
        );
    }
    const name = options.name ?? DELEGATE;
    const tool: AparteTool = {
        name,
        // Two delegations of one reply run side by side, as several sub-agents of one call do.
        parallel: true,
        description: 'Delegate work to sub-agents. Each one gets a single task, works on it on its own with its own tools, '
            + 'and reports back; several run side by side. Use it for independent parts of a larger job.',
        inputSchema: {
            type: 'object',
            properties: {
                agents: {
                    type: 'array',
                    description: 'One entry per sub-agent.',
                    minItems: 1,
                    items: {
                        type: 'object',
                        properties: {
                            name: { type: 'string', description: 'A short name for the sub-agent.' },
                            task: { type: 'string', description: 'What it must do, written so it can be done without this conversation.' },
                        },
                        required: ['name', 'task'],
                    },
                },
                background: {
                    type: 'boolean',
                    description: 'Start them and go on: their answers come back to you once you have nothing more to say. '
                        + 'Without it, this call waits for them and returns their answers.',
                },
            },
            required: ['agents'],
        },
    };

    // A sub-agent's model: its turns in order, the last one repeating, played at the
    // provider's pace on the call's signal. A step that delegates in turn keeps its scripts
    // with the provider, where this same handler — looked up by the nested loop — finds them.
    // `signal` is read at each call: a sub-agent in the background is given its own only once
    // it has started.
    const modelOf = (agent: ScenarioSubagent, signal: () => AbortSignal) => {
        let calls = 0;
        return async (request: AparteChatRequest): Promise<AsyncIterable<AparteStreamEvent>> => {
            const scripted = agent.turns.length > 0 ? agent.turns[Math.min(calls++, agent.turns.length - 1)]! : '';
            const turn = typeof scripted === 'function' ? scripted(request) : scripted;
            return readableToAsyncIterable(play(turn, request, state.pacing, signal(), state.keep), signal());
        };
    };

    const handler: AparteToolHandler = async (call, signal, context) => {
        const run = context?.run;
        if (!run) {
            throw new Error(
                `[provider-scenario] \`${name}\` runs scripted sub-agents as nested runs of the agent loop, and this call `
                + 'came without one (`context.run` is missing): it was called outside the agent loop, by an app\'s own loop '
                + 'or as a browser tool answering a paused server run. Register it where the loop runs the tools.',
            );
        }
        const agents = state.scripts.get(call.id);
        if (!agents) {
            return {
                toolCallId: call.id,
                content: `No script exists for this call (${call.id}): the scripted model did not write this delegation, so no sub-agent ran.`,
            };
        }
        state.scripts.delete(call.id);
        if (call.input['background'] === true) {
            for (const agent of agents) {
                // Its own signal paces it: it outlives this call. Set before its first model
                // call, which `startSubAgent` makes once it has returned.
                const own: { signal?: AbortSignal } = {};
                const started = startSubAgent(run, {
                    name: agent.name,
                    description: agent.task,
                    request: { modelId: state.modelId, messages: [{ role: 'user', content: agent.task }] },
                    transportCall: modelOf(agent, () => own.signal!),
                });
                own.signal = started.signal;
            }
            const names = agents.map((agent) => agent.name).join(', ');
            return {
                toolCallId: call.id,
                content: `Started ${agents.length === 1 ? 'one sub-agent' : `${agents.length} sub-agents`} in the background (${names}). `
                    + 'Their answers come back to you once you have nothing more to say.',
                structuredContent: { agents: agents.map((agent) => ({ name: agent.name, task: agent.task, status: 'started' })) },
            };
        }
        const alone = agents.length === 1;
        const outcomes = await Promise.all(agents.map((agent) => runSubAgent(run, {
            name: agent.name,
            description: agent.task,
            // Several from one call: each its own line, since the call's row can be only one.
            detached: !alone,
            request: { modelId: state.modelId, messages: [{ role: 'user', content: agent.task }] },
            transportCall: modelOf(agent, () => signal),
        }, signal)));
        return {
            toolCallId: call.id,
            content: agents.map((agent, i) => reportOf(agent, outcomes[i]!, alone)).join('\n\n'),
            structuredContent: {
                agents: agents.map((agent, i) => ({
                    name: agent.name,
                    task: agent.task,
                    status: outcomes[i]!.status,
                    text: outcomes[i]!.text,
                    ...(outcomes[i]!.error !== undefined ? { error: outcomes[i]!.error } : {}),
                })),
            },
        };
    };
    return { tool, handler };
}
