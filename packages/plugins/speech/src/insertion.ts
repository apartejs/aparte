/**
 * Words written into the composer's field while they are being said.
 *
 * Straight on the DOM, and never through the browser's edit commands: those need the focus,
 * and a focus given to the field on a phone opens the keyboard at every word. The field reads
 * its own text through any wrapper (`composer-tokens.ts`), so the run in progress is a span
 * the sheet can colour, and plain text again once it is over.
 */
import { needsSpace } from './spacing.js';

export interface Insertion {
    /** The words so far, whole; the first `settled` characters will not change. A blank text is ignored. */
    write(text: string, settled: number): void;
    /** Leave plain text. Returns the place after the words, for the next dictation, or `null` if they are gone. */
    close(): Range | null;
    /** The draft was replaced before a word came: they go in the new one, where a dictation started now would. */
    renew(): void;
    /** Words were written. */
    readonly placed: boolean;
    /** The words are still in the field: false once a send, or the app, replaced the draft. */
    readonly alive: boolean;
    /** True while this writes: the `input` going by is not the person's. */
    readonly writing: boolean;
}

const isText = (node: Node | null): node is Text => node?.nodeType === Node.TEXT_NODE;

/** The text that touches `range` on one side: none at the edge of a line, where a `<br>` is. */
function touching(range: Range, side: 'before' | 'after'): string {
    const before = side === 'before';
    const { startContainer: container, startOffset: offset } = range;
    if (isText(container)) {
        const text = before ? container.data.slice(0, offset) : container.data.slice(offset);
        if (text) return text;
    }
    const step = (node: Node): Node | null => (before ? node.previousSibling : node.nextSibling);
    let node: Node | null = isText(container) ? step(container) : container.childNodes[before ? offset - 1 : offset] ?? null;
    while (node && isText(node) && !node.data) node = step(node);
    return node?.textContent ?? '';
}

interface Place { node: Node; offset: number }

/** Make one text of those that touch each other, from `first` and up to `stop`; `places` are kept where they stand. */
function joinTexts(first: Node | null, stop: Node | null, places: Place[]): void {
    for (let text = first; text && text !== stop; text = text.nextSibling) {
        if (!isText(text)) continue;
        for (let next = text.nextSibling; next !== stop && isText(next); next = text.nextSibling) {
            for (const place of places) if (place.node === next) { place.offset += text.length; place.node = text; }
            text.appendData(next.data);
            next.remove();
        }
    }
}

/** The place as a range, which follows what changes around it. A mark that stands alone goes. */
function rangeAt({ node, offset }: Place): Range {
    const range = node.ownerDocument!.createRange();
    const alone = isText(node) && !node.data;
    if (alone) range.setStartBefore(node);
    else range.setStart(node, offset);
    range.collapse(true);
    if (alone) node.remove();
    return range;
}

function endOf(editor: HTMLElement): Range {
    const range = editor.ownerDocument.createRange();
    range.selectNodeContents(editor);
    const last = editor.lastChild;
    // A browser keeps a last `<br>` of its own after a line break: words go before it, on the line it opens.
    if (last?.nodeName === 'BR' && last.previousSibling?.nodeName === 'BR') range.setEndBefore(last);
    range.collapse(false);
    return range;
}

/** The page's selection, as it is seen from where the field lives: Chromium tells a page only that it is in the shadow root's host. */
export function selectionAt(node: Node): Selection | null {
    const root = node.getRootNode() as Document | (ShadowRoot & { getSelection?(): Selection | null });
    return root.getSelection?.() ?? node.ownerDocument!.getSelection();
}

/**
 * The caret, when the person is in the field. One left behind in a field nobody is in is not
 * touched: moving it gives the field the focus, and on a phone that opens the keyboard.
 */
function caretIn(editor: HTMLElement): Selection | null {
    const root = editor.getRootNode() as Document | ShadowRoot;
    const selection = selectionAt(editor);
    return root.activeElement === editor && selection?.rangeCount && editor.contains(selection.focusNode) ? selection : null;
}

/** Where the caret stands. Firefox puts it inside a pill, whose text the draft does not read: beside it, then. */
function placeOf(selection: Selection): Range {
    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(false);
    const { startContainer: node, startOffset } = range;
    const pill = (node instanceof Element ? node : node.parentElement)?.closest('[data-aparte-token]');
    if (pill && startOffset === 0) range.setStartBefore(pill);
    else if (pill) range.setStartAfter(pill);
    if (pill) range.collapse(true);
    return range;
}

/**
 * Where the words go: at the caret of a field in use, else after the last dictation, else at
 * the end. The second is what keeps three sentences said one after the other in order on a
 * phone, where the field never has the focus.
 */
function placeIn(editor: HTMLElement, after: Range | null): Range {
    const selection = caretIn(editor);
    if (selection) return placeOf(selection);
    if (after && editor.contains(after.startContainer)) return after.cloneRange();
    return endOf(editor);
}

/** Open a run of words in `editor`. Nothing is written, and nothing moves, before the first word. */
export function openInsertion(editor: HTMLElement, after: Range | null): Insertion {
    const doc = editor.ownerDocument;
    const run = doc.createElement('span');
    const settledText = doc.createTextNode('');
    const provisional = doc.createElement('span');
    const provisionalText = doc.createTextNode('');
    run.className = 'aparte-dictation-run';
    provisional.className = 'aparte-dictation-provisional';
    provisional.append(provisionalText);
    run.append(settledText, provisional);

    // A live range: what the person writes elsewhere moves it.
    const range = placeIn(editor, after);
    let stale = false;
    let lead = '';
    let next = '';
    let placed = false;
    let writing = false;

    /** Whether the caret stands right after the words, or at their very end, where Safari takes it. */
    const caretFollows = (selection: Selection | null): boolean => {
        if (!placed || !selection?.isCollapsed || !selection.focusNode) return false;
        const rest = doc.createRange();
        rest.selectNodeContents(run);
        rest.setEndAfter(run);
        if (rest.comparePoint(selection.focusNode, selection.focusOffset) !== 0) return false;
        rest.setStart(selection.focusNode, selection.focusOffset);
        return !rest.toString();
    };
    const followWith = (selection: Selection | null): void => {
        const here = doc.createRange();
        here.setStartAfter(run);
        selection!.collapse(here.startContainer, here.startOffset);
    };

    /** How many of their letters come before this place, when it is inside the words and they hold nothing else. */
    const lettersBefore = (node: Node | null, offset: number): number | null => {
        if (!node || !run.contains(node) || run.childNodes.length !== 2 || provisional.childNodes.length !== 1) return null;
        const upTo = doc.createRange();
        upTo.setStart(run, 0);
        upTo.setEnd(node, offset);
        const letters = upTo.toString().length;
        // At their end, it stays at their end: a word heard since is part of a whole line selected.
        return letters === settledText.length + provisionalText.length ? Infinity : letters;
    };
    /** Both ends of what is selected, a caret's being one: as letters of the words when they are inside. */
    const endsOf = (selection: Selection) => [[selection.anchorNode, selection.anchorOffset], [selection.focusNode, selection.focusOffset]]
        .map(([node, offset]) => ({ node: node as Node, offset: offset as number, letters: lettersBefore(node as Node, offset as number) }));
    /** Put them back at their letters, where writing the words again has moved them. */
    const putBack = (ends: ReturnType<typeof endsOf>, selection: Selection): void => {
        if (endsOf(selection).every(({ letters }, i) => letters === ends[i]!.letters)) return;
        const [anchor, focus] = ends.map(({ node, offset, letters }): Place => {
            if (letters === null) return { node, offset };
            const sure = settledText.length;
            return letters <= sure ? { node: settledText, offset: letters } : { node: provisionalText, offset: Math.min(letters - sure, provisionalText.length) };
        });
        selection.setBaseAndExtent(anchor!.node, anchor!.offset, focus!.node, focus!.offset);
    };

    const at = (node: Node, offset: number): Range => {
        const range = doc.createRange();
        range.setStart(node, offset);
        range.collapse(true);
        return range;
    };

    /** Put the run in the field. Says whether the caret was where it went. */
    const place = (first: string): boolean => {
        const at = stale || !editor.contains(range.startContainer) ? placeIn(editor, null) : range;
        // The caret goes on after the words only from the very place they are written at. A person
        // who has typed on since keeps the caret in what they are typing.
        const selection = caretIn(editor);
        const caret = Boolean(selection?.isCollapsed && placeOf(selection).compareBoundaryPoints(Range.START_TO_START, at) === 0);
        const before = touching(at, 'before');
        next = touching(at, 'after');
        lead = needsSpace(before, first) ? ' ' : '';
        at.insertNode(run);
        // A text cut at its very end leaves an empty one, and Firefox then counts a line break too many.
        const rest = run.nextSibling;
        if (isText(rest) && !rest.data) rest.remove();
        placed = true;
        return caret;
    };

    return {
        get placed() { return placed; },
        get alive() { return !placed || run.isConnected; },
        get writing() { return writing; },
        renew() { stale = true; },
        write(text, settled) {
            // Core empties a field that holds only spaces, and would take the run with it.
            if (!text.trim() || (placed && !run.isConnected)) return;
            const said = text.trimStart();
            const sure = Math.max(0, settled - (text.length - said.length));
            const caret = placed ? caretFollows(caretIn(editor)) : place(said);
            const selection = caretIn(editor);
            const ends = selection && !caret ? endsOf(selection) : null;
            const trail = needsSpace(said, next) ? ' ' : '';
            // Written only when it changes: a caret in a text that is written again goes back to its start.
            const [settledNow, provisionalNow] = [lead + said.slice(0, sure), said.slice(sure) + trail];
            if (settledText.data !== settledNow) settledText.data = settledNow;
            if (provisionalText.data !== provisionalNow) provisionalText.data = provisionalNow;
            // Once the words are there: Safari takes a caret set after an empty run back before it, and typing
            // would go on from there.
            if (caret) followWith(selection);
            // One taken into the words stays at its letter: the word it was in may be in the other text by now.
            else if (ends) putBack(ends, selection!);
            writing = true;
            // What the browser says after an edit of its own: core reads the field again from it.
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            writing = false;
        },
        close() {
            if (!placed) return null;
            if (!run.isConnected) return null;
            const selection = caretIn(editor);
            const field = run.parentNode!;
            // Marks, since moving a node loses the places in it: the caret's, or both ends of what is selected, when
            // they are in the words or beside them…
            const held = (node: Node | null, offset: number): Place | null => {
                if (!node || (!run.contains(node) && node !== field)) return node && { node, offset };
                const mark = doc.createTextNode('');
                at(node, offset).insertNode(mark);
                return { node: mark, offset: 0 };
            };
            const one = selection?.isCollapsed ?? true;
            const caret = selection && held(selection.focusNode, selection.focusOffset);
            const anchor = one ? null : held(selection!.anchorNode, selection!.anchorOffset);
            // …and the end of the words, before the space that parts them from what follows.
            const last = doc.createTextNode('');
            run.append(last);
            const first = run.firstChild === provisional ? provisional.firstChild ?? last : run.firstChild;
            // Our two spans go and what they hold stays: a line break or a pill put in the middle is the person's.
            for (const span of [provisional, run]) if (span.isConnected) span.replaceWith(...span.childNodes);
            const end: Place = { node: last, offset: 0 };
            // One text again, with the one that follows when the caret is at its start: at a seam between two, Chromium
            // types on in the wrong one after a line break. Never with what was typed before them: Undo in Firefox
            // would take the words along. The caret is put back even where it was, or it goes on from a place read before.
            const follows = last.nextSibling;
            const stop = follows && one && caret?.node === follows && caret.offset === 0 ? follows.nextSibling : follows;
            const places = [caret, anchor].filter((place) => place !== null);
            joinTexts(first, stop, [...places, end]);
            const close = at(end.node, (end.node as Text).data.slice(0, end.offset).trimEnd().length);
            const [to, from] = places.map(rangeAt);
            if (to) {
                selection!.removeAllRanges();
                if (from) selection!.setBaseAndExtent(from.startContainer, from.startOffset, to.startContainer, to.startOffset);
                else selection!.collapse(to.startContainer, to.startOffset);
            }
            return close;
        },
    };
}
