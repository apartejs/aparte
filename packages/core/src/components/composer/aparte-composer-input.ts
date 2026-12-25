import { resolveConfig } from '../../config/index.js';
import type { AparteComposer } from './aparte-composer.js';
import { escapeAttr, escapeHtml } from '../../utils/escape.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { acceptsFile } from './accepts-file.js';
import { flatOffset, flatRange, flatText, serializeDraft, tokenElement } from './composer-tokens.js';
import type { AparteComposerCaret, AparteComposerToken, AparteMessageToken } from '../../types/index.js';

/**
 * Contenteditable text input primitive.
 *
 * The element owns its subtree: on connect it writes one `.aparte-ci-editor`
 * contenteditable and binds its listeners to that node, so children you place inside are
 * replaced. There is nothing to project here — style the generated editor through the CSS
 * variables below, or replace the whole primitive.
 *
 * Enter submits and Shift+Enter inserts a newline; `submit-on-enter="false"` on the
 * composer inverts that mapping, and Enter never submits mid-IME-composition — the key
 * that confirms a CJK candidate must not send the message. The editor auto-expands with
 * its content up to `max-height`, then scrolls. Paste is intercepted: text lands as plain
 * text with its markup stripped, and a pasted image goes to the composer's attachments.
 *
 * Without an `<aparte-composer>` ancestor it still works, and that is deliberate: a
 * submitting Enter then dispatches `aparte-composer-submit` instead of calling
 * `root.submit()`, which is how the bubble's inline editor reuses this primitive.
 * Everything the root owns goes with it though — the mirrored value, the placeholder
 * fallback, the disabled sync and image paste all need the composer. The editor stays
 * editable while a reply streams (the next message is typed while the current one
 * arrives); only the send is gated then — Enter is swallowed, the button is Stop.
 *
 * Not a `<textarea>` and not a stand-in for one: being a contenteditable it has no form
 * value, no `name` and no native validation, and `getValue()` returns trimmed text with
 * `<br>` serialized back to newlines. Use it for the chat draft, not as a form control.
 *
 * @element aparte-composer-input
 *
 * @fires aparte-composer-submit - A submitting Enter was pressed with no
 *   `<aparte-composer>` ancestor to submit to; with one it calls `root.submit()` and
 *   dispatches nothing. No detail — the host that placed this primitive reads
 *   `getValue()`.
 *
 * @attr {boolean} disabled - Makes the field non-editable; the composer's own `disabled` also reaches it.
 * @attr {string} placeholder - Placeholder text (fallback: reads from aparte-composer). It is also the
 *   field's accessible name: the field is a `role="textbox"` whose `aria-label` is this text, and it has
 *   no `placeholder` attribute, so a test finds it with `getByRole('textbox', { name })`, not `getByPlaceholder`.
 * @attr {number} max-height - Max height in px before scroll (default: 200)
 * @attr {number} min-height - Min height in px. When omitted, the stylesheet's
 *                      min-height governs (44px in aparte.css) — so themes can
 *                      resize the editor in pure CSS without being fought by
 *                      an inline height.
 *
 * @cssprop [--aparte-composer-control-size=var(--aparte-btn-size-md)] - Single-line min-height of the editor.
 *          Inside the `.aparte-composer-row` layout helper the composer's buttons read
 *          the same token, so one value resizes that whole control set and the row stays
 *          aligned.
 * @cssprop [--aparte-input-padding-y=calc((var(--aparte-composer-control-size) - var(--aparte-input-line-height) * 1em) / 2)] - Vertical padding inside the editor: half of what the control size leaves once one line is taken out (`1lh` where the browser has it).
 * @cssprop [--aparte-input-padding-x=calc(var(--aparte-space-8) - var(--aparte-border-width))] - Horizontal padding inside the editor.
 * @cssprop [--aparte-input-font-size=var(--aparte-font-size-base)] - Editor font size.
 * @cssprop [--aparte-input-line-height=var(--aparte-line-height-normal)] - Editor line height — also what the
 *          auto-expand measures, so changing it changes the height the editor settles at
 *          (until `max-height` clamps it). Keep it unitless (`1.5`, not `24px`): the editor's
 *          padding reads it as a multiple of `1em` where the browser has no `lh` unit.
 * @cssprop --aparte-text - Text and caret colour of the editor.
 * @cssprop --aparte-input-placeholder - Colour of the placeholder drawn by
 *          `:empty::before` (falls back to `--aparte-text-muted`).
 * @cssprop --aparte-input-bg - Field background, applied only when this input is the
 *          bubble's inline editor (`.aparte-message[data-editing]`) — inside a composer
 *          the shell paints the surface instead.
 * @cssprop --aparte-input-border - Border colour of that same edit-mode box.
 * @cssprop [--aparte-radius-input=var(--aparte-radius-xl)] - Corner radius of the edit-mode box.
 * @cssprop --aparte-input-focus-border - Border colour of the edit-mode box while it
 *          holds focus (`:focus-within`).
  *
 * @example
 * <aparte-composer>
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input placeholder="Ask anything…" max-height="320"></aparte-composer-input>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerInput extends HTMLElement {
    private _editor: HTMLDivElement | null = null;
    private _maxHeight = 200;
    private _minHeight = 44;
    /**
     * Re-measures the editor when its WIDTH changes.
     */
    private _resizeObserver: ResizeObserver | null = null;
    private _unsubscribes: (() => void)[] = [];
    /** The composer it was put in: out of the page, `closest()` no longer finds it. */
    private _home: AparteComposer | null = null;
    /** The caret is here, or was a moment ago: a browser that takes the focus off a field it removes says so first. */
    private _held = false;
    private _letGo = false;

    // Bound handlers
    private _onInput = this._handleInput.bind(this);
    private _onKeydown = this._handleKeydown.bind(this);
    private _onFocus = this._handleFocus.bind(this);
    private _onBlur = this._handleBlur.bind(this);
    private _onPaste = this._handlePaste.bind(this);

    static get observedAttributes(): string[] {
        return ['placeholder', 'max-height', 'min-height', 'disabled'];
    }

    connectedCallback(): void {
        this._render();
        // Bound HERE, never in _render: disconnectedCallback removes these, and on a
        // RECONNECT (a chat moved into a split, a shell, any reparenting) _render
        // finds its DOM already there and returns before the old binding block —
        // which left the editor deaf: the draft landed in the DOM and `root.value`
        // never heard of it, so the send button stayed disabled with text visibly
        // in the box. Wiring is the connect's job; _render only builds.
        this._editor = this.querySelector('.aparte-ci-editor');
        this._editor?.addEventListener('input', this._onInput);
        this._editor?.addEventListener('keydown', this._onKeydown);
        this._editor?.addEventListener('focus', this._onFocus);
        this._editor?.addEventListener('blur', this._onBlur);
        this._editor?.addEventListener('paste', this._onPaste);
        this._connectToRoot();
        this._home = this._getRoot();
        const before = this._home?._fieldBefore();
        if (before) this._takeOver(before);
        this._scheduleInitialReflow();
        // Width is watched because the fixed instants (connect, next frame, fonts.ready)
        // miss a box not yet laid out: the placeholder wraps in a 0 px column and
        // `scrollHeight` reads ~300 px, which would stay the inline height until the
        // first keystroke.
        // The height is set on the next frame, and for a change of WIDTH only: set inside the
        // callback, on the element the observer watches, it ended each width change (a window
        // resize, the launcher maximized, the drawer toggled) in the browser's "ResizeObserver
        // loop completed with undelivered notifications", an error monitors log for every user.
        // The height it writes comes back as a resize of the same width, which is nothing to do.
        if (this._editor && typeof ResizeObserver === "function") {
            let width: number | null = null;
            this._resizeObserver = new ResizeObserver((entries) => {
                const next = entries[entries.length - 1]?.contentRect?.width ?? null;
                if (next === null || next === width) return;
                width = next;
                requestAnimationFrame(() => {
                    if (this.isConnected) this._adjustHeight();
                });
            });
            this._resizeObserver.observe(this._editor);
        }
        // The placeholder is the one string in this composer a sighted user can
        // actually read, and it was frozen at the language of the first render.
        // `_updatePlaceholder` already exists for the attribute path — a locale
        // change is the same refresh, from a different trigger.
        this._unsubscribes.push(subscribeConfigChange(this, () => this._updatePlaceholder()));
    }

    disconnectedCallback(): void {
        this._leave();
        this._editor?.removeEventListener('input', this._onInput);
        this._editor?.removeEventListener('keydown', this._onKeydown);
        this._editor?.removeEventListener('focus', this._onFocus);
        this._editor?.removeEventListener('blur', this._onBlur);
        this._editor?.removeEventListener('paste', this._onPaste);
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
        if (_old === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (name === 'placeholder') this._updatePlaceholder();
        if (name === 'max-height') this._maxHeight = parseInt(value || '200', 10);
        if (name === 'min-height') this._minHeight = parseInt(value || '44', 10);
        if (name === 'disabled') this._updateDisabled(value !== null);
    }

    // ── Public API ──────────────────────────────────────────────────────────

    /**
     * The editor's text, with `<br>` serialized back to newlines — `textContent`
     * alone would collapse a multi-line draft onto a single line.
     */
    getValue(): string {
        // `textContent` drops `<br>`, so multi-line content would collapse onto one
        // line, and a token's label is not what the message says.
        return this._editor ? serializeDraft(this._editor, this._tokens).value : '';
    }

    /** The tokens in the draft, with their place in {@link getValue}. */
    getTokens(): AparteMessageToken[] {
        return this._editor ? serializeDraft(this._editor, this._tokens).tokens : [];
    }

    /** The caret, or `null` when the editor does not hold a collapsed selection. */
    getCaret(): AparteComposerCaret | null {
        const sel = this.ownerDocument?.getSelection();
        if (!this._editor || !sel?.rangeCount || !sel.isCollapsed || !this._editor.contains(sel.anchorNode)) return null;
        return { text: flatText(this._editor), offset: flatOffset(this._editor, sel.anchorNode!, sel.anchorOffset) };
    }

    /** The box of a range of the draft on screen, to anchor something to the text. */
    getRangeRect(from: number, to: number = from): DOMRect | null {
        if (!this._editor) return null;
        const range = flatRange(this._editor, from, to);
        return range.getClientRects?.()[0] ?? null;
    }

    /** Replace a range of the draft with text, and leave the caret after it. */
    replaceRange(from: number, to: number, text: string): void {
        this._write(from, to, () => (text ? this._insertPlain(text) : this._exec('delete')), () => this.ownerDocument.createTextNode(text));
    }

    /**
     * Replace a range of the draft with a token, followed by a space for the caret to land
     * on: a caret cannot rest after something that is not editable at the end of a line.
     *
     * An offset past the end of the draft is its end, so a control outside the field adds a
     * pill after what was written with `insertToken(Infinity, Infinity, token)`. Like every
     * edit here, it takes the focus: it goes through the browser's edit commands, so Undo
     * knows it.
     */
    insertToken(from: number, to: number, token: AparteComposerToken): void {
        const id = String(++this._lastTokenId);
        this._tokens.set(id, token);
        const doc = this.ownerDocument;
        const fragment = (): DocumentFragment => {
            const out = doc.createDocumentFragment();
            out.append(tokenElement(doc, id, token), doc.createTextNode(' '));
            return out;
        };
        this._write(from, to, () => this._exec('insertHTML', `${tokenElement(doc, id, token).outerHTML} `), fragment);
    }

    /** Replace the editor's content and mirror the value onto the parent composer. */
    setValue(value: string): void {
        if (!this._editor) return;
        this._editor.textContent = value;
        this._tokens.clear();
        this._updatePlaceholderVisibility();
        this._adjustHeight();
        this._getRoot()?.setValue(value);
    }

    /** Empty the editor and mirror the empty value onto the parent composer. */
    clear(): void {
        if (!this._editor) return;
        this._editor.innerHTML = '';
        this._tokens.clear();
        this._updatePlaceholderVisibility();
        this._adjustHeight();
        this._getRoot()?.setValue('');
    }

    /**
     * Re-read the placeholder fallback chain. Called by the composer when ITS
     * `placeholder` changes — this element observes only its own attribute, and the
     * composer's is one of the three sources it falls back to.
     */
    syncPlaceholder(): void {
        this._updatePlaceholder();
    }

    /** Focus the inner contenteditable rather than the host element. */
    override focus(): void { this._editor?.focus(); }
    /** Blur the inner contenteditable rather than the host element. */
    override blur(): void { this._editor?.blur(); }

    /** Focus the editor and place the caret at the very end of its content. */
    focusEnd(): void {
        if (!this._editor) return;
        this._editor.focus();
        const sel = this.ownerDocument?.getSelection();
        if (!sel) return;
        const range = this.ownerDocument.createRange();
        range.selectNodeContents(this._editor);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
    }

    /**
     * @internal What is written here, handed to the field that takes its place: a framework that
     * changes the layout of the message box draws the field anew, in another parent, and a person
     * may be in the middle of a sentence.
     */
    _handOver(): { draft: Node[]; tokens: Map<string, AparteComposerToken>; held: boolean } {
        return { draft: [...(this._editor?.childNodes ?? [])], tokens: new Map(this._tokens), held: this._held };
    }

    /** @internal Go on where that field stopped; itself, when it was only moved. */
    _takeOver(field: AparteComposerInput): void {
        const { draft, tokens, held } = field._handOver();
        if (field !== this && this._editor && !this._editor.textContent && draft.length > 0) {
            this._editor.replaceChildren(...draft);
            for (const [id, token] of tokens) this._tokens.set(id, token);
            this._lastTokenId = Math.max(this._lastTokenId, ...[...tokens.keys()].map(Number));
            this._handleInput();
        }
        if (held) this.focusEnd();
    }

    // ── Private ─────────────────────────────────────────────────────────────

    /** Out of the page. Its composer stays: another field is there, or comes in the same step. */
    private _leave(): void {
        const root = this._home;
        this._home = null;
        if (!root?.isConnected) return;
        const next = [...root.querySelectorAll<AparteComposerInput>('aparte-composer-input')].find((field) => field !== this);
        if (next) next._takeOver(this);
        else root._fieldLeft(this);
    }

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    /** What each pill in the editor stands for; a pill brought back by Undo finds its data here. */
    private readonly _tokens = new Map<string, AparteComposerToken>();
    private _lastTokenId = 0;

    /**
     * Through the browser's own edit commands, or Undo would not know about the change;
     * straight on the DOM where it has none.
     */
    private _write(from: number, to: number, edit: () => boolean, fallback: () => Node): void {
        const editor = this._editor;
        const sel = this.ownerDocument?.getSelection();
        if (!editor || !sel) return;
        editor.focus();
        const range = flatRange(editor, from, to);
        sel.removeAllRanges();
        sel.addRange(range);
        if (edit()) return;
        range.deleteContents();
        const node = fallback();
        const last = node.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? node.lastChild! : node;
        range.insertNode(node);
        range.setStartAfter(last);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        this._handleInput();
    }

    /** A browser edit command, or `false` where there is none: a caller then edits the DOM. */
    private _exec(command: string, value?: string): boolean {
        try {
            return this.ownerDocument.execCommand(command, false, value);
        } catch {
            return false;
        }
    }

    /**
     * Plain text, as one edit. Several lines go as `<br>`s, because `insertText` makes each
     * line a block, and the draft is read flat: the lines would be sent run together.
     */
    private _insertPlain(text: string): boolean {
        if (!/[\r\n]/.test(text)) return this._exec('insertText', text);
        return this._exec('insertHTML', escapeHtml(text).replace(/\r\n?|\n/g, '<br>'));
    }

    private _getPlaceholder(): string {
        return this.getAttribute('placeholder')
            || this._getRoot()?.placeholder
            || resolveConfig(this).t('inputPlaceholder')
            || 'Type a message...';
    }

    private _render(): void {
        if (this.querySelector('.aparte-ci-editor')) return;

        const disabled = this.hasAttribute('disabled') || this._getRoot()?.disabled || false;
        // `placeholder` may come straight from a host attribute (often bound to
        // dynamic/translated text) — escape before it lands in a double-quoted
        // attribute so a stray `"` can't break out and inject markup.
        const placeholder = escapeAttr(this._getPlaceholder());

        this.innerHTML = `<div
            class="aparte-ci-editor"
            contenteditable="${!disabled}"
            role="textbox"
            aria-multiline="true"
            aria-label="${placeholder}"
            tabindex="${escapeAttr(String(disabled ? -1 : 0))}"
            aria-disabled="${disabled}"
            data-placeholder="${placeholder}"
        ></div>`;

        this._editor = this.querySelector('.aparte-ci-editor');

        this._adjustHeight();
    }

    private _connectToRoot(): void {
        const root = this._getRoot();
        if (!root) return;

        // Sync disabled state from root
        this._unsubscribes.push(
            root._on('disabled-change', ({ disabled }) => this._updateDisabled(disabled))
        );

        // The editor shows what the composer says.
        //
        // Compared, not special-cased. While the user types, `_handleInput` has just
        // pushed this very value up, so the two sides are equal and nothing is
        // rewritten — which is what keeps the caret where the user left it, and was the
        // entire reason the old form acted on `''` alone. Any other value arrived from
        // somewhere else: `setValue()` on the composer, or the `''` that `submit()`
        // writes on its way out. Both now land, where only the second one used to.
        //
        // Compared against `value.trim()` because `getValue()` trims. A padded value
        // would never look equal otherwise, and the mirror back through `setValue`
        // would re-enter this callback forever.
        this._unsubscribes.push(
            root._on('value-change', ({ value }) => {
                if (this.getValue() === value.trim()) return;
                if (value === '') this.clear();
                else this.setValue(value);
            })
        );

        // No `streaming-change` subscription, on purpose: the editor stays editable while
        // a reply streams. It used to go non-editable for the whole turn, so the next
        // message could not be prepared while the current one arrived — the first thing
        // a person does in every chat. Only the SEND is gated meanwhile (the button is
        // Stop, and Enter is swallowed in `_handleKeydown`); `disabled` still reaches
        // here through `disabled-change`.
    }

    private _handleInput(): void {
        this._adjustHeight();
        // After a delete-all, contenteditable leaves residual `<br>` tags
        // (Chromium especially) so the `:empty` CSS pseudo-class no longer
        // matches and the placeholder stays hidden. Force-clear when text
        // content reduces to whitespace so the placeholder reappears.
        if (this._editor && !this._editor.textContent?.trim() && this._editor.innerHTML !== '') {
            this._editor.innerHTML = '';
        }
        this._updatePlaceholderVisibility();
        const value = this.getValue();
        this._getRoot()?.setValue(value);
    }

    private _handleKeydown(e: KeyboardEvent): void {
        // During IME composition (CJK/Japanese/Korean), Enter confirms the
        // candidate — it must never submit. `keyCode === 229` is the legacy
        // signal for engines that don't set `isComposing`.
        if (e.isComposing || e.keyCode === 229) return;
        // Taken by something over the field, an open menu that chose a row with this Enter.
        if (e.defaultPrevented) return;
        if (e.key === 'ArrowUp') {
            if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && this._editLastMessage()) e.preventDefault();
            return;
        }
        if (e.key !== 'Enter') return;
        // `submit-on-enter` (default true): Enter submits, Shift+Enter inserts
        // a newline. When false the mapping inverts — Shift+Enter submits and
        // a bare Enter inserts a newline (lets the user author multi-line).
        const submitOnEnter = this._getRoot()?.submitOnEnter ?? true;
        const submits = submitOnEnter ? !e.shiftKey : e.shiftKey;
        if (submits) {
            e.preventDefault();
            const root = this._getRoot();
            if (root) {
                // While a reply streams, Enter neither sends nor stops: `submit()` is
                // Stop during a turn, and a person finishing the NEXT message with Enter
                // must not cut the current reply off. The draft stays; Enter sends it once
                // the turn is over. With `setQueueWhileStreaming(true)` it waits in the
                // queue instead, and goes out when the turn ends well.
                if (root.streaming) {
                    if (root.queueWhileStreaming) root.queue();
                    return;
                }
                root.submit();
            } else {
                // Standalone (no <aparte-composer> parent, e.g. the bubble's inline
                // editor): there is no root to submit to, so surface the intent as a
                // DOM event the host can act on. Keeps this primitive reusable on its
                // own — the IME guard + submitOnEnter mapping above stay the single
                // source of truth for "when to submit".
                this.dispatchEvent(new CustomEvent('aparte-composer-submit', { bubbles: true }));
            }
        } else {
            // Newline branch. Take control instead of the browser's contenteditable
            // default, which inserts <div>/<br> wrappers that resist deletion.
            // `insertLineBreak` inserts a single <br> and manages the trailing bogus
            // <br> so backspace removes it cleanly (the "can't delete the newline" bug).
            e.preventDefault();
            // Nothing to break on an empty field — don't seed a leading blank line.
            if (!this._editor?.textContent) return;
            this.ownerDocument?.execCommand('insertLineBreak');
        }
    }

    /**
     * ↑ in an empty field opens the person's last message for editing (Slack's key; ChatGPT is
     * reported to do the same). Only in a composer (the bubble's own editor has none), with the
     * key pressed alone — Shift, Alt, Ctrl and Meta move the caret or extend a selection — no
     * reply being written, and not `edit-last-key="off"`. "Last message" is the last one on the
     * person's side that names no author: one another person wrote is theirs. The bubble
     * decides whether editing is on, as its own edit button does.
     */
    private _editLastMessage(): boolean {
        const root = this._getRoot();
        if (!root || root.streaming || root.getAttribute('edit-last-key') === 'off') return false;
        if (this.getValue().trim() !== '' || this.getTokens().length > 0) return false;
        const chat = this.closest('[data-aparte-chat]');
        if (!chat) return false;
        const mine = [...chat.querySelectorAll<HTMLElement>('aparte-chat-bubble[data-role="user"]')]
            .filter((b) => b.closest('[data-aparte-chat]') === chat && !b.hasAttribute('data-author-name'));
        const last = mine.at(-1) as (HTMLElement & { startEdit?(): boolean }) | undefined;
        return last?.startEdit?.() ?? false;
    }

    private _handleFocus(): void {
        this._held = true;
        this._letGo = false;
        this.classList.add('aparte-is-focused');
    }

    private _handleBlur(): void {
        this._letGo = true;
        queueMicrotask(() => { if (this._letGo) this._held = false; });
        this.classList.remove('aparte-is-focused');
    }

    private _handlePaste(e: ClipboardEvent): void {
        e.preventDefault();
        const cd = e.clipboardData;
        if (!cd) return;

        // Image paste → push to root attachments, where attachments are on: the same signal
        // drag and drop answers to, an `<aparte-composer-add-attachment>` in the composer.
        // Without it a pasted screenshot became an attachment on a chat that offered none —
        // one the app had not said it could send. Its `accept` list holds here too.
        const root = this._getRoot();
        const picker = root?.querySelector('aparte-composer-add-attachment');
        const imageFile = picker
            ? Array.from(cd.items).find(i => i.type.startsWith('image/'))?.getAsFile()
            : undefined;
        if (imageFile && acceptsFile(picker?.getAttribute('accept'), imageFile)) {
            root?.addAttachments([imageFile]);
            return;
        }

        // Plain text paste
        const text = cd.getData('text/plain');
        if (text) this._insertPlain(text);
    }

    private _adjustHeight(): void {
        if (!this._editor) return;
        // Measure with height:0 (not auto): an explicit height opts the editor
        // OUT of any parent flex `align-items: stretch`, so scrollHeight reflects
        // the real content — not the (taller) row it may be stretched into. With
        // `auto`, a stretching parent inflates scrollHeight and the editor gets
        // stuck tall until the next reflow.
        this._editor.style.height = '0px';
        // Floor: the `min-height` ATTRIBUTE when explicitly set; otherwise defer
        // to the stylesheet (CSS min-height caps an inline height anyway). A
        // hardcoded JS floor would override theme CSS with an inline style and
        // break editor/controls alignment in restyled composers.
        const floor = this.hasAttribute('min-height') ? this._minHeight : 0;
        const contentHeight = this._editor.scrollHeight;
        const h = Math.min(Math.max(contentHeight, floor), this._maxHeight);
        this._editor.style.height = `${h}px`;
        this._editor.style.overflowY = contentHeight > this._maxHeight ? 'auto' : 'hidden';
    }

    /**
     * The first `_adjustHeight()` runs synchronously in `_render()` on connect —
     * before the stylesheet, flex layout and web fonts have necessarily settled.
     * On an unstabilized layout `scrollHeight` can read inflated, leaving the
     * editor stuck tall (misaligned with the composer controls) until the first
     * keystroke re-measures it. Re-measure once the layout is ready so it's
     * correct from the first paint.
     */
    private _scheduleInitialReflow(): void {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => this._adjustHeight());
        }
        const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
        fonts?.ready?.then(() => this._adjustHeight()).catch(() => { /* fonts unavailable — rAF path covers it */ });
    }

    private _updatePlaceholder(): void {
        if (this._editor) {
            const p = this._getPlaceholder();
            this._editor.setAttribute('data-placeholder', p);
            this._editor.setAttribute('aria-label', p);
        }
    }

    private _updatePlaceholderVisibility(): void {
        // Handled by CSS :empty — nothing to do
    }

    private _updateDisabled(disabled: boolean): void {
        if (!this._editor) return;
        this._editor.setAttribute('contenteditable', String(!disabled));
        this._editor.setAttribute('aria-disabled', String(disabled));
        // Out of the tab order as well: a non-editable box that still took focus lit
        // the shell's focus border on click — a field that looks ready and is not.
        this._editor.setAttribute('tabindex', disabled ? '-1' : '0');
        if (disabled && this.ownerDocument?.activeElement === this._editor) this._editor.blur();
    }

    /** Escape a value before it lands in a double-quoted HTML attribute. */
}

/** Define `<aparte-composer-input>`, unless another copy of core already has. */
export function defineComposerInput(): void {
    deferHydrationOf(AparteComposerInput);
    if (!customElements.get('aparte-composer-input')) customElements.define('aparte-composer-input', AparteComposerInput);
}
