import { afterEach, describe, expect, it, vi } from 'vitest';
import '@aparte/core';
import type { AparteComposer, AparteComposerInput } from '@aparte/core';
import { needsSpace } from '../spacing.js';
import { openInsertion, type Insertion } from '../insertion.js';

let composer: AparteComposer;
let input: AparteComposerInput;
let editor: HTMLElement;

function mount(draft = ''): void {
    document.body.innerHTML = `
        <aparte-composer><div class="aparte-composer-shell"><div class="aparte-composer-row">
            <aparte-composer-input></aparte-composer-input>
        </div></div></aparte-composer><button id="elsewhere">x</button>`;
    composer = document.querySelector('aparte-composer')!;
    input = document.querySelector('aparte-composer-input')!;
    editor = input.querySelector('.aparte-ci-editor')!;
    // jsdom does not focus a contenteditable without a tabindex; core gives it one.
    if (draft) composer.setValue(draft);
}

function caretAt(offset: number): void {
    editor.focus();
    const text = editor.firstChild!;
    document.getSelection()!.collapse(text, offset);
}

const all = (run: Insertion, text: string): void => run.write(text, text.length);

afterEach(() => { document.body.innerHTML = ''; });

describe('words written in the field', () => {
    it('go at the end of a draft nobody is in, with the space between', () => {
        mount('Reply to Claire:');
        document.getElementById('elsewhere')!.focus();
        const run = openInsertion(editor, null);
        run.write('we can meet on', 6);
        expect(composer.value).toBe('Reply to Claire: we can meet on');
        run.write('we can meet on Thursday', 23);
        run.close();
        expect(composer.value).toBe('Reply to Claire: we can meet on Thursday');
        expect(editor.querySelector('span')).toBeNull();
    });

    it('go at the caret, between two words', () => {
        mount('see you at the office');
        caretAt('see you'.length);
        const run = openInsertion(editor, null);
        all(run, 'on Thursday');
        run.close();
        expect(composer.value).toBe('see you on Thursday at the office');
    });

    it('leave the caret after the words, so typing goes on from there', () => {
        mount('ab');
        caretAt(1);
        const run = openInsertion(editor, null);
        all(run, 'x');
        run.close();
        const at = document.getSelection()!;
        const before = document.createRange();
        before.setStart(editor, 0);
        before.setEnd(at.focusNode!, at.focusOffset);
        expect(before.toString().trimEnd()).toBe('a x');
    });

    it('set the caret once they are there: Safari takes one set after an empty run back before it', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const seen: string[] = [];
        const collapse = vi.spyOn(Selection.prototype, 'collapse').mockImplementation(() => { seen.push(editor.textContent!); });
        openInsertion(editor, null).write('see you', 0);
        collapse.mockRestore();
        expect(seen).toEqual(['see you']);
    });

    it('keep the caret at their end while they grow, wherever in them the browser put it', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const run = openInsertion(editor, null);
        run.write('see', 0);
        // Where Safari has it: at the end of the last word, inside the run.
        const last = editor.querySelector('.aparte-dictation-provisional')!.firstChild!;
        document.getSelection()!.collapse(last, 3);
        run.write('see you soon', 4);
        const at = document.getSelection()!, before = document.createRange();
        before.setStart(editor, 0);
        before.setEnd(at.focusNode!, at.focusOffset);
        expect(before.toString()).toBe('see you soon');
    });

    it('leave a caret the person took to their beginning there, whatever more is heard', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const run = openInsertion(editor, null);
        run.write('we can', 0);
        const before = (): string => {
            const at = document.getSelection()!, range = document.createRange();
            range.setStart(editor, 0);
            range.setEnd(at.focusNode!, at.focusOffset);
            return range.toString();
        };
        document.getSelection()!.collapse(editor.querySelector('.aparte-dictation-provisional')!.firstChild, 0);
        run.write('we can meet', 11);
        expect(before()).toBe('');
        // And inside the words: as many letters before it as there were.
        document.getSelection()!.collapse(editor.querySelector('.aparte-dictation-run')!.firstChild, 6);
        run.write('we can meet on Thursday', 3);
        expect(before()).toBe('we can');
    });

    it('once closed, what was selected still is: a letter typed takes its place', () => {
        mount('Hello');
        caretAt(5);
        const run = openInsertion(editor, null);
        run.write('how are you', 7);
        const selection = document.getSelection()!;
        selection.setBaseAndExtent(editor, 0, editor, editor.childNodes.length);
        run.close();
        expect(selection.toString()).toBe('Hello how are you');
        const words = [...editor.childNodes].find((n) => n.textContent!.includes('how'))!;
        expect([...editor.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && !n.textContent)).toEqual([]);
        expect(words.textContent).toBe(' how are you');
    });

    it('settling, they keep what was selected in them', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const run = openInsertion(editor, null);
        run.write('we can meet', 0);
        const maybe = editor.querySelector('.aparte-dictation-provisional')!.firstChild!;
        const selection = document.getSelection()!;
        selection.setBaseAndExtent(maybe, 3, maybe, 11);
        run.write('we can meet', 11);
        expect(selection.toString()).toBe('can meet');
        run.write('we can meet Ann', 11);
        expect(selection.toString(), 'to their end, as it was').toBe('can meet Ann');
        run.close();
        expect(selection.toString()).toBe('can meet Ann');
    });

    it('leave no empty text behind them: Firefox draws a line for it', () => {
        mount('hey');
        caretAt(3);
        openInsertion(editor, null).write('there', 0);
        expect([...editor.childNodes].map((n) => n.textContent)).toEqual(['hey', ' there']);
    });

    it('leave a caret the person put in the middle of them where it is', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const run = openInsertion(editor, null);
        run.write('see you', 7);
        const said = editor.querySelector('.aparte-dictation-run')!.firstChild!;
        document.getSelection()!.collapse(said, 3);
        const moved = vi.spyOn(Selection.prototype, 'collapse');
        run.write('see you soon', 7);
        expect(moved).not.toHaveBeenCalled();
        moved.mockRestore();
    });

    it('are plain text once closed, and what was put in the middle of them stays what it is', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        const run = openInsertion(editor, null);
        run.write('one two', 4);
        // A line break pasted, and a pill set by a button of the app, between the two words.
        const said = editor.querySelector('.aparte-dictation-run')!.firstChild!;
        const pill = Object.assign(document.createElement('span'), { textContent: 'Anna' });
        pill.setAttribute('data-aparte-token', '@Anna');
        (said as Text).after(document.createElement('br'), pill);
        document.getSelection()!.collapse(pill.parentNode, 3);
        const end = run.close()!;
        expect(editor.querySelector('.aparte-dictation-run, .aparte-dictation-provisional')).toBeNull();
        expect(editor.querySelector('[data-aparte-token]')).toBe(pill);
        expect(editor.querySelectorAll('br')).toHaveLength(1);
        expect(editor.textContent).toBe('one Annatwo');
        const before = document.createRange(), at = document.getSelection()!;
        before.setStart(editor, 0);
        before.setEnd(at.focusNode!, at.focusOffset);
        expect(before.toString(), 'the caret is where it was').toBe('one Anna');
        before.setEnd(end.startContainer, end.startOffset);
        expect(before.toString(), 'and the next dictation goes after them').toBe('one Annatwo');
    });

    it('go beside a pill the caret is in, as Firefox has it: in it they would be shown and not sent', () => {
        mount();
        editor.focus();
        input.insertToken(Infinity, Infinity, { text: '@Anna', label: 'Anna' });
        const pill = editor.querySelector('[data-aparte-token]')!;
        while (editor.lastChild !== pill) editor.lastChild!.remove();
        const label = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT).nextNode()!;
        document.getSelection()!.collapse(label, 0);
        let run = openInsertion(editor, null);
        all(run, 'Hello');
        run.close();
        expect(composer.value).toBe('Hello @Anna');
        document.getSelection()!.collapse(label, 4);
        run = openInsertion(editor, null);
        all(run, 'thanks');
        run.close();
        expect(composer.value).toBe('Hello @Anna thanks');
    });

    it('mark what may still change, and only that', () => {
        mount();
        const run = openInsertion(editor, null);
        run.write('hello wor', 6);
        expect(editor.querySelector('.aparte-dictation-provisional')!.textContent).toBe('wor');
        run.write('hello world', 11);
        expect(editor.querySelector('.aparte-dictation-provisional')!.textContent).toBe('');
        expect(composer.value).toBe('hello world');
    });

    it('leave a caret the person has moved where it is', () => {
        mount('one two');
        caretAt('one two'.length);
        const run = openInsertion(editor, null);
        all(run, 'three');
        document.getSelection()!.collapse(editor.firstChild!, 3);
        all(run, 'three four');
        run.close();
        const at = document.getSelection()!;
        expect((at.focusNode as Text).data.slice(0, at.focusOffset)).toBe('one');
        expect(composer.value).toBe('one two three four');
    });

    it('leave the person typing where they are, when the words come late', () => {
        mount('Dear');
        caretAt('Dear'.length);
        const run = openInsertion(editor, null);
        // The words are on their way; the person goes on writing after the place they were started at.
        const text = editor.firstChild as Text;
        text.insertData('Dear'.length, ' typed');
        document.getSelection()!.collapse(text, 'Dear typed'.length);
        all(run, 'spoken');
        run.close();
        expect(input.getValue()).toBe('Dear spoken typed');
        const at = document.getSelection()!;
        const before = document.createRange();
        before.setStart(editor, 0);
        before.setEnd(at.focusNode!, at.focusOffset);
        expect(before.toString()).toBe('Dear spoken typed');
    });

    it('go to the end of the next draft, once the one they were started in is gone', () => {
        mount('first');
        document.getElementById('elsewhere')!.focus();
        const run = openInsertion(editor, null);
        composer.setValue('');
        run.renew();
        composer.setValue('next draft');
        all(run, 'spoken');
        run.close();
        expect(composer.value).toBe('next draft spoken');
    });

    it('never take the focus', () => {
        mount('draft');
        const elsewhere = document.getElementById('elsewhere')!;
        elsewhere.focus();
        const run = openInsertion(editor, null);
        all(run, 'words');
        run.close();
        expect(document.activeElement).toBe(elsewhere);
    });

    it('nor touch a caret left in a field nobody is in: a browser gives the focus with it', () => {
        mount();
        editor.focus();
        document.getSelection()!.collapse(editor, 0);
        editor.blur();
        const collapse = vi.spyOn(Selection.prototype, 'collapse');
        const run = openInsertion(editor, null);
        all(run, 'words');
        run.close();
        expect(collapse).not.toHaveBeenCalled();
        expect(composer.value).toBe('words');
        collapse.mockRestore();
    });

    it('three dictations in a row come out in the order they were said', () => {
        mount();
        document.getElementById('elsewhere')!.focus();
        let after: Range | null = null;
        for (const sentence of ['One.', 'Two.', 'Three.']) {
            const run = openInsertion(editor, after);
            all(run, sentence);
            after = run.close();
        }
        expect(composer.value).toBe('One. Two. Three.');
    });

    it('three dictations in a row in the middle of a draft too', () => {
        mount('before after');
        caretAt('before'.length);
        let after: Range | null = null;
        for (const [i, word] of ['one', 'two', 'three'].entries()) {
            // The person clicks the button between two: the field may lose the focus.
            if (i > 0) document.getElementById('elsewhere')!.focus();
            const run = openInsertion(editor, after);
            all(run, word);
            after = run.close();
        }
        expect(composer.value).toBe('before one two three after');
    });

    it('keep a pill of the draft, and what it stands for', () => {
        mount();
        input.insertToken(0, 0, { label: '@Claire', data: { id: 7 } });
        document.getElementById('elsewhere')!.focus();
        const run = openInsertion(editor, null);
        all(run, 'hello');
        run.close();
        expect(composer.value).toBe('@Claire hello');
        expect(input.getTokens()).toEqual([expect.objectContaining({ label: '@Claire', data: { id: 7 }, start: 0, end: 7 })]);
    });

    it('start a line without a space, after a line break', () => {
        mount();
        editor.append('first', document.createElement('br'));
        document.getElementById('elsewhere')!.focus();
        const run = openInsertion(editor, null);
        all(run, 'second');
        run.close();
        expect(composer.value).toBe('first\nsecond');
    });

    it('do not add spaces to a language written without', () => {
        mount('你好');
        document.getElementById('elsewhere')!.focus();
        const run = openInsertion(editor, null);
        all(run, '世界');
        run.close();
        expect(composer.value).toBe('你好世界');
    });

    it('a provisional result taken back to nothing leaves what was there, and later words still land', () => {
        mount();
        const run = openInsertion(editor, null);
        run.write('uh', 0);
        run.write('', 0);
        run.write('  ', 0);
        run.write('hello', 5);
        run.close();
        expect(composer.value).toBe('hello');
        expect(run.placed).toBe(true);
    });

    it('stop when the draft was replaced under them', () => {
        mount();
        const run = openInsertion(editor, null);
        all(run, 'hello');
        composer.setValue('');
        expect(run.alive).toBe(false);
        all(run, 'hello again');
        expect(composer.value).toBe('');
        expect(run.close()).toBeNull();
    });

    it('keep what was typed inside the provisional words, and the caret in it', () => {
        mount();
        editor.focus();
        const run = openInsertion(editor, null);
        run.write('hello wrld', 6);
        const text = editor.querySelector('.aparte-dictation-provisional')!.firstChild as Text;
        text.insertData(1, 'o');
        document.getSelection()!.collapse(text, 2);
        run.close();
        expect(input.getValue()).toBe('hello world');
        const at = document.getSelection()!;
        expect(at.focusNode!.nodeType).toBe(Node.TEXT_NODE);
        expect((at.focusNode as Text).data.slice(0, at.focusOffset)).toBe('hello wo');
    });

    it('tell their own writing from the person’s', () => {
        mount();
        const run = openInsertion(editor, null);
        const seen: boolean[] = [];
        composer.addEventListener('input', () => seen.push(run.writing));
        all(run, 'hello');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        expect(seen).toEqual([true, false]);
    });
});

describe('the space between two pieces', () => {
    it.each([
        ['word', 'word', true], ['word ', 'word', false], ['word', ' word', false], ['word', ', and', false],
        ['(', 'word', false], ['l’', 'homme', false], ['', 'word', false], ['世', '界', false], ['Hello.', 'World', true],
    ] as const)('%s|%s → %s', (before, after, expected) => {
        expect(needsSpace(before, after)).toBe(expected);
    });
});
