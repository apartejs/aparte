import type { AparteComposer } from './aparte-composer.js';
import type { AparteAttachmentState } from '../../types/index.js';
import { resolveConfig } from '../../config/config-context.js';
import { roleClass } from '../../roles/dress.js';
import { face } from '../../roles/native-dom.js';
import { escapeAttr, escapeHtml } from '../../utils/escape.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { dispatchChatEvent } from '../../interop/chat-events.js';
import { activeElementIn } from '../../utils/event-target.js';


/**
 * Renders a square thumbnail tile for each file attached to the root composer.
 *
 * Image files show the actual picture; other files show an extension badge.
 * The filename and a remove (✗) button surface on hover and on keyboard focus, and stay
 * shown on a touch screen. Clicking an image asks
 * the app to open it full-size (`aparte-attachment-preview`) — only when the app
 * declared `attachmentPreview` via `aparteGlobalConfig.setHostHandlers()`.
 * Automatically hidden when there are no attachments. It reads the nearest
 * <aparte-composer> ancestor; without one it renders nothing and stays hidden.
 *
 * This is the PENDING strip: what the user has attached and not yet sent. It mirrors
 * `composer.attachments` and rewrites itself on every `attachments-change` — it is not the
 * strip under a sent message, which the bubble draws with the same `.aparte-thumb` tile
 * rules (minus the remove button), so a tile variable set at the theme root reaches both
 * strips, while one set on this element reaches only this one. It owns its `innerHTML` and
 * therefore projects nothing:
 * children written inside it are discarded on the first render. Removing a tile calls
 * `root.removeAttachment()` rather than mutating a list of its own, and the image previews
 * are blob URLs minted per render and revoked on the next one and on disconnect.
 *
 * @element aparte-composer-attachments
 *
 * @fires {CustomEvent<AparteAttachmentPreviewEventDetail>} aparte-attachment-preview - An attached image was clicked; the app opens it full-size, and only if it declared `attachmentPreview`.
 *
 * @cssprop [--aparte-attachments-max-height=140px] - Height cap on the strip; past it the
 *   tiles scroll instead of pushing the composer up.
 * @cssprop [--aparte-attachment-image-size=72px] - Tile edge. The stylesheet sets 56px on
 *   this element, and 72px on a coarse pointer (room for the extension between the ✕ and
 *   the always-shown name; the `:root` default is 72px, and the sent-message strip re-sets
 *   40px on itself), so a theme-level value reaches neither strip — target
 *   `aparte-composer-attachments` to resize these tiles.
 * @cssprop [--aparte-thumb-radius=var(--aparte-radius-md)] - Tile corner radius.
 * @cssprop [--aparte-attachment-chip-bg=var(--aparte-surface-1)] - Tile background, seen
 *   behind a non-image file.
 * @cssprop [--aparte-attachment-chip-border=var(--aparte-border)] - Tile border colour.
 * @cssprop [--aparte-thumb-name-color=#ffffff] - Filename colour on the hover overlay.
 * @cssprop [--aparte-thumb-name-scrim=linear-gradient(to top, rgba(0, 0, 0, 0.82), rgba(0, 0, 0, 0))] - Background behind the filename; a bottom-up black
 *   gradient by default, so the name stays legible over any picture.
 * @cssprop [--aparte-thumb-name-padding=14px 5px 4px] - Padding of that overlay. On a coarse
 *   pointer, where the name is always shown, the stylesheet re-sets it to `6px 4px 3px` on
 *   `.aparte-thumb` itself, which wins over a value inherited from your theme: target
 *   `.aparte-thumb` to change it there.
 * @cssprop [--aparte-thumb-remove-size=22px] - Diameter of the ✗ button.
 * @cssprop [--aparte-thumb-remove-inset=-8px] - Its inset from the tile's top and right
 *   edges (physical `right`, so it does not flip in a right-to-left locale).
 * @cssprop [--aparte-thumb-remove-bg=var(--aparte-text)] - Its background.
 * @cssprop [--aparte-thumb-remove-bg-hover=var(--aparte-text-muted)] - Its hover background.
 * @cssprop [--aparte-thumb-remove-color=var(--aparte-surface-1)] - Its glyph colour.
 *
 * @example
 * <!-- The strip hides itself while nothing is attached. Pair it with the picker, and
 *      only if your loop actually reads the files from the send event. -->
 * <aparte-composer>
 *   <div class="aparte-composer-shell">
 *     <aparte-composer-attachments></aparte-composer-attachments>
 *     <div class="aparte-composer-row">
 *       <aparte-composer-add-attachment></aparte-composer-add-attachment>
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerAttachments extends HTMLElement {
    private _unsubscribes: (() => void)[] = [];
    /** Object URLs minted for image previews — revoked on re-render/disconnect. */
    private _objectUrls: string[] = [];

    connectedCallback(): void {
        window.addEventListener('aparte-config-change', this._dressRemovers);
        this._render([]);
        this._connectToRoot();
    }

    disconnectedCallback(): void {
        window.removeEventListener('aparte-config-change', this._dressRemovers);
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
        this._revokeUrls();
    }

    /** The boundary above changed: a wrapper gives its chat's config after the first drawing. */
    aparteConfigChanged(): void { this._dressRemovers(); }

    // ── Private ─────────────────────────────────────────────────────────────

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    private _connectToRoot(): void {
        const root = this._getRoot();
        if (!root) return;

        this._unsubscribes.push(
            root._on('attachments-change', ({ attachments }) => this._render(attachments))
        );

        // Sync initial state
        this._render(root.attachments);
    }

    /** Draw how a file's upload is going on its tile. */
    showState(file: File, state: AparteAttachmentState | null): void {
        const index = this._getRoot()?.attachments.indexOf(file) ?? -1;
        const tile = this.querySelectorAll<HTMLElement>('.aparte-thumb')[index];
        if (!tile) return;
        tile.toggleAttribute('data-failed', state?.status === 'error');
        let bar = tile.querySelector<HTMLElement>('.aparte-progress');
        if (state?.status !== 'uploading') {
            bar?.remove();
            return;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'aparte-progress aparte-thumb__progress';
            bar.setAttribute('role', 'progressbar');
            bar.setAttribute('aria-label', file.name);
            bar.innerHTML = '<div class="aparte-progress__bar"></div>';
            tile.appendChild(bar);
        }
        const known = state.progress !== undefined;
        bar.classList.toggle('aparte-progress--indeterminate', !known);
        if (known) {
            bar.setAttribute('aria-valuenow', String(state.progress));
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');
            bar.style.setProperty('--aparte-progress-value', String(state.progress));
        } else {
            bar.removeAttribute('aria-valuenow');
        }
    }

    /** Release the previous render's blob URLs so they don't leak. */
    private _revokeUrls(): void {
        this._objectUrls.forEach(url => URL.revokeObjectURL(url));
        this._objectUrls = [];
    }

    /** The files the strip shows now, tile by tile: what a focused remove button was for. */
    private _drawn: File[] = [];

    /**
     * The ✕ of each tile: the chat's kit, its icon and its words. In place, so one that follows
     * another kit or another language keeps the focus.
     */
    private _dressRemovers = (): void => {
        const cfg = resolveConfig(this);
        const dress = roleClass(this, 'button', 'root', { icon: 'close', iconOnly: true, size: 'sm' });
        this.querySelectorAll<HTMLElement>('.aparte-thumb__remove').forEach((button, i) => {
            button.className = `${dress} aparte-thumb__remove`;
            // "Remove {name}", from the locale: an icon-only button, so this string is the whole
            // of what a screen-reader user hears.
            button.setAttribute('aria-label', (cfg.t('removeAttachment') || 'Remove {name}').replace('{name}', () => this._drawn[i]!.name));
            face(button, cfg.getIcon('close') ?? '');
        });
    };

    private _render(files: File[]): void {
        // Where the keyboard was, by the file its remove button removes: the strip is drawn again
        // whole, and the focused button went with it, leaving the focus on <body>.
        const focused = activeElementIn(this);
        const at = focused ? [...this.querySelectorAll('.aparte-thumb__remove')].indexOf(focused) : -1;
        const focusedFile = at >= 0 ? this._drawn[at] : undefined;
        this._drawn = [...files];
        this.hidden = files.length === 0;
        // Free the previous render's preview URLs before minting new ones.
        this._revokeUrls();

        this.innerHTML = files.map((file) => {
            const name = escapeHtml(file.name);
            const remove = '<button class="aparte-thumb__remove" type="button"></button>';

            if (file.type.startsWith('image/')) {
                const url = URL.createObjectURL(file);
                this._objectUrls.push(url);
                return `<div class="aparte-thumbnail aparte-thumb aparte-thumb--image" title="${name}">` +
                    `<img class="aparte-thumbnail__image" src="${escapeAttr(url)}" alt="${name}" />` +
                    `<span class="aparte-thumb__name">${name}</span>${remove}</div>`;
            }
            return `<div class="aparte-thumbnail aparte-thumb aparte-thumb--file" title="${name}">` +
                `<span class="aparte-thumbnail__label">${escapeHtml(this._ext(file.name))}</span>` +
                `<span class="aparte-thumb__name">${name}</span>${remove}</div>`;
        }).join('');
        this._dressRemovers();

        const composer = this._getRoot();
        if (composer) for (const file of files) {
            const state = composer.getAttachmentState(file);
            if (state) this.showState(file, state);
        }

        // Remove buttons — every file has exactly one tile, so the button
        // index lines up with the attachments index.
        this.querySelectorAll('.aparte-thumb__remove').forEach((btn, i) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const root = this._getRoot();
                if (root) root.removeAttachment(root.attachments[i]!);
            });
        });

        // Back where the keyboard was: on the same file's button if it is still here (a file added
        // beside it), else on the next file's (it was removed), else in the editor (none is left).
        if (at >= 0) {
            const buttons = this.querySelectorAll<HTMLElement>('.aparte-thumb__remove');
            const still = focusedFile ? files.indexOf(focusedFile) : -1;
            const next = still >= 0 ? buttons[still] : buttons[Math.min(at, buttons.length - 1)];
            if (next) next.focus();
            else this._getRoot()?.focus();
        }

        // Image tiles ask for the full-size preview — only when the app declared it
        // opens one (same rule as the sent-message strip in the bubble).
        if (!resolveConfig(this).getHostHandlers().attachmentPreview) return;
        /*
         * The control is the IMAGE, not the tile.
         *
         * The role used to sit on the tile, which wraps the remove `<button>` — a
         * button nested inside a button, which no role permits, and whose name is
         * computed from its contents: the file name from the `title`, again from the
         * `.aparte-thumb__name` overlay, and a third time inside "Remove report.png",
         * with no way for the reader to tell which of the two controls Enter reaches.
         *
         * The picture is what the preview opens, so it is what the button is; the ✕
         * sits beside it. The bubble's sent strip keeps the role on its tile and must:
         * there is no ✕ there, nothing is nested, and the tile IS the whole control.
         *
         * The label is interpolated from the RAW `file.name` — `setAttribute` escapes
         * for us, and reusing the already-escaped `name` would escape twice, the trap
         * `removeLabel` above already documents.
         */
        const images = files.filter(f => f.type.startsWith('image/'));
        this.querySelectorAll('.aparte-thumb--image').forEach((tile, i) => {
            const img = tile.querySelector('.aparte-thumbnail__image') as HTMLImageElement | null;
            if (!img) return;
            img.setAttribute('role', 'button');
            img.setAttribute('tabindex', '0');
            img.setAttribute('aria-label', images[i]?.name ?? '');
            const open = (): void => {
                dispatchChatEvent(this, 'aparte-attachment-preview', { url: img.src, name: images[i]?.name ?? '', type: images[i]?.type ?? '' });
            };
            img.addEventListener('click', open);
            img.addEventListener('keydown', (e) => {
                const key = (e as KeyboardEvent).key;
                if (key !== 'Enter' && key !== ' ') return;
                e.preventDefault();
                open();
            });
        });
    }

    /** Uppercased file extension (≤4 chars), or 'FILE' when there is none. */
    private _ext(filename: string): string {
        const dot = filename.lastIndexOf('.');
        return dot > 0 ? filename.slice(dot + 1).toUpperCase().slice(0, 4) : 'FILE';
    }
}

/** Define `<aparte-composer-attachments>`, unless another copy of core already has. */
export function defineComposerAttachments(): void {
    deferHydrationOf(AparteComposerAttachments);
    if (!customElements.get('aparte-composer-attachments')) customElements.define('aparte-composer-attachments', AparteComposerAttachments);
}
