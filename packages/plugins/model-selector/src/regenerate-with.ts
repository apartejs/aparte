/**
 * "Regenerate with…": a reply of the AI written again by another model.
 *
 * An action at the start of the reply's row, offered only where Regenerate is, opens a menu of
 * the models `<aparte-model-selector>` lists. Choosing one sends `aparte-retry` with its
 * `providerId` and `modelId`; `AparteClient` runs the new reply on that model for that turn and
 * records it on the reply, and the chat's own model is left as it was. An app that runs its own
 * loop honours the two fields itself, or does not turn this on.
 *
 * The menu lives beside the transcript and in the top layer: the bubble and the transcript
 * both clip what they paint.
 */
import {
    aparteGlobalConfig,
    chatIdOf,
    contextConfig,
    dispatchChatEvent,
    placeFloating,
    type AparteConfig,
    type AparteRetryEventDetail,
} from '@aparte/core';
import { loadModelList } from './model-list.js';
import { regenerateWord } from './regenerate-strings.js';

const ACTION_ID = 'regenerate-with';
/** The action's button in a reply's row; the row is drawn again on a config change, so it is found, not kept. */
const ACTION_BUTTON = '[data-action="custom:regenerate-with"]';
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
    let open: { menu: HTMLElement; bubble: Element; close: (returnFocus: boolean) => void } | null = null;

    const openMenu = (bubble: Element, opener: HTMLElement): void => {
        open?.close(false);
        // Read now: the button that opened the menu is replaced whenever the reply's row is drawn
        // again (a language switch, a model's details arriving), and the reply is what counts.
        const messageId = bubble.getAttribute('message-id');
        const targetId = chatIdOf(bubble);
        /** The action's button as the row stands now. */
        const button = (): HTMLElement | null => (opener.isConnected ? opener : bubble.querySelector<HTMLElement>(ACTION_BUTTON));
        const choose = (providerId: string, modelId: string): void => {
            close(true);
            if (!messageId || !bubble.isConnected) return;
            const detail: AparteRetryEventDetail = { messageId, targetId, providerId, modelId };
            dispatchChatEvent(bubble, 'aparte-retry', detail);
        };
        const chatConfig = contextConfig(bubble);
        const doc = opener.ownerDocument;
        const menu = doc.createElement('div');
        menu.className = 'aparte-menu aparte-regenerate-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', regenerateWord(chatConfig, 'regenerateWith'));
        // Placed by the opener, out of the top layer's centring; the menu recipe draws the rest.
        menu.style.cssText = 'position:fixed;inset:auto;margin:0';
        // Focusable itself, so Escape and Tab reach it while the models are still coming.
        menu.tabIndex = -1;
        const transcript = bubble.closest('.aparte-viewport-container, aparte-chat-viewport') ?? doc.documentElement;
        menu.dir = getComputedStyle(transcript).direction === 'rtl' ? 'rtl' : 'ltr';
        const note = (text: string, busy: boolean): void => {
            const line = doc.createElement('div');
            line.className = 'aparte-menu__status';
            line.setAttribute('role', 'status');
            line.textContent = text;
            menu.replaceChildren(line);
            menu.setAttribute('aria-busy', String(busy));
        };
        note(regenerateWord(chatConfig, 'regenerateWithLoading'), true);

        const items = (): HTMLButtonElement[] => Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        const place = (): void => {
            const anchor = button();
            if (anchor) placeFloating(anchor.getBoundingClientRect(), menu, { side: 'below', rtl: menu.dir === 'rtl' });
        };
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') {
                // Taken, so a launcher around the chat does not close on the same key.
                event.preventDefault();
                close(true);
                return;
            }
            const all = items();
            const at = all.indexOf(doc.activeElement as HTMLButtonElement);
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (step !== 0 && all.length > 0) {
                event.preventDefault();
                all[(at + step + all.length) % all.length]!.focus();
            } else if ((event.key === 'Home' || event.key === 'End') && all.length > 0) {
                event.preventDefault();
                all[event.key === 'Home' ? 0 : all.length - 1]!.focus();
            } else if (event.key === 'Tab') {
                close(false);
            }
        };
        const onOutside = (event: Event): void => {
            const target = event.target as Node | null;
            if (target && (menu.contains(target) || button()?.contains(target))) return;
            close(false);
        };
        const onScroll = (event: Event): void => {
            if (!menu.contains(event.target as Node)) close(false);
        };
        const close = (returnFocus: boolean): void => {
            if (open?.menu !== menu) return;
            open = null;
            menu.remove();
            opener.removeAttribute('aria-expanded');
            const now = button();
            now?.removeAttribute('aria-expanded');
            menu.removeEventListener('keydown', onKey);
            doc.removeEventListener('pointerdown', onOutside, true);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
            if (returnFocus) now?.focus();
        };
        const onResize = (): void => close(false);

        (bubble.closest('aparte-chat-viewport')?.parentElement ?? doc.body).append(menu);
        // In the top layer where the browser has one: nothing around the chat can clip it then.
        try {
            menu.setAttribute('popover', 'manual');
            menu.showPopover?.();
        } catch {
            // Fixed, above the page: the next best thing.
        }
        opener.setAttribute('aria-expanded', 'true');
        open = { menu, bubble, close };
        place();
        menu.addEventListener('keydown', onKey);
        doc.addEventListener('pointerdown', onOutside, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        menu.focus();

        // Read on every opening, as the selector reads it on every load: a provider replaced under
        // its id, or a server that was down a moment ago, is what the menu offers now.
        void loadModelList(config).then((entries) => {
            if (open?.menu !== menu) return;
            if (entries.length === 0) {
                note(regenerateWord(chatConfig, 'regenerateWithEmpty'), false);
                return;
            }
            menu.replaceChildren();
            menu.setAttribute('aria-busy', 'false');
            for (const { provider, models: offered } of entries) {
                const label = doc.createElement('span');
                label.className = 'aparte-menu__label';
                label.textContent = provider.getMetadata().name;
                menu.append(label);
                for (const model of offered) {
                    const item = doc.createElement('button');
                    item.type = 'button';
                    item.className = 'aparte-menu__item';
                    item.setAttribute('role', 'menuitem');
                    item.textContent = model.name || model.id;
                    item.addEventListener('click', () => choose(provider.id, model.id));
                    menu.append(item);
                }
            }
            place();
            items()[0]?.focus();
        });
    };

    /** Registered while Regenerate is on, under the chat's words; re-registered only when those change. */
    const sync = (): void => {
        const label = regenerateIsOn(config) ? regenerateWord(config, 'regenerateWith') : null;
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
            onClick: (event) => {
                const opener = event.currentTarget as HTMLElement | null;
                const bubble = opener?.closest('aparte-chat-bubble');
                if (!opener || !bubble) return;
                if (open?.bubble === bubble) open.close(true);
                else openMenu(bubble, opener);
            },
        });
    };

    const unsubscribe = config.subscribe(sync);
    sync();

    return () => {
        unsubscribe();
        open?.close(false);
        if (registeredLabel !== null) config.unregisterAction(ACTION_ID);
        registeredLabel = null;
    };
}
