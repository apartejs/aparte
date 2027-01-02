/** Markdown read as text: blocks, then what a line holds. No component here. */
import { showHidden } from '@aparte/core/logic';

/** Not a line that closes its own marks: `` ```npm i``` `` is code in a line. */
const FENCE = /^(\s*)(`{3,}(?!.*`)|~{3,})/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])(?:\s+(.*))?$/;

type Kind = 'item' | 'quote' | 'table' | 'text';
const kindOf = (line: string): Kind => (ITEM.test(line) ? 'item' : /^\s*>/.test(line) ? 'quote' : /^\s*\|/.test(line) ? 'table' : 'text');

/**
 * The blocks of a text, each as it was written: a paragraph, a list, a table, a quote, a code block.
 * What stands before the last one never changes while the text grows, so it is never drawn again.
 */
export function blocksOf(source: string): string[] {
    const blocks: string[] = [];
    let block: string[] = [];
    let kind: Kind = 'text';
    /** The fence that is open, and the space before it: a code block under a list item is written further in. */
    let fence: { mark: string; indent: string } | null = null;
    const close = (): void => {
        if (block.length) blocks.push(block.join('\n'));
        block = [];
    };
    const lines = source.split(/\r?\n/);
    for (const [i, line] of lines.entries()) {
        if (fence) {
            block.push(line.startsWith(fence.indent) ? line.slice(fence.indent.length) : line);
            const [, , mark = ''] = FENCE.exec(line) ?? [];
            if (mark.startsWith(fence.mark) && line.trim() === mark) {
                close();
                fence = null;
            }
            continue;
        }
        const [, indent = '', mark] = FENCE.exec(line) ?? [];
        if (mark) {
            close();
            fence = { mark, indent };
            block.push(line.slice(indent.length));
            continue;
        }
        if (line.trim() === '') {
            close();
            continue;
        }
        if (HEADING.test(line) || RULE.test(line)) {
            close();
            block.push(line);
            close();
            continue;
        }
        let next = kindOf(line);
        // A lone mark begins a list, and never cuts a paragraph.
        if (next === 'item' && !ITEM.exec(line)![3] && block.length && kind === 'text') next = 'text';
        // Under its item; or the number of the next one, still being written.
        const under = kind === 'item' && next === 'text' && (/^\s/.test(line) || (i === lines.length - 1 && /^\d+$/.test(line)));
        if (next !== kind && !under) close();
        if (!block.length) kind = next;
        block.push(line);
    }
    close();
    return blocks;
}

export type Block =
    | { readonly kind: 'code' | 'paragraph' | 'quote'; readonly text: string }
    | { readonly kind: 'heading'; readonly level: number; readonly text: string }
    | { readonly kind: 'rule' }
    | { readonly kind: 'list'; readonly items: readonly { readonly indent: number; readonly mark: string; readonly text: string }[] }
    | { readonly kind: 'table'; readonly heads: readonly string[]; readonly rows: readonly (readonly string[])[] };

const cells = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

/** One of the blocks {@link blocksOf} gave. */
export function readBlock(source: string): Block {
    const lines = source.split('\n');
    const first = lines[0]!;
    const [, , fence] = FENCE.exec(first) ?? [];
    if (fence) {
        const closed = lines.length > 1 && lines.at(-1)!.trim().startsWith(fence);
        return { kind: 'code', text: lines.slice(1, closed ? -1 : undefined).join('\n') };
    }
    const heading = HEADING.exec(first);
    if (heading) return { kind: 'heading', level: heading[1]!.length, text: heading[2]!.trim().replace(/\s#+$/, '') };
    if (RULE.test(first)) return { kind: 'rule' };
    if (first.includes('|') && lines.length > 1 && /^[\s|:-]*$/.test(lines[1]!) && lines[1]!.includes('-')) return { kind: 'table', heads: cells(first), rows: lines.slice(2).map(cells) };
    if (ITEM.test(first)) {
        const items: { indent: number; mark: string; text: string }[] = [];
        for (const line of lines) {
            const [, indent = '', mark, text = ''] = ITEM.exec(line) ?? [];
            if (mark) items.push({ indent: indent.length, mark: /\d/.test(mark) ? mark : '•', text });
            else items.at(-1)!.text += `\n${line.trim()}`;
        }
        return { kind: 'list', items };
    }
    if (kindOf(first) === 'quote') return { kind: 'quote', text: lines.map((line) => line.replace(/^\s*>\s?/, '')).join('\n') };
    return { kind: 'paragraph', text: lines.map((line) => line.trim()).join('\n') };
}

export type Span = string | { readonly kind: 'bold' | 'italic'; readonly of: readonly Span[] } | { readonly kind: 'code'; readonly text: string } | { readonly kind: 'link'; readonly url: string; readonly of: readonly Span[] };

/** Where something may begin: code, bold or italic, a link or an image, an address on its own. */
const MARK = /`+|\*+|!?\[|https?:\/\//g;
const TARGET = /\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/y;
const ADDRESS = /https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"*_`]/y;
/** More slashes than two are read as two. */
const SCHEME = /^(https?:[/\\]*|mailto:)/i;
/** Deeper than this, what is written stays as it is. */
const DEEPEST = 4;

/** The rule the web chat applies to a model's links: the web and e-mail, nothing that opens another app. */
export const isSafeLink = (url: string): boolean => /^(https?:\/\/|mailto:)/i.test(url);

const isSpace = (char: string | undefined): boolean => char === undefined || /\s/.test(char);

/**
 * What a line holds. A mark that is not closed yet stays as it is written.
 *
 * One pass: a closing mark that was looked for up to the end and not found is not looked for again,
 * or a text full of open ones would be read once for each.
 */
export function spansOf(text: string, depth = 0): readonly Span[] {
    if (depth > DEEPEST) return [text];
    const spans: Span[] = [];
    const missing = new Set<string>();
    /** The first `mark` from `at` that `closes`, or -1. */
    const find = (mark: string, at: number, closes: (i: number) => boolean): number => {
        if (missing.has(mark)) return -1;
        for (let i = text.indexOf(mark, at); i >= 0; i = text.indexOf(mark, i + 1)) if (closes(i)) return i;
        missing.add(mark);
        return -1;
    };
    /** What begins at `at`, and where it ends. */
    const read = (at: number, mark: string): { spans: readonly Span[]; end: number } | null => {
        const inside = at + mark.length;
        if (mark.startsWith('`')) {
            const end = find(mark, inside, (i) => text[i - 1] !== '`' && text[i + mark.length] !== '`');
            return end < 0 ? null : { spans: [{ kind: 'code', text: text.slice(inside, end) }], end: end + mark.length };
        }
        if (mark.startsWith('*')) {
            const bold = mark.length > 1;
            const from = at + (bold ? 2 : 1);
            if (isSpace(text[from])) return null;
            const end = bold
                ? find('**', from + 1, (i) => !isSpace(text[i - 1]) && text[i + 2] !== '*')
                : find('*', from + 1, (i) => !isSpace(text[i - 1]) && text[i - 1] !== '*' && text[i + 1] !== '*');
            return end < 0 ? null : { spans: [{ kind: bold ? 'bold' : 'italic', of: spansOf(text.slice(from, end), depth + 1) }], end: end + (bold ? 2 : 1) };
        }
        if (mark.endsWith('[')) {
            const close = find(']', inside + 1, () => true);
            TARGET.lastIndex = close + 1;
            const target = close < 0 ? null : TARGET.exec(text);
            if (!target) return null;
            const label = spansOf(text.slice(inside, close), depth + 1);
            return { spans: isSafeLink(target[1]!) ? [{ kind: 'link', url: target[1]!, of: label }] : label, end: TARGET.lastIndex };
        }
        ADDRESS.lastIndex = at;
        const address = ADDRESS.exec(text)?.[0];
        return address ? { spans: [{ kind: 'link', url: address, of: [address] }], end: at + address.length } : null;
    };
    let said = 0;
    MARK.lastIndex = 0;
    for (let found = MARK.exec(text); found; found = MARK.exec(text)) {
        const next = MARK.lastIndex;
        const got = read(found.index, found[0]);
        MARK.lastIndex = got?.end ?? next;
        if (!got) continue;
        if (found.index > said) spans.push(text.slice(said, found.index));
        spans.push(...got.spans);
        said = got.end;
    }
    if (said < text.length) spans.push(text.slice(said));
    return spans;
}

const words = (spans: readonly Span[]): string =>
    spans.map((span) => (typeof span === 'string' ? span : 'of' in span ? words(span.of) : span.text)).join('');

/**
 * Where a link goes, to write after its words: a phone shows no address under a finger, and the words are the model's.
 * The site alone, or the address of an e-mail. `null` when the words are the address already.
 */
export function placeOf({ url, of }: Extract<Span, { kind: 'link' }>): string | null {
    const bare = (address: string): string => address.replace(SCHEME, '').replace(/\/$/, '').toLowerCase();
    // What precedes an `@` is a name to log in with, and a browser reads a backslash as `/`. No `URL`: a phone's knows little.
    const site = url.replace(SCHEME, '').split(/[/\\?#]/)[0]!, place = /^mailto:/i.test(url) ? site : site.split('@').pop()!;
    // All of it, when it names no place. The words are the address only if it starts with where it goes.
    return bare(words(of)) === bare(url) && site === place ? null : showHidden(place || url);
}

/** The text a voice reads: no marks, and no more than somebody would listen to. */
export const spoken = (text: string): string =>
    words(spansOf(text.slice(0, 2000))).replace(/[*#`>|~]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 400);
