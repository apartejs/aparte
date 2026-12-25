// @vitest-environment jsdom
/**
 * Continue, the arrows of the versions, why a thumb went down and the actions of a checkpoint are
 * asked of the chat's kit. What a person gets is the same whoever draws them: one press acts once,
 * what leaves gives its place back, and the focus stays on what had it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../aparte-chat-bubble.js';
import '../../viewport/aparte-chat-viewport.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { mountedRoles } from '../../../kit.js';
import { byName, focusName, nameOf, nothingLeft } from '../../../__tests__/role-hooks.js';
import { kit, seen, turn } from '../../../roles/__tests__/fake-kit.js';
import type { AparteContextSummary, AparteSegment } from '../../../types/index.js';

type Bubble = HTMLElement & {
    setSiblings(count: number, index: number): void;
    setContextSummary(summary: AparteContextSummary | null): void;
    setFinishReason(reason: string | undefined): void;
    setSegments(segments: AparteSegment[]): void;
};
const mount = (attrs: Record<string, string> = {}): Bubble => {
    const bubble = document.createElement('aparte-chat-bubble') as Bubble;
    for (const [name, value] of Object.entries({ 'data-role': 'assistant', 'message-id': 'a1', content: 'Words', ...attrs })) bubble.setAttribute(name, value);
    document.body.append(bubble);
    return bubble;
};
const heard = (type: string): unknown[] => {
    const all: unknown[] = [];
    document.body.addEventListener(type, (e) => all.push((e as CustomEvent).detail));
    return all;
};
const live = (): number => mountedRoles().live;
/** A role is given back at the end of the turn, and an owner that left is looked for a tenth of a second later. */
const settled = (): Promise<void> => turn(150);

const ours = aparteGlobalConfig.getKit() ?? null;
beforeEach(() => { document.body.replaceWith(document.createElement('body')); });
afterEach(async () => {
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(ours);
    document.body.innerHTML = '';
    await settled();
    nothingLeft();
});

describe('the arrows of the versions', () => {
    it('one press is one step, on the arrow or on what wears its class', () => {
        const bubble = mount();
        bubble.setSiblings(3, 1);
        const steps = heard('aparte-branch-navigate');
        byName(bubble, 'button', 'Previous response').click();
        expect(steps).toMatchObject([{ messageId: 'a1', direction: 'prev' }]);
        bubble.querySelector<HTMLElement>('.aparte-branch-next')!.click();
        expect(steps).toHaveLength(2);
        expect(steps[1]).toMatchObject({ direction: 'next' });
    });

    it('are asked for with a second version, and given back with it', () => {
        const bubble = mount();
        const before = live();
        expect(bubble.querySelector('.aparte-branch-prev button')).toBeNull();
        bubble.setSiblings(2, 0);
        expect(live()).toBe(before + 2);
        bubble.setSiblings(1, 0);
        expect(live()).toBe(before);
    });

    it('leave the focus in the message when the last one goes off under it', () => {
        const bubble = mount();
        bubble.setSiblings(2, 0);
        byName(bubble, 'button', 'Next response').focus();
        bubble.setSiblings(2, 1);
        expect(bubble.contains(document.activeElement)).toBe(true);
    });

    describe('in a frame the app wrote', () => {
        const frame = (prev: string, next: string): string => `<div class="aparte-message"><div class="aparte-message-content"><div class="aparte-segments"></div><div class="aparte-content"></div></div>
            <div class="aparte-branch-picker">${prev}<span class="aparte-branch-label"></span>${next}</div><div class="aparte-action-bar"></div></div>`;
        it.each([
            ['a button', '<button type="button" class="aparte-branch-prev"></button>', '<button type="button" class="aparte-branch-next">›</button>'],
            ['an element with a content of its own', '<span class="aparte-branch-prev">‹</span>', '<a class="aparte-branch-next"><i>next</i></a>'],
            ['a web component, which draws itself', '<x-icon-button class="aparte-branch-prev"></x-icon-button>', '<div role="button" class="aparte-branch-next"></div>'],
        ])('%s stays the app\'s, and steps once', (_what, prev, next) => {
            aparteGlobalConfig.setBubbleShellRenderer(() => frame(prev, next));
            const bubble = mount();
            bubble.setSiblings(3, 1);
            const steps = heard('aparte-branch-navigate');
            for (const way of ['prev', 'next']) {
                const own = bubble.querySelector<HTMLElement>(`.aparte-branch-${way}`)!;
                expect(own.hasAttribute('data-aparte-role')).toBe(false);
                own.click();
            }
            expect(steps).toMatchObject([{ direction: 'prev' }, { direction: 'next' }]);
        });

        it('a place left empty is the kit\'s: it has its name, in the language of the chat', () => {
            aparteGlobalConfig.setBubbleShellRenderer(() => frame('<span class="aparte-branch-prev"></span>', '<span class="aparte-branch-next"></span>'));
            const bubble = mount();
            bubble.setSiblings(3, 1);
            const steps = heard('aparte-branch-navigate');
            byName(bubble, 'button', 'Next response').click();
            expect(steps).toMatchObject([{ direction: 'next' }]);
            aparteGlobalConfig.extendLocale({ nextResponse: 'Réponse suivante' });
            expect(nameOf(bubble.querySelector('.aparte-branch-next button')!)).toBe('Réponse suivante');
        });
    });
});

describe('Continue', () => {
    beforeEach(() => {
        aparteGlobalConfig.registerAIProvider({ id: 'writes', getMetadata: () => ({ id: 'writes', name: 'writes' }), getModels: () => [], continueRequest: () => null } as never);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'writes', defaultModel: 'm' });
    });
    const cut = (): Bubble => {
        const bubble = mount();
        bubble.setSegments([{ id: 's1', type: 'text', content: 'Once upon a' } as AparteSegment]);
        bubble.setFinishReason('length');
        return bubble;
    };

    it('sends once, pressed or by a script that knows its place', () => {
        const bubble = cut();
        const sent = heard('aparte-continue');
        byName(bubble, 'button', 'Continue').click();
        expect(sent).toHaveLength(1);
        bubble.querySelector<HTMLElement>('[data-action="continue"]')!.click();
        expect(sent).toHaveLength(2);
    });

    it('pressed from the keyboard, leaves the focus in the message when its note goes', () => {
        aparteGlobalConfig.setBubbleActions({ copy: true });
        const bubble = cut();
        const button = byName(bubble, 'button', 'Continue');
        button.focus();
        button.click();
        bubble.setFinishReason('stop');
        expect(bubble.querySelector('.aparte-finish-note')).toBeNull();
        expect(bubble.contains(document.activeElement)).toBe(true);
    });

    it('leaves the note alone, and nothing behind it, when the provider that writes cannot', () => {
        const bubble = cut();
        const before = live();
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'another', defaultModel: 'm' });
        expect(bubble.querySelector('.aparte-finish-note')!.textContent).toBe("Cut off at the model's length limit.");
        expect(live()).toBe(before - 1);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'writes', defaultModel: 'm' });
        expect(byName(bubble, 'button', 'Continue')).toBeTruthy();
        bubble.setFinishReason('stop');
        expect(bubble.querySelector('.aparte-finish-note')).toBeNull();
        expect(live()).toBe(before - 1);
    });
});

const summary: AparteContextSummary = { summary: 'What came before.', count: 12, createdAt: 10 };

describe('the actions of a checkpoint', () => {
    it('the one with the focus keeps it, however many times the line is drawn again', async () => {
        const bubble = mount({ 'data-role': 'user' });
        bubble.setContextSummary(summary);
        const before = live();
        byName(bubble, 'button', 'Restore').focus();
        for (let count = 1; count <= 5; count++) {
            bubble.setContextSummary({ ...summary, count });
            expect(focusName()).toBe('Restore');
            expect(document.activeElement!.isConnected).toBe(true);
        }
        await settled();
        expect(live(), 'the lines before it gave their places back').toBe(before);
    });

    it('answer a component that acts on the key itself, with no click', () => {
        aparteGlobalConfig.setKit(kit());
        const bubble = mount({ 'data-role': 'user' });
        bubble.setContextSummary(summary);
        (seen['button']!.props['onAct'] as () => void)(); // the last one drawn: Restore
        expect(bubble.querySelector('.aparte-checkpoint__question')).not.toBeNull();
    });

    it('the question names the group of its two answers', () => {
        const bubble = mount({ 'data-role': 'user' });
        bubble.setContextSummary(summary);
        byName(bubble, 'button', 'Restore').click();
        const group = byName(bubble, 'button', 'Cancel').closest('[role="group"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Send the original messages to the model again?');
        expect(group.contains(byName(bubble, 'button', 'Restore'))).toBe(true);
    });
});

describe('why a thumb went down', () => {
    const asked = (): Bubble => {
        aparteGlobalConfig.setBubbleActions({ feedback: true, feedbackReasons: ['Wrong', 'Too long'] });
        const bubble = mount();
        bubble.querySelector<HTMLElement>('[data-action="feedback-negative"]')!.click();
        return bubble;
    };

    it('follows the language, and the focus stays on the reason that had it', () => {
        const bubble = asked();
        byName(bubble, 'button', 'Too long').focus();
        aparteGlobalConfig.extendLocale({ feedbackReasonTitle: 'Pourquoi ?', feedbackReasonDismiss: 'Pas maintenant' });
        expect(byName(bubble, 'button', 'Pas maintenant')).toBeTruthy();
        expect(bubble.querySelector('.aparte-feedback-reasons')!.getAttribute('aria-label')).toBe('Pourquoi ?');
        expect(focusName()).toBe('Too long');
    });

    it('answered from the keyboard, leaves the focus in the message', () => {
        const bubble = asked();
        const reason = byName(bubble, 'button', 'Wrong');
        reason.focus();
        reason.click();
        expect(bubble.querySelector('.aparte-feedback-reasons')).toBeNull();
        expect(bubble.contains(document.activeElement)).toBe(true);
    });
});

it('a message taken out of the page and put back later has its buttons again', async () => {
    aparteGlobalConfig.setBubbleActions({ feedback: true, feedbackReasons: ['Wrong'] });
    aparteGlobalConfig.registerAIProvider({ id: 'writes', getMetadata: () => ({ id: 'writes', name: 'writes' }), getModels: () => [], continueRequest: () => null } as never);
    aparteGlobalConfig.setModelConfig({ defaultProvider: 'writes', defaultModel: 'm' });
    const bubble = mount();
    bubble.setSegments([{ id: 's1', type: 'text', content: 'Once upon a' } as AparteSegment]);
    bubble.setFinishReason('length');
    bubble.setSiblings(3, 1);
    bubble.setContextSummary(summary);
    bubble.querySelector<HTMLElement>('[data-action="feedback-negative"]')!.click();
    const names = (): string[] => [...bubble.querySelectorAll('button')].map(nameOf);
    const before = names();
    expect(before).toEqual(expect.arrayContaining(['Continue', 'Previous response', 'Next response', 'Show summary', 'Restore', 'Wrong', 'Not now']));
    bubble.remove();
    await settled();
    expect(live()).toBe(0);
    document.body.append(bubble);
    expect(names()).toEqual(before);
    const steps = vi.fn();
    document.body.addEventListener('aparte-branch-navigate', steps);
    byName(bubble, 'button', 'Next response').click();
    expect(steps).toHaveBeenCalledTimes(1);
});
