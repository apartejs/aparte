/**
 * `<aparte-diff>` — a change, as a reviewer reads it.
 *
 * Light DOM, like core: it writes its files as children, and a consumer's stylesheet reaches
 * every part. The data is the app's (`diff`, `comments`); what the element keeps is only what
 * the reader did to it — a file folded, a run of unchanged lines shown, a selection, a comment
 * being written — and the lines' colours once the highlighter gave them.
 */
import {
    dispatchChatEvent,
    mountButton,
    mountField,
    releaseRoles,
    resolveConfig,
    roleClass,
    subscribeConfigChange,
    type AparteConfig,
    type RoleAsk,
    type RoleHandle,
} from '@aparte/core';
import { diffTexts, splitLines } from './compute.js';
import { highlightLines, languageOfPath, legible } from './highlight.js';
import { parseUnifiedDiff } from './parse.js';
import { ensureStyles } from './styles.js';
import type {
    AparteDiffComment,
    AparteDiffCommentEventDetail,
    AparteDiffFile,
    AparteDiffHunk,
    AparteDiffHunkAction,
    AparteDiffHunkActionEventDetail,
    AparteDiffInput,
    AparteDiffLine,
    AparteDiffSide,
    AparteDiffSource,
} from './types.js';
import { word, type WordKey } from './words.js';

/** Importable where there is no DOM: the class then extends nothing and is never defined. */
const ElementBase = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/** A run of unchanged lines between two hunks (or before the first, after the last). */
interface Gap {
    index: number;
    /** The old lines it holds, `from` to `to`. */
    from: number;
    to: number;
    /** What to add to an old line's number to get its new one. */
    delta: number;
    section?: string;
}

/** A file as the element shows it. */
interface Shown {
    file: AparteDiffFile;
    /** Every line of each side, when the texts were given: what a fold shows. */
    oldLines: string[] | null;
    newLines: string[] | null;
    oldEndsWithNewline: boolean;
    collapsed: boolean;
    expanded: Set<number>;
    /** Each side's lines as the highlighter coloured them, by line number, and the classes and style its block wore. */
    html: { old: Map<number, string>; new: Map<number, string>; className: string; style: string } | null;
    /** The colouring asked last: an answer to an earlier one is not drawn. */
    attempt: number;
    /** The line whose number takes the file's one tab stop. */
    roving: string | null;
}

type Row = { type: 'line'; line: AparteDiffLine } | { type: 'gap'; gap: Gap } | { type: 'hunk'; index: number };

/** The selection: in which file, from which line to which (row keys). */
interface Selection {
    file: number;
    anchor: string;
    focus: string;
}

/** The comment field and its two buttons, drawn by the chat's kit: one form per element, moved under the selection. */
interface CommentForm {
    node: HTMLElement;
    field: RoleHandle<'field'>;
    submit: RoleHandle<'button'>;
    cancel: RoleHandle<'button'>;
}

/** A file's tag beside its path, by what happened to it: its word and its badge's intent. */
const STATUS_BADGES: Partial<Record<string, [WordKey, string]>> = {
    added: ['diffStatusAdded', 'success'],
    deleted: ['diffStatusDeleted', 'danger'],
    renamed: ['diffStatusRenamed', 'info'],
};

let instances = 0;

/** A side of `AparteDiffSource`: a text, or `null` for a file that is not there. */
const isSide = (side: unknown): side is string | null => typeof side === 'string' || side === null;

/** A file's two texts, one of them `null` at most (a file created or deleted). */
function isSource(value: unknown): value is AparteDiffSource {
    if (typeof value !== 'object' || value === null) return false;
    const { before, after } = value as { before?: unknown; after?: unknown };
    return isSide(before) && isSide(after) && (before !== null || after !== null);
}

function isFile(value: unknown): value is AparteDiffFile {
    return typeof value === 'object' && value !== null && Array.isArray((value as AparteDiffFile).hunks);
}

/** What a file shows: the same key, the same rows. */
function shownKey(s: Shown): string {
    return JSON.stringify([s.file, s.oldLines, s.newLines]);
}

/** Two readings show the same change: the same files, the same lines in each. */
function sameFiles(a: readonly Shown[], b: readonly Shown[]): boolean {
    return a.length === b.length && a.every((s, i) => shownKey(s) === shownKey(b[i]!));
}

/** What the view draws of a list of comments: an app's own fields (`id`, say) are not in it. */
function commentsKey(comments: readonly AparteDiffComment[]): string {
    return JSON.stringify(comments.map((c) => [c.path, c.side, c.startLine, c.endLine, c.text, c.state ?? null]));
}

/** What the app gave, as files to show. */
function filesOf(input: AparteDiffInput | null): Shown[] {
    const shown = (file: AparteDiffFile, source?: AparteDiffSource): Shown => {
        const old = source ? splitLines(source.before ?? '') : null;
        const lines = file.hunks.flatMap((h) => h.lines);
        return {
            file: {
                ...file,
                added: typeof file.added === 'number' ? file.added : lines.filter((l) => l.kind === 'add').length,
                removed: typeof file.removed === 'number' ? file.removed : lines.filter((l) => l.kind === 'del').length,
            },
            oldLines: old ? old.lines : null,
            newLines: source ? splitLines(source.after ?? '').lines : null,
            oldEndsWithNewline: old ? old.endsWithNewline : true,
            collapsed: false,
            expanded: new Set(),
            html: null,
            attempt: 0,
            roving: null,
        };
    };
    const one = (item: AparteDiffFile | AparteDiffSource): Shown[] => {
        if (isSource(item)) return [shown(diffTexts(item.before, item.after, { path: item.path, oldPath: item.oldPath }), item)];
        if (isFile(item)) return [shown(item)];
        return [];
    };
    if (input === null || input === undefined) return [];
    if (typeof input === 'string') return parseUnifiedDiff(input).map((file) => shown(file));
    if (Array.isArray(input)) return (input as ReadonlyArray<AparteDiffFile | AparteDiffSource>).flatMap(one);
    return one(input as AparteDiffSource);
}

const firstOld = (h: { oldStart: number; oldCount: number }) => (h.oldCount > 0 ? h.oldStart : h.oldStart + 1);
const firstNew = (h: { newStart: number; newCount: number }) => (h.newCount > 0 ? h.newStart : h.newStart + 1);

/** A row's key: a removed line by its old number, any other by its new one. */
function keyOf(line: AparteDiffLine): string {
    return line.kind === 'del' ? `o${line.oldLine}` : `n${line.newLine}`;
}

/** The side a selection counts on: the old file's for a removed line, the new file's for the rest. */
function sideOf(line: AparteDiffLine): AparteDiffSide {
    return line.kind === 'del' ? 'old' : 'new';
}

function numberOn(line: AparteDiffLine, side: AparteDiffSide): number | undefined {
    return side === 'old' ? line.oldLine : line.newLine;
}

/** What the view draws of a list of hunk actions. */
function actionsKey(actions: readonly AparteDiffHunkAction[]): string {
    return JSON.stringify(actions.map((a) => [a.id, a.label]));
}

/**
 * The rows of a file: its hunks' lines, and the runs between them, folded or shown — and, with
 * `heads`, a head before each hunk's first line, under whatever was shown above it.
 */
function rowsOf(shown: Shown, heads = false): Row[] {
    const { file, oldLines } = shown;
    const rows: Row[] = [];
    const push = (gap: Gap) => {
        const count = gap.to - gap.from + 1;
        if (count <= 0 && !gap.section) return;
        if (oldLines && count > 0 && shown.expanded.has(gap.index)) {
            for (let k = gap.from; k <= gap.to; k++) {
                const line: AparteDiffLine = { kind: 'context', text: oldLines[k - 1] ?? '', oldLine: k, newLine: k + gap.delta };
                if (k === oldLines.length && !shown.oldEndsWithNewline) line.noNewline = true;
                rows.push({ type: 'line', line });
            }
            return;
        }
        rows.push({ type: 'gap', gap });
    };
    let nextOld = 1;
    let nextNew = 1;
    file.hunks.forEach((hunk, index) => {
        push({ index, from: nextOld, to: firstOld(hunk) - 1, delta: firstNew(hunk) - firstOld(hunk), section: hunk.section });
        if (heads) rows.push({ type: 'hunk', index });
        for (const line of hunk.lines) rows.push({ type: 'line', line });
        nextOld = firstOld(hunk) + hunk.oldCount;
        nextNew = firstNew(hunk) + hunk.newCount;
    });
    // After the last hunk: only when the whole text is known, since nothing else says how long it is.
    if (oldLines && file.hunks.length) push({ index: file.hunks.length, from: nextOld, to: oldLines.length, delta: nextNew - nextOld });
    return rows;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/**
 * A change, as a reviewer reads it: each file under a header with its path and its counts
 * (`+3 −1`), each line with its old and new numbers and a `+` or `−` (said as a word to a
 * screen reader), the unchanged runs between hunks folded behind "Show 24 unchanged lines".
 * Set `diff` to a unified diff's text, to a file's two texts (`{ path, before, after }`: every
 * unchanged line can then be shown), or to a list of files.
 *
 * With `commentable`, a reader comments on a line or a range: a click on a line number (Shift+click
 * to stretch it), or from the keyboard — the numbers of a file are one tab stop, the arrows move,
 * Shift+arrows stretch, Enter or Space open the field, Escape lets go. Sending it fires
 * `aparte-diff-comment`; keeping the comments and sending them on is the app's, and the ones it
 * hands back through `comments` are shown under their lines with where each stands.
 *
 * With `hunkActions`, each hunk gets a head before its first line — the lines it covers, then one
 * button per action ("Revert", "Keep"). A press fires `aparte-diff-hunk-action` with the hunk as
 * drawn; acting on it is the app's, which then hands the new change.
 *
 * The lines are coloured by the chat's highlighter when one is installed (`@aparte/plugin-shiki`),
 * in the language the path's extension names. The code reads left to right in a right-to-left page.
 *
 * @element aparte-diff
 *
 * @attr {boolean} commentable - Let the reader pick a line or a range and write a comment on it. Off by default: without it nothing is clickable.
 *
 * @fires {CustomEvent<AparteDiffHunkActionEventDetail>} aparte-diff-hunk-action - An action at the head of a hunk was pressed: `{ action, path, index, hunk }`, the hunk as drawn. Bubbles out of the chat; the app acts on it and hands the new change.
 * @fires {CustomEvent<AparteDiffCommentEventDetail>} aparte-diff-comment - A comment was written and sent: `{ path, side, startLine, endLine, text, code }`. Bubbles out of the chat; cancel it to keep the field open with its text.
 *
 * @cssprop [--aparte-diff-added-bg=var(--aparte-success-surface)] - The background of an added line.
 * @cssprop [--aparte-diff-removed-bg=var(--aparte-error-surface)] - The background of a removed line.
 * @cssprop [--aparte-diff-added-ink=var(--aparte-success-ink)] - The `+` of an added line, and the count of added lines.
 * @cssprop [--aparte-diff-removed-ink=var(--aparte-error-ink)] - The `−` of a removed line, and the count of removed lines.
 * @cssprop [--aparte-diff-selected-bg=var(--aparte-surface-hover)] - The background of the lines picked for a comment.
 *
 * @example A file's two texts, open to comments
 * ```html
 * <aparte-diff commentable></aparte-diff>
 * <script type="module">
 *   import '@aparte/plugin-diff';
 *
 *   const diff = document.querySelector('aparte-diff');
 *   diff.diff = { path: 'src/parse.ts', before: oldText, after: newText };
 *   const comments = [];
 *   diff.addEventListener('aparte-diff-comment', (event) => {
 *     comments.push({ ...event.detail, state: 'pending' });
 *     diff.comments = comments;
 *   });
 * </script>
 * ```
 */
export class AparteDiff extends ElementBase {
    static get observedAttributes(): string[] { return ['commentable']; }

    private _input: AparteDiffInput | null = null;
    private _shown: Shown[] = [];
    /** Each file's element, as last drawn. */
    private _files: HTMLElement[] = [];
    private _comments: AparteDiffComment[] = [];
    /** The comments as last drawn (`commentsKey`), read when the app hands a list again. */
    private _drawnComments = '';
    private _hunkActions: AparteDiffHunkAction[] = [];
    /** The actions as last drawn (`actionsKey`). */
    private _drawnActions = '[]';
    private readonly _id = `aparte-diff-${++instances}`;
    private _generation = 0;
    private _stopConfig: (() => void) | null = null;
    private _selection: Selection | null = null;
    private _form: CommentForm | null = null;
    /** What is written in the field, kept when it is put aside. */
    private _draft = '';
    /** Whether the reader opened the field (it then follows the selection through a redraw). */
    private _writing = false;
    /** Each line row's line. */
    private readonly _lineOf = new WeakMap<Element, AparteDiffLine>();

    // ── What the app sets ──────────────────────────────────────────────────

    /** The change to show: a unified diff's text, `{ path, before, after }`, or a list of files (`AparteDiffFile` or texts). */
    get diff(): AparteDiffInput | null { return this._input; }
    set diff(value: AparteDiffInput | null) {
        const next = value ?? null;
        const before = this._shown;
        const shown = filesOf(next);
        // Handed the change it shows: the same text or object (perhaps mutated in place), or an
        // equal one — an inline `{ path, before, after }` is a new object on every render of the
        // app around it. An equal change draws nothing: the rows on screen are its rows. The
        // same object mutated into another change is drawn again, and what the reader was doing
        // is kept: the folds and the lines picked that it still holds, the field and its text,
        // the focus. Its colours are the old text's, so it is coloured again from scratch.
        const same = sameFiles(shown, before);
        const again = next !== null && this._input !== null && (next === this._input || same);
        if (again && same) {
            this._input = next;
            return;
        }
        // The keys of the lines picked, read from the rows on screen before they are replaced.
        const picked = again && !same && this._selection && this.isConnected
            ? this._selectedRows().map((row) => row.dataset['key']!)
            : null;
        const forward = !!picked && picked[0] === this._selection?.anchor;
        this._input = next;
        this._shown = shown;
        this._generation++;
        // What the reader did to a file goes with it, found by its path: whether it is closed,
        // always; and for a file the new change leaves as it was — the other files when the app
        // hands the change again after reverting a hunk — the lines shown, the colours, the tab
        // stop and a comment being written. `unchanged`: each such file, old place to new.
        const places = new Map(before.map((s, i) => [s.file.path, i] as const));
        const unchanged = new Map<number, number>();
        shown.forEach((file, i) => {
            const j = places.get(file.file.path);
            if (j === undefined) return;
            const was = before[j]!;
            file.collapsed = was.collapsed;
            const kept = shownKey(was) === shownKey(file);
            if (again || kept) file.roving = was.roving;
            if (!kept) return;
            file.expanded = was.expanded;
            file.html = was.html;
            unchanged.set(j, i);
        });
        const stays = !again && this._selection ? unchanged.get(this._selection.file) : undefined;
        if (stays !== undefined) this._selection!.file = stays;
        else if (!again || (this._selection && (!shown[this._selection.file] || (!same && !picked)))) this._dropSelection();
        if (this.isConnected) {
            this._render();
            if (picked) this._clampSelection(picked, forward);
            void this._highlight(again);
        }
    }

    /** No line picked, no field (drawn by the next render). */
    private _dropSelection(): void {
        this._selection = null;
        this._writing = false;
        this._closeForm();
    }

    /**
     * The lines picked before the change was mutated in place, kept to those it still holds;
     * nothing picked when none is left. `forward`: the selection ran down from its anchor.
     */
    private _clampSelection(picked: readonly string[], forward: boolean): void {
        const selection = this._selection;
        const lines = selection && this._linesOf(selection.file);
        const there = new Set(lines ? [...lines.querySelectorAll<HTMLElement>(':scope > .aparte-diff-line')].map((r) => r.dataset['key']) : []);
        const left = picked.filter((key) => there.has(key));
        if (!selection || !left.length) {
            this._letGo(false);
            return;
        }
        const first = left[0]!;
        const last = left[left.length - 1]!;
        if (selection.anchor === (forward ? first : last) && selection.focus === (forward ? last : first)) return;
        selection.anchor = forward ? first : last;
        selection.focus = forward ? last : first;
        this._paintSelection();
        if (this._writing) this._placeForm(false);
    }

    /** The comments to show under their lines, with their state. The element only shows them. */
    get comments(): AparteDiffComment[] { return this._comments; }
    set comments(value: AparteDiffComment[]) {
        this._comments = Array.isArray(value) ? [...value] : [];
        // A wrapper hands a new array of the same comments on every render of the app around
        // it: those draw nothing. Compared with what was drawn, not with the list held, so a
        // comment changed in place and handed back is drawn.
        if (this.isConnected && commentsKey(this._comments) !== this._drawnComments) this._render();
    }

    /**
     * The actions at the head of each hunk, in order: `{ id, label }`. None by default — the
     * element cannot act on a hunk itself, so it offers nothing until the app says what it does.
     */
    get hunkActions(): AparteDiffHunkAction[] { return this._hunkActions; }
    set hunkActions(value: AparteDiffHunkAction[]) {
        this._hunkActions = Array.isArray(value) ? value.map((a) => ({ id: String(a.id), label: String(a.label) })) : [];
        // A wrapper hands an equal list on every render of the app around it: that draws nothing.
        if (this.isConnected && actionsKey(this._hunkActions) !== this._drawnActions) this._render();
    }

    /** Whether a reader can comment on a line. Reflects the `commentable` attribute. */
    get commentable(): boolean { return this.hasAttribute('commentable'); }
    set commentable(value: boolean) { this.toggleAttribute('commentable', Boolean(value)); }

    // ── Lifecycle ──────────────────────────────────────────────────────────

    connectedCallback(): void {
        ensureStyles(this.ownerDocument);
        this.addEventListener('click', this._onClick);
        this.addEventListener('keydown', this._onKeydown);
        this.addEventListener('keyup', this._onKeyup);
        this._stopConfig?.();
        this._stopConfig = subscribeConfigChange(this, () => this._onConfigChange());
        this._render();
        void this._highlight();
    }

    disconnectedCallback(): void {
        this.removeEventListener('click', this._onClick);
        this.removeEventListener('keydown', this._onKeydown);
        this.removeEventListener('keyup', this._onKeyup);
        this._stopConfig?.();
        this._stopConfig = null;
        releaseRoles(this);
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
        if (name !== 'commentable' || (previous === null) === (value === null)) return;
        if (value === null) this._dropSelection();
        if (this.isConnected) this._render();
    }

    // ── Drawing ────────────────────────────────────────────────────────────

    private get _config(): AparteConfig {
        return resolveConfig(this);
    }

    private _word(key: WordKey, vars?: Record<string, string | number>): string {
        return word(this._config, key, vars);
    }

    private _onConfigChange(): void {
        // A highlighter taken off leaves plain text, not the colours it gave.
        if (!this._config.hasHighlightProvider()) for (const shown of this._shown) shown.html = null;
        this._render();
        // Core says the config changed, not what changed in it: a highlighter installed, or
        // replaced, is one of those, so the lines are coloured again — one that failed before
        // gets another try. What they show stays until the new colours land.
        void this._highlight(true);
    }

    /** Draw every file again from the state, the reader's selection, field and focus kept. */
    private _render(): void {
        const doc = this.ownerDocument;
        const active = doc.activeElement;
        const focus = active && this.contains(active) ? this._focusKey(active) : null;
        this._drawnComments = commentsKey(this._comments);
        this._drawnActions = actionsKey(this._hunkActions);
        // Nothing given yet draws nothing; a change with no file in it says so.
        this._files = this._shown.map((_, i) => this._renderFile(i));
        if (this._input === null) {
            this.replaceChildren();
            return;
        }
        if (!this._shown.length) {
            const empty = this._message('aparte-diff-empty', 'diffEmpty');
            this.replaceChildren(empty);
            // The focus was on something now gone: it stays in the element, on what it says now.
            if (focus) {
                empty.tabIndex = -1;
                empty.focus();
            }
            return;
        }
        this.replaceChildren(...this._files);
        this._paintSelection();
        if (this._writing) this._placeForm(false);
        if (focus) this._restoreFocus(focus);
    }

    private _renderFile(index: number): HTMLElement {
        const doc = this.ownerDocument;
        const shown = this._shown[index]!;
        const { file } = shown;
        const status = file.status ?? (file.oldPath && file.oldPath !== file.path ? 'renamed' : 'modified');
        const root = el(doc, 'div', 'aparte-diff-file');
        root.dataset['path'] = file.path;
        root.dataset['file'] = String(index);

        const head = el(doc, 'div', 'aparte-diff-file__head');
        const toggle = el(doc, 'button', this._ownButton('aparte-diff-file__toggle'));
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(!shown.collapsed));
        toggle.setAttribute('aria-controls', `${this._id}-f${index}`);
        const chevron = el(doc, 'span', 'aparte-diff-file__chevron');
        chevron.setAttribute('aria-hidden', 'true');
        chevron.innerHTML = this._config.getIcon('expand'); // safe-text: the icon provider's own markup
        const path = el(doc, 'span', 'aparte-diff-file__path', status === 'renamed' && file.oldPath ? `${legible(file.oldPath)} → ${legible(file.path)}` : legible(file.path));
        toggle.append(chevron, path);
        head.append(toggle);
        const badge = STATUS_BADGES[status];
        if (badge) head.append(el(doc, 'span', `aparte-badge aparte-badge--sm aparte-badge--${badge[1]} aparte-diff-file__status`, this._word(badge[0])));
        if (!file.binary) {
            const stat = el(doc, 'span', 'aparte-diff-file__stat');
            const added = el(doc, 'span', 'aparte-diff-file__added', `+${file.added}`);
            const removed = el(doc, 'span', 'aparte-diff-file__removed', `−${file.removed}`);
            added.setAttribute('aria-hidden', 'true');
            removed.setAttribute('aria-hidden', 'true');
            const said = el(doc, 'span', 'aparte-sr-only', `${this._word('diffAdded', { n: file.added })}, ${this._word('diffRemoved', { n: file.removed })}`);
            stat.append(added, removed, said);
            head.append(stat);
        }

        const lines = el(doc, 'div', 'aparte-diff-file__lines');
        lines.id = `${this._id}-f${index}`;
        lines.setAttribute('dir', 'ltr');
        lines.hidden = shown.collapsed;
        if (file.binary) lines.append(this._message('aparte-diff-binary', 'diffBinary'));
        else if (!file.hunks.length) {
            if (status !== 'renamed') lines.append(this._message('aparte-diff-empty', 'diffEmpty'));
        } else this._fillLines(lines, index);
        root.append(head, lines);
        return root;
    }

    /** A button that says more than a word (a path, a name with its lines): drawn here, in the classes the chat's kit gives a quiet one. */
    private _ownButton(own: string): string {
        return `${roleClass(this, 'button', 'root', { size: 'sm' })} ${own}`;
    }

    private _message(className: string, key: WordKey): HTMLElement {
        const p = el(this.ownerDocument, 'p', className, this._word(key));
        p.setAttribute('dir', 'auto');
        return p;
    }

    /** The rows of file `index`, its comments under their lines. */
    private _fillLines(lines: HTMLElement, index: number): void {
        const shown = this._shown[index]!;
        const commentable = this.commentable;
        const rows = rowsOf(shown, this._hunkActions.length > 0);
        const lineRows: HTMLElement[] = [];
        for (const row of rows) {
            if (row.type === 'gap') {
                lines.append(this._gapRow(row.gap, index, Boolean(shown.oldLines)));
                continue;
            }
            if (row.type === 'hunk') {
                lines.append(this._hunkHead(shown.file.hunks[row.index]!, index, row.index));
                continue;
            }
            const node = this._lineRow(row.line, index, commentable);
            lineRows.push(node);
            lines.append(node);
            if (row.line.noNewline) {
                const eof = el(this.ownerDocument, 'div', 'aparte-diff-eof', this._word('diffNoNewline'));
                eof.setAttribute('dir', 'auto');
                lines.append(eof);
            }
        }
        if (commentable && lineRows.length) {
            const roving = lineRows.find((r) => r.dataset['key'] === shown.roving) ?? lineRows[0]!;
            shown.roving = roving.dataset['key']!;
            (roving.querySelector('.aparte-diff-line__gutter') as HTMLElement).tabIndex = 0;
        }
        this._placeComments(lines, shown, lineRows);
    }

    /** A hunk's head: the lines it covers, naming the group, then the app's actions. */
    private _hunkHead(hunk: AparteDiffHunk, file: number, index: number): HTMLElement {
        const doc = this.ownerDocument;
        const head = el(doc, 'div', 'aparte-diff-hunk');
        head.setAttribute('role', 'group');
        head.setAttribute('dir', 'auto');
        // A hunk of removed lines only has none on the new side: it is named by the old ones.
        const words = hunk.newCount > 0
            ? this._rangeWords('new', hunk.newStart, hunk.newStart + hunk.newCount - 1)
            : this._rangeWords('old', hunk.oldStart, hunk.oldStart + hunk.oldCount - 1);
        const label = el(doc, 'span', 'aparte-diff-hunk__lines', words);
        label.id = `${this._id}-f${file}-h${index}`;
        head.setAttribute('aria-labelledby', label.id);
        head.append(label);
        this._hunkActions.forEach((action, i) => {
            const button = el(doc, 'button', this._ownButton('aparte-diff-hunk__action'), action.label);
            button.type = 'button';
            button.dataset['hunk'] = String(index);
            button.dataset['action'] = action.id;
            // Named by its label, then the lines ("Revert Lines 2–8"): a list of the page's
            // buttons gives names only, and the name is what tells one hunk's "Revert" from another's.
            button.id = `${label.id}-a${i}`;
            button.setAttribute('aria-labelledby', `${button.id} ${label.id}`);
            head.append(button);
        });
        return head;
    }

    private _gapRow(gap: Gap, file: number, expandable: boolean): HTMLElement {
        const doc = this.ownerDocument;
        const row = el(doc, 'div', 'aparte-diff-fold');
        row.setAttribute('dir', 'auto');
        const count = gap.to - gap.from + 1;
        if (count > 0) {
            if (expandable) {
                const show = el(doc, 'button', this._ownButton('aparte-diff-fold__show'), this._word('diffShowUnchanged', { n: count }));
                show.type = 'button';
                show.dataset['file'] = String(file);
                show.dataset['gap'] = String(gap.index);
                row.append(show);
            } else row.append(el(doc, 'span', 'aparte-diff-fold__count', this._word('diffUnchanged', { n: count })));
        }
        if (gap.section) row.append(el(doc, 'span', 'aparte-diff-fold__section', legible(gap.section)));
        return row;
    }

    private _lineRow(line: AparteDiffLine, file: number, commentable: boolean): HTMLElement {
        const doc = this.ownerDocument;
        const shown = this._shown[file]!;
        const row = el(doc, 'div', 'aparte-diff-line');
        row.dataset['kind'] = line.kind;
        row.dataset['key'] = keyOf(line);
        this._lineOf.set(row, line);
        const gutter = commentable ? el(doc, 'button', 'aparte-diff-line__gutter') : el(doc, 'span', 'aparte-diff-line__gutter');
        gutter.append(
            this._number('old', line.oldLine),
            this._number('new', line.newLine),
        );
        const code = el(doc, 'code', 'aparte-diff-line__code');
        if (commentable) {
            const button = gutter as HTMLButtonElement;
            button.type = 'button';
            button.tabIndex = -1;
            const n = numberOn(line, sideOf(line))!;
            button.setAttribute('aria-label', this._word(line.kind === 'add' ? 'diffLineAdded' : line.kind === 'del' ? 'diffLineRemoved' : 'diffLine', { n }));
            button.setAttribute('aria-pressed', 'false');
            code.id = `${this._id}-${file}-${keyOf(line)}`;
            button.setAttribute('aria-describedby', code.id);
        }
        const marker = el(doc, 'span', 'aparte-diff-line__marker', line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' ');
        marker.setAttribute('aria-hidden', 'true');
        row.append(gutter, marker);
        if (line.kind !== 'context') row.append(el(doc, 'span', 'aparte-sr-only', this._word(line.kind === 'add' ? 'diffMarkerAdded' : 'diffMarkerRemoved')));
        if (!this._colour(code, shown, line)) code.textContent = legible(line.text);
        row.append(code);
        return row;
    }

    /** Put the highlighter's colours in a line's code, with its block's classes and style; `false` when it has none for it. */
    private _colour(code: HTMLElement, shown: Shown, line: AparteDiffLine): boolean {
        const html = this._htmlOf(shown, line);
        if (html === undefined) return false;
        code.innerHTML = html; // safe-text: the highlighter's output, through the config's sanitizer
        code.className = shown.html!.className ? `aparte-diff-line__code ${shown.html!.className}` : 'aparte-diff-line__code';
        // Through the CSSOM: a `style` attribute is refused by a page whose CSP has no inline style.
        code.style.cssText = shown.html!.style;
        return true;
    }

    private _number(side: AparteDiffSide, value: number | undefined): HTMLElement {
        const num = el(this.ownerDocument, 'span', 'aparte-diff-line__num', value === undefined ? '' : String(value));
        num.dataset['side'] = side;
        return num;
    }

    private _htmlOf(shown: Shown, line: AparteDiffLine): string | undefined {
        if (!shown.html) return undefined;
        if (line.kind === 'del') return shown.html.old.get(line.oldLine!);
        if (line.kind === 'add') return shown.html.new.get(line.newLine!);
        return shown.html.new.get(line.newLine!) ?? shown.html.old.get(line.oldLine!);
    }

    /** The comments the app handed back, each under the line it ends on, or at the end of its file when that line is folded. */
    private _placeComments(lines: HTMLElement, shown: Shown, rows: HTMLElement[]): void {
        const { file } = shown;
        const after = new Map<HTMLElement, Element>();
        for (const comment of this._comments) {
            const ours = comment.path === file.path || (comment.side === 'old' && comment.path === file.oldPath);
            if (!ours) continue;
            const row = rows.find((r) => {
                const line = this._lineOf.get(r)!;
                if (comment.side === 'old' ? line.kind === 'add' : line.kind === 'del') return false;
                return numberOn(line, comment.side) === comment.endLine;
            });
            const node = this._commentNode(comment);
            if (!row) {
                lines.append(node);
                continue;
            }
            (after.get(row) ?? row).after(node);
            after.set(row, node);
        }
    }

    private _commentNode(comment: AparteDiffComment): HTMLElement {
        const doc = this.ownerDocument;
        const node = el(doc, 'div', 'aparte-diff-comment');
        node.setAttribute('dir', 'auto');
        if (comment.state) node.dataset['state'] = comment.state;
        const head = el(doc, 'div', 'aparte-diff-comment__head');
        head.append(el(doc, 'span', 'aparte-diff-comment__lines', this._rangeWords(comment.side, comment.startLine, comment.endLine)));
        if (comment.state === 'pending' || comment.state === 'sent') {
            const pending = comment.state === 'pending';
            head.append(el(doc, 'span', `aparte-badge aparte-badge--sm aparte-badge--${pending ? 'warning' : 'success'} aparte-diff-comment__state`, this._word(pending ? 'diffCommentPending' : 'diffCommentSent')));
        }
        node.append(head, el(doc, 'p', 'aparte-diff-comment__text', comment.text));
        return node;
    }

    /** "Line 12", "Lines 12–14", "Removed line 5". */
    private _rangeWords(side: AparteDiffSide, start: number, end: number): string {
        if (start === end) return this._word(side === 'old' ? 'diffLineRemoved' : 'diffLine', { n: start });
        return this._word(side === 'old' ? 'diffLinesRemoved' : 'diffLines', { start, end });
    }

    // ── Colours ────────────────────────────────────────────────────────────

    /**
     * Colour each file not coloured yet — or, `again`, every file — each side as one text, and
     * put the colours in the lines on screen. A file is coloured only once its highlighter
     * answered: one that failed (still loading its grammars) leaves it plain, to be tried again.
     */
    private async _highlight(again = false): Promise<void> {
        const config = this._config;
        if (!config.hasHighlightProvider()) return;
        const generation = this._generation;
        await Promise.all(this._shown.map(async (shown, index) => {
            if (shown.html && !again) return;
            const attempt = ++shown.attempt;
            const language = languageOfPath(shown.file.path);
            const side = (which: AparteDiffSide): { lines: string[]; numbers: number[] } => {
                const full = which === 'old' ? shown.oldLines : shown.newLines;
                if (full) return { lines: full, numbers: full.map((_, i) => i + 1) };
                const own = shown.file.hunks.flatMap((h) => h.lines).filter((l) => l.kind === 'context' || l.kind === (which === 'old' ? 'del' : 'add'));
                return { lines: own.map((l) => l.text), numbers: own.map((l) => numberOn(l, which)!) };
            };
            const old = side('old');
            const next = side('new');
            const [oldHtml, newHtml] = await Promise.all([highlightLines(config, old.lines, language), highlightLines(config, next.lines, language)]);
            // A new change, or a later colouring of this file, has the last word.
            if (generation !== this._generation || attempt !== shown.attempt || (!oldHtml && !newHtml)) return;
            shown.html = {
                old: new Map((oldHtml?.lines ?? []).map((html, i) => [old.numbers[i]!, html])),
                new: new Map((newHtml?.lines ?? []).map((html, i) => [next.numbers[i]!, html])),
                className: newHtml?.className ?? oldHtml?.className ?? '',
                style: newHtml?.style ?? oldHtml?.style ?? '',
            };
            this._paintColours(index);
        }));
    }

    private _paintColours(index: number): void {
        const shown = this._shown[index]!;
        const lines = this._linesOf(index);
        if (!lines) return;
        for (const row of lines.querySelectorAll('.aparte-diff-line')) {
            const line = this._lineOf.get(row);
            if (line) this._colour(row.querySelector<HTMLElement>('.aparte-diff-line__code')!, shown, line);
        }
    }

    private _linesOf(index: number): HTMLElement | null {
        return this._files[index]?.querySelector<HTMLElement>(':scope > .aparte-diff-file__lines') ?? null;
    }

    /** The line row of file `index` with the key `key`, if it is drawn. */
    private _rowOf(index: number, key: string): HTMLElement | undefined {
        const lines = this._linesOf(index);
        return lines ? [...lines.querySelectorAll<HTMLElement>(':scope > .aparte-diff-line')].find((row) => row.dataset['key'] === key) : undefined;
    }

    // ── What the reader does ───────────────────────────────────────────────

    private readonly _onClick = (event: MouseEvent): void => {
        const target = event.target as Element | null;
        if (!target || !this.contains(target)) return;
        const toggle = target.closest('.aparte-diff-file__toggle');
        if (toggle) {
            const index = Number(toggle.closest<HTMLElement>('.aparte-diff-file')!.dataset['file']);
            const shown = this._shown[index]!;
            shown.collapsed = !shown.collapsed;
            toggle.setAttribute('aria-expanded', String(!shown.collapsed));
            this._linesOf(index)!.hidden = shown.collapsed;
            return;
        }
        const show = target.closest<HTMLElement>('.aparte-diff-fold__show');
        if (show) {
            this._expand(Number(show.dataset['file']), Number(show.dataset['gap']));
            return;
        }
        const action = target.closest<HTMLElement>('.aparte-diff-hunk__action');
        if (action) {
            const file = this._shown[Number(action.closest<HTMLElement>('.aparte-diff-file')!.dataset['file'])]?.file;
            const index = Number(action.dataset['hunk']);
            const hunk = file?.hunks[index];
            if (!file || !hunk) return;
            const detail: AparteDiffHunkActionEventDetail = { action: action.dataset['action']!, path: file.path, index, hunk };
            dispatchChatEvent(this, 'aparte-diff-hunk-action', detail);
            return;
        }
        const gutter = target.closest<HTMLElement>('button.aparte-diff-line__gutter');
        if (gutter && this.commentable) this._pick(gutter.closest<HTMLElement>('.aparte-diff-line')!, event.shiftKey);
    };

    private readonly _onKeydown = (event: KeyboardEvent): void => {
        const target = event.target as Element | null;
        if (!target || !this.commentable) return;
        if (this._form?.node.contains(target)) {
            // On one of its buttons: the field hears its own Escape. A pane around the diff that
            // closes on Escape stays open. One that cancels a word being composed (IME) is the
            // composition's: Safari says so with keyCode 229 after it ends.
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            event.stopPropagation();
            this._letGo(true);
            return;
        }
        const gutter = target.closest<HTMLElement>('button.aparte-diff-line__gutter');
        if (!gutter || !this.contains(gutter)) return;
        const row = gutter.closest<HTMLElement>('.aparte-diff-line')!;
        const rows = this._rowsAround(row);
        const at = rows.indexOf(row);
        const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 };
        const move = moves[event.key];
        if (move !== undefined) {
            event.preventDefault();
            const next = rows[Math.max(0, Math.min(rows.length - 1, move))]!;
            if (event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) this._stretch(row, next);
            this._focusRow(next);
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this._pick(row, event.shiftKey, true);
            return;
        }
        if (event.key === 'Escape' && this._selection) {
            event.preventDefault();
            event.stopPropagation();
            this._letGo(true);
        }
    };

    /** A button acts on Space's keyup: the keydown already did. */
    private readonly _onKeyup = (event: KeyboardEvent): void => {
        if (event.key === ' ' && (event.target as Element | null)?.closest?.('button.aparte-diff-line__gutter')) event.preventDefault();
    };

    /** The line rows of the file `row` is in. */
    private _rowsAround(row: HTMLElement): HTMLElement[] {
        return [...row.closest('.aparte-diff-file__lines')!.querySelectorAll<HTMLElement>(':scope > .aparte-diff-line')];
    }

    private _fileOf(row: Element): number {
        return Number(row.closest<HTMLElement>('.aparte-diff-file')!.dataset['file']);
    }

    /** Move the file's tab stop to `row`'s number, and the focus with it. */
    private _focusRow(row: HTMLElement): void {
        const shown = this._shown[this._fileOf(row)]!;
        for (const other of this._rowsAround(row)) (other.querySelector('.aparte-diff-line__gutter') as HTMLElement).tabIndex = -1;
        const gutter = row.querySelector<HTMLElement>('.aparte-diff-line__gutter')!;
        gutter.tabIndex = 0;
        shown.roving = row.dataset['key']!;
        gutter.focus();
    }

    /** Shift+arrow: the selection runs from where it started (or from `from`) to `to`. */
    private _stretch(from: HTMLElement, to: HTMLElement): void {
        const file = this._fileOf(from);
        const selection = this._selection;
        if (!selection || selection.file !== file) this._selection = { file, anchor: from.dataset['key']!, focus: to.dataset['key']! };
        else selection.focus = to.dataset['key']!;
        this._paintSelection();
        if (this._writing) this._placeForm(false);
    }

    /** A click (or Enter, Space) on a line number: that line, or the selection stretched to it; then the field. */
    private _pick(row: HTMLElement, stretch: boolean, keyboard = false): void {
        const file = this._fileOf(row);
        const key = row.dataset['key']!;
        const selection = this._selection;
        if (stretch && selection && selection.file === file) selection.focus = key;
        else if (!(keyboard && selection && selection.file === file && this._selectedRows().includes(row))) {
            this._selection = { file, anchor: key, focus: key };
        }
        const shown = this._shown[file]!;
        shown.roving = key;
        for (const other of this._rowsAround(row)) (other.querySelector('.aparte-diff-line__gutter') as HTMLElement).tabIndex = other === row ? 0 : -1;
        this._paintSelection();
        this._writing = true;
        this._placeForm(true);
    }

    private _selectedRows(): HTMLElement[] {
        const selection = this._selection;
        const lines = selection && this._linesOf(selection.file);
        if (!selection || !lines) return [];
        const rows = [...lines.querySelectorAll<HTMLElement>(':scope > .aparte-diff-line')];
        const a = rows.findIndex((r) => r.dataset['key'] === selection.anchor);
        const b = rows.findIndex((r) => r.dataset['key'] === selection.focus);
        if (a < 0 || b < 0) return [];
        return rows.slice(Math.min(a, b), Math.max(a, b) + 1);
    }

    private _paintSelection(): void {
        const selected = new Set(this._selectedRows());
        for (const row of this.querySelectorAll<HTMLElement>('.aparte-diff-line')) {
            const on = selected.has(row);
            row.toggleAttribute('data-selected', on);
            const gutter = row.querySelector('button.aparte-diff-line__gutter');
            gutter?.setAttribute('aria-pressed', String(on));
        }
    }

    /** What the selection covers: its side, its first and last line there, and those lines' text. */
    private _range(): Omit<AparteDiffCommentEventDetail, 'text'> | null {
        const rows = this._selectedRows();
        const selection = this._selection;
        if (!rows.length || !selection) return null;
        const anchor = rows.find((r) => r.dataset['key'] === selection.anchor)!;
        const side = sideOf(this._lineOf.get(anchor)!);
        const lines = rows.map((r) => this._lineOf.get(r)!).filter((l) => numberOn(l, side) !== undefined && (side === 'old' ? l.kind !== 'add' : l.kind !== 'del'));
        const numbers = lines.map((l) => numberOn(l, side)!);
        return {
            path: side === 'old' ? (this._shown[selection.file]!.file.oldPath ?? this._shown[selection.file]!.file.path) : this._shown[selection.file]!.file.path,
            side,
            startLine: Math.min(...numbers),
            endLine: Math.max(...numbers),
            code: lines.map((l) => l.text).join('\n'),
        };
    }

    /** The field, under the selection's last line, named for what it covers. */
    private _placeForm(focus: boolean): void {
        const rows = this._selectedRows();
        const range = this._range();
        if (!rows.length || !range) return;
        const under = rows[rows.length - 1]!;
        if (this._form) {
            under.after(this._form.node);
            this._form.field.update(this._fieldAsk(range));
            this._form.submit.update(this._submitAsk());
            this._form.cancel.update(this._cancelAsk());
        } else this._form = this._openForm(under, range);
        if (!focus) return;
        // A role takes the focus without scrolling what is around it, and a library that draws later
        // takes it later: the form comes in sight as it does, but not under a finger.
        const { node, field } = this._form;
        const seen = new AbortController();
        for (const type of ['focusin', 'pointerdown']) node.addEventListener(type, () => {
            seen.abort();
            if (type === 'focusin') node.scrollIntoView?.({ block: 'nearest' });
        }, { signal: seen.signal });
        field.focus('input');
    }

    /** Its boxes, then what is drawn in them: in the page first, since the kit that draws is the one of the chat around. */
    private _openForm(under: Element, range: { startLine: number; endLine: number }): CommentForm {
        const doc = this.ownerDocument;
        const node = el(doc, 'div', 'aparte-diff-form');
        node.setAttribute('dir', 'auto');
        const input = el(doc, 'div', 'aparte-diff-form__input');
        const actions = el(doc, 'div', 'aparte-diff-form__actions');
        const cancel = el(doc, 'div', 'aparte-diff-form__cancel');
        const submit = el(doc, 'div', 'aparte-diff-form__submit');
        actions.append(cancel, submit);
        node.append(input, actions);
        under.after(node);
        const owner = { owner: this };
        return {
            node,
            field: mountField(input, this._fieldAsk(range), owner),
            cancel: mountButton(cancel, this._cancelAsk(), owner),
            submit: mountButton(submit, this._submitAsk(), owner),
        };
    }

    private _fieldAsk({ startLine: start, endLine: end }: { startLine: number; endLine: number }): RoleAsk<HTMLElement>['field'] {
        return {
            label: start === end ? this._word('diffCommentLine', { n: start }) : this._word('diffCommentLines', { start, end }),
            placeholder: this._word('diffCommentPlaceholder'),
            multiline: true,
            size: 'sm',
            value: this._draft,
            onValue: (text) => {
                this._draft = text;
                this._form?.submit.update(this._submitAsk());
            },
            onEnter: () => this._send(),
            onEscape: () => this._letGo(true),
        };
    }

    private _submitAsk(): RoleAsk<HTMLElement>['button'] {
        return { label: this._word('diffCommentSubmit'), tone: 'primary', emphasis: 'solid', size: 'sm', disabled: !this._draft.trim(), onAct: () => this._send() };
    }

    private _cancelAsk(): RoleAsk<HTMLElement>['button'] {
        return { label: this._word('diffCommentCancel'), emphasis: 'quiet', size: 'sm', onAct: () => this._letGo(true) };
    }

    /** The field leaves, and what drew it with it. A focus still in it goes to its file's header, not to the page. */
    private _closeForm(): void {
        const form = this._form;
        this._form = null;
        if (form?.node.contains(this.ownerDocument.activeElement)) {
            form.node.closest('.aparte-diff-file')?.querySelector<HTMLElement>('.aparte-diff-file__toggle')?.focus();
        }
        form?.field.destroy();
        form?.submit.destroy();
        form?.cancel.destroy();
        form?.node.remove();
    }

    private _send(): void {
        const range = this._range();
        const text = this._draft.trim();
        if (!this._form || !range || !text) return;
        const detail: AparteDiffCommentEventDetail = { ...range, text };
        const kept = dispatchChatEvent(this, 'aparte-diff-comment', detail, { cancelable: true });
        if (!kept) return;
        this._draft = '';
        this._letGo(true);
    }

    /** Close the field and drop the selection; the focus goes back to the line it ended on. */
    private _letGo(returnFocus: boolean): void {
        const last = this._selectedRows().at(-1);
        this._selection = null;
        this._writing = false;
        // First: the form leaves with the focus already elsewhere.
        if (returnFocus && last) this._focusRow(last);
        this._closeForm();
        this._paintSelection();
    }

    /** Show the unchanged run `gap` of file `index`, and carry on from its first line. */
    private _expand(index: number, gap: number): void {
        const shown = this._shown[index]!;
        const before = rowsOf(shown).find((r): r is { type: 'gap'; gap: Gap } => r.type === 'gap' && r.gap.index === gap);
        shown.expanded.add(gap);
        const lines = this._linesOf(index);
        if (!lines) return;
        lines.replaceChildren();
        this._fillLines(lines, index);
        this._paintSelection();
        if (this._writing && this._selection?.file === index) this._placeForm(false);
        if (!before) return;
        const first = this._rowOf(index, `n${before.gap.from + before.gap.delta}`);
        if (!first) return;
        if (this.commentable) this._focusRow(first);
        else {
            first.tabIndex = -1;
            first.focus();
        }
    }

    // ── Focus across a redraw ──────────────────────────────────────────────

    private _focusKey(active: Element): string | null {
        if (this._form?.node.contains(active)) {
            return `form:${active.closest('.aparte-diff-form__submit') ? 'submit' : active.closest('.aparte-diff-form__cancel') ? 'cancel' : 'field'}`;
        }
        const file = active.closest<HTMLElement>('.aparte-diff-file')?.dataset['file'];
        if (file === undefined) return null;
        if (active.closest('.aparte-diff-file__toggle')) return `toggle:${file}`;
        const show = active.closest<HTMLElement>('.aparte-diff-fold__show');
        if (show) return `gap:${file}:${show.dataset['gap']}`;
        const action = active.closest<HTMLElement>('.aparte-diff-hunk__action');
        if (action) {
            // The path drawn on the file, not the list's: the new list is already in place.
            const path = active.closest<HTMLElement>('.aparte-diff-file')?.dataset['path'] ?? '';
            return `hunk:${JSON.stringify([path, Number(file), Number(action.dataset['hunk']), action.dataset['action']])}`;
        }
        const row = active.closest<HTMLElement>('.aparte-diff-line');
        return row ? `line:${file}:${row.dataset['key']}` : null;
    }

    /**
     * The focus was on an action of hunk `at` in file `path`, which the new change may no longer
     * hold (it was reverted). The same action of the hunk now in that place, else of the file's
     * last hunk; a file gone from the change hands over to the nearest one left — the last hunk of
     * the file before it, or the first of the file now in its place — else to a file's header.
     */
    private _restoreHunkFocus(path: string, file: number, at: number, action: string): void {
        if (!this._files.length) return;
        let index = this._shown.findIndex((s) => s.file.path === path);
        let from: 'same' | 'before' | 'after' = 'same';
        if (index < 0) {
            index = Math.min(file, this._files.length - 1);
            from = index < file ? 'before' : 'after';
        }
        const scope = this._files[index]!;
        // A closed file's actions are hidden, and a hidden button takes no focus: its header does.
        const buttons = this._shown[index]!.collapsed ? []
            : [...scope.querySelectorAll<HTMLButtonElement>('.aparte-diff-hunk__action')].filter((b) => b.dataset['action'] === action);
        const target = from === 'after' ? buttons[0]
            : (from === 'same' ? buttons.find((b) => Number(b.dataset['hunk']) === at) : undefined) ?? buttons[buttons.length - 1];
        (target ?? scope.querySelector<HTMLButtonElement>('.aparte-diff-file__toggle'))?.focus();
    }

    private _restoreFocus(key: string): void {
        if (key.startsWith('hunk:')) {
            this._restoreHunkFocus(...(JSON.parse(key.slice(5)) as [string, number, number, string]));
            return;
        }
        const [kind, file, rest] = key.split(':');
        if (kind === 'form' && this._form?.node.isConnected) {
            this._form[file as 'field' | 'submit' | 'cancel'].focus();
            return;
        }
        const index = kind === 'form' ? this._selection?.file ?? 0 : Number(file);
        const scope = this._files[index];
        const target = kind === 'toggle' ? scope?.querySelector<HTMLElement>('.aparte-diff-file__toggle')
            : kind === 'gap' ? [...scope?.querySelectorAll<HTMLElement>('.aparte-diff-fold__show') ?? []].find((b) => b.dataset['gap'] === rest)
                : this._rowOf(index, rest ?? '')?.querySelector<HTMLElement>('.aparte-diff-line__gutter');
        target?.focus();
        // It is gone from the change, or in a file now closed: the header of its file, or of the nearest one.
        if (!this.contains(this.ownerDocument.activeElement)) {
            this._files[Math.min(index, this._files.length - 1)]?.querySelector<HTMLElement>('.aparte-diff-file__toggle')?.focus();
        }
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-diff')) customElements.define('aparte-diff', AparteDiff);

declare global {
    interface HTMLElementTagNameMap {
        'aparte-diff': AparteDiff;
    }
}
