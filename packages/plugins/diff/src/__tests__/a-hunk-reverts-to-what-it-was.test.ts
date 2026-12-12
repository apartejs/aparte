/**
 * `revertHunk` undoes one hunk of a text: the lines it changed go back to what they were.
 *
 * The test is a round trip: every hunk of `diffTexts(before, after)`, undone from the last to the
 * first, gives `before` back exactly — with its line endings (`\r\n` stays `\r\n`) and its end
 * (a last line that gained or lost its newline gets back the one it had), with three lines of
 * context and with none (where a hunk of removed lines only has no new line at all).
 */
import { describe, it, expect } from 'vitest';
import { diffTexts, revertHunk } from '../compute.js';
import { parseUnifiedDiff } from '../parse.js';

const forty = (change: (n: number) => string | null) => `${Array.from({ length: 40 }, (_, i) => change(i + 1) ?? `line ${i + 1}`).join('\n')}\n`;

const PAIRS: Array<[string, string, string]> = [
    ['one line changed', 'a\nb\nc\n', 'a\nB\nc\n'],
    ['the first line changed', 'a\nb\nc\n', 'A\nb\nc\n'],
    ['the last line changed', 'a\nb\nc\n', 'a\nb\nC\n'],
    ['lines added at the start', 'a\nb\n', 'x\ny\na\nb\n'],
    ['lines added at the end', 'a\nb\n', 'a\nb\nx\ny\n'],
    ['lines removed in the middle', 'a\nb\nc\nd\ne\n', 'a\ne\n'],
    ['every line removed', 'a\nb\n', ''],
    ['an empty file filled in', '', 'x\n'],
    ['a line added without a newline at the end', 'a\nb\n', 'a\nb\nc'],
    ['a newline added to the last line', 'a\nb', 'a\nb\nc\n'],
    ['the last line losing its newline', 'a\nb\n', 'a\nb'],
    ['two hunks far apart', forty(() => null), forty((n) => (n === 5 ? 'five' : n === 30 ? 'thirty' : null))],
    ['Windows line endings', 'a\r\nb\r\nc\r\n', 'a\r\nB\r\nc\r\nd\r\n'],
];

function undoAll(after: string, hunks: ReturnType<typeof diffTexts>['hunks']): string | null {
    return [...hunks].reverse().reduce<string | null>((text, hunk) => (text === null ? null : revertHunk(text, hunk)), after);
}

describe('revertHunk', () => {
    it.each(PAIRS)('gives the text back: %s', (_name, before, after) => {
        expect(undoAll(after, diffTexts(before, after).hunks)).toBe(before);
    });

    it.each(PAIRS)('gives the text back with no context around the hunks: %s', (_name, before, after) => {
        expect(undoAll(after, diffTexts(before, after, { context: 0 }).hunks)).toBe(before);
    });

    it('undoes one hunk and leaves the others', () => {
        const before = forty(() => null);
        const after = forty((n) => (n === 5 ? 'five' : n === 30 ? 'thirty' : null));
        expect(revertHunk(after, diffTexts(before, after).hunks[1]!)).toBe(forty((n) => (n === 5 ? 'five' : null)));
    });

    // A hunk is put back only over the lines it drew. Anything else would write over lines the
    // reader never saw: the same hunk undone twice, or a diff left in the transcript of a file
    // edited again since.
    it('refuses a hunk the text no longer holds', () => {
        const before = 'a\nb\nc\nd\ne\nf\ng\n';
        const after = 'a\nX\nY\nb\nc\nd\ne\nf\ng\n';
        const [hunk] = diffTexts(before, after).hunks;
        const once = revertHunk(after, hunk!);
        expect(once).toBe(before);
        expect(revertHunk(once!, hunk!)).toBeNull();

        const edited = forty((n) => (n === 20 ? 'twenty' : null));
        const [earlier] = diffTexts(forty(() => null), edited).hunks;
        expect(revertHunk(`import x\nimport y\n${edited}`, earlier!)).toBeNull();
        expect(revertHunk('a\n', earlier!)).toBeNull();
    });

    it('reads a hunk by its lines, not by the counts of its header', () => {
        // The blank line of context the header counts was trimmed off the patch.
        const [trimmed] = parseUnifiedDiff('--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n a\n-b\n+B');
        expect(revertHunk('a\nB\n\nd\n', trimmed!.hunks[0]!)).toBe('a\nb\n\nd\n');
        // The header counts a third line the patch does not carry; the file's third line is `c`.
        const [short] = parseUnifiedDiff('--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n');
        expect(revertHunk('a\nB\nc\nd\n', short!.hunks[0]!)).toBeNull();
    });

    it('reads a hunk of a unified diff', () => {
        const [file] = parseUnifiedDiff('--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n\\ No newline at end of file\n');
        // The old side ended with a newline, the new one did not.
        expect(revertHunk('one\nTWO', file!.hunks[0]!)).toBe('one\ntwo\n');
    });
});
