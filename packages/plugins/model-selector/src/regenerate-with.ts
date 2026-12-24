/**
 * "Regenerate with…": a reply of the AI written again by another model.
 *
 * An action at the start of the reply's row, offered only where Regenerate is, opens a menu of
 * the models `<aparte-model-selector>` lists. Choosing one sends `aparte-retry` with its
 * `providerId` and `modelId`; `AparteClient` runs the new reply on that model for that turn and
 * records it on the reply, and the chat's own model is left as it was. An app that runs its own
 * loop honours the two fields itself, or does not turn this on.
 *
 * The menu is an entry of the row (`AparteAction.menu`): core opens it, the kit draws it.
 */
import { actionMenu, aparteGlobalConfig, contextConfig, dispatchChatEvent, type AparteConfig, type AparteRetryEventDetail } from '@aparte/core';
import { loadModelList } from './model-list.js';
import { word } from './words.js';

const ACTION_ID = 'regenerate-with';
/** Two arrows going round, the second through a chip: another model, the same turn again. */
const REGENERATE_WITH_ICON = `<svg class="aparte-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M4 20.5v-5h5"/><path d="M4 15.5 6.34 17.66A8 8 0 0 0 11 19.9"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`;

/** Regenerate is offered: on in the flags, or named in an explicit set for replies. */
function regenerateIsOn(config: AparteConfig): boolean {
    const actions = config.getBubbleActions();
    return actions.assistant ? actions.assistant.includes('retry') : Boolean(actions.retry);
}

/**
 * Adds "Regenerate with…" to the AI's replies, wherever Regenerate is on: a menu of the models
 * `<aparte-model-selector>` lists, and choosing one regenerates the reply with it. It sends
 * `aparte-retry` with `providerId` and `modelId`, which `AparteClient` honours for that turn;
 * the chat's own model stays as it was. Disabled, as Regenerate is, while a reply is being
 * written. Its words follow the chat's language (`regenerateWith`, `regenerateWithLoading`,
 * `regenerateWithEmpty`, which `extendLocale` overrides).
 *
 * Off until called. Returns the function that takes it back.
 *
 * @example
 * setupRegenerateWith();
 * aparteGlobalConfig.setBubbleActions({ retry: true });
 */
export function setupRegenerateWith(options: { config?: AparteConfig } = {}): () => void {
    const config = options.config ?? aparteGlobalConfig;
    let registeredLabel: string | null = null;

    /** Registered while Regenerate is on, under the chat's words; re-registered only when those change. */
    const sync = (): void => {
        const label = regenerateIsOn(config) ? word(config, 'regenerateWith') : null;
        if (label === registeredLabel) return;
        // Recorded BEFORE the registry is touched: each change notifies the config, which calls
        // this again, and that call must find nothing left to do.
        const previous = registeredLabel;
        registeredLabel = label;
        if (previous !== null) config.unregisterAction(ACTION_ID);
        if (label === null) return;
        config.registerAction({
            id: ACTION_ID,
            label,
            icon: ACTION_ID,
            iconFallback: REGENERATE_WITH_ICON,
            zones: ['bubble'],
            bubble: { roles: ['assistant'], authorTypes: ['ai'] },
            position: 'start',
            whileBusy: 'disable',
            menu: actionMenu({
                loadingLabel: ({ bubble }) => word(contextConfig(bubble), 'regenerateWithLoading'),
                // Read on every opening, as the selector reads it on every load: a provider replaced under
                // its id, or a server that was down a moment ago, is what the menu offers now.
                entries: async ({ bubble }) => {
                    const list = await loadModelList(config);
                    if (list.length === 0) return [{ id: '', label: word(contextConfig(bubble), 'regenerateWithEmpty'), disabled: true }];
                    return list.map(({ provider, models }) => ({
                        kind: 'group' as const, label: provider.getMetadata().name,
                        entries: models.map((m) => ({ id: `${provider.id}::${m.id}`, label: m.name || m.id })),
                    }));
                },
                onAct: (id, { bubble, messageId, targetId }) => {
                    if (!messageId || !bubble.isConnected) return;
                    const cut = id.indexOf('::');
                    const detail: AparteRetryEventDetail = { messageId, targetId, providerId: id.slice(0, cut), modelId: id.slice(cut + 2) };
                    dispatchChatEvent(bubble, 'aparte-retry', detail);
                },
            }),
        });
    };

    const unsubscribe = config.subscribe(sync);
    sync();

    return () => {
        unsubscribe();
        if (registeredLabel !== null) config.unregisterAction(ACTION_ID);
        registeredLabel = null;
    };
}
