/** @vitest-environment jsdom */
/** An app that takes its chat full screen, and back, moves the element: what the chat was asking is still asked. */
import { afterEach, expect, it, vi } from 'vitest';
import { attachConfig } from '../../config/config-context.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { requestUserInput } from '../../elicitation/index.js';
import { chatPage, closePages } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const panel = (at: ParentNode = document): HTMLElement | null => at.querySelector('[data-aparte-panel]');
const press = (label: string): void => { [...panel()!.querySelectorAll('button')].find((b) => b.textContent!.includes(label))!.click(); };
const place = (): HTMLElement => document.body.appendChild(document.createElement('section'));

it('an approval: moved six times, it is asked once and answered', async () => {
    const page = await chatPage();
    const reply = await page.send('buy');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(panel()).not.toBeNull());
    const [bubble, full] = [place(), place()];
    for (const at of [full, bubble, full, bubble, full, bubble]) { at.append(page.chat); await settle(5); }
    expect(document.querySelectorAll('[data-aparte-panel]')).toHaveLength(1);
    expect(page.ran).toEqual([]);
    press('Approve');
    await vi.waitFor(() => expect(page.replies).toHaveLength(2));
    expect(page.ran).toEqual(['c1']);
    page.replies[1]!.say('Paid.');
    page.replies[1]!.end();
    await vi.waitFor(() => expect(page.shown().at(-1)).toContain('Paid.'));
    // And the chat still asks where it stands now.
    (await page.send('again')).tool('c2');
    page.replies[2]!.end();
    await vi.waitFor(() => expect(panel(bubble)).not.toBeNull());
});

it('a tool\'s question, half written: what the person wrote is still there, and it is answered', async () => {
    const page = await chatPage();
    const answer = requestUserInput({ message: 'Which colour?', target: page.chat });
    const field = panel()!.querySelector('input')!;
    field.value = 'red';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    place().append(page.chat);
    await settle(5);
    expect(panel()!.querySelector('input')).toBe(field);
    (page.chat.querySelector('aparte-composer') as unknown as { submit(): void }).submit();
    expect(await answer).toEqual({ action: 'accept', content: 'red' });
});

it('moved under another config: the question speaks its language', async () => {
    const page = await chatPage({ client: false, kept: false });
    const answer = requestUserInput({ message: 'Which colour?', target: page.chat });
    const french = new AparteConfig();
    french.extendLocale({ elicitationSkip: 'Passer' });
    const at = place();
    attachConfig(page.chat, french);
    at.append(page.chat);
    await settle(5);
    press('Passer');
    expect(await answer).toEqual({ action: 'decline' });
});

it('taken out for good, or put in another chat without its composer: the question ends', async () => {
    const page = await chatPage({ client: false, kept: false });
    const gone = requestUserInput({ message: 'One?', target: page.chat });
    const elicitation = page.chat.querySelector('aparte-elicitation')!;
    const other = document.createElement('aparte-chat');
    document.body.append(other);
    other.append(elicitation);
    await expect(gone).rejects.toMatchObject({ name: 'AbortError', reason: 'aborted' });
    expect(panel()).toBeNull();

    page.chat.append(elicitation);
    const left = requestUserInput({ message: 'Two?', target: page.chat });
    page.chat.remove();
    await expect(left).rejects.toMatchObject({ name: 'AbortError', reason: 'aborted' });
});
