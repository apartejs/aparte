// @vitest-environment jsdom
/** Our kit is made of classes: a chat that wears it carries nothing that mounts components. */
import { expect, it } from 'vitest';
import { aparteKit } from '../aparte-kit.js';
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
