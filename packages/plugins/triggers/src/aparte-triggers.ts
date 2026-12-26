import {
    chatIdOf, deferHydrationOf, dispatchChatEvent, placeFloating, resolveConfig, roleClass,
    type AparteComposer, type AparteComposerInput, type AparteComposerToken,
} from '@aparte/core';
import { answersEscape } from '@aparte/core/kit';
import { collectCommands, commandItems } from './collect.js';
import { detectTrigger, type TriggerHit } from './detect.js';
import { groupRows, matchRows, mergeRows, type TriggerRow } from './match.js';
import type {
    AparteCommandScope, AparteTrigger, AparteTriggerContext, AparteTriggerItem, AparteTriggerSelectEventDetail,
    AparteTriggerSource,
} from './types.js';

type Status = 'loading' | 'empty' | 'error' | null;

/** One open panel: the root list, or a submenu. */
interface Level {
    panel: HTMLElement;
    rows: TriggerRow[];
    active: number;
    status: Status;
    /** Asks again, when the list failed. */
    reload: (() => void) | null;
    /** The row that opened this panel; `null` on the root. */
    owner: HTMLElement | null;
    abort: AbortController | null;
}

const NOTICE_MS = 4000;
const HOVER_OPEN_MS = 120;
const DEFAULT_DEBOUNCE_MS = 150;
/** How long the declarations must stay put before a source handed anew is asked (see `triggers`). */
const SETTLED_MS = 200;
const COMPACT_WIDTH = '(max-width: 640px)';
const BACK_ID = '__aparte-back';
const RETRY_ID = '__aparte-retry';

let nextId = 0;

/**
 * Opens a menu when a trigger character is typed in the composer: `/` for commands, `@` for
 * mentions, and any other you declare. Written inside `<aparte-composer>`, it draws nothing
 * until a trigger fires. The focus stays in the field the whole time, so typing goes on
 * narrowing the list; arrows, Enter, Tab and Escape act on the menu while it is open.
 *
 * Other plugins add commands to the list by answering `aparte-collect-commands`, which
 * needs neither side to import the other.
 *
 * @element aparte-triggers
 *
 * @fires {CustomEvent<AparteTriggerSelectEventDetail>} aparte-trigger-select - A row was chosen.
 *   Cancelable: `preventDefault()` leaves the draft untouched and runs nothing.
 * @fires {CustomEvent<AparteCollectCommandsEventDetail>} aparte-collect-commands - A menu with commands is opening.
 *
 * @cssprop [--aparte-menu-max-height=320px] - Height at which a list starts to scroll.
 */
export class AparteTriggers extends HTMLElement {
    private _triggers: readonly AparteTrigger[] = [{ char: '/', at: 'message', commands: true }];
    private readonly _id = `aparte-triggers-${++nextId}`;
    private _composer: AparteComposer | null = null;
    private _hit: TriggerHit | null = null;
    private _levels: Level[] = [];
    private _dismissed: { start: number; char: string } | null = null;
    private _commands: readonly AparteTriggerItem[] = [];
    /** Whether a reply was being written when they were collected: `/stop` is there then, `/retry` when it is not. */
    private _whileStreaming = false;
    private _debounce: ReturnType<typeof setTimeout> | undefined;
    /** A source handed anew for the same search, asked once the declarations settle. */
    private _reask: ReturnType<typeof setTimeout> | undefined;
    /** The root list's question on its way, by its signal: a re-ask waits for its answer. */
    private _rootAsking: AbortSignal | null = null;
    /** A re-ask that came while the root list's question was on its way: asked once it answers. */
    private _reaskDue = false;
    private _hover: ReturnType<typeof setTimeout> | undefined;
    /** The row the pointer was last seen on: a move inside one row is not a new row. */
    private _hoverRow: HTMLElement | null = null;
    private _composing = false;
    private _editorRole: string | null = null;

    /** What opens a menu, and with what. By default `/` at the start of a message, listing the commands plugins add. */
    get triggers(): readonly AparteTrigger[] { return this._triggers; }
    set triggers(next: readonly AparteTrigger[]) {
        this._triggers = next ?? [];
        const hit = this._hit;
        if (!hit) return;
        // A wrapper hands them again on every render of the app around it, the same array or an
        // equal one, while the person types. The list on screen stays open, on the row they were
        // on, when the trigger it shows is still declared at the same place; it is listed again
        // from the new declaration, which may have been mutated in place. A child list stays
        // open while the row that opened it is still listed (see `_show`).
        const caret = this._input?.getCaret() ?? null;
        const again = caret ? detectTrigger(caret.text, caret.offset, this._triggers) : null;
        if (!again || again.start !== hit.start || again.trigger.char !== hit.trigger.char) {
            this.close();
            return;
        }
        const asking = typeof again.trigger.items === 'function' && typeof hit.trigger.items === 'function' && again.query === hit.query;
        this._hit = again;
        this._collectCommands(again);
        // A list asked of a function, for the same search: its answer is on its way, or on screen.
        // Asked again on every render, the request was aborted and the debounce armed anew each
        // time, so a list never arrived while a reply streamed and the app re-rendered per token.
        // A source handed anew (another function) may read another scope (a memoized declaration
        // recomputed for another channel): it is asked once the declarations stay put, so the
        // answer on its way still arrives while the app re-renders.
        if (asking) {
            if (again.trigger.items !== hit.trigger.items) {
                clearTimeout(this._reask);
                this._reask = setTimeout(() => {
                    // Never over an answer on its way: an app that re-renders more slowly than this
                    // settle time, with a source slower than its renders, aborted every answer and
                    // the list never arrived. The newest source is asked once that one answers.
                    if (this._rootAsking) this._reaskDue = true;
                    else this._askAgain();
                }, SETTLED_MS);
            }
            return;
        }
        this._keepActive = this._levels[0]?.rows[this._levels[0].active]?.item.id ?? null;
        this._keepChildren = true;
        this._loadRoot(again);
    }

    /** Ask the root list again, of the source declared now, keeping the row and the lists open. */
    private _askAgain(): void {
        const now = this._hit;
        if (!now || typeof now.trigger.items !== 'function') return;
        this._keepActive = this._levels[0]?.rows[this._levels[0].active]?.item.id ?? null;
        this._keepChildren = true;
        this._loadRoot(now);
    }

    /** The row to stay on when the root list is drawn again for new triggers: its item's id. */
    private _keepActive: string | null = null;
    /** The root list is drawn again for new triggers: the child lists open under it may stay. */
    private _keepChildren = false;

    /** A menu is open. */
    get isOpen(): boolean { return this._levels.length > 0; }

    connectedCallback(): void {
        this.style.display = 'contents';
        const composer = this.closest<AparteComposer>('aparte-composer');
        if (!composer) {
            console.warn('[aparte-triggers] must be placed inside <aparte-composer>.');
            return;
        }
        this._composer = composer;
        composer.addEventListener('keydown', this._onKeydown, { capture: true });
        // Before an app's dialog around the chat: some libraries hear the key first, and closed with the draft in it.
        answersEscape(composer, () => this._escape());
        composer.addEventListener('input', this._refresh);
        composer.addEventListener('compositionstart', this._onCompositionStart);
        composer.addEventListener('compositionend', this._onCompositionEnd);
        composer.addEventListener('focusout', this._onFocusOut);
        composer.addEventListener('aparte-send', this._onSend);
        composer.addEventListener('aparte-composer-change', this._onComposerChange);
        document.addEventListener('selectionchange', this._refresh);
    }

    disconnectedCallback(): void {
        this.close();
        const composer = this._composer;
        if (!composer) return;
        composer.removeEventListener('keydown', this._onKeydown, { capture: true });
        composer.removeEventListener('input', this._refresh);
        composer.removeEventListener('compositionstart', this._onCompositionStart);
        composer.removeEventListener('compositionend', this._onCompositionEnd);
        composer.removeEventListener('focusout', this._onFocusOut);
        composer.removeEventListener('aparte-send', this._onSend);
        composer.removeEventListener('aparte-composer-change', this._onComposerChange);
        document.removeEventListener('selectionchange', this._refresh);
        this._composer = null;
    }

    /** Close the menu. */
    close(): void {
        clearTimeout(this._debounce);
        clearTimeout(this._reask);
        this._reaskDue = false;
        this._rootAsking = null;
        clearTimeout(this._hover);
        this._hoverRow = null;
        this._truncate(0);
        this._hit = null;
        this._syncEditor();
        window.removeEventListener('resize', this._place);
        window.removeEventListener('scroll', this._place, true);
    }

    private get _input(): AparteComposerInput | null {
        return this._composer?.querySelector<AparteComposerInput>('aparte-composer-input') ?? null;
    }

    private get _editor(): HTMLElement | null {
        return this._input?.querySelector<HTMLElement>('.aparte-ci-editor') ?? null;
    }

    private get _rtl(): boolean {
        return getComputedStyle(this).direction === 'rtl';
    }

    /** One panel at a time, in place of its parent: a phone has no room beside a row. */
    private get _compact(): boolean {
        return typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_WIDTH).matches;
    }

    private _scope(): AparteCommandScope {
        const composer = this._composer!;
        const chat = composer.closest<HTMLElement>('aparte-chat, [data-aparte-chat]');
        return {
            config: resolveConfig(this),
            composer,
            chat,
            targetId: chatIdOf(composer),
        };
    }

    // ── Listening ───────────────────────────────────────────────────────

    private readonly _onCompositionStart = (): void => { this._composing = true; };
    private readonly _onCompositionEnd = (): void => {
        this._composing = false;
        this._refresh();
    };
    private readonly _onSend = (): void => { this.close(); };
    /** The focus left the field. Not for the composer around it: a card that opens there takes the keys. */
    private readonly _onFocusOut = (e: FocusEvent): void => {
        if (!this.contains(e.relatedTarget as Node | null)) this.close();
    };
    /** A question or an approval took the composer's place: there is no field left to complete. */
    private readonly _onComposerChange = (): void => {
        if (this._composer?.hasAttribute('data-panel-active')) {
            if (this.isOpen) this.close();
        } else if (this._hit && this._composer?.streaming !== this._whileStreaming) this._replyTurned();
    };

    /** A reply started or ended under an open list: its commands are read again. */
    private _replyTurned(): void {
        const hit = this._hit!;
        const { _commands: before, _whileStreaming: was } = this;
        this._collectCommands(hit);
        const now = new Set(this._commands.map((item) => item.id));
        if (now.size === before.length && before.every((item) => now.has(item.id))) return;
        // Never another command under the key or the pointer: on `/stop`, the list stays as it is until one types (`_refresh`).
        const level = this._levels[0], on = level?.rows[level.active]?.item.id;
        if (before.some((item) => item.id === on) && !now.has(on!)) {
            this._commands = before;
            this._whileStreaming = was;
            return;
        }
        if (this._rootAsking && typeof hit.trigger.items === 'function') {
            this._reaskDue = true;
            return;
        }
        this._keepActive = on ?? null;
        this._keepChildren = true;
        this._loadRoot(hit);
    }

    /** Read the caret again: every keystroke, and every move of the caret. */
    private readonly _refresh = (): void => {
        if (this._composing) return;
        const caret = this._composer?.hasAttribute('data-panel-active') ? null : this._input?.getCaret() ?? null;
        const hit = caret ? detectTrigger(caret.text, caret.offset, this._triggers) : null;
        if (!hit) {
            this._dismissed = null;
            if (this._hit) this.close();
            return;
        }
        if (this._dismissed?.start === hit.start && this._dismissed.char === hit.trigger.char) return;
        const previous = this._hit;
        const same = previous?.start === hit.start && previous.trigger === hit.trigger;
        if (same && previous.query === hit.query) {
            this._hit = hit;
            return;
        }
        this._hit = hit;
        if (!same) this._open();
        else if (this._composer!.streaming !== this._whileStreaming) this._collectCommands(hit);
        this._truncate(1);
        this._loadRoot(hit);
    };

    private _open(): void {
        const hit = this._hit!;
        this._truncate(0);
        this._collectCommands(hit);
        window.addEventListener('resize', this._place);
        window.addEventListener('scroll', this._place, true);
    }

    /** The commands plugins add, for a trigger that lists them. */
    private _collectCommands(hit: TriggerHit): void {
        const { commands } = hit.trigger;
        this._whileStreaming = this._composer!.streaming;
        if (commands) {
            const scope = this._scope();
            this._commands = commandItems(collectCommands(this, scope), hit.trigger.char, scope, commands === true ? {} : commands);
        } else {
            this._commands = [];
        }
    }

    // ── Lists ───────────────────────────────────────────────────────────

    private _root(): Level {
        if (!this._levels[0]) this._levels[0] = this._newLevel(null);
        return this._levels[0];
    }

    private _loadRoot(hit: TriggerHit): void {
        clearTimeout(this._debounce);
        clearTimeout(this._reask);
        // Asked now, of the source declared now: nothing is due after the answer.
        this._reaskDue = false;
        this._root().abort?.abort();
        const { trigger, query } = hit;
        const local = matchRows(this._commands, query, trigger);
        if (typeof trigger.items !== 'function') {
            const rows = mergeRows(matchRows(trigger.items ?? [], query, trigger), local, trigger);
            if (rows.length === 0) {
                // The search can still shorten back to something: the listeners stay.
                this._truncate(0);
                this._syncEditor();
                return;
            }
            this._show(0, rows, null);
            return;
        }
        const source = trigger.items;
        const run = (): void => this._ask(0, (signal) => source(query, { signal, trigger }), (rows) => mergeRows(rows, local, trigger));
        const delay = query ? trigger.debounce ?? DEFAULT_DEBOUNCE_MS : 0;
        if (delay > 0) this._debounce = setTimeout(run, delay);
        else run();
        // Until the new list arrives, the rows on screen are the search before's: only those that
        // still match what is typed stay. Left as they were, Enter chose one that did not ("@car"
        // took Alice, the row active for "@").
        const shown = this._root().rows;
        if (shown.length === 0) this._show(0, local, local.length ? null : 'loading');
        else {
            const kept = matchRows(shown.map((row) => row.item), query, trigger);
            this._show(0, kept, kept.length ? null : 'loading');
        }
    }

    /** Ask a source. A reply or a failure that a newer question has overtaken is dropped. */
    private _ask(
        index: number,
        ask: (signal: AbortSignal) => readonly AparteTriggerItem[] | Promise<readonly AparteTriggerItem[]>,
        finish: (rows: TriggerRow[]) => TriggerRow[],
    ): void {
        const level = this._levels[index];
        if (!level) return;
        level.abort?.abort();
        level.abort = new AbortController();
        // This question's own signal: `level.abort` will be the next one's.
        const { signal } = level.abort;
        if (index === 0) this._rootAsking = signal;
        // The root list's answer is in (or its question failed): a re-ask held for it goes now.
        const settled = (): void => {
            if (index !== 0 || this._rootAsking !== signal) return;
            this._rootAsking = null;
            if (this._reaskDue) {
                this._reaskDue = false;
                this._askAgain();
            }
        };
        const fail = (error: unknown): void => {
            if (signal.aborted) return;
            settled();
            console.warn('[aparte-triggers] a list failed to load.', error);
            level.reload = () => this._ask(index, ask, finish);
            this._show(index, [], 'error');
        };
        let pending: ReturnType<typeof ask>;
        try {
            pending = ask(signal);
        } catch (error) {
            fail(error);
            return;
        }
        Promise.resolve(pending).then((items) => {
            if (signal.aborted) return;
            const rows = finish(items.map((item) => ({ item, path: [] })));
            this._show(index, rows, rows.length ? null : 'empty');
            settled();
        }).catch(fail);
    }

    private _show(index: number, rows: TriggerRow[], status: Status): void {
        const level = this._levels[index];
        if (!level) return;
        // The root drawn again for new triggers: the child lists stay when the row that opened
        // them is still listed, by its item's id. Read before the old rows are replaced.
        const keep = index === 0 && this._keepChildren ? this._levels.splice(1) : [];
        if (index === 0) this._keepChildren = false;
        const opener = keep[0] ? this._itemOf(level, keep[0].owner) : null;
        // What was opened from the old rows goes with them.
        this._truncate(index + 1);
        const back = index > 0 && this._compact
            ? [{ item: { id: BACK_ID, label: resolveConfig(this).t('triggersBack') }, path: [] }]
            : [];
        // In the order they are drawn, or the first row to take the keyboard is the wrong one.
        const ordered = this._hit?.query ? rows : groupRows(rows).flatMap((group) => group.rows);
        level.rows = [...back, ...ordered];
        level.status = status;
        level.active = level.rows.findIndex((row) => !row.item.disabled && row.item.id !== BACK_ID);
        if (level.active < 0) level.active = level.rows.length ? 0 : -1;
        const kept = index === 0 && this._keepActive !== null
            ? level.rows.findIndex((row) => row.item.id === this._keepActive && !row.item.disabled)
            : -1;
        if (index === 0) this._keepActive = null;
        if (kept >= 0) level.active = kept;
        const reopen = opener
            ? level.rows.findIndex((row) => row.item.id === opener && row.item.children && !row.item.disabled)
            : -1;
        if (reopen >= 0) level.active = reopen;
        this._paint(level, index);
        if (reopen >= 0) {
            keep[0]!.owner = this._drawnRow(level, reopen)!;
            this._levels.push(...keep);
        } else {
            this._levels.push(...keep);
            this._truncate(index + 1);
        }
        // Drawn again, a long list is back at its top.
        if (kept >= 0) this._drawnRow(level, kept)?.scrollIntoView?.({ block: 'nearest' });
        this._place();
        this._syncEditor();
    }

    /** The id of the item a drawn row of `level` shows. */
    private _itemOf(level: Level, el: HTMLElement | null): string | null {
        if (!el) return null;
        const at = [...level.panel.querySelectorAll<HTMLElement>('[role="option"]')].indexOf(el);
        return at >= 0 ? level.rows[at]?.item.id ?? null : null;
    }

    // ── Drawing ─────────────────────────────────────────────────────────

    private _newLevel(owner: HTMLElement | null): Level {
        const panel = document.createElement('div');
        panel.className = roleClass(this, 'menu', 'panel');
        panel.setAttribute('role', 'listbox');
        panel.id = `${this._id}-${this._levels.length}`;
        panel.style.cssText = 'position:fixed;inset:auto;margin:0';
        // Not `pointerdown`: only cancelling `mousedown` keeps the focus in the field.
        panel.addEventListener('mousedown', (e) => e.preventDefault());
        panel.addEventListener('click', this._onClick);
        panel.addEventListener('pointermove', this._onPointerMove);
        this.appendChild(panel);
        this._raise(panel);
        return { panel, rows: [], active: -1, status: null, reload: null, owner, abort: null };
    }

    /** In the top layer where the browser has one: nothing around the chat can clip it then. */
    private _raise(panel: HTMLElement): void {
        try {
            panel.setAttribute('popover', 'manual');
            panel.showPopover?.();
        } catch {
            // Fixed, above the page: the next best thing.
        }
    }

    private _paint(level: Level, index: number): void {
        const { panel, status } = level;
        panel.textContent = '';
        panel.setAttribute('aria-busy', String(status === 'loading'));
        const t = resolveConfig(this);
        if (status) {
            const line = document.createElement('div');
            line.className = roleClass(this, 'menu', 'status');
            line.setAttribute('role', 'status');
            line.textContent = t.t(status === 'loading' ? 'triggersLoading' : status === 'empty' ? 'triggersEmpty' : 'triggersError');
            panel.appendChild(line);
            if (status === 'error') {
                level.rows = [...level.rows, { item: { id: RETRY_ID, label: t.t('triggersRetry') }, path: [] }];
                level.active = level.rows.length - 1;
            }
        }
        const groups = this._hit?.query ? [{ group: undefined, rows: level.rows }] : groupRows(level.rows);
        const gutter = level.rows.some((row) => row.item.icon);
        let at = 0;
        for (const group of groups) {
            const parent = group.group ? this._groupElement(panel, group.group) : panel;
            for (const row of group.rows) parent.appendChild(this._rowElement(row, index, at++, level, gutter));
        }
    }

    private _groupElement(panel: HTMLElement, name: string): HTMLElement {
        const group = document.createElement('div');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', name);
        const label = document.createElement('div');
        label.className = roleClass(this, 'menu', 'group');
        label.setAttribute('role', 'presentation');
        label.textContent = name;
        group.appendChild(label);
        panel.appendChild(group);
        return group;
    }

    private _rowElement(row: TriggerRow, levelIndex: number, rowIndex: number, level: Level, gutter: boolean): HTMLElement {
        const { item, path } = row;
        const el = document.createElement('div');
        el.className = roleClass(this, 'menu', 'item');
        el.id = `${this._id}-${levelIndex}-${rowIndex}`;
        el.dataset['level'] = String(levelIndex);
        el.dataset['row'] = String(rowIndex);
        el.setAttribute('role', 'option');
        el.setAttribute('aria-selected', String(rowIndex === level.active));
        if (item.disabled) el.setAttribute('aria-disabled', 'true');
        // Open or not is not for an option to say (no `aria-expanded` there): the field names the list it is in.
        if (item.children) el.setAttribute('aria-haspopup', 'listbox');
        const custom = item.render?.(item);
        if (custom instanceof HTMLElement) el.appendChild(custom);
        else if (typeof custom === 'string') el.innerHTML = custom; // safe-text: the consumer's own render hook, documented as HTML
        else this._fillRow(el, item, path, gutter);
        if (item.children) {
            const chevron = document.createElement('span');
            chevron.className = roleClass(this, 'menu', 'chevron');
            if (item.badge && !custom) chevron.style.marginInlineStart = '0';
            chevron.innerHTML = resolveConfig(this).getIcon('nextBranch') ?? '›'; // safe-text: core's own glyph
            el.appendChild(chevron);
        }
        return el;
    }

    /** `gutter`: another row has an icon, so this one keeps the room for it and the labels line up. */
    private _fillRow(el: HTMLElement, item: AparteTriggerItem, path: readonly string[], gutter: boolean): void {
        if (item.icon instanceof HTMLElement) {
            el.appendChild(item.icon);
        } else if (item.icon || gutter) {
            const icon = document.createElement('span');
            icon.style.cssText = 'display:inline-flex;justify-content:center;flex-shrink:0;width:var(--aparte-icon-size,1em)';
            const svg = item.icon ? resolveConfig(this).getIcon(item.icon) : undefined;
            if (svg) icon.innerHTML = svg; // safe-text: a glyph of core's icon set, found by name
            else icon.textContent = item.icon ?? '';
            el.appendChild(icon);
        }
        const body = document.createElement('span');
        body.className = roleClass(this, 'menu', 'body');
        body.append(item.label);
        // Flattened by a search: `A › Open` and `B › Open` must not read the same.
        const detail = path.length ? path.join(' › ') : item.description;
        if (detail) {
            const line = document.createElement('span');
            line.className = roleClass(this, 'menu', 'description');
            line.textContent = detail;
            body.appendChild(line);
        }
        el.appendChild(body);
        if (item.badge) {
            const badge = document.createElement('span');
            badge.className = roleClass(this, 'menu', 'badge');
            // At the far edge of the row, whatever draws it, and the chevron right after.
            badge.style.marginInlineStart = 'auto';
            badge.textContent = item.badge;
            el.appendChild(badge);
        }
    }

    private readonly _place = (): void => {
        const hit = this._hit;
        const input = this._input;
        const composer = this._composer;
        if (!hit || !input || !composer || this._levels.length === 0) return;
        const rtl = this._rtl;
        const compact = this._compact;
        const box = composer.getBoundingClientRect();
        this._levels.forEach((level, index) => {
            const { panel } = level;
            panel.hidden = compact && index < this._levels.length - 1;
            if (compact) {
                panel.style.width = `${box.width}px`;
                panel.style.maxWidth = 'calc(100vw - 16px)'; // the margins `placeFloating` keeps
                placeFloating(box, panel, { side: 'above', gap: 8, rtl });
            } else if (index === 0) {
                // Over the message box, which it leaves whole, and along it at the letter that was typed.
                const typed = input.getRangeRect(hit.start, hit.start + hit.trigger.char.length) ?? box;
                const { top, bottom } = (input.closest('.aparte-composer-shell') ?? composer).getBoundingClientRect();
                placeFloating({ top, bottom, left: typed.left, right: typed.right }, panel, { side: 'above', gap: 8, rtl });
            } else if (level.owner) {
                // The menu it opens from may still be growing: measured then, it ends short of its place.
                for (const entrance of level.owner.closest('[role="listbox"]')?.getAnimations?.() ?? []) entrance.finish();
                // On the edge of the list its row is in, whatever room a sheet leaves around the rows.
                const row = level.owner.getBoundingClientRect(), list = level.owner.parentElement?.closest('[role="listbox"], [role="menu"]')?.getBoundingClientRect() ?? row;
                placeFloating(row, panel, { side: 'beside', gap: rtl ? row.left - list.left : list.right - row.right, rtl });
            }
        });
    };

    /** The field says what is open and which row the keyboard is on: the focus never leaves it. */
    private _syncEditor(): void {
        const editor = this._editor;
        if (!editor) return;
        const level = this._levels[this._levels.length - 1];
        if (!level) {
            if (editor.getAttribute('role') === 'combobox') {
                editor.setAttribute('role', this._editorRole ?? 'textbox');
                for (const name of ['aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-autocomplete']) editor.removeAttribute(name);
            }
            return;
        }
        if (editor.getAttribute('role') !== 'combobox') this._editorRole = editor.getAttribute('role');
        editor.setAttribute('role', 'combobox');
        editor.setAttribute('aria-expanded', 'true');
        editor.setAttribute('aria-autocomplete', 'list');
        editor.setAttribute('aria-controls', level.panel.id);
        const active = level.panel.querySelector(`[aria-selected="true"]`);
        if (active) editor.setAttribute('aria-activedescendant', active.id);
        else editor.removeAttribute('aria-activedescendant');
    }

    // ── Moving ──────────────────────────────────────────────────────────

    private _drawnRow(level: Level, rowIndex: number): HTMLElement | undefined {
        return level.panel.querySelectorAll<HTMLElement>('[role="option"]')[rowIndex];
    }

    private _setActive(levelIndex: number, rowIndex: number, reveal: boolean): void {
        const level = this._levels[levelIndex];
        if (!level || level.active === rowIndex) return;
        level.panel.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
        level.active = rowIndex;
        const row = this._drawnRow(level, rowIndex);
        row?.setAttribute('aria-selected', 'true');
        if (reveal) row?.scrollIntoView?.({ block: 'nearest' });
        this._syncEditor();
    }

    private _move(step: number): void {
        const index = this._levels.length - 1;
        const level = this._levels[index]!;
        const count = level.rows.length;
        if (count === 0) return;
        let next = level.active;
        for (let i = 0; i < count; i++) {
            next = (next + step + count) % count;
            if (!level.rows[next]!.item.disabled) break;
        }
        if (!level.rows[next]!.item.disabled) this._setActive(index, next, true);
    }

    private _truncate(keep: number): void {
        for (const level of this._levels.splice(keep)) {
            level.abort?.abort();
            level.panel.remove();
        }
    }

    private _openChild(levelIndex: number, row: TriggerRow, el: HTMLElement): void {
        this._truncate(levelIndex + 1);
        const { children } = row.item;
        if (!children) return;
        const level = this._newLevel(el);
        this._levels.push(level);
        const index = this._levels.length - 1;
        if (typeof children !== 'function') {
            this._show(index, children.map((item) => ({ item, path: [] })), null);
            return;
        }
        const trigger = this._hit!.trigger;
        this._show(index, [], 'loading');
        this._ask(index, (signal) => (children as AparteTriggerSource)('', { signal, trigger }), (rows) => rows);
    }

    private _back(): boolean {
        if (this._levels.length < 2) return false;
        this._truncate(this._levels.length - 1);
        this._place();
        this._syncEditor();
        return true;
    }

    // ── Input ───────────────────────────────────────────────────────────

    /** The list goes, and does not come back for the character that opened it. */
    private _escape(): boolean {
        if (!this.isOpen) return false;
        this._dismissed = { start: this._hit!.start, char: this._hit!.trigger.char };
        this.close();
        return true;
    }

    private readonly _onKeydown = (e: KeyboardEvent): void => {
        if (e.isComposing || e.keyCode === 229 || this._levels.length === 0) return;
        const index = this._levels.length - 1;
        const level = this._levels[index]!;
        const active = level.rows[level.active];
        const rtl = this._rtl;
        const into = rtl ? 'ArrowLeft' : 'ArrowRight';
        const out = rtl ? 'ArrowRight' : 'ArrowLeft';
        switch (e.key) {
            case 'ArrowDown': this._move(1); break;
            case 'ArrowUp': this._move(-1); break;
            case 'Enter':
            case 'Tab':
                if (e.shiftKey || (!active && level.status !== 'loading')) return;
                // A list still on its way: the key waits for it rather than sending what was typed.
                if (active) this._choose(index, level.active);
                break;
            case into: {
                if (!active?.item.children || active.item.disabled) return;
                const el = this._drawnRow(level, level.active);
                if (el) this._openChild(index, active, el);
                break;
            }
            case out:
                if (!this._back()) return;
                break;
            case 'Backspace':
                if (this._hit?.query || !this._back()) return;
                break;
            default:
                return;
        }
        e.preventDefault();
        e.stopPropagation();
    };

    private _rowOf(target: EventTarget | null): { levelIndex: number; rowIndex: number; el: HTMLElement } | null {
        const el = (target as Element | null)?.closest?.<HTMLElement>('[role="option"]');
        if (!el) return null;
        return { levelIndex: Number(el.dataset['level']), rowIndex: Number(el.dataset['row']), el };
    }

    private readonly _onClick = (e: MouseEvent): void => {
        const found = this._rowOf(e.target);
        if (found) this._choose(found.levelIndex, found.rowIndex);
    };

    /** `pointermove`, not `pointerover`: a panel opening under a still pointer must not take the row. */
    private readonly _onPointerMove = (e: PointerEvent): void => {
        const found = this._rowOf(e.target);
        if (!found || this._compact) return;
        const { levelIndex, rowIndex, el } = found;
        const level = this._levels[levelIndex];
        if (!level || this._hoverRow === el) return;
        this._hoverRow = el;
        this._setActive(levelIndex, rowIndex, false);
        clearTimeout(this._hover);
        const row = level.rows[rowIndex];
        this._hover = setTimeout(() => {
            if (!this._levels[levelIndex] || level.active !== rowIndex || !el.isConnected) return;
            if (row?.item.children && !row.item.disabled) this._openChild(levelIndex, row, el);
            else {
                this._truncate(levelIndex + 1);
                this._syncEditor();
            }
        }, HOVER_OPEN_MS);
    };

    private _choose(levelIndex: number, rowIndex: number): void {
        const level = this._levels[levelIndex];
        const row = level?.rows[rowIndex];
        const hit = this._hit;
        const input = this._input;
        if (!level || !row || !hit || !input || row.item.disabled) return;
        const { item } = row;
        if (item.id === BACK_ID) {
            this._back();
            return;
        }
        if (level.status === 'error') {
            this._show(levelIndex, [], 'loading');
            level.reload?.();
            return;
        }
        if (item.children) {
            const el = this._drawnRow(level, rowIndex);
            // A finger comes with no move of a pointer before it: the row is not the chosen one yet.
            this._setActive(levelIndex, rowIndex, false);
            if (el) this._openChild(levelIndex, row, el);
            return;
        }
        const proceed = dispatchChatEvent<AparteTriggerSelectEventDetail>(this, 'aparte-trigger-select', { trigger: hit.trigger, item, query: hit.query }, { cancelable: true });
        this.close();
        if (!proceed) return;
        const end = input.getCaret()?.offset ?? hit.end;
        this._apply(item, hit, input, end);
    }

    private _apply(item: AparteTriggerItem, hit: TriggerHit, input: AparteComposerInput, end: number): void {
        const { char } = hit.trigger;
        const token: AparteComposerToken = {
            label: item.label,
            text: item.label.startsWith(char) ? item.label : `${char}${item.label}`,
            ...(hit.trigger.kind ? { kind: hit.trigger.kind } : {}),
            ...(item.data !== undefined ? { data: item.data } : {}),
        };
        if (typeof item.insert === 'string') {
            // A text that starts with the trigger must not reopen the menu it was chosen from.
            this._dismissed = { start: hit.start, char };
            input.replaceRange(hit.start, end, item.insert);
        } else if (item.insert) input.insertToken(hit.start, end, item.insert);
        else if (item.run) input.replaceRange(hit.start, end, '');
        else input.insertToken(hit.start, end, token);
        if (!item.run) return;
        const context: AparteTriggerContext = {
            ...this._scope(),
            item,
            query: hit.query,
            input,
            notify: (text) => this._notify(text),
        };
        Promise.resolve().then(() => item.run!(context)).catch((error: unknown) => {
            console.error(`[aparte-triggers] "${item.id}" failed.`, error);
        });
    }

    private _notify(text: string): void {
        if (!this._composer) return;
        const panel = document.createElement('div');
        panel.className = roleClass(this, 'menu', 'panel');
        panel.setAttribute('role', 'status');
        panel.style.cssText = 'position:fixed;inset:auto;margin:0';
        const line = document.createElement('div');
        line.className = roleClass(this, 'menu', 'status');
        line.textContent = text;
        panel.appendChild(line);
        this.appendChild(panel);
        this._raise(panel);
        placeFloating(this._composer.getBoundingClientRect(), panel, { side: 'above', gap: 8, rtl: this._rtl });
        setTimeout(() => panel.remove(), NOTICE_MS);
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-triggers')) {
    // Before defining, like core's own elements: in a server-rendered chat the tag waits for
    // the wrapper's release instead of writing on a DOM the framework is about to compare.
    deferHydrationOf(AparteTriggers);
    customElements.define('aparte-triggers', AparteTriggers);
}
