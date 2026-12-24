// @vitest-environment jsdom
/**
 * A conversation's row, and the heading of its group, wear nothing of a menu: an app with a kit of
 * its own loads core's sheet alone, and a row that took its layout from the menu's came apart there,
 * its ⋯ fallen under its title. What it looks like is measured in a browser (`e2e/tests/kit-sheet.spec.ts`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../aparte-conversation-list.js';
import type { AparteConversationList } from '../aparte-conversation-list.js';
import { sheet } from '../../../__tests__/read-stylesheet.js';

const conversation = sheet('components/conversation.css').replace(/\/\*[\s\S]*?\*\//g, ' ');
const rule = (selector: string): string => [...conversation.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.split(',').some((s) => s.trim() === selector)).map((m) => m[2]).join(' ');

afterEach(() => { document.body.innerHTML = ''; });

describe('a conversation row', () => {
    it('wears its own classes, and none of a menu', () => {
        const list = document.body.appendChild(document.createElement('aparte-conversation-list')) as AparteConversationList;
        list.conversations = [{ id: 'a', title: 'One', updatedAt: Date.now() }, { id: 'b', title: 'Two', updatedAt: Date.now() }];
        expect(list.querySelectorAll('.aparte-conv-item')).toHaveLength(2);
        expect(list.querySelector('.aparte-conv-group__label')!.textContent).toBe('Today');
        // Its ⋯ and what it opens are the kit's: the row around them is not.
        for (const el of list.querySelectorAll('.aparte-conv-item, .aparte-conv-group__label')) expect(el.className).not.toContain('aparte-menu');
    });

    it('is laid out by its own sheet', () => {
        expect(rule('.aparte-conv-item')).toMatch(/display:\s*flex/);
        expect(rule('.aparte-conv-item')).toMatch(/align-items:\s*center/);
        expect(rule('.aparte-conv-group__label')).toMatch(/text-transform:\s*uppercase/);
    });

    it('is lifted under the pointer, and while it is pressed', () => {
        expect(rule('.aparte-conv-item:hover')).toMatch(/background:\s*var\(--aparte-conv-item-bg-hover\)/);
        expect(rule('.aparte-conv-item:active')).toMatch(/background:/);
    });
});
