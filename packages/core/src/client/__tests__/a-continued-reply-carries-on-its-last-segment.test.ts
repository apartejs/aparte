// @vitest-environment jsdom
/**
 * A reply cut off and then continued carries on in its last segment: the words that come add
 * to the sentence (or the code) the reply stopped in, rather than starting a new paragraph
 * after it. The parser takes the segment back with `resume()`; the adapter does it for the
 * last segment of the message when told `resumeLast`, at the first `turn-start` (the engine
 * sends one before every model call, the first included, and each one replaces the parser).
 */
import { describe, it, expect } from 'vitest';
import { createStreamAdapter } from '../stream-adapter.js';
import { AparteStreamParser } from '../../parsers/aparte-stream-parser.js';
import { aparteGlobalConfig } from '../../config/index.js';
import type { AparteSegment, AparteMessage } from '../../types/index.js';
import type { StreamRunEvent } from '@aparte/engine';

describe('AparteStreamParser.resume()', () => {
    it('carries a text segment on, under its own id', () => {
        const parser = new AparteStreamParser();
        parser.resume({ id: 'seg-1', type: 'text', content: 'The capital of France is' } as AparteSegment);
        parser.parse(' Paris.');
        const [last] = parser.finalize();
        expect(last).toMatchObject({ id: 'seg-1', type: 'text', content: 'The capital of France is Paris.' });
    });

    it('carries an open code block on, and closes it on its fence', () => {
        const parser = new AparteStreamParser();
        parser.resume({ id: 'seg-2', type: 'code', language: 'ts', content: 'const a = 1;\n' } as AparteSegment);
        const { segments } = parser.parse('const b = 2;\n```\nDone.');
        expect(segments[0]).toMatchObject({ id: 'seg-2', type: 'code', language: 'ts', content: 'const a = 1;\nconst b = 2;' });
        expect(parser.finalize()[0]).toMatchObject({ type: 'text', content: 'Done.' });
    });

    it('takes back nothing else: a tool call is not text to carry on', () => {
        const parser = new AparteStreamParser();
        parser.resume({ id: 'tool-c1', type: 'tool_call' } as AparteSegment);
        parser.parse('Next.');
        expect(parser.finalize()[0]).toMatchObject({ type: 'text', content: 'Next.' });
        expect(parser.finalize()).toEqual([]);
    });
});

/** The message's segments after the events, run by an adapter on a message that already has `prior`. */
function continued(prior: AparteSegment[], events: StreamRunEvent[]): { segments: AparteSegment[]; added: string[] } {
    const message: AparteMessage = { id: 'm1', role: 'assistant', content: '', timestamp: 1, segments: prior.map((s) => ({ ...s })) };
    const added: string[] = [];
    const target = {
        addSegment: (s: AparteSegment) => { message.segments!.push({ ...s }); added.push(s.id); },
        updateSegment: (id: string, u: Partial<AparteSegment>) => {
            message.segments = message.segments!.map((s) => (s.id === id ? ({ ...s, ...u } as AparteSegment) : s));
        },
        updateMessage: () => {},
        getMessage: () => message,
        dispatchEvent: () => true,
    };
    const emit = createStreamAdapter({ target, config: aparteGlobalConfig, messageId: 'm1', resumeLast: true });
    for (const e of events) emit(e);
    return { segments: message.segments!, added };
}

const start: StreamRunEvent[] = [{ type: 'run-start' }, { type: 'turn-start' }];

describe('createStreamAdapter({ resumeLast })', () => {
    it('adds the words that come to the reply\'s last sentence', () => {
        const { segments, added } = continued(
            [{ id: 'seg-a', type: 'text', content: 'Lille is in the north of' } as AparteSegment],
            [...start, { type: 'text-delta', delta: ' France.' }, { type: 'run-done' }],
        );
        expect(added).toEqual([]);
        expect(segments).toEqual([expect.objectContaining({ id: 'seg-a', content: 'Lille is in the north of France.' })]);
    });

    it('carries the code the reply stopped in on, then what follows it', () => {
        const { segments } = continued(
            [
                { id: 'seg-a', type: 'text', content: 'Here:' } as AparteSegment,
                { id: 'seg-b', type: 'code', language: 'py', content: 'for x in xs:\n' } as AparteSegment,
            ],
            [...start, { type: 'text-delta', delta: '    print(x)\n```\nThat prints each one.' }, { type: 'run-done' }],
        );
        expect(segments.map((s) => [s.id, s.type, (s as { content: string }).content])).toEqual([
            ['seg-a', 'text', 'Here:'],
            ['seg-b', 'code', 'for x in xs:\n    print(x)'],
            [expect.any(String), 'text', 'That prints each one.'],
        ]);
    });

    it('takes the last segment back once: a second model call in the run starts afresh', () => {
        const { segments } = continued(
            [{ id: 'seg-a', type: 'text', content: 'I will look' } as AparteSegment],
            [
                ...start,
                { type: 'text-delta', delta: ' it up.' },
                { type: 'text-flush' },
                { type: 'tool-start', toolCallId: 'c1', name: 'search', input: {} },
                { type: 'tool-resolved', toolCallId: 'c1', result: 'ok' },
                { type: 'turn-start' },
                { type: 'text-delta', delta: 'Found it.' },
                { type: 'run-done' },
            ],
        );
        const texts = segments.filter((s) => s.type === 'text').map((s) => (s as { content: string }).content);
        expect(texts).toEqual(['I will look it up.', 'Found it.']);
    });
});
