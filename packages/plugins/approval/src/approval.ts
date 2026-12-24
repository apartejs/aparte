/**
 * `setupApproval` — one call installs a mode-driven approval policy on a config.
 *
 * The plugin owns the MODE (a value the person switches) and the TABLE (policy.ts);
 * core owns the mechanism — `setApprovalPolicy`, the gate, the panel that asks, the
 * refusal the model reads. Nothing is executed here and nothing is stored: a mode, and
 * what a person allowed for a conversation, survive exactly as long as the page, and a host
 * that wants the mode remembered reads `getMode()` / `onModeChange` and writes wherever it
 * keeps its preferences.
 */
import {
    aparteGlobalConfig, dispatchChatEvent, type AparteApprovalModeChangeEventDetail, type AparteCollectCommandsEventDetail,
    type AparteApprovalPolicy, type AparteToolCall,
} from '@aparte/core';
import type { AparteLogicConfig } from '@aparte/core/logic';
import type { AparteApprovalMode } from './aparte-approval-mode.js';
import {
    APPROVAL_MODES, APPROVAL_MODE_LABELS, createApprovalPolicy, classifyTool,
    type ApprovalMode, type ApprovalClassification, type ToolClass,
} from './policy.js';
import { createMemory, type ApprovalGrant } from './remember.js';

export interface ApprovalSetupOptions {
    /** Your tool names, by what they do. Unlisted names keep their own `needsApproval`. */
    classify: ApprovalClassification;
    /** The starting mode. Default: `ask`. */
    mode?: ApprovalMode;
    /**
     * Offer a third answer, « Allow in this conversation », and say what it covers. `true`: that exact
     * command for a tool in `exec` (its whole input), any call of that tool for one in `write`, and
     * nothing for a tool in no list. A function answers for every call of a tool of this config that would
     * be asked about, one in no list included: calls it gives the same text are covered by one yes, and that
     * text is what the person reads (`git *`); `null` offers nothing.
     *
     * In `plan`, nothing is offered, and no yes given before answers.
     *
     * Kept in memory, per conversation: the page closed, everything is asked again. A chat that keeps
     * no conversations offers nothing.
     *
     * @example
     * ```ts
     * setupApproval({
     *   classify: { exec: ['run_command'] },
     *   remember: ({ input }) => (/^git (status|log|diff)$/.test(String(input['command'])) ? 'git, to read' : null),
     * });
     * ```
     */
    remember?: true | ((call: AparteToolCall) => string | null);
    /**
     * Answer `@aparte/plugin-triggers`' menu with an `/approval` command. Default: `true`,
     * and with no menu on the page nothing asks.
     */
    commands?: boolean;
    /** Called after every switch, with the new and the previous mode. */
    onModeChange?: (mode: ApprovalMode, previous: ApprovalMode) => void;
}

/**
 * The detail of `aparte-approval-mode-change` as this plugin sends it, from the switch or the
 * `/approval` command: core's `AparteApprovalModeChangeEventDetail` with the modes narrowed to
 * the four this plugin knows. Core types them as strings so it names none of them; a framework
 * wrapper's callback (`onApprovalModeChange` in React) receives this one.
 */
export interface ApprovalModeChangeDetail extends AparteApprovalModeChangeEventDetail {
    /** The mode just switched to. */
    mode: ApprovalMode;
    /** The mode it replaced. */
    previousMode: ApprovalMode;
}

/** What `setupApproval` returns: the mode, readable and switchable, and the way out. */
export interface ApprovalController {
    /** The four modes, in the order a switch presents them. */
    readonly modes: readonly ApprovalMode[];
    getMode(): ApprovalMode;
    /**
     * Switch the mode; the next tool call of the conversation on screen is ruled under it. One that goes on
     * out of sight keeps the mode it was left in, and the switch goes back to that mode when it is opened
     * again. Unknown values are ignored.
     */
    setMode(mode: ApprovalMode): void;
    /** The class this setup gives a tool name, or `undefined`. */
    classify(name: string): ToolClass | undefined;
    /** What the person allowed for the rest of a conversation since the page opened, in the order given. */
    readonly grants: readonly ApprovalGrant[];
    /** Ask again about what was allowed in this conversation, or in all of them. */
    forget(conversationId?: string): void;
    /** Be told of every switch — from `setMode` or from a `<aparte-approval-mode>`. Returns the unsubscribe. */
    subscribe(listener: (mode: ApprovalMode, previous: ApprovalMode) => void): () => void;
    /** Remove the policy from the config and forget this controller. */
    dispose(): void;
}

const controllers = new WeakMap<AparteLogicConfig, ApprovalController>();
// The policy each controller installed, so a controller whose policy is gone — a
// `config.reset()`, a `setApprovalPolicy(null)` from elsewhere — reads as no setup
// rather than as a switch wired to nothing.
const installed = new WeakMap<AparteLogicConfig, AparteApprovalPolicy>();
/** Whether the policy on `config` is still the one this module installed there. */
const isInstalled = (config: AparteLogicConfig): boolean =>
    config.getApprovalPolicy() === installed.get(config);

/**
 * Install the policy on `config` (the global one by default) and return its controller.
 *
 * Calling it twice on one config replaces the first setup — its policy is removed and
 * its listeners dropped — so a hot-reloading host does not stack policies.
 *
 * @example
 * ```ts
 * import { setupApproval } from '@aparte/plugin-approval';
 *
 * const approval = setupApproval({
 *   classify: {
 *     read:  ['read_file', 'search', /^list_/],
 *     write: ['write_file', 'edit_file'],
 *     exec:  ['run_command'],
 *   },
 *   mode: 'ask',
 * });                          // the config last, like every setup*: it defaults to the global
 * approval.setMode('plan');   // or drop <aparte-approval-mode> in the composer's toolbar
 * ```
 */
export function setupApproval(options: ApprovalSetupOptions, config: AparteLogicConfig = aparteGlobalConfig): ApprovalController {
    controllers.get(config)?.dispose();

    let mode: ApprovalMode = options.mode ?? 'ask';
    const classify = (name: string): ToolClass | undefined => classifyTool(name, options.classify);
    const memory = createMemory(config, options.remember, classify);
    const listeners = new Set<(mode: ApprovalMode, previous: ApprovalMode) => void>();
    if (options.onModeChange) listeners.add(options.onModeChange);

    const controller: ApprovalController = {
        modes: APPROVAL_MODES,
        getMode: () => mode,
        setMode(next) {
            if (!APPROVAL_MODES.includes(next) || next === mode) return;
            const previous = mode;
            mode = next;
            for (const l of listeners) l(next, previous);
        },
        classify,
        get grants() { return memory.list(); },
        forget: (conversationId) => { memory.forget(conversationId); },
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        dispose() {
            if (answersCommands) window.removeEventListener('aparte-collect-commands', onCollectCommands);
            if (controllers.get(config) === controller) {
                // Only the policy this setup installed: a config whose policy was since
                // replaced by someone else keeps that replacement.
                if (isInstalled(config)) config.setApprovalPolicy(null);
                controllers.delete(config);
                installed.delete(config);
            }
            listeners.clear();
            memory.forget();
        },
    };

    const onCollectCommands = (e: Event): void => {
        const { detail } = e as CustomEvent<AparteCollectCommandsEventDetail>;
        if (detail.config !== config) return;
        const labels = detail.composer?.querySelector<AparteApprovalMode>('aparte-approval-mode')?.labels;
        detail.add({
            id: 'approval',
            order: 70,
            description: config.t('triggersCommandApproval'),
            children: APPROVAL_MODES.map((candidate) => ({
                id: candidate,
                label: labels?.[candidate] ?? APPROVAL_MODE_LABELS[candidate],
                ...(candidate === mode ? { icon: 'check' } : {}),
                run: (context) => {
                    const previousMode = mode;
                    controller.setMode(candidate);
                    if (mode === previousMode) return;
                    // As the switch does: an app saves the choice from this event.
                    dispatchChatEvent<ApprovalModeChangeDetail>(context.composer, 'aparte-approval-mode-change', { mode: candidate, previousMode });
                },
            })),
        });
    };
    // Not the name alone: React Native has a `window` that hears nothing.
    const answersCommands = options.commands !== false && typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (answersCommands) window.addEventListener('aparte-collect-commands', onCollectCommands);

    const live = createApprovalPolicy(() => mode, options.classify);
    const rule = memory.over(live, () => mode);
    // Open again, the conversation is ruled by the switch once more, which goes back to the mode the reply
    // went on under. Never to one that asks less: the switch is every chat's of this config, and only the
    // person hands it more.
    const policy: AparteApprovalPolicy = Object.assign((...args: Parameters<AparteApprovalPolicy>) => rule(...args), {
        leave() {
            const then = mode;
            return {
                rule: memory.over(live.leave().rule, () => then),
                back: () => { if (APPROVAL_MODES.indexOf(then) < APPROVAL_MODES.indexOf(mode)) controller.setMode(then); },
            };
        },
    });
    // Bookkeeping BEFORE the config is told: `setApprovalPolicy` notifies, and a mounted
    // switch re-resolves its controller on that notify — it must find this one.
    controllers.set(config, controller);
    installed.set(config, policy);
    config.setApprovalPolicy(policy);
    return controller;
}

/**
 * The controller `setupApproval` installed on a config, or `undefined` — also when
 * its policy has since been removed from the config (a `reset()`, a
 * `setApprovalPolicy(null)`): a switch must not look wired to a policy that is gone.
 * What a `<aparte-approval-mode>` element resolves through the config it sits in.
 */
export function getApprovalController(config: AparteLogicConfig = aparteGlobalConfig): ApprovalController | undefined {
    const controller = controllers.get(config);
    if (!controller) return undefined;
    return isInstalled(config) ? controller : undefined;
}
