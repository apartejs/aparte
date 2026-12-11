/**
 * A ```a2ui block in a reply, drawn by the app. The block holds A2UI v1.0 messages, one per line;
 * this reads them into surfaces and hands each to the app's `render`, with what the spec defines
 * and a renderer would otherwise rewrite: values read against the data model, a field written
 * back into it, children expanded, the action message a button sends. What a component LOOKS
 * like is the app's, so no catalog ships here.
 *
 * A code-language renderer answers with markup, and a surface is live DOM (fields, buttons), so
 * the markup is an element that draws the surfaces once it reaches the page.
 */
import { aparteGlobalConfig, escapeAttr, resolveConfig, type AparteConfig } from '@aparte/core';
import {
    a2uiChildren, applyA2uiMessages, readA2uiMessages, resolveA2uiValue, writeA2uiValue,
    type A2uiChild, type A2uiComponent, type A2uiSurface,
} from './surface.js';

/** What the app's `render` is given beside the surface. */
export interface A2uiRenderContext {
    /** What a property says, read against the data model in `scope` (see `resolveA2uiValue`). */
    value(value: unknown, scope?: string): unknown;
    /** Write what the person typed into the data model, through the field's binding (see `writeA2uiValue`). */
    write(binding: unknown, value: unknown, scope?: string): void;
    /** The components to draw inside `component`, each with its scope (see `a2uiChildren`). */
    children(component: A2uiComponent, scope?: string): A2uiChild[];
    /**
     * Press `component`'s action: a Button's `action.event` becomes the spec's action message,
     * handed to `onAction`. A `functionCall` action sends nothing: it is the catalog's, done in
     * the page. Absent when the app gave no `onAction`, so a button that would do nothing is
     * drawn as one (disabled, or not at all).
     */
    act?: (component: A2uiComponent, scope?: string) => void;
}

/** The message a renderer sends the agent when a button is pressed (A2UI v1.0, renderer to agent). */
export interface A2uiActionMessage {
    version: '1.0';
    action: {
        /** The button's `action.event.name`. */
        name: string;
        surfaceId: string;
        /** The id of the component pressed. */
        sourceComponentId: string;
        /** When, ISO 8601. */
        timestamp: string;
        /** The button's `action.event.context`, its bindings read now; `{}` when it has none. */
        context: Record<string, unknown>;
        /** The button's `action.event.userMessage`, read now: a sentence saying what the person did. */
        userMessage?: string;
    };
}

export interface SetupA2uiOptions {
    /**
     * Draw one surface. Start from `surface.components.get('root')`, draw each component as your
     * app draws that kind of thing, and go down with `ctx.children`. Return an element, or markup
     * — which is put in the page as it is, so escape what comes from the surface (`escapeHtml`).
     */
    render(surface: A2uiSurface, ctx: A2uiRenderContext): HTMLElement | string;
    /**
     * What a pressed button does: the action message, to send the agent however your app talks to
     * it — as the person's next message (`userMessage`), or to the agent's own endpoint. `element`
     * is the block's, for the chat it is in. Left out, buttons do nothing, and the render is given
     * no `act`.
     */
    onAction?(message: A2uiActionMessage, from: { surface: A2uiSurface; element: HTMLElement }): void;
    /** The config to register on (the global one by default). */
    config?: AparteConfig;
}

const TAG = 'aparte-a2ui-surface';

/** Each config's options, read by a block when it reaches the page. */
const setups = new WeakMap<AparteConfig, SetupA2uiOptions>();

function contextOf(surface: A2uiSurface, options: SetupA2uiOptions, element: HTMLElement): A2uiRenderContext {
    const { onAction } = options;
    return {
        value: (value, scope) => resolveA2uiValue(surface, value, scope),
        write: (binding, value, scope) => writeA2uiValue(surface, binding, value, scope),
        children: (component, scope) => a2uiChildren(surface, component, scope),
        ...(onAction ? {
            act: (component: A2uiComponent, scope?: string) => {
                const action = component['action'];
                const event = action && typeof action === 'object' ? (action as { event?: unknown }).event : undefined;
                if (!event || typeof event !== 'object') return;
                const { name, context, userMessage } = event as { name?: unknown; context?: unknown; userMessage?: unknown };
                if (typeof name !== 'string') return;
                const read: Record<string, unknown> = {};
                if (context && typeof context === 'object') {
                    for (const [key, value] of Object.entries(context)) read[key] = resolveA2uiValue(surface, value, scope);
                }
                const said = userMessage === undefined ? undefined : resolveA2uiValue(surface, userMessage, scope);
                onAction({
                    version: '1.0',
                    action: {
                        name,
                        surfaceId: surface.id,
                        sourceComponentId: component.id,
                        timestamp: new Date().toISOString(),
                        context: read,
                        ...(said === undefined || said === null ? {} : { userMessage: String(said) }),
                    },
                }, { surface, element });
            },
        } : {}),
    };
}

/** The block drawn as its surfaces, or its source when there is nothing to draw. */
function drawBlock(el: HTMLElement): void {
    const source = el.getAttribute('data-source') ?? '';
    const options = setups.get(resolveConfig(el));
    const showSource = () => {
        const code = document.createElement('code');
        code.className = 'aparte-code-error';
        code.textContent = source;
        el.replaceChildren(code);
    };
    if (!options) return showSource();
    const drawn: Node[] = [];
    try {
        // Read inside the guard as well: what a model wrote never throws out of the page's element.
        const surfaces = [...applyA2uiMessages(readA2uiMessages(source)).values()].filter((s) => s.components.has('root'));
        if (surfaces.length === 0) return showSource();
        for (const surface of surfaces) {
            const result = options.render(surface, contextOf(surface, options, el));
            if (typeof result === 'string') {
                const template = document.createElement('template');
                template.innerHTML = result;
                drawn.push(template.content);
            } else {
                drawn.push(result);
            }
        }
    } catch (error: unknown) {
        console.warn('[aparte-a2ui] the render threw; the block shows its source.', error);
        return showSource();
    }
    el.replaceChildren(...drawn);
}

function defineElement(): void {
    if (typeof customElements === 'undefined' || typeof HTMLElement === 'undefined' || customElements.get(TAG)) return;
    customElements.define(TAG, class extends HTMLElement {
        connectedCallback(): void {
            // Drawn once: a block moved inside the page keeps the surface, and what was typed in it.
            if (this.hasAttribute('data-drawn')) return;
            this.setAttribute('data-drawn', '');
            drawBlock(this);
        }
    });
}

/**
 * Draw the ```a2ui blocks in replies with `render`. Returns the function that stops it: blocks
 * drawn after that show their source.
 */
export function setupA2ui(options: SetupA2uiOptions): () => void {
    const config = options.config ?? aparteGlobalConfig;
    setups.set(config, options);
    defineElement();
    const stop = config.registerCodeLanguageRenderer({
        languages: ['a2ui'],
        // An interface is not code to its reader: no code card around it, no copy button.
        bare: true,
        render: ({ source, open }) => (open
            // A surface arrives whole: until the block closes, a quiet box where it will be.
            ? '<span class="aparte-skeleton aparte-skeleton--rect" aria-hidden="true"></span>'
            : `<${TAG} data-source="${escapeAttr(source)}"></${TAG}>`),
    });
    return () => {
        stop();
        if (setups.get(config) === options) setups.delete(config);
    };
}
