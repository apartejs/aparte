/**
 * `setupApproval` — one call installs a mode-driven approval policy on a config.
 *
 * The plugin owns the MODE (a value the person switches) and the TABLE (policy.ts);
 * core owns the mechanism — `setApprovalPolicy`, the gate, the panel that asks, the
 * refusal the model reads. Nothing is executed here and nothing is stored: a mode
 * survives exactly as long as the page, and a host that wants it remembered reads
 * `getMode()` / `onModeChange` and writes wherever it keeps its preferences.
 */
import {
    aparteGlobalConfig, dispatchChatEvent, type AparteApprovalModeChangeEventDetail, type AparteCollectCommandsEventDetail,
    type AparteApprovalPolicy,
} from '@aparte/core';
import type { AparteLogicConfig } from '@aparte/core/logic';
import type { AparteApprovalMode } from './aparte-approval-mode.js';
import {
    APPROVAL_MODES, APPROVAL_MODE_LABELS, createApprovalPolicy, classifyTool,
    type ApprovalMode, type ApprovalClassification, type ToolClass,
} from './policy.js';

export interface ApprovalSetupOptions {
    /** Your tool names, by what they do. Unlisted names keep their own `needsApproval`. */
    classify: ApprovalClassification;
    /** The starting mode. Default: `ask`. */
    mode?: ApprovalMode;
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
        classify: (name) => classifyTool(name, options.classify),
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
    // Open again, the conversation is ruled by the switch once more, which goes back to the mode the reply
    // went on under. Never to one that asks less: the switch is every chat's of this config, and only the
    // person hands it more.
    const policy: AparteApprovalPolicy = Object.assign((...args: Parameters<typeof live>) => live(...args), {
        leave() {
            const then = mode;
            return { ...live.leave(), back: () => { if (APPROVAL_MODES.indexOf(then) < APPROVAL_MODES.indexOf(mode)) controller.setMode(then); } };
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
