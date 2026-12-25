/**
 * A file the model made wears the parts of the chat: the tile of an attached file, the table of a
 * reply, the error of the theme. Only a document the model WROTE keeps a paper of its own
 * (`paper-does-not-borrow-the-theme.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import sheet from '../artifact.css?raw';

const css = sheet.replace(/\/\*[^]*?\*\//g, '');
/** The declarations of the last block whose selector list holds this selector alone, or the first that holds it at all. */
const block = (selector: string): string => {
    const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').map((one) => one.trim()).includes(selector));
    return (found.filter((m) => m[1]!.trim() === selector).at(-1) ?? found[0])?.[2] ?? '';
};
const LITERAL = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsl|gradient/i;

describe('a file the model made', () => {
    it('no file badge keeps a colour of its own', () => {
        const badges = [...css.matchAll(/--aparte-art-file-icon-(?:bg|color)[\w-]*:\s*([^;]+);/g)].map((m) => m[1]!);
        expect(badges.length).toBeGreaterThan(2);
        expect(badges.filter((value) => LITERAL.test(value))).toEqual([]);
        expect(block('.aparte-art-file__icon')).toMatch(/background:\s*var\(--aparte-art-file-icon-bg\)/);
    });

    it('a sheet we extracted reads the theme', () => {
        const own = block('.aparte-segment-artifact-file');
        for (const name of ['bg', 'text', 'text-muted', 'head-text', 'border']) {
            const value = new RegExp(`--aparte-art-paper-${name}:\\s*([^;]+);`).exec(own)?.[1] ?? '';
            expect(value, name).toMatch(/^(transparent|var\(--aparte-(text|text-muted|border)\))$/);
        }
        // And one that brings its own inks keeps a sheet under them, which the night dims.
        expect(css).toMatch(/preview-pane:has\(\[style\*='color'\]\) \{[^}]*--aparte-art-paper-bg:\s*var\(--aparte-paper\)/);
    });

    it('our own error reads the theme', () => {
        for (const part of ['.aparte-art-file__error', '.aparte-art-file__error-msg', '.aparte-art-file__error-hint', '.aparte-segment-artifact-file[data-state="error"] .aparte-art-file__icon']) {
            expect(block(part), part).not.toBe('');
            expect(LITERAL.test(block(part)), part).toBe(false);
        }
        expect(/--aparte-art-file-error-msg-bg:\s*([^;]+);/.exec(css)?.[1]).toBe('var(--aparte-tint)');
    });
});
