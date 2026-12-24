/**
 * A hovered conversation row paints its own fill.
 *
 * The row wears `aparte-menu__item`, and the recipe's hover rule
 * (`.aparte-menu__item:hover:not(:disabled):not([aria-disabled='true'])`, 0-4-0) beat the
 * row's (`.aparte-conv-item:hover`, 0-2-0): the row took the menu recipe's fill, which is
 * the sidebar's own ground, so hovering showed nothing (cold audit, 2026-09-05). The row's
 * rule now carries the same weight and comes later in the cascade.
 */
import { describe, it, expect } from 'vitest';
import { readAparteStylesheet, sheet } from '../../../__tests__/read-stylesheet.js';

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const conversation = strip(sheet('components/conversation.css'));
// Every sheet, in the order of the cascade.
const cascade = strip(readAparteStylesheet());

describe('the conversation row’s hover', () => {
    it('carries the menu recipe’s weight and comes after it in the cascade', () => {
        expect(conversation).toMatch(/\.aparte-conv-item:hover:not\(:disabled\):not\(\[aria-disabled='true'\]\)\s*\{[^}]*--aparte-conv-item-bg-hover/);
        const menuAt = cascade.indexOf('.aparte-menu__item:hover:not(');
        const rowsAt = cascade.indexOf('.aparte-conv-item:hover:not(');
        expect(menuAt).toBeGreaterThan(-1);
        expect(rowsAt).toBeGreaterThan(menuAt);
    });
});
