/**
 * AparteConfig
 * 
 * Central configuration class for Aparte. `aparteGlobalConfig` is the page-wide instance.
 * Manages providers for Markdown rendering, Syntax Highlighting and Icons.
 * 
 * "Invisible but Flexible": Works out-of-the-box with sensible defaults,
 * but allows complete customization via dependency injection.
 */

import { AparteIconProvider, AparteCoreIconName, APARTE_DEFAULT_ICON_FALLBACKS } from './icon-provider.js';
import { AparteAvatarProvider } from './avatar-provider.js';
import { AparteLocale, AparteLocaleExtensions, APARTE_DEFAULT_LOCALE } from './locale.js';
import { AparteAction, AparteActionZone } from './action-provider.js';
import type { AparteStatusRenderer } from './status-renderer.js';
import type { AparteErrorRenderer } from './error-renderer.js';
import type { AparteAttachmentRenderer } from './attachment-renderer.js';
import type { AparteElicitationFieldRenderer } from './elicitation-field-renderer.js';
import type { AparteSiblingNavRenderer } from './sibling-nav-renderer.js';
import type { AparteBubbleShellRenderer } from './bubble-shell-renderer.js';
import type { AparteAIProvider, AparteAIModel, AparteModelConfig } from '../types/model-provider.js';
import type { AparteTransport } from '../transport/index.js';
import { AparteDirectTransport } from '../transport/index.js';
import type {
    AparteTool, AparteToolHandler, AparteToolRenderer, AparteToolSummary, AparteToolInputFormatter, AparteToolCall, AparteToolMatcher, AparteToolDisplay,
    AparteApprovalPolicy, AparteApprovalRuling, AparteToolLine,
} from '../types/tools.js';
import type { AparteActivityRenderer, AparteSegmentDefaults, AparteToolCallSegment } from '../types/segments.js';
import type { AparteStreamBlock } from '../types/stream-blocks.js';
import type { AparteCompactor } from '../types/compactor.js';
import type { AparteBubbleActionsConfig, AparteTurnSummaryOptions, AparteBubbleActionName, AparteHostHandlersConfig } from '../types/models.js';
import type { AparteConversationManager } from '../conversations/conversation-manager.js';
import { defaultSanitizer, type AparteSanitizer } from './sanitize.js';
import {
    applyImagePolicy, compileImagePolicy, decideImageAddress, forgetShownImages, imageHost, rememberShownImage, sameImagePolicy, shownImagesOf,
    type AparteImageDecision, type AparteImagePolicy, type HeldImageWords, type ImageDecider,
} from './image-policy.js';
import { applyLinkTarget, linkDecision, type AparteLinkDecision, type AparteLinkTarget } from './link-target.js';
import { dropScriptCommands } from './script-commands.js';

/**
 * Whether the page has already been told why a picture waits for a click: once per page, not
 * per config, so a page with three chats or a test suite with a config per test says it once.
 */
let heldImageNoted = false;
import type { AparteElicitationPending, AparteElicitationPresenter, AparteElicitationRequest, AparteElicitationResult } from '../elicitation/types.js';
import type { AparteTurnContext } from '../types/tools.js';
import { AparteElicitationAbortError } from '../elicitation/types.js';
import { escapeHtml } from '../utils/escape.js';
import { chatBoundaryOf } from '../utils/chat-boundary.js';
import { ToolTable } from './tool-table.js';
import type { AparteStepLabel } from './step-label.js';
import type { AparteStreamRunEvent, StreamAdapterTarget } from '../client/stream-adapter.js';

export type AparteMarkdownProvider = (raw: string) => string;
export type AparteHighlightProvider =
    | ((code: string, lang: string) => string)
    | ((code: string, lang: string) => Promise<string>);
export type AparteSystemPromptVarsProvider = () => Record<string, string>;
export type AparteLocaleProvider = AparteLocale;
/**
 * How the page answers "what are this provider's credentials?".
 *
 * A bare key, or the same `{ apiKey, endpoint }` record the transport reads
 * (`readAuth`) and `fetchModels` accepts. The record is not a nicety: a consumer
 * who points a preset at their own host — a corporate proxy, a self-hosted vLLM,
 * an LM Studio box — configures it as `endpoint`, and `refreshProviderModels` needs
 * that endpoint to fetch the model list from that host rather than the vendor's.
 */
export type AparteKeyProvider = (providerId: string) =>
    | string | Record<string, string> | undefined | null
    | Promise<string | Record<string, string> | undefined | null>;

/**
 * The bubble-action defaults — all off: a message carries no button until the app asks for one.
 *
 * Retry and edit only do something when a host (`AparteClient`) re-sends and rewrites,
 * and feedback/info only when the app listens for `aparte-feedback` /
 * `aparte-message-info`; rendering them unconditionally showed dead buttons in every
 * display-only integration — ours included, which is how we found it. Copy is the one
 * core could honor alone, and it is off too: a help widget or a support chat is read,
 * not quoted, and a chat product that wants it turns it on in one line
 * (`setBubbleActions({ copy: true })`).
 *
 * Exported so a consumer can read the defaults instead of hard-coding them.
 */
export const APARTE_DEFAULT_BUBBLE_ACTIONS = {
    copy: false,
    retry: false,
    edit: false,
    feedback: false,
    info: false,
} as const;

/**
 * The host-handler declarations — nothing declared.
 *
 * Same rule as {@link APARTE_DEFAULT_BUBBLE_ACTIONS}, applied outside the action bar: an
 * image tile you can click is a request core forwards to the app. Undeclared, it is
 * not rendered (and the tile is not even signalled as clickable) instead of doing
 * nothing.
 */
export const APARTE_DEFAULT_HOST_HANDLERS = {
    attachmentPreview: false,
    filePreview: false,
} as const;

export interface AparteModelPreference {
    provider: string;
    model: string;
}

export interface AparteModelPreferenceProvider {
    /** Called whenever the selected provider+model changes */
    save: (provider: string, model: string) => void;
    /** Called on init to restore the previously saved selection. Return null if nothing stored. */
    load: () => AparteModelPreference | null;
}

/**
 * Incremental Markdown renderer bound to a target element. Created once per
 * streaming message: tokens are fed via `write()` and parsed + appended to the
 * DOM incrementally (O(n) total — no full re-parse / innerHTML rebuild on every
 * token). `end()` flushes any pending text when the stream completes.
 */
export interface AparteStreamingMarkdownRenderer {
    /** Append a chunk of Markdown text — parsed incrementally, appended as DOM nodes. */
    write(chunk: string): void;
    /** Finalize the stream (flush any pending text). */
    end(): void;
}

/**
 * Factory for an {@link AparteStreamingMarkdownRenderer}: given a target element,
 * returns a renderer that appends parsed Markdown into it. Supplied by an
 * opt-in plugin (e.g. `@aparte/plugin-streaming-markdown`); when none
 * is registered the chat falls back to the one-shot `AparteMarkdownProvider`.
 */
export type AparteStreamingMarkdownProvider = (target: HTMLElement) => AparteStreamingMarkdownRenderer;

/**
 * What a {@link AparteCodeLanguageRenderer} is asked to draw: one block of source in a
 * language it registered, as a Markdown provider or a code segment left it.
 */
export interface AparteCodeLanguageContext {
    /** The language, lower-cased: `math`, `mermaid`, … */
    readonly language: string;
    /** The source, verbatim: the TeX, the diagram. */
    readonly source: string;
    /** A block (a fence, display maths) rather than inline (`$x$`). */
    readonly display: boolean;
    /**
     * The source is still arriving. Draw what you can of it, or return `null` and the
     * last drawing that this source extends stays on screen.
     */
    readonly open: boolean;
    /** The element that carries the source. Read its computed style if you need to; leave it as it is. */
    readonly host: HTMLElement;
    /** The chat's config, for its locale and its other providers. */
    readonly config: AparteConfig;
}

/**
 * Draws the source of one language: KaTeX for `math`, Mermaid for `mermaid`.
 *
 * Register it with {@link AparteConfig.registerCodeLanguageRenderer}; it then draws that
 * language wherever it appears — a fence in a reply, display or inline maths a Markdown
 * provider recognised — whichever Markdown provider is installed. A provider marks the
 * source with `<code class="language-…">`; core puts the drawing beside it and leaves
 * the source untouched, so copying and the history the model reads still use it.
 *
 * The markup `render` returns is **trusted**: it is inserted as it is, not through the
 * HTML sanitizer, which would strip exactly what a drawing is made of (SVG, MathML,
 * positioning styles). It has the standing of a segment renderer's output — code you
 * installed. Never echo the source into it unescaped. For a source it cannot draw, a
 * renderer may answer with the source in an element of class `aparte-code-error`,
 * which core styles as quiet code.
 */
export interface AparteCodeLanguageRenderer {
    /** The languages this renderer draws, lower-case. The last registration for a language wins. */
    readonly languages: readonly string[];
    /**
     * The drawing, as markup. `null` leaves what is shown: the last drawing for an open
     * source, the source itself otherwise. Throwing does the same, and warns once.
     */
    render(ctx: AparteCodeLanguageContext): string | null | Promise<string | null>;
    /** Whatever else the drawing depends on (a theme, say), so a change draws it again. */
    cacheKey?(ctx: AparteCodeLanguageContext): string;
    /** Re-read text the drawing takes from the config (an image's alt) — attributes and text only. */
    relabel?(drawing: HTMLElement, ctx: AparteCodeLanguageContext): void;
    /**
     * Draw only once the source comes near the screen. For an expensive renderer, so that
     * reopening a long conversation does not draw every diagram in it at once.
     */
    readonly lazy?: boolean;
    /**
     * The drawing handles its own overflow: no scroller around it. For a rich card, whose
     * carousel scrolls itself and whose shadows reach past its box; a diagram or a chart leaves
     * it off and scrolls inside its box. Either way a fenced block of a drawn language wears no
     * code card (header, language, copy button) unless `card` keeps it.
     */
    readonly bare?: boolean;
    /**
     * Keep the code card around the drawing once it is drawn: its header, language and copy
     * button. For a drawing whose source the reader takes away, as a Mermaid diagram's is pasted
     * into a document. Left off, what is drawn stands for the block, as a chart or a card does.
     */
    readonly card?: boolean;
}

/** The queue tail must never reject, so a failed request cannot wedge every later one. */
const NOOP = (): void => { /* deliberately empty */ };

/**
 * How many times each config's Markdown, streaming-Markdown or highlight provider changed.
 * A bubble records the count it drew with and draws again when it moves, so a provider
 * set after a message was drawn still reaches it: a static bubble upgraded by core's own
 * import, or a restored conversation drawn while a highlighter was still loading
 * (`setupShikiProviderFromHighlighter(await createHighlighterCore(…))`).
 * Internal to core: not exported from the package.
 */
const renderingVersions = new WeakMap<AparteConfig, number>();

export function renderingVersionOf(cfg: AparteConfig): number {
    return renderingVersions.get(cfg) ?? 0;
}

function bumpRenderingVersion(cfg: AparteConfig): void {
    renderingVersions.set(cfg, renderingVersionOf(cfg) + 1);
}

/**
 * The renderer registries' own change channel — narrower and later than `subscribe()`.
 *
 * A tool or segment renderer registered, unregistered or overridden changes only which
 * segments on screen have to be drawn again, so it does not go through the config's full
 * notification (which rebuilds every bubble's action bar, relabels every segment, re-draws
 * every icon). And it is delivered in a microtask, coalesced per config: N components that
 * each declare a card in one framework commit cost one pass, not N, and a renderer's
 * `cleanup` never runs inside the registration call — inside a framework's effect cleanup.
 */
const rendererListeners = new Set<(cfg: AparteConfig) => void>();
const pendingRendererChanges = new Set<AparteConfig>();

/**
 * Hear when a segment, tool or activity renderer is registered, overridden or taken off, with
 * the config it changed on — once per config per microtask, however many changed. Returns the
 * function that stops listening.
 *
 * For a row loop written outside `<aparte-chat-bubble>` (a sub-agent's conversation, a panel
 * that draws segments): the bubble redraws the rows whose renderer changed, and a loop of
 * your own does the same from here. Not called for any other change of the config.
 *
 * @example
 * const off = onRenderersChange((config) => {
 *   if (config === myConfig) redrawMyRows();
 * });
 */
export function onRenderersChange(listener: (cfg: AparteConfig) => void): () => void {
    rendererListeners.add(listener);
    return () => { rendererListeners.delete(listener); };
}

export function notifyRenderersChanged(cfg: AparteConfig): void {
    if (pendingRendererChanges.size === 0) {
        queueMicrotask(() => {
            const changed = [...pendingRendererChanges];
            pendingRendererChanges.clear();
            for (const config of changed) {
                for (const listener of [...rendererListeners]) {
                    try { listener(config); } catch (err) {
                        console.error('[aparte] a renderer-change listener threw', err);
                    }
                }
            }
        });
    }
    pendingRendererChanges.add(cfg);
}

/** One override stack per tool matcher, keyed by its spelling (as `ToolTable` keys it). */
const matcherKey = (match: AparteToolMatcher): string =>
    match instanceof RegExp ? `re:${String(match)}` : `name:${match}`;

/** The fields of a tool display that change a row's ELEMENT, so registering one redraws. */
const ELEMENT_SHAPING = ['hidden', 'open', 'details', 'quiet'] as const satisfies readonly (keyof AparteToolDisplay)[];

/**
 * A provider's drawing for `name`, own or inherited — a provider may be a class — but never
 * one `Object.prototype` lends every object (`toString`, `constructor`).
 */
function drawingOf(provider: object | undefined, name: string): (() => string) | undefined {
    if (!provider || !(name in provider) || name in Object.prototype) return undefined;
    const fn = (provider as Record<string, unknown>)[name];
    return typeof fn === 'function' ? (fn as () => string).bind(provider) : undefined;
}

/**
 * The layers `registerIcons` put over a provider. A later call adds to its layer in place, so
 * the chain a lookup walks stays one layer deep however often icons are registered.
 */
const iconLayers = new WeakSet<object>();

/**
 * Where a run event was heard: the reply it belongs to, the chat element it is drawn on,
 * and that chat's config — the one whose renderers draw it.
 */
export interface AparteRunEventContext {
    /** The streamed assistant message the run writes. */
    messageId: string;
    /** What the reply is drawn on: the chat's element, or the target an app drives itself. */
    target: StreamAdapterTarget;
    /** The id of the chat, when the adapter was given one. */
    targetId?: string;
    /** The chat's config: the one its element resolves, else the adapter's. */
    config: AparteConfig;
}

/**
 * Hears every event of a run — the run's own and its sub-agents' — before the reply handles
 * it. Registered with {@link AparteConfig.observeRunEvents}. Synchronous, like the emitter it
 * listens to; one that throws is reported once and the reply goes on.
 */
export type AparteRunEventObserver = (event: AparteStreamRunEvent, ctx: AparteRunEventContext) => void;

/** Every name along a provider's prototype chain, short of `Object.prototype`. */
function namesOf(provider: object | undefined): string[] {
    const names = new Set<string>();
    for (let o: object | null | undefined = provider; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
        for (const name of Object.getOwnPropertyNames(o)) if (name !== 'constructor') names.add(name);
    }
    return [...names];
}

/**
 * Everything a chat is configured with: the providers and the selected model, the
 * transport and the keys, the tools, the renderers and render hooks, the Markdown and
 * highlight providers, the locale, the icons, the avatars, the actions.
 *
 * {@link aparteGlobalConfig} is the one every chat on the page reads. A chat that needs a
 * configuration of its own takes a `new AparteConfig()` attached to its element or to an
 * ancestor with {@link attachConfig}; the framework wrappers take it as their `config` prop.
 *
 * A change to what is drawn — providers, the model, the locale, icons, avatars, actions,
 * renderers — reaches the components already on the page: {@link AparteConfig.subscribe | subscribe()} listeners are
 * called, and `aparte-config-change` is dispatched on `window` with the instance that changed.
 * The Markdown, streaming-Markdown and highlight providers are among them: a message drawn
 * before they were set is drawn again with them (one still streaming, once it ends). The
 * sanitizer, segment defaults, tools, tool renderers and summaries apply to what is drawn
 * after they are set, so set them before the chat renders; the transport, the keys and the
 * system prompt apply from the next request.
 */
/** The ruling of a call nothing gates: no rule had an opinion of it, and its tool asks for no approval. Compared by identity; not from the package barrel. */
export const UNGATED: AparteApprovalRuling = Object.freeze({ verdict: 'allow' });

/** A promise, or anything that answers like one. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
    return typeof (value as { then?: unknown } | null)?.then === 'function';
}

export class AparteConfig {
    private _markdownProvider?: AparteMarkdownProvider;
    private _streamingMarkdownProvider?: AparteStreamingMarkdownProvider;
    private _highlightProvider?: AparteHighlightProvider;
    /** The provider failures already said, by provider and message — see `_reportProviderFailure`. */
    private _reportedFailures = new Set<string>();
    private _codeLanguageRenderers = new Map<string, AparteCodeLanguageRenderer>();
    // HTML sanitizer applied to markdown/highlight PROVIDER output (untrusted,
    // LLM-authored) before it is injected via innerHTML. Default = built-in
    // zero-dep allowlist sanitizer; `null` disables it (trusted content only).
    private _sanitizer: AparteSanitizer | null = defaultSanitizer;
    // Which pictures a model or a tool chose load without a click (`image-policy.ts`): by
    // default only `data:` and `blob:`, which make no request.
    private _imagePolicy: AparteImagePolicy = [];
    private _imageDecider: ImageDecider = compileImagePolicy([]);
    /** Whether the app named an image policy, the default included; see `decideImage`. */
    private _imagePolicyNamed = false;
    // Where the links a reply holds open (`link-target.ts`): by default every one in a new tab.
    private _linkTarget: AparteLinkTarget = 'new-tab';
    private _systemPromptTemplate?: string;
    private _systemPromptVarsProvider?: AparteSystemPromptVarsProvider;
    private _statusRenderer?: AparteStatusRenderer;
    private _errorRenderer?: AparteErrorRenderer;
    private _attachmentRenderer?: AparteAttachmentRenderer;
    private _siblingNavRenderer?: AparteSiblingNavRenderer;
    private _bubbleShellRenderer?: AparteBubbleShellRenderer;
    private _iconProvider?: AparteIconProvider;
    private _avatarProvider?: AparteAvatarProvider;
    private _keyProvider?: AparteKeyProvider;
    /**
     * Sources added with `registerKeyProvider` — consulted before `_keyProvider`,
     * newest first (see `getKey`).
     */
    private _extraKeyProviders: Set<AparteKeyProvider> = new Set();
    private _locale: AparteLocale = APARTE_DEFAULT_LOCALE;
    private _actions: AparteAction[] = [];
    private _listeners: Set<() => void> = new Set();

    // AI Provider Management (BYORK)
    private _aiProviders: Map<string, AparteAIProvider> = new Map();
    /**
     * What `refreshProviderModels()` last brought back, per provider.
     *
     * `getCurrentModel()` reads it beside `provider.getModels()`, the SYNCHRONOUS,
     * hand-declared list, which every preset of `@aparte/provider-openai-compat`
     * leaves empty because a compat endpoint's list is fetched at runtime. Without
     * the fetched list the current model resolves to `undefined`, and its declared
     * capabilities are unknown: `AparteClient._toolsForCurrentModel()` still sends the
     * tools then, and it is the fetched list that lets a model which declares no
     * `function_calling` be honoured.
     */
    private _fetchedModels: Map<string, AparteAIModel[]> = new Map();
    private _modelConfig: AparteModelConfig = {};
    /** Opt-in: gate the composer (block send + grey out) until a model is selected. */
    private _requireModelSelection = false;
    private _queueWhileStreaming = false;
    private _autoReply = true;
    private _autoReplyByConversation = new Map<string, boolean>();
    /** Host policy for the elicitation panel's free-text escape — see {@link setElicitationOptions}. */
    private _elicitationAllowOther = true;
    private _elicitationLayout: 'stepped' | 'stacked' = 'stepped';
    /** Whether a single choice answers on the click (buttons) or keeps its radios + the composer's button. */
    private _elicitationAnswerOnClick = true;
    private _elicitationFieldRenderer?: AparteElicitationFieldRenderer | undefined;
    // Transport: where chat requests go + how auth is handled (AparteDirectTransport = browser-direct).
    private _transport: AparteTransport = new AparteDirectTransport();
    private _modelPreferenceProvider?: AparteModelPreferenceProvider;
    // Per-call approval policy (a mode: plan / ask / auto). `null` = the tools' own flags.
    private _approvalPolicy: AparteApprovalPolicy | null = null;
    // What makes the context smaller — `@aparte/plugin-compaction` registers itself here. `null` = nothing does.
    private _compactor: AparteCompactor | null = null;

    // Conversation persistence (optional, agnostic)
    private _conversationManager?: AparteConversationManager;

    /*
     * Human-in-the-loop: presents typed input requests (ask_user, tool approval,
     * forms). Registered by the `<aparte-elicitation>` Web Component.
     *
     * A STACK, not one slot, and that is the fix for two real failures. Since
     * `<aparte-elicitation>` entered `<aparte-chat>`'s default composition, two plain
     * `<aparte-chat>` elements on a page each register one on the same global config:
     *
     *   - the second clobbered the first, so chat A's approval opened under chat B, and
     *     answering it under B decided A's tool call;
     *   - and when B unmounted it cleared the slot, leaving chat A mounted with a
     *     perfectly good presenter that never re-registered — every later approval and
     *     every `ask_user` in A rejected `no-presenter` for the life of the page,
     *     silently, because the warning fires at most once per config.
     *
     * Each entry carries the element that registered it, so a request naming a `target`
     * is routed to the presenter in the SAME chat, as `AparteElicitationRequest.target`
     * documents ("used to resolve WHICH instance presents").
     */
    private _elicitationPresenters: Array<{ fn: AparteElicitationPresenter; owner?: HTMLElement }> = [];
    /** See {@link observeElicitations}. */
    private _elicitationObservers = new Set<(pending: AparteElicitationPending) => void>();
    /** Warn once per config, not once per request — a tool loop can ask repeatedly. */
    private _warnedNoPresenter = false;
    /**
     * The tail of the queue of requests waiting for the human, or `null` when none is.
     *
     * One request reaches the presenter at a time — not because a presenter could not
     * cope, but because the COMPOSER cannot: it has one panel slot, and a second
     * request would clobber the first's DOM. A second request WAITS: answering it
     * `cancel` on the spot would be a refusal invented for a question nobody was ever
     * shown.
     *
     * Here rather than in the presenter because this is the only place that sees
     * EVERY request whatever raised it — a tool handler, an app's own button, the
     * tool-approval gate. A custom presenter registered by a consumer gets the same
     * protection for free.
     */
    private _elicitationQueue = new Map<HTMLElement | null, Promise<void>>();

    // Tool Registry
    private _tools: Map<string, { tool: AparteTool; handler: AparteToolHandler }> = new Map();
    // By exact name, pattern or '*' — see `tool-table.ts` for the one resolution rule.
    private _toolRenderers = new ToolTable<AparteToolRenderer>();
    /** {@link overrideToolRenderer}'s stacks: what each matcher held below every override. */
    /** Per matcher: what it held below every override, then one entry per override — an object of its own, so two overrides of the same renderer are told apart. */
    private _toolRendererOverrides = new Map<string, Array<{ renderer: AparteToolRenderer | undefined }>>();
    /** Bumped by `reset()`: a restore function from before it must not undo what came after. */
    private _overrideGeneration = 0;
    private _toolDisplays = new ToolTable<AparteToolDisplay>();
    /** By activity type — see {@link registerActivityRenderer}. */
    private _activityRenderers = new Map<string, AparteActivityRenderer>();
    /** What a plugin says about a call, read after the app's display — see {@link setToolLineProvider}. */
    private _toolLineProvider: ((segment: AparteToolCallSegment) => AparteToolLine | undefined) | null = null;
    /** Providers added with `registerToolLineProvider`, asked in the order they were added. */
    private _extraToolLineProviders: Array<(segment: AparteToolCallSegment) => AparteToolLine | undefined> = [];
    /** What a step is called on screen, by the name the run announces — see {@link registerStepLabel}. One entry per registration, so each remover takes back its own. */
    private _stepLabels = new Map<string, { label: AparteStepLabel }>();
    /** Tagged blocks the stream parser recognises in the prose — see {@link registerStreamBlock}. */
    private _streamBlocks: Map<string, AparteStreamBlock> = new Map();
    private _segmentDefaults: Map<string, AparteSegmentDefaults> = new Map();
    /** One entry per registration, so each remover takes back its own — see {@link observeRunEvents}. */
    private _runEventObservers: Array<{ fn: AparteRunEventObserver }> = [];

    // Host handlers — what the app declares it can actually complete.
    private _hostHandlers: AparteHostHandlersConfig = { ...APARTE_DEFAULT_HOST_HANDLERS };

    // Bubble Actions — APARTE_DEFAULT_BUBBLE_ACTIONS is the single source of truth
    // (init here, restored by reset(), and the fallback in getBubbleActions()).
    private _bubbleActionsConfig: AparteBubbleActionsConfig = { ...APARTE_DEFAULT_BUBBLE_ACTIONS };
    private _turnSummary: AparteTurnSummaryOptions | null = null;
    private _streamingCaret = false;
    private _dateSeparators = false;

    // ─────────────────────────────────────────────────────────────────────────
    // Provider Setters (Dependency Injection)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register a custom action button. `zones` places it in the message (bubble)
     * toolbar. Re-registering the same id overwrites it. Notifies mounted elements
     * so they re-render. A button in the composer is an `<aparte-composer-action>`
     * element you write in your markup, not a registry entry.
     */
    registerAction(action: AparteAction): void {
        const existing = this._actions.findIndex(a => a.id === action.id);
        if (existing !== -1) {
            console.warn(`[AparteConfig] Action with ID "${action.id}" already registered. Overwriting.`);
            this._actions[existing] = action;
        } else {
            this._actions.push(action);
        }
        this._notify();
    }

    /** All registered actions for a zone, sorted by `order` (lower first). */
    getActions(zone: AparteActionZone): AparteAction[] {
        return this._actions
            .filter(a => a.zones.includes(zone))
            .sort((a, b) => (a.order || 0) - (b.order || 0));
    }

    /** Remove a custom action by id (from every zone); notifies mounted elements if it existed. */
    unregisterAction(id: string): void {
        const before = this._actions.length;
        this._actions = this._actions.filter(a => a.id !== id);
        if (this._actions.length !== before) this._notify();
    }

    /**
     * Configure which action buttons appear in message bubbles.
     * Unset keys keep their defaults — see {@link APARTE_DEFAULT_BUBBLE_ACTIONS}: none, so
     * a message carries no button until you turn one on.
     *
     * @example
     * aparteGlobalConfig.setBubbleActions({ copy: true })              // core copies on its own
     * aparteGlobalConfig.setBubbleActions({ retry: true, edit: true }) // you run AparteClient
     * aparteGlobalConfig.setBubbleActions({ feedback: true })          // you listen for aparte-feedback; calls merge, so copy stays on
     * // Explicit per-role ordered sets (replace the flag defaults for that role):
     * aparteGlobalConfig.setBubbleActions({ user: ['edit', 'copy'], assistant: ['copy', 'thumbUp', 'thumbDown', 'retry'] })
     */
    setBubbleActions(config: AparteBubbleActionsConfig): void {
        this._bubbleActionsConfig = { ...this._bubbleActionsConfig, ...config };
        this._notify();
    }

    /**
     * Fold the steps of a reply behind one line: a run of reasoning and tool calls between two
     * pieces of text becomes "Worked 9 s · 7 tools", which opens on the usual rows. A call
     * waiting for approval, a call that failed and a tool drawn by its own renderer stay out
     * of the fold. Off by default; `false` turns it off again.
     *
     * @example
     * aparteGlobalConfig.setTurnSummary(true);
     * aparteGlobalConfig.setTurnSummary({ openWhileRunning: true }); // watch the steps, folded at the end
     */
    setTurnSummary(options: AparteTurnSummaryOptions | boolean): void {
        this._turnSummary = options === false ? null : options === true ? {} : options;
        bumpRenderingVersion(this);
        this._notify();
    }

    /** Draw a blinking caret where the words of a reply are arriving. Off by default. */
    setStreamingCaret(on: boolean): void {
        this._streamingCaret = on;
        this._notify();
    }

    getStreamingCaret(): boolean {
        return this._streamingCaret;
    }

    /** Draw the date above the first message of each day. Off by default. */
    setDateSeparators(on: boolean): void {
        this._dateSeparators = on;
        this._notify();
    }

    getDateSeparators(): boolean {
        return this._dateSeparators;
    }

    /** The options {@link setTurnSummary} left, or null when replies are not folded. */
    getTurnSummary(): Readonly<AparteTurnSummaryOptions> | null {
        return this._turnSummary;
    }

    /**
     * Declare which host-dependent affordances your app handles. Core renders the
     * trigger only for the ones you claim — see {@link AparteHostHandlersConfig}.
     *
     * @example
     * aparteGlobalConfig.setHostHandlers({ attachmentPreview: true });
     */
    setHostHandlers(config: AparteHostHandlersConfig): void {
        this._hostHandlers = { ...this._hostHandlers, ...config };
        this._notify();
    }

    /** Returns the resolved host-handler declarations (undeclared = false). */
    // `Required<...>` rather than a hand-written shape: the previous signature
    // listed the three keys literally, so adding a fourth to the interface left
    // this method silently returning a type without it — the caller's read did not
    // even typecheck. Derived from the interface, a new declaration cannot be
    // forgotten here.
    getHostHandlers(): Required<AparteHostHandlersConfig> {
        return {
            attachmentPreview: this._hostHandlers.attachmentPreview ?? APARTE_DEFAULT_HOST_HANDLERS.attachmentPreview,
            filePreview: this._hostHandlers.filePreview ?? APARTE_DEFAULT_HOST_HANDLERS.filePreview,
        };
    }

    /** Returns the resolved bubble actions config (flag defaults applied; per-role sets passed through). */
    getBubbleActions(): {
        copy: boolean;
        retry: boolean;
        edit: boolean;
        feedback: boolean;
        info: boolean;
        feedbackReasons?: readonly string[];
        user?: AparteBubbleActionName[];
        assistant?: AparteBubbleActionName[];
    } {
        return {
            copy: this._bubbleActionsConfig.copy ?? APARTE_DEFAULT_BUBBLE_ACTIONS.copy,
            retry: this._bubbleActionsConfig.retry ?? APARTE_DEFAULT_BUBBLE_ACTIONS.retry,
            edit: this._bubbleActionsConfig.edit ?? APARTE_DEFAULT_BUBBLE_ACTIONS.edit,
            feedback: this._bubbleActionsConfig.feedback ?? APARTE_DEFAULT_BUBBLE_ACTIONS.feedback,
            info: this._bubbleActionsConfig.info ?? APARTE_DEFAULT_BUBBLE_ACTIONS.info,
            feedbackReasons: this._bubbleActionsConfig.feedbackReasons,
            user: this._bubbleActionsConfig.user,
            assistant: this._bubbleActionsConfig.assistant,
        };
    }

    /**
     * Set a custom Markdown renderer (e.g., marked, maritime-it)
     */
    setMarkdownProvider(fn: AparteMarkdownProvider): void {
        this._markdownProvider = fn;
        this._reportedFailures.clear();
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * Set an incremental (streaming) Markdown renderer provider. Optional —
     * when set, the chat bubble uses it to render the assistant message
     * token-by-token DURING streaming (incremental parse + DOM append, O(n)),
     * instead of re-parsing the whole string on every token. With no one-shot
     * `setMarkdownProvider` registered, it also renders a COMPLETE string
     * (`renderMarkdown`): a restored reply, a non-streaming provider's answer, a
     * stored segment — so a reply renders the same however it arrived. A registered
     * one-shot provider takes over for those, and re-renders the finished message
     * at full fidelity.
     */
    setStreamingMarkdownProvider(fn: AparteStreamingMarkdownProvider): void {
        this._streamingMarkdownProvider = fn;
        this._reportedFailures.clear();
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * Create an incremental Markdown renderer bound to `target`, or `null` when
     * no streaming-markdown provider is registered (the caller then falls back
     * to the one-shot `renderMarkdown`).
     */
    createStreamingMarkdownRenderer(target: HTMLElement): AparteStreamingMarkdownRenderer | null {
        return this._streamingMarkdownProvider ? this._streamingMarkdownProvider(target) : null;
    }

    /**
     * Set a custom Syntax Highlighter (e.g., prism, highlight.js, shiki)
     * Supports both synchronous and asynchronous renderers.
     */
    setHighlightProvider(fn: AparteHighlightProvider): void {
        this._highlightProvider = fn;
        this._reportedFailures.clear();
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * Whether a syntax-highlight provider is registered. Lets consumers (e.g.
     * the bubble) skip the highlight pass — and avoid replacing already-rendered
     * code blocks with the plain fallback — when no highlighter is installed.
     */
    hasHighlightProvider(): boolean {
        return !!this._highlightProvider;
    }

    /**
     * Draw a language — `math`, `mermaid` — wherever it appears in a reply, whichever
     * Markdown provider produced it. Messages already on screen are drawn again.
     *
     * @returns a disposer that removes the renderer, if it is still the one registered.
     * @example aparteGlobalConfig.registerCodeLanguageRenderer({ languages: ['math'], render: ({ source }) => katex.renderToString(source) });
     */
    registerCodeLanguageRenderer(renderer: AparteCodeLanguageRenderer): () => void {
        const languages = renderer.languages.map((l) => l.toLowerCase());
        for (const language of languages) this._codeLanguageRenderers.set(language, renderer);
        bumpRenderingVersion(this);
        this._notify();
        return () => {
            let removed = false;
            for (const language of languages) {
                if (this._codeLanguageRenderers.get(language) !== renderer) continue;
                this._codeLanguageRenderers.delete(language);
                removed = true;
            }
            if (!removed) return;
            bumpRenderingVersion(this);
            this._notify();
        };
    }

    /** The renderer registered for `language`, if any. */
    getCodeLanguageRenderer(language: string): AparteCodeLanguageRenderer | undefined {
        return this._codeLanguageRenderers.get(language.toLowerCase());
    }

    /** Whether a renderer is registered for `language`, or for any language when none is given. */
    hasCodeLanguageRenderer(language?: string): boolean {
        return language === undefined
            ? this._codeLanguageRenderers.size > 0
            : this._codeLanguageRenderers.has(language.toLowerCase());
    }

    /**
     * Replace or disable the HTML sanitizer applied to markdown/highlight
     * provider output before it is injected into the DOM. Defaults to a built-in
     * zero-dependency allowlist sanitizer.
     *
     * The function you pass REPLACES the built-in one, chat rules included: no
     * `aparte-` classes, no layout styles, no form controls. DOMPurify's defaults hold
     * none of the three, so chain it in front of `defaultSanitizer` rather than in its
     * place (the example below). Where a link opens ({@link AparteConfig.setLinkTarget | setLinkTarget})
     * and which pictures load ({@link AparteConfig.setImagePolicy | setImagePolicy}) are
     * applied after it, whichever it is.
     *
     * @param sanitizer A sanitizer function, or `null` to DISABLE sanitization.
     *   Disabling exposes you to XSS from LLM-authored content — only do so for
     *   content you fully trust and have already sanitized upstream. `null` prints
     *   a console warning, once.
     * @example aparteGlobalConfig.setHtmlSanitizer((html) => defaultSanitizer(DOMPurify.sanitize(html)));
     */
    setHtmlSanitizer(sanitizer: AparteSanitizer | null): void {
        // The same one again changes nothing, so it redraws nothing and tells no listener.
        if (sanitizer === this._sanitizer) return;
        if (sanitizer === null) {
            // Passing null is a legitimate choice — an app that fully trusts its
            // own pipeline, or one swapping in DOMPurify at a different layer. But
            // it turns every renderer in this library into a raw `innerHTML` sink
            // for model output, and it used to happen in complete silence, which
            // is indistinguishable from a typo or a half-finished migration. One
            // line in the console, once, so the decision is visible where it takes
            // effect rather than only where it was written.
            console.warn(
                '[aparte] HTML sanitization is now DISABLED (setHtmlSanitizer(null)). '
                + 'Model-authored HTML will be inserted verbatim. Pass a sanitizer '
                + '(defaultSanitizer, or DOMPurify chained before it) unless you sanitize upstream yourself.',
            );
        }
        this._sanitizer = sanitizer;
        // What is on screen went through the previous sanitizer: draw it again.
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * Run the active sanitizer over provider-produced HTML, then take off the `data-*` attributes that a script
     * of your page would obey (`data-bs-dismiss`, `data-turbo-method`…), then the link target
     * ({@link AparteConfig.setLinkTarget | setLinkTarget}): every link gets the `target` and
     * `rel` it opens with; then the image policy ({@link AparteConfig.setImagePolicy | setImagePolicy}):
     * a picture the policy does not let load comes back as a link that loads it on a click.
     * Public so a streaming-markdown provider (which appends DOM directly, bypassing
     * `renderMarkdown`) can apply the same rules. Both run whichever sanitizer is set, none
     * included, so replacing it does not send a reply's links back into the chat's own frame,
     * nor turn its pictures back into requests the reader never made.
     *
     * @param options.from `'app'` for markup your own code wrote around what the model gave, as a tool's
     *   `details` does: it keeps those `data-*` attributes. `'model'`, the default, is a reply.
     */
    sanitizeHtml(html: string, { from = 'model' }: { from?: 'model' | 'app' } = {}): string {
        const safe = this._sanitizer ? this._sanitizer(html) : html;
        const clean = this._sanitizer && from === 'model' ? dropScriptCommands(safe) : safe;
        // Links before pictures: the link a held picture becomes is core's, not the model's.
        const linked = applyLinkTarget(clean, this._linkTarget);
        return applyImagePolicy(linked, (url) => this.decideImage(url), () => this._heldImageWords());
    }

    /**
     * Which pictures a model or a tool chose load before the reader asks — in a reply's
     * Markdown, in a card, in a tool's details. By default only `data:` and `blob:` pictures,
     * which make no request: any other is held, drawn as a small link that says where it would
     * load from, and loads in place when the reader clicks it.
     *
     * The reason is that a picture fetches its address the moment it is shown, and a
     * prompt-injected model can write the conversation into that address. Name what you trust:
     *
     * - a list — `'self'` for the page's own origin, an origin (`'https://cdn.example.com'`),
     *   or `'*'` for every picture;
     * - a function, which gets the picture's address (resolved against the page) and answers
     *   `'load'`, `'hold'` or `'drop'`.
     *
     * Every picture that loads goes with `referrerpolicy="no-referrer"`. What is on screen is
     * drawn again under the new policy. A CSP `img-src` is the stronger rule beside this one:
     * it also checks where a redirect leads, which no script on the page can see.
     *
     * @example aparteGlobalConfig.setImagePolicy(['self', 'https://cdn.example.com']);
     * @example aparteGlobalConfig.setImagePolicy((url) => url.startsWith('https://images.example.com/') ? 'load' : 'hold');
     */
    setImagePolicy(policy: AparteImagePolicy): void {
        // Any call names the policy, the default included: `setImagePolicy([])` keeps every
        // picture held and silences the console note `decideImage` writes otherwise.
        this._imagePolicyNamed = true;
        // The same rule again changes nothing, so it redraws nothing: a framework that sets it
        // on every render with a list literal would otherwise redraw every message each time.
        if (sameImagePolicy(policy, this._imagePolicy)) return;
        // A copy of a list: the app editing its own array afterwards changes nothing here.
        this._imagePolicy = typeof policy === 'function' ? policy : [...policy];
        this._imageDecider = compileImagePolicy(policy);
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * What the picture at `url` does under this config's image policy: `'load'`, `'hold'`
     * (shown as a link that loads it on a click) or `'drop'`. For a plugin that draws pictures
     * itself, as `@aparte/plugin-cards` does: ask before setting a `src`, because setting it is
     * the request.
     */
    decideImage(url: string): AparteImageDecision {
        const decision = decideImageAddress(this._imageDecider, url, shownImagesOf(this));
        if (decision === 'hold') this._noteHeldImage(url);
        return decision;
    }

    /**
     * The first picture the default policy holds, said once to the developer. A picture that
     * waits for a click with nothing in the console reads as a broken image to whoever wrote
     * the app, and the line that changes it cannot be guessed. Silent once the app names a
     * policy, whatever it is: `setImagePolicy([])` keeps the default and the silence.
     */
    private _noteHeldImage(url: string): void {
        if (this._imagePolicyNamed || heldImageNoted) return;
        heldImageNoted = true;
        console.warn(
            `[aparte] A picture from ${imageHost(url)} waits for the reader's click: pictures a model or a tool chose `
            + 'load only from the sources the app allows. To load yours, call '
            + "aparteGlobalConfig.setImagePolicy(['https://cdn.example.com']); to keep holding them without this note, "
            + 'setImagePolicy([]). Why: https://apartejs.dev/guides/markdown/#pictures-a-reply-can-load',
        );
    }

    /**
     * The reader chose to see the picture at `url`: from now on it loads wherever this
     * config's image policy would only have held it (a picture the policy drops stays
     * dropped). Core calls it when a held picture's link is clicked; a plugin calls it from
     * its own "Show images", then draws again. Nothing on screen is redrawn by this call.
     */
    showImage(url: string): void {
        rememberShownImage(this, url);
    }

    /** What a held picture says, in this config's language. */
    private _heldImageWords(): HeldImageWords {
        return {
            load: (host) => this.t('imageLoad').replace('{host}', () => host),
            named: (host, alt) => this.t('imageLoadNamed').replace('{host}', () => host).replace('{alt}', () => alt),
            icon: this.getIcon('image'),
        };
    }

    /**
     * Where the links a reply holds open — in its Markdown, its sources, a document it wrote.
     * `'new-tab'`, the default, opens every one in a new tab, same-site ones included;
     * `'external-only'` opens a link to another site in a new tab and keeps a same-site one in
     * the page, as before 1.9. Either way a link to `#…`, `mailto:`, `tel:` or `sms:` is left as
     * written, a new tab goes with `rel="noopener noreferrer"`, and the `target` the model wrote
     * does not choose. What is on screen is drawn again.
     *
     * In a single-page app or an Electron window, a same-site link followed in place replaces
     * the whole app, the conversation with it. To route a link yourself — your router, a pane,
     * the system browser — cancel the chat's `aparte-link-click`, whichever mode is set.
     *
     * @example aparteGlobalConfig.setLinkTarget('external-only');
     */
    setLinkTarget(mode: AparteLinkTarget): void {
        // The same mode again changes nothing, so it redraws nothing.
        if (mode === this._linkTarget) return;
        this._linkTarget = mode;
        bumpRenderingVersion(this);
        this._notify();
    }

    /** Where the links a reply holds open: {@link AparteConfig.setLinkTarget | setLinkTarget}'s mode, `'new-tab'` by default. */
    getLinkTarget(): AparteLinkTarget {
        return this._linkTarget;
    }

    /**
     * Where a link to `href` opens under this config's link target: `{ target: '_blank', rel:
     * 'noopener noreferrer' }` for a new tab, `{}` for the page itself. For a plugin that draws
     * links itself, as `@aparte/plugin-streaming-markdown` does: set what it returns, and no
     * `target` of your own. It does not judge whether the address is safe to link —
     * `isSafeUrl` does.
     *
     * @example
     * const link = document.createElement('a');
     * link.href = url;
     * Object.assign(link, aparteGlobalConfig.decideLink(url));
     */
    decideLink(href: string): AparteLinkDecision {
        return linkDecision(this._linkTarget, href);
    }

    /**
     * Set the system prompt template. Supports `{{key}}` placeholders resolved via setSystemPromptVarsProvider.
     * Pass undefined to clear.
     */
    setSystemPrompt(template: string | undefined): void {
        this._systemPromptTemplate = template;
    }

    /** Get the raw system prompt template (with unresolved placeholders). */
    getSystemPromptTemplate(): string | undefined {
        return this._systemPromptTemplate;
    }

    /**
     * Register a function that returns a map of variable name → value.
     * Called at request time to resolve `{{key}}` placeholders in the system prompt.
     * Example: () => ({ 'settings.lang': 'French' })
     */
    setSystemPromptVarsProvider(fn: AparteSystemPromptVarsProvider): void {
        this._systemPromptVarsProvider = fn;
    }

    /**
     * Resolve the system prompt template by substituting all `{{key}}` placeholders.
     * Returns null if no template is set or the template is empty after trimming.
     */
    resolveSystemPrompt(): string | null {
        if (!this._systemPromptTemplate?.trim()) return null;
        const vars = this._systemPromptVarsProvider ? this._systemPromptVarsProvider() : {};
        const resolved = this._systemPromptTemplate.replace(/\{\{([^}]+)\}\}/g, (_, key) => vars[key.trim()] ?? '');
        return resolved.trim() || null;
    }

    /**
     * Set a custom Icon provider (e.g., Lucide, FontAwesome, Material). It replaces the
     * whole set, icons added with `registerIcons` included; a name it leaves out keeps
     * core's drawing.
     * @param provider Object implementing AparteIconProvider interface
     */
    setIconProvider(provider: AparteIconProvider): void {
        this._iconProvider = provider;
        // Notify so already-rendered components (bubble action bars, composer
        // controls re-rendered by consumers) can pick up the new icon set —
        // e.g. a live skin switch. setBubbleActions already notifies.
        this._notify();
    }

    /**
     * Add icons to the set, or redraw some of it, keeping the others. A name core does not
     * draw is welcome: an action's `icon`, `<aparte-composer-action icon>` and
     * `<aparte-icon name>` then find it. To type such a name, merge it into
     * `AparteIconProvider`: `declare module '@aparte/core' { interface AparteIconProvider { share?: () => string } }`.
     *
     * @example
     * aparteGlobalConfig.registerIcons({ share: () => '<svg class="aparte-icon" viewBox="0 0 24 24">…</svg>' });
     * aparteGlobalConfig.registerAction({ id: 'share', icon: 'share', label: 'Share', zones: ['bubble'] });
     */
    registerIcons(icons: Record<string, () => string>): void {
        // Layered over the provider rather than spread from it: a spread keeps own properties
        // only, and a provider written as a class draws from its prototype. One layer: a later
        // call adds to it (a plugin registering on each mount, a hot reload, call it often).
        const current = this._iconProvider;
        if (current && iconLayers.has(current)) {
            Object.assign(current, icons);
        } else {
            const layer = Object.assign(Object.create(current ?? null) as object, icons);
            iconLayers.add(layer);
            this._iconProvider = layer as AparteIconProvider;
        }
        this._notify();
    }


    /**
     * The icon set as a **complete** provider: every name resolves, falling back
     * to `APARTE_DEFAULT_ICON_FALLBACKS` for anything the registered provider doesn't
     * implement. Callers (bubble action bar, composer controls) can therefore
     * invoke `icons.copy()` unconditionally.
     *
     * A registered provider may implement only a subset of the names; the missing ones
     * fall back, so `icons.retry()` never throws "is not a function".
     */
    getIconProvider(): Required<Pick<AparteIconProvider, AparteCoreIconName>> & AparteIconProvider {
        const registered = this._iconProvider;
        const complete: Record<string, () => string> = {};
        for (const name of Object.keys(APARTE_DEFAULT_ICON_FALLBACKS) as AparteCoreIconName[]) {
            complete[name] = drawingOf(registered, name) ?? (() => APARTE_DEFAULT_ICON_FALLBACKS[name]);
        }
        // And the names core does not draw, so an action keyed on one finds it. A merged
        // name stays optional in the type: only the configs it was registered on hold it.
        for (const name of namesOf(registered)) {
            const fn = drawingOf(registered, name);
            if (fn && !(name in complete)) complete[name] = fn;
        }
        return complete as unknown as Required<Pick<AparteIconProvider, AparteCoreIconName>> & AparteIconProvider;
    }

    /**
     * Set a custom avatar renderer. Lets framework consumers (Angular,
     * React, Vue, …) mount live components in place of the default
     * avatar text/image. Cleared by passing `null`.
     */
    setAvatarProvider(provider: AparteAvatarProvider | null): void {
        this._avatarProvider = provider ?? undefined;
        // Notify like every other live-renderer swap so mounted bubbles re-render.
        this._notify();
    }

    /** Returns the registered avatar provider, or null if none. */
    getAvatarProvider(): AparteAvatarProvider | null {
        return this._avatarProvider ?? null;
    }

    /**
     * Set a custom typing-indicator renderer. Replaces the inner markup of
     * `<aparte-chat-status>` (avatar + animated dots + text) while the element keeps
     * owning show/hide. Return a string or an HTMLElement. Cleared by passing
     * `null`. Notifies mounted components so a live skin switch re-renders.
     */
    setStatusRenderer(renderer: AparteStatusRenderer | null): void {
        this._statusRenderer = renderer ?? undefined;
        this._notify();
    }

    /** Returns the registered status renderer, or null if none. */
    getStatusRenderer(): AparteStatusRenderer | null {
        return this._statusRenderer ?? null;
    }

    /**
     * Set a custom error renderer. Drives the content of error bubbles (the
     * built-in `error` segment) — return a string or an HTMLElement, e.g. a
     * friendly message with a retry button. The bubble also carries `data-error`
     * on its `.aparte-message` while errored, for CSS theming. Cleared with `null`.
     * Notifies mounted components so a live change re-renders.
     */
    setErrorRenderer(renderer: AparteErrorRenderer | null): void {
        this._errorRenderer = renderer ?? undefined;
        this._notify();
    }

    /** Returns the registered error renderer, or null if none. */
    getErrorRenderer(): AparteErrorRenderer | null {
        return this._errorRenderer ?? null;
    }

    /**
     * Set a custom attachment renderer. Replaces the chip rendered for each
     * attachment on a user message (default: image thumbnail / file chip) — return
     * a string or an HTMLElement, e.g. a PDF preview. You own the interactions for
     * custom output (see {@link AparteAttachmentRenderer}). Cleared with `null`.
     * Notifies mounted components so a live change re-renders.
     */
    setAttachmentRenderer(renderer: AparteAttachmentRenderer | null): void {
        this._attachmentRenderer = renderer ?? undefined;
        this._notify();
    }

    /** Returns the registered attachment renderer, or null if none. */
    getAttachmentRenderer(): AparteAttachmentRenderer | null {
        return this._attachmentRenderer ?? null;
    }

    /**
     * Set a custom sibling (branch) position indicator. Replaces the `‹ N / M ›`
     * counter between the prev/next arrows — e.g. dots. Return a string or an
     * HTMLElement (see {@link AparteSiblingNavRenderer}); the arrows keep their
     * behavior. Cleared with `null`. Notifies mounted components.
     */
    setSiblingNavRenderer(renderer: AparteSiblingNavRenderer | null): void {
        this._siblingNavRenderer = renderer ?? undefined;
        this._notify();
    }

    /** Returns the registered sibling-nav renderer, or null if none. */
    getSiblingNavRenderer(): AparteSiblingNavRenderer | null {
        return this._siblingNavRenderer ?? null;
    }

    /**
     * Set a custom bubble shell renderer (advanced) — replaces the structural
     * skeleton of `<aparte-chat-bubble>` while keeping its behavior. The shell must
     * honor the class-hook contract (root `.aparte-message`, region hooks) — see
     * {@link AparteBubbleShellRenderer}. For a fully custom element use `renderBubble`
     * (wrapper) instead. Cleared with `null`. Notifies mounted components.
     */
    setBubbleShellRenderer(renderer: AparteBubbleShellRenderer | null): void {
        this._bubbleShellRenderer = renderer ?? undefined;
        this._notify();
    }

    /** Returns the registered bubble-shell renderer, or null if none. */
    getBubbleShellRenderer(): AparteBubbleShellRenderer | null {
        return this._bubbleShellRenderer ?? null;
    }

    /**
     * Set the current locale
     * @param locale AparteLocale object defining all strings
     */
    setLocale(locale: AparteLocale & AparteLocaleExtensions): void {
        this._locale = locale;
        // A runtime language switch must propagate to already-mounted components,
        // same as every other live setter.
        this._notify();
    }

    /**
     * Restore the built-in English locale (the same `APARTE_DEFAULT_LOCALE` core ships
     * with). Counterpart of {@link setLocale} for language toggles — avoids
     * having to import `APARTE_DEFAULT_LOCALE` yourself.
     */
    resetLocale(): void {
        this._locale = APARTE_DEFAULT_LOCALE;
        this._notify();
    }

    /**
     * Get the current locale.
     *
     * Typed as the closed list PLUS the open half, and the asymmetry is the point:
     * `t()` keys on `AparteLocale` alone — a typo there is a compile error — while a
     * plugin reading its OWN key off this object gets `string | undefined` and
     * supplies its own default at the call site.
     *
     * `t()` is the one that has to be narrow, because it is the one that fails
     * silently: it returns `''` for a key nobody declared, and an empty label is
     * invisible on screen and in the console. A misspelt read here is `undefined`,
     * which the `?? 'fallback'` every caller already writes turns into the default.
     */
    getLocale(): AparteLocale & AparteLocaleExtensions {
        return this._locale;
    }

    /**
     * Extend the current locale with partial translations.
     * Useful for plugins to register their own strings.
     * @param translations Partial locale object to merge
     */
    extendLocale(translations: Partial<AparteLocale> & AparteLocaleExtensions): void {
        this._locale = { ...this._locale, ...translations };
        this._notify();
    }

    /**
     * An icon's markup by name: the registered drawing, else core's. A name neither holds
     * returns `undefined` — core's names always resolve, and a name merged into
     * `AparteIconProvider` stays possibly `undefined`: only the configs it was registered on
     * draw it.
     */
    getIcon(name: AparteCoreIconName): string;
    getIcon(name: string): string | undefined;
    getIcon(name: string): string | undefined {
        const icon = drawingOf(this._iconProvider, name);
        if (icon) return icon();
        // Own names only for the fallbacks: an attribute spelled `constructor` or `toString`
        // would otherwise read the object's prototype and print a function.
        return Object.prototype.hasOwnProperty.call(APARTE_DEFAULT_ICON_FALLBACKS, name)
            ? (APARTE_DEFAULT_ICON_FALLBACKS as Record<string, string>)[name]
            : undefined;
    }

    /**
     * Set a custom Key provider (e.g., AparteVault override)
     */
    setKeyProvider(provider: AparteKeyProvider): void {
        this._keyProvider = provider;
    }

    /**
     * Add a key source beside the one {@link AparteConfig.setKeyProvider | setKeyProvider()}
     * holds, and return the function that removes it. The sources are asked in the order they
     * were added, then `setKeyProvider`'s, and the first answer wins. `AparteClient`'s
     * `keyResolver` is registered this way, so the model selector can list a cloud provider's
     * models too. Each call is a source of its own, even with the same function.
     * @example
     * const release = aparteGlobalConfig.registerKeyProvider((providerId) =>
     *     providerId === 'openrouter' ? localStorage.getItem('openrouter-key') : undefined);
     * // when what owns the key goes away:
     * release();
     */
    registerKeyProvider(provider: AparteKeyProvider): () => void {
        // A source on the CONFIG, not an answer from the client: the model selector reads
        // keys through `refreshProviderModels`, and a page with no client still lists models.
        // Wrapped, so the same function handed in twice is two sources: two panes sharing one
        // resolver are two mounts, and the first to unmount must not take the other's key.
        const entry: AparteKeyProvider = (providerId) => provider(providerId);
        this._extraKeyProviders.add(entry);
        return () => { this._extraKeyProviders.delete(entry); };
    }

    /**
     * The credentials for a provider: a key, or the `{ apiKey, endpoint }` record
     * the transport and `fetchModels` both read.
     *
     * ONE resolution order, so the chat and the model list cannot disagree about
     * what an endpoint is: a registered resolver (`AparteClient`'s `keyResolver`)
     * first — which is the precedence the client has always documented — then
     * `setKeyProvider`.
     *
     * Registered sources answer NEWEST first. A page that mounts a second chat, or
     * remounts one to swap its options — the swap the wrappers document — leaves
     * more than one source here, and insertion order made the first resolver the
     * page ever registered answer for every later one, so the key could not be
     * changed. The snapshot is deliberate too: a source torn down while an earlier
     * one is being awaited must not shift the iteration underneath it.
     */
    async getKey(providerId: string): Promise<string | Record<string, string> | undefined> {
        for (const provider of [...this._extraKeyProviders].reverse()) {
            const resolved = await provider(providerId);
            if (resolved) return resolved;
        }
        if (this._keyProvider) {
            return await this._keyProvider(providerId) || undefined;
        }
        return undefined;
    }

    /**
     * Fetch a provider's models, with the key and endpoint its key sources answer, so a
     * component that lists models never handles a key. The list is kept, and
     * `getCurrentModel()` reads the selected model's capabilities from it. Answers `[]` for an
     * unknown provider, one with no `fetchModels`, or a fetch that fails (with a console warning).
     */
    async refreshProviderModels(providerId: string): Promise<AparteAIModel[]> {
        const provider = this._aiProviders.get(providerId);
        if (!provider || !provider.fetchModels) return [];

        try {
            // The whole answer, not just a key: `{ apiKey, endpoint }` is what a
            // consumer pointing a preset at their own host configures, and
            // `fetchModels` reads the endpoint off it. May be undefined for keyless
            // local providers (e.g. LM Studio) — the provider handles that.
            const auth = await this.getKey(providerId);
            const models = await provider.fetchModels(auth);
            // A provider answers `[]` when its fetch fails (openai-compat catches and says so
            // on the console): that is not a server with no models, and wiping the list
            // already held would take the selected model's capabilities with it.
            const held = this._fetchedModels.get(providerId);
            if (models.length === 0 && held?.length) return held;
            const windowBefore = this.getCurrentModel()?.contextWindow;
            const levelsBefore = JSON.stringify(this.getCurrentModel()?.reasoning);
            // Cached so `getCurrentModel()` can see it: a fetched list is the only
            // list a compat endpoint has, and capabilities are read off the model.
            this._fetchedModels.set(providerId, models);
            // A window that appears — a local server that had not loaded the model when the
            // list was first fetched — is something the gauge and the compaction read, so it
            // is announced; so are reasoning levels that appear, which a reasoning picker
            // shows. Only then: a picker that refreshes the list each time it opens must not
            // re-render every component on the page for nothing (the levels are compared by
            // content, since a provider may build a new object on every fetch).
            if (this.getCurrentModel()?.contextWindow !== windowBefore
                || JSON.stringify(this.getCurrentModel()?.reasoning) !== levelsBefore) this._notify();
            return models;
        } catch (error) {
            console.warn(`[AparteConfig] Failed to refresh models for ${providerId}`, error);
            return [];
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // AI Provider Management (BYORK - Bring Your Own Key)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register one or more AI providers (e.g., OpenRouter, Gemini, Anthropic).
     *
     * When this leaves exactly one provider registered, offering exactly one model it knows
     * without a request (a scripted or an in-browser provider), and no model is selected,
     * that model is selected. A provider that lists its models over the network selects
     * nothing: name one with {@link AparteConfig.setModelConfig | setModelConfig()}, or let the
     * person pick in `<aparte-model-selector>`.
     * @param providers AparteAIProvider implementations
     * @example
     * aparteGlobalConfig.registerAIProvider(OpenRouterProvider);
     * aparteGlobalConfig.registerAIProvider(GeminiProvider, AnthropicProvider);
     */
    registerAIProvider(...providers: AparteAIProvider[]): void {
        for (const provider of providers) {
            if (!provider) continue;
            if (this._aiProviders.has(provider.id)) {
                console.warn(`[AparteConfig] AI Provider "${provider.id}" already registered. Overwriting.`);
            }
            this._aiProviders.set(provider.id, provider);
        }
        /*
         * One provider, one model, nothing selected: there is no choice to make, so it
         * is made. A scripted provider (`@aparte/provider-scenario`) or an in-browser
         * one offers exactly one model and knows it without a request — and without
         * this, a page with no `<aparte-model-selector>` and no `setModelConfig()` sent
         * nothing, silently (issue #29). Only the synchronous case: a provider whose
         * list comes from a fetch has no model to select yet, and the selector's
         * `auto-select` is what handles that one.
         */
        if (!this.hasSelectedModel() && this._aiProviders.size === 1) {
            const only = [...this._aiProviders.values()][0]!;
            const models = only.getModels();
            if (models.length === 1) {
                this._modelConfig = { ...this._modelConfig, defaultProvider: only.id, defaultModel: models[0]!.id };
            }
        }
        this._notify(); // Notify when providers change
    }

    /**
     * Unregister an AI provider
     */
    unregisterAIProvider(id: string): void {
        this._aiProviders.delete(id);
        // Notify like registerAIProvider does, so a mounted model-selector drops
        // the removed provider instead of showing a stale list.
        this._notify();
    }

    /**
     * Get all registered AI providers
     * Optionally filtered by enabled providers in config
     */
    getAIProviders(): AparteAIProvider[] {
        const all = Array.from(this._aiProviders.values());
        const enabled = this._modelConfig.enabledProviders;
        if (enabled?.length) {
            const result = all.filter(p => enabled.includes(p.id));
            return result;
        }
        return all;
    }

    /**
     * Get a specific AI provider by ID
     */
    getAIProvider(id: string): AparteAIProvider | undefined {
        return this._aiProviders.get(id);
    }

    /**
     * Set the transport that decides where chat requests go and how auth is
     * handled. Defaults to {@link AparteDirectTransport} (browser-direct — BYOK/local).
     * Use a `AparteBackendTransport` to keep API keys server-side (recommended for
     * production).
     */
    setTransport(transport: AparteTransport): void {
        this._transport = transport;
    }

    /** Get the active transport (AparteDirectTransport by default). */
    getTransport(): AparteTransport {
        return this._transport;
    }

    /**
     * Register a model preference provider for agnostic persistence.
     * The host app decides how/where to store the selected provider & model.
     * `load` answers `{ provider, model }` — the names {@link AparteModelPreference} reads —
     * and {@link AparteConfig.restoreModelPreference | restoreModelPreference()} applies it.
     * @example
     * aparteGlobalConfig.setModelPreferenceProvider({
     *   save: (provider, model) => localStorage.setItem('model', JSON.stringify({ provider, model })),
     *   load: () => JSON.parse(localStorage.getItem('model') ?? 'null'),
     * });
     * aparteGlobalConfig.restoreModelPreference();
     */
    setModelPreferenceProvider(provider: AparteModelPreferenceProvider): void {
        this._modelPreferenceProvider = provider;
    }

    /**
     * Decide per CALL whether a tool runs, asks, or is refused — a mode, not a flag.
     *
     * With a policy registered, the client's default approval channel evaluates it for
     * every tool call: `allow` runs without asking, `ask` puts the call to the person
     * exactly as a `needsApproval` tool is, `deny` refuses it with the policy's own
     * `reason` as what the model reads. `undefined` leaves the tool's `needsApproval`
     * to decide, as before. `null` removes the policy.
     *
     * `@aparte/plugin-approval` builds one from a classification of your tool names and
     * a switchable mode (plan / ask / auto-edit / auto); a host that owns its own
     * `approvalResolver` on `AparteClientOptions` is not affected — that resolver
     * already decides everything.
     *
     * @example
     * ```ts
     * aparteGlobalConfig.setApprovalPolicy((call) =>
     *   call.name === 'run_command'
     *     ? { verdict: 'ask' }
     *     : { verdict: 'allow' });
     * ```
     */
    setApprovalPolicy(policy: AparteApprovalPolicy | null): void {
        this._approvalPolicy = policy;
        // Like every other registration: a mounted switch has to hear that a policy
        // arrived after it did, or went away.
        this._notify();
    }

    /** The registered approval policy, or `null`. */
    getApprovalPolicy(): AparteApprovalPolicy | null {
        return this._approvalPolicy;
    }

    /**
     * Register what makes the context smaller: the gauge's Compact now, a separator's
     * Retry and the client's pre-flight and overflow retry call it. `null` removes it.
     *
     * `@aparte/plugin-compaction`'s `setupCompaction()` registers itself here; core never
     * compacts on its own, so a page without a compactor has a gauge that measures and a
     * separator whose Retry falls back to the `aparte-compact` event. A chat reads the one
     * on ITS config first (`resolveConfig(chat).getCompactor()`), then the client's.
     *
     * Notifies like every other registration: a mounted gauge has to hear that "Compact
     * now" became possible after it was drawn, or went away.
     */
    setCompactor(compactor: AparteCompactor | null): void {
        this._compactor = compactor;
        this._notify();
    }

    /** The registered compactor, or `null`. */
    getCompactor(): AparteCompactor | null {
        return this._compactor;
    }

    /**
     * What the policy says about one call, with the tool's own `needsApproval` as the
     * answer when it has no opinion. The one place the two are combined, so the client's
     * gate predicate and its approval channel cannot disagree. `turn` is handed to the
     * policy as its third argument; the client passes the turn the call belongs to.
     */
    ruleOnToolCall(call: AparteToolCall, turn?: AparteTurnContext): AparteApprovalRuling {
        const ruling = this.ruleOnToolCallNow(call, turn);
        // A policy that rules asynchronously cannot answer here: a person is asked rather than
        // the call run unruled. `ruleOnToolCallAsync` waits for it.
        return isThenable(ruling) ? { verdict: 'ask' } : ruling;
    }

    /**
     * `ruleOnToolCall`, for a policy that may rule asynchronously: the ruling once it is made.
     * A ruling that fails asks a person (and says why on the console): a call is never run
     * because its ruling could not be made.
     */
    async ruleOnToolCallAsync(call: AparteToolCall, turn?: AparteTurnContext): Promise<AparteApprovalRuling> {
        return this.ruleOnToolCallNow(call, turn);
    }

    /**
     * The ruling as soon as it is known: at once for a synchronous policy, a promise for one
     * that rules asynchronously. Internal: the gate keeps a synchronous ruling synchronous, so a
     * call nobody needed to ask about never waits a tick.
     * @internal
     */
    ruleOnToolCallNow(call: AparteToolCall, turn?: AparteTurnContext): AparteApprovalRuling | Promise<AparteApprovalRuling> {
        const tool = this._tools.get(call.name)?.tool;
        const fallback = (): AparteApprovalRuling => (tool?.needsApproval ? { verdict: 'ask' } : UNGATED);
        const ruling = this._approvalPolicy?.(call, tool, turn);
        if (isThenable(ruling)) {
            return Promise.resolve(ruling).then(
                (r) => r ?? fallback(),
                (error: unknown) => {
                    console.error(`[aparte] The approval policy failed to rule on "${call.name}": a person is asked instead.`, error);
                    return { verdict: 'ask' as const };
                },
            );
        }
        return ruling ?? fallback();
    }

    /**
     * Restore the saved model preference via the registered provider.
     * Should be called once at app startup, before any component mounts.
     * No-op if no provider is registered or nothing was saved. The saved selection is
     * applied without being saved again.
     */
    restoreModelPreference(): AparteModelPreference | null {
        if (!this._modelPreferenceProvider) return null;
        const pref = this._modelPreferenceProvider.load();
        if (pref?.provider && pref?.model) {
            // Apply silently without triggering save again
            this._modelConfig = { ...this._modelConfig, defaultProvider: pref.provider, defaultModel: pref.model };
            this._notify();
            return pref;
        }
        return null;
    }

    /**
     * Select the default provider and model, merged over the current selection. With a
     * model-preference provider registered and both set, the selection is saved through it.
     */
    setModelConfig(config: AparteModelConfig): void {
        this._modelConfig = { ...this._modelConfig, ...config };

        // Auto-save preference if a provider is registered and we have a full selection
        if (this._modelPreferenceProvider && this._modelConfig.defaultProvider && this._modelConfig.defaultModel) {
            this._modelPreferenceProvider.save(this._modelConfig.defaultProvider, this._modelConfig.defaultModel);
        }

        this._notify();
    }

    /**
     * Subscribe to configuration changes
     * @returns Unsubscribe function
     */
    subscribe(callback: () => void): () => void {
        this._listeners.add(callback);
        return () => this._listeners.delete(callback);
    }

    private _notify(): void {
        // Each listener is isolated: one throwing/slow subscriber must not abort
        // the loop and starve the others of the notification.
        this._listeners.forEach(cb => {
            try { cb(); } catch (err) {
                console.error('[AparteConfig] A config-change listener threw', err);
            }
        });
        // Also dispatch a browser event for maximum agnosticism. `config` lets
        // listeners ignore changes to a config that isn't theirs — components
        // resolving to a different instance (or the global) skip the rebuild
        // instead of every bubble on the page reacting to every config's change.
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent<AparteConfigChangeEventDetail>('aparte-config-change', {
                detail: { config: this, modelConfig: this._modelConfig },
            }));
        }
    }

    /**
     * Get current model configuration
     */
    getModelConfig(): AparteModelConfig {
        return { ...this._modelConfig };
    }

    /**
     * True when the model config has BOTH a provider and a model selected — i.e.
     * the chat can actually send. Used by the composer's `require-model` gate.
     */
    hasSelectedModel(): boolean {
        return !!(this._modelConfig.defaultProvider && this._modelConfig.defaultModel);
    }

    /**
     * Elicitation policy: whether a choice offers a free-text "Other…" escape.
     *
     * This is the HOST's decision, not the model's: the `ask_user` schema handed to the
     * model carries no `allow_other` field, because a small model fills a field it does
     * not understand (a question with `allow_other: true` and no options renders a radio
     * list whose only entry is "Other…"). Default `true`. A direct `requestUserInput`
     * caller can still set `allowOther` per field; that is the app talking, and it wins.
     *
     * `layout` decides how a form of SEVERAL questions is presented.
     * `'stepped'` (default) asks them one at a time with a chip per question;
     * `'stacked'` puts them all in the panel at once — the shape of an MCP elicitation
     * FORM collecting structured data, which is why it stays an option, but not the
     * right default for two different questions asked mid-conversation.
     *
     * `answerOnClick` decides how a question asked ON ITS OWN with a single choice — an
     * `enum` without `multiple` or a `default`, a `boolean` without a `default` — is
     * answered. `true` (default) renders the options as buttons and the click is the
     * answer: one decision, one gesture, the shape every chat product uses for "which
     * one?". `false` keeps the radios and the composer's button, so a person can
     * change their mind before committing — the shape a form or a screen reader
     * flow may prefer, and the one a host that wants a uniform "select, then send"
     * across every question asks for. A form of several questions always collects and
     * submits, whatever this says.
     */
    setElicitationOptions(options: { allowOther?: boolean; layout?: 'stepped' | 'stacked'; answerOnClick?: boolean }): void {
        if (options.allowOther !== undefined) this._elicitationAllowOther = options.allowOther;
        if (options.layout !== undefined) this._elicitationLayout = options.layout;
        if (options.answerOnClick !== undefined) this._elicitationAnswerOnClick = options.answerOnClick;
        this._notify();
    }

    /** The elicitation policy (see {@link setElicitationOptions}). */
    getElicitationOptions(): { allowOther: boolean; layout: 'stepped' | 'stacked'; answerOnClick: boolean } {
        return { allowOther: this._elicitationAllowOther, layout: this._elicitationLayout, answerOnClick: this._elicitationAnswerOnClick };
    }

    /**
     * Render one field of the question panel yourself.
     *
     * See {@link AparteElicitationFieldRenderer}. Return `null` for a field to let
     * the built-in render it, which is what makes overriding a single kind practical.
     * Pass `null` here to remove the renderer.
     */
    setElicitationFieldRenderer(fn: AparteElicitationFieldRenderer | null): void {
        this._elicitationFieldRenderer = fn ?? undefined;
        this._notify();
    }

    /** The custom field renderer, if one is registered. */
    getElicitationFieldRenderer(): AparteElicitationFieldRenderer | undefined {
        return this._elicitationFieldRenderer;
    }

    /**
     * Opt-in UX: when enabled, `<aparte-composer>` blocks sending and greys out
     * until {@link hasSelectedModel} is true (e.g. while the model selector is
     * still fetching its list). Off by default so single-model / backend setups
     * that never select a model are unaffected.
     */
    setRequireModelSelection(required: boolean): void {
        if (this._requireModelSelection === required) return;
        this._requireModelSelection = required;
        this._notify();
    }

    /** Whether the composer should gate on model selection (see {@link setRequireModelSelection}). */
    getRequireModelSelection(): boolean {
        return this._requireModelSelection;
    }

    /**
     * Opt-in: a message written while a reply streams waits for it instead of being refused.
     *
     * Enter in the composer's field puts the draft in a queue shown above the field, each entry
     * with a button to take it back into the field and one to remove it. When the reply ends
     * well (`aparte-message-done`) the first queued message is sent, through the same
     * `aparte-before-send` and `aparte-send` as one sent by hand, and the next one waits for the
     * reply to it. After a Stop or an error nothing is sent: what was queued comes back into
     * the field. The composer's `queue()` does the same for a button of your own.
     *
     * Off by default: Enter during a reply then does nothing, and the button stays Stop.
     *
     * @example
     * ```ts
     * aparteGlobalConfig.setQueueWhileStreaming(true);
     * ```
     */
    setQueueWhileStreaming(on: boolean): void {
        if (this._queueWhileStreaming === on) return;
        this._queueWhileStreaming = on;
        this._notify();
    }

    /** Whether a message written during a reply waits for it (see {@link setQueueWhileStreaming}). */
    getQueueWhileStreaming(): boolean {
        return this._queueWhileStreaming;
    }

    /**
     * Turn the AI's replies off, or back on — for one conversation, or for the whole chat.
     *
     * Off, a person's message is still shown, announced (`aparte-send`, with its
     * `messageId`) and saved, and no turn starts: whoever answers instead — an advisor, another
     * participant — writes into the chat through `appendMessage`. Every way a turn starts
     * obeys it: a send, a queued message, a regenerate, an edit, and the resume of a reply that
     * paused on a question. Regenerate and edit are disabled meanwhile, a model choice the
     * composer waits for no longer greys it out, and messages queued during a reply are all
     * sent when it ends, since nothing answers them. A reply already streaming is not stopped:
     * stop it yourself if the takeover should cut it.
     *
     * With a `conversationId` the setting is that conversation's and wins over the chat's;
     * without one it is the default of every conversation on this config — of every chat on
     * the page when they share the global config, so give a chat its own config to turn it
     * off alone. On by default.
     *
     * @example
     * ```ts
     * // An advisor takes the conversation over: the AI stays quiet in it.
     * aparteGlobalConfig.setAutoReply(false, conversationId);
     * ```
     */
    setAutoReply(on: boolean, conversationId?: string): void {
        if (conversationId === undefined) {
            if (this._autoReply === on) return;
            this._autoReply = on;
        } else {
            if (this._autoReplyByConversation.get(conversationId) === on) return;
            this._autoReplyByConversation.set(conversationId, on);
        }
        this._notify();
    }

    /**
     * Whether the AI answers in a conversation (see {@link setAutoReply}): the conversation's
     * own setting when it has one, else the chat's.
     */
    getAutoReply(conversationId?: string): boolean {
        if (conversationId !== undefined) {
            const own = this._autoReplyByConversation.get(conversationId);
            if (own !== undefined) return own;
        }
        return this._autoReply;
    }

    /**
     * Get the currently selected model object, if available synchronously.
     * Returns undefined if no provider/model is selected, or if the provider's
     * models are only available asynchronously (fetchModels).
     */
    getCurrentModel(): AparteAIModel | undefined {
        const { defaultProvider, defaultModel } = this._modelConfig;
        if (!defaultProvider || !defaultModel) return undefined;
        return this.getModel(defaultProvider, defaultModel);
    }

    /**
     * A model of a registered provider, by id: the list `refreshProviderModels()` last fetched
     * first, then the provider's own `getModels()`. `undefined` for an unknown provider or id.
     * What a turn reads its model's declarations from (`reasoning`), whichever model it runs on.
     */
    getModel(providerId: string, modelId: string): AparteAIModel | undefined {
        const provider = this._aiProviders.get(providerId);
        if (!provider) return undefined;
        // The fetched list FIRST: it is fresher, and for a provider whose list only
        // exists at runtime it is the only one there is. `getModels()` stays the
        // fallback, so a provider that declares its models statically is unchanged.
        const fetched = this._fetchedModels.get(providerId);
        const fromFetch = fetched?.find(m => m.id === modelId);
        if (fromFetch) return fromFetch;
        const models = provider.getModels();
        if (models instanceof Promise) {
            // Contract violation kept survivable for plain-JS consumers: the
            // type is sync-only, async lists belong in fetchModels().
            console.warn(
                `[AparteConfig] Provider "${providerId}".getModels() returned a Promise — it is ignored here, ` +
                'so this model resolves to undefined and nothing can read its capabilities. ' +
                'getModels() must return the list synchronously; implement fetchModels() for async fetching.'
            );
            return undefined;
        }
        return models.find(m => m.id === modelId);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Public Rendering Methods (with Fallbacks)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * The locale's string for `key`, or the default (English) locale's when the locale
     * leaves it out; `''` for a key neither declares.
     */
    t(key: keyof AparteLocale): string {
        const val = this._locale[key] || APARTE_DEFAULT_LOCALE[key];
        // Ensure we always return a string for template interpolation
        // For optional properties like 'direction', this might need specific handling or casting
        return (val === undefined) ? '' : val;
    }

    /**
     * Render a complete Markdown string to HTML: the one-shot provider when one is
     * registered, else the incremental provider run over the whole string, else core's
     * default (escape + `<br>`).
     *
     * The middle step is what makes the incremental provider enough on its own. Without
     * it a reply rendered two ways depending on how it arrived: rich while it streamed,
     * escaped source once it came back complete — a restored conversation, a
     * non-streaming provider, a stored segment. Same parser, same sanitizer, so the two
     * cannot disagree. It needs a `document` to write into; without one (a server render)
     * the default answers, as before.
     */
    renderMarkdown(raw: string): string {
        if (this._markdownProvider) {
            try {
                // Provider output is untrusted (LLM-authored) → sanitize before it hits innerHTML.
                return this.sanitizeHtml(this._markdownProvider(raw));
            } catch (error) {
                this._reportProviderFailure('Markdown provider', error);
            }
        } else if (this._streamingMarkdownProvider && typeof document !== 'undefined') {
            try {
                const target = document.createElement('div');
                const renderer = this._streamingMarkdownProvider(target);
                renderer.write(raw);
                renderer.end();
                // It writes DOM directly, which is why the sanitizer runs over the result.
                return this.sanitizeHtml(target.innerHTML);
            } catch (error) {
                this._reportProviderFailure('Streaming Markdown provider (on a complete string)', error);
            }
        }
        // The default renderer already HTML-escapes — no sanitization needed.
        return this._defaultMarkdownRenderer(raw);
    }

    /**
     * Say that a provider failed and its fallback was drawn, once per distinct error.
     *
     * A provider that cannot work at all (a highlighter whose engine never loads) fails on
     * every block the same way. Said per block, as a warning, its one cause scrolled out of
     * sight under copies of itself and read as noise, while no code was coloured anywhere.
     * An error, once: a different failure is still said. The set keeps the last 32, since a
     * provider whose message quotes what it was given would otherwise grow it without end; an
     * older one forgotten is said again, which costs one more line. Setting a provider forgets
     * them all: its failures are its own.
     */
    private _reportProviderFailure(what: string, error: unknown): void {
        const key = `${what}: ${error instanceof Error ? error.message : String(error)}`;
        if (this._reportedFailures.has(key)) return;
        if (this._reportedFailures.size >= 32) this._reportedFailures.delete(this._reportedFailures.values().next().value as string);
        this._reportedFailures.add(key);
        console.error(`[AparteConfig] ${what} failed, using fallback (said once per error):`, error);
    }

    /**
     * Highlight code block
     * Fallback: Returns raw code wrapped in `<pre><code>`
     * Supports Promise if provider is async/streaming
     *
     * @param options.fallback `false` rejects when the highlight provider fails, instead of
     *   answering the plain block: for a caller that keeps what it highlighted, so a
     *   failure (a highlighter still loading its grammars) is tried again rather than kept.
     */
    async highlightCode(code: string, lang: string, options: { fallback?: boolean } = {}): Promise<string> {
        if (this._highlightProvider) {
            try {
                const result = this._highlightProvider(code, lang);
                const html = result instanceof Promise ? await result : result;
                // Highlighter output is derived from LLM code blocks → sanitize before innerHTML.
                return this.sanitizeHtml(html);
            } catch (error) {
                this._reportProviderFailure('Highlight provider', error);
                if (options.fallback === false) throw error;
            }
        }
        return this._defaultHighlightRenderer(code);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Tool Registry
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register a tool and its handler together.
     * The handler is called when the AI invokes the tool during streaming.
     * @example
     * aparteGlobalConfig.registerTool(askUserTool, askUserHandler);
     */
    registerTool(tool: AparteTool, handler: AparteToolHandler): void {
        this._tools.set(tool.name, { tool, handler });
    }

    /** Unregister a tool by name */
    unregisterTool(name: string): void {
        this._tools.delete(name);
    }

    /** Get all registered tool definitions (to pass in AparteChatRequest) */
    getTools(): AparteTool[] {
        return Array.from(this._tools.values()).map(e => e.tool);
    }

    /**
     * The registered tools' own `systemPrompt`s, in registration order with a blank line
     * between, or `null` if none sets one. `AparteClient` sends them with every request, as a
     * system message after the app's own ({@link AparteConfig.resolveSystemPrompt | resolveSystemPrompt()});
     * a request you assemble yourself should send them the same way, or the model loses the
     * tools' instructions.
     *
     * Pass the tools the request actually carries, and only theirs come back: an instruction
     * to use a tool the model was not given (a model without `function_calling`, a turn sent
     * with `toolChoice: 'none'`) has it describe a call it cannot make. Without the argument,
     * every registered tool's.
     */
    resolveToolSystemPrompts(tools?: readonly AparteTool[]): string | null {
        const sent = tools ? new Set(tools.map((tool) => tool.name)) : null;
        const prompts = Array.from(this._tools.values())
            .filter((entry) => !sent || sent.has(entry.tool.name))
            .map((entry) => entry.tool.systemPrompt?.trim())
            .filter((prompt): prompt is string => Boolean(prompt));
        return prompts.length ? prompts.join('\n\n') : null;
    }

    /** Get the handler for a tool by name */
    getToolHandler(name: string): AparteToolHandler | undefined {
        return this._tools.get(name)?.handler;
    }

    /**
     * Register a per-tool segment renderer.
     * Controls what appears in the chat bubble when the AI calls this tool.
     * Use this instead of the generic `tool_call` segment renderer for tool-specific UI.
     *
     * A renderer that needs a popover (a `<aparte-select>`, a menu) cannot open one
     * inside the row: the bubble is `content-visibility: auto`, which makes it the
     * containing block for `position: fixed` descendants and clips a popover to its
     * own box. Mount it on `document.body` and position it from the trigger's rect
     * instead — see [Custom tool
     * renderer](https://apartejs.dev/guides/tools/#custom-tool-renderer).
     *
     * The matcher is an exact name, a RegExp, or `'*'` — the same rule as
     * {@link registerToolDisplay}: the exact name wins, then the first pattern registered,
     * then `'*'`, which is one renderer for every tool without its own.
     *
     * @example
     * // Custom pill for a web-search tool
     * aparteGlobalConfig.registerToolRenderer('web_search', { render: (seg) => `<div class="aparte-tool-label">Searching...</div>` });
     *
     * Calls already on screen follow: those this registration now draws are drawn again
     * by it (the renderer that drew them before gets its `cleanup`), and nothing else on
     * the page is touched.
     *
     * @example
     * // One look for every tool an MCP server brings
     * aparteGlobalConfig.registerToolRenderer(/^mcp__/, { render: (seg) => myMcpCard(seg) });
     */
    registerToolRenderer(match: AparteToolMatcher, renderer: AparteToolRenderer): void {
        if (this._toolRenderers.get(match) === renderer) return;
        this._toolRenderers.set(match, renderer);
        notifyRenderersChanged(this);
    }

    /**
     * Put `renderer` over whatever this matcher holds, and get back the function that takes
     * it off again — the registration a component makes for as long as it is mounted.
     *
     * Overrides stack per matcher. The function restores what was there before THIS
     * override, and taking off an override that is no longer on top changes nothing on
     * screen: two components declaring the same tool, the newer wins, and unmounting the
     * older does not take the newer's away. When the last one goes, the matcher holds what
     * it held before the first — another registration, or nothing. Calls on screen follow
     * each change, as with {@link registerToolRenderer}. The returned function is safe to
     * call twice.
     *
     * @example
     * const restore = aparteGlobalConfig.overrideToolRenderer('get_weather', weatherCard);
     * // …later, when the component that declared it unmounts:
     * restore();
     */
    overrideToolRenderer(match: AparteToolMatcher, renderer: AparteToolRenderer): () => void {
        const key = matcherKey(match);
        const current = this._toolRenderers.get(match);
        let stack = this._toolRendererOverrides.get(key);
        if (!stack) {
            stack = [{ renderer: current }];
            this._toolRendererOverrides.set(key, stack);
        } else if (stack[stack.length - 1]!.renderer !== current) {
            // A direct registration since the last override: it is what this one goes over, and
            // what its restore gives back. Rebased in place — the older overrides' restores hold
            // this array, and find themselves gone from it.
            stack.splice(0, stack.length, { renderer: current });
        }
        const entry = { renderer: renderer as AparteToolRenderer | undefined };
        stack.push(entry);
        this.registerToolRenderer(match, renderer);
        const generation = this._overrideGeneration;
        let restored = false;
        return () => {
            // Twice, or after a `reset()` that already cleared everything: nothing to undo,
            // and writing the stack back would resurrect a registration from before the reset.
            if (restored || generation !== this._overrideGeneration) return;
            restored = true;
            // Rebased away: a direct registration replaced this override, so there is nothing of
            // its own to give back — and this array may no longer be the matcher's stack.
            const i = stack.indexOf(entry);
            if (i <= 0) return;
            const wasTop = i === stack.length - 1;
            stack.splice(i, 1);
            if (stack.length === 1 && this._toolRendererOverrides.get(key) === stack) this._toolRendererOverrides.delete(key);
            // Only when this override is still what the matcher holds: under another override
            // nothing on screen changes, and a direct `registerToolRenderer` made since is the
            // app's own call, which taking this one off must not overwrite.
            if (!wasTop || this._toolRenderers.get(match) !== renderer) return;
            const top = stack[stack.length - 1]!.renderer;
            if (top) this.registerToolRenderer(match, top);
            else this.unregisterToolRenderer(match);
        };
    }

    /**
     * Field defaults for a segment TYPE, filled in when a segment enters a message.
     *
     * One function for every type rather than one per field: a `setThinkingOpen()`
     * would need a sibling the next time any type wanted a default, and the type key
     * is a string, so a consumer's own segment type is covered by the same call.
     *
     * The problem it solves: a consumer streaming a reply does not CONSTRUCT its
     * segments — the parser does — so a per-segment field cannot express "reasoning
     * blocks open in my app": per-segment fields only reach segments you build yourself.
     *
     * Applied where identity is stamped (`utils/segments.ts`), so it covers every
     * path a segment can arrive by — the parser, `addSegment`, and the segments
     * seeded on an `appendMessage` — and no renderer has to look anything up.
     *
     * A field the producer set always wins, and identity is never defaulted. Read at
     * insertion and baked in: changing a default later does not reach segments already
     * on screen, because a block the reader opened has state the data does not.
     *
     * @example
     * // Reasoning blocks arrive open in this app, streaming or settled.
     * aparteGlobalConfig.setSegmentDefaults('thinking', { collapsed: false });
     *
     * @example
     * // A consumer's own type, same call.
     * aparteGlobalConfig.setSegmentDefaults('my-chart', { theme: 'dark' });
     */
    setSegmentDefaults(type: string, defaults: AparteSegmentDefaults): void {
        this._segmentDefaults.set(type, { ...defaults });
        // No `_notify()`, on purpose: nothing re-reads this. Defaults are baked in at
        // insertion, so a notify would advertise a liveness that does not exist.
    }

    /** The defaults registered for a type, or undefined. */
    getSegmentDefaults(type: string): AparteSegmentDefaults | undefined {
        return this._segmentDefaults.get(type);
    }

    /** Drop the defaults for a type. */
    clearSegmentDefaults(type: string): void {
        this._segmentDefaults.delete(type);
    }

    /** Unregister the renderer registered under this matcher. Calls on screen it drew go back to core's row. */
    unregisterToolRenderer(match: AparteToolMatcher): void {
        if (this._toolRenderers.get(match) === undefined) return;
        this._toolRenderers.delete(match);
        notifyRenderersChanged(this);
    }

    /**
     * Draw one type of agent activity — the structured progress an agent reports while it
     * works ("3 of 5 sources read"), which reaches the reply as an `activity` segment and is
     * updated in place each time the agent sends it again. Returns the function that takes
     * this renderer off again (it changes nothing once another one has replaced it).
     *
     * An activity with no renderer for its type is kept on the message and draws nothing:
     * no row, no room, no orphan header on a turn that holds nothing else. It is never sent
     * to the model either way. Activities already on screen follow a registration.
     *
     * @example
     * const off = aparteGlobalConfig.registerActivityRenderer('search-progress', {
     *   render: (segment) => {
     *     const el = document.createElement('p');
     *     const { read, of } = segment.content as { read: number; of: number };
     *     el.textContent = `${read} of ${of} sources read`;
     *     return el;
     *   },
     *   update: (el, segment) => {
     *     const { read, of } = segment.content as { read: number; of: number };
     *     el.textContent = `${read} of ${of} sources read`;
     *   },
     * });
     */
    registerActivityRenderer(activityType: string, renderer: AparteActivityRenderer): () => void {
        if (this._activityRenderers.get(activityType) !== renderer) {
            this._activityRenderers.set(activityType, renderer);
            notifyRenderersChanged(this);
        }
        return () => {
            if (this._activityRenderers.get(activityType) !== renderer) return;
            this._activityRenderers.delete(activityType);
            notifyRenderersChanged(this);
        };
    }

    /** The renderer registered for an activity type, or undefined. */
    getActivityRenderer(activityType: string): AparteActivityRenderer | undefined {
        return this._activityRenderers.get(activityType);
    }

    /** The renderer that draws a tool named `toolName` — exact, pattern or `'*'` — or undefined. */
    getToolRenderer(toolName: string): AparteToolRenderer | undefined {
        return this._toolRenderers.resolve(toolName)?.value;
    }

    /**
     * Say how a tool's calls are shown: a label in place of its identifier, an icon, what
     * the call targets, how its arguments read, whether its row is drawn at all, and
     * whether it opens.
     *
     * The matcher is an exact name, a RegExp, or `'*'` — "every tool nothing more
     * specific describes". One entry per matcher, and calls MERGE into it; the entry that
     * applies to a tool is the exact name's, else the first pattern registered that
     * matches, else `'*'`'s — whole, never a mix of two. Registering tells the chats on
     * the page, so a label reaches rows already drawn.
     *
     * Core never makes a label up: without one the row shows the identifier, which is the
     * app's wire format.
     *
     * @example
     * aparteGlobalConfig.registerToolDisplay('web_search', {
     *     label: 'Web search',
     *     icon: 'search',
     *     summary: (segment) => String(segment.toolCall.input['query'] ?? ''),
     * });
     *
     * @example
     * // A consumer chat: the reply is what matters; the calls stay in the history.
     * aparteGlobalConfig.registerToolDisplay('*', { hidden: true });
     *
     * @example
     * // An agent's chat: the spinner, "Running" and "Done" (the default is quiet), on every
     * // tool without an entry of its own — a tool with one says `quiet: false` there too.
     * aparteGlobalConfig.registerToolDisplay('*', { quiet: false });
     *
     * @example
     * // The line, and no raw JSON behind it: nothing, or a detail of the app's own.
     * aparteGlobalConfig.registerToolDisplay('read_file', { label: 'Read a file', details: false });
     * aparteGlobalConfig.registerToolDisplay('web_search', {
     *     label: 'Searched the web',
     *     details: (segment) => sourcesList(segment.result),
     * });
     */
    registerToolDisplay(match: AparteToolMatcher, display: AparteToolDisplay): void {
        const before = this._toolDisplays.get(match);
        const next = { ...before, ...display };
        this._toolDisplays.set(match, next);
        // `hidden`, `open`, `details` and `quiet` change ELEMENTS (a row becomes a
        // placeholder, a disclosure opens or goes, the line changes shape), which a relabel
        // does not do: the messages on screen are drawn again. A label, an icon or a summary
        // only relabels, keeping what the reader opened. And a NEW entry is used whole by
        // the tools it names, so it can take a quiet line or a hidden row away from them
        // while saying nothing of either: it redraws when another entry shapes rows.
        const shapes = ELEMENT_SHAPING.some((field) => before?.[field] !== next[field])
            || (before === undefined && this._anotherShapes(next));
        if (shapes) bumpRenderingVersion(this);
        this._notify();
    }

    /** Forget the display registered under this matcher. */
    unregisterToolDisplay(match: AparteToolMatcher): void {
        const before = this._toolDisplays.get(match);
        this._toolDisplays.delete(match);
        // Dropping an entry hands its tools to a less specific one, which may shape them.
        const shapes = ELEMENT_SHAPING.some((field) => before?.[field] !== undefined)
            || (before !== undefined && this._anotherShapes(before));
        if (shapes) bumpRenderingVersion(this);
        this._notify();
    }

    /** Whether an entry other than `own` sets a field that shapes a row. */
    private _anotherShapes(own: AparteToolDisplay): boolean {
        return this._toolDisplays.values().some((entry) => entry !== own && ELEMENT_SHAPING.some((field) => entry[field] !== undefined));
    }

    /** How a tool named `toolName` is shown — the entry that applies to it — or undefined. */
    getToolDisplay(toolName: string): Readonly<AparteToolDisplay> | undefined {
        return this._toolDisplays.resolve(toolName)?.value;
    }

    /**
     * Whether a tool's calls draw nothing: its display says `hidden`, and no renderer is
     * registered for it MORE specifically. A `'*'` hide therefore leaves a tool with its
     * own renderer drawn (a plugin's receipt), while a hide as specific as the renderer
     * wins — the app said so for that tool. A hidden call stays in the message, in storage
     * and in the model's history; only its row is empty.
     */
    isToolHidden(toolName: string): boolean {
        const display = this._toolDisplays.resolve(toolName);
        if (!display?.value.hidden) return false;
        const renderer = this._toolRenderers.resolve(toolName);
        const rank = { exact: 2, pattern: 1, any: 0 } as const;
        return !renderer || rank[renderer.level] <= rank[display.level];
    }

    /**
     * Say more about a call than its display does: what ran it, what it is doing now, a
     * short note after its state. For a plugin that knows a call from the inside — a
     * sub-agent's line is the line of the call that opened it.
     *
     * One provider per config; `null` removes it. It is consulted AFTER the app's display,
     * field by field, so the app always wins: `label` and `target` are read when the display
     * gives none, `details` when the display has no `details` key. `activity`, a second
     * line under the name, and `note` show in every state they are given: give `activity` for
     * the call's whole life, or never, or the row changes height. A function, called whenever the
     * row is drawn, updated or relabelled — never text stored on the segment — so its words
     * follow a language switch. One that throws, or returns nothing, leaves the default
     * line. A chat with a config of its own and no provider reads {@link aparteGlobalConfig}'s.
     *
     * @example
     * aparteGlobalConfig.setToolLineProvider((segment) =>
     *     segment.toolCall.name === 'delegate' ? { activity: 'Reading the parser', note: '3 tools' } : undefined);
     */
    setToolLineProvider(provider: ((segment: AparteToolCallSegment) => AparteToolLine | undefined) | null): void {
        if (this._toolLineProvider === provider) return;
        this._toolLineProvider = provider;
        // Its `details` can change what is behind a line, which a relabel does not redraw.
        bumpRenderingVersion(this);
        this._notify();
    }

    /**
     * Add a tool-line provider beside the one {@link AparteConfig.setToolLineProvider | setToolLineProvider()}
     * holds, and return the function that removes it. The providers are asked in order — the
     * app's `setToolLineProvider` first, then these in the order they were added — and the
     * first one that answers a call wins, so a plugin registering its own never replaces the
     * app's, nor another plugin's. Each call is a provider of its own, even with the same function.
     * @example
     * const release = aparteGlobalConfig.registerToolLineProvider((segment) =>
     *     segment.toolCall.name === 'delegate' ? { activity: 'Reading the parser' } : undefined);
     * release();
     */
    registerToolLineProvider(provider: (segment: AparteToolCallSegment) => AparteToolLine | undefined): () => void {
        // Wrapped, so the same function handed in twice is two providers and one release leaves the other.
        const entry: (segment: AparteToolCallSegment) => AparteToolLine | undefined = (segment) => provider(segment);
        this._extraToolLineProviders.push(entry);
        bumpRenderingVersion(this);
        this._notify();
        return () => {
            const at = this._extraToolLineProviders.indexOf(entry);
            if (at === -1) return;
            this._extraToolLineProviders.splice(at, 1);
            bumpRenderingVersion(this);
            this._notify();
        };
    }

    /**
     * Every tool-line provider this config reads, in the order they are asked: its own
     * (`setToolLineProvider`, then the registered ones), else the page's.
     */
    getToolLineProviders(): Array<(segment: AparteToolCallSegment) => AparteToolLine | undefined> {
        const own = [...(this._toolLineProvider ? [this._toolLineProvider] : []), ...this._extraToolLineProviders];
        if (own.length || this === aparteGlobalConfig) return own;
        return aparteGlobalConfig.getToolLineProviders();
    }

    /** The tool-line provider `setToolLineProvider` set: this config's own, else the page's. */
    getToolLineProvider(): ((segment: AparteToolCallSegment) => AparteToolLine | undefined) | null {
        if (this._toolLineProvider || this === aparteGlobalConfig) return this._toolLineProvider;
        return aparteGlobalConfig._toolLineProvider;
    }

    /** Drop one field of the entry under `match`, and the entry when nothing is left. */
    private _dropToolDisplayField(match: AparteToolMatcher, field: keyof AparteToolDisplay): void {
        const entry = this._toolDisplays.get(match);
        if (!entry || !(field in entry)) return;
        const { [field]: _dropped, ...rest } = entry;
        if (Object.keys(rest).length) this._toolDisplays.set(match, rest);
        else this._toolDisplays.delete(match);
        this._notify();
    }

    /**
     * Say what a call targets, in the default row, after the tool's name.
     *
     * The default row names the tool and keeps its arguments behind a disclosure, so a
     * reader sees that a file was read, not which one. Replacing the row with
     * `registerToolRenderer` for that one line would mean re-implementing its six states,
     * the spinner, the disclosure and the relabel contract. This keeps all of them and
     * adds the line. A tool with its own renderer draws its own row, so its summary is
     * never read.
     *
     * The text is written as text, never parsed as HTML. It is read when the row
     * renders, on every update to the call (its arguments may still be arriving), and
     * on every config change — so registering one after a row is on screen shows up on
     * that row's next update.
     *
     * The `summary` field of {@link registerToolDisplay}, on its own: same matcher, same
     * entry.
     *
     * @example
     * // read_file skills.json
     * aparteGlobalConfig.registerToolSummary('read_file', (segment) =>
     *     String(segment.toolCall.input['path'] ?? ''));
     */
    registerToolSummary(match: AparteToolMatcher, summary: AparteToolSummary): void {
        this.registerToolDisplay(match, { summary });
    }

    /** Drop the summary registered under this matcher; the rest of its display stays. */
    unregisterToolSummary(match: AparteToolMatcher): void {
        this._dropToolDisplayField(match, 'summary');
    }

    /** The summary that applies to a tool named `toolName`, or undefined. */
    getToolSummary(toolName: string): AparteToolSummary | undefined {
        return this.getToolDisplay(toolName)?.summary;
    }

    /**
     * Show a tool's arguments as a person reads them, in the approval panel and in the
     * default tool row's disclosure — one formatter for both. Without one, both show the
     * JSON the model sent. The `formatInput` field of {@link registerToolDisplay}, on its
     * own: same matcher, same entry.
     *
     * @example
     * // Approve "write_file notes.md (2 KB)" rather than a JSON object.
     * aparteGlobalConfig.registerToolInputFormatter('write_file', (input) =>
     *     `${String(input['path'] ?? '')} (${Math.ceil(String(input['content'] ?? '').length / 1024)} KB)`);
     */
    registerToolInputFormatter(match: AparteToolMatcher, formatter: AparteToolInputFormatter): void {
        this.registerToolDisplay(match, { formatInput: formatter });
    }

    /** Drop the input formatter registered under this matcher; the rest of its display stays. */
    unregisterToolInputFormatter(match: AparteToolMatcher): void {
        this._dropToolDisplayField(match, 'formatInput');
    }

    /** The input formatter that applies to a tool named `toolName`, or undefined. */
    getToolInputFormatter(toolName: string): AparteToolInputFormatter | undefined {
        return this.getToolDisplay(toolName)?.formatInput;
    }

    /**
     * Say how a step is called on screen, in place of the name a run announced. A server that
     * streams `step-start { name }` sends a stable key — `slot-wait`, `restore`, `reread` —
     * and the page knows the person's language: this maps one to the other, wherever a step is
     * shown (the waiting indicator, which a screen reader reads in place of "Typing", and a
     * sub-agent's line). A name nobody labelled shows as it always did: itself, because core
     * never makes a label up.
     *
     * The label is text, never HTML, or a function of the locale, asked at every draw and on
     * every config change — so a language switch changes the words of a step that is open.
     * One that throws, or says nothing, leaves the name. One label per name, per config:
     * registering a name again replaces its label, and a chat with a config of its own reads
     * that config's labels, as it reads its tool displays.
     *
     * Only what is shown is labelled. The step keeps the name the run announced — for
     * {@link observeRunEvents}, for the target, for everything an app stores — and is never
     * saved with the reply. Registering tells the chats on the page, so a label reaches a step
     * that is open. Returns the function that takes the label off again (it changes nothing
     * once another registration has replaced it).
     *
     * @example
     * aparteGlobalConfig.registerStepLabel('slot-wait', 'Waiting for a free slot…');
     *
     * @example
     * // In the person's language, and live: a switch of the locale relabels a step that is open.
     * aparteGlobalConfig.registerStepLabel('reread', ({ locale }) =>
     *     locale.tag?.startsWith('fr') ? 'Relecture de la conversation…' : 'Re-reading the conversation…');
     */
    registerStepLabel(name: string, label: AparteStepLabel): () => void {
        const entry = { label };
        this._stepLabels.set(name, entry);
        this._notify();
        return () => {
            // Only its own: a registration that was replaced, or forgotten by `reset()`, cannot
            // take back the one that came after it.
            if (this._stepLabels.get(name) !== entry) return;
            this._stepLabels.delete(name);
            this._notify();
        };
    }

    /**
     * The words shown for a step named `name`, or `undefined` when none are registered, they
     * say nothing, or the function that gives them throws — then the name itself is shown. A
     * function label is asked here, with the locale as it is now.
     */
    getStepLabel(name: string, about: { detail?: Record<string, unknown>; messageId?: string } = {}): string | undefined {
        const entry = this._stepLabels.get(name);
        if (!entry) return undefined;
        try {
            const text = typeof entry.label === 'function'
                ? entry.label({ name, locale: this._locale, ...(about.detail ? { detail: about.detail } : {}), ...(about.messageId ? { messageId: about.messageId } : {}) })
                : entry.label;
            return typeof text === 'string' && text.trim() ? text.trim() : undefined;
        } catch {
            return undefined;
        }
    }

    /**
     * Teach the stream parser a tagged block: `<tag attr="…">…</tag>` in the model's
     * prose becomes the segment `toSegment` builds, streamed delta by delta.
     *
     * The parser does the work once for every grammar — the earliest opening tag wins
     * against a code fence and a reasoning delimiter, a tag cut at a chunk boundary is
     * held back, attributes are parsed quoted or bare, and the block is closed at
     * `</tag>` or at the end of the stream. What the segment IS is yours: a `type` of
     * your own with a renderer from `registerSegmentRenderer`, or a built-in one. One
     * grammar per tag; registering the same tag again replaces it.
     *
     * Read by the stream adapter when a turn starts, so a block registered mid-turn
     * applies from the next turn. See {@link AparteStreamBlock}.
     *
     * @example
     * aparteGlobalConfig.registerStreamBlock({
     *   tag: 'cite',
     *   toSegment: ({ attrs, id }) => ({ id, type: 'citation', url: attrs['url'] ?? '', content: '' }),
     * });
     */
    registerStreamBlock(block: AparteStreamBlock): void {
        this._streamBlocks.set(block.tag, block);
        this._notify();
    }

    /** Forget a block grammar by its tag. */
    unregisterStreamBlock(tag: string): void {
        if (this._streamBlocks.delete(tag)) this._notify();
    }

    /** The registered block grammars, in registration order. */
    getStreamBlocks(): AparteStreamBlock[] {
        return Array.from(this._streamBlocks.values());
    }

    /**
     * Hear every event of a reply's run, before the reply handles it — including the
     * events of its sub-agents, which the reply never draws: an event that carries an
     * `agentId`, and `agent-start` / `agent-end`, are kept out of the reply whether anyone
     * observes them or not. This is how a plugin draws a sub-agent's conversation.
     *
     * A chat hears the observers of its own config first, then those of
     * {@link aparteGlobalConfig}, the way a segment renderer is found: one registered once on
     * the page reaches a chat that carries a config of its own. An observer that throws is
     * reported once per reply, and the reply goes on. Returns the function that removes it.
     *
     * @example
     * const stop = aparteGlobalConfig.observeRunEvents((event, { messageId }) => {
     *   if (event.type === 'agent-start') console.info(`${messageId}: ${event.name} started`);
     * });
     */
    observeRunEvents(observer: AparteRunEventObserver): () => void {
        const entry = { fn: observer };
        this._runEventObservers.push(entry);
        return () => {
            this._runEventObservers = this._runEventObservers.filter((e) => e !== entry);
        };
    }

    /** The observers registered on this config, in registration order (read by the stream adapter). */
    getRunEventObservers(): AparteRunEventObserver[] {
        return this._runEventObservers.map((e) => e.fn);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Conversation Manager (optional, agnostic persistence layer)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register a AparteConversationManager so any UI controller can persist & load
     * conversations without coupling to a framework wrapper.
     */
    setConversationManager(manager: AparteConversationManager): void {
        this._conversationManager = manager;
        // A chat waiting for its conversation opens it now.
        this._notify();
    }

    /** Returns the registered AparteConversationManager, or undefined if none. */
    getConversationManager(): AparteConversationManager | undefined {
        return this._conversationManager;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Elicitation (human-in-the-loop typed input)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register the presenter that renders typed input requests (a choice, a
     * confirmation, a text field, a form) and resolves with the user's answer.
     * The `<aparte-elicitation>` Web Component registers itself here; an app can
     * override with its own framework-native presenter. Pass `null` to clear.
     *
     * Several can be registered, one per chat: `owner` is an element of the chat the
     * presenter belongs to (`<aparte-elicitation>` passes itself). A request whose `target`
     * is inside that chat reaches its presenter; a request with no `target`, or from a chat
     * with no presenter of its own, reaches the most recently registered one. Registering a
     * presenter again makes it the most recent.
     */
    setElicitationPresenter(presenter: AparteElicitationPresenter | null, owner?: HTMLElement): void {
        if (presenter === null) {
            // "Turn it off" — an app deliberately clearing, and what `reset()` means.
            this._elicitationPresenters = [];
            return;
        }
        // Re-registering moves an existing entry to the top rather than duplicating it,
        // so `aparteConfigChanged` firing twice cannot leave two copies behind.
        this._elicitationPresenters = this._elicitationPresenters.filter(e => e.fn !== presenter);
        this._elicitationPresenters.push(owner === undefined ? { fn: presenter } : { fn: presenter, owner });
    }

    /**
     * Withdraw ONE presenter, named, leaving any others registered.
     *
     * This is what an unmounting `<aparte-elicitation>` needs and what
     * `setElicitationPresenter(null)` could not express: clearing the slot took every
     * other mounted chat's presenter down with it. Removing a presenter that is not
     * registered is a no-op.
     */
    removeElicitationPresenter(presenter: AparteElicitationPresenter): void {
        this._elicitationPresenters = this._elicitationPresenters.filter(e => e.fn !== presenter);
    }

    /**
     * The presenter a request with no `target` would reach — the most recently
     * registered one. Kept for the callers that ask "is anybody able to present?".
     */
    getElicitationPresenter(): AparteElicitationPresenter | undefined {
        return this._elicitationPresenters[this._elicitationPresenters.length - 1]?.fn;
    }

    /**
     * The presenter that should handle THIS request.
     *
     * A `target` is an element inside the asking chat, so the presenter registered from
     * the same chat is the right one — found by comparing chat boundaries rather than by
     * `contains`, because the presenter is a sibling of the transcript, not an ancestor
     * of it. With no target, no match, or no boundary to compare, the top of the stack
     * is the answer.
     */
    private _presenterFor(target?: HTMLElement | null): AparteElicitationPresenter | undefined {
        const stack = this._elicitationPresenters;
        if (stack.length === 0) return undefined;
        if (target) {
            const wanted = chatBoundaryOf(target);
            if (wanted) {
                // Last registered wins among equals, matching the stack's own order.
                for (let i = stack.length - 1; i >= 0; i -= 1) {
                    const entry = stack[i] as { fn: AparteElicitationPresenter; owner?: HTMLElement };
                    if (entry.owner && chatBoundaryOf(entry.owner) === wanted) return entry.fn;
                }
            }
            // A chat that has left the page asks nothing in another one: the person there would answer for
            // a tool of a conversation they do not see. A presenter that belongs to no chat still can.
            if (!target.isConnected) return [...stack].reverse().find((entry) => !entry.owner)?.fn;
        }
        return stack[stack.length - 1]?.fn;
    }

    /**
     * Ask the person for typed input in the middle of a run, and wait for the answer. The
     * primitive behind `ask_user` and tool approval: the kind of question is its schema.
     *
     * **Resolves** `accept` with the value, or `decline` when the person declines.
     *
     * **Rejects**, with no answer, with an {@link AparteElicitationAbortError} (its `name` is
     * `'AbortError'`) whose `reason` is `'aborted'` — the turn was stopped, the signal fired,
     * or another request took the question away — or `'no-presenter'`, when nothing is mounted
     * to ask it (with a console warning, once). `await` it in a `try`, or attach a `.catch()`.
     *
     * The question goes to the presenter of the chat that holds `request.target` (see
     * {@link AparteConfig.setElicitationPresenter | setElicitationPresenter()});
     * `<aparte-elicitation>` is the default one, and registers itself once it is in the DOM.
     * A chat shows one question at a time: a second request in the same chat waits until the
     * first is answered or ends, and requests with no `target` share one queue.
     */
    requestUserInput(request: AparteElicitationRequest): Promise<AparteElicitationResult> {
        /*
         * There is no `cancel` result. It is easy to handle as though it were an answer
         * (a stopped turn read as the person refusing a tool they were never shown).
         * A request that ends without an answer rejects instead.
         */
        const queue = this._elicitationQueueKey(request);
        const previous = this._elicitationQueue.get(queue);
        /*
         * Nothing waiting → present in THIS tick.
         *
         * The panel is mounted synchronously today, and the unit tests and the browser
         * E2E both read it on the line after the call. A microtask hop for every
         * request would be an observable change bought for nothing, so the queue only
         * costs a hop when there is actually something ahead.
         */
        const settled = previous === undefined ? this._present(request) : previous.then(
            () => this._present(request),
            () => this._present(request),
        );
        const mine: Promise<void> = settled.then(NOOP, NOOP).then(() => {
            // Drained: back to "nothing waiting", so the next request is immediate
            // again. Guarded because a request enqueued behind this one owns the tail
            // now, and clearing it would drop that one on the floor.
            if (this._elicitationQueue.get(queue) === mine) this._elicitationQueue.delete(queue);
        });
        this._elicitationQueue.set(queue, mine);
        return settled;
    }

    /**
     * Which queue a request waits in: its own chat's.
     *
     * The wait exists so a second question cannot take the panel away from the one on
     * screen — a property of ONE panel, and `_present` routes by target, so a chat is
     * the right unit. One queue for the whole config would let an approval waiting in
     * the first chat hold the second chat's question behind it for ever. Requests that
     * name no chat share the `null` queue, because they all reach the same presenter —
     * the top of the stack.
     */
    private _elicitationQueueKey(request: AparteElicitationRequest): HTMLElement | null {
        return chatBoundaryOf(request.target);
    }

    /** Hand ONE request to the presenter. Called only from the queue. */
    private _present(request: AparteElicitationRequest): Promise<AparteElicitationResult> {
        // Routed by the request's own `target`, so two chats on one page each answer
        // their own questions instead of the last-mounted one answering both.
        const presenter = this._presenterFor(request.target);
        if (!presenter) {
            if (!this._warnedNoPresenter) {
                this._warnedNoPresenter = true;
                console.warn(
                    '[aparte] requestUserInput() was called with no elicitation presenter, '
                    + 'so it rejected with an AbortError — nothing was ever shown to anybody. '
                    + 'Add <aparte-elicitation></aparte-elicitation> '
                    + 'inside your <aparte-chat> (the Angular wrapper\'s tag too) — or, under the '
                    + 'React/Vue/Svelte wrappers, inside their [data-aparte-chat] host (every wrapper '
                    + 'renders it by default, unless you passed `elicitation={false}`) — or register '
                    + 'your own by calling '
                    + 'setElicitationPresenter() on the config this chat resolves — '
                    + 'the scoped one if you passed a `config`, aparteGlobalConfig otherwise.',
                );
            }
            return Promise.reject(new AparteElicitationAbortError('no-presenter'));
        }
        /*
         * Re-checked HERE rather than on the way in: a request can sit in the queue
         * while the turn that raised it is stopped, and opening a panel for a run
         * that is already over would ask the user about nothing.
         */
        if (request.signal?.aborted) return Promise.reject(new AparteElicitationAbortError('aborted'));
        if (this._elicitationObservers.size > 0) return this._presentObserved(presenter, request);
        const answer = presenter(request);
        const signal = request.signal;
        if (!signal) return answer;
        // A stop rejects the request whatever the presenter does with the signal: a custom
        // presenter that never listened to it left the turn waiting on a panel nobody would
        // answer. The presenter is still told, through the same signal, to take its UI down.
        return new Promise((resolve, reject) => {
            const onAbort = (): void => reject(new AparteElicitationAbortError('aborted'));
            signal.addEventListener('abort', onAbort, { once: true });
            answer.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
        });
    }

    /**
     * Be handed every question and approval a chat of this config asks, as it is put on screen,
     * with a way to answer it from anywhere: an inbox of what waits for the person across
     * conversations, a notification with its own buttons.
     *
     * The chat still asks: its panel is up as usual, and the person can answer there.
     * `respond(result)` answers in its place, with what the panel would have resolved (see
     * {@link AparteElicitationPending}); the request resolves with it and the panel is taken
     * down. Whichever answers first is the answer. `settled` tells when it no longer waits,
     * however it ended, so the app takes its own copy down. `request.conversationId` says which
     * conversation asked. A question waiting behind another in the same chat reaches you when
     * its turn comes; an approval a client's `approvalResolver` decides never reaches the chat,
     * so never here either. A listener that throws is reported at the console and harms no one.
     *
     * Returns the function that stops it.
     *
     * @example
     * ```ts
     * aparteGlobalConfig.observeElicitations((pending) => {
     *   inbox.add(pending.request, (answer) => pending.respond(answer));
     *   void pending.settled.then(() => inbox.remove(pending.request));
     * });
     * ```
     */
    observeElicitations(listener: (pending: AparteElicitationPending) => void): () => void {
        this._elicitationObservers.add(listener);
        return () => { this._elicitationObservers.delete(listener); };
    }

    /**
     * {@link _present} with someone outside the chat able to answer: the presenter is handed a
     * signal of its own, fired by a stop of the request as before and by an answer from outside,
     * so its panel goes away whichever way the request ends.
     */
    private _presentObserved(presenter: AparteElicitationPresenter, request: AparteElicitationRequest): Promise<AparteElicitationResult> {
        const takeDown = new AbortController();
        let resolveSettled!: () => void;
        const settled = new Promise<void>((resolve) => { resolveSettled = resolve; });
        return new Promise<AparteElicitationResult>((resolve, reject) => {
            let done = false;
            const stop = request.signal;
            const finish = (settle: () => void): void => {
                if (done) return;
                done = true;
                stop?.removeEventListener('abort', onStop);
                settle();
                if (!takeDown.signal.aborted) takeDown.abort();
                resolveSettled();
            };
            const onStop = (): void => finish(() => reject(new AparteElicitationAbortError('aborted')));
            stop?.addEventListener('abort', onStop, { once: true });
            presenter({ ...request, signal: takeDown.signal }).then(
                (answer) => finish(() => resolve(answer)),
                (error: unknown) => finish(() => reject(error)),
            );
            const pending: AparteElicitationPending = {
                request,
                respond: (answer) => finish(() => resolve(answer)),
                settled,
            };
            for (const listener of [...this._elicitationObservers]) {
                try {
                    listener(pending);
                } catch (error) {
                    console.error('[aparte] an observeElicitations listener threw; the question is still asked.', error);
                }
            }
        });
    }

    /**
     * Put the configuration back to its defaults: the providers and the selected model,
     * the tools with their renderers and summaries, the tool-line provider, the step labels, the renderers and render hooks, the
     * Markdown and highlight providers, the code-language renderers, the sanitizer, the system prompt, the locale, icons,
     * avatars, actions and host handlers, the conversation manager, the question presenters
     * and their queue, the run-event observers. Three things stay: the transport, the key sources added with
     * {@link AparteConfig.registerKeyProvider | registerKeyProvider()} (an `AparteClient`'s
     * `keyResolver` among them), and the {@link AparteConfig.subscribe | subscribe()} listeners.
     */
    reset(): void {
        // Every registry is cleared, not only the selection: they used to survive a reset
        // and grew across single-page navigations.
        this._markdownProvider = undefined;
        this._streamingMarkdownProvider = undefined;
        this._highlightProvider = undefined;
        this._reportedFailures.clear();
        this._codeLanguageRenderers.clear();
        this._systemPromptTemplate = undefined;
        this._systemPromptVarsProvider = undefined;
        this._statusRenderer = undefined;
        this._errorRenderer = undefined;
        this._attachmentRenderer = undefined;
        this._siblingNavRenderer = undefined;
        this._bubbleShellRenderer = undefined;
        this._iconProvider = undefined;
        // Registered defaults are config like any other. Leaving them behind made
        // a test leak its defaults into the next one, which is the same thing a
        // consumer's `reset()` would do to a second chat.
        this._segmentDefaults.clear();
        this._avatarProvider = undefined;
        this._keyProvider = undefined;
        this._conversationManager = undefined;
        this._elicitationPresenters = [];
        // The queues too: a request left waiting across a reset belongs to a chat that
        // no longer exists, and holding a tail would make the next request wait on it.
        this._elicitationQueue.clear();
        this._elicitationObservers.clear();
        this._locale = APARTE_DEFAULT_LOCALE;
        this._actions = [];
        this._sanitizer = defaultSanitizer;
        this._imagePolicy = [];
        this._imageDecider = compileImagePolicy([]);
        this._imagePolicyNamed = false;
        forgetShownImages(this);
        this._linkTarget = 'new-tab';
        // Registries — the leak the audit flagged.
        this._aiProviders.clear();
        this._fetchedModels.clear();
        this._tools.clear();
        this._toolRenderers.clear();
        this._toolRendererOverrides.clear();
        this._activityRenderers.clear();
        this._overrideGeneration++;
        notifyRenderersChanged(this);
        this._toolDisplays.clear();
        this._toolLineProvider = null;
        this._extraToolLineProviders = [];
        this._stepLabels.clear();
        this._streamBlocks.clear();
        this._runEventObservers = [];
        this._modelConfig = {};
        this._requireModelSelection = false;
        this._queueWhileStreaming = false;
        this._autoReply = true;
        this._autoReplyByConversation.clear();
        this._elicitationAllowOther = true;
        this._elicitationLayout = 'stepped';
        this._elicitationAnswerOnClick = true;
        this._elicitationFieldRenderer = undefined;
        this._modelPreferenceProvider = undefined;
        this._approvalPolicy = null;
        this._compactor = null;
        this._bubbleActionsConfig = { ...APARTE_DEFAULT_BUBBLE_ACTIONS };
        this._turnSummary = null;
        this._streamingCaret = false;
        this._dateSeparators = false;
        this._hostHandlers = { ...APARTE_DEFAULT_HOST_HANDLERS };
        this._notify();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Default Fallbacks (Zero-dependency)
    // ─────────────────────────────────────────────────────────────────────────

    private _defaultMarkdownRenderer(raw: string): string {
        // Simple security: Escape HTML tags
        const escaped = escapeHtml(raw);
        // Convert newlines to breaks
        return escaped.replace(/\n/g, '<br>');
    }

    private _defaultHighlightRenderer(code: string): string {
        return `<pre><code>${escapeHtml(code)}</code></pre>`;
    }

}

// ─────────────────────────────────────────────────────────────────────────────
// Export Singleton
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The page-global singleton's key.
 *
 * A `Symbol.for`, and versioned — matching the discipline the instance boundary
 * next door uses (`Symbol.for('aparte.instanceConfig')`). Versioned so that two copies
 * of `@aparte/core` on one page — the ordinary outcome of a `~` peer next to an
 * app-level dependency, or two consumers on different wrapper versions — do not share
 * one instance seen through two `AparteConfig` classes across which `instanceof` is
 * false.
 *
 * The trailing number is a CONTRACT version, not the package version: bump it when
 * the config's shape changes in a way that makes sharing unsafe. Two copies then
 * simply get one global each, which is correct — a copy is consistent with itself.
 */
const GLOBAL_CONFIG_KEY = Symbol.for('aparte.globalConfig.1');

function getGlobalConfig(): AparteConfig {
    if (typeof window !== 'undefined') {
        if (!(window as unknown as Record<symbol, AparteConfig>)[GLOBAL_CONFIG_KEY]) {
            (window as unknown as Record<symbol, AparteConfig>)[GLOBAL_CONFIG_KEY] = new AparteConfig();
        }
        return (window as unknown as Record<symbol, AparteConfig>)[GLOBAL_CONFIG_KEY]!;
    }
    // Fallback for non-browser environments (e.g., SSR, tests)
    return new AparteConfig();
}

/**
 * The page-wide configuration: every chat reads it unless an ancestor carries an instance of
 * its own ({@link attachConfig}). There is one per window, kept on `window`, so two copies of
 * the package on one page share it; off the browser (a server render, a test) each import
 * creates its own.
 */
export const aparteGlobalConfig = getGlobalConfig();

// Inject default styles for skeletons if needed (optional)
// Note: In a real app we might want to use a stylesheet or shadow DOM styles

/**
 * Detail payload for `aparte-config-change`, dispatched on `window` whenever any
 * provider, locale, action or model setting changes.
 *
 * Every core component that draws config-derived text or chrome listens for it. `config` is
 * what makes per-instance config work: a
 * component resolving to a different instance compares it and skips the rebuild
 * instead of every chat on the page reacting to every config's change.
 *
 * @event aparte-config-change
 */
export interface AparteConfigChangeEventDetail {
    /** The config instance that changed — compare against your own before reacting. */
    config: AparteConfig;
    /** Its model configuration, after the change. */
    modelConfig: AparteModelConfig;
}
