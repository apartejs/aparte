/**
 * `<aparte-approval-mode>` — the switch between the four modes, for the composer's toolbar.
 *
 * Mounted where the host wants it, like `<aparte-model-selector>`: the composer is light
 * DOM with no registry, so a control is placed by writing its tag inside
 * `<aparte-composer-toolbar>`. It resolves the config it sits in (`resolveConfig`) and the
 * controller `setupApproval` installed there — with none, it renders disabled and says
 * so once in the console, the way core does for a missing presenter: an affordance that
 * cannot act is not offered.
 */
import {
    resolveConfig, subscribeConfigChange, escapeHtml, escapeAttr, cssEscape, deferHydrationOf, dispatchChatEvent,
    type AparteConfig, type AparteConfigAware, type AparteSelectChangeDetail,
} from '@aparte/core';
import { getApprovalController, type ApprovalController, type ApprovalModeChangeDetail } from './approval.js';
import { APPROVAL_MODES, APPROVAL_MODE_LABELS, type ApprovalMode } from './policy.js';

const DEFAULT_LABELS = APPROVAL_MODE_LABELS;

/**
 * A select over the four approval modes — plan, ask, auto-edit, auto — bound to the
 * `setupApproval()` of the config this element resolves.
 *
 * @element aparte-approval-mode
 *
 * @example Beside the model selector, in the composer's toolbar
 * ```html
 * <aparte-composer>
 *   <aparte-composer-input></aparte-composer-input>
 *   <aparte-composer-toolbar>
 *     <aparte-approval-mode></aparte-approval-mode>
 *   </aparte-composer-toolbar>
 * </aparte-composer>
 * ```
 *
 * @fires {CustomEvent<ApprovalModeChangeDetail>} aparte-approval-mode-change - After a switch: `{ mode, previousMode }`. Bubbles and crosses shadow roots.
 */
export class AparteApprovalMode extends HTMLElement implements AparteConfigAware {
    private _cfg: AparteConfig | null = null;
    private _controller: ApprovalController | undefined;
    private _unsubscribe: (() => void) | null = null;
    private _configUnsubscribe: (() => void) | null = null;
    private _bound = false;
    private _labels: Partial<Record<ApprovalMode, string>> = {};
    private readonly _onChange = (e: Event): void => {
        const detail = (e as CustomEvent<AparteSelectChangeDetail>).detail;
        const next = detail?.value as ApprovalMode;
        if (!this._controller || !APPROVAL_MODES.includes(next)) return;
        const previous = this._controller.getMode();
        this._controller.setMode(next);
        if (this._controller.getMode() !== previous) {
            // Stamped with the chat it came from: a page with several acts on the right one.
            dispatchChatEvent<ApprovalModeChangeDetail>(this, 'aparte-approval-mode-change', { mode: next, previousMode: previous });
        }
    };

    /** The label of each mode, for a localised host. Missing entries keep the English default. */
    get labels(): Partial<Record<ApprovalMode, string>> { return this._labels; }
    set labels(next: Partial<Record<ApprovalMode, string>>) {
        this._labels = next ?? {};
        if (this.isConnected) this._relabel();
    }

    /** The current mode, or `null` with no setup. */
    get mode(): ApprovalMode | null { return this._controller?.getMode() ?? null; }

    connectedCallback(): void {
        this._bind(resolveConfig(this));
        // A setup that arrives AFTER this element mounted (a later script, a dynamic
        // import), or one that goes away (`dispose()`, `config.reset()`): the config
        // notifies on `setApprovalPolicy`, and the switch re-resolves its controller
        // rather than staying disabled — or wired to nothing — for the life of the page.
        this._configUnsubscribe = subscribeConfigChange(this, () => this._bind(resolveConfig(this)));
    }

    disconnectedCallback(): void {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._configUnsubscribe?.();
        this._configUnsubscribe = null;
        this._bound = false;
        this.querySelector('aparte-select')?.removeEventListener('aparte-select-change', this._onChange);
    }

    /** See `AparteConfigAware`: a boundary moved, so the controller may be another one. */
    aparteConfigChanged(next: AparteConfig): void {
        // Out of the page, `connectedCallback` binds it if it comes back: nobody would undo this one.
        if (this.isConnected) this._bind(next);
    }

    private _bind(cfg: AparteConfig): void {
        const next = getApprovalController(cfg);
        // An unrelated notify (a locale, a provider) must not rebuild the select under an
        // open dropdown: same config, same controller, nothing to rebind.
        if (this._bound && cfg === this._cfg && next === this._controller) return;
        this._bound = true;
        this._cfg = cfg;
        this._unsubscribe?.();
        this._controller = next;
        if (!this._controller) {
            // Asked once the module that imported the plugin has run its body. Importing the
            // plugin defines this element, so a tag already in the page binds BEFORE the
            // `setupApproval()` that comes next in the documented order — and the warning
            // fired for a setup that was a line away.
            queueMicrotask(() => {
                if (this._controller || !this.isConnected) return;
                console.warn('[aparte] <aparte-approval-mode> found no approval setup on the config it resolves — call setupApproval() from @aparte/plugin-approval on that config (the scoped one if you passed a `config`, aparteGlobalConfig otherwise).');
            });
        }
        this._unsubscribe = this._controller?.subscribe(() => this._syncValue()) ?? null;
        this._render();
    }

    private _render(): void {
        const controller = this._controller;
        const current = controller?.getMode();
        const options = APPROVAL_MODES.map((m) =>
            `<aparte-option value="${escapeAttr(m)}">${escapeHtml(this._labels[m] ?? DEFAULT_LABELS[m])}</aparte-option>`).join('');
        this.querySelector('aparte-select')?.removeEventListener('aparte-select-change', this._onChange);
        // The select carries no name of ours: `aparte-approval-mode aparte-select` is already
        // the address a consumer restyling it writes. In the message box it has no frame, since
        // the box has one.
        const quiet = this.closest('aparte-composer') ? ' class="aparte-select--quiet"' : '';
        // The accessible name follows the locale like the option labels do — a
        // literal here was the one string a localised host could not translate.
        const aria = String(this._cfg?.getLocale()['approvalModeLabel'] || 'Approval mode');
        this.innerHTML = `<aparte-select${quiet}${current ? ` value="${escapeAttr(current)}"` : ''}${controller ? '' : ' disabled'} aria-label="${escapeAttr(aria)}">${options}</aparte-select>`;
        this.querySelector('aparte-select')?.addEventListener('aparte-select-change', this._onChange);
    }

    /**
     * The new names written into the options already drawn. A wrapper hands `labels` again on
     * every render of the app around it, and drawing the select again would close its list under
     * the person's pointer and drop the focus. A text node replaced is a `childList` change the
     * select watches, so its trigger follows.
     */
    private _relabel(): void {
        const select = this.querySelector('aparte-select');
        if (!select) {
            this._render();
            return;
        }
        for (const mode of APPROVAL_MODES) {
            const option = select.querySelector(`aparte-option[value="${cssEscape(mode)}"]`);
            if (!option) {
                this._render();
                return;
            }
            const label = this._labels[mode] ?? DEFAULT_LABELS[mode];
            if (option.textContent !== label) option.replaceChildren(label);
        }
    }

    private _syncValue(): void {
        const select = this.querySelector('aparte-select') as (HTMLElement & { value: string }) | null;
        const mode = this._controller?.getMode();
        if (select && mode && select.value !== mode) select.value = mode;
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-approval-mode')) {
    // Before defining, like core's own elements: in a server-rendered chat the tag waits
    // for the wrapper's release instead of drawing into the DOM the framework hydrates.
    deferHydrationOf(AparteApprovalMode);
    customElements.define('aparte-approval-mode', AparteApprovalMode);
}
