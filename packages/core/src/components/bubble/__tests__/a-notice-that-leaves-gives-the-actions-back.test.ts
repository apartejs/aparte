// @vitest-environment jsdom
/**
 * A message a notice or a person's answer follows is neither regenerated nor edited: either would
 * drop what the advisor wrote from the conversation. The rule is about what stands after it NOW:
 * nobody told a message when that one left, and its Regenerate stayed away for good.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../../config/aparte-config.js';

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
let thread: HTMLElement;
beforeEach(() => {
    aparteGlobalConfig.setBubbleActions({ copy: true, retry: true, edit: true });
    thread = document.body.appendChild(document.createElement('div'));
});
afterEach(() => { document.body.replaceChildren(); aparteGlobalConfig.reset(); });

function bubble(role: 'user' | 'assistant', kind?: 'notice'): HTMLElement {
    const el = document.createElement('aparte-chat-bubble');
    el.setAttribute('data-role', role);
    el.setAttribute('message-id', `${role}-${thread.children.length}`);
    el.setAttribute('content', 'Some words');
    if (kind) el.setAttribute('data-kind', kind);
    return el;
}
const actions = (el: Element): string[] => [...el.querySelectorAll('.aparte-action-bar [data-aparte-part]')].map((b) => b.getAttribute('data-aparte-part')!);

describe('what stands after a message', () => {
    it('takes its Regenerate and its Edit away as it comes, and gives them back as it leaves', async () => {
        const [question, reply] = [bubble('user'), bubble('assistant')];
        thread.append(question, reply);
        await settle();
        expect([actions(question), actions(reply)]).toEqual([['copy', 'edit'], ['copy', 'retry']]);
        const notice = bubble('assistant', 'notice');
        thread.append(notice);
        await settle();
        expect([actions(question), actions(reply)]).toEqual([['copy'], ['copy']]);
        notice.remove();
        await settle();
        expect([actions(question), actions(reply)]).toEqual([['copy', 'edit'], ['copy', 'retry']]);
    });

    it('is still there when one of two notices leaves', async () => {
        const reply = bubble('assistant');
        const [first, second] = [bubble('assistant', 'notice'), bubble('assistant', 'notice')];
        thread.append(reply, first, second);
        await settle();
        second.remove();
        await settle();
        expect(actions(reply)).toEqual(['copy']);
        first.remove();
        await settle();
        expect(actions(reply)).toEqual(['copy', 'retry']);
    });

    it('is seen by an older message that comes before it, and not by a newer one after it', async () => {
        // Something of the app's own between the two: a date.
        thread.append(document.createElement('hr'), bubble('assistant', 'notice'));
        const [older, newer] = [bubble('assistant'), bubble('assistant')];
        thread.prepend(older);
        thread.append(newer);
        await settle();
        expect([actions(older), actions(newer)]).toEqual([['copy'], ['copy', 'retry']]);
    });

    it('a message moved past it is read again where it is', async () => {
        const [reply, notice] = [bubble('assistant'), bubble('assistant', 'notice')];
        thread.append(reply, notice);
        await settle();
        thread.append(reply);
        await settle();
        expect(actions(reply)).toEqual(['copy', 'retry']);
    });
});
