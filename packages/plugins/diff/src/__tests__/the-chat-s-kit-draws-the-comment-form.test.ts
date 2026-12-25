/**
 * The field a comment is written in, and its two buttons, are drawn by the chat's kit: the
 * browser's elements, aparté's own look, or an app's library. Whoever draws them, the form follows
 * the lines a reader picks without losing a word, a key that belongs to a word being composed is
 * left to it, and what was asked for is given back when the form goes.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig, type AparteKit } from '@aparte/core';
import { libraryKit, mounts } from '../../../../core/src/__tests__/library-kit.js';
import { byName, nothingLeft, write } from '../../../../core/src/__tests__/role-hooks.js';
import { mountedRoles } from '../../../../core/src/kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import type { AparteDiff } from '../aparte-diff.js';
import { click, commentForm, flush, gutter, key, mount } from './harness.js';

const EDIT = { path: 'src/parse.ts', before: 'one\ntwo\nthree\nfour\nfive\n', after: 'one\nTWO\nthree\nfour\nFIVE\nsix\n' };
const KITS: Record<string, () => AparteKit | null> = { 'the browser\'s elements': () => null, 'aparté\'s look': () => aparteKit, 'a library': () => libraryKit() };

afterEach(() => {
    document.body.replaceChildren();
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
    for (const role of Object.keys(mounts)) delete mounts[role];
});

describe.each(Object.entries(KITS))('a comment drawn by %s', (_name, kit) => {
    beforeEach(() => aparteGlobalConfig.setKit(kit()));
    const written = (el: HTMLElement): string[] => {
        const got: string[] = [];
        el.addEventListener('aparte-diff-comment', (e) => got.push(`${e.detail.startLine}-${e.detail.endLine} ${e.detail.text}`));
        return got;
    };

    it('follows a selection stretched under it, its words and the focus with it', () => {
        const el = mount(EDIT, { commentable: '' });
        const got = written(el);
        click(gutter(el, 'context', 3));
        const { input } = commentForm(el)!;
        expect(input).toBe(document.activeElement);
        write(input, 'half written');
        click(gutter(el, 'add', 6), { shiftKey: true });
        expect(commentForm(el)!.label).toBe('Comment on lines 3–6');
        expect(commentForm(el)!.under).toBe(gutter(el, 'add', 6).closest('.aparte-diff-line'));
        expect(commentForm(el)!.input).toBe(input);
        expect(input.value).toBe('half written');
        expect(document.activeElement).toBe(input);
        commentForm(el)!.submit.click();
        expect(got).toEqual(['3-6 half written']);
    });

    it('sends nothing while nothing is written, from the button nor from the keyboard', () => {
        const el = mount(EDIT, { commentable: '' });
        const got = written(el);
        click(gutter(el, 'add', 2));
        const f = commentForm(el)!;
        write(f.input, '   ');
        f.submit.click();
        key(f.input, 'Enter', { ctrlKey: true });
        expect(got).toEqual([]);
        expect(f.box.isConnected).toBe(true);
        write(f.input, 'Why?');
        // Enter alone writes a line.
        expect(key(f.input, 'Enter').defaultPrevented).toBe(false);
        expect(got).toEqual([]);
        key(f.input, 'Enter', { metaKey: true });
        expect(got).toEqual(['2-2 Why?']);
        expect(document.activeElement).toBe(gutter(el, 'add', 2));
    });

    it('leaves the keys of a word being composed to the composition', () => {
        const el = mount(EDIT, { commentable: '' });
        const got = written(el);
        click(gutter(el, 'add', 2));
        const { input, box } = commentForm(el)!;
        input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        write(input, 'かいぎ');
        for (const name of ['Escape', 'Enter']) key(input, name, { isComposing: true, ctrlKey: name === 'Enter' });
        expect(got).toEqual([]);
        expect(box.isConnected).toBe(true);
        expect(input.value).toBe('かいぎ');
    });

    it('closes on Escape from its field and from its buttons, and keeps the key from what is around', () => {
        const el = mount(EDIT, { commentable: '' });
        let around = 0;
        document.body.addEventListener('keydown', (e) => { if (e.key === 'Escape') around++; }, { once: false });
        for (const at of ['input', 'cancel'] as const) {
            click(gutter(el, 'add', 2));
            const from = commentForm(el)![at];
            from.focus();
            key(from, 'Escape');
            expect(commentForm(el), at).toBeNull();
            expect(document.activeElement, at).toBe(gutter(el, 'add', 2));
        }
        expect(around).toBe(0);
    });

    it('gives back what it asked for each time it goes', async () => {
        const el = mount(EDIT, { commentable: '' });
        const before = mountedRoles().live;
        for (const goes of [() => commentForm(el)!.cancel.click(), () => { write(commentForm(el)!.input, 'Sent'); commentForm(el)!.submit.click(); }, () => { el.commentable = false; }]) {
            el.commentable = true;
            click(gutter(el, 'add', 2));
            expect(mountedRoles().live).toBe(before + 3);
            goes();
            expect(commentForm(el)).toBeNull();
            nothingLeft();
            expect(mountedRoles().live).toBe(before);
        }
        el.commentable = true;
        click(gutter(el, 'add', 2));
        el.remove();
        await flush();
        expect(mountedRoles().live).toBe(before);
    });

    it.each([
        ['another change is shown', (el: AparteDiff) => { el.diff = { path: 'src/other.ts', before: 'a\n', after: 'b\n' }; }],
        ['the lines picked are no longer in it', (el: AparteDiff) => { const change = el.diff as { before: string; after: string }; change.before = 'a\n'; change.after = 'b\n'; el.diff = change as never; }],
        ['nobody comments any more', (el: AparteDiff) => { el.commentable = false; }],
    ])('leaves the focus on the file, and not on the page, when %s', (_when, goes) => {
        const el = mount({ ...EDIT }, { commentable: '' });
        click(gutter(el, 'add', 2));
        expect(document.activeElement).toBe(commentForm(el)!.input);
        goes(el);
        expect(commentForm(el)).toBeNull();
        expect(document.activeElement).toBe(el.querySelector('.aparte-diff-file__toggle'));
    });

    it('keeps the draft of a comment put aside, and of an element moved in the page', async () => {
        const el = mount(EDIT, { commentable: '' });
        click(gutter(el, 'add', 2));
        write(commentForm(el)!.input, 'draft');
        commentForm(el)!.cancel.click();
        click(gutter(el, 'context', 4));
        expect(commentForm(el)!.input.value).toBe('draft');
        document.body.append(document.createElement('hr'), el);
        await flush();
        expect(commentForm(el)!.input.value).toBe('draft');
        expect(commentForm(el)!.label).toBe('Comment on line 4');
        nothingLeft();
    });

    it('is told again when the language changes, and not made again', () => {
        const el = mount(EDIT, { commentable: '' });
        click(gutter(el, 'add', 2));
        const { input, box } = commentForm(el)!;
        const made = { ...mounts };
        write(input, 'half written');
        aparteGlobalConfig.extendLocale({ tag: 'fr' });
        expect(commentForm(el)!.input).toBe(input);
        expect(commentForm(el)!.label).toBe('Commenter la ligne 2');
        expect(byName(box, 'button', 'Annuler')).toBeTruthy();
        expect(mounts).toEqual(made);
        expect(document.activeElement).toBe(input);
    });
});

describe('a comment in aparté\'s look', () => {
    it('is a field and two buttons as they always were', () => {
        aparteGlobalConfig.setKit(aparteKit);
        const el = mount(EDIT, { commentable: '' });
        click(gutter(el, 'add', 2));
        const { input, submit, cancel, box } = commentForm(el)!;
        expect([...input.classList]).toEqual(expect.arrayContaining(['aparte-field', 'aparte-field--sm', 'aparte-field--textarea']));
        expect([...submit.classList]).toEqual(expect.arrayContaining(['aparte-btn', 'aparte-btn--primary', 'aparte-btn--solid', 'aparte-btn--sm']));
        expect([...cancel.classList]).toEqual(expect.arrayContaining(['aparte-btn', 'aparte-btn--ghost', 'aparte-btn--sm']));
        // An app's stylesheet still finds the three places by their class.
        for (const [name, part] of [['input', input], ['submit', submit], ['cancel', cancel]] as const) expect(box.querySelector(`.aparte-diff-form__${name}`)!.contains(part), name).toBe(true);
    });

    it('is drawn by a kit set later, with what was written', () => {
        aparteGlobalConfig.setKit(aparteKit);
        const el = mount(EDIT, { commentable: '' });
        click(gutter(el, 'add', 2));
        write(commentForm(el)!.input, 'draft');
        aparteGlobalConfig.setKit(libraryKit());
        expect(commentForm(el)!.submit.tagName).toBe('DIV');
        expect(commentForm(el)!.input.value).toBe('draft');
        expect(document.activeElement).toBe(commentForm(el)!.input);
        nothingLeft();
    });
});
