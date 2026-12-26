import { presenceOn } from '../internal/presence.js';
import { resolveConfig } from '@aparte/core/headless';
import { activeElementIn, eventOrigin } from '../internal/event-target.js';
import { deferHydrationOf } from '@aparte/core/headless';
import { answersEscape } from '@aparte/core/kit';

export interface AparteSelectChangeDetail {
    value: string;
    label: string;
    previousValue: string;
}

/**
 * Dropdown select for aparté — a vanilla web component with optional grouping, a
 * search filter and a keyboard-driven listbox.
 *
 * The element is light DOM and takes `<aparte-option>` / `<aparte-optgroup>` children, in
 * the order they should appear. On its first render it captures its children, keeps those
 * two kinds and moves them into the `role="listbox"` container it builds, then rewrites
 * its own `innerHTML` — so any other child is dropped, and a wrapper element around your
 * options takes the options down with it: only DIRECT children are captured.
 *
 * Children written later are picked up by a `subtree` MutationObserver and moved into that
 * same container, and the keyboard highlight is re-asserted on the new elements. The move
 * EMPTIES the container first, so a later write replaces the list instead of adding to it:
 * write the whole list, not one option. Writing straight into `.aparte-select-options`
 * skips the move (the observer then only re-asserts the highlight), and that is the path
 * `@aparte/plugin-model-selector` takes to refresh a live list in place.
 *
 * It is not a form control: no `name`, no `multiple`, no participation in form submission.
 * It holds exactly one value and reports it through `aparte-select-change`.
 *
 * The combobox is whichever element holds focus. Without `searchable` that is the
 * trigger. With it, opening focuses the filter field, so the field carries
 * `role="combobox"`, `aria-expanded`, `aria-controls` and the roving
 * `aria-activedescendant`, and the trigger is a `role="button"` — one combobox either
 * way, and always the focused one.
 *
 * Folded `<aparte-optgroup>`s are never out of a key's reach: opening the list opens the group of
 * the selected option, and an arrow with nowhere left to go opens the others.
 *
 * The dropdown is at least as wide as its trigger, whole in the window, and in the browser's
 * top layer (`popover`): neither a card that moves (`transform`) nor an `overflow: hidden`
 * around the select displaces or cuts it. It is placed from script as it opens, so an `open`
 * dropdown does not scroll with the trigger.
 *
 * @element aparte-select
 * @attr {string} value - The selected option's value.
 * @attr {string} placeholder - Shown while nothing is selected.
 * @attr {boolean} disabled - Blocks opening the dropdown.
 * @attr {boolean} searchable - Adds a filter field above the options. Set or removed later, the field comes or goes.
 * @attr {boolean} open - Reflects (and controls) whether the dropdown is open.
 *
 * @fires {CustomEvent<AparteSelectChangeDetail>} aparte-select-change - The person chose an option; carries the new value, its label and the previous value. A value set by code (the `value` property or attribute) fires nothing, as on a native select.
 * @fires aparte-select-open - The dropdown opened. No detail.
 * @fires aparte-select-close - The dropdown closed. No detail.
 *
 * @cssprop [--aparte-select-bg=var(--aparte-surface-1)] - Trigger background. (The dropdown panel has its own token, `--aparte-select-dropdown-bg`, in both themes.)
 * @cssprop [--aparte-select-border=var(--aparte-border-control)] - Border of the trigger and of the dropdown.
 * @cssprop [--aparte-select-border-hover=var(--aparte-border-control)] - Trigger border on hover.
 * @cssprop [--aparte-radius-select=var(--aparte-radius-md)] - Corner radius of the trigger and the dropdown — the theme's knob, beside `--aparte-radius-input` and the others.
 * @cssprop [--aparte-select-text=currentColor] - Colour of the trigger label (and of the options).
 * @cssprop [--aparte-select-chevron=var(--aparte-text-muted)] - Colour of the chevron, which rotates 180° while open.
 * @cssprop [--aparte-select-dropdown-bg=var(--aparte-surface-1)] - Dropdown panel background, in both themes (`--aparte-surface-1` is dark-aware), so a transparent trigger does not make the panel see-through.
 * @cssprop [--aparte-select-shadow=var(--aparte-shadow-float)] - Dropdown panel shadow.
 * @cssprop [--aparte-select-z=var(--aparte-z-dropdown)] - `z-index` of the dropdown, for a browser without `popover`: elsewhere it is above the page whatever this says.
 *
 * @example
 * <aparte-select placeholder="Pick a model" searchable value="gpt-6-luna">
 *   <aparte-option value="gpt-6-luna">GPT-6 Luna</aparte-option>
 *   <aparte-option value="llama-3.1-8b">Llama 3.1 8B</aparte-option>
 * </aparte-select>
 *
 * <script>
 *   document.querySelector('aparte-select').addEventListener('aparte-select-change', (e) => {
 *     console.log(e.detail.value, e.detail.label, e.detail.previousValue);
 *   });
 * </script>
 */
export class AparteSelect extends HTMLElement {
    private static _optIdSeq = 0;
    /** Fallback ids for the listbox `aria-controls` target when the host has no id. */
    private static _listboxSeq = 0;

    private _value = '';
    private _isOpen = false;
    /** The value of the option the keys are on: its element goes when the list is written anew. */
    private _activeValue: string | null = null;
    private _trigger: HTMLElement | null = null;
    private _dropdown: HTMLElement | null = null;
    private _searchInput: HTMLInputElement | null = null;
    private _observer: MutationObserver | null = null;

    // Bound handlers for cleanup
    /**
     * Bound, like its two neighbours below — because an inline arrow on `this` can
     * never be removed.
     *
     * `_setupEventListeners()` runs on EVERY `connectedCallback`, and `_render()`'s
     * idempotency guard means the host element survives a re-connect. So each move
     * of the element (a portal, a Vue teleport, any framework re-parent) would add
     * another option-click listener and one click would fire the change handler once
     * per re-connect, unless the same bound reference is removed and re-added.
     */
    private _boundHandleOptionClick = this._handleOptionClick.bind(this);
    private _boundHandleDocumentClick = this._handleDocumentClick.bind(this);
    private _boundHandleKeydown = this._handleKeydown.bind(this);
    /**
     * A key typed while the focus is on nothing (the page itself), the list open: the list's. A
     * click on a part of it that takes no focus (a group's header, in WebKit) leaves the focus
     * there. A key typed in any other field is that field's, and is left alone.
     */
    private _boundHandleStrayKeydown = (e: KeyboardEvent): void => {
        if (!this._isOpen) return;
        const origin = eventOrigin(e);
        const doc = this.ownerDocument;
        if (origin !== doc.body && origin !== doc.documentElement && origin !== doc) return;
        this._handleKeydown(e);
    };
    /**
     * The trigger's own three, bound for the same reason as the option click: the
     * trigger element survives a re-connect, so listeners that cannot be removed would
     * stack. One re-parent would make a click toggle twice — open and shut inside the
     * same click, i.e. a control that looks dead — and announce `aparte-select-open`
     * twice.
     */
    private _boundHandleTriggerClick = (): void => {
        // The focus on the trigger, where the keys that follow are heard: WebKit focuses no
        // button on a click, and the select listens on itself, so the arrows and Enter after
        // opening the list with the mouse reached nothing in Safari.
        this._trigger?.focus({ preventScroll: true });
        this._toggle();
    };
    private _boundHandleTriggerKeydown = (e: KeyboardEvent): void => {
        if (e.key === 'Enter' || e.key === ' ') {
            // When open, Enter/Space selects the active option — handled by the
            // select's own key handler. Only toggle when closed, so we don't close the
            // dropdown on the very keystroke meant to select.
            if (this._isOpen) return;
            e.preventDefault();
            this._openedBy = e;
            this._toggle();
        }
        if (e.key === 'ArrowDown' && !this._isOpen) {
            e.preventDefault();
            this._openedBy = e;
            this._openDropdown();
        }
    };
    /**
     * The keydown that just opened the list from the trigger. It goes on up to the select's own
     * key handler, which found the list open and the selection active: Enter chose it again and
     * closed the list, and ArrowDown moved one past it. That key is spent.
     */
    private _openedBy: KeyboardEvent | null = null;
    private _boundHandleSearchInput = (e: Event): void => {
        this._filterOptions((e.target as HTMLInputElement).value.toLowerCase());
    };

    static get observedAttributes(): string[] {
        return ['value', 'placeholder', 'disabled', 'searchable', 'open'];
    }

    connectedCallback(): void {
        this._value = this.getAttribute('value') || '';
        // `open` at mount goes through `_openDropdown()` like every other open, once
        // the structure it needs exists. Rendering "already open" instead produced a
        // visible list with `aria-expanded="false"`, no seeded highlight and no event.
        //
        // At MOUNT only. This callback runs again on every re-connect — a portal, a
        // Vue teleport, any framework re-parent, the bug class the bound handlers
        // above document — and an element that never closed has no transition to
        // replay: replaying it fired a second `aparte-select-open` and re-seeded the
        // highlight on the selected option, throwing away where the arrows had got to.
        const wantsOpen = this.hasAttribute('open') && !this._isOpen;
        this._render();
        // A `searchable` set or removed while detached went past attributeChangedCallback.
        this._applySearchable();
        this._applyDisabled();
        this._setupEventListeners();
        this._setupMutationObserver();
        if (wantsOpen) this._openDropdown();
        // Moved while open: leaving the page took the list out of the top layer.
        else if (this._isOpen) this._showDropdown();
    }

    disconnectedCallback(): void {
        this.removeEventListener('click', this._boundHandleOptionClick);
        document.removeEventListener('click', this._boundHandleDocumentClick);
        this.removeEventListener('keydown', this._boundHandleKeydown);
        document.removeEventListener('keydown', this._boundHandleStrayKeydown, true);
        this._observer?.disconnect();
    }

    attributeChangedCallback(name: string, oldValue: string, newValue: string): void {
        if (oldValue === newValue) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (!this.isConnected) return;

        if (name === 'value' && oldValue !== newValue && newValue !== this._value) {
            this._value = newValue || '';
            this._updateTriggerLabel();
        }
        if (name === 'open') {
            // One open path and one close path — the attribute goes through them, so
            // it cannot produce a state a click never produces. Guarded against the
            // re-entry caused by their own reflecting writes: both set `_isOpen`
            // BEFORE touching the attribute, so the nested call finds the two already
            // in agreement and does nothing.
            const wanted = this.hasAttribute('open');
            if (wanted !== this._isOpen) {
                if (wanted) this._openDropdown();
                else this._closeDropdown();
            }
        }
        // Both were observed and neither had a branch here, so the callback fired and
        // did nothing: a placeholder rewritten by a locale switch left the visible
        // label and the combobox's name in the old language, and a select disabled
        // after mount kept a focusable trigger announced as operable.
        if (name === 'placeholder') {
            // The label update carries the names with it — the trigger's own name
            // holds the selected value in the button shape, so the two cannot drift.
            this._updateTriggerLabel();
        }
        if (name === 'searchable') this._applySearchable();
        if (name === 'disabled') {
            this._applyDisabled();
            // The symmetric half of the close `_applyDisabled()` does on the way in:
            // an `open` the select refused while it was disabled is honoured now that
            // it is operable, because that attribute was never taken back.
            if (!this.hasAttribute('disabled') && this.hasAttribute('open')) this._openDropdown();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Public API
    // ─────────────────────────────────────────────────────────────────────────

    get value(): string {
        return this._value;
    }

    set value(val: string) {
        if (val === this._value) return;
        this._value = val;
        this.setAttribute('value', val);
        this._updateTriggerLabel();
        // No `aparte-select-change`: a value set by code is not a choice, as on a native select,
        // and the attribute already set it silently. Announced from the property only, a value a
        // framework wrote (Vue, Svelte 5 write the property; React's element and Angular's
        // directive the attribute) echoed back in two of four, and saved a choice nobody made.
    }

    get open(): boolean {
        return this._isOpen;
    }

    set open(val: boolean) {
        this.toggleAttribute('open', presenceOn(val));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Rendering
    // ─────────────────────────────────────────────────────────────────────────

    /** The filter field: the combobox of a `searchable` select, since it takes the focus. */
    private _buildSearchInput(cfg: ReturnType<typeof resolveConfig>): HTMLInputElement {
        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'aparte-select-search';
        // Two locale keys, not literals. The placeholder is VISIBLE text — a
        // French page opened the model picker and read "Search..." in the box —
        // and the aria-label is the field's only name.
        searchInput.placeholder = cfg.t('selectSearchPlaceholder');
        searchInput.setAttribute('aria-label', cfg.t('selectSearchLabel'));
        // This field takes the focus, so it is the combobox (see the trigger in `_render`).
        searchInput.setAttribute('role', 'combobox');
        searchInput.setAttribute('aria-haspopup', 'listbox');
        searchInput.setAttribute('aria-autocomplete', 'list');
        searchInput.setAttribute('aria-expanded', String(this._isOpen));
        return searchInput;
    }

    /**
     * `searchable` set or removed after the first render: the field comes or goes, and the
     * combobox moves with it, so a framework that
     * binds it a beat late — Angular's `[searchable]` inside an `@if` — still gets a field.
     */
    private _applySearchable(): void {
        if (!this._dropdown || !this._trigger) return;
        const wanted = this.hasAttribute('searchable');
        if (wanted === Boolean(this._searchInput)) return;
        if (this._isOpen) this._closeDropdown();
        const listboxId = this._trigger.getAttribute('aria-controls');
        if (wanted) {
            const input = this._buildSearchInput(resolveConfig(this));
            if (listboxId) input.setAttribute('aria-controls', listboxId);
            this._dropdown.prepend(input);
            this._searchInput = input;
            input.addEventListener('input', this._boundHandleSearchInput);
            this._trigger.setAttribute('role', 'button');
        } else {
            this._searchInput!.removeEventListener('input', this._boundHandleSearchInput);
            this._searchInput!.remove();
            this._searchInput = null;
            this._trigger.setAttribute('role', 'combobox');
        }
        // The role decides the name (see `_updateNames`), and on a re-connect nothing else
        // would rename it: the observer is set up after this runs.
        this._updateNames();
    }

    private _render(): void {
        const placeholder = this.getAttribute('placeholder') || 'Select...';
        const searchable = this.hasAttribute('searchable');

        // Check if already rendered (has dropdown structure)
        if (this.querySelector('.aparte-select-dropdown')) {
            this._updateTriggerLabel();
            return;
        }

        // First render: capture any slotted children before modifying DOM
        const slottedChildren = Array.from(this.children);
        // Resolved ONCE for this build: the chevron's provider and the search field's
        // two strings all come from it, and three lookups of the same instance is how
        // a component ends up reading two different configs in one render.
        const cfg = resolveConfig(this);

        // Create wrapper structure
        const trigger = document.createElement('div');
        trigger.className = 'aparte-select-trigger';
        trigger.setAttribute('tabindex', '0');
        // The combobox goes on whatever element ends up holding focus. A searchable
        // select focuses its filter field the moment the dropdown opens, so the field
        // is the combobox there and the trigger is the button that summons it —
        // otherwise the roving `aria-activedescendant` sits on an unfocused node and
        // is announced to nobody, and the control declares two comboboxes for one
        // value.
        trigger.setAttribute('role', searchable ? 'button' : 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        // Accessible name (axe aria-input-field-name): the visible label span is
        // the combobox VALUE, not its name — name it from the host's aria-label
        // when provided, else the placeholder ("Select model…" etc.).
        trigger.setAttribute('aria-label', this.getAttribute('aria-label') || placeholder);
        // The label is placeholder text (consumer/attribute-supplied) → textContent,
        // same path as _updateTriggerLabel(), never innerHTML. Only the static SVG
        // chevron uses innerHTML.
        const labelSpan = document.createElement('span');
        labelSpan.className = 'aparte-select-label';
        // Two layers in one grid cell: the text that shows, and a hidden stack of every
        // option's label. The stack is what gives the control its width — the widest
        // option's — so the trigger does not resize with each selection, which is the
        // one thing a native <select> gets right and this one used to get wrong.
        const labelText = document.createElement('span');
        labelText.className = 'aparte-select-label-text';
        labelText.textContent = placeholder;
        const sizer = document.createElement('span');
        sizer.className = 'aparte-select-label-sizer';
        sizer.setAttribute('aria-hidden', 'true');
        labelSpan.append(labelText, sizer);
        const chevronSpan = document.createElement('span');
        chevronSpan.className = 'aparte-select-chevron';
        chevronSpan.innerHTML = cfg.getIcon('expand');
        trigger.append(labelSpan, chevronSpan);

        // The dropdown is a plain shell: it also holds the search field, and a
        // `listbox` may only contain options/groups (axe: aria-required-children,
        // critical). The listbox lives on the options container below.
        const dropdown = document.createElement('div');
        dropdown.className = 'aparte-select-dropdown';
        dropdown.setAttribute('popover', 'manual');
        dropdown.hidden = !this._isOpen;

        const searchInput = searchable ? this._buildSearchInput(cfg) : null;
        if (searchInput) dropdown.appendChild(searchInput);

        const optionsContainer = document.createElement('div');
        optionsContainer.className = 'aparte-select-options';
        optionsContainer.setAttribute('role', 'listbox');
        // A listbox is an ARIA input field, so it needs its own name; reuse the
        // combobox's (axe: aria-input-field-name).
        optionsContainer.setAttribute('aria-label', trigger.getAttribute('aria-label') ?? placeholder);
        // `role="combobox"` REQUIRES aria-controls (axe: aria-required-attr).
        optionsContainer.id = this.id ? `${this.id}-listbox` : `aparte-listbox-${++AparteSelect._listboxSeq}`;
        trigger.setAttribute('aria-controls', optionsContainer.id);
        searchInput?.setAttribute('aria-controls', optionsContainer.id);

        // Move slotted children (aparte-option, aparte-optgroup) into options container
        slottedChildren.forEach(child => {
            if (child.tagName === 'APARTE-OPTION' || child.tagName === 'APARTE-OPTGROUP') {
                optionsContainer.appendChild(child);
            }
        });

        dropdown.appendChild(optionsContainer);

        // Clear and rebuild DOM
        this._observer?.disconnect();
        this.innerHTML = '';
        this.appendChild(trigger);
        this.appendChild(dropdown);

        this._trigger = trigger;
        this._dropdown = dropdown;
        this._searchInput = dropdown.querySelector('.aparte-select-search');

        if (this.isConnected) {
            this._setupMutationObserver();
        }

        // Update label based on current value
        this._updateTriggerLabel();
    }

    private _setupMutationObserver(): void {
        // The previous one first: this is called from `_render()` AND from
        // `connectedCallback`, so assigning over the field left an orphan observing from
        // the very first mount, plus one per re-connect. `_updateDropdownContent` silences
        // `this._observer` before its own writes — only the newest — so the orphans woke
        // on core's own rebuilds, which is precisely what the comment below says cannot
        // happen.
        this._observer?.disconnect();
        this._observer = new MutationObserver(() => {
            this._updateDropdownContent();
            // A list refreshed IN PLACE (a consumer writing into `.aparte-select-options`,
            // as the model selector does when providers settle) leaves nothing to move,
            // so the call above returns before it reaches the label — and the trigger
            // kept showing a label the list no longer offered, with a width stack to
            // match. The label follows every change; its writes are guarded so this
            // observer does not wake itself.
            this._updateTriggerLabel();
            // The options may have just been replaced under an open dropdown —
            // re-assert the keyboard position on the NEW elements. See
            // {@link _restoreActive}.
            this._restoreActive();
        });

        // `subtree` matters: a consumer refreshing a live list writes into
        // `.aparte-select-options` (the model selector does exactly that when the
        // provider list settles), which is a DESCENDANT. Watching only our own
        // children missed it entirely — the highlight vanished with the removed
        // elements and nothing here noticed. Our own writes disconnect the observer
        // first, so this cannot loop.
        this._observer.observe(this, { childList: true, subtree: true });
    }

    /**
     * Put the roving highlight back after the options changed underneath it.
     *
     * `data-active` lives on an option ELEMENT, so replacing the list throws it away: without
     * this the highlight disappears and `aria-activedescendant` points at an id no longer in the
     * document. Found again by its value, as models that arrive in a group above move it down.
     * Only when open and only when a position was held, so a refresh never invents one.
     */
    private _restoreActive(): void {
        if (!this._isOpen || this._activeValue === null) return;
        if (this.querySelector('aparte-option[data-active]')) return;
        this._setActive(this._visibleOptions().findIndex(o => o.getAttribute('value') === this._activeValue));
    }

    private _updateDropdownContent(): void {
        // If trigger is gone, the component was likely wiped by innerHTML
        if (!this._trigger || !this.contains(this._trigger)) {
            this._render();
            return;
        }

        const optionsContainer = this.querySelector('.aparte-select-options');
        if (!optionsContainer) {
            // If internal UI is present but container is gone
            this._render();
            return;
        }

        // Collect all potential options from light DOM
        // (those aren't internal UI elements)
        const lightChildren = Array.from(this.children).filter(child =>
            child.className !== 'aparte-select-trigger' &&
            child.className !== 'aparte-select-dropdown'
        );

        if (lightChildren.length === 0) return;

        // Pause observer to prevent self-triggering loop
        this._observer?.disconnect();

        // Clear container (but keep internal stuff if any)
        optionsContainer.innerHTML = '';

        // Move/Append children to container
        lightChildren.forEach(child => {
            optionsContainer.appendChild(child);
        });

        // Resume observer
        if (this.isConnected) {
            this._observer?.observe(this, { childList: true, subtree: true });
        }

        this._updateTriggerLabel();
        this._restoreActive();
    }

    private _setupEventListeners(): void {
        // Removed first, every one of them: this runs on every connect and the elements
        // it binds to survive a re-connect (`_render` keeps the structure it already
        // built). Adding the same bound reference twice is a no-op per spec — the remove
        // is what makes that true and survives a future refactor that rebinds.
        this._trigger?.removeEventListener('click', this._boundHandleTriggerClick);
        this._trigger?.addEventListener('click', this._boundHandleTriggerClick);

        this._trigger?.removeEventListener('keydown', this._boundHandleTriggerKeydown);
        this._trigger?.addEventListener('keydown', this._boundHandleTriggerKeydown);

        // Option selection.
        this.removeEventListener('click', this._boundHandleOptionClick);
        this.addEventListener('click', this._boundHandleOptionClick);

        // Search filter
        this._searchInput?.removeEventListener('input', this._boundHandleSearchInput);
        this._searchInput?.addEventListener('input', this._boundHandleSearchInput);

        // Close on outside click
        document.addEventListener('click', this._boundHandleDocumentClick);

        // Keyboard navigation: the keys typed IN the select. On the document, an open select took
        // Enter, the arrows and Escape typed anywhere on the page (Enter in the composer sent the
        // message and switched the model), and its Escape came after every listener on the way
        // up: a launcher closed the chat on the Escape meant for the list.
        this.removeEventListener('keydown', this._boundHandleKeydown);
        this.addEventListener('keydown', this._boundHandleKeydown);
        answersEscape(this, () => this._escape());
        document.removeEventListener('keydown', this._boundHandleStrayKeydown, true);
        // Captured: the list's before any listener on the page, a drawer's Escape among them.
        document.addEventListener('keydown', this._boundHandleStrayKeydown, true);
    }

    private _handleOptionClick(e: Event): void {
        const option = (e.target as HTMLElement).closest('aparte-option');
        if (option && !option.hasAttribute('disabled')) {
            this._selectOption(option as HTMLElement);
        }
    }

    private _handleDocumentClick(e: Event): void {
        // `eventOrigin`, not `e.target`: this listens on `document`, so a select inside a
        // consumer's shadow root saw the shadow HOST as the target — never itself — and
        // shut its own dropdown on the very click that opened it.
        const origin = eventOrigin(e) as Node | null;
        if (this._isOpen && (!origin || !this.contains(origin))) {
            this._closeDropdown();
        }
    }

    private _escape(): boolean {
        if (!this._isOpen) return false;
        this._closeDropdown();
        this._trigger?.focus();
        return true;
    }

    private _handleKeydown(e: KeyboardEvent): void {
        if (!this._isOpen) return;
        if (e === this._openedBy) {
            this._openedBy = null;
            return;
        }
        // A key that confirms a word being composed (IME) in the filter field is the field's.
        if (e.isComposing || e.keyCode === 229) return;
        // Tab leaves the select: the list goes with it, and the focus moves on as Tab says.
        if (e.key === 'Tab') {
            this._closeDropdown();
            return;
        }

        // Home/End move the caret when typing in the search box; only hijack
        // them for option navigation when focus is not in the search field.
        // `activeElementIn`: inside a consumer's shadow root `document.activeElement` is
        // the shadow host, and Home would hijack the caret out of the filter field.
        const inSearch = activeElementIn(this) === this._searchInput;

        switch (e.key) {
            case 'Escape':
                e.preventDefault();
                e.stopPropagation();
                this._escape();
                break;
            case 'ArrowDown':
                e.preventDefault();
                this._move(1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                this._move(-1);
                break;
            case 'Home':
                if (inSearch) break;
                e.preventDefault();
                this._setActive(0);
                break;
            case 'End':
                if (inSearch) break;
                e.preventDefault();
                this._setActive(this._visibleOptions().length - 1);
                break;
            case 'Enter': {
                const active = this._visibleOptions()[this._activeAt()];
                if (active) {
                    e.preventDefault();
                    this._selectOption(active);
                }
                break;
            }
        }
    }

    /** Non-disabled, non-filtered options in DOM order. */
    private _visibleOptions(): HTMLElement[] {
        return Array.from(this.querySelectorAll<HTMLElement>('aparte-option')).filter(
            opt => !opt.hasAttribute('disabled') && opt.style.display !== 'none',
        );
    }

    /**
     * The element that holds DOM focus while the list is being driven, and therefore
     * the one that must carry the combobox state a reader follows: the filter field
     * when the select is `searchable` (it is focused on open), the trigger otherwise.
     */
    private _activeHost(): HTMLElement | null {
        return this._searchInput ?? this._trigger;
    }

    /** `aria-expanded` belongs to the combobox — write it wherever the combobox is. */
    private _setExpanded(open: boolean): void {
        const flag = String(open);
        this._trigger?.setAttribute('aria-expanded', flag);
        this._searchInput?.setAttribute('aria-expanded', flag);
    }

    /** Where the highlight is among the options on show, -1 when there is none. */
    private _activeAt(): number {
        return this._visibleOptions().findIndex(o => o.hasAttribute('data-active'));
    }

    /**
     * To the option `step` away. With nowhere left to go, the groups still folded open: a key
     * reaches every option a press does. Not under a search, which already shows all it found.
     */
    private _move(step: 1 | -1): void {
        if (!this._visibleOptions()[this._activeAt() + step] && !this._searchInput?.value) this._unfold(() => true);
        this._setActive(this._activeAt() + step);
    }

    /** Open the folded groups that `which` keeps, by a press of their heading: whoever fetches what is in them is told. */
    private _unfold(which: (group: Element) => boolean): void {
        for (const group of this.querySelectorAll('aparte-optgroup[collapsed]')) {
            if (which(group)) group.querySelector<HTMLElement>('.aparte-optgroup-header')?.click();
        }
    }

    /** Highlight the option at `index` (clamped) and point aria-activedescendant at it. */
    private _setActive(index: number): void {
        const all = this.querySelectorAll<HTMLElement>('aparte-option');
        all.forEach(o => o.removeAttribute('data-active'));

        const opts = this._visibleOptions();
        if (opts.length === 0) {
            this._activeValue = null;
            this._activeHost()?.removeAttribute('aria-activedescendant');
            return;
        }
        const clamped = Math.max(0, Math.min(index, opts.length - 1));

        const active = opts[clamped]!;
        this._activeValue = active.getAttribute('value');
        if (!active.id) active.id = `aparte-option-${++AparteSelect._optIdSeq}`;
        active.setAttribute('data-active', '');
        this._activeHost()?.setAttribute('aria-activedescendant', active.id);
        active.scrollIntoView?.({ block: 'nearest' });
    }

    /** Clear the keyboard highlight (on close). */
    private _clearActive(): void {
        this._activeValue = null;
        this._activeHost()?.removeAttribute('aria-activedescendant');
        this.querySelectorAll('aparte-option').forEach(o => o.removeAttribute('data-active'));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Actions
    // ─────────────────────────────────────────────────────────────────────────

    private _toggle(): void {
        if (this._isOpen) {
            this._closeDropdown();
        } else {
            this._openDropdown();
        }
    }

    private _openDropdown(): void {
        // Already open is not a transition. One guard here makes every entry
        // idempotent — the attribute, the property, a click, a re-connect — instead
        // of each caller carrying its own.
        if (this._isOpen) return;
        // A disabled select does not open — and the `open` attribute stays exactly as
        // the caller wrote it. It is the CONSUMER's: a one-way binding writes it once
        // and never again, so taking it back leaves the template saying open and the
        // element saying closed, with no write left to reconcile them. The attribute
        // stands and `attributeChangedCallback` honours it the moment `disabled` goes.
        if (this.hasAttribute('disabled')) return;

        this._isOpen = true;
        this._setExpanded(true);
        this.setAttribute('open', '');
        // The option in use is on show, whatever group it is folded in: before the list is measured.
        this._unfold(group => Array.from(group.querySelectorAll('aparte-option')).some(o => o.getAttribute('value') === this._value));
        this._showDropdown();

        // Focus search if available
        this._searchInput?.focus();

        // Seed the keyboard highlight on the current selection (or the first
        // option) so ArrowUp/Down have an anchor and screen readers announce it.
        this._setActive(this._visibleOptions().findIndex(o => o.getAttribute('value') === this._value));

        this.dispatchEvent(new CustomEvent('aparte-select-open', { bubbles: true }));
    }

    private _closeDropdown(): void {
        const wasOpen = this._isOpen; // a click anywhere on the page comes here too
        this._isOpen = false;
        this._clearActive();
        this._setExpanded(false);
        this.removeAttribute('open');
        this.removeAttribute('position'); // Reset position attribute
        if (this._dropdown) {
            this._dropdown.hidden = true;
            if (wasOpen) this._dropdown.hidePopover?.();
        }

        // Clear search
        if (this._searchInput) {
            this._searchInput.value = '';
            this._filterOptions('');
        }

        this.dispatchEvent(new CustomEvent('aparte-select-close', { bubbles: true }));
    }

    /** On the screen, then in its place: its size is known once it is drawn. */
    private _showDropdown(): void {
        const { _dropdown: list, _trigger: trigger } = this;
        if (!list || !trigger) return;
        list.hidden = false;
        if (this.isConnected) list.showPopover?.();

        const GAP = 4; // between the trigger and its list
        const EDGE = 8; // kept free at the sides of the window
        const rect = trigger.getBoundingClientRect();
        // The trigger's width, or the least the sheet asks for: a short name leaves no room to read the others.
        list.style.width = `${rect.width}px`;
        const { offsetWidth: width, offsetHeight: height } = list;
        const start = getComputedStyle(this).direction === 'rtl' ? rect.right - width : rect.left;
        list.style.left = `${Math.max(EDGE, Math.min(start, window.innerWidth - width - EDGE))}px`;

        // Above the trigger when there is no room below. Held by its foot there: a filter that
        // shortens the list leaves it against the trigger.
        const above = window.innerHeight - rect.bottom < height && rect.top > height;
        list.style.top = above ? '' : `${rect.bottom + GAP}px`;
        list.style.bottom = above ? `${window.innerHeight - rect.top + GAP}px` : '';
        if (above) this.setAttribute('position', 'top'); else this.removeAttribute('position');
    }

    private _selectOption(option: HTMLElement): void {
        const value = option.getAttribute('value') || option.textContent?.trim() || '';
        const previousValue = this._value;

        this._value = value;
        this.setAttribute('value', value);
        this._updateTriggerLabel();
        this._closeDropdown();
        this._emitChange(previousValue);
        this._trigger?.focus();
    }

    /**
     * The combobox and its listbox are named by the host's `aria-label`, else by the
     * placeholder — the same rule the first render applies, re-applied whenever the
     * placeholder or the selection changes. Written only when different: the mutation
     * observer watches this subtree.
     *
     * A `combobox` is NAMED by that attribute and VALUED by its visible label span, so
     * the name is the control and nothing else. A `button` — the shape a `searchable`
     * trigger takes, since the filter field is then the combobox — is named by its
     * CONTENT, which this very attribute overrides: a name of just the placeholder
     * ("Pick a model, button") would never say which model is selected. So the button's
     * name carries both halves, and drops the second when it would only repeat the
     * first (nothing selected: the value IS the placeholder).
     */
    private _updateNames(): void {
        const placeholder = this.getAttribute('placeholder') || 'Select...';
        const name = this.getAttribute('aria-label') || placeholder;
        const list = this.querySelector('.aparte-select-options');
        if (list && list.getAttribute('aria-label') !== name) list.setAttribute('aria-label', name);

        const trigger = this._trigger;
        if (!trigger) return;
        const value = this._getSelectedLabel() || placeholder;
        const wanted = trigger.getAttribute('role') === 'button' && value !== name ? `${name}: ${value}` : name;
        if (trigger.getAttribute('aria-label') !== wanted) trigger.setAttribute('aria-label', wanted);
    }

    /**
     * `disabled` takes the trigger out of the tab order and says so — opacity alone
     * left it focusable and announced as operable. An open dropdown closes.
     */
    private _applyDisabled(): void {
        const trigger = this._trigger;
        if (!trigger) return;
        const disabled = this.hasAttribute('disabled');
        trigger.setAttribute('tabindex', disabled ? '-1' : '0');
        if (disabled) {
            trigger.setAttribute('aria-disabled', 'true');
            if (this._isOpen) this._closeDropdown();
        } else {
            trigger.removeAttribute('aria-disabled');
        }
    }

    private _updateTriggerLabel(): void {
        // Every write below is guarded by a comparison: this runs from the mutation
        // observer, which watches the whole subtree, and an unconditional write to the
        // trigger would wake the observer that called it, forever. Written only when
        // something changed, the second pass finds nothing to do and the loop closes.
        const placeholder = this.getAttribute('placeholder') || 'Select...';
        const labelText = this._trigger?.querySelector('.aparte-select-label-text');
        if (labelText) {
            const next = this._getSelectedLabel() || placeholder;
            if (labelText.textContent !== next) labelText.textContent = next;
        }
        // The width stack — rebuilt here because this runs on every change to the
        // options too, so an option written later (or a list refreshed in place)
        // still counts. `data-label` per span, drawn by CSS as generated content (so the trigger's textContent is the shown value only): a label is consumer text, never markup.
        const sizer = this._trigger?.querySelector('.aparte-select-label-sizer');
        if (sizer) {
            const labels = [placeholder, ...Array.from(this.querySelectorAll('aparte-option'), (o) => optionLabelText(o))];
            const current = Array.from(sizer.children, (s) => s.getAttribute('data-label') ?? '');
            if (labels.length !== current.length || labels.some((l, i) => l !== current[i])) {
                sizer.replaceChildren(...labels.map((text) => {
                    const span = document.createElement('span');
                    span.setAttribute('data-label', text);
                    return span;
                }));
            }
        }

        // The accessible names follow the selection, not only the placeholder: a
        // searchable trigger is a button, and a button's name has to say which option
        // is selected because its content is overridden by that name.
        this._updateNames();

        // Update selected state on options
        const options = this.querySelectorAll('aparte-option');
        options.forEach(opt => {
            const isSelected = opt.getAttribute('value') === this._value;
            if (isSelected) {
                opt.setAttribute('selected', '');
            } else {
                opt.removeAttribute('selected');
            }
        });
    }

    private _getSelectedLabel(): string {
        // Match by property, not an interpolated attribute selector — a value with
        // `"`/`]` (e.g. a remote model id) would make querySelector throw SyntaxError.
        for (const opt of this.querySelectorAll('aparte-option')) {
            if (opt.getAttribute('value') === this._value) return optionLabelText(opt);
        }
        return '';
    }

    private _filterOptions(query: string): void {
        const options = this.querySelectorAll('aparte-option');
        options.forEach(opt => {
            const label = opt.textContent?.toLowerCase() || '';
            // A search looks in the folded groups too; without one they are as they were left.
            const shown = query ? label.includes(query) : !opt.closest('aparte-optgroup[collapsed]');
            (opt as HTMLElement).style.display = shown ? '' : 'none';
        });
        // Re-anchor the keyboard highlight on the first still-visible option.
        if (this._isOpen) this._setActive(0);
    }

    private _emitChange(previousValue: string): void {
        const detail: AparteSelectChangeDetail = {
            value: this._value,
            label: this._getSelectedLabel(),
            previousValue
        };

        this.dispatchEvent(new CustomEvent<AparteSelectChangeDetail>('aparte-select-change', {
            bubbles: true,
            composed: true,
            detail
        }));
    }
}

// Register
/**
 * An option's label as the trigger and its width read it: the option's text without the line
 * under it (`.aparte-option__meta` — a description, a model's context window) or the status dot.
 * The search filter still reads the whole text, so a description is searchable.
 */
function optionLabelText(option: Element): string {
    let text = '';
    for (const node of option.childNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && (node as Element).matches('.aparte-option__meta, .aparte-status-dot')) continue;
        text += node.textContent ?? '';
    }
    return text.trim();
}

/** Define `<aparte-select>`, unless another copy of core already has. */
export function defineSelect(): void {
    deferHydrationOf(AparteSelect);
    if (!customElements.get('aparte-select')) customElements.define('aparte-select', AparteSelect);
}
