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
