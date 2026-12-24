// @vitest-environment jsdom
/**
 * A call that crashed and a call the person refused wear two glyphs.
 *
 * Both wore the cross, in a row whose word is quiet: at a glance the reader's own refusal and
 * the tool's failure were one sign. The failure wears the alert's (the circled mark every
 * error of the chat has); the cross stays the refusal's.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../../components/bubble/aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import type { AparteSegment } from '../../types/index.js';

type BubbleEl = HTMLElement & { setSegments(segments: AparteSegment[]): void };

afterEach(() => { document.body.innerHTML = ''; });

function glyphOf(status: 'failed' | 'rejected'): string {
    const el = document.createElement('aparte-chat-bubble') as BubbleEl;
    el.setAttribute('data-role', 'assistant');
    document.body.appendChild(el);
    el.setSegments([{ id: status, type: 'tool_call', status, toolCall: { id: status, name: 'send_email', input: {} } } as AparteSegment]);
    return el.querySelector('.aparte-tool-state svg')!.innerHTML;
}

/** What `getIcon(name)` draws, read back through the DOM as the row's is. */
function icon(name: 'error' | 'close'): string {
    const box = document.createElement('div');
    box.innerHTML = aparteGlobalConfig.getIcon(name);
    return box.querySelector('svg')!.innerHTML;
}

describe('the state of a tool call', () => {
    it('wears the error glyph when the call failed, and the cross when it was refused', () => {
        expect(glyphOf('failed')).toBe(icon('error'));
        expect(glyphOf('rejected')).toBe(icon('close'));
        expect(icon('error')).not.toBe(icon('close'));
    });
});
