/**
 * The globals of React Native 0.88 with Expo 58, in a bare context: what Metro's bundle finds on a phone,
 * and nothing Node adds. From `setUpDOM.js` and `setUpGlobals.js` of the installed react-native, and
 * Expo's `runtime.native`. It is not Hermes, and it is not a phone.
 */
import vm from 'node:vm';

/** The same here and there. */
const SAME = [
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'queueMicrotask',
    'TextEncoder', 'TextDecoder', 'AbortController', 'AbortSignal', 'Event', 'EventTarget', 'CustomEvent', 'atob', 'btoa',
    'URL', 'URLSearchParams', 'Blob', 'File', 'Headers', 'Request',
    // What Expo adds.
    'DOMException', 'structuredClone', 'ReadableStream', 'WritableStream', 'TransformStream', 'Response', 'fetch',
];

export function phone() {
    const said = [];
    const say = (...words) => said.push(words.join(' ').slice(0, 200));
    class NoElement { constructor() { throw new TypeError('Illegal constructor'); } }
    const context = vm.createContext({
        console: { log() {}, info() {}, debug() {}, warn: say, error: say },
        ...Object.fromEntries(SAME.map((name) => [name, globalThis[name]])),
        performance: { now: () => globalThis.performance.now() },
        requestAnimationFrame: (run) => setTimeout(() => run(globalThis.performance.now()), 16), cancelAnimationFrame: globalThis.clearTimeout,
        // There, and good for nothing: `typeof HTMLElement` is no proof of a page.
        HTMLElement: NoElement, Element: NoElement, Node: NoElement, Document: NoElement,
        navigator: { product: 'ReactNative' },
    });
    // `window` is the global object, with no `addEventListener`; Hermes has not all of `Intl`.
    vm.runInContext('globalThis.window = globalThis.self = globalThis.global = globalThis; delete Intl.PluralRules; delete Intl.ListFormat; delete Intl.RelativeTimeFormat;', context);
    return { context, said };
}
