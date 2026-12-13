// @vitest-environment jsdom
/**
 * `<aparte-reasoning-selector>` offers the levels the SELECTED model declares
 * (`AparteAIModel.reasoning`), with the app's labels, and nothing at all for a model that
 * declares none: it never offers a level nothing would send. A pick goes into the config the
 * next turns are sent with.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { AparteConfig, APARTE_DEFAULT_LOCALE, attachConfig } from '@aparte/core';
import type { AparteAIModel } from '@aparte/core';
import '../index.js';

const GPT_OSS: AparteAIModel = {
    id: 'gpt-oss', name: 'gpt-oss',
    reasoning: { options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'xhigh' }], default: 'medium' },
};
const BUDGETS: AparteAIModel = {
    id: 'claude', name: 'Claude',
    reasoning: { options: [{ value: 0, label: 'Off' }, { value: 8192, label: 'Long' }] },
};
const PLAIN: AparteAIModel = { id: 'plain', name: 'Plain' };

function mount(models: AparteAIModel[], selected: string, over: { fetched?: AparteAIModel[]; inComposer?: boolean; placeholder?: string } = {}) {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }),
        getModels: () => models,
        ...(over.fetched ? { fetchModels: async () => over.fetched } : {}),
    } as never);
    cfg.setModelConfig({ defaultProvider: 'p', defaultModel: selected });
    const host = document.createElement('div');
    attachConfig(host, cfg);
    const parent = over.inComposer ? document.createElement('aparte-composer') : host;
    if (over.inComposer) host.appendChild(parent);
    const picker = document.createElement('aparte-reasoning-selector');
    if (over.placeholder) picker.setAttribute('placeholder', over.placeholder);
    parent.appendChild(picker);
    document.body.appendChild(host);
    const select = () => picker.querySelector('aparte-select');
    // The combobox a screen reader meets: its name is what the picker is called.
    const name = () => picker.querySelector('[role="combobox"]')!.getAttribute('aria-label');
    const labels = () => Array.from(picker.querySelectorAll('aparte-option'), (o) => o.textContent);
    const pick = (index: number) => select()!.dispatchEvent(new CustomEvent('aparte-select-change', {
        bubbles: true, detail: { value: String(index), label: labels()[index], previousValue: select()!.getAttribute('value') ?? '' },
    }));
    return { cfg, picker, select, labels, pick, name };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('<aparte-reasoning-selector>', () => {
    it('is absent for a model that declares no level', () => {
        const { picker, select } = mount([PLAIN], 'plain');
        expect(picker.hidden).toBe(true);
        expect(select()).toBeNull();
    });

    it('lists the levels of the selected model with the app\'s labels, the value itself where there is none', () => {
        const { picker, labels, name } = mount([GPT_OSS], 'gpt-oss');
        expect(picker.hidden).toBe(false);
        expect(labels()).toEqual(['Low', 'Medium', 'xhigh']);
        expect(name()).toBe('Reasoning');
    });

    it('shows the model\'s default until a level is picked, and the pick after', () => {
        const { cfg, select, pick } = mount([GPT_OSS], 'gpt-oss');
        expect(select()!.getAttribute('value')).toBe('1');
        expect(cfg.getModelConfig().reasoning).toBeUndefined();
        pick(2);
        expect(cfg.getModelConfig().reasoning).toBe('xhigh');
        expect(select()!.getAttribute('value')).toBe('2');
    });

    it('writes a token budget back as a number', () => {
        const { cfg, pick } = mount([BUDGETS], 'claude');
        pick(1);
        expect(cfg.getModelConfig().reasoning).toBe(8192);
    });

    it('follows the selected model: another list, or nothing, and a pick the new model does not take is not shown', () => {
        const { cfg, picker, labels, select, pick } = mount([GPT_OSS, BUDGETS, PLAIN], 'gpt-oss');
        pick(2);
        cfg.setModelConfig({ defaultModel: 'claude' });
        expect(labels()).toEqual(['Off', 'Long']);
        expect(select()!.hasAttribute('value')).toBe(false);
        cfg.setModelConfig({ defaultModel: 'plain' });
        expect(picker.hidden).toBe(true);
        cfg.setModelConfig({ defaultModel: 'gpt-oss' });
        expect(select()!.getAttribute('value')).toBe('2');
    });

    it('appears when the fetched list that declares the levels arrives after it was mounted', async () => {
        const { cfg, picker, labels } = mount([], 'gpt-oss', { fetched: [GPT_OSS] });
        expect(picker.hidden).toBe(true);
        await cfg.refreshProviderModels('p');
        expect(picker.hidden).toBe(false);
        expect(labels()).toEqual(['Low', 'Medium', 'xhigh']);
    });

    it('follows the disabled of the composer it sits in', () => {
        const { picker, select } = mount([GPT_OSS], 'gpt-oss', { inComposer: true });
        const composer = picker.closest('aparte-composer')!;
        composer.setAttribute('disabled', '');
        composer.dispatchEvent(new CustomEvent('aparte-composer-change', { detail: {} }));
        expect(select()!.hasAttribute('disabled')).toBe(true);
    });

    it('names itself in the config\'s language', () => {
        const { cfg, name } = mount([GPT_OSS], 'gpt-oss');
        cfg.setLocale({ ...APARTE_DEFAULT_LOCALE, tag: 'fr-FR' });
        expect(name()).toBe('Raisonnement');
    });

    // The app's word is the one shown while nothing is picked: the picker is called what it shows
    // (WCAG 2.5.3), and a change of language leaves the app's word alone.
    it('is called by the app\'s placeholder, in every language', () => {
        const { cfg, name } = mount([BUDGETS], 'claude', { placeholder: 'Effort' });
        expect(name()).toBe('Effort');
        cfg.setLocale({ ...APARTE_DEFAULT_LOCALE, tag: 'fr-FR' });
        expect(name()).toBe('Effort');
    });
});
