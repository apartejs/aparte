import {
    aparteGlobalConfig,
    deferHydrationOf,
    resolveConfig,
    type AparteConfig,
    type AparteConfigAware,
    type AparteReasoningOption,
    mountSelect,
    releaseRoles,
    type RoleHandle,
} from '@aparte/core';
import { word } from './words.js';

/**
 * Picks the reasoning level of the selected model, among the ones that model declares
 * (`AparteAIModel.reasoning`): an effort word or a token budget, whatever its API takes, with the
 * app's labels. Absent for a model that declares none, so it never offers a level that nothing
 * would send. A pick goes into the config (`AparteModelConfig.reasoning`) the next turns are sent
 * with; core sends it only to a model that declares it, and the provider only if its own model
 * list does.
 *
 * Until a level is picked it shows the one the model declares as its `default`, which is what the
 * model runs at when none is sent.
 *
 * @element aparte-reasoning-selector
 * @attr {string} placeholder - Shown while no level is picked and the model declares no default. Defaults to "Reasoning" in the chat's language (`reasoningLevel` in the locale).
 * @attr {boolean} disabled - Disables the picker. Inside an `<aparte-composer>` it also follows the
 *   composer's own `disabled`.
 *
 * @example
 * <!-- Beside the model picker: it shows the levels of the model selected there. -->
 * <aparte-composer-toolbar>
 *   <aparte-model-selector persist></aparte-model-selector>
 *   <aparte-reasoning-selector></aparte-reasoning-selector>
 * </aparte-composer-toolbar>
 */
export class AparteReasoningSelector extends HTMLElement implements AparteConfigAware {
    /** Config governing this element: the nearest instance boundary, else the global one. */
    private _cfg: AparteConfig = aparteGlobalConfig;
    private _unsubscribe: (() => void) | null = null;
    private _box: HTMLElement | null = null;
    private _list: RoleHandle<'select'> | null = null;
    /** The levels it lists. */
    private _options: readonly AparteReasoningOption[] = [];
    /** The composer we sit in, if any: its `disabled` is ours too. */
    private _composer: Element | null = null;
    private readonly _onComposerChange = (): void => { this._render(); };
    private readonly _onValue = (value: string): void => {
        // The option's value is its index, so a budget comes back the number it was.
        const option = this._options[Number(value)];
        if (option) this._cfg.setModelConfig({ reasoning: option.value });
    };

    static get observedAttributes(): string[] {
        return ['placeholder', 'disabled'];
    }

    connectedCallback(): void {
        this._cfg = resolveConfig(this);
        this._composer = this.closest('aparte-composer');
        this._composer?.addEventListener('aparte-composer-change', this._onComposerChange);
        this._subscribe();
        this._render();
    }

    disconnectedCallback(): void {
        this._composer?.removeEventListener('aparte-composer-change', this._onComposerChange);
        this._composer = null;
        this._unsubscribe?.();
        this._unsubscribe = null;
        releaseRoles(this);
    }

    /** The boundary above us appeared or changed: read the other config. See {@link AparteConfigAware}. */
    aparteConfigChanged(next: AparteConfig): void {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._cfg = next;
        if (!this.isConnected) return;
        this._subscribe();
        this._render();
    }

    attributeChangedCallback(_name: string, previous: string | null, value: string | null): void {
        if (previous === value) return; // a wrapper re-applying its props writes the same string again
        if (this.isConnected) this._render();
    }

    /** Every config change: the selected model, its fetched list, the pick, the language. */
    private _subscribe(): void {
        this._unsubscribe?.();
        this._unsubscribe = this._cfg.subscribe(() => { this._render(); });
    }

    private _render(): void {
        const levels = this._cfg.getCurrentModel()?.reasoning;
        const options = levels?.options ?? [];
        this._options = options;
        this.hidden = options.length === 0;
        if (this.hidden) {
            this._list?.destroy();
            this._list = null;
            this.replaceChildren();
            return;
        }
        // The pick if this model takes it, else what the model runs at with none sent.
        const picked = this._cfg.getModelConfig().reasoning;
        let index = options.findIndex((option) => option.value === picked);
        if (index < 0 && levels?.default !== undefined) index = options.findIndex((option) => option.value === levels.default);
        // The placeholder is also the picker's name, as for the model picker: it is called what it
        // shows while nothing is picked, and an app's own word survives a change of language.
        const name = this.getAttribute('placeholder') || word(this._cfg, 'reasoningLevel');
        const ask = {
            label: name, hideLabel: true, placeholder: name, value: index >= 0 ? String(index) : null,
            // The option's value is its index, so a budget comes back the number it was.
            groups: [{ id: 'levels', options: options.map((option, i) => ({ value: String(i), label: option.label ?? String(option.value) })) }],
            // In the message box, whose own frame is around it.
            emphasis: this._composer ? 'quiet' : 'soft',
            disabled: this.hasAttribute('disabled') || (this._composer?.hasAttribute('disabled') ?? false),
            onValue: this._onValue,
        } as const;
        // The same list whatever changed: told, one that is open stays open.
        if (this._list && this._box?.parentElement === this) { this._list.update(ask); return; }
        this._list?.destroy();
        this._box = document.createElement('div');
        this.replaceChildren(this._box); // then the ask: a kit draws where the box is
        this._list = mountSelect(this._box, ask, { owner: this });
    }
}

if (!customElements.get('aparte-reasoning-selector')) {
    // Before defining, like core's own elements: in a server-rendered chat the tag waits for the
    // wrapper's release instead of drawing into the DOM the framework hydrates.
    deferHydrationOf(AparteReasoningSelector);
    customElements.define('aparte-reasoning-selector', AparteReasoningSelector);
}

declare global {
    interface HTMLElementTagNameMap {
        'aparte-reasoning-selector': AparteReasoningSelector;
    }
}
