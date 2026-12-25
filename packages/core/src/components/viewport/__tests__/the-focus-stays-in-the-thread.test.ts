// @vitest-environment jsdom
/**
 * Retry, an edit that is sent, another version: the message with the focus in it leaves, and
 * another takes its place. The focus fell to the page, and a screen reader lost its place.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import '../aparte-chat-viewport.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { byName, focusName } from '../../../__tests__/role-hooks.js';
import { turn } from '../../../roles/__tests__/fake-kit.js';
import type { AparteMessage } from '../../../types/index.js';

type Viewport = HTMLElement & {
    appendMessage(m: AparteMessage): void; addSiblingOf(id: string, m: AparteMessage): string | null;
    truncateFrom(id: string): void;
};
let thread: Viewport;
const reply = (id: string): HTMLElement => thread.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
const at = (id: string, role: 'user' | 'assistant'): AparteMessage => ({ id, role, content: `Words of ${id}`, timestamp: 1, status: 'completed' });

beforeEach(() => {
    aparteGlobalConfig.setBubbleActions({ copy: true, retry: true });
    thread = document.createElement('aparte-chat-viewport') as Viewport;
    document.body.append(thread);
    thread.appendMessage(at('u1', 'user'));
    thread.appendMessage(at('a1', 'assistant'));
});
afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.reset(); });

it('a message that leaves with the focus gives it to the transcript', async () => {
    byName(reply('a1'), 'button', /Regenerate|Retry/).focus();
    thread.truncateFrom('a1');
    await turn();
    expect(focusName()).toBe('Transcript');
});

it('one that leaves while the focus is elsewhere moves nobody', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    byName(reply('a1'), 'button', /Regenerate|Retry/).focus();
    field.focus();
    thread.truncateFrom('a1');
    await turn();
    expect(document.activeElement).toBe(field);

    byName(reply('u1'), 'button', /Copy/).focus();
    (document.activeElement as HTMLElement).blur();
    await turn(5);
    thread.truncateFrom('u1');
    await turn();
    expect(document.activeElement).toBe(document.body);
});

it('an arrow goes on to the version it brought, and to the other arrow at the end', async () => {
    thread.addSiblingOf('a1', at('a2', 'assistant'));
    thread.addSiblingOf('a2', at('a3', 'assistant'));
    const press = async (id: string, name: string): Promise<void> => {
        const arrow = byName(reply(id), 'button', name);
        arrow.focus();
        arrow.click();
        await turn(5);
    };
    await press('a3', 'Previous response');
    expect(reply('a2').contains(document.activeElement)).toBe(true);
    expect(focusName()).toBe('Previous response');
    await press('a2', 'Previous response');
    expect(reply('a1').contains(document.activeElement)).toBe(true);
    expect(focusName(), 'nothing before the first one').toBe('Next response');
});

it('a message a framework wrapped in an element of its own is seen leaving with it', async () => {
    const wrapped = document.createElement('div');
    reply('a1').replaceWith(wrapped);
    const bubble = wrapped.appendChild(document.createElement('aparte-chat-bubble'));
    bubble.setAttribute('data-role', 'assistant');
    bubble.setAttribute('content', 'Words');
    byName(bubble, 'button', 'Retry').focus();
    wrapped.remove();
    await turn();
    expect(focusName()).toBe('Transcript');
});
