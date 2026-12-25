/**
 * `composerLayout`, the order of the parts of the message box, and `messageLayout`, how the messages
 * stand. The same test in the four wrappers.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { registerAllComponents } from '@aparte/core';
import AparteChat from '../AparteChat.vue';

registerAllComponents();
enableAutoUnmount(afterEach);

/** The parts of the box in the order the DOM has them, those of the row in brackets, what is under the box after a slash. */
const order = (container: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '');
    const shell = container.querySelector('.aparte-composer-shell')!;
    const inside = [...shell.children].map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : name(el)));
    // What stands under the box, after it.
    return [...inside, ...[...shell.parentElement!.querySelectorAll(':scope > .aparte-composer-shell ~ *')].map((el) => `/ ${name(el)}`)].join(' ');
};
const chat = (props: Record<string, unknown>, slots: Record<string, string> = {}) => mount(AparteChat, { props, slots, attachTo: document.body }).element as HTMLElement;
const editor = (container: Element) => container.querySelector<HTMLElement>('.aparte-ci-editor')!;

describe('the messages', () => {
    it('are laid out by the word on the root, and by none when nothing is said', async () => {
        const wrapper = mount(AparteChat, { props: { messageLayout: 'log' } });
        expect(wrapper.element.getAttribute('message-layout')).toBe('log');
        await wrapper.setProps({ messageLayout: 'bubbles' });
        expect(wrapper.element.getAttribute('message-layout')).toBe('bubbles');
        await wrapper.setProps({ messageLayout: undefined });
        expect(wrapper.element.hasAttribute('message-layout')).toBe(false);
    });
});

describe('the message box', () => {
    it('is one line with no toolbar, and the text over its row with one', () => {
        expect(order(chat({ attachments: true }))).toBe('attachments [add-attachment input send]');
        expect(order(chat({ attachments: true }, { toolbar: '<i></i>' }))).toBe('attachments input [add-attachment toolbar send]');
    });

    it('takes the layout it is given, and says it on the root', () => {
        const root = chat({ composerLayout: 'inline' }, { toolbar: '<i></i>' });
        expect(order(root)).toBe('[input toolbar send]');
        expect(root.getAttribute('composer-layout')).toBe('inline');
        expect(order(chat({ composerLayout: 'stacked' }))).toBe('input [send]');
        expect(order(chat({ attachments: true, composerLayout: 'under' }, { toolbar: '<i></i>' }))).toBe('attachments [add-attachment input send] / toolbar');
        expect(order(chat({ attachments: true, composerLayout: 'dock' }, { toolbar: '<i></i>' }))).toBe('attachments input [add-attachment toolbar send]');
    });

    it('keeps what is typed when the layout changes', async () => {
        const wrapper = mount(AparteChat, { props: { composerLayout: 'stacked' }, slots: { toolbar: '<i></i>' }, attachTo: document.body });
        const root = wrapper.element as HTMLElement;
        editor(root).textContent = 'Two words';
        editor(root).dispatchEvent(new Event('input', { bubbles: true }));
        for (const [composerLayout, parts] of [['under', '[input send] / toolbar'], ['dock', 'input [toolbar send]']] as const) {
            await wrapper.setProps({ composerLayout });
            expect(order(root)).toBe(parts);
            expect(editor(root).textContent).toBe('Two words');
        }
    });

    it('keeps what is typed, and the focus, when a toolbar comes and goes', async () => {
        const bar = ref(false);
        const root = mount(defineComponent({ setup: () => () => h(AparteChat, {}, bar.value ? { toolbar: () => h('i') } : {}) }), { attachTo: document.body }).element as HTMLElement;
        editor(root).textContent = 'Two words';
        editor(root).dispatchEvent(new Event('input', { bubbles: true }));
        editor(root).focus();
        bar.value = true;
        await nextTick();
        expect(order(root)).toBe('input [toolbar send]');
        expect(editor(root).textContent).toBe('Two words');
        expect(document.activeElement).toBe(editor(root));
        bar.value = false;
        await nextTick();
        expect(editor(root).textContent).toBe('Two words');
        expect((root.querySelector('aparte-composer') as unknown as { value: string }).value).toBe('Two words');
    });

    it('has what is above it in a box on its edges, and no box for nothing', () => {
        expect(chat({}, { 'above-composer': '<p>notice</p>' }).querySelector('.aparte-above-composer > p')?.textContent).toBe('notice');
        expect(chat({}).querySelector('.aparte-above-composer')).toBeNull();
    });
});
