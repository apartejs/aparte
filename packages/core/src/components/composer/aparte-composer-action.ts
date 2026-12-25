import { resolveConfig } from '../../config/index.js';
import type { AparteComposer } from './aparte-composer.js';
import { buttonBox } from '../../roles/box.js';
import { mountButton, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { escapeHtml } from '../../utils/escape.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { dispatchChatEvent } from '../../interop/chat-events.js';
import type { AparteChatScoped } from '../../interop/chat-events.js';

/**
 * Generic action button primitive for `<aparte-composer>`.
 *
 * The consumer declares it directly in markup — no global registration needed.
 *
 * It is the escape hatch for a button core has no opinion about: it asks the chat's kit for one
 * icon button, in a box wearing `.aparte-action-button` (with aparté's look, colour from
 * `--aparte-neutral` and a hover tint derived from `--aparte-primary`), and emits
 * `aparte-action-click`. It carries no behaviour of its own and nothing in core listens
 * for that event, so the app is the only thing that can make it do something. Prefer the
 * dedicated element wherever one exists — `<aparte-composer-send>`,
 * `<aparte-composer-cancel>`, `<aparte-composer-add-attachment>` — since those already
 * talk to the composer.
 *
 * The host is `display: contents`, so the `<button>` rather than this element is the flex
 * child of the surrounding `.aparte-composer-row`. It subscribes to the nearest composer's
 * `disabled` and `streaming` changes, so it greys out while a turn is running without the
 * app tracking that. Used outside a composer it still mounts and still fires, with
 * `composer: null` in the detail.
 *
 * A button of your own carrying `class="aparte-cact-button"` suppresses core's — and
 * core then wires nothing to it: no click listener (so no `aparte-action-click`), no
 * `label` → `aria-label`/`title` write, no `icon` write, no disabled/streaming sync. Take
 * that path only for a button your own code drives end to end. Any other child is replaced
 * on the first render.
 *
 * @element aparte-composer-action
 *
 * @attr {string} icon - Icon key for aparteGlobalConfig.getIcon(), or raw SVG/HTML starting with `<`.
 *   A key the icon set does not hold draws no icon: the button says its `label` in words
 *   instead, so add it with `registerIcons` or pass the SVG. A character (`icon="★"`) is
 *   drawn as it is.
 * @attr {string} label - Accessible label (also used as tooltip)
 * @attr {boolean} disabled - Disables the button
 * @attr {string} action-id - Identifies WHICH button fired; carried as
 *   `AparteActionClickEventDetail.actionId`. Read lazily at dispatch time rather than
 *   observed, so changing it takes effect on the next click.
 *
 * @fires {CustomEvent<AparteActionClickEventDetail>} aparte-action-click - Bubbles up when
 *   the button is clicked, carrying which button it was and the composer it belongs to.
 *   The type argument is not decoration: a BARE `@fires` records `CustomEvent` with no
 *   argument, and the bindings generator then emits `EventEmitter<void>` with a
 *   listener that drops `$event` — so an Angular consumer with two custom buttons
 *   could not tell which one fired.
 *                            detail: { actionId: string, composer: AparteComposer | null }
 *
 * @cssprop [--aparte-input-action-btn-size=var(--aparte-btn-size-md)] - Square size of the button. On a coarse
 *   pointer the stylesheet re-sets it to `--aparte-touch-target-size` (44px) on
 *   `.aparte-action-button` itself, which wins over a value inherited from your theme.
 * @cssprop [--aparte-input-action-btn-icon-size=1rem] - Size of the `<svg>` inside it.
 * @cssprop [--aparte-radius-action-btn=var(--aparte-radius-sm)] - Corner radius.
 *
 * @example
 * <!-- Inside a composer, because that is what it resolves with `closest()`. `action-id`
 *      is what tells two custom buttons apart: it comes back on the event's detail, and
 *      a second button without one is indistinguishable from the first. -->
 * <aparte-composer>
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-composer-action icon="pin" label="Pin" action-id="pin"></aparte-composer-action>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 *
 * <script>
 *   // The event bubbles, so one listener above the composer serves every action.
 *   document.addEventListener('aparte-action-click', (event) => {
 *     if (event.detail.actionId === 'pin') console.log('pinned');
 *   });
 * </script>
 */
export class AparteComposerAction extends HTMLElement {
    private _box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;
    private _unsubscribes: (() => void)[] = [];

    static get observedAttributes(): string[] {
        return ['icon', 'label', 'disabled'];
    }

    connectedCallback(): void {
        this._sync();
        const sync = (): void => this._sync();
        const root = this._getRoot();
        if (root) this._unsubscribes.push(root._on('disabled-change', sync), root._on('streaming-change', sync));
        // For the icon set alone: the label is the app's own attribute.
        this._unsubscribes.push(subscribeConfigChange(this, sync));
    }

    disconnectedCallback(): void {
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
        releaseRoles(this);
    }

    attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
        if (_old === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (this._button) this._sync();
    }

    // ── Private ─────────────────────────────────────────────────────────────

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    private _sync(): void {
        if (!this._box) {
            if (this.querySelector('.aparte-cact-button:not([data-aparte-role])')) return; // the app's own
            this._box = buttonBox('aparte-cact-button aparte-action-button');
            this.replaceChildren(this._box);
        }
        const root = this._getRoot();
        const icon = (this.getAttribute('icon') ?? '').trim();
        const drawn = icon.startsWith('<') || !!resolveConfig(this).getIcon(icon);
        const ask = {
            // An icon the set does not hold is written in words: the label, or its own name for want of one.
            label: this.getAttribute('label') || (drawn ? '' : icon),
            // Neither a name nor markup: a character (`icon="★"`) is drawn as it is.
            icon: drawn || !icon || /^[\w:-]+$/.test(icon) ? icon : `<span>${escapeHtml(icon)}</span>`,
            iconOnly: true, emphasis: 'quiet', size: 'lg',
            disabled: this.hasAttribute('disabled') || !!root?.disabled || !!root?.streaming, onAct: this._act,
        } as const;
        if (this._button) this._button.update(ask);
        else this._button = mountButton(this._box, ask, { owner: this });
    }

    private _act = (): void => {
        dispatchChatEvent<AparteActionClickEventDetail>(this, 'aparte-action-click', { actionId: this.getAttribute('action-id') ?? '', composer: this._getRoot() });
    };
}

/** Define `<aparte-composer-action>`, unless another copy of core already has. */
export function defineComposerAction(): void {
    deferHydrationOf(AparteComposerAction);
    if (!customElements.get('aparte-composer-action')) customElements.define('aparte-composer-action', AparteComposerAction);
}

/**
 * Detail payload for `aparte-action-click`.
 *
 * `<aparte-composer-action>` is a publicly exported element whose only purpose is
 * to emit this event, and nothing in core listens for it — so the app IS the
 * consumer, and it had no type to read `e.detail` with. The shape was already
 * published in prose in the generated API reference; this makes it compile.
 *
 * @event aparte-action-click
 */
export interface AparteActionClickEventDetail extends AparteChatScoped {
    /** The `action-id` attribute of the button that was clicked, or `''`. */
    actionId: string;
    /** The owning composer, or `null` when the button is used outside one. */
    composer: AparteComposer | null;
}
