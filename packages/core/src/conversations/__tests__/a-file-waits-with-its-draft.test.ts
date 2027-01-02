// @vitest-environment jsdom
/**
 * `keepDrafts`: a file attached and not sent belongs to the conversation it was attached in, as the text beside it
 * does. It stayed in the field when another conversation opened, and left for the model with that one's question.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, openPage, settle } from './pages-on-one-disk.js';

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: () => 'blob:here', revokeObjectURL: () => undefined });
});
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

const open = (keepDrafts = true) => openPage(new Disk(conversation('a', asked('a0')), conversation('b', asked('b0'))), { keepDrafts });
type Page = Awaited<ReturnType<typeof open>>;
const secret = (): File => new File(['for a alone'], 'secret.txt', { type: 'text/plain' });
const field = ({ chat }: Page): [string, string[]] => [chat.composer.value, chat.composer.attachments.map((f) => f.name)];
const draftIn = async ({ chat }: Page, id: string | null, file = secret()): Promise<File> => {
    await chat.open(id);
    chat.composer.setValue('a thought');
    chat.composer.addAttachments([file]);
    return file;
};
const answered = async ({ chat }: Page, count: number): Promise<void> => {
    await vi.waitFor(() => expect(chat.replies).toHaveLength(count));
    chat.replies[count - 1]!.say('ok');
    chat.replies[count - 1]!.end();
    await settle(10);
};

it('is not sent with another conversation’s question, and is there on return', async () => {
    const p = await open();
    const file = await draftIn(p, 'a');
    await p.chat.open('b');
    expect(field(p)).toEqual(['', []]);
    p.chat.type('question of b');
    await answered(p, 1);
    expect(JSON.stringify(p.chat.requests[0])).not.toContain('for a alone');
    await p.chat.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
    expect(p.chat.composer.attachments[0]).toBe(file);
});

it('alone, with no text, and attached before the first message of a new chat', async () => {
    const p = await open();
    await p.chat.open(null);
    p.chat.composer.addAttachments([secret()]);
    await p.chat.open('a');
    expect(field(p)).toEqual(['', []]);
    await p.chat.open(null);
    expect(field(p)).toEqual(['', ['secret.txt']]);
});

it('is given back once: taken off the field there, or sent, it does not come back', async () => {
    const p = await open();
    const file = await draftIn(p, 'a');
    await p.chat.open('b');
    await p.chat.open('a');
    p.chat.composer.removeAttachment(file);
    await p.chat.open('b');
    await p.chat.open('a');
    expect(field(p)).toEqual(['a thought', []]);
    p.chat.composer.addAttachments([secret()]);
    p.chat.composer.submit();
    await answered(p, 1);
    await p.chat.open('b');
    await p.chat.open('a');
    expect(field(p)).toEqual(['', []]);
});

it('one conversation passed through on the way to another: each keeps its own', async () => {
    const p = await open();
    await draftIn(p, 'a');
    void p.chat.open('b');
    await p.chat.open(null);
    expect(field(p)).toEqual(['', []]);
    await p.chat.open('b');
    expect(field(p)).toEqual(['', []]);
    await p.chat.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});

it('still on its way to the app’s server when it comes back: nothing is sent before it is there', async () => {
    const p = await open(), { composer } = p.chat;
    const file = await draftIn(p, 'a');
    composer.setAttachmentState(file, { status: 'uploading' });
    await p.chat.open('b');
    p.chat.type('question of b');
    await answered(p, 1);
    await p.chat.open('a');
    expect(composer.hasAttribute('data-uploading')).toBe(true);
    composer.submit();
    await settle(10);
    expect(p.chat.requests).toHaveLength(1);
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
    composer.setAttachmentState(file, null);
    composer.submit();
    await answered(p, 2);
});

it('the open conversation chosen again leaves the field as it is', async () => {
    const p = await open();
    await draftIn(p, 'a');
    await p.chat.open('a');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});

it('without `keepDrafts` the field stays as it is, its files with its text', async () => {
    const p = await open(false);
    await draftIn(p, 'a');
    await p.chat.open('b');
    expect(field(p)).toEqual(['a thought', ['secret.txt']]);
});
