/**
 * The half of the config that needs no page.
 *
 * What a conversation runs on — models, keys, the transport, the prompt, tools and approvals,
 * the words — is read by code with nothing to draw: a server, a worker, a mobile app. What only
 * a page has (renderers, icons, the sanitizer, the questions) stays in `aparte-config.ts`, whose
 * class extends this one. Nothing here may import a renderer, an element or the DOM.
 */
import { type AparteLocale, type AparteLocaleExtensions, APARTE_DEFAULT_LOCALE } from './locale.js';
import type { AparteAIProvider, AparteAIModel, AparteModelConfig } from '../types/model-provider.js';
import type { AparteTransport } from '../transport/types.js';
import { AparteDirectTransport } from '../transport/direct-transport.js';
import type { AparteTool, AparteToolHandler, AparteToolCall, AparteApprovalPolicy, AparteApprovalRuling, AparteTurnContext } from '../types/tools.js';
import type { AparteSegmentDefaults } from '../types/segments.js';
import type { AparteStreamBlock } from '../types/stream-blocks.js';
import type { AparteCompactor } from '../types/compactor.js';
import type { AparteConversationManager } from '../conversations/conversation-manager.js';
import { askOnList } from '../elicitation/ask-on-list.js';
import { AparteElicitationAbortError, type AparteElicitationRequest, type AparteElicitationResult } from '../elicitation/types.js';
import { storeOf } from '../session/chat-store.js';
import { waitsOf } from '../session/chat-waits.js';

export type AparteSystemPromptVarsProvider = () => Record<string, string>;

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

/** A promise, or anything that answers like one. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
    return typeof (value as { then?: unknown } | null)?.then === 'function';
}

/**
 * The settings of a chat without a page: its models and keys, its transport, its system prompt,
 * its tools and approvals, its conversations, its locale. Create one where nothing is drawn by
 * aparté: a server, a worker, a mobile app. On a page, use {@link AparteConfig}, which is this
 * and everything that is drawn.
 */
export class AparteLogicConfig {
    protected _systemPromptTemplate?: string;
    protected _systemPromptVarsProvider?: AparteSystemPromptVarsProvider;
    protected _keyProvider?: AparteKeyProvider;
    /**
     * Sources added with `registerKeyProvider` — consulted before `_keyProvider`,
     * newest first (see `getKey`).
     */
    protected _extraKeyProviders: Set<AparteKeyProvider> = new Set();
    protected _locale: AparteLocale = APARTE_DEFAULT_LOCALE;
    protected _listeners: Set<() => void> = new Set();

    // AI Provider Management (BYORK)
    protected _aiProviders: Map<string, AparteAIProvider> = new Map();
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
    protected _fetchedModels: Map<string, AparteAIModel[]> = new Map();
    protected _modelConfig: AparteModelConfig = {};
    /** Opt-in: gate the composer (block send + grey out) until a model is selected. */
    protected _requireModelSelection = false;
    protected _queueWhileStreaming = false;
    protected _autoReply = true;
    protected _autoReplyByConversation = new Map<string, boolean>();
    // Transport: where chat requests go + how auth is handled (AparteDirectTransport = browser-direct).
    protected _transport: AparteTransport = new AparteDirectTransport();
    protected _modelPreferenceProvider?: AparteModelPreferenceProvider;
    // Per-call approval policy (a mode: plan / ask / auto). `null` = the tools' own flags.
    protected _approvalPolicy: AparteApprovalPolicy | null = null;
    // What makes the context smaller — `@aparte/plugin-compaction` registers itself here. `null` = nothing does.
    protected _compactor: AparteCompactor | null = null;

    // Conversation persistence (optional, agnostic)
    protected _conversationManager?: AparteConversationManager;

    // Tool Registry
    protected _tools: Map<string, { tool: AparteTool; handler: AparteToolHandler }> = new Map();
    /** Tagged blocks the stream parser recognises in the prose — see {@link registerStreamBlock}. */
    protected _streamBlocks: Map<string, AparteStreamBlock> = new Map();
    protected _segmentDefaults: Map<string, AparteSegmentDefaults> = new Map();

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
                || JSON.stringify(this.getCurrentModel()?.reasoning) !== levelsBefore) this._notify(true);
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
     * call nobody needed to ask about never waits a tick. `policy`: the one of a conversation out
     * of sight, where it is not the registered one.
     * @internal
     */
    ruleOnToolCallNow(call: AparteToolCall, turn?: AparteTurnContext, policy = this._approvalPolicy): AparteApprovalRuling | Promise<AparteApprovalRuling> {
        const tool = this._tools.get(call.name)?.tool;
        const fallback = (): AparteApprovalRuling => (tool?.needsApproval ? { verdict: 'ask' } : { verdict: 'allow', ungated: true });
        const ruling = policy?.(call, tool, turn);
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

        this._notify(true);
    }

    /**
     * Subscribe to configuration changes
     * @returns Unsubscribe function
     */
    subscribe(callback: () => void): () => void {
        this._listeners.add(callback);
        return () => this._listeners.delete(callback);
    }

    /** `_model`: nothing but the model chosen, or what is known of it, changed. For what draws: it hears it through the page. */
    protected _notify(_model = false): void {
        // Each listener is isolated: one throwing/slow subscriber must not abort
        // the loop and starve the others of the notification.
        this._listeners.forEach(cb => {
            try { cb(); } catch (err) {
                console.error('[AparteConfig] A config-change listener threw', err);
            }
        });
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
                `[AparteConfig] Provider "${providerId}".getModels() returned a Promise, so its models are unknown here. `
                + 'Return the list at once, and fetch it in fetchModels().'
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

    // ─────────────────────────────────────────────────────────────────────────
    // Conversation Manager (optional, agnostic persistence layer)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Register a AparteConversationManager so any UI controller can persist & load
     * conversations without coupling to a framework wrapper.
     */
    setConversationManager(manager: AparteConversationManager): void {
        this._conversationManager = manager;
        this._notify();
    }

    /** Returns the registered AparteConversationManager, or undefined if none. */
    getConversationManager(): AparteConversationManager | undefined {
        return this._conversationManager;
    }

    /**
     * Ask the person for typed input in the middle of a run, and wait for the answer: a tool's
     * question, put on the list of what its chat waits for (`getSnapshot().waiting`) and answered
     * there (`session.answer`). `request.target` is the tool context's `target`.
     *
     * Rejects with an {@link AparteElicitationAbortError}: `'aborted'` when the reply is stopped,
     * `'no-presenter'` when nobody reads the list, or when `target` is no chat.
     */
    requestUserInput(request: AparteElicitationRequest): Promise<AparteElicitationResult> {
        const waits = waitsOf(request) ?? storeOf(request.target)?.waits;
        return waits ? askOnList(waits, request) : Promise.reject(new AparteElicitationAbortError('no-presenter'));
    }

    /**
     * Put the settings back to their defaults: the providers and the selected model, the tools
     * and the approval policy, the system prompt, the locale, the stream blocks and segment
     * defaults, the conversation manager and the compactor. Three things stay: the transport,
     * the key sources added with `registerKeyProvider()`,
     * and the `subscribe()` listeners, told once at the end.
     */
    reset(): void {
        this._systemPromptTemplate = undefined;
        this._systemPromptVarsProvider = undefined;
        this._keyProvider = undefined;
        this._conversationManager = undefined;
        this._locale = APARTE_DEFAULT_LOCALE;
        this._modelConfig = {};
        this._requireModelSelection = false;
        this._queueWhileStreaming = false;
        this._autoReply = true;
        this._modelPreferenceProvider = undefined;
        this._approvalPolicy = null;
        this._compactor = null;
        // Registered defaults are config like any other. Leaving them behind made
        // a test leak its defaults into the next one, which is the same thing a
        // consumer's `reset()` would do to a second chat.
        this._segmentDefaults.clear();
        this._aiProviders.clear();
        this._fetchedModels.clear();
        this._tools.clear();
        this._streamBlocks.clear();
        this._autoReplyByConversation.clear();
        this._notify();
    }
}
