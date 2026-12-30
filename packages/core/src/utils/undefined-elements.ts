/**
 * What a page is missing, said once on the console: a tag of ours that nothing defines stays empty,
 * and the browser says nothing of it.
 */
import { resolveConfig } from '../config/config-context.js';
import { aparteGlobalConfig } from '../config/aparte-config.js';
import { warnOnce } from '../roles/page.js';

const tags = (names: string): string[] => names.split(' ').map((name) => `aparte-${name}`);
/** The fourteen a chat is made of, which the root defines. */
export const CHAT_TAGS = /* @__PURE__ */ tags('icon elicitation chat chat-bubble chat-status chat-viewport composer composer-input composer-send composer-cancel composer-attachments composer-add-attachment composer-action composer-toolbar');
/** The seven around it. */
export const AROUND_TAGS = /* @__PURE__ */ tags('conversation-list suggestions context scroll-rail sidebar split views browser launcher');
/** The four of `@aparte/kit`. */
const KIT_TAGS = /* @__PURE__ */ tags('select option optgroup progress-spinner');

/** An app may define a tag a little later, by an `import()` of its own. */
const WAITS_MS = 2000;
const waiting = new WeakSet<Node>();

/** Name each tag of ours that `root` holds and that nothing has defined by then, with the line to write. */
export function warnUndefinedElements(root: Document | ShadowRoot): void {
    if (waiting.has(root)) return;
    waiting.add(root);
    setTimeout(() => {
        waiting.delete(root);
        // The page itself may be gone by then: a test runner takes it down between two files.
        if (typeof customElements === 'undefined') return;
        for (const tag of [...CHAT_TAGS, ...AROUND_TAGS, ...KIT_TAGS]) {
            if (customElements.get(tag) || !root.querySelector(tag)) continue;
            const define = `define${tag.slice(6).replace(/-(.)/g, (_, first: string) => first.toUpperCase())}`;
            warnOnce(`<${tag}> is on this page and nothing defines it. ` + (KIT_TAGS.includes(tag) ? "Call setupAparteKit() of '@aparte/kit', before setKit() if you call that too."
                // One part of a chat, defined alone, draws an empty one.
                : CHAT_TAGS.includes(tag) ? "Import '@aparte/core'."
                : `Import '@aparte/core/all', or call ${define}() of '@aparte/core/elements'.`));
        }
    }, WAITS_MS);
}

/** A chat for which nobody chose a look: it wears the browser's own controls. `setKit(null)` says it is meant. */
export function warnWithoutKit(chat: Element): void {
    setTimeout(() => {
        // `null` is a choice: only a kit nobody set is worth a word.
        if (!chat.isConnected || resolveConfig(chat).getKit?.() !== undefined || aparteGlobalConfig.getKit() !== undefined) return;
        warnOnce("No kit is set, so the chat wears the browser's own controls. For aparté's look: npm install @aparte/kit, "
            + 'then setupAparteKit(). To keep these: aparteGlobalConfig.setKit(null).');
    }, WAITS_MS);
}
