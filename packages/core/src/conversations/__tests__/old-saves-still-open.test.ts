// @vitest-environment jsdom
/**
 * A conversation an older release saved still opens, whole.
 *
 * What is on a person's disk was written by the version they had that day. Each file of
 * `__fixtures__` holds what a published 1.x handed its adapter for one story — a file sent, a
 * thought, a tool allowed, a tool refused, a reply stopped, a reply asked again twice, an error,
 * a compaction — written by `scripts/gen-saved-corpus.mjs` and never by this code. What it should
 * read as is spelled out here, so a field that stops being read shows as a missing word.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Disk, exchange, openPage } from './pages-on-one-disk.js';
import type { AparteConversation } from '../types.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

const savedBy = (version: string): AparteConversation =>
    JSON.parse(readFileSync(resolve(__dirname, `../__fixtures__/saved-by-${version}.json`), 'utf8'));

const part = (s: AparteSegment): string => {
    if (s.type === 'tool_call') return `${s.toolCall.name}(${JSON.stringify(s.toolCall.input)}) ${s.status}: ${JSON.stringify(s.result)}`;
    return `${s.type}: ${(s as { content: string }).content}`;
};
/** One message on one line per thing it holds. */
const told = (m: AparteMessage): string[] => [
    ...(m.contextSummary ? [`— ${m.contextSummary.count} messages summarised: ${m.contextSummary.summary.split('\n')[0]}`] : []),
    `${m.role}${m.status ? ` (${m.status})` : ''}${m.content ? `: ${m.content}` : ''}`,
    ...(m.attachments ?? []).map((a) => `  file ${a.name}, ${a.type}, ${a.size} bytes, ${a.url}`),
    ...(m.segments ?? []).map((s) => `  ${part(s)}`),
];

const STORY = [
    'user: What is in this file?',
    '  file notes.txt, text/plain, 9 bytes, data:text/plain;base64,YnV5IGJyZWFk',
    'assistant (completed)',
    '  thinking: A shopping list, by the look of it.',
    '  text: A list with **one** thing to buy.',
    'user: Read it from the disk',
    'assistant (completed)',
    '  read_file({"path":"notes.txt"}) resolved: "# Notes\\n\\n- buy bread"',
    '  text: It says: buy bread.',
    'user: Delete it',
    'assistant (completed)',
    '  delete_file({"path":"notes.txt"}) rejected: "Keep it."',
    '  text: I left it where it is.',
    'user: Tell me a long story',
    'assistant (completed)',
    '  text: Once upon a time',
    'user: Give me a title',
    'assistant (completed)',
    '  text: Third title',
    '— 10 messages summarised: They asked about notes.txt.',
    'user: And a subtitle',
    'assistant (error)',
    '  text: A sub',
    '  error: The model went away.',
    'user: Thank you',
    'assistant (completed)',
    '  text: You are welcome.',
];

describe.each(['1.0.0', '1.10.0', '1.20.0'])('a conversation saved by %s', (version) => {
    async function opened() {
        const saved = savedBy(version);
        const disk = new Disk(saved);
        const page = await openPage(disk);
        await page.chat.open(saved.id);
        return { saved, disk, page, chat: page.chat };
    }

    it('opens with every message, as it was left', async () => {
        const { saved, page, chat } = await opened();
        expect(saved.schemaVersion).toBe(2);
        expect(chat.viewport.getMessages().flatMap(told)).toEqual(STORY);
        // And on the screen: a bubble each, the refusal, the error and the file with them.
        const bubbles = [...chat.el.querySelectorAll('aparte-chat-bubble')];
        expect(bubbles).toHaveLength(14);
        expect(bubbles[0]!.textContent).toContain('notes.txt');
        expect(bubbles[5]!.textContent).toContain('delete_file');
        expect(bubbles[11]!.textContent).toContain('couldn’t answer this request');
        page.close();
    });

    it('keeps the three versions of the reply asked again, the last one shown', async () => {
        const { page, chat } = await opened();
        const versions = chat.viewport.exportTree().messages.map((n) => n.message)
            .filter((m) => m.segments?.some((s) => s.type === 'text' && / title$/.test(s.content)));
        expect(versions.map((m) => told(m).join(''))).toEqual(['First', 'Second', 'Third'].map((n) => `assistant (completed)  text: ${n} title`));
        const bubble = chat.el.querySelectorAll('aparte-chat-bubble')[9]!;
        expect(bubble.textContent).toMatch(/3 \/ 3/);
        page.close();
    });

    it('goes on from its summary, and is saved again with the same messages', async () => {
        const { saved, disk, page, chat } = await opened();
        await exchange(chat, 'One more', 'Here it is.', (test) => vi.waitFor(test));
        await vi.waitFor(() => expect(disk.kept(saved.id)).toContain('Here it is.'));
        // The model reads the summary in place of what came before it.
        const request = JSON.stringify(chat.requests[0]!.messages);
        expect(request).toContain('They asked about notes.txt.');
        expect(request).not.toContain('Tell me a long story');

        const again = disk.read(saved.id);
        expect(again).toMatchObject({ id: saved.id, title: saved.title, createdAt: saved.createdAt, schemaVersion: 2 });
        // `toMatchObject`: opening a conversation stamps a segment with its place in the message,
        // when the record lacked it. Everything the record had is there, unchanged.
        expect(again.messages.slice(0, 14)).toMatchObject(saved.messages);
        expect(again.tree!.messages.slice(0, 16)).toMatchObject(saved.tree!.messages);
        expect(again.messages).toHaveLength(16);
        expect(again.tree!.messages).toHaveLength(18);
        page.close();
    });
});
