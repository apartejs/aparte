/**
 * `@aparte/plugin-a2ui` — an interface the model composes, in A2UI v1.0
 * (a2ui.org/specification/v1.0-a2ui): its messages read into surfaces, which your app draws.
 */
export {
    A2UI_BASIC_CATALOG,
    A2UI_VERSION,
    a2uiChildren,
    applyA2uiMessages,
    readA2uiMessages,
    resolveA2uiValue,
    writeA2uiValue,
} from './surface.js';
export type { A2uiChild, A2uiComponent, A2uiMessage, A2uiSurface } from './surface.js';
export { setupA2ui } from './setup.js';
export type { A2uiActionMessage, A2uiRenderContext, SetupA2uiOptions } from './setup.js';
