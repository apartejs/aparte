// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { aparteGlobalConfig, AparteConfig, attachConfig, detachConfig, releaseDeferredHydration } from '@aparte/core';
import type { AparteAIProvider, AparteModelChangeEventDetail } from '@aparte/core';
import './aparte-model-selector.js';

/**
 * A provider whose `/models` answers after `delayMs` — the shape that made the
 * dropdown's order a race. A local server waking up is slow; a CDN is not.
 */
function slowProvider(id: string, modelName: string, delayMs: number): AparteAIProvider {
    return {
        id,
        getMetadata: () => ({ id, name: `Provider ${id}` }),
        getModels: () => [{ id: `${id}-model`, name: modelName }],
        fetchModels: async () => {
            await new Promise((r) => setTimeout(r, delayMs));
            return [{ id: `${id}-model`, name: modelName }];
        },
    } as unknown as AparteAIProvider;
}

function fakeProvider(id: string, modelName: string): AparteAIProvider {
    return {
        id,
        getMetadata: () => ({ id, name: `Provider ${id}` }),
        getModels: () => [{ id: `${id}-model`, name: modelName }],
        fetchModels: async () => [{ id: `${id}-model`, name: modelName }],
    } as unknown as AparteAIProvider;
}

async function mountSelector(host: HTMLElement): Promise<HTMLElement> {
    const selector = document.createElement('aparte-model-selector');
    host.appendChild(selector);
    document.body.appendChild(host);
    // connectedCallback is async (loads provider models) — wait for options.
    await vi.waitFor(() => {
        expect(selector.querySelector('aparte-option')).toBeTruthy();
    });
    return selector;
}

describe('aparte-model-selector', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        aparteGlobalConfig.reset();
    });

    it('registers the custom element', () => {
        expect(customElements.get('aparte-model-selector')).toBeDefined();
    });

    it('a language switch moves the placeholder, and moves nothing else', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('delta', 'Delta One'));
        // The model config must MATCH the element's selection, because that is the
        // only state in which its subscription guard returns early — and returning
        // early is what used to swallow a language change. With the two out of step
        // the element re-renders wholesale anyway and this would prove nothing.
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'delta', defaultModel: 'delta-model' });
        const sel = await mountSelector(document.createElement('div'));
        await new Promise((r) => setTimeout(r, 20));
        const select = sel.querySelector('aparte-select')!;
        expect(select.getAttribute('placeholder')).toBe('Select a model...');

        // Count what the switch touches, rather than asserting node identity: the
        // claim is "one attribute, no option rebuilt", and a mutation record is the
        // only thing that can say so. Measured with the fix removed, this list is
        // EMPTY — the placeholder simply stayed English. What follows the attribute
        // is the select's OWN re-labelling (its trigger name, its width sizer), which
        // this test used to forbid — and by forbidding it, it certified an attribute
        // the select never read: the visible label and the combobox's name stayed
        // English while the attribute said French.
        const touched: string[] = [];
        const rebuilt: Node[] = [];
        const obs = new MutationObserver((records) => {
            for (const r of records) {
                touched.push(r.type === 'attributes'
                    ? `attr:${r.attributeName}`
                    : `child:+${r.addedNodes.length}/-${r.removedNodes.length}`);
                if (r.type === 'childList') {
                    for (const n of [...r.addedNodes, ...r.removedNodes]) {
                        if (n instanceof Element && /^APARTE-OPT/.test(n.tagName)) rebuilt.push(n);
                    }
                }
            }
        });
        obs.observe(sel, { childList: true, subtree: true, attributes: true });

        aparteGlobalConfig.setLocale({
            ...aparteGlobalConfig.getLocale(),
            modelSelectorPlaceholder: 'Choisir un modèle…',
        });
        await new Promise((r) => setTimeout(r, 20));
        obs.disconnect();

        expect(select.getAttribute('placeholder')).toBe('Choisir un modèle…');
        expect(touched).toContain('attr:placeholder');
        expect(rebuilt, 'no option or group is rebuilt by a language switch').toEqual([]);
        // The half the attribute alone could not prove: the select re-reads it.
        expect(select.querySelector('.aparte-select-trigger')?.getAttribute('aria-label')).toBe('Choisir un modèle…');
    });

    // `disabled` (UI audit LOT 9). The element had no such attribute, so inside a
    // disabled composer — the send button greyed, the field inert — the model picker
    // stayed fully operable: a control the user could work while everything around it
    // said "not now".
    it('waits inside a defer-hydration root, and draws once it is released', async () => {
        // A server-rendered toolbar: the framework hydrates the empty tag it sent, so the
        // picker must not draw into it before the wrapper releases the chat.
        aparteGlobalConfig.registerAIProvider(fakeProvider('theta', 'Theta One'));
        const root = document.createElement('div');
        root.setAttribute('defer-hydration', '');
        const sel = document.createElement('aparte-model-selector');
        root.appendChild(sel);
        document.body.appendChild(root);
        await new Promise((r) => setTimeout(r, 20));
        expect(sel.childElementCount).toBe(0);
        releaseDeferredHydration(root);
        await vi.waitFor(() => expect(sel.querySelector('aparte-option')).toBeTruthy());
    });

    it('disabled on the element reaches the select, both ways', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('zeta', 'Zeta One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'zeta', defaultModel: 'zeta-model' });
        const sel = await mountSelector(document.createElement('div'));
        const select = sel.querySelector('aparte-select')!;

        sel.setAttribute('disabled', '');
        expect(select.hasAttribute('disabled')).toBe(true);
        sel.removeAttribute('disabled');
        expect(select.hasAttribute('disabled')).toBe(false);
    });

    it('disabled survives the in-place re-render another attribute triggers', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('eta', 'Eta One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'eta', defaultModel: 'eta-model' });
        const sel = await mountSelector(document.createElement('div'));
        const select = sel.querySelector('aparte-select')!;
        sel.setAttribute('disabled', '');
        expect(select.hasAttribute('disabled')).toBe(true);

        // Any observed attribute re-renders; with a select already mounted that is the
        // non-destructive branch, which rewrites the select's attributes one by one.
        sel.setAttribute('searchable', '');

        expect(sel.querySelector('aparte-select')).toBe(select);
        expect(select.hasAttribute('searchable')).toBe(true);
        expect(select.hasAttribute('disabled')).toBe(true);
    });

    it("inside a composer, follows the composer's own disabled state", async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('iota', 'Iota One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'iota', defaultModel: 'iota-model' });
        const composer = document.createElement('aparte-composer');
        const sel = await mountSelector(composer);
        const select = sel.querySelector('aparte-select')!;
        expect(select.hasAttribute('disabled')).toBe(false);

        composer.setAttribute('disabled', '');
        await new Promise((r) => setTimeout(r, 0));
        expect(select.hasAttribute('disabled')).toBe(true);

        composer.removeAttribute('disabled');
        await new Promise((r) => setTimeout(r, 0));
        expect(select.hasAttribute('disabled')).toBe(false);
    });

    it('but an explicit placeholder attribute still wins over the locale', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('epsilon', 'Epsilon One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'epsilon', defaultModel: 'epsilon-model' });
        const host = document.createElement('div');
        const sel = document.createElement('aparte-model-selector');
        sel.setAttribute('placeholder', 'Pick your engine');
        host.appendChild(sel);
        document.body.appendChild(host);
        await vi.waitFor(() => { expect(sel.querySelector('aparte-option')).toBeTruthy(); });

        aparteGlobalConfig.setLocale({
            ...aparteGlobalConfig.getLocale(),
            modelSelectorPlaceholder: 'Choisir un modèle…',
        });
        await new Promise((r) => setTimeout(r, 20));

        // The app's own copy, in whatever language it chose.
        expect(sel.querySelector('aparte-select')!.getAttribute('placeholder')).toBe('Pick your engine');
    });

    it('renders each provider → model into the dropdown', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('gamma', 'Gamma One'));
        const sel = await mountSelector(document.createElement('div'));
        expect(sel.querySelector('aparte-select')).toBeTruthy();
        expect(sel.textContent).toContain('Gamma One');
    });

    it('escapes a hostile remote model name (XSS) instead of injecting it', async () => {
        // A model whose `name` came from a hostile/aggregating /models endpoint.
        aparteGlobalConfig.registerAIProvider(fakeProvider('gamma', '<img src=x onerror=alert(1)>'));
        const sel = await mountSelector(document.createElement('div'));

        // No live <img>/<script> element must exist — the payload is inert text.
        expect(sel.querySelector('img')).toBeNull();
        expect(sel.querySelector('script')).toBeNull();
        // The option carries the literal string as its text, not as markup.
        expect(sel.textContent).toContain('<img src=x onerror=alert(1)>');
    });

    it('emits aparte-model-change on a programmatic selection', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('gamma', 'Gamma One'));
        const sel = await mountSelector(document.createElement('div'));

        const detail = await new Promise<AparteModelChangeEventDetail>((res) => {
            sel.addEventListener('aparte-model-change', (e) => {
                res((e as CustomEvent<AparteModelChangeEventDetail>).detail);
            });
            (sel as unknown as { setSelection(p: string, m: string): void })
                .setSelection('gamma', 'gamma-model');
        });

        expect(detail.providerId).toBe('gamma');
        expect(detail.modelId).toBe('gamma-model');
    });

    // ── per-instance config resolution ──────────────────────────────────────

    it('reads providers from the nearest instance config, not the global', async () => {
        const cfgA = new AparteConfig();
        const cfgB = new AparteConfig();
        cfgA.registerAIProvider(fakeProvider('alpha', 'Alpha One'));
        cfgB.registerAIProvider(fakeProvider('beta', 'Beta One'));

        const hostA = document.createElement('div');
        const hostB = document.createElement('div');
        attachConfig(hostA, cfgA);
        attachConfig(hostB, cfgB);

        const selA = await mountSelector(hostA);
        const selB = await mountSelector(hostB);

        expect(selA.textContent).toContain('Alpha One');
        expect(selA.textContent).not.toContain('Beta One');
        expect(selB.textContent).toContain('Beta One');
        expect(selB.textContent).not.toContain('Alpha One');

        // The global singleton was never touched.
        expect(aparteGlobalConfig.getAIProviders()).toHaveLength(0);

        detachConfig(hostA);
        detachConfig(hostB);
    });

    it('persists the selection into ITS config instance only', async () => {
        const cfgA = new AparteConfig();
        cfgA.registerAIProvider(fakeProvider('alpha', 'Alpha One'));
        const hostA = document.createElement('div');
        attachConfig(hostA, cfgA);

        const selA = await mountSelector(hostA);
        selA.setAttribute('persist', '');
        (selA as unknown as { setSelection(p: string, m: string): void })
            .setSelection('alpha', 'alpha-model');

        expect(cfgA.getModelConfig().defaultProvider).toBe('alpha');
        expect(cfgA.getModelConfig().defaultModel).toBe('alpha-model');
        // Global stays empty — the write went to the instance.
        expect(aparteGlobalConfig.getModelConfig().defaultProvider).toBeUndefined();

        detachConfig(hostA);
    });

    // ─── a re-render must not undo a user's pick ─────────────────────────────
    //
    // Written while chasing a CI flake where the request carried the default model
    // instead of the selected one. It did NOT reproduce it: a render queues
    // `select.value = <captured>`, but that write does not emit a change, so it
    // cannot revert the config. The flake's cause is elsewhere (the lost keyboard
    // highlight, fixed in `aparte-select`).
    //
    // Kept because the invariant is worth holding on its own: whatever a render has
    // queued, the last word belongs to the user's pick.
    describe('a queued re-render vs a fresh selection', () => {
        /** Two providers so the list has more than one option to move between. */
        const twoProviders = (): void => {
            aparteGlobalConfig.registerAIProvider(fakeProvider('alpha', 'Alpha One'));
            aparteGlobalConfig.registerAIProvider(fakeProvider('beta', 'Beta One'));
        };

        /** Drive the select the way a click or Enter does. */
        const selectValue = (sel: HTMLElement, value: string): void => {
            sel.querySelector('aparte-select')?.dispatchEvent(
                new CustomEvent('aparte-select-change', {
                    bubbles: true,
                    detail: { value },
                }),
            );
        };

        // Two macrotask yields rather than a 10ms bet: the render this waits for is
        // scheduled as a macrotask, so ordering is what matters, not elapsed time.
        const flush = async (): Promise<void> => {
            await new Promise((r) => setTimeout(r, 0));
            await new Promise((r) => setTimeout(r, 0));
        };

        it("keeps the model the user picked, even when a render was already in flight", async () => {
            twoProviders();
            const sel = await mountSelector(document.createElement('div'));
            sel.setAttribute('auto-select', '');
            sel.setAttribute('persist', '');
            await flush();

            // A render starts (anything that re-renders: a config change, a new
            // attribute, a refreshed model list)…
            sel.setAttribute('placeholder', 'pick one');
            // …and the user selects the OTHER model before its queued work runs.
            selectValue(sel, 'beta::beta-model');
            await flush();

            expect(aparteGlobalConfig.getModelConfig().defaultModel).toBe('beta-model');
            expect(aparteGlobalConfig.getModelConfig().defaultProvider).toBe('beta');
        });

        it('does not fire a change that puts the previous model back', async () => {
            twoProviders();
            const sel = await mountSelector(document.createElement('div'));
            sel.setAttribute('auto-select', '');
            sel.setAttribute('persist', '');
            await flush();

            const seen: string[] = [];
            sel.addEventListener('aparte-model-change', (e) => {
                seen.push((e as CustomEvent<AparteModelChangeEventDetail>).detail.modelId);
            });

            sel.setAttribute('placeholder', 'pick one');
            selectValue(sel, 'beta::beta-model');
            await flush();

            // Whatever the sequence, the LAST thing anyone hears must be the pick.
            expect(seen.at(-1)).toBe('beta-model');
        });

        it('auto-selects the FIRST registered provider, not the fastest to answer', async () => {
            // The order an app registers providers in is the only lever it has over
            // what `auto-select` lands on. The fetches run in parallel, so filling
            // the list on completion made that lever a race — and the provider most
            // likely to win a race is a cloud endpoint, i.e. the one that costs
            // money. Here the first registered is 30ms slower than the second.
            aparteGlobalConfig.registerAIProvider(
                slowProvider('local', 'Local One', 30),
                fakeProvider('cloud', 'Cloud One'),
            );

            const sel = await mountSelector(document.createElement('div'));
            sel.setAttribute('auto-select', '');
            sel.setAttribute('persist', '');
            await vi.waitFor(() => {
                expect(aparteGlobalConfig.getModelConfig().defaultModel).toBeTruthy();
            });

            expect(aparteGlobalConfig.getModelConfig().defaultProvider).toBe('local');
            expect(aparteGlobalConfig.getModelConfig().defaultModel).toBe('local-model');
        });
    });
});

/**
 * The mount order every wrapper actually produces.
 *
 * `mountSelector` above attaches the boundary FIRST, which is the one ordering no
 * wrapper produces: all four call `AparteChatHost.bind()` — which runs
 * `attachConfig` — from a post-mount hook. So the selector connects, caches the
 * global config, and only then does the instance boundary appear above it. Its two
 * per-instance tests passed over that hole for exactly that reason.
 */
describe('aparte-model-selector — boundary attached AFTER mount (every wrapper)', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        aparteGlobalConfig.reset();
    });

    it('serves the instance config providers, not the global ones', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('global', 'Global Model'));

        // 1. the element connects with no boundary above it
        const host = document.createElement('div');
        const selector = await mountSelector(host);
        expect(selector.textContent, 'it starts on the global, correctly').toContain('Global Model');

        // 2. then bind() attaches the instance config
        const instance = new AparteConfig();
        instance.registerAIProvider(fakeProvider('scoped', 'Scoped Model'));
        attachConfig(host, instance);

        await vi.waitFor(() => {
            expect(selector.textContent, 'the chat was given its own providers').toContain('Scoped Model');
            // Inside the same wait: the select keeps a hidden copy of every label (its
            // width stack), rebuilt by its own observer a microtask after the options
            // change — the offered options are already the scoped ones.
            expect(selector.textContent, 'and must not still offer the global ones').not.toContain('Global Model');
        });
    });

    it('a slow global load that lands after the instance config does not overwrite it', async () => {
        // The wrapper order with a global /models that is slow to answer: the element
        // connects and starts loading the global, bind() attaches the instance before that
        // load is back, the instance load finishes first — and the global one lands last.
        aparteGlobalConfig.registerAIProvider(slowProvider('global', 'Global Model', 60));
        const host = document.createElement('div');
        const selector = document.createElement('aparte-model-selector');
        host.appendChild(selector);
        document.body.appendChild(host);

        const instance = new AparteConfig();
        instance.registerAIProvider(fakeProvider('scoped', 'Scoped Model'));
        attachConfig(host, instance);

        await vi.waitFor(() => expect(selector.textContent).toContain('Scoped Model'));
        await new Promise((r) => setTimeout(r, 120));   // the global load has landed by now
        expect(selector.querySelector('aparte-option[value="scoped::scoped-model"]'), 'still the chat\'s models').toBeTruthy();
        expect(selector.querySelector('aparte-option[value="global::global-model"]'), 'never the stale ones').toBeNull();
        detachConfig(host);
    });

    it('stops listening to the config it left behind', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('global', 'Global Model'));
        const host = document.createElement('div');
        const selector = await mountSelector(host);

        const instance = new AparteConfig();
        instance.registerAIProvider(fakeProvider('scoped', 'Scoped Model'));
        attachConfig(host, instance);
        await vi.waitFor(() => expect(selector.textContent).toContain('Scoped Model'));

        // A change on the config it no longer resolves must not reach it.
        aparteGlobalConfig.registerAIProvider(fakeProvider('late', 'Late Global Model'));
        await new Promise((r) => setTimeout(r, 0));
        expect(selector.textContent).not.toContain('Late Global Model');

        detachConfig(host);
    });
});

describe('aparte-model-selector — providers that arrive late', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        aparteGlobalConfig.reset();
    });

    it('lists providers registered right after it connected (a static import beside the registration)', async () => {
        // The order a bundler produces: the element connects first, the providers are
        // registered by the same module a tick later, while the first load is in flight.
        const sel = document.createElement('aparte-model-selector');
        document.body.appendChild(sel);
        aparteGlobalConfig.registerAIProvider(fakeProvider('late', 'Late One'));
        await vi.waitFor(() => { expect(sel.textContent).toContain('Late One'); });
    });

    it('lists a provider added after mount even when a model is already selected', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('first', 'First One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'first', defaultModel: 'first-model' });
        const sel = await mountSelector(document.createElement('div'));
        aparteGlobalConfig.registerAIProvider(fakeProvider('second', 'Second One'));
        await vi.waitFor(() => { expect(sel.textContent).toContain('Second One'); });
        expect(sel.textContent).toContain('First One');
    });

    it('lists a provider that only has a fixed getModels() list', async () => {
        aparteGlobalConfig.registerAIProvider({
            id: 'fixed',
            getMetadata: () => ({ id: 'fixed', name: 'Fixed' }),
            getModels: () => [{ id: 'f1', name: 'Fixed Model' }],
        } as unknown as AparteAIProvider);
        const sel = await mountSelector(document.createElement('div'));
        expect(sel.textContent).toContain('Fixed Model');
    });

    it('without persist, keeps the pick the person made through an unrelated config change', async () => {
        aparteGlobalConfig.registerAIProvider(fakeProvider('alpha', 'Alpha One'), fakeProvider('beta', 'Beta One'));
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'alpha', defaultModel: 'alpha-model' });
        const sel = await mountSelector(document.createElement('div')) as HTMLElement & { providerId: string | null };
        await vi.waitFor(() => { expect(sel.textContent).toContain('Beta One'); });

        // The person picks beta; with no `persist`, nothing is written to the config.
        sel.querySelector('aparte-select')!.dispatchEvent(new CustomEvent('aparte-select-change', { detail: { value: 'beta::beta-model' } }));
        expect(sel.providerId).toBe('beta');

        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), modelSelectorPlaceholder: 'Choisir' });
        await new Promise((r) => setTimeout(r, 20));
        expect(sel.providerId, 'a language switch is not someone choosing a model').toBe('beta');

        // The config's own selection moving is someone choosing (an onboarding flow): followed.
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'beta', defaultModel: 'beta-model' });
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'alpha', defaultModel: 'alpha-model' });
        await vi.waitFor(() => { expect(sel.providerId).toBe('alpha'); });
    });
});

/*
 * A model's metadata under its name. `AparteAIModel` carries `description` and `contextWindow`
 * and nothing showed them; `details` does, on a second line the trigger leaves out.
 */
describe('aparte-model-selector details', () => {
    afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.reset(); });

    function described(id: string): AparteAIProvider {
        const model = { id: `${id}-model`, name: 'Big One', description: 'Long documents', contextWindow: 128000 };
        return {
            id,
            getMetadata: () => ({ id, name: `Provider ${id}` }),
            getModels: () => [model],
            fetchModels: async () => [model],
        } as unknown as AparteAIProvider;
    }

    it('shows the description and the context window under the name, and the trigger the name alone', async () => {
        aparteGlobalConfig.registerAIProvider(described('kappa'));
        const host = document.createElement('div');
        const selector = document.createElement('aparte-model-selector');
        selector.setAttribute('details', '');
        selector.setAttribute('auto-select', '');
        host.appendChild(selector);
        document.body.appendChild(host);
        await vi.waitFor(() => expect(selector.querySelector('.aparte-option__meta')).toBeTruthy());
        const meta = selector.querySelector('.aparte-option__meta')!.textContent ?? '';
        expect(meta).toContain('Long documents');
        expect(meta).toMatch(/128\s?K context/i);
        await vi.waitFor(() => expect(selector.querySelector('.aparte-select-label-text')?.textContent?.trim()).toBe('Big One'));
    });

    it('shows nothing more without the attribute', async () => {
        aparteGlobalConfig.registerAIProvider(described('lambda'));
        const selector = await mountSelector(document.createElement('div'));
        expect(selector.querySelector('.aparte-option__meta')).toBeNull();
    });
});

describe('aparte-model-selector details, live', () => {
    afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.reset(); });

    it('follows a language switch', async () => {
        const model = { id: 'mu-model', name: 'Big One', contextWindow: 128000 };
        aparteGlobalConfig.registerAIProvider({
            id: 'mu', getMetadata: () => ({ id: 'mu', name: 'Provider mu' }),
            getModels: () => [model], fetchModels: async () => [model],
        } as unknown as AparteAIProvider);
        const selector = document.createElement('aparte-model-selector');
        selector.setAttribute('details', '');
        document.body.appendChild(selector);
        await vi.waitFor(() => expect(selector.querySelector('.aparte-option__meta')).toBeTruthy());
        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), modelContextWindow: '{n} de contexte' });
        await vi.waitFor(() => expect(selector.querySelector('.aparte-option__meta')?.textContent).toMatch(/de contexte/));
    });

    it('relabels a long list in one pass: no lookup of the options, one number format', async () => {
        // A catalogue of hundreds of models (OpenRouter) is relabelled on every config change.
        const models = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `Model ${i}`, contextWindow: 8000 + i }));
        aparteGlobalConfig.registerAIProvider({
            id: 'nu', getMetadata: () => ({ id: 'nu', name: 'Provider nu' }),
            getModels: () => models, fetchModels: async () => models,
        } as unknown as AparteAIProvider);
        const selector = document.createElement('aparte-model-selector');
        selector.setAttribute('details', '');
        document.body.appendChild(selector);
        await vi.waitFor(() => expect(selector.querySelectorAll('.aparte-option__meta')).toHaveLength(30));
        const lookups = vi.spyOn(selector, 'querySelectorAll');
        const formats = vi.spyOn(Intl, 'NumberFormat');
        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), modelContextWindow: '{n} de contexte' });
        const optionLookups = lookups.mock.calls.filter(([selector]) => selector === 'aparte-option').length;
        const formatsMade = formats.mock.calls.length;
        lookups.mockRestore();
        formats.mockRestore();
        expect(selector.querySelectorAll('.aparte-option__meta')[29]?.textContent).toMatch(/de contexte/);
        expect(optionLookups).toBe(0);
        expect(formatsMade).toBe(1);
    });
});
