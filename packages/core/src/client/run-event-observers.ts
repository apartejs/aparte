import type { AparteConfig, AparteRunEventContext, AparteRunEventObserver } from '../config/aparte-config.js';
import type { AparteStreamRunEvent } from './run-events.js';

/**
 * Hand a reply's events to every observer of `configs`: the chat's config's first, then the
 * adapter's when it is another (a client given `{ config }` as a settings bag, with no boundary on
 * the page), then the global's — each observer once. Says whether anyone was there.
 */
export function runEventObservers(
    configs: () => [chat: AparteConfig, ...others: AparteConfig[]],
    about: () => Omit<AparteRunEventContext, 'config'>,
): (event: AparteStreamRunEvent) => boolean {
    // An observer that threw, reported once for this reply rather than once per token.
    const reported = new Set<AparteRunEventObserver>();
    return (event) => {
        const [chat, ...others] = configs();
        const observers = new Set<AparteRunEventObserver>();
        for (const config of new Set([chat, ...others])) {
            for (const fn of config.getRunEventObservers()) observers.add(fn);
        }
        if (observers.size === 0) return false;
        const context: AparteRunEventContext = { ...about(), config: chat };
        for (const fn of observers) {
            try {
                fn(event, context);
            } catch (error) {
                if (!reported.has(fn)) {
                    reported.add(fn);
                    console.error('[aparte] A run-event observer threw; the reply goes on without it. Further throws from it in this reply are not reported.', error);
                }
            }
        }
        return true;
    };
}
