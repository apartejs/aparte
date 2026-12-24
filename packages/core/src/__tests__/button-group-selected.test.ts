// @vitest-environment jsdom
/**
 * #53 — a selected segment of a button group reads as selected AT REST.
 *
 * Measured on a `Chat | Aperçu` group (outline fill, dark theme): the toggled rule
 * painted `--aparte-btn-bg-toggled` (surface-2), which on dark is a hair away from
 * surface-1 — so a pressed outline segment showed as an outline with nothing in it,
 * and the HOVER (a 22 % wash of the intent) was stronger than the selected state.
 * Selection read only under the pointer. The rules below say what "selected" is: at
 * least as strong as hover on every fill, and in a group, raised out of a hollow track, as
 * the segmented control and the segmented tabs are: one gesture, one drawing.
 */
import { describe, it, expect } from 'vitest';
import { readAparteStylesheet } from './read-stylesheet.js';

const css = readAparteStylesheet().replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector: RegExp): string => css.match(new RegExp(selector.source + String.raw`\s*\{([^}]*)\}`, selector.flags))?.[1] ?? '';

describe('#53 — the selected segment of a button group', () => {
    const CHOSEN = String.raw`\.aparte-btn-group > \.aparte-btn:is\(\[aria-pressed='true'\], \[aria-selected='true'\], \[aria-current\]:not\(\[aria-current='false'\]\)\)`;
    it('is raised out of the track — pressed, selected (a tab) or current', () => {
        const body = rule(new RegExp(CHOSEN));
        expect(body, 'the group has a selected state of its own').not.toBe('');
        expect(body).toMatch(/background:\s*var\(--aparte-raised\)/);
        expect(body).toMatch(/color:\s*var\(--aparte-text\)/);
        const track = rule(/\.aparte-btn-group:has\(> :is\(\[aria-pressed='true'\], \[aria-selected='true'\], \[aria-current\]:not\(\[aria-current='false'\]\)\)\)/);
        expect(track, 'and the track is a hollow').toMatch(/background:\s*var\(--aparte-tint-strong\)/);
    });

    it('is drawn as the segmented control draws its own', () => {
        const segment = rule(/\.aparte-segmented__item:has\(input:checked\),\s*\.aparte-segmented__item\[aria-pressed='true'\]/);
        const tab = rule(/\.aparte-tabs--segmented \.aparte-tabs__tab\[aria-selected='true'\]/);
        for (const body of [segment, tab, rule(new RegExp(CHOSEN))]) {
            expect(body).toMatch(/background:\s*var\(--aparte-raised\)/);
            expect(body).toMatch(/box-shadow:\s*var\(--aparte-shadow-rest\)/);
        }
    });

    it('stays raised under the pointer — hover must not be the state that reveals it', () => {
        expect(rule(new RegExp(`${CHOSEN}:hover:not\\(:disabled\\)`))).toMatch(/background:\s*var\(--aparte-raised\)/);
    });

    it('outside a group, a toggled outline or soft button is washed deeper than its hover (30 % against 22 %)', () => {
        const body = rule(/\.aparte-btn--outline\[aria-pressed='true'\],\s*\.aparte-btn--soft\[aria-pressed='true'\],\s*\.aparte-btn--outline\[aria-selected='true'\],\s*\.aparte-btn--soft\[aria-selected='true'\],\s*\.aparte-btn:is\(\.aparte-btn--outline, \.aparte-btn--soft\)\[aria-current\]:not\(\[aria-current='false'\]\)/);
        expect(body).toMatch(/color-mix\(in srgb, var\(--aparte-btn-intent\) 30%, transparent\)/);
    });

    it('the generic toggled rule also answers aria-selected and aria-current, so a tablist and the link of the open page need no extra class', () => {
        const body = rule(/\.aparte-btn\[aria-expanded='true'\],\s*\.aparte-btn\[aria-pressed='true'\],\s*\.aparte-btn\[aria-selected='true'\],\s*\.aparte-btn\[aria-current\]:not\(\[aria-current='false'\]\)/);
        expect(body).toMatch(/background:\s*var\(--aparte-btn-bg-toggled\)/);
    });
});
