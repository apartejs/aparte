// @vitest-environment jsdom
/** `setupArtifacts({ open: 'line' })`: a document is one line in the reply, and Open hands it over. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import css from '../artifact.css?raw';
import { artifactRenderer } from '../card.js';
import { setupArtifacts } from '../index.js';
import { connectArtifactPanel } from '../panel.js';
import type { ArtifactSegment } from '../segment.js';
import { byName, namesOf } from '../../../../core/src/__tests__/role-hooks.js';

const segment = { id: 's1', type: 'artifact', artifactType: 'markdown', title: 'The <report>', content: '# Report', isStreaming: false } as unknown as ArtifactSegment;
let undo = (): void => {};
afterEach(() => { undo(); document.body.innerHTML = ''; });

/** The card, drawn and wired as the bubble does. */
const draw = (): HTMLElement => {
    document.body.innerHTML = artifactRenderer.render(segment) as string;
    const card = document.body.querySelector<HTMLElement>('.aparte-segment-artifact-card')!;
    artifactRenderer.setup?.(card, segment);
    return card;
};

describe("a document on one line", () => {
    it('is marked, and its button says what it opens', () => {
        undo = setupArtifacts({ open: 'line' });
        const card = draw();
        expect(card.hasAttribute('data-line')).toBe(true);
        expect(byName(card, 'button', 'Open: The <report>').textContent).toBe(aparteGlobalConfig.t('openArtifact'));
    });

    it('keeps the source out of reach, not only out of sight, and offers no tab and no other button', () => {
        expect(css).toMatch(/\.aparte-segment-artifact-card\[data-line\] > \.aparte-art-card__body\s*\{\s*display:\s*none;/);
        undo = setupArtifacts({ open: 'line' });
        const card = draw();
        expect(namesOf(card, 'button')).toEqual(['Open: The <report>']);
        expect(namesOf(card, 'tab')).toEqual([]);
    });

    it('hands the document over when it is pressed', () => {
        undo = setupArtifacts({ open: 'line' });
        const card = draw();
        const opened = vi.fn();
        document.addEventListener('aparte-artifact-open', (event) => opened(event.detail.artifact.title), { once: true });
        byName(card, 'button', /^Open/).click();
        expect(opened).toHaveBeenCalledWith('The <report>');
    });

    it('is the whole card with `open: true`, and has no button with nothing asked', () => {
        undo = setupArtifacts({ open: true });
        expect(draw().hasAttribute('data-line')).toBe(false);
        undo();
        undo = setupArtifacts();
        expect(namesOf(draw(), 'button')).not.toContain('Open');
    });

    it('stays one line once a panel beside the chat opens it', () => {
        undo = setupArtifacts({ open: 'line' });
        const chat = document.createElement('div');
        const panel = document.createElement('aparte-artifact-panel') as Parameters<typeof connectArtifactPanel>[0]['panel'];
        const off = connectArtifactPanel({ chat, panel });
        expect(draw().hasAttribute('data-line')).toBe(true);
        off();
    });
});
