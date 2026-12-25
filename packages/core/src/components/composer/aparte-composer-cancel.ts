import { resolveConfig } from '../../config/index.js';
import type { AparteComposer } from './aparte-composer.js';
import { buttonBox } from '../../roles/box.js';
import { mountButton, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';

/**
 * Cancel/stop streaming button primitive for `<aparte-composer>`.
 *
 * Most composers should not use this element. `<aparte-composer-send>` already becomes
 * the stop button while a reply streams, so adding this one gives you a second, equally
 * working way to stop; reach for it only when you want stop to live somewhere the send
 * button is not.
 *
 * It renders hidden, and only the root reveals it — the `root.streaming` check on connect,
 * then each `streaming-change` — so it needs an `<aparte-composer>` ancestor to be
 * reachable at all: standalone, nothing flips `hidden` and the click has no `cancel()` to
 * call. When the reply ends under a keyboard's focus, the focus goes to the message being written.
 *
 * It owns its subtree — the button is drawn by the chat's kit in a `.aparte-cc-button` box, and
 * children placed inside are replaced, so there is nothing to project. The host element is
 * `display: contents` and adds no box of its own; the row you put it in provides the layout, and
 * the CSS variables below style the inner button, which is deliberately a quiet action button
 * rather than a filled one.
 *
 * @element aparte-composer-cancel
 *
 * @cssprop [--aparte-composer-control-size=var(--aparte-btn-size-md)] - Width/height of the button inside the
 *          `.aparte-composer-row` layout helper, shared with the composer's other
 *          controls so the row stays aligned.
 * @cssprop [--aparte-radius-action-btn=var(--aparte-radius-sm)] - Corner radius of the button.
 * @cssprop --aparte-neutral - Icon colour at rest (the button's background is
 *          transparent).
 * @cssprop --aparte-text - Icon colour on hover.
 * @cssprop --aparte-surface-2 - Button background on hover.
  *
 * @example
 * <!-- Only needed when you want a SEPARATE stop button: <aparte-composer-send> already
 *      turns into one while streaming. This stays hidden until then. -->
 * <aparte-composer>
 *   <div class="aparte-composer-row">
 *     <aparte-composer-input></aparte-composer-input>
 *     <aparte-composer-cancel></aparte-composer-cancel>
 *     <aparte-composer-send></aparte-composer-send>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerCancel extends HTMLElement {
    private _box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;
    private _unsubscribes: (() => void)[] = [];

    connectedCallback(): void {
        this._sync();
        const sync = (): void => this._sync();
        const root = this._getRoot();
        if (root) this._unsubscribes.push(root._on('streaming-change', sync), root._on('stop-label-change', sync));
        // A new icon set, another language.
        this._unsubscribes.push(subscribeConfigChange(this, sync));
    }

    disconnectedCallback(): void {
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
        releaseRoles(this);
    }

    // ── Private ─────────────────────────────────────────────────────────────

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    /** It is the box that is hidden, and not what a kit drew in it. */
    private _sync(): void {
        const box = this._box ??= buttonBox('aparte-cc-button');
        if (!this._button) this.replaceChildren(box);
        const root = this._getRoot();
        const ask = {
            // The composer's `stopLabel` first: the app named what this stop interrupts.
            label: root?.stopLabel || resolveConfig(this).t('stopButton') || 'Stop', icon: 'stop', iconOnly: true, emphasis: 'quiet', size: 'lg',
            onAct: () => this._getRoot()?.cancel(),
        } as const;
        if (this._button) this._button.update(ask);
        else this._button = mountButton(box, ask, { owner: this });
        // Pressed from the keyboard, it goes with the reply and would take the focus with it.
        const next = !root?.streaming && !box.hidden && !!box.querySelector(':focus-visible');
        box.hidden = !root?.streaming;
        if (next) root?.focus();
    }
}

/** Define `<aparte-composer-cancel>`, unless another copy of core already has. */
export function defineComposerCancel(): void {
    deferHydrationOf(AparteComposerCancel);
    if (!customElements.get('aparte-composer-cancel')) customElements.define('aparte-composer-cancel', AparteComposerCancel);
}
