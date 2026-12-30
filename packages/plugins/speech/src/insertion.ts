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

function endOf(editor: HTMLElement): Range {
    const range = editor.ownerDocument.createRange();
    range.selectNodeContents(editor);
    const last = editor.lastChild;
    // A browser keeps a last `<br>` of its own after a line break: words go before it, on the line it opens.
    if (last?.nodeName === 'BR' && last.previousSibling?.nodeName === 'BR') range.setEndBefore(last);
    range.collapse(false);
    return range;
}

/**
 * The caret, when the person is in the field. One left behind in a field nobody is in is not
 * touched: moving it gives the field the focus, and on a phone that opens the keyboard.
 */
function caretIn(editor: HTMLElement): Selection | null {
    const root = editor.getRootNode() as Document | ShadowRoot;
    const selection = editor.ownerDocument.getSelection();
    return root.activeElement === editor && selection?.rangeCount && editor.contains(selection.focusNode) ? selection : null;
}

/**
 * Where the words go: at the caret of a field in use, else after the last dictation, else at
 * the end. The second is what keeps three sentences said one after the other in order on a
 * phone, where the field never has the focus.
 */
function placeIn(editor: HTMLElement, after: Range | null): Range {
    const selection = caretIn(editor);
    if (selection) {
        const range = selection.getRangeAt(0).cloneRange();
        range.collapse(false);
        return range;
    }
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

    const place = (first: string): void => {
        const at = stale || !editor.contains(range.startContainer) ? placeIn(editor, null) : range;
        // The caret goes on after the words only from the very place they are written at. A person
        // who has typed on since keeps the caret in what they are typing.
        const selection = caretIn(editor);
        const caret = Boolean(selection?.isCollapsed && selection.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, at) === 0);
        const before = touching(at, 'before');
        next = touching(at, 'after');
        lead = needsSpace(before, first) ? ' ' : '';
        at.insertNode(run);
        placed = true;
        if (!caret) return;
        const here = doc.createRange();
        here.setStartAfter(run);
        selection!.collapse(here.startContainer, here.startOffset);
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
            if (!placed) place(said);
            const trail = needsSpace(said, next) ? ' ' : '';
            settledText.data = lead + said.slice(0, sure);
            provisionalText.data = said.slice(sure) + trail;
            writing = true;
            // What the browser says after an edit of its own: core reads the field again from it.
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            writing = false;
        },
        close() {
            if (!placed) return null;
            if (!run.isConnected) return null;
            const text = doc.createTextNode(run.textContent ?? '');
            // Taking a node out pulls a caret inside it, or just after it, to where it began.
            const selection = caretIn(editor);
            const at = selection?.isCollapsed ? selection.focusNode : null;
            let offset: number | null = null;
            if (at && run.contains(at)) {
                const upTo = doc.createRange();
                upTo.setStart(run, 0);
                upTo.setEnd(at, selection!.focusOffset);
                offset = upTo.toString().length;
            } else if (at && at === run.parentNode && at.childNodes[selection!.focusOffset - 1] === run) {
                offset = text.data.length;
            }
            run.replaceWith(text);
            if (offset !== null) selection!.collapse(text, offset);
            const end = doc.createRange();
            end.setStart(text, text.data.trimEnd().length);
            return end;
        },
    };
}
