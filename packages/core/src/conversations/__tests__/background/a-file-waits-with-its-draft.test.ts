// @vitest-environment jsdom
/**
 * `keepDrafts`: a file attached and not sent belongs to the conversation it was attached in, as the text beside it
 * does. It stayed in the field when another conversation opened, and left for the model with that one's question.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePages, nth, page, type Page } from './bench.js';

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
});
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const row = (id: string): object => ({ id, title: id, createdAt: 1, updatedAt: 1, schemaVersion: 2, messages: [{ id: `${id}-u`, role: 'user', content: `start ${id}`, timestamp: 1 }] });
const open = (drafts = true): Promise<Page> => page({ drafts, disk: new Map([['a', row('a')], ['b', row('b')]]) });
const secret = (): File => new File(['for a alone'], 'secret.txt', { type: 'text/plain' });
const field = (p: Page): [string, string[]] => [p.composer().value, p.composer().attachments.map((f: File) => f.name)];
const draftIn = async (p: Page, id: string | null, file = secret()): Promise<File> => {
    await p.open(id);
    p.composer().setValue('a thought');
    p.composer().addAttachments([file]);
    return file;
};

it('the file is not sent with another conversation’s question, and is there on return', async () => {
    const p = await open();
    const file = await draftIn(p, 'a');
    await p.open('b');
    expect(field(p)).toEqual(['', []]);
    p.composer().setValue('question of b');
    p.composer().submit();
    const reply = await nth(p, 1);
    expect(JSON.stringify(reply.request)).not.toContain('for a alone');
    await reply.end();
    await p.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
    expect(p.composer().attachments[0]).toBe(file);
});

it('a file alone, with no text, and one attached before the first message of a new chat', async () => {
    const p = await open();
    await p.open(null);
    p.composer().addAttachments([secret()]);
    await p.open('a');
    expect(field(p)).toEqual(['', []]);
    await p.open(null);
    expect(field(p)).toEqual(['', ['secret.txt']]);
});

it('given back once: taken off the field there, or sent, it does not come back', async () => {
    const p = await open();
    const file = await draftIn(p, 'a');
    await p.open('b');
    await p.open('a');
    p.composer().removeAttachment(file);
    await p.open('b');
    await p.open('a');
    expect(field(p)).toEqual(['a thought', []]);
    p.composer().addAttachments([secret()]);
    p.composer().submit();
    await (await nth(p, 1)).end();
    await p.open('b');
    await p.open('a');
    expect(field(p)).toEqual(['', []]);
});

it('passed through on the way to another: each keeps its own', async () => {
    const p = await open();
    await draftIn(p, 'a');
    void p.open('b');
    await p.open(null);
    expect(field(p)).toEqual(['', []]);
    await p.open('b');
    expect(field(p)).toEqual(['', []]);
    await p.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});

it('archived with a file in its field: it is there once it is opened again', async () => {
    const p = await open();
    await draftIn(p, 'a');
    await p.manager.archive('a');
    expect(field(p)).toEqual(['', []]);
    await p.manager.unarchive('a');
    await p.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});

it('without `keepDrafts` the field stays as it is, its files with its text', async () => {
    const p = await open(false);
    await draftIn(p, 'a');
    await p.open('b');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});
