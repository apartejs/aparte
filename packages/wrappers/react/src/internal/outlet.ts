import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';

/** What a wrapper leaves on its element: "draw this where I am in the tree". */
export type Outlet = (drawn: ReactNode) => void;
export const OUTLET = Symbol.for('aparte.react');
/** On the page: what the kits want told when a wrapper lends its place. */
export const LENT = Symbol.for('aparte.react.lent');

/** A layout effect on a server warns and does nothing. */
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The place this wrapper lends in React's tree to a kit of React components, so what the kit
 * draws in the chat reads the contexts the app provides above it. Render what it returns beside
 * the element; without a kit it is `null` for good.
 */
export function useOutlet(element: RefObject<Element | null>): ReactNode {
    const [drawn, draw] = useState<ReactNode>(null);
    useIsomorphicLayoutEffect(() => {
        const el = element.current as unknown as Record<symbol, Outlet | undefined> | null;
        if (!el) return;
        // For as long as the element lives: a Suspense above hides it for a moment, and takes no role away.
        el[OUTLET] = draw;
        for (const tell of (globalThis as unknown as Record<symbol, Set<() => void> | undefined>)[LENT] ?? []) tell();
    }, []);
    return drawn;
}
