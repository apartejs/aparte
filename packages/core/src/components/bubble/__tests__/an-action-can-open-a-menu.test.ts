// @vitest-environment jsdom
/**
 * A registered action whose button opens a menu (`menu: actionMenu({ … })`): asked for at each
 * opening, chosen in the person's gesture, and never the click's own event as well.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../../config/aparte-config.js';
import type { ActionMenuAsk, AparteActionContext } from '../../../config/action-provider.js';
import { actionMenu, type MenuEntryAsk } from '../../../roles/index.js';
import { choose, itemsOf, menuIn, part } from '../../../__tests__/role-hooks.js';

const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
let bubble: HTMLElement;
function register(menu: ActionMenuAsk, more: object = {}): void {
    aparteGlobalConfig.registerAction({ id: 'send', label: 'Send to…', zones: ['bubble'], menu: actionMenu(menu), ...more });
}
const trigger = (): HTMLElement => part(bubble, 'custom:send');
const names = (): string[] => itemsOf(menuIn(bubble)!).map((el) => el.textContent!);

beforeEach(() => {
    bubble = document.createElement('aparte-chat-bubble');
    bubble.setAttribute('data-role', 'assistant');
    bubble.setAttribute('message-id', 'm1');
    document.body.append(bubble);
});
afterEach(() => { document.body.replaceChildren(); aparteGlobalConfig.reset(); });

describe('an action with a menu', () => {
    it('lists its entries, and acts in the click, told the message and where its button is', () => {
        const acted: [string, AparteActionContext][] = [];
        const [onClick, onAction] = [vi.fn(), vi.fn()];
        bubble.addEventListener('aparte-action', onAction);
        register({ entries: () => [{ id: 'notes', label: 'Notes' }, { id: 'team', label: 'Team' }], onAct: (id, context) => acted.push([id, context]) }, { onClick });
        trigger().click();
        expect(names()).toEqual(['Notes', 'Team']);
        choose(menuIn(bubble)!, 'Team');
        expect(acted).toHaveLength(1);
        const [id, context] = acted[0]!;
        expect([id, context.messageId, context.bubble]).toEqual(['team', 'm1', bubble]);
        expect(typeof context.rect()?.top).toBe('number');
        expect(onClick).not.toHaveBeenCalled();
        expect(onAction).not.toHaveBeenCalled();
    });

    it('says it is loading while its entries come', async () => {
        let answer: (entries: MenuEntryAsk[]) => void = () => {};
        register({ entries: () => new Promise((r) => { answer = r; }), onAct() {}, loadingLabel: () => 'Looking for models…' });
        trigger().click();
        expect(menuIn(bubble)!.textContent).toContain('Looking for models…');
        answer([{ id: 'a', label: 'A' }]);
        await settle();
        expect(names()).toEqual(['A']);
    });

    it('asks again at each opening, and an answer that comes too late is not shown', async () => {
        const answers: ((entries: MenuEntryAsk[]) => void)[] = [];
        register({ entries: () => new Promise((r) => { answers.push(r); }), onAct() {} });
        trigger().click();
        trigger().click(); // closed before it came
        await settle();
        trigger().click();
        expect(answers).toHaveLength(2);
        expect(itemsOf(menuIn(bubble)!), 'nothing of the last time').toEqual([]);
        answers[1]!([{ id: 'new', label: 'New' }]);
        await settle();
        answers[0]!([{ id: 'old', label: 'Old' }]);
        await settle();
        expect(names()).toEqual(['New']);
    });
});

it('entries that throw leave an empty menu, not one that says it is loading for good', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    register({ entries: () => { throw new Error('no'); }, onAct() {}, loadingLabel: () => 'Loading' });
    trigger().click();
    expect(menuIn(bubble)?.textContent ?? '').not.toContain('Loading');
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
});

describe('onClick', () => {
    it('is told where the button is, whoever drew it', () => {
        const seen: (DOMRect | null)[] = [];
        aparteGlobalConfig.registerAction({ id: 'send', label: 'Send', zones: ['bubble'], onClick: (_event, context) => seen.push(context.rect()) });
        trigger().click();
        expect(typeof seen[0]?.top).toBe('number');
    });
});
