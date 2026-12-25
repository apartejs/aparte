/** The levels of reasoning are a list the chat's kit draws: told what changes, never made again. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig, type AparteKit } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import { kit, seen, turn } from '../../../../core/src/roles/__tests__/fake-kit.js';
import '../aparte-reasoning-selector.js';

const levels = (...names: string[]) => ({ options: names.map((value) => ({ value, label: value.toUpperCase() })), default: names[0] });
let own: AparteKit | null | undefined;
beforeEach(() => {
    own = aparteGlobalConfig.getKit();
    const models = [{ id: 'thinks', name: 'Thinks', reasoning: levels('low', 'high') }, { id: 'other', name: 'Other', reasoning: levels('a', 'b', 'c') }, { id: 'plain', name: 'Plain' }];
    aparteGlobalConfig.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => models, chat: async () => '' } as never);
    aparteGlobalConfig.setModelConfig({ defaultProvider: 'p', defaultModel: 'thinks' });
});
afterEach(async () => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(own ?? null);
    await turn(150);
    expect(mountedRoles().stray).toEqual([]);
});
const mount = (parent: Element = document.body): HTMLElement => parent.appendChild(document.createElement('aparte-reasoning-selector'));

describe('the list of the levels', () => {
    it('stays open through another language, a placeholder and a setting that is not its own', async () => {
        const el = mount();
        const list = el.querySelector('aparte-select') as HTMLElement & { open: boolean };
        list.open = true;
        aparteGlobalConfig.extendLocale({ reasoningLevel: 'Raisonnement' });
        aparteGlobalConfig.setBubbleActions({ copy: true });
        await turn();
        expect(el.querySelector('aparte-select')).toBe(list);
        expect(list.open).toBe(true);
        expect(list.getAttribute('aria-label')).toBe('Raisonnement');
        el.setAttribute('placeholder', 'Effort');
        expect(list.open).toBe(true);
        expect(list.getAttribute('aria-label')).toBe('Effort');
        aparteGlobalConfig.resetLocale();
    });

    it('goes with a model that has none, giving its place back, and comes with one that has', () => {
        const el = mount();
        const before = mountedRoles().live;
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'p', defaultModel: 'plain' });
        expect(el.hidden).toBe(true);
        expect(el.childElementCount).toBe(0);
        expect(mountedRoles().live).toBe(before - 1);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'p', defaultModel: 'other' });
        expect(el.hidden).toBe(false);
        expect(el.querySelectorAll('aparte-option')).toHaveLength(3);
    });

    it('drawn by a component, it is told the level; one that does not exist is put back, and it follows its composer', () => {
        aparteGlobalConfig.setKit(kit());
        const composer = document.body.appendChild(document.createElement('aparte-composer'));
        mount(composer);
        const drawn = seen['select']!;
        expect(drawn.props).toMatchObject({ value: '0', hideLabel: true, emphasis: 'quiet', disabled: false });
        drawn.props['onValue']('1');
        expect(aparteGlobalConfig.getModelConfig().reasoning).toBe('high');
        expect(drawn.props['value']).toBe('1');
        drawn.props['onValue']('9');
        expect(drawn.props['value']).toBe('1');
        composer.setAttribute('disabled', '');
        expect(drawn.props['disabled']).toBe(true);
    });
});
