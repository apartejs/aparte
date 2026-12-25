import { resolveConfig } from '../../config/index.js';
import type { AparteComposer } from './aparte-composer.js';
import { buttonBox } from '../../roles/box.js';
import { mountButton, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { acceptsFile } from './accepts-file.js';

/**
 * File picker button for `<aparte-composer>`.
 *
 * Opens a native file picker on click, then pushes picked files to root.addAttachments().
 * Also sets up drag & drop on the nearest <aparte-composer> root.
 *
 * It only COLLECTS files: it never reads, uploads or renders them.
 * `<aparte-composer-attachments>` draws the pending strip, and sending is the host's job
 * (`event.detail.files` on `aparte-send`) — which is why the default `<aparte-chat>` shell
 * only includes this button when the `attachments` attribute is set. With nothing reading
 * the files, an attach button is an affordance core cannot honour.
 *
 * Drag & drop is installed on the composer ROOT, not on this button, so a drop anywhere
 * over the composer attaches and the root carries `aparte-is-dragover` while a drag is
 * over it. The dashed outline is drawn on `.aparte-composer-shell` when the markup has one
 * and on the composer element itself when it does not — width from
 * `--aparte-focus-outline-width`, colour from `--aparte-primary`, radius from
 * `--aparte-radius-input`, none of them declared here. The drop handler always calls
 * `preventDefault()`, even while disabled, so the browser can never navigate away to the
 * dropped file. `disabled` on the ROOT removes the drop target and greys the button;
 * `streaming` does neither — a file queued while a reply arrives is part of preparing
 * the next message, and only the send is gated meanwhile.
 *
 * The button is drawn by the chat's kit, inside the `.aparte-caa-button` box this element puts
 * in itself. Its label and its icon are not attributes — they come from the config
 * (`t('actionUpload')` and the `paperclip` icon), so a locale or icon-provider change is told to
 * the same button.
 *
 * A button of your own carrying `class="aparte-caa-button"` suppresses core's — and core then
 * wires nothing to it: no click listener (so no picker opens), and no label, icon or disabled
 * writes. Drag & drop still works, since it is installed on the root regardless. Any other
 * child is replaced on the first render. The file input itself is never a child: it is created
 * on `document.body` per click and removed again.
 *
 * @element aparte-composer-add-attachment
 *
 * @attr {string} accept - MIME types / extensions the composer admits (e.g. "image/*,.pdf"):
 *   the file input's filter, and checked again on a pick, a drop and a pasted image, so a
 *   file outside it is not attached however it arrives.
 * @attr {boolean} multiple - Allow multiple file selection (default: true)
 * @attr {boolean} disabled - Greys out the picker. Drops are gated by the composer root's
 *   `disabled`, not by this one.
 *
 * @cssprop [--aparte-input-action-btn-size=var(--aparte-btn-size-md)] - Square size of the button. On a coarse
 *   pointer the stylesheet re-sets it to `--aparte-touch-target-size` (44px) on
 *   `.aparte-action-button` itself, which wins over a value inherited from your theme.
 * @cssprop [--aparte-input-action-btn-icon-size=1rem] - Size of the `<svg>` inside it.
 * @cssprop [--aparte-radius-action-btn=var(--aparte-radius-sm)] - Corner radius.
 *
 * @example
 * <!-- Opt-in: nothing consumes the files unless your host does (an AparteClient, or
 *      your own listener reading `event.detail.files` off `aparte-send`). -->
 * <aparte-composer>
 *   <div class="aparte-composer-row">
 *     <aparte-composer-add-attachment accept="image/*,.pdf"></aparte-composer-add-attachment>
 *     <aparte-composer-input></aparte-composer-input>
 *     <aparte-composer-send></aparte-composer-send>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerAddAttachment extends HTMLElement {
    private _box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;
    private _dragCleanup: (() => void) | null = null;
    private _unsubscribes: (() => void)[] = [];

    static get observedAttributes(): string[] {
        return ['accept', 'multiple', 'disabled'];
    }

    connectedCallback(): void {
        this._sync();
        this._setupDragDrop();
        const sync = (): void => this._sync();
        const root = this._getRoot();
        // Not `streaming`: a file for the next message is picked while a reply streams.
        if (root) this._unsubscribes.push(root._on('disabled-change', sync));
        // A new icon set, another language.
        this._unsubscribes.push(subscribeConfigChange(this, sync));
    }

    disconnectedCallback(): void {
        this._dragCleanup?.();
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
        releaseRoles(this);
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
        if (_old === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (name === 'disabled' && this._button) this._sync();
    }

    // ── Private ─────────────────────────────────────────────────────────────

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    private _sync(): void {
        if (!this._box) {
            if (this.querySelector('.aparte-caa-button:not([data-aparte-role])')) return; // the app's own
            this._box = buttonBox('aparte-caa-button aparte-action-button');
            this.replaceChildren(this._box);
        }
        const ask = {
            label: resolveConfig(this).t('actionUpload') || 'Attach file', icon: 'paperclip', iconOnly: true, emphasis: 'quiet', size: 'lg',
            disabled: this.hasAttribute('disabled') || !!this._getRoot()?.disabled, onAct: this._pick,
        } as const;
        if (this._button) this._button.update(ask);
        else this._button = mountButton(this._box, ask, { owner: this });
    }

    private _pick = (): void => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = !this.hasAttribute('multiple') || this.getAttribute('multiple') !== 'false';
        const accept = this.getAttribute('accept');
        if (accept) input.accept = accept;
        input.style.display = 'none';

        document.body.appendChild(input);
        input.addEventListener('change', () => {
            if (input.files?.length) this._admit(input.files);
            document.body.removeChild(input);
        }, { once: true });
        input.click();
    };

    /** Attach the files `accept` admits: the dialog's "All files" and a drop both bypass the browser's filter. */
    private _admit(files: FileList | File[]): void {
        const admitted = Array.from(files).filter((file) => acceptsFile(this.getAttribute('accept'), file));
        if (admitted.length) this._getRoot()?.addAttachments(admitted);
    }

    private _setupDragDrop(): void {
        const root = this._getRoot();
        if (!root) return;

        const prevent = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
        const onDragOver = (e: Event) => {
            if (root.disabled) return; // no drop target while disabled
            prevent(e);
            root.classList.add('aparte-is-dragover');
        };
        const onDragLeave = (e: Event) => { prevent(e); root.classList.remove('aparte-is-dragover'); };
        const onDrop = (e: DragEvent) => {
            prevent(e); // always block the browser from navigating to the dropped file
            root.classList.remove('aparte-is-dragover');
            if (root.disabled) return; // don't attach while disabled (the add button is blocked too)
            const files = e.dataTransfer?.files;
            if (files?.length) this._admit(files);
        };

        root.addEventListener('dragover', onDragOver);
        root.addEventListener('dragleave', onDragLeave);
        root.addEventListener('drop', onDrop);

        this._dragCleanup = () => {
            root.removeEventListener('dragover', onDragOver);
            root.removeEventListener('dragleave', onDragLeave);
            root.removeEventListener('drop', onDrop);
        };
    }

}

/** Define `<aparte-composer-add-attachment>`, unless another copy of core already has. */
export function defineComposerAddAttachment(): void {
    deferHydrationOf(AparteComposerAddAttachment);
    if (!customElements.get('aparte-composer-add-attachment')) customElements.define('aparte-composer-add-attachment', AparteComposerAddAttachment);
}
