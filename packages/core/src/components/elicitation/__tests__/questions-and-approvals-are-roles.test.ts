// @vitest-environment jsdom
/**
 * Core says what a question or an approval is made of, and the chat's kit draws it: nothing in the
 * panel is a button, a field or a tab of core's own. What a kit does wrong, or late, costs no answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, aparteGlobalConfig, attachConfig } from '../../../config/index.js';
import { buildApprovalPanel, buildElicitationPanel, requestUserInput } from '../../../elicitation/index.js';
import type { AparteElicitationRequest } from '../../../elicitation/types.js';
import { mountedRoles } from '../../../kit.js';
import { aparteKit } from '../../../roles/aparte-kit.js';
import type { AparteKit, RoleMount, RoleSlot } from '../../../roles/index.js';
import { component, kit as library, turn, type Any } from '../../../roles/__tests__/fake-kit.js';
import { holdChat } from '../../../utils/held-chats.js';
import type { AparteComposer } from '../../composer/aparte-composer.js';
import { byName, nothingLeft, write } from '../../../__tests__/role-hooks.js';

/** What the panel asked of the kit, in order, as it is asked now. */
let asked: { role: string; props: Any; box: HTMLElement; gone: boolean }[] = [];
const recorded = (role: string): RoleMount<never> => ((box: HTMLElement, props: Any, slot: RoleSlot) => {
    const one = { role, props, box, gone: false };
    asked.push(one);
    const view = (component(role) as unknown as (b: HTMLElement, p: Any, s: RoleSlot) => { update(p: Any): void; destroy(): void })(box, props, slot);
    return { update(next: Any) { one.props = next; view.update(next); }, destroy() { one.gone = true; view.destroy(); } };
}) as never;
const recording = (): AparteKit => library({ roles: Object.fromEntries(['button', 'choice', 'field', 'tabs'].map((r) => [r, recorded(r)])) as AparteKit['roles'] });

const newChat = (config?: AparteConfig): HTMLElement => {
    const chat = document.createElement('aparte-chat');
    document.body.append(chat);
    if (config) attachConfig(chat, config);
    return chat;
};
let chat: HTMLElement;
const panel = (): HTMLElement => document.querySelector<HTMLElement>('.aparte-elic-panel')!;
/** The asks of one role in the panel: the composer's own Send is one too. */
const asks = (role: string): Any[] => asked.filter((a) => a.role === role && !a.gone && panel().contains(a.box)).map((a) => a.props);
const only = (keys: string) => (props: Any): Any => Object.fromEntries(keys.split(' ').map((k) => [k, props[k]]));
const ended: AbortController[] = [];
function ask(request: Partial<AparteElicitationRequest>): Promise<unknown> {
    const end = new AbortController();
    ended.push(end);
    const answer = requestUserInput({ message: 'Which browser?', signal: end.signal, ...request } as AparteElicitationRequest);
    answer.catch(() => { /* taken away at the end of the test */ });
    return answer;
}
const BROWSERS = { type: 'enum' as const, options: [{ value: 'cr', label: 'Chromium', recommended: true }, { value: 'ff', label: 'Firefox', description: 'By Mozilla' }] };
const APPROVAL = { kind: 'approval' as const, message: 'Allow delete_file?', options: [{ value: 'yes', label: 'Go on' }, { value: 'always', label: 'Always', description: 'git status' }, { value: 'no', label: 'Do not', tone: 'deny' as const }] };

beforeEach(() => { asked = []; aparteGlobalConfig.setKit(recording()); chat = newChat(); });
afterEach(() => {
    for (const end of ended.splice(0)) end.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit);
});

describe('what the kit is asked for', () => {
    const button = only('label description badge keys shape expanded');
    const CORNER = [
        { label: 'Hide for now', description: null, badge: null, keys: null, shape: 'auto', expanded: true },
        { label: 'Waiting for your answer', description: null, badge: null, keys: null, shape: 'block', expanded: false },
    ];

    it('one choice: a button for each answer, with the number that presses it', () => {
        void ask({ schema: BROWSERS });
        expect(asks('button').map(button)).toEqual([
            { label: 'Chromium', description: null, badge: 'Recommended', keys: '1', shape: 'block', expanded: null },
            { label: 'Firefox', description: 'By Mozilla', badge: null, keys: '2', shape: 'block', expanded: null },
            { label: 'Other…', description: null, badge: null, keys: '3', shape: 'block', expanded: false },
            ...CORNER,
            { label: 'Skip', description: null, badge: null, keys: null, shape: 'auto', expanded: null },
        ]);
        expect(asks('field'), 'the free text comes when it is asked for').toEqual([]);
    });

    it('its free text: a field, once "Other…" is pressed, and the button says it is open', () => {
        void ask({ schema: BROWSERS });
        asks('button').find((b) => b['label'] === 'Other…')!['onAct']();
        expect(asks('field').map(only('label hideLabel placeholder multiline onEnter onEscape'))).toEqual([
            { label: 'Custom answer', hideLabel: true, placeholder: 'Type your answer…', multiline: false, onEnter: null, onEscape: null },
        ]);
        expect(asks('button').find((b) => b['label'] === 'Other…')!['expanded']).toBe(true);
    });

    it('several answers, or one already chosen: a choice that carries the question', async () => {
        void ask({ schema: { ...BROWSERS, multiple: true } });
        expect(asks('choice').map(only('label hideLabel multiple value'))).toEqual([{ label: 'Which browser?', hideLabel: true, multiple: true, value: [] }]);
        expect((asks('choice')[0]!['options'] as Any[]).map(only('label description badge'))).toEqual([
            { label: 'Chromium', description: null, badge: 'Recommended' }, { label: 'Firefox', description: 'By Mozilla', badge: null }, { label: 'Other…', description: null, badge: null },
        ]);
        ended[0]!.abort();
        await turn(); // one question at a time
        void ask({ schema: { ...BROWSERS, default: 'ff' } });
        expect(asks('choice').map(only('multiple value'))).toEqual([{ multiple: false, value: ['ff'] }]);
    });

    it('a form: a tab for each question, which says when it is answered', () => {
        void ask({ message: 'Your trip', schema: { type: 'object', properties: { city: { type: 'string', title: 'Which city?', header: 'City' }, sure: { type: 'boolean' } } } });
        const [tabs] = asks('tabs');
        expect(only('label value doneLabel')(tabs!)).toEqual({ label: 'Your trip', value: '0', doneLabel: 'Answered' });
        const items = (): Any[] => (asks('tabs')[0]!['items'] as Any[]).map(only('label done'));
        expect(items()).toEqual([{ label: 'City', done: false }, { label: '2', done: false }]);
        expect(asks('field').map(only('label multiline'))).toEqual([{ label: 'Which city?', multiline: false }]);
        asks('field')[0]!['onValue']('Lille');
        expect(items()).toEqual([{ label: 'City', done: true }, { label: '2', done: false }]);
        expect(asks('choice').map(only('multiple value')), 'a yes or no in a form is chosen, then sent with the rest').toEqual([{ multiple: false, value: [] }]);
    });

    it('an approval: a button for each decision, and a field of several lines', () => {
        void ask(APPROVAL);
        expect(asks('button').map(button)).toEqual([
            { label: 'Go on', description: null, badge: null, keys: '1', shape: 'block', expanded: null },
            { label: 'Always', description: 'git status', badge: null, keys: '2', shape: 'block', expanded: null },
            { label: 'Do not', description: null, badge: null, keys: '3', shape: 'block', expanded: null },
            ...CORNER,
        ]);
        expect(asks('field').map(only('label multiline onEnter'))).toEqual([{ label: 'Or tell it what to do instead…', multiline: true, onEnter: null }]);
    });

    it.each([
        ['one choice', { schema: BROWSERS }], ['several answers', { schema: { ...BROWSERS, multiple: true } }], ['a text', { schema: { type: 'string' as const } }],
        ['a form', { schema: { type: 'object' as const, properties: { a: BROWSERS, b: { type: 'boolean' as const } } } }], ['an approval', APPROVAL],
    ])('%s: nothing in it is drawn by core', (_, request) => {
        void ask(request);
        const drawn = [...panel().querySelectorAll('button, input, textarea, select, [role="tab"]')];
        expect(drawn.length).toBeGreaterThan(2);
        expect(drawn.filter((el) => !el.closest('[data-aparte-role]'))).toEqual([]);
        expect(panel().innerHTML).not.toMatch(/aparte-(btn|field|tabs|menu|checkbox|radio|kbd|tag|n-)/);
    });
});

describe('the kit of the chat that asks', () => {
    beforeEach(() => { aparteGlobalConfig.setKit(aparteKit); });

    it('draws it, and not the page\'s', () => {
        chat.remove();
        const own = new AparteConfig();
        own.setKit(recording());
        newChat(own);
        void own.requestUserInput({ message: 'Which browser?', schema: BROWSERS }).catch(() => { /* taken away */ });
        expect(asks('button').map((b) => b['label'])).toContain('Firefox');
        expect(panel().querySelector('.aparte-btn')).toBeNull();
    });

    it('draws a panel an app built out of the page, once it is placed and has the focus', () => {
        const own = new AparteConfig();
        own.setKit(recording());
        const mine = newChat(own);
        for (const built of [buildElicitationPanel('Which browser?', BROWSERS, () => { /* read on submit */ }), buildApprovalPanel('Allow it?', APPROVAL.options, () => { /* read on submit */ })]) {
            mine.append(built.el);
            built.focus();
            expect(built.el.querySelector('.aparte-btn'), 'nothing left of the page\'s kit').toBeNull();
            expect(asked.filter((a) => !a.gone && built.el.contains(a.box)).length).toBeGreaterThan(2);
            built.el.remove();
        }
    });

    it('may change while the question is open: what is written stays, and is the answer', async () => {
        const answer = ask({ schema: BROWSERS });
        byName(panel(), 'button', 'Other…').click();
        write(byName(panel(), 'textbox', 'Custom answer'), 'Lynx');
        aparteGlobalConfig.setKit(null);
        await turn();
        expect(panel().querySelector('.aparte-btn')).toBeNull();
        expect(byName<HTMLInputElement>(panel(), 'textbox', 'Custom answer').value).toBe('Lynx');
        expect(byName(panel(), 'button', 'Other…').getAttribute('aria-expanded')).toBe('true');
        chat.querySelector<AparteComposer>('aparte-composer')!.submit();
        expect(await answer).toEqual({ action: 'accept', content: 'Lynx' });
    });
});

describe('what goes wrong costs no answer', () => {
    it('a kit that throws leaves the browser\'s button in its place', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* it says which kit failed */ });
        aparteGlobalConfig.setKit(library({ roles: { button: () => { throw new Error('no such component'); } } as unknown as AparteKit['roles'] }));
        const answer = ask(APPROVAL);
        byName(panel(), 'button', 'Go on').click();
        expect(await answer).toEqual({ action: 'accept', content: { option: 'yes' } });
    });

    it('a question that cannot be drawn is refused, and leaves the composer to the next one', async () => {
        aparteGlobalConfig.setKit(aparteKit);
        aparteGlobalConfig.setElicitationFieldRenderer(() => { throw new Error('my field is broken'); });
        await expect(ask({ schema: BROWSERS })).rejects.toThrow('my field is broken');
        expect(chat.querySelector<AparteComposer>('aparte-composer')!.panelActive).toBe(false);
        expect(panel()).toBeNull();
        aparteGlobalConfig.setElicitationFieldRenderer(null);
        const next = ask({ schema: BROWSERS });
        await turn();
        byName(panel(), 'button', /^Firefox/).click();
        expect(await next).toEqual({ action: 'accept', content: 'ff' });
    });

    it('asked in a chat put aside behind a tab, it is whole when the chat comes back', async () => {
        aparteGlobalConfig.setKit(aparteKit);
        const letGo = holdChat(chat);
        chat.remove();
        const answer = ask({ schema: BROWSERS, target: chat });
        await turn(150); // what is asked out of the page is let go of meanwhile
        document.body.append(chat);
        for (const name of [/^Chromium/, 'Other…', 'Hide for now', 'Skip']) byName(panel(), 'button', name); // each of them, once
        byName(panel(), 'button', /^Firefox/).click();
        expect(await answer).toEqual({ action: 'accept', content: 'ff' });
        letGo();
    });

    it('a kit whose buttons take the pointer again does not answer a click meant for what was there', () => {
        vi.useFakeTimers();
        aparteGlobalConfig.setKit(aparteKit);
        const built = buildApprovalPanel('Allow it?', APPROVAL.options, () => { /* read on submit */ });
        const settled = vi.fn();
        built.onSettle(settled);
        document.body.append(built.el);
        const click = (detail: number): void => { byName(built.el, 'button', 'Go on').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })); };
        click(1);
        expect(settled).not.toHaveBeenCalled();
        vi.advanceTimersByTime(500);
        click(1);
        expect(settled).toHaveBeenCalledTimes(1);
    });

    it('closed, it leaves no role behind', async () => {
        await turn(150);
        const before = mountedRoles().live;
        for (const request of [{ schema: BROWSERS }, { schema: { type: 'object' as const, properties: { a: BROWSERS, b: { type: 'boolean' as const } } } }, APPROVAL]) {
            const answer = ask(request);
            expect(mountedRoles().live).toBeGreaterThan(before);
            ended.at(-1)!.abort();
            await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
            expect(mountedRoles().live).toBe(before);
            nothingLeft();
        }
    });
});
