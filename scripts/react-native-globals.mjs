/* global AbortController, AbortSignal, Blob, DOMException, Event, EventTarget,
   TransformStream, WritableStream, atob, btoa, clearInterval, clearTimeout, performance,
   queueMicrotask, setImmediate, setInterval, structuredClone */
/**
 * What a script finds in React Native, and what it does not, as a Node `vm` context.
 *
 * Metro resolves the `react-native` condition and Hermes runs the result with these names around
 * it. The trap is what LOOKS like a page: `window` is the global object, `HTMLElement` and `Event`
 * exist, and there is no `document`, no `customElements`, no `location`, no `crypto`, and no
 * `addEventListener` to call. A module that tests a name and then calls something else throws.
 *
 * Read from React Native 0.88.2 (`setUpDOM.js`, `setUpGlobals.js`) and Expo 58's
 * `runtime.native`. Two profiles:
 *   - `bare`: React Native alone. Its `fetch` buffers and there is no `ReadableStream`.
 *   - `expo`: what Expo adds, a `fetch` whose body streams among it.
 */
import { File } from 'node:buffer';
import vm from 'node:vm';

/** React Native has it; Node only since 19, and the published packages are checked on 18 too. */
const CustomEvent = globalThis.CustomEvent ?? class CustomEvent extends Event {
    constructor(type, init) {
        super(type, init);
        this.detail = init?.detail ?? null;
    }
};

/** Exist to be named in an `instanceof`; constructing one throws. */
class DomClass {
    constructor() {
        throw new TypeError('Illegal constructor');
    }
}

/** A context to run a bundle in; `warnings` holds what the code said through `console`. */
export function reactNative(profile) {
    const warnings = [];
    const say = (...words) => { warnings.push(words.map(String).join(' ')); };
    const buffered = async () => ({ ok: true, status: 200, headers: new Headers(), body: undefined, json: async () => ({}), text: async () => '' });
    const context = vm.createContext({
        console: { log() {}, info() {}, debug() {}, warn: say, error: say },
        setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, queueMicrotask,
        performance: { now: () => performance.now() },
        requestAnimationFrame: (run) => setTimeout(() => run(performance.now()), 16),
        cancelAnimationFrame: clearTimeout,
        TextEncoder, TextDecoder, AbortController, AbortSignal, Event, EventTarget, CustomEvent, atob, btoa,
        URL, URLSearchParams, Blob, File, Headers, Request, fetch: buffered,
        HTMLElement: DomClass, Element: DomClass, Node: DomClass, Document: DomClass,
        navigator: { product: 'ReactNative' },
        ...(profile === 'expo' ? { DOMException, structuredClone, ReadableStream, WritableStream, TransformStream, Response, fetch } : {}),
    });
    vm.runInContext(
        'globalThis.window = globalThis.self = globalThis.global = globalThis;'
        + 'delete Intl.PluralRules; delete Intl.ListFormat; delete Intl.RelativeTimeFormat;',
        context,
    );
    return Object.assign(context, { warnings });
}
