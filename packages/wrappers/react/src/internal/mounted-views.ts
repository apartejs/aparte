/**
 * The boxes core hands a declaration (`<AparteToolUI>`, `<AparteSegmentUI>`, `<AparteViewUI>`), as a
 * small store React reads, and a portal in each.
 */
import { createElement, Fragment, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AparteMountedView } from '@aparte/core';

const NONE: ReadonlyMap<HTMLElement, never> = new Map<HTMLElement, never>();
const serverSnapshot = () => NONE;

/** The elements core handed one declaration, each with the latest state it was given. */
export class MountedViews<V> {
    private readonly views = new Map<HTMLElement, V>();
    private snapshot: ReadonlyMap<HTMLElement, V> = NONE;
    private readonly listeners = new Set<() => void>();
    private queued = false;
    // A key per element, not the call's id: a model can issue `call_0` on every turn.
    private readonly keys = new WeakMap<HTMLElement, string>();
    private serial = 0;

    readonly subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };

    readonly getSnapshot = () => this.snapshot;

    readonly keyOf = (host: HTMLElement) => this.keys.get(host);

    readonly mount = (host: HTMLElement, view: V): AparteMountedView<V> => {
        this.keys.set(host, String(++this.serial));
        this.views.set(host, view);
        this.changed();
        return {
            update: (next) => { this.views.set(host, next); this.changed(); },
            destroy: () => { if (this.views.delete(host)) this.changed(); },
        };
    };

    // Core mounts from its own rendering, which can run inside another component's commit
    // (the chat's effects append the bubbles). React hears about it in a microtask, once for
    // however many calls changed together.
    private changed() {
        if (this.queued) return;
        this.queued = true;
        queueMicrotask(() => {
            this.queued = false;
            this.snapshot = new Map(this.views);
            for (const listener of this.listeners) listener();
        });
    }
}

/** `draw`, in every box the declaration was handed. */
export function useMounted<V>(views: MountedViews<V>, draw: (view: V) => ReactNode): ReactElement {
    const mounted = useSyncExternalStore(views.subscribe, views.getSnapshot, serverSnapshot);
    return createElement(Fragment, null, Array.from(mounted, ([host, view]) => createPortal(draw(view), host, views.keyOf(host))));
}
