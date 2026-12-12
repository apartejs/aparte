/**
 * An app puts actions at the head of each hunk — "Revert" or "Keep" — and hears which hunk a
 * reader acted on.
 *
 * Off until the app declares them (`hunkActions`): the element cannot revert anything itself, so
 * it offers nothing on its own. Declared, each hunk gets a head before its first line: the lines
 * it covers, then one button per action. A click fires `aparte-diff-hunk-action` with the action,
 * the file's path, the hunk's place in its file and the hunk as drawn, so the app acts on exactly
 * what the reader saw. The element does nothing more: the app changes the file and hands the new
 * change, and the focus goes to the same action of the hunk now in that place.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { diffTexts, revertHunk } from '../compute.js';
import { parseUnifiedDiff } from '../parse.js';
import type { AparteDiff } from '../aparte-diff.js';
import type { AparteDiffHunkAction, AparteDiffHunkActionEventDetail } from '../types.js';
import { click, FORTY, gutter, mount } from './harness.js';

afterEach(() => {
    document.body.replaceChildren();
    aparteGlobalConfig.reset();
});

const lines = (change: (n: number) => string | null) => `${Array.from({ length: 40 }, (_, i) => change(i + 1) ?? `const line${i + 1} = ${i + 1};`).join('\n')}\n`;
/** Forty lines, the fifth and the thirtieth changed: two hunks, lines 2–8 and 27–33. */
const TWO = {
    path: 'src/two.ts',
    before: lines(() => null),
    after: lines((n) => (n === 5 ? 'const line5 = 500;' : n === 30 ? 'const line30 = 3000;' : null)),
};
const ACTIONS: AparteDiffHunkAction[] = [{ id: 'revert', label: 'Revert' }, { id: 'keep', label: 'Keep' }];

function withActions(diff: Parameters<typeof mount>[0], actions = ACTIONS): AparteDiff {
    const el = mount(diff);
    el.hunkActions = actions;
    return el;
}

function heads(el: Element): HTMLElement[] {
    return [...el.querySelectorAll<HTMLElement>('.aparte-diff-hunk')];
}

/** A head as a reader meets it: the name of its group, and its buttons. */
function read(head: HTMLElement) {
    const labelledBy = head.getAttribute('aria-labelledby');
    return {
        role: head.getAttribute('role'),
        name: labelledBy ? document.getElementById(labelledBy)?.textContent : null,
        buttons: [...head.querySelectorAll('button')].map((b) => `${b.type}:${b.textContent}`),
    };
}

function button(el: Element, hunk: number, label: string): HTMLButtonElement {
    const found = [...heads(el)[hunk]!.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!found) throw new Error(`no ${label} on hunk ${hunk}`);
    return found;
}

function heard(target: EventTarget = document): Array<{ detail: AparteDiffHunkActionEventDetail; event: Event }> {
    const got: Array<{ detail: AparteDiffHunkActionEventDetail; event: Event }> = [];
    target.addEventListener('aparte-diff-hunk-action', (e) => got.push({ detail: (e as CustomEvent<AparteDiffHunkActionEventDetail>).detail, event: e }));
    return got;
}

describe('the actions on a hunk', () => {
    it('are not offered until the app declares one', () => {
        const el = mount(TWO);
        expect(heads(el)).toEqual([]);
        expect(el.querySelector('[role="group"]')).toBeNull();
        expect(el.hunkActions).toEqual([]);
    });

    it('sit at the head of each hunk, a group named by the lines it covers', () => {
        const el = withActions(TWO);
        expect(heads(el).map(read)).toEqual([
            { role: 'group', name: 'Lines 2–8', buttons: ['button:Revert', 'button:Keep'] },
            { role: 'group', name: 'Lines 27–33', buttons: ['button:Revert', 'button:Keep'] },
        ]);
        // Right before the hunk's first line, whatever is folded above it.
        const first = (head: HTMLElement) => head.nextElementSibling?.querySelector('.aparte-diff-line__num[data-side="new"]')?.textContent;
        expect(heads(el).map(first)).toEqual(['2', '27']);
        // Each button's name says which lines it acts on, so a list of the page's buttons, which
        // gives names only, tells the "Revert"s apart.
        const names = [...el.querySelectorAll('.aparte-diff-hunk__action')].map((b) => (b.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' '));
        expect(names).toEqual(['Revert Lines 2–8', 'Keep Lines 2–8', 'Revert Lines 27–33', 'Keep Lines 27–33']);
        // The words follow the page's language, whichever way it writes.
        expect(heads(el).map((h) => h.getAttribute('dir'))).toEqual(['auto', 'auto']);
    });

    it('name a hunk of removed lines only by those lines, and a one-line hunk by its line', () => {
        const gone = withActions({ path: 'gone.ts', before: 'a\nb\n', after: null });
        expect(heads(gone).map((h) => read(h).name)).toEqual(['Removed lines 1–2']);
        document.body.replaceChildren();
        const one = withActions({ path: 'one.ts', before: 'a\n', after: 'b\n' });
        expect(heads(one).map((h) => read(h).name)).toEqual(['Line 1']);
    });

    it('tell the app which action, which file and which hunk — the hunk as drawn', () => {
        const el = withActions(TWO);
        const got = heard();
        click(button(el, 1, 'Revert'));
        expect(got).toHaveLength(1);
        expect(got[0]!.detail).toEqual({ action: 'revert', path: 'src/two.ts', index: 1, hunk: diffTexts(TWO.before, TWO.after).hunks[1] });
        expect(got[0]!.event.bubbles).toBe(true);
        // Nothing for the element to undo: the app acts, and hands the new change.
        expect(got[0]!.event.cancelable).toBe(false);
        expect(heads(el)).toHaveLength(2);
    });

    it('carry the hunk of a unified diff as it was parsed', () => {
        const patch = '--- a/src/p.ts\n+++ b/src/p.ts\n@@ -1,2 +1,2 @@ export function p() {\n one\n-two\n+TWO\n@@ -10,1 +10,1 @@\n-ten\n+TEN\n';
        const el = withActions(patch, [{ id: 'keep', label: 'Keep' }]);
        const got = heard();
        click(button(el, 1, 'Keep'));
        expect(got.map((g) => g.detail)).toEqual([{ action: 'keep', path: 'src/p.ts', index: 1, hunk: parseUnifiedDiff(patch)[0]!.hunks[1] }]);
    });

    it('stay at the head of their hunk when the unchanged lines above it are shown', () => {
        const el = withActions(TWO);
        click(el.querySelectorAll<HTMLElement>('.aparte-diff-fold__show')[1]!);
        const head = heads(el)[1]!;
        expect(read(head).name).toBe('Lines 27–33');
        expect(head.previousElementSibling?.querySelector('.aparte-diff-line__num[data-side="new"]')?.textContent).toBe('26');
        expect(head.nextElementSibling?.querySelector('.aparte-diff-line__num[data-side="new"]')?.textContent).toBe('27');
    });

    it('follow the list the app hands: an empty one takes them off, an equal one draws nothing', () => {
        const el = withActions(TWO);
        const before = heads(el)[0];
        el.hunkActions = ACTIONS.map((a) => ({ ...a }));
        expect(heads(el)[0]).toBe(before);
        el.hunkActions = [{ id: 'revert', label: 'Undo' }];
        expect(heads(el).map((h) => read(h).buttons)).toEqual([['button:Undo'], ['button:Undo']]);
        el.hunkActions = [];
        expect(heads(el)).toEqual([]);
    });

    it('leave the focus on the same action of the hunk now in that place once the app hands the new change', () => {
        const el = withActions(TWO);
        el.addEventListener('aparte-diff-hunk-action', (e) => {
            const { hunk } = (e as CustomEvent<AparteDiffHunkActionEventDetail>).detail;
            // The app reverts the hunk in its file and hands the change again.
            const source = el.diff as typeof TWO;
            const kept = source.after.split('\n');
            kept.splice(hunk.newStart - 1, hunk.newCount, ...hunk.lines.filter((l) => l.kind !== 'add').map((l) => l.text));
            el.diff = { ...source, after: kept.join('\n') };
        });
        const revert = button(el, 0, 'Revert');
        revert.focus();
        click(revert);
        expect(heads(el).map((h) => read(h).name)).toEqual(['Lines 27–33']);
        expect(document.activeElement).toBe(button(el, 0, 'Revert'));
        click(button(el, 0, 'Revert'));
        expect(el.querySelector('.aparte-diff-empty')?.textContent).toBe('No changes');
        expect(document.activeElement).toBe(el.querySelector('.aparte-diff-file__toggle'));
    });

    it('keep what the reader did to the files the new change leaves as they were', () => {
        const THIRD = { path: 'src/third.ts', before: 'x\n', after: 'y\n' };
        const el = mount([TWO, FORTY, THIRD], { commentable: '' });
        el.hunkActions = ACTIONS;
        const file = (i: number) => el.querySelector<HTMLElement>(`.aparte-diff-file[data-file="${i}"]`)!;
        // The reader shows the lines folded above FORTY's change, starts a comment on its line 20,
        // and closes the third file.
        click(file(1).querySelector('.aparte-diff-fold__show')!);
        click(gutter(el, 'add', 20));
        const input = el.querySelector<HTMLTextAreaElement>('form.aparte-diff-form textarea')!;
        input.value = 'Why 2000?';
        click(file(2).querySelector('.aparte-diff-file__toggle')!);
        const shownRows = file(1).querySelectorAll('.aparte-diff-line').length;

        // A hunk of the first file is reverted: the app hands the list again, that file changed.
        el.diff = [{ ...TWO, after: revertHunk(TWO.after, diffTexts(TWO.before, TWO.after).hunks[0]!) }, FORTY, THIRD];

        expect(file(1).querySelectorAll('.aparte-diff-line')).toHaveLength(shownRows);
        const form = el.querySelector<HTMLFormElement>('form.aparte-diff-form');
        expect(form?.querySelector('textarea')?.value).toBe('Why 2000?');
        expect(form?.previousElementSibling).toBe(gutter(el, 'add', 20).closest('.aparte-diff-line'));
        expect(file(2).querySelector('.aparte-diff-file__lines')!.hasAttribute('hidden')).toBe(true);
    });

    it('put the focus on a file still there when the one acted on leaves the change', () => {
        const THIRD = { path: 'src/third.ts', before: 'x\n', after: 'y\n' };
        const el = withActions([TWO, THIRD]);
        heads(el)[2]!.querySelector('button')!.focus();
        // The app reverted the third file's only hunk, and the change no longer lists it: the
        // nearest action left is the last hunk's of the file before.
        el.diff = [TWO];
        expect(document.activeElement).toBe(button(el, 1, 'Revert'));
        // No file left at all: the element says so, and that is where the focus is.
        el.diff = [];
        expect(document.activeElement).toBe(el.querySelector('.aparte-diff-empty'));
    });

    it('keep the focus on the file acted on when a file before it leaves the change', () => {
        const THIRD = { path: 'src/third.ts', before: 'x\n', after: 'y\n' };
        const el = mount([TWO, FORTY, THIRD]);
        el.hunkActions = ACTIONS;
        const forty = el.querySelector<HTMLElement>('.aparte-diff-file[data-file="1"]')!;
        forty.querySelector<HTMLButtonElement>('.aparte-diff-hunk__action')!.focus();
        el.diff = [FORTY, THIRD];
        const now = el.querySelector<HTMLElement>('.aparte-diff-file[data-file="0"]')!;
        expect(now.dataset['path']).toBe(FORTY.path);
        expect(document.activeElement).toBe(now.querySelector('.aparte-diff-hunk__action'));
    });

    it('put the focus on the header of a closed file rather than on a hidden action', () => {
        const THIRD = { path: 'src/third.ts', before: 'x\n', after: 'y\n' };
        const el = withActions([TWO, THIRD]);
        const first = el.querySelector<HTMLElement>('.aparte-diff-file[data-file="0"]')!;
        click(first.querySelector('.aparte-diff-file__toggle')!);
        // The first file is closed; the reader acts on the second, which then leaves the change.
        el.querySelector<HTMLButtonElement>('.aparte-diff-file[data-path="src/third.ts"] .aparte-diff-hunk__action')!.focus();
        el.diff = [TWO];
        expect(document.activeElement).toBe(el.querySelector('.aparte-diff-file__toggle'));
    });
});
