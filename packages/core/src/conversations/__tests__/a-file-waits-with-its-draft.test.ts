// @vitest-environment jsdom
/**
 * `keepDrafts`: a file attached and not sent belongs to the conversation it was attached in, as the text beside it
 * does. It stayed in the field when another conversation opened, and left for the model with that one's question.
 * See `background/a-file-waits-with-its-draft`; here, a file still on its way to the app's server.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, openPage, settle } from './pages-on-one-disk.js';

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: () => 'blob:here', revokeObjectURL: () => undefined });
});
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

const open = () => openPage(new Disk(conversation('a', asked('a0')), conversation('b', asked('b0'))), { keepDrafts: true });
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
