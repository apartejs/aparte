/**
 * The chat follows the system color scheme by default (#cowork-1).
 *
 * Dark used to exist only behind `[data-aparte-theme="dark"]`: on a dark OS, an
 * aparté chat rendered LIGHT on the host's dark page — unreadable, with no error —
 * unless the host knew to set the attribute. Measured by a consumer building from
 * the docs alone.
 *
 * The contract these tests pin, in three states:
 *   - no attribute        → the system decides (`prefers-color-scheme`),
 *   - data-aparte-theme="dark"  → dark, whatever the OS (unchanged),
 *   - data-aparte-theme="light" → light, whatever the OS (NEW — without it, a host
 *     that wants light-always on a dark OS has no lever at all).
 *
 * jsdom applies no media queries, so the testable surface is the stylesheet itself —
 * the same pattern as the other theme tests. The byte-parity of the two dark blocks
 * and the value-parity of the light block are held by `check:derived-vars` (a guard,
 * because the failure mode is DRIFT between duplicates, which one green run cannot
 * prove forever); here we pin that each piece EXISTS and carries `color-scheme`.
 */
import { describe, it, expect } from 'vitest';
import { sheet } from './read-stylesheet.js';

// Core's sheet of tokens comes first in it, and the palette is there: each selector below is
// matched where it is first written. The kit's own blocks are held by `check:derived-vars`.
const theme = sheet('theme.css');

/**
 * Each palette block names TWO anchors: the document selector and its `:host(...)`
 * twin. The light literals are declared on `:root, :host`, so a sheet adopted into a
 * shadow root put them ON THE HOST — where a local declaration beats the dark value
 * the host would otherwise inherit, and neither dark block could reach it (`:root`
 * does not match inside a shadow tree, and a bare `[data-aparte-theme="dark"]` does
 * not match the host element). Measured before the fix: a chat in a shadow root under
 * a dark page read `--aparte-bg: #f6f2ea`. Spelled out here rather than made optional,
 * so dropping a twin is a red test and not a silent light island.
 */
const DARK_ATTR = /:where\(\[data-aparte-theme="dark"\]\),\s*:host\(\[data-aparte-theme="dark"\]\)\s*\{([^}]*)\}/;
const DARK_MEDIA = /@media \(prefers-color-scheme: dark\)[^{]*\{\s*html:not\(\[data-aparte-theme\], \[data-aparte-skin\], \[data-aparte-palette\]\),\s*:where\(html:is\(\[data-aparte-skin\], \[data-aparte-palette\]\):not\(\[data-aparte-theme\]\)\),\s*:host\(:not\(\[data-aparte-theme\]\)\)\s*\{([^}]*)\}/;
const LIGHT_VETO = /:where\(\[data-aparte-theme="light"\]\),\s*:host\(\[data-aparte-theme="light"\]\)\s*\{([^}]*)\}/;

/** The declarations of one block, comments stripped, matched from a selector. */
function blockOf(selectorRe: RegExp): string {
    const m = theme.replace(/\/\*[\s\S]*?\*\//g, '').match(selectorRe);
    return m?.[1] ?? '';
}

describe('the theme follows the system by default', () => {
    it('a prefers-color-scheme: dark media block themes the un-attributed root', () => {
        expect(theme).toMatch(/@media \(prefers-color-scheme: dark\)/);
        // The attribute, when set, decides: light beats a dark OS, and dark is the
        // attribute block's alone, where a host's rebrand can win (#95).
        expect(theme).toMatch(/html:not\(\[data-aparte-theme\], \[data-aparte-skin\], \[data-aparte-palette\]\)/);
    });

    it("core's palette yields to a host's rule, whichever sheet loads last (#95)", () => {
        const css = theme.replace(/\/\*[\s\S]*?\*\//g, '');
        // Zero weight wherever the host owns the choice: the light literals and both
        // attribute blocks.
        expect(css).toMatch(/^:where\(:root\),\s*:host\s*\{/m);
        expect(css).toMatch(/^:where\(\[data-aparte-theme="dark"\]\),/m);
        expect(css).toMatch(/^:where\(\[data-aparte-theme="light"\]\),/m);
        // (0,1,1) for the OS: above a bare \`:root\`, so a light-only rebrand stays light on
        // a dark OS; below \`:root:not(...)\`, the guide's selector for a host's own dark.
        expect(css).toMatch(/^\s+html:not\(\[data-aparte-theme\], \[data-aparte-skin\], \[data-aparte-palette\]\),/m);
    });

    it('every palette block reaches a shadow host as well as the document root', () => {
        for (const [name, re] of [['dark attribute', DARK_ATTR], ['prefers-color-scheme copy', DARK_MEDIA], ['light veto', LIGHT_VETO]] as const) {
            expect(blockOf(re), `${name}: no \`:host(...)\` twin — a chat inside a shadow root keeps the light literals the \`:root, :host\` block put on its host`).not.toBe('');
        }
    });

    it('the media block moves the same masters the dark attribute moves', () => {
        // Full byte-parity is check:derived-vars' job; here, the anchor tokens that
        // make a theme readable must be in BOTH dark blocks.
        const attr = blockOf(DARK_ATTR);
        const media = blockOf(DARK_MEDIA);
        for (const token of ['--aparte-bg:', '--aparte-text:', '--aparte-surface-1:', '--aparte-primary:', '--aparte-ink-l:']) {
            expect(attr, `attribute block lost ${token}`).toContain(token);
            expect(media, `media block must move ${token} exactly like the attribute does`).toContain(token);
        }
    });

    it('data-aparte-theme="light" exists and re-declares what dark overrides', () => {
        const light = blockOf(LIGHT_VETO);
        expect(light, 'a light-forcing block must exist, or a subtree cannot go light under a dark OS').not.toBe('');
        for (const token of ['--aparte-bg:', '--aparte-text:', '--aparte-surface-1:', '--aparte-primary:']) {
            expect(light, `light block must reset ${token}`).toContain(token);
        }
    });

    it('the explicit gestures declare their color-scheme; the system path does not', () => {
        // `color-scheme` is not namespaced: declared by the MEDIA path on `:root`, a
        // library would flip the host page's native controls — invasive. It rides only
        // the host's explicit gestures, scoped to the subtree the host attributed.
        const attrDark = blockOf(DARK_ATTR);
        const light = blockOf(LIGHT_VETO);
        const media = blockOf(DARK_MEDIA);
        expect(attrDark).toMatch(/color-scheme:\s*dark/);
        expect(light).toMatch(/color-scheme:\s*light/);
        expect(media, 'the media path must NOT set color-scheme on the host root').not.toMatch(/color-scheme/);
    });
});
