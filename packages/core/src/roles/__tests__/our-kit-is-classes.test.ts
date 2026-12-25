// @vitest-environment jsdom
/** Our kit is made of classes: a chat that wears it carries nothing that mounts components. */
import { expect, it } from 'vitest';
import { aparteKit } from '../../../../plugins/kit/src/kit.js';
import { fillButton } from '../fill.js';

it('no role is a component, and it has no engine', () => {
    expect(Object.entries(aparteKit.roles).filter(([, how]) => typeof how === 'function')).toEqual([]);
    expect(aparteKit.engine).toBeUndefined();
    expect(Object.keys(aparteKit.roles).sort()).toEqual(['actions', 'button', 'choice', 'dialog', 'field', 'menu', 'select', 'tabs']);
});

it('every class it gives is one of ours', () => {
    const { root } = aparteKit.roles.button as { root(p: unknown, box: HTMLElement): string };
    const worn = root(fillButton({ label: 'A', tone: 'danger', emphasis: 'solid', size: 'sm', shape: 'block', onAct() {} }), document.createElement('div'));
    expect(worn).toBe('aparte-btn aparte-btn--solid aparte-btn--danger aparte-btn--sm aparte-btn--block');
});

it('a tab is a word on a line, whoever asked for it: a choice among two or three is another role', () => {
    const { root } = aparteKit.roles.tabs as { root: unknown };
    const asked = { label: 'View', value: 'code', items: [], doneLabel: null, onValue() {} };
    for (const at of ['aparte-elic-steps', 'aparte-art-card__tabs', '']) {
        const box = Object.assign(document.createElement('div'), { className: at });
        expect(typeof root === 'function' ? root(asked, box) : root, at || 'an app\'s own').toBe('aparte-tabs aparte-tabs--underline');
    }
});
it('its list is named and labelled as it was asked', async () => {
    await import('../../../../plugins/kit/src/select/aparte-select.js');
    const { mountSelect } = await import('../select.js');
    document.body.innerHTML = '<div data-aparte-chat><div></div></div>';
    const box = document.querySelector<HTMLElement>('div > div')!;
    const ask = { label: 'Language', placeholder: 'Choose…', value: null, groups: [{ id: 'g', options: [{ value: 'fr', label: 'French' }] }], onValue() {} };
    const handle = mountSelect(box, ask, { owner: box });
    expect(box.querySelector('.aparte-field-label')!.textContent).toBe('Language');
    expect(box.querySelector('[role="combobox"]')!.getAttribute('aria-label')).toContain('Language');
    handle.update({ ...ask, hideLabel: true });
    expect(box.querySelector('.aparte-field-label')).toBeNull();
    expect(box.querySelector('[role="combobox"]')!.getAttribute('aria-label')).toContain('Language');
    handle.destroy();
});
