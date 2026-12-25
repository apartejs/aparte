import {
    aparteGlobalConfig,
    deferHydrationOf,
    dispatchChatEvent,
    resolveConfig,
    type AparteConfig,
    type AparteConfigAware,
    type AparteAIProvider,
    type AparteModelChangeEventDetail,
    mountSelect,
    releaseRoles,
    type RoleAsk,
    type RoleHandle,
    type AparteCollectCommandsEventDetail,
} from '@aparte/core';
import { loadModelList, type ProviderModels } from './model-list.js';
import { word } from './words.js';


/** A number per provider object, so two providers under one id are told apart (`_providersKey`). */
const providerSerials = new WeakMap<AparteAIProvider, number>();
let nextProviderSerial = 0;
function providerSerial(provider: AparteAIProvider): number {
    let serial = providerSerials.get(provider);
    if (serial === undefined) providerSerials.set(provider, (serial = ++nextProviderSerial));
    return serial;
}

interface CommandRow {
    id: string;
    label: string;
    icon?: string;
    run?(): void;
    children?: CommandRow[];
}

/**
 * Selects an AI provider and a model. Renders an `<aparte-select>` with providers
 * grouped into `<aparte-optgroup>`s — a single provider renders a flat list — which is
 * what makes the BYOK pattern possible without core knowing about any vendor.
 *
 * These tags sat at the top of the file, above the imports and a helper, so nothing
 * read them: TypeScript associates only the comment adjacent to the declaration. This
 * package ships no manifest of its own today (only `@aparte/core` runs `cem analyze`),
 * so the loss was invisible to tooling — but it is also what an editor shows on hover,
 * and what a typed framework wrapper is written from.
 *
 * @element aparte-model-selector
 * @attr {string} commands - `false` keeps `/model` out of `@aparte/plugin-triggers`' menu.
 * @attr {boolean} auto-select - Selects the first model as soon as one is available.
 * @attr {boolean} persist - Writes the selection into the config, which is what the next message is sent with.
 *   Without it the picker only fires `aparte-model-change`, and applying the choice is the app's. It does not
 *   outlive a reload on its own: that takes `setModelPreferenceProvider()` and `restoreModelPreference()`.
 * @attr {boolean} searchable - Adds the dropdown's filter field.
 * @attr {boolean} details - Shows, under each model's name, its `description` and its `contextWindow` — the metadata a provider already declares. The trigger keeps the name alone; the filter searches the line too.
 * @attr {string} placeholder - Overrides the text shown while nothing is selected.
 * @attr {boolean} disabled - Disables the picker. Inside an `<aparte-composer>` it also follows the
 *   composer's own `disabled`, so a disabled composer does not leave its model picker operable.
 *
 * @fires {CustomEvent<AparteModelChangeEventDetail>} aparte-model-change - The provider or the model changed; carries both ids.
 *
 * @example
 * <!-- Mount it in the composer's toolbar; it reads the models the config already knows. -->
 * <aparte-composer-toolbar>
 *   <aparte-model-selector searchable placeholder="Pick a model"></aparte-model-selector>
 * </aparte-composer-toolbar>
 */
export class AparteModelSelector extends HTMLElement implements AparteConfigAware {
    private _currentProviderId: string | null = null;
    private _currentModelId: string | null = null;
    private _providerModels: ProviderModels[] = [];
    private _isLoading = false;
    /** A load was asked for while one ran; the running one goes round again. */
    private _reloadQueued = false;
    /** Bumped by {@link _restartLoading}: a load of an older generation discards its result. */
    private _loadGeneration = 0;
    /** The providers the current list was built from, as {@link _providersKey} gives them. */
    private _loadedProvidersKey = '';
    private _expandedGroups: Set<string> = new Set();
    private _loadingGroups: Set<string> = new Set();
    private _box: HTMLElement | null = null;
    private _list: RoleHandle<'select'> | null = null;

    /**
     * Config governing THIS element — nearest instance boundary, else the global.
     *
     * Cached rather than resolved per call, because this element does not only
     * READ it: it holds a `subscribe()` registration keyed on the object. That
     * cache is only correct if something tells us when the boundary changes, and
     * under all four wrappers it does change after we connect —
     * `AparteChatHost.bind()` runs `attachConfig` from a post-mount hook. Hence
     * {@link AparteConfigAware}; without it this element served the global config's
     * providers to a chat that was given its own.
     */
    private _cfg: AparteConfig = aparteGlobalConfig;

    private _configUnsubscribe: (() => void) | null = null;

    // Bound handlers for cleanup
    private _onGroupOpen = (id: string): void => { if (!this._loadingGroups.has(id)) void this._openGroup(id); };
    /** The composer we sit in, if any — its `disabled` is ours too. */
    private _composer: Element | null = null;
    private _boundComposerChange = (): void => { this._syncDisabled(); };

    static get observedAttributes(): string[] {
        return ['persist', 'auto-select', 'searchable', 'placeholder', 'disabled', 'details'];
    }

    /** Answers `@aparte/plugin-triggers`' menu with `/model`, unless `commands="false"`. */
    private readonly _onCollectCommands = (e: Event): void => {
        const { detail } = e as CustomEvent<AparteCollectCommandsEventDetail>;
        if (detail.config !== this._cfg || this.getAttribute('commands') === 'false' || this._providerModels.length === 0 || this._isDisabled()) return;
        // Several chats can share a config: each selector answers for its own.
        const chat = this.closest('aparte-chat, [data-aparte-chat]');
        if (this._composer ? this._composer !== detail.composer : chat && chat !== detail.chat) return;
        const several = this._providerModels.length > 1;
        const rows = (entry: ProviderModels): CommandRow[] => entry.models.map((model) => ({
            id: `${entry.provider.id}::${model.id}`,
            label: model.name || model.id,
            ...(entry.provider.id === this._currentProviderId && model.id === this._currentModelId ? { icon: 'check' } : {}),
            run: () => this._pick(entry.provider.id, model.id),
        }));
        detail.add({
            id: 'model',
            order: 60,
            description: this._cfg.t('triggersCommandModel'),
            children: several
                ? this._providerModels.map((entry) => ({ id: entry.provider.id, label: entry.provider.getMetadata().name, children: rows(entry) }))
                : rows(this._providerModels[0]!),
        });
    };

    async connectedCallback(): Promise<void> {
        this._cfg = resolveConfig(this);
        window.addEventListener('aparte-collect-commands', this._onCollectCommands);
        // A fresh mount always does a full load, whatever a previous mount left running.
        this._restartLoading();
        this._providerModels = [];

        // The public event, not the composer's private bus: a disabled composer says so
        // through `aparte-composer-change`, and the picker inside it follows.
        this._composer = this.closest('aparte-composer');
        this._composer?.addEventListener('aparte-composer-change', this._boundComposerChange);

        // Seed selection from the resolved config first (handles race conditions)
        this._seenConfigSelection = this._configSelectionKey();
        const config = this._cfg.getModelConfig();
        if (config.defaultProvider && config.defaultModel) {
            this._currentProviderId = config.defaultProvider;
            this._currentModelId = config.defaultModel;
        } else {
            this._loadPersistedSelection();
        }

        // Subscribe BEFORE the first load, not after it. Importing this plugin defines the
        // element, and a tag already in the page connects right then — before the module
        // that imported it has run the rest of its body, which is where the providers get
        // registered. Subscribed after the `await`, that registration fired into nothing
        // and the picker stayed empty for the life of the page.
        this._subscribeToConfig();
        if (await this._loadAllProviderModels()) this._render();
    }

    /**
     * The config's own selection when this element last read it. A change to IT is someone
     * choosing a model (an onboarding flow, `setModelConfig`); every other config change — a
     * language, a provider, an icon — leaves the person's own pick alone. Compared with the
     * pick instead, a pick made without `persist` (which writes nothing to the config) was
     * put back to the config's default by the next unrelated change.
     */
    private _seenConfigSelection = '';

    private _configSelectionKey(): string {
        const c = this._cfg.getModelConfig();
        return `${c.defaultProvider ?? ''}::${c.defaultModel ?? ''}`;
    }

    /**
     * The registered providers, as one comparable string: what the list was built from. Each
     * provider OBJECT, not only its id: an app replaces a catalogue whose models changed by
     * registering another under the same id, and a key of ids said nothing had changed, so the
     * old models stayed listed (apartejs/aparte#276).
     */
    private _providersKey(): string {
        return this._cfg.getAIProviders().map(p => `${p.id}\u0000${providerSerial(p)}`).join('\n');
    }

    /** Listen for configuration changes (e.g. from an onboarding flow). */
    private _subscribeToConfig(): void {
        this._configUnsubscribe?.();
        this._configUnsubscribe = this._cfg.subscribe(() => {
            void (async () => {
                // Guard: only react if the model config actually changed relative to what we
                // read — its selection, or the set of providers the list was built from
                // (an app that registers a provider once a key is typed in its settings).
                const selectionMoved = this._configSelectionKey() !== this._seenConfigSelection;
                // Not while a load runs: `_loadedProvidersKey` is still the key of the list
                // before it, so "nothing changed" could be read against a list about to be
                // replaced. An app that unregisters a catalogue and registers its new one at
                // once had the second change taken for no change, and the running load, which
                // saw no provider, wrote an empty list (#276). Asked again, a running load
                // goes round once more and reads the providers as they are now.
                if (!selectionMoved &&
                    !this._isLoading &&
                    this._providerModels.length > 0 &&
                    this._providersKey() === this._loadedProvidersKey) {
                    // …but a config change is not only a MODEL change. A language
                    // switch fires this subscription too, hit this guard, and left
                    // the placeholder in the previous language — the one string this
                    // element takes from the locale, and the only one a user sees
                    // before opening the list.
                    //
                    // The guard stays: a full `_render()` re-loads every provider's
                    // models asynchronously and would close an open dropdown and
                    // discard a typed search. So the cheap path is a relabel — one
                    // attribute, no rebuild — which is the same contract a segment
                    // renderer's `relabel` works under.
                    this._list?.update(this._props());
                    return;
                }

                if (selectionMoved) {
                    this._seenConfigSelection = this._configSelectionKey();
                    this._loadPersistedSelection();
                }
                if (await this._loadAllProviderModels()) this._render();
            })();
        });
    }

    /** How a token count is written in the locale's language: 128K, 128 k… */
    private _tokenFormat(): Intl.NumberFormat {
        return new Intl.NumberFormat(this._cfg.getLocale().tag || undefined, { notation: 'compact', maximumFractionDigits: 1 });
    }

    /** The line under a model's name with `details`: what its provider declares about it. */
    private _metaText(m: { description?: string; contextWindow?: number }, tokens: Intl.NumberFormat): string {
        const parts: string[] = [];
        if (m.description) parts.push(m.description);
        if (m.contextWindow && m.contextWindow > 0) {
            const size = tokens.format(m.contextWindow);
            parts.push((this._cfg.t('modelContextWindow') || '{n} context').replace('{n}', () => size));
        }
        return parts.join(' · ');
    }

    disconnectedCallback(): void {
        window.removeEventListener('aparte-collect-commands', this._onCollectCommands);
        releaseRoles(this);
        this._composer?.removeEventListener('aparte-composer-change', this._boundComposerChange);
        this._composer = null;
        this._configUnsubscribe?.();
    }

    /**
     * The boundary above us appeared or changed: move the subscription and reload,
     * because a different config means different providers and a different
     * selection.
     *
     * See {@link AparteConfigAware}. The element's own per-instance tests passed
     * before this existed only because they mount the boundary FIRST — the one
     * ordering no wrapper produces.
     */
    aparteConfigChanged(next: AparteConfig): void {
        this._configUnsubscribe?.();
        this._configUnsubscribe = null;
        this._cfg = next;
        if (!this.isConnected) return;
        void (async () => {
            this._restartLoading();
            this._providerModels = [];
            this._seenConfigSelection = this._configSelectionKey();
            const model = this._cfg.getModelConfig();
            if (model.defaultProvider && model.defaultModel) {
                this._currentProviderId = model.defaultProvider;
                this._currentModelId = model.defaultModel;
            } else {
                this._loadPersistedSelection();
            }
            this._subscribeToConfig();
            if (await this._loadAllProviderModels()) this._render();
        })();
    }

    attributeChangedCallback(_name: string, previous: string | null, value: string | null): void {
        if (previous === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (this.isConnected && !this._isLoading) {
            this._render();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Public API
    // ─────────────────────────────────────────────────────────────────────────

    /** Current provider ID. */
    get providerId(): string | null {
        return this._currentProviderId;
    }

    /** Current model ID. */
    get modelId(): string | null {
        return this._currentModelId;
    }

    /** Programmatically set the selection. */
    setSelection(providerId: string, modelId: string): void {
        this._select(providerId, modelId, false);
    }

    /**
     * The person chose a model outside the list (`/model`): told as `picked`, like a pick in
     * the list, and nothing when it is the model already selected.
     */
    private _pick(providerId: string, modelId: string): void {
        if (providerId === this._currentProviderId && modelId === this._currentModelId) return;
        this._select(providerId, modelId, true);
    }

    private _select(providerId: string, modelId: string, picked: boolean): void {
        const previousProviderId = this._currentProviderId;
        const previousModelId = this._currentModelId;
        this._currentProviderId = providerId;
        this._currentModelId = modelId;

        this._list?.update(this._props());

        this._emitChange(previousProviderId, previousModelId, picked);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Data Loading
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Load every provider's models. A call that arrives while a load runs does not start a
     * second one and does not vanish either: the running load goes round again, reading
     * what changed meanwhile, and answers `false` so its caller leaves the render to the
     * load that is still running.
     */
    private async _loadAllProviderModels(): Promise<boolean> {
        if (this._isLoading) {
            this._reloadQueued = true;
            return false;
        }
        const generation = this._loadGeneration;
        this._isLoading = true;
        try {
            do {
                this._reloadQueued = false;
                await this._loadOnce(generation);
            } while (this._reloadQueued && this.isConnected && generation === this._loadGeneration);
        } finally {
            // A restart already handed the flag to the load that replaced this one.
            if (generation === this._loadGeneration) this._isLoading = false;
        }
        return generation === this._loadGeneration;
    }

    /**
     * Start over: a mount, or a new config above us. A load still in flight from before
     * keeps running — its fetches cannot be called back — but it is now of an older
     * generation, so it discards what it brings back instead of writing it over the list
     * the new load builds. Under every wrapper this is the normal order: the element
     * connects on the global config, then `bind()` attaches the chat's own, and a slow
     * global `/models` used to land last and win.
     */
    private _restartLoading(): void {
        this._loadGeneration++;
        this._isLoading = false;
        this._reloadQueued = false;
    }

    private async _loadOnce(generation: number): Promise<void> {
        // Read before the fetches: what changes while they run is the next round's.
        const providersKey = this._providersKey();
        const list = await loadModelList(this._cfg);
        if (generation !== this._loadGeneration) return;
        this._providerModels = list;
        this._loadedProvidersKey = providersKey;
    }

    private async _openGroup(id: string): Promise<void> {
        this._expandedGroups.add(id);
        const pm = this._providerModels.find(p => p.provider.id === id);
        if (!pm || !pm.provider.fetchModels) { this._render(); return; }

        this._loadingGroups.add(id);
        this._render();
        try {
            // Retrieve latest models via Config (provider-agnostic)
            const freshModels = await this._cfg.refreshProviderModels(id);
            if (freshModels && freshModels.length > 0) pm.models = freshModels;
        } catch (error) {
            console.error(`[AparteModelSelector] Lazy fetch failed for ${id}:`, error);
        } finally {
            this._loadingGroups.delete(id);
            this._render();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Rendering
    // ─────────────────────────────────────────────────────────────────────────

    /** Our own attribute, or the disabled state of the composer we sit in. */
    private _isDisabled(): boolean {
        return this.hasAttribute('disabled') || (this._composer?.hasAttribute('disabled') ?? false);
    }

    private _syncDisabled(): void {
        this._list?.update(this._props());
    }

    /** The list as data: one group with no heading for a single provider, one per provider otherwise. */
    private _props(): RoleAsk<HTMLElement>['select'] {
        const tokens = this.hasAttribute('details') ? this._tokenFormat() : null;
        const several = this._providerModels.length > 1;
        return {
            label: this._cfg.getLocale()['modelSelectorPlaceholder'] || 'Select a model...',
            hideLabel: true,
            placeholder: this.getAttribute('placeholder') || this._cfg.getLocale()['modelSelectorPlaceholder'] || 'Select a model...',
            value: this._currentModelId ? `${this._currentProviderId}::${this._currentModelId}` : null,
            disabled: this._isDisabled(),
            size: 'sm',
            // In the message box, whose own frame is around it.
            emphasis: this._composer ? 'quiet' : 'soft',
            search: this.hasAttribute('searchable') ? { placeholder: word(this._cfg, 'searchModels'), empty: word(this._cfg, 'noModelFound') } : null,
            groups: this._providerModels.map(({ provider, models }) => ({
                id: provider.id,
                label: several ? provider.getMetadata().name : null,
                open: !several || this._expandedGroups.has(provider.id),
                loading: this._loadingGroups.has(provider.id),
                options: models.map((m) => ({
                    value: `${provider.id}::${m.id}`,
                    label: m.name,
                    description: (tokens && this._metaText(m, tokens)) || null,
                })),
            })),
            onValue: this._onPick,
            onGroupOpen: this._onGroupOpen,
        };
    }

    private _render(): void {
        if (!this.isConnected) return;
        const first = this._providerModels[0];
        const firstModel = first?.models[0];
        if (!this._currentModelId && this.hasAttribute('auto-select') && first && firstModel) {
            this._currentProviderId = first.provider.id;
            this._currentModelId = firstModel.id;
            // Emit the initial change once the element settles
            setTimeout(() => this._emitChange(undefined, undefined, false), 0);
        }
        if (this._list) { this._list.update(this._props()); return; }
        this._box ??= document.createElement('span');
        this._box.style.display = 'contents';
        this.replaceChildren(this._box); // what a restored page, or a fallback text, left here goes
        this._list = mountSelect(this._box, this._props(), { owner: this });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Event Handling
    // ─────────────────────────────────────────────────────────────────────────

    private _onPick = (value: string): void => {
        const previousProviderId = this._currentProviderId;
        const previousModelId = this._currentModelId;

        // Parse composite value "providerId::modelId"
        const [providerId, modelId] = value.split('::');
        // `setSelection` moved the select, and says so itself: once, with what it changed from.
        if (providerId === this._currentProviderId && modelId === this._currentModelId) return;

        this._currentProviderId = providerId || null;
        this._currentModelId = modelId || null;

        this._list?.update(this._props());
        this._emitChange(previousProviderId, previousModelId, true);
    };

    /** `picked`: the person chose it, in the list or through `/model`, rather than code or `auto-select`. */
    private _emitChange(previousProviderId: string | null | undefined, previousModelId: string | null | undefined, picked: boolean): void {
        const detail: AparteModelChangeEventDetail = {
            providerId: this._currentProviderId || undefined,
            modelId: this._currentModelId || '',
            previousProviderId: previousProviderId || undefined,
            previousModelId: previousModelId || undefined,
            picked,
        };

        dispatchChatEvent(this, 'aparte-model-change', detail);

        // Persist if enabled
        if (this.hasAttribute('persist')) {
            this._persistSelection();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Persistence (opt-in)
    // ─────────────────────────────────────────────────────────────────────────

    private _persistSelection(): void {
        if (!this._currentProviderId || !this._currentModelId) return;

        // Sync with the config — auto-save is handled by its setModelConfig()
        // if a AparteModelPreferenceProvider has been registered by the host app.
        const currentConfig = this._cfg.getModelConfig();
        if (currentConfig.defaultProvider === this._currentProviderId &&
            currentConfig.defaultModel === this._currentModelId) {
            return;
        }

        this._seenConfigSelection = `${this._currentProviderId}::${this._currentModelId}`;
        this._cfg.setModelConfig({
            defaultProvider: this._currentProviderId,
            defaultModel: this._currentModelId,
        });
    }

    private _loadPersistedSelection(): void {
        // The resolved config is the single source of truth. The host app is
        // responsible for restoring preferences into it (via restoreModelPreference())
        // before this component mounts.
        const config = this._cfg.getModelConfig();
        if (config.defaultProvider && config.defaultModel) {
            this._currentProviderId = config.defaultProvider;
            this._currentModelId = config.defaultModel;
        }
        // else: no-op — the config is empty
    }
}

// Register the custom element
if (!customElements.get('aparte-model-selector')) {
    // Before defining, like core's own elements: in a server-rendered chat the tag waits
    // for the wrapper's release instead of drawing into the DOM the framework hydrates.
    deferHydrationOf(AparteModelSelector);
    customElements.define('aparte-model-selector', AparteModelSelector);
}

declare global {
    interface HTMLElementTagNameMap {
        'aparte-model-selector': AparteModelSelector;
    }
}
