// @vitest-environment jsdom
/**
 * The artifact card's tabs keep the promise the role makes.
 *
 * It announced `role="tablist"` with `role="tab"` buttons and shipped none of the
 * pattern's obligations: no `aria-controls`, no `role="tabpanel"`, no ids to point at,
 * and no arrow keys — two ordinary buttons wearing a role that tells a screen-reader user
 * to expect a relationship and a keyboard model that were not there. A role that lies is
 * worse than no role: the plain buttons at least behaved as announced.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AparteConfig, runWithConfig } from '@aparte/core';
import { artifactRenderer } from '../card.js';
import type { ArtifactSegment as AparteArtifactSegment } from '../segment.js';
import { byName } from '../../../../core/src/__tests__/role-hooks.js';

const SEGMENT = {
    id: 'seg-1', type: 'artifact', artifactType: 'html', mimeType: 'text/html',
    title: 'demo', content: '<p>hi</p>',
} as AparteArtifactSegment;

/**
 * `render()` returns `HTMLElement | string` — the generalised render-hook contract, not
 * an implementation detail to cast away. This card returns markup, and saying so once
 * here keeps the assertion honest if that ever changes.
 */
function mount(segment: AparteArtifactSegment): HTMLElement {
    const host = document.createElement('div');
    const out = artifactRenderer.render(segment);
    if (typeof out === 'string') host.innerHTML = out;
    else host.appendChild(out);
    document.body.appendChild(host);
    return host.firstElementChild as HTMLElement;
}

let host: HTMLElement;

// A page of its own each time: a preview chosen in one test is remembered for the card drawn
// again in the same chat (a-preview-survives-a-redraw), and would open the next test's card on it.
beforeEach(() => {
    document.body.innerHTML = '';
    const page = new AparteConfig();
    host = runWithConfig(page, () => mount(SEGMENT));
    runWithConfig(page, () => artifactRenderer.setup?.(host, SEGMENT));
});

const tabs = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

describe('artifact card — the tablist pattern', () => {
    it('each tab points at a panel that exists and names it back', () => {
        for (const tab of tabs()) {
            const id = tab.getAttribute('aria-controls');
            expect(id, 'a tab must control something').toBeTruthy();
            const panel = document.getElementById(id!);
            expect(panel, `panel ${id}`).not.toBeNull();
            expect(panel!.getAttribute('role')).toBe('tabpanel');
            expect(panel!.getAttribute('aria-labelledby')).toBe(tab.id);
        }
    });

    it('a tab chosen shows its panel and puts the other out of reach', () => {
        const shown = () => [...host.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((pane) => !pane.hidden).map((pane) => pane.dataset['pane']);
        expect(shown()).toEqual(['code']);
        byName(host, 'tab', 'Preview').click();
        expect(shown()).toEqual(['preview']);
        expect(byName(host, 'tab', 'Preview').getAttribute('aria-selected')).toBe('true');
        byName(host, 'tab', 'Code').click();
        expect(shown()).toEqual(['code']);
    });

    it('an arrow is a choice too: the pane follows the tab it reaches', () => {
        byName(host, 'tab', 'Code').focus();
        byName(host, 'tab', 'Code').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(byName(host, 'tab', 'Preview'));
        expect(host.getAttribute('data-tab')).toBe('preview');
    });

    it('has nothing to preview while the artifact is written, and a press on it runs nothing', () => {
        document.body.innerHTML = '';
        const streaming = { ...SEGMENT, id: 'seg-2', content: '<p>h', isStreaming: true } as AparteArtifactSegment;
        host = mount(streaming);
        artifactRenderer.setup?.(host, streaming);
        expect(byName(host, 'tab', 'Preview').disabled).toBe(true);
        byName(host, 'tab', 'Preview').click();
        expect(host.getAttribute('data-tab')).toBe('code');
        expect(host.querySelector('iframe')).toBeNull();
    });

    it('ids are unique per card, so two cards do not collide', () => {
        const second = { ...SEGMENT, id: 'seg-2' } as AparteArtifactSegment;
        const other = mount(second);
        artifactRenderer.setup?.(other, second);

        const a = host.querySelector('[role="tab"]')!.id;
        const b = other.querySelector('[role="tab"]')!.id;
        expect(a).not.toBe(b);
    });

    /*
     * The id used to be the SEGMENT's, and the segment's is the model's: a tool-call
     * segment is `tool-${toolCallId}`, straight off the wire. So two calls answering
     * to the same id put two cards on the page wearing the same `id` and the same
     * `aria-controls` — and `getElementById` returns whichever parsed first, which is
     * precisely the collision the scoping was introduced to prevent.
     */
    it('does not collide even when the model reuses one id for two cards', () => {
        const twin = mount(SEGMENT);
        artifactRenderer.setup?.(twin, SEGMENT);

        const first = host.querySelector<HTMLElement>('[role="tab"]')!;
        const second = twin.querySelector<HTMLElement>('[role="tab"]')!;
        expect(first.id).not.toBe(second.id);
        expect(first.getAttribute('aria-controls')).not.toBe(second.getAttribute('aria-controls'));

        // And each tab reaches the panel in its OWN card, not the other's.
        for (const [card, tab] of [[host, first], [twin, second]] as const) {
            const panel = document.getElementById(tab.getAttribute('aria-controls')!);
            expect(panel).not.toBeNull();
            expect(card.contains(panel!), 'the panel a tab controls is inside its own card').toBe(true);
        }
    });
});
