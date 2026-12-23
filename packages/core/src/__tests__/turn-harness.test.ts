/** The tool the turn's tests are written with, checked on its own.
 *
 * @vitest-environment jsdom
 */
import { afterEach, expect, it } from 'vitest';
import { turnHarness, type TurnHarness, type TurnHarnessOptions } from './turn-harness.js';
import type { AparteMessage } from '../types/models.js';

if (typeof URL.createObjectURL !== 'function') Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });

let harness: TurnHarness;
const open = (options?: TurnHarnessOptions): TurnHarness => (harness = turnHarness(options));
afterEach(() => harness.dispose());

const before: AparteMessage[] = [
    { id: 'u0', role: 'user', content: 'before', timestamp: 1 },
    { id: 'a0', role: 'assistant', content: 'yes', timestamp: 2, status: 'completed' },
];

it('sends a message with its picture after the history', async () => {
    const h = open({ seed: before });
    expect(await h.send('hello', { files: [new File(['x'], 'a.png', { type: 'image/png' })] })).toBe('done');
    expect(h.requests[0]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect((h.requests[0]!.messages.at(-1)!.content as { type: string }[]).map((p) => p.type).sort()).toEqual(['image', 'text']);
    expect(h.messages()).toHaveLength(4);
});

it('regenerates the reply, then edits the question', async () => {
    const h = open({ seed: before });
    expect(await h.turn('aparte-retry', { messageId: 'a0' })).toBe('done');
    expect(await h.turn('aparte-edit', { messageId: 'u0', content: 'corrected' })).toBe('done');
    expect(h.requests.map((r) => r.messages.map((m) => m.content))).toEqual([['before'], ['corrected']]);
    expect(h.messages().map((m) => m.content || 'ok')).toEqual(['corrected', 'ok']);
});

it('says a turn was stopped while its key was read, and nothing left', async () => {
    let give!: (key: string) => void;
    const h = open({ keyResolver: () => new Promise<string>((resolve) => { give = resolve; }) });
    const end = h.send('hello');
    await new Promise((r) => { setTimeout(r, 0); });
    h.client.abort();
    give('k');
    expect(await end).toBe('aborted');
    expect(h.requests).toHaveLength(0);
});

it('says how a turn failed', async () => {
    const h = open({ answer: () => { throw new Error('no network'); } });
    expect(await h.send('hello')).toBe('error');
    expect(h.messages().at(-1)!.segments!.at(-1)).toMatchObject({ type: 'error', content: 'no network' });
});
