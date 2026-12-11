/**
 * The models `<aparte-model-selector>` lists, and the "Regenerate with…" menu with it: every
 * provider's, in registration order, through the config's `modelFilters`. One reading, so the
 * two never offer different lists.
 */
import type { AparteAIModel, AparteAIProvider, AparteConfig } from '@aparte/core';

/** A provider and the models of it that are offered. */
export interface ProviderModels {
    provider: AparteAIProvider;
    models: AparteAIModel[];
}

/**
 * Every provider's models, fetched in parallel and kept in REGISTRATION order, not in the
 * order the fetches answer. The fetches run in parallel, so a `push` would order the list —
 * and what `auto-select` picks — by whichever `/models` endpoint answered first: a cloud
 * provider on a CDN beats a local server that has to wake up, so an app registering
 * `[OLLAMA, LMSTUDIO, OPENROUTER]` could silently land on the paid one, and on a different one
 * on the next reload. A provider that fails, or offers nothing, is left out.
 */
export async function loadModelList(config: AparteConfig): Promise<ProviderModels[]> {
    // One entry per id, in case a provider was registered twice.
    const providers = Array.from(new Map(config.getAIProviders().map((p) => [p.id, p])).values());
    const filters = config.getModelConfig().modelFilters;
    const list: (ProviderModels | undefined)[] = new Array(providers.length);
    await Promise.all(providers.map(async (provider, i) => {
        try {
            // A provider with a fixed list has no `fetchModels`: its `getModels()` IS the list,
            // and `refreshProviderModels` answers `[]` for it.
            const models = provider.fetchModels
                ? await config.refreshProviderModels(provider.id)
                : provider.getModels();
            const kept = filters?.[provider.id]?.length
                ? models.filter((m) => filters[provider.id]!.includes(m.id))
                : models;
            if (kept.length > 0) list[i] = { provider, models: kept };
        } catch (error) {
            console.warn(`[AparteModelSelector] Failed to load models for ${provider.id}:`, error);
        }
    }));
    return list.filter((entry): entry is ProviderModels => entry !== undefined);
}
