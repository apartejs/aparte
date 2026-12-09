// @vitest-environment jsdom
/**
 * A failed call keeps the facts its runner sent with the error, as a resolved call keeps its
 * own, so its row can say why it failed in the reader's language.
 *
 * `tool-failed` carried the error's one line and nothing else. An agent running its own loop
 * (a server of the app's, an AG-UI agent) reports an error its model read and went on from,
 * often with a code and facts behind it; the row had only the sentence written for the model,
 * in the model's language, and a display could word the failure only by matching that
 * sentence, which breaks the day it is reworded.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createStreamAdapter } from '../stream-adapter.js';
import { createAgentStreamRunner } from '../agent-runner.js';
import { aparteGlobalConfig } from '../../config/index.js';
import { getSegmentRenderer, registerDefaultRenderers } from '../../renderers/segment-renderers.js';
import type { AparteSegment, AparteToolCallSegment } from '../../types/index.js';

registerDefaultRenderers();

afterEach(() => {
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
});

const why = { why: 'outside-project', path: '../..' };

function adapter() {
    const rows = new Map<string, Partial<AparteToolCallSegment>>();
    const emit = createStreamAdapter({
        target: {
            addSegment: (s: AparteSegment) => { rows.set(s.id, s as AparteToolCallSegment); },
            updateSegment: (id: string, update: Partial<AparteSegment>) => { rows.set(id, { ...rows.get(id), ...update } as Partial<AparteToolCallSegment>); },
            updateMessage: () => {},
            dispatchEvent: () => true,
        },
        config: aparteGlobalConfig,
        messageId: 'm1',
    });
    return { emit, rows };
}

describe('a failed call keeps why it failed', () => {
    it('keeps the facts its runner sent with the error', () => {
        const { emit, rows } = adapter();
        emit({ type: 'tool-start', toolCallId: 'c1', name: 'list_files', input: { path: '../..' } });
        emit({ type: 'tool-failed', toolCallId: 'c1', error: 'Path outside the project.', structuredResult: why });
        expect(rows.get('tool-c1')).toMatchObject({ status: 'failed', result: 'Path outside the project.', structuredResult: why });
    });

    it('adds no facts when none came, as before', () => {
        const { emit, rows } = adapter();
        emit({ type: 'tool-start', toolCallId: 'c1', name: 'list_files', input: {} });
        emit({ type: 'tool-failed', toolCallId: 'c1', error: 'boom' });
        expect(rows.get('tool-c1')).toMatchObject({ status: 'failed', result: 'boom' });
        expect(rows.get('tool-c1')).not.toHaveProperty('structuredResult');
    });

    it('takes them from a server loop of the app\'s own, which goes on after the error', async () => {
        const lines = [
            { type: 'run-start' },
            { type: 'turn-start' },
            { type: 'tool-start', toolCallId: 'c1', name: 'list_files', input: { path: '../..' } },
            { type: 'tool-failed', toolCallId: 'c1', error: 'Path outside the project.', structuredResult: why },
            { type: 'turn-start' },
            { type: 'text-delta', delta: 'That folder is outside the project.' },
            { type: 'text-flush' },
            { type: 'run-done' },
        ];
        const body = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
        const runner = createAgentStreamRunner({ endpoint: '/api/agent', fetch: async () => new Response(body) });
        const { emit, rows } = adapter();
        await runner({ emitter: emit, baseRequest: { messages: [] }, messageId: 'm1', signal: new AbortController().signal } as never);
        expect(rows.get('tool-c1')).toMatchObject({ status: 'failed', structuredResult: why });
    });

    it('lets a tool display word the failure from them', () => {
        aparteGlobalConfig.registerToolDisplay('list_files', {
            note: (segment) => {
                const facts = segment.status === 'failed' ? segment.structuredResult as { why?: string } | undefined : undefined;
                return facts?.why === 'outside-project' ? 'Outside the project' : '';
            },
        });
        const segment = {
            id: 'tool-c1', type: 'tool_call', messageId: 'm1', index: 0, status: 'failed',
            toolCall: { id: 'c1', name: 'list_files', input: { path: '../..' } },
            result: 'Path outside the project.', structuredResult: why,
        } as AparteToolCallSegment;
        const tpl = document.createElement('template');
        tpl.innerHTML = String(getSegmentRenderer('tool_call')!.render(segment)).trim();
        const row = tpl.content.firstElementChild as HTMLElement;
        expect(row.querySelector('.aparte-tool-note')?.textContent).toBe('Outside the project');
    });
});
